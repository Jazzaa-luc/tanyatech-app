/* TanyaTech — admin dashboard logic */

let categories = [];
let products = [];
let orderStatusFilter = 'all';
let editingProductId = null;
let tempColors = [];
let existingImages = [];   // image URLs already on the product (edit mode)
let newImageFiles = [];    // newly selected File objects

function escHtml(s) { return String(s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }
function fmtJD(n) { return (Math.round(n * 100) / 100).toFixed(2) + ' JD'; }
function toast(msg) {
  const wrap = document.getElementById('toastWrap');
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  wrap.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 250); }, 2800);
}
function setBtnLoading(btn, loading, labelWhenIdle) {
  if (!btn) return;
  if (loading) {
    btn.dataset.label = btn.dataset.label || btn.textContent;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span>';
  } else {
    btn.disabled = false;
    btn.textContent = labelWhenIdle || btn.dataset.label || btn.textContent;
  }
}

/* ---------- theme ---------- */
function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme');
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('tanyatech_theme', next);
  renderThemeIcon();
}
function renderThemeIcon() {
  const btn = document.getElementById('themeBtn');
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark' ||
    (!document.documentElement.getAttribute('data-theme') && window.matchMedia('(prefers-color-scheme: dark)').matches);
  btn.innerHTML = isDark
    ? '<svg viewBox="0 0 20 20" width="16" height="16" fill="none"><path d="M16 11.5A6.5 6.5 0 0 1 8.5 4 6.5 6.5 0 1 0 16 11.5Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>'
    : '<svg viewBox="0 0 20 20" width="16" height="16" fill="none"><circle cx="10" cy="10" r="3.6" stroke="currentColor" stroke-width="1.4"/><path d="M10 2v2M10 16v2M18 10h-2M4 10H2M15.5 4.5l-1.4 1.4M5.9 14.1l-1.4 1.4M15.5 15.5l-1.4-1.4M5.9 5.9 4.5 4.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
}

/* ---------- auth ---------- */
async function checkSession() {
  const res = await fetch('/api/admin/session');
  const data = await res.json();
  if (data.isAdmin) {
    document.getElementById('loginScreen').classList.add('hide');
    document.getElementById('adminApp').classList.remove('hide');
    boot();
  } else {
    document.getElementById('loginScreen').classList.remove('hide');
    document.getElementById('adminApp').classList.add('hide');
  }
}
async function login() {
  const password = document.getElementById('pinInput').value;
  const btn = document.getElementById('loginBtn');
  setBtnLoading(btn, true);
  try {
    const res = await fetch('/api/admin/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password })
    });
    if (res.ok) {
      document.getElementById('loginError').classList.add('hide');
      document.getElementById('loginScreen').classList.add('hide');
      document.getElementById('adminApp').classList.remove('hide');
      boot();
    } else {
      document.getElementById('loginError').classList.remove('hide');
      const card = document.getElementById('loginCard');
      card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
    }
  } finally {
    setBtnLoading(btn, false, 'Sign in');
  }
}
async function logout() {
  await fetch('/api/admin/logout', { method: 'POST' });
  document.getElementById('adminApp').classList.add('hide');
  document.getElementById('loginScreen').classList.remove('hide');
  document.getElementById('pinInput').value = '';
}

