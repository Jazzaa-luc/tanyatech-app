const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireAdmin } = require('../middleware/auth');
const { makeUploader } = require('../upload');
const { wrap, HttpError } = require('../http');

const uploadProductImages = makeUploader();

// ---- public ----

router.get('/products', wrap(async (req, res) => {
  const r = await db.query('SELECT * FROM products ORDER BY created_at DESC, id');
  res.json(r.rows.map(db.mapProduct));
}));

router.get('/categories', wrap(async (req, res) => {
  const r = await db.query('SELECT name FROM categories ORDER BY id');
  res.json(r.rows.map(x => x.name));
}));

// ---- admin ----

// ---- admin: manage categories ----
// Products keep their category by name, so renaming also updates the products in a single transaction,
// and a category that still has products cannot be deleted (nothing on the website ever loses its category).
function cleanCategoryName(raw) {
  const name = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!name) throw new HttpError(400, 'Category name is required');
  if (name.length > 60) throw new HttpError(400, 'Category name is too long (60 letters max)');
  return name;
}

router.get('/admin/categories', requireAdmin, wrap(async (req, res) => {
  const r = await db.query(`SELECT c.id, c.name,
      (SELECT COUNT(*) FROM products p WHERE p.section = 'shop' AND p.category = c.name) AS product_count
    FROM categories c ORDER BY c.id`);
  res.json(r.rows.map(x => ({ id: x.id, name: x.name, productCount: Number(x.product_count) })));
}));

router.post('/admin/categories', requireAdmin, wrap(async (req, res) => {
  const name = cleanCategoryName(req.body.name);
  const dup = await db.query('SELECT 1 FROM categories WHERE lower(name) = lower($1)', [name]);
  if (dup.rows.length) throw new HttpError(400, 'That category already exists');
  const r = await db.query('INSERT INTO categories (name) VALUES ($1) RETURNING id, name', [name]);
  res.status(201).json({ id: r.rows[0].id, name: r.rows[0].name, productCount: 0 });
}));

router.put('/admin/categories/:id', requireAdmin, wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const name = cleanCategoryName(req.body.name);
  const out = await db.tx(async q => {
    const cur = await q('SELECT id, name FROM categories WHERE id = $1', [Number.isInteger(id) ? id : 0]);
    if (!cur.rows.length) throw new HttpError(404, 'Category not found');
    const old = cur.rows[0].name;
    const dup = await q('SELECT 1 FROM categories WHERE lower(name) = lower($1) AND id <> $2', [name, id]);
    if (dup.rows.length) throw new HttpError(400, 'Another category already has that name');
    await q('UPDATE categories SET name = $2 WHERE id = $1', [id, name]);
    const moved = await q('UPDATE products SET category = $2 WHERE category = $1', [old, name]);
    return { id, name, productCount: moved.rowCount ?? moved.affectedRows ?? 0 };
  });
  res.json(out);
}));

router.delete('/admin/categories/:id', requireAdmin, wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  await db.tx(async q => {
    const cur = await q('SELECT id, name FROM categories WHERE id = $1', [Number.isInteger(id) ? id : 0]);
    if (!cur.rows.length) throw new HttpError(404, 'Category not found');
    const used = await q('SELECT COUNT(*) AS n FROM products WHERE category = $1', [cur.rows[0].name]);
    const n = Number(used.rows[0].n);
    if (n > 0) {
      throw new HttpError(400, `This category still has ${n} product${n === 1 ? '' : 's'}. Move or delete them first, then delete the category.`);
    }
    await q('DELETE FROM categories WHERE id = $1', [id]);
  });
  res.json({ ok: true });
}));

// Christmas offers: "price" is what the customer pays (after), "oldPrice" is the crossed-out price before the discount.
const SECTIONS = ['shop', 'coloring', 'christmas'];
function parseOldPrice(raw, price, section) {
  if (section !== 'christmas' || raw === undefined || raw === null || String(raw).trim() === '') return null;
  const old = parseFloat(raw);
  if (!(old > 0)) throw new HttpError(400, 'The price before the discount is not valid');
  if (!(old > price)) throw new HttpError(400, 'The price before the discount must be higher than the price after');
  return Math.round(old * 100) / 100;
}

