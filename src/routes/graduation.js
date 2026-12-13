const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireAdmin } = require('../middleware/auth');
const { makeStlUploader, looksLikeStl } = require('../upload');
const { wrap, HttpError } = require('../http');

const uploadStl = makeStlUploader('stl');

// ---- simple spam brake for the public form (the form accepts big files and the host's database is small) ----
// Per visitor: 8 applications an hour. Whole site: 40 an hour. Kept in memory, so it resets when the site restarts.
const PER_VISITOR = 8, SITE_WIDE = 40, WINDOW_MS = 60 * 60 * 1000;
const hits = new Map(); // visitor key -> [timestamps]
let siteHits = [];
function visitorKey(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket.remoteAddress || 'unknown';
}
function tooMany(req) {
  const now = Date.now(), cutoff = now - WINDOW_MS;
  siteHits = siteHits.filter(t => t > cutoff);
  const key = visitorKey(req);
  const mine = (hits.get(key) || []).filter(t => t > cutoff);
  if (mine.length >= PER_VISITOR || siteHits.length >= SITE_WIDE) { hits.set(key, mine); return true; }
  mine.push(now); siteHits.push(now); hits.set(key, mine);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some(t => t > cutoff)) hits.delete(k);
  return false;
}

// ---- public: send a graduation project application ----
router.post('/graduation-requests', (req, res, next) => {
  if (tooMany(req)) return next(new HttpError(429, 'Too many applications right now. Please try again later or message us on WhatsApp.'));
  next();
}, uploadStl, wrap(async (req, res) => {
  const phone = String(req.body.phone || '').trim();
  const description = String(req.body.description || '').trim();

  if (!phone) throw new HttpError(400, 'Phone number is required');
  if (phone.length > 30 || phone.replace(/\D/g, '').length < 7) throw new HttpError(400, 'Please enter a valid phone number');
  if (!description) throw new HttpError(400, 'Description is required');
  if (description.length > 3000) throw new HttpError(400, 'Description is too long (3000 letters maximum)');
  if (req.file && !looksLikeStl(req.file.buffer)) throw new HttpError(400, 'That file does not look like a valid STL model');

  const request = await db.tx(async q => {
    let fileKey = null, fileName = null, fileSize = null;
    if (req.file) {
      // stored under its own section, which the public /uploads address does not serve
      const url = await db.saveFile(q, 'graduation', { originalname: 'model.stl', mimetype: 'model/stl', buffer: req.file.buffer });
      fileKey = url.split('/').pop();
      // the upload library hands us the name as latin1 bytes; turn it back into readable text (Arabic names etc.)
      const raw = String(req.file.originalname);
      const decoded = Buffer.from(raw, 'latin1').toString('utf8');
      fileName = (decoded.includes('\uFFFD') ? raw : decoded).replace(/[\\/\r\n"]/g, '_').slice(0, 120);
      fileSize = req.file.size;
    }
    const r = await q(`INSERT INTO graduation_requests (id, phone, description, file_name, file_key, file_size)
                       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      ['GP-' + db.uuid().slice(0, 6).toUpperCase(), phone, description, fileName, fileKey, fileSize]);
    return db.mapGraduation(r.rows[0]);
  });

  // optional message the student can send us on WhatsApp (the STL itself is already saved with the application)
  const adminNumber = (process.env.ADMIN_WHATSAPP || '').replace(/[^0-9]/g, '');
  const text = `Graduation project application ${request.id}\nPhone: ${request.phone}\n${request.description}` +
    (request.hasFile ? '\n(STL file saved with the application.)' : '');
  res.status(201).json({ request: { id: request.id }, whatsapp: `https://wa.me/${adminNumber}?text=${encodeURIComponent(text)}` });
}));

// ---- admin ----
router.get('/admin/graduation', requireAdmin, wrap(async (req, res) => {
  const r = await db.query('SELECT * FROM graduation_requests ORDER BY created_at DESC, id');
  res.json(r.rows.map(db.mapGraduation));
}));

router.patch('/admin/graduation/:id', requireAdmin, wrap(async (req, res) => {
  const { status } = req.body;
  if (!['new', 'contacted', 'done'].includes(status)) throw new HttpError(400, 'Invalid status');
  const r = await db.query('UPDATE graduation_requests SET status = $2 WHERE id = $1 RETURNING *', [req.params.id, status]);
  if (!r.rows.length) throw new HttpError(404, 'Application not found');
  res.json(db.mapGraduation(r.rows[0]));
}));

router.get('/admin/graduation/:id/file', requireAdmin, wrap(async (req, res) => {
  const r = await db.query('SELECT file_name, file_key FROM graduation_requests WHERE id = $1', [req.params.id]);
  if (!r.rows.length || !r.rows[0].file_key) throw new HttpError(404, 'No file attached');
  const f = await db.query(`SELECT data FROM files WHERE section = 'graduation' AND filename = $1`, [r.rows[0].file_key]);
  if (!f.rows.length) throw new HttpError(404, 'File not found');
  const name = r.rows[0].file_name || 'model.stl';
  res.set('Content-Type', 'application/octet-stream');
  res.set('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.set('Cache-Control', 'private, no-store');
  res.send(Buffer.from(f.rows[0].data));
}));

router.get('/admin/graduation/:id/whatsapp', requireAdmin, wrap(async (req, res) => {
  const r = await db.query('SELECT * FROM graduation_requests WHERE id = $1', [req.params.id]);
  if (!r.rows.length) throw new HttpError(404, 'Application not found');
  const request = db.mapGraduation(r.rows[0]);
  const customerNumber = request.phone.replace(/[^0-9]/g, '').replace(/^0/, '962');
  const text = `Hi, this is TanyaTech regarding your graduation project application ${request.id}.`;
  res.json({ url: `https://wa.me/${customerNumber}?text=${encodeURIComponent(text)}` });
}));

router.delete('/admin/graduation/:id', requireAdmin, wrap(async (req, res) => {
  await db.tx(async q => {
    const r = await q('DELETE FROM graduation_requests WHERE id = $1 RETURNING file_key', [req.params.id]);
    if (!r.rows.length) throw new HttpError(404, 'Application not found');
    if (r.rows[0].file_key) await q(`DELETE FROM files WHERE section = 'graduation' AND filename = $1`, [r.rows[0].file_key]);
  });
  res.json({ ok: true });
}));

module.exports = router;