/* ---------- tabs ---------- */
function switchAdminTab(tab) {
  document.querySelectorAll('.admin-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.getElementById('panelOrders').classList.toggle('active', tab === 'orders');
  document.getElementById('panelCustom').classList.toggle('active', tab === 'custom');
  document.getElementById('panelGraduation').classList.toggle('active', tab === 'graduation');
  document.getElementById('panelProducts').classList.toggle('active', tab === 'products');
  document.getElementById('panelCategories').classList.toggle('active', tab === 'categories');
  document.getElementById('panelPromos').classList.toggle('active', tab === 'promos');
}

/* ---------- orders ---------- */
function setOrderFilter(f) {
  orderStatusFilter = f;
  document.querySelectorAll('#orderStatusTabs .status-chip').forEach(b => b.classList.toggle('active', b.dataset.status === f));
  renderAdminOrders();
}
let allOrders = [];
async function loadOrders() {
  allOrders = await (await fetch('/api/admin/orders')).json();
  renderAdminOrders();
}
function renderAdminOrders() {
  const list = document.getElementById('ordersList');
  const orders = allOrders.filter(o => orderStatusFilter === 'all' || o.status === orderStatusFilter);
  const pendingCount = allOrders.filter(o => o.status === 'pending').length;
  document.getElementById('ordersBadge').textContent = pendingCount;
  document.getElementById('ordersBadge').classList.toggle('hide', pendingCount === 0);

  if (!orders.length) { list.innerHTML = `<div class="empty-note">No orders here yet.</div>`; return; }
  list.innerHTML = orders.map(o => `
    <div class="plate order-card">
      <div class="order-top">
        <div>
          <span class="order-id">${o.id}</span>
          <div style="font-size:.85rem;margin-top:4px;">Customer: <span class="mono">${escHtml(o.phone)}</span></div>
        </div>
        <span class="badge-status ${o.status}">${o.status}</span>
      </div>
      <div class="order-items">${o.items.map(i => `${i.qty}× ${escHtml(i.name)}${i.color ? ' (' + escHtml(i.color) + ')' : ''} — ${fmtJD(i.price * i.qty)}`).join('<br>')}</div>
      <div class="order-foot">
        <div>
          <span class="price">${fmtJD(o.total)}</span>
          ${o.freeDelivery ? `<span class="badge-status approved" style="margin-left:8px;">Free delivery</span>` : ''}
          ${o.discount > 0 ? `<span class="mono" style="font-size:.78rem;margin-left:8px;color:var(--accent-2);">(${escHtml(o.promoCode)}: -${fmtJD(o.discount)})</span>` : ''}
          ${o.invoiceImage ? `<button class="shot-link" onclick="showLightbox('${o.invoiceImage}')" style="margin-left:12px;">View payment screenshot</button>` : ''}
        </div>
        <div class="admin-actions">
          <button class="btn small teal" onclick="setOrderStatus('${o.id}','approved')">Approve</button>
          <button class="btn small danger-o" onclick="setOrderStatus('${o.id}','rejected')">Reject</button>
          <button class="btn small ghost" onclick="messageOrderWhatsApp('${o.id}')">Message on WhatsApp</button>
        </div>
      </div>
    </div>
  `).join('');
}
async function setOrderStatus(id, status) {
  const res = await fetch(`/api/admin/orders/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status })
  });
  if (res.ok) { toast('Order ' + id + ' marked ' + status); loadOrders(); }
}
async function messageOrderWhatsApp(id) {
  const res = await fetch(`/api/admin/orders/${id}/whatsapp`);
  const data = await res.json();
  if (data.url) window.open(data.url, '_blank');
}

/* ---------- custom requests ---------- */
let allRequests = [];
async function loadCustomRequests() {
  allRequests = await (await fetch('/api/admin/custom-requests')).json();
  renderAdminCustom();
}
function renderAdminCustom() {
  const list = document.getElementById('customList');
  const newCount = allRequests.filter(r => r.status === 'new').length;
  document.getElementById('customBadge').textContent = newCount;
  document.getElementById('customBadge').classList.toggle('hide', newCount === 0);

  if (!allRequests.length) { list.innerHTML = `<div class="empty-note">No custom requests yet.</div>`; return; }
  list.innerHTML = allRequests.map(r => `
    <div class="plate order-card">
      <div class="order-top">
        <div>
          <span class="order-id">${r.id}</span>
          <div style="font-size:.85rem;margin-top:4px;">Customer: <span class="mono">${escHtml(r.phone)}</span></div>
        </div>
        <span class="badge-status ${r.status}">${r.status}</span>
      </div>
      <div class="order-items" style="margin-top:10px;">${escHtml(r.description)}</div>
      ${r.image ? `<button class="shot-link" style="margin-top:8px;" onclick="showLightbox('${r.image}')">View reference image</button>` : ''}
      <div class="order-foot">
        <div></div>
        <div class="admin-actions">
          <button class="btn small ghost" onclick="markCustomStatus('${r.id}','contacted')">Mark contacted</button>
          <button class="btn small teal" onclick="messageCustomWhatsApp('${r.id}')">Message on WhatsApp</button>
        </div>
      </div>
    </div>
  `).join('');
}
async function markCustomStatus(id, status) {
  const res = await fetch(`/api/admin/custom-requests/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status })
  });
  if (res.ok) loadCustomRequests();
}
async function messageCustomWhatsApp(id) {
  const res = await fetch(`/api/admin/custom-requests/${id}/whatsapp`);
  const data = await res.json();
  if (data.url) window.open(data.url, '_blank');
}