router.post('/admin/products', requireAdmin, uploadProductImages.array('images', 8), wrap(async (req, res) => {
  const { name, description, price, category, newCategory, colors } = req.body;
  const section = SECTIONS.includes(req.body.section) ? req.body.section : 'shop';

  // Tanya Coloring and Christmas products don't need a shop category
  if (!name || !description || price === undefined || (section === 'shop' && !category && !newCategory)) {
    throw new HttpError(400, 'Missing required fields');
  }

  let finalCategory = '';
  const newCat = (newCategory || '').trim();
  if (section === 'shop') finalCategory = newCat || category;

  let parsedColors = [];
  try { parsedColors = JSON.parse(colors || '[]'); } catch (e) { parsedColors = []; }
  // shop and Christmas items always have at least one color; coloring items are colored by the customer, so none is fine
  if (!parsedColors.length && section !== 'coloring') parsedColors = [{ name: 'Default', hex: '#2860C0' }];
  const priceNum = parseFloat(price) || 0;
  const oldPrice = parseOldPrice(req.body.oldPrice, priceNum, section);

  const product = await db.tx(async q => {
    if (section === 'shop' && newCat) await q('INSERT INTO categories (name) VALUES ($1) ON CONFLICT DO NOTHING', [newCat]);
    const images = [];
    for (const f of req.files || []) images.push(await db.saveFile(q, 'products', f));
    const r = await q(`INSERT INTO products (id, name, name_ar, section, category, description, description_ar, price, old_price, colors, images)
                       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [db.uuid(), name.trim(), (req.body.nameAr || '').trim(), section, finalCategory, description.trim(),
        (req.body.descriptionAr || '').trim(), priceNum, oldPrice, JSON.stringify(parsedColors), JSON.stringify(images)]);
    return db.mapProduct(r.rows[0]);
  });
  res.status(201).json(product);
}));

router.put('/admin/products/:id', requireAdmin, uploadProductImages.array('images', 8), wrap(async (req, res) => {
  const cur = await db.query('SELECT * FROM products WHERE id = $1', [req.params.id]);
  if (!cur.rows.length) throw new HttpError(404, 'Product not found');
  const product = db.mapProduct(cur.rows[0]);

  const { name, description, price, category, newCategory, colors, keepImages } = req.body;

  // Work out the section and category first, so a bad request changes nothing.
  const newSection = SECTIONS.includes(req.body.section) ? req.body.section : (product.section || 'shop');
  const newCat = (newCategory || '').trim();
  const finalCategory = newCat || category;
  const resultingCategory = newSection !== 'shop' ? product.category : (finalCategory || product.category);
  if (newSection === 'shop' && !resultingCategory) throw new HttpError(400, 'Missing required fields');

  const nextPrice = price !== undefined ? (parseFloat(price) || 0) : product.price;
  // keep the old price when the field is not sent; an empty field removes it
  const oldRaw = req.body.oldPrice !== undefined ? req.body.oldPrice : (product.oldPrice == null ? '' : product.oldPrice);
  const nextOldPrice = parseOldPrice(oldRaw, nextPrice, newSection);

  let nextColors = product.colors;
  if (colors) {
    try {
      const parsed = JSON.parse(colors);
      if (Array.isArray(parsed) && parsed.length) nextColors = parsed;
    } catch (e) { /* keep existing colors on bad input */ }
  }

  let kept = product.images;
  if (keepImages) {
    try { kept = JSON.parse(keepImages); } catch (e) { kept = product.images; }
  }
  const removed = product.images.filter(u => !kept.includes(u));

  const updated = await db.tx(async q => {
    if (newSection === 'shop' && newCat) await q('INSERT INTO categories (name) VALUES ($1) ON CONFLICT DO NOTHING', [newCat]);
    const images = [...kept];
    for (const f of req.files || []) images.push(await db.saveFile(q, 'products', f));
    const r = await q(`UPDATE products SET name=$2, name_ar=$3, section=$4, category=$5, description=$6, description_ar=$7,
                         price=$8, colors=$9, images=$10, old_price=$11 WHERE id=$1 RETURNING *`,
      [product.id,
        name ? name.trim() : product.name,
        req.body.nameAr !== undefined ? String(req.body.nameAr).trim() : product.nameAr,
        newSection,
        newSection === 'shop' ? resultingCategory : product.category,
        description ? description.trim() : product.description,
        req.body.descriptionAr !== undefined ? String(req.body.descriptionAr).trim() : product.descriptionAr,
        nextPrice,
        JSON.stringify(nextColors), JSON.stringify(images), nextOldPrice]);
    await db.deleteFilesByUrls(removed, q); // pictures the admin took off the product
    return db.mapProduct(r.rows[0]);
  });
  res.json(updated);
}));

router.delete('/admin/products/:id', requireAdmin, wrap(async (req, res) => {
  await db.tx(async q => {
    const r = await q('DELETE FROM products WHERE id = $1 RETURNING images', [req.params.id]);
    if (!r.rows.length) throw new HttpError(404, 'Product not found');
    await db.deleteFilesByUrls(r.rows[0].images, q);
  });
  res.json({ ok: true });
}));

module.exports = router;