/* ---------- graduation projects ---------- */
let allGraduation = [];
async function loadGraduation() {
  const res = await fetch('/api/admin/graduation');
  if (!res.ok) return;
  allGraduation = await res.json();
  renderAdminGraduation();
}
function fmtFileSize(n) {
  if (n == null) return '';
  return n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / (1024 * 1024)).toFixed(1) + ' MB';
}
function renderAdminGraduation() {
  const list = document.getElementById('graduationList');
  const newCount = allGraduation.filter(r => r.status === 'new').length;
  document.getElementById('graduationBadge').textContent = newCount;
  document.getElementById('graduationBadge').classList.toggle('hide', newCount === 0);

  if (!allGraduation.length) { list.innerHTML = `<div class="empty-note">No graduation project applications yet.</div>`; return; }
  list.innerHTML = allGraduation.map(r => `
    <div class="plate order-card">
      <div class="order-top">
        <div>
          <span class="order-id">${escHtml(r.id)}</span>
          <div style="font-size:.85rem;margin-top:4px;">Student: <span class="mono">${escHtml(r.phone)}</span></div>
          <div style="font-size:.75rem;margin-top:2px;opacity:.7;">${new Date(r.createdAt).toLocaleString()}</div>
        </div>
        <span class="badge-status ${r.status}">${r.status}</span>
      </div>
      <div class="order-items" style="margin-top:10px;white-space:pre-wrap;">${escHtml(r.description)}</div>
      ${r.hasFile
        ? `<a class="shot-link" style="margin-top:8px;display:inline-block;" href="/api/admin/graduation/${encodeURIComponent(r.id)}/file" download>⬇ Download STL: ${escHtml(r.fileName || 'model.stl')} (${fmtFileSize(r.fileSize)})</a>`
        : `<div style="margin-top:8px;font-size:.8rem;opacity:.7;">No STL file attached</div>`}
      <div class="order-foot">
        <div></div>
        <div class="admin-actions">
          ${r.status !== 'contacted' ? `<button class="btn small ghost" onclick="markGraduationStatus('${r.id}','contacted')">Mark contacted</button>` : ''}
          ${r.status !== 'done' ? `<button class="btn small ghost" onclick="markGraduationStatus('${r.id}','done')">Mark done</button>` : ''}
          <button class="btn small teal" onclick="messageGraduationWhatsApp('${r.id}')">Message on WhatsApp</button>
          <button class="btn small danger-o" onclick="deleteGraduation('${r.id}')">Delete</button>
        </div>
      </div>
    </div>
  `).join('');
}
async function markGraduationStatus(id, status) {
  const res = await fetch(`/api/admin/graduation/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status })
  });
  if (res.ok) loadGraduation(); else toast('Could not update the status');
}
async function messageGraduationWhatsApp(id) {
  const res = await fetch(`/api/admin/graduation/${id}/whatsapp`);
  const data = await res.json();
  if (data.url) window.open(data.url, '_blank');
}
async function deleteGraduation(id) {
  if (!confirm('Delete this application and its STL file? This cannot be undone.')) return;
  const res = await fetch(`/api/admin/graduation/${id}`, { method: 'DELETE' });
  if (!res.ok) { toast('Could not delete the application'); return; }
  toast('Application deleted');
  loadGraduation();
}

/* ---------- products ---------- */
async function loadCategories() {
  categories = await (await fetch('/api/categories')).json();
}
async function loadProducts() {
  products = await (await fetch('/api/products')).json();
  renderAdminProducts();
}
function renderAdminProducts() {
  const tbody = document.getElementById('adminProductsTbody');
  if (!products.length) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-note">No products yet — add your first one.</div></td></tr>`;
    return;
  }
  tbody.innerHTML = products.map(p => `
    <tr>
      <td><img class="prod-thumb-sm" src="${p.images[0] || ''}"></td>
      <td>${escHtml(p.name)}</td>
      <td>${p.section === 'coloring' ? '<span class="badge-status approved">Tanya Coloring</span>'
        : p.section === 'christmas' ? '<span class="badge-status rejected">Christmas</span>'
        : '<span class="badge-status inactive">Shop</span>'}</td>
      <td class="mono" style="font-size:.78rem;">${p.category ? escHtml(p.category) : '—'}</td>
      <td><div class="color-dot-row">${p.colors.map(c => `<span class="color-dot" style="background:${c.hex}" title="${escHtml(c.name)}"></span>`).join('')}</div></td>
      <td class="price">${p.oldPrice ? `<s style="opacity:.55;font-size:.8em;">${fmtJD(p.oldPrice)}</s> ` : ''}${fmtJD(p.price)}</td>
      <td>
        <div class="admin-actions">
          <button class="btn small ghost" onclick="openProductModal('${p.id}')">Edit</button>
          <button class="btn small danger-o" onclick="deleteProduct('${p.id}')">Delete</button>
        </div>
      </td>
    </tr>
  `).join('');
}
async function deleteProduct(id) {
  if (!confirm('Delete this product? This cannot be undone.')) return;
  const res = await fetch(`/api/admin/products/${id}`, { method: 'DELETE' });
  if (res.ok) { toast('Product deleted'); loadProducts(); }
}

function populateCategorySelect() {
  const sel = document.getElementById('prodCategory');
  sel.innerHTML = categories.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
}
// Shop categories only apply to shop products; Tanya Coloring products don't use them.
function updateSectionFields() {
  const section = document.getElementById('prodSection').value;
  const shop = section === 'shop';
  const christmas = section === 'christmas';
  document.getElementById('categoryRow').classList.toggle('hide', !shop);
  document.getElementById('prodCategory').required = shop;
  // Christmas offers have two prices: before (crossed out) and after (what the customer pays)
  document.getElementById('oldPriceRow').classList.toggle('hide', !christmas);
  document.getElementById('prodPriceLabel').textContent = christmas ? 'Price after discount (JD)' : 'Price (JD)';
}
function openProductModal(id, section) {
  editingProductId = id || null;
  populateCategorySelect();
  tempColors = [];
  existingImages = [];
  newImageFiles = [];
  document.getElementById('prodNewCategory').value = '';
  document.getElementById('productForm').reset();

  if (id) {
    const p = products.find(x => x.id === id);
    document.getElementById('productModalTitle').textContent = 'Edit product';
    document.getElementById('prodId').value = p.id;
    document.getElementById('prodName').value = p.name;
    document.getElementById('prodNameAr').value = p.nameAr || '';
    document.getElementById('prodDescAr').value = p.descriptionAr || '';
    document.getElementById('prodSection').value = ['coloring', 'christmas'].includes(p.section) ? p.section : 'shop';
    document.getElementById('prodOldPrice').value = p.oldPrice || '';
    if (p.category) document.getElementById('prodCategory').value = p.category;
    document.getElementById('prodDesc').value = p.description;
    document.getElementById('prodPrice').value = p.price;
    tempColors = p.colors.map(c => ({ ...c }));
    existingImages = [...p.images];
  } else {
    document.getElementById('productModalTitle').textContent =
      section === 'coloring' ? 'Add to Tanya Coloring' : section === 'christmas' ? 'Add Christmas offer' : 'Add product';
    document.getElementById('prodId').value = '';
    document.getElementById('prodSection').value = ['coloring', 'christmas'].includes(section) ? section : 'shop';
  }
  updateSectionFields();
  renderColorChips();
  renderProdImgPreview();
  document.getElementById('productModal').classList.add('show');
}
function closeProductModal() { document.getElementById('productModal').classList.remove('show'); }

function addColorChip() {
  const name = document.getElementById('colorName').value.trim();
  const hex = document.getElementById('colorHex').value;
  if (!name) return;
  tempColors.push({ name, hex });
  document.getElementById('colorName').value = '';
  renderColorChips();
}
function renderColorChips() {
  document.getElementById('colorChips').innerHTML = tempColors.map((c, i) => `
    <div class="color-chip"><span class="sw" style="background:${c.hex}"></span>${escHtml(c.name)}<button type="button" onclick="removeColorChip(${i})">✕</button></div>
  `).join('');
}
function removeColorChip(i) { tempColors.splice(i, 1); renderColorChips(); }

document.getElementById('prodImgInput').addEventListener('change', (e) => {
  newImageFiles.push(...Array.from(e.target.files));
  renderProdImgPreview();
});
function renderProdImgPreview() {
  const wrap = document.getElementById('prodImgPreview');
  wrap.innerHTML = '';
  existingImages.forEach((url, i) => {
    const div = document.createElement('div');
    div.className = 'upload-thumb';
    div.innerHTML = `<img src="${url}"><button type="button" class="rm">✕</button>`;
    div.querySelector('.rm').onclick = () => { existingImages.splice(i, 1); renderProdImgPreview(); };
    wrap.appendChild(div);
  });
  newImageFiles.forEach((file, i) => {
    const div = document.createElement('div');
    div.className = 'upload-thumb';
    const img = document.createElement('img');
    const reader = new FileReader();
    reader.onload = () => { img.src = reader.result; };
    reader.readAsDataURL(file);
    div.appendChild(img);
    const rm = document.createElement('button');
    rm.type = 'button'; rm.className = 'rm'; rm.textContent = '✕';
    rm.onclick = () => { newImageFiles.splice(i, 1); renderProdImgPreview(); };
    div.appendChild(rm);
    wrap.appendChild(div);
  });
}

document.getElementById('productForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = document.getElementById('prodName').value.trim();
  const newCategory = document.getElementById('prodNewCategory').value.trim();
  const category = document.getElementById('prodCategory').value;
  const description = document.getElementById('prodDesc').value.trim();
  const price = document.getElementById('prodPrice').value;
  const section = document.getElementById('prodSection').value;
  if (section === 'christmas') {
    const oldP = document.getElementById('prodOldPrice').value;
    if (oldP !== '' && !(parseFloat(oldP) > parseFloat(price))) { toast('The price before must be higher than the price after'); return; }
  }
  const btn = document.getElementById('saveProductBtn');
  setBtnLoading(btn, true);

  const fd = new FormData();
  fd.append('name', name);
  fd.append('nameAr', document.getElementById('prodNameAr').value.trim());
  fd.append('descriptionAr', document.getElementById('prodDescAr').value.trim());
  fd.append('section', section);
  if (section === 'shop') {
    fd.append('category', category);
    fd.append('newCategory', newCategory);
  }
  fd.append('description', description);
  fd.append('price', price);
  if (section === 'christmas') fd.append('oldPrice', document.getElementById('prodOldPrice').value);
  fd.append('colors', JSON.stringify(tempColors));
  if (editingProductId) fd.append('keepImages', JSON.stringify(existingImages));
  newImageFiles.forEach(f => fd.append('images', f));

  try {
    const url = editingProductId ? `/api/admin/products/${editingProductId}` : '/api/admin/products';
    const method = editingProductId ? 'PUT' : 'POST';
    const res = await fetch(url, { method, body: fd });
    const data = await res.json();
    if (!res.ok) { toast(data.error || 'Could not save product'); return; }
    toast(editingProductId ? 'Product updated' : 'Product added');
    closeProductModal();
    await loadCategories();
    await loadProducts();
  } catch (err) {
    toast('Network error — please try again');
  } finally {
    setBtnLoading(btn, false, 'Save product');
  }
});

/* ---------- lightbox ---------- */
function showLightbox(src) {
  document.getElementById('lightboxImg').src = src;
  document.getElementById('lightbox').classList.add('show');
}
function closeLightbox(e) {
  if (e && e.target.closest('img')) return;
  document.getElementById('lightbox').classList.remove('show');
}

/* ---------- categories ---------- */
let adminCategories = [];
async function loadAdminCategories() {
  const res = await fetch('/api/admin/categories');
  if (!res.ok) return;
  adminCategories = await res.json();
  renderAdminCategories();
}
function renderAdminCategories() {
  const tbody = document.getElementById('categoriesTbody');
  if (!adminCategories.length) {
    tbody.innerHTML = `<tr><td colspan="3"><div class="empty-note">No categories yet — add your first one above.</div></td></tr>`;
    return;
  }
  tbody.innerHTML = adminCategories.map(c => `
    <tr data-id="${c.id}">
      <td class="cat-name-cell" style="font-weight:600;">${escHtml(c.name)}</td>
      <td class="mono">${c.productCount}</td>
      <td>
        <div class="admin-actions">
          <button class="btn small ghost" onclick="editCategory(${c.id})">Rename</button>
          <button class="btn small danger-o" onclick="deleteCategory(${c.id})">Delete</button>
        </div>
      </td>
    </tr>`).join('');
}
// refresh everything that shows categories (the product form's dropdown and the product list)
async function refreshCategoryViews() {
  await loadAdminCategories();
  await loadCategories();
  await loadProducts();
}
async function createCategory(e) {
  e.preventDefault();
  const btn = document.getElementById('catCreateBtn');
  setBtnLoading(btn, true);
  try {
    const res = await fetch('/api/admin/categories', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: document.getElementById('catName').value })
    });
    const data = await res.json();
    if (!res.ok) { toast(data.error || 'Could not add category'); return; }
    toast('Category "' + data.name + '" added');
    document.getElementById('categoryForm').reset();
    await refreshCategoryViews();
  } catch (err) {
    toast('Network error — please try again');
  } finally {
    setBtnLoading(btn, false, '+ Add category');
  }
}
function editCategory(id) {
  const c = adminCategories.find(x => x.id === id);
  if (!c) return;
  const row = document.querySelector(`#categoriesTbody tr[data-id="${id}"]`);
  row.querySelector('.cat-name-cell').innerHTML =
    `<input class="field" id="catEditInput" maxlength="60" value="${escHtml(c.name)}" style="max-width:320px;">`;
  row.querySelector('.admin-actions').innerHTML = `
    <button class="btn small accent" onclick="saveCategory(${id})">Save</button>
    <button class="btn small ghost" onclick="renderAdminCategories()">Cancel</button>`;
  const input = document.getElementById('catEditInput');
  input.focus(); input.select();
  input.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') saveCategory(id);
    if (ev.key === 'Escape') renderAdminCategories();
  });
}
async function saveCategory(id) {
  const c = adminCategories.find(x => x.id === id);
  const name = document.getElementById('catEditInput').value;
  if (c && name.trim() === c.name) { renderAdminCategories(); return; }
  const res = await fetch('/api/admin/categories/' + id, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name })
  });
  const data = await res.json();
  if (!res.ok) { toast(data.error || 'Could not rename category'); return; }
  toast('Category renamed');
  await refreshCategoryViews();
}
async function deleteCategory(id) {
  const c = adminCategories.find(x => x.id === id);
  if (!c) return;
  if (c.productCount > 0) {
    toast(`"${c.name}" still has ${c.productCount} product${c.productCount === 1 ? '' : 's'}. Move or delete them first.`);
    return;
  }
  if (!confirm(`Delete the category "${c.name}"? This cannot be undone.`)) return;
  const res = await fetch('/api/admin/categories/' + id, { method: 'DELETE' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { toast(data.error || 'Could not delete category'); return; }
  toast('Category deleted');
  await refreshCategoryViews();
}

/* ---------- promo codes ---------- */
let allPromos = [];
async function loadPromos() {
  const res = await fetch('/api/admin/promos');
  if (!res.ok) return;
  allPromos = await res.json();
  renderPromos();
}
function updatePromoValueLabel() {
  const pct = document.getElementById('promoType').value === 'percent';
  document.getElementById('promoValueLabel').textContent = pct ? 'Percent off' : 'Amount off (JD)';
  const v = document.getElementById('promoValue');
  v.max = pct ? 100 : '';
}
function renderPromos() {
  const tbody = document.getElementById('promosTbody');
  if (!allPromos.length) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-note">No promo codes yet — add your first one above.</div></td></tr>`;
    return;
  }
  const now = Date.now();
  tbody.innerHTML = allPromos.map(p => {
    const expired = p.expiresAt && new Date(p.expiresAt).getTime() < now;
    const used = p.maxUses ? `${p.uses} / ${p.maxUses}` : `${p.uses}`;
    const exhausted = p.maxUses && p.uses >= p.maxUses;
    const state = !p.active ? ['inactive', 'Off'] : expired ? ['rejected', 'Expired'] : exhausted ? ['rejected', 'Used up'] : ['approved', 'Active'];
    return `
      <tr>
        <td class="mono" style="font-weight:600;">${escHtml(p.code)}</td>
        <td>${p.type === 'percent' ? p.value + '% off' : fmtJD(p.value) + ' off'}</td>
        <td>${p.minOrder ? fmtJD(p.minOrder) : '—'}</td>
        <td class="mono">${used}</td>
        <td>${p.expiresAt ? new Date(p.expiresAt).toLocaleDateString() : 'Never'}</td>
        <td><span class="badge-status ${state[0]}">${state[1]}</span></td>
        <td>
          <div class="admin-actions">
            <button class="btn small ghost" onclick="togglePromo('${p.id}', ${!p.active})">${p.active ? 'Turn off' : 'Turn on'}</button>
            <button class="btn small danger-o" onclick="deletePromo('${p.id}')">Delete</button>
          </div>
        </td>
      </tr>`;
  }).join('');
}
async function createPromo(e) {
  e.preventDefault();
  const btn = document.getElementById('promoCreateBtn');
  setBtnLoading(btn, true);
  const body = {
    code: document.getElementById('promoCode').value,
    type: document.getElementById('promoType').value,
    value: document.getElementById('promoValue').value,
    minOrder: document.getElementById('promoMin').value,
    maxUses: document.getElementById('promoMax').value,
    expiresAt: document.getElementById('promoExpiry').value
  };
  try {
    const res = await fetch('/api/admin/promos', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) { toast(data.error || 'Could not add code'); return; }
    toast('Promo code ' + data.code + ' added');
    document.getElementById('promoForm').reset();
    updatePromoValueLabel();
    loadPromos();
  } catch (err) {
    toast('Network error — please try again');
  } finally {
    setBtnLoading(btn, false, '+ Add code');
  }
}
async function togglePromo(id, active) {
  const res = await fetch('/api/admin/promos/' + id, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active })
  });
  if (res.ok) { toast(active ? 'Code turned on' : 'Code turned off'); loadPromos(); }
}
async function deletePromo(id) {
  if (!confirm('Delete this promo code? This cannot be undone.')) return;
  const res = await fetch('/api/admin/promos/' + id, { method: 'DELETE' });
  if (res.ok) { toast('Promo code deleted'); loadPromos(); }
}

/* ---------- boot ---------- */
// Shows a warning if the server is not saving data permanently (no database connected).
async function checkStorage() {
  try {
    const res = await fetch('/api/admin/storage');
    if (!res.ok) return;
    const s = await res.json();
    document.getElementById('storageWarning').classList.toggle('hide', !!s.durable);
  } catch (e) { /* not important enough to bother the admin */ }
}

async function boot() {
  checkStorage();
  await loadCategories();
  await loadAdminCategories();
  await loadProducts();
  await loadOrders();
  await loadCustomRequests();
  await loadGraduation();
  await loadPromos();
}

const savedTheme = localStorage.getItem('tanyatech_theme');
if (savedTheme) document.documentElement.setAttribute('data-theme', savedTheme);
renderThemeIcon();
document.getElementById('themeBtn').addEventListener('click', toggleTheme);
checkSession();
