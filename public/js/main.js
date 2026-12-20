/* TanyaTech — customer storefront logic */

const CART_KEY = 'tanyatech_cart_v1';
let products = [];
let categories = [];
let config = { cliqAlias: 'TANYATECH3D', minOrderJD: 5, freeDeliveryJD: 30 };
let cart = [];
let svcImageFile = null;
let invoiceImageFile = null;
let appliedPromo = null; // { code, discount, total } once a code is accepted

/* ---------- helpers ---------- */
function fmtJD(n) { return fmtMoney(n); } // from i18n.js: JD in English, د.أ in Arabic
function escHtml(s) { return String(s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }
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

/* ---------- nav / theme ---------- */
function goTo(id) {
  document.getElementById('mobileNavPanel').classList.add('hide');
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
// "delivery & returns policy" links: close the checkout and cart, then scroll to the policy section
function goPolicy(e) {
  if (e) e.preventDefault();
  closeCheckout(); closeCart();
  goTo('policy');
}
function toggleMobileNav() {
  document.getElementById('mobileNavPanel').classList.toggle('hide');
}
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

/* ---------- scroll-reveal ---------- */
function initReveal() {
  const targets = document.querySelectorAll('.plate.stat, .pcard, .contact-line');
  const io = new IntersectionObserver((entries) => {
    entries.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('reveal', 'in'); io.unobserve(e.target); }
    });
  }, { threshold: 0.15 });
  targets.forEach(t => { t.classList.add('reveal'); io.observe(t); });
}

/* ---------- data loading ---------- */
async function loadConfig() {
  try {
    config = await (await fetch('/api/config')).json();
  } catch (e) { /* keep defaults */ }
  renderConfigUi();
}
function renderConfigUi() {
  document.getElementById('cliqAliasDisplay').textContent = config.cliqAlias;
  document.getElementById('minOrderStat').querySelector('.n').textContent = config.minOrderJD.toFixed(0) + ' ' + t('cur');
  const free = fmtJD(config.freeDeliveryJD);
  document.getElementById('heroDeliveryText').textContent = t('hero.delivery', { min: free });
  document.getElementById('policyDelivery').textContent = t('policy.delBody', { min: free });
  renderContactWhatsApp();
}
// Shows the business WhatsApp number (from the server settings) as a tappable link in "Get in touch".
function renderContactWhatsApp() {
  const digits = String(config.whatsapp || '').replace(/[^0-9]/g, '');
  const wrap = document.getElementById('contactWaWrap');
  const fallback = document.getElementById('contactWaFallback');
  if (digits.length < 8) { wrap.classList.add('hide'); fallback.classList.remove('hide'); return; }
  // Jordan numbers read nicer in groups: +962 7X XXX XXXX
  const m = digits.match(/^962(7\d)(\d{3})(\d{4})$/);
  const link = document.getElementById('contactWa');
  link.textContent = '+' + (m ? `962 ${m[1]} ${m[2]} ${m[3]}` : digits);
  link.href = 'https://wa.me/' + digits;
  wrap.classList.remove('hide');
  fallback.classList.add('hide');
}
async function loadCategories() {
  categories = await (await fetch('/api/categories')).json();
  renderCategoryUi();
  document.getElementById('categoryFilter').addEventListener('change', renderProducts);
}
function renderCategoryUi() {
  const panel = document.getElementById('catDropdown');
  const sel = document.getElementById('categoryFilter');
  const keep = sel.value || 'all';
  panel.innerHTML = `<button class="navdrop-item" onclick="filterAndGo('all')">${t('prod.allProducts')}</button>` +
    categories.map(c => `<button class="navdrop-item" onclick="filterAndGo('${escHtml(c)}')">${escHtml(c)}</button>`).join('');
  sel.innerHTML = `<option value="all">${t('prod.allCats')}</option>` +
    categories.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
  sel.value = keep;
}
async function loadProducts() {
  products = await (await fetch('/api/products')).json();
  renderProducts();
}
function filterAndGo(cat) {
  document.getElementById('categoryFilter').value = cat;
  renderProducts();
  goTo('products');
}

// Product names/descriptions: Arabic version when the shop is in Arabic and one was entered, otherwise the English one.
function pName(p) { return (currentLang === 'ar' && p.nameAr) ? p.nameAr : p.name; }
function pDesc(p) { return (currentLang === 'ar' && p.descriptionAr) ? p.descriptionAr : p.description; }
const isColoring = p => p.section === 'coloring';
const isChristmas = p => p.section === 'christmas';

// Color the customer has chosen for each product (defaults to the first color).
const selectedColors = {};
function selectedColorIndex(p) {
  const i = p.colors.findIndex(c => c.name === selectedColors[p.id]);
  return i < 0 ? 0 : i;
}
function swatchesHtml(p) {
  const sel = selectedColorIndex(p);
  return `<div class="swatches" data-pid="${p.id}" role="radiogroup" aria-label="${escHtml(t('prod.color'))}">
    ${p.colors.map((c, i) => `<button type="button" class="swatch${i === sel ? ' selected' : ''}" style="background:${c.hex}"
      title="${escHtml(c.name)}" aria-label="${escHtml(c.name)}" role="radio" aria-checked="${i === sel}"
      onclick="selectColor('${p.id}', ${i})"></button>`).join('')}
    <span class="swatch-name">${escHtml(p.colors[sel].name)}</span>
  </div>`;
}
function selectColor(productId, i) {
  const p = products.find(x => x.id === productId);
  if (!p || !p.colors[i]) return;
  selectedColors[productId] = p.colors[i].name;
  const box = document.querySelector(`.swatches[data-pid="${productId}"]`);
  if (!box) return;
  box.querySelectorAll('.swatch').forEach((el, idx) => {
    el.classList.toggle('selected', idx === i);
    el.setAttribute('aria-checked', String(idx === i));
  });
  box.querySelector('.swatch-name').textContent = p.colors[i].name;
}

function productCardHtml(p) {
  return `
    <div class="plate pcard">
      <div class="thumb"><img src="${p.images[0] || placeholderFor(p)}" alt="${escHtml(pName(p))}" loading="lazy"></div>
      ${isColoring(p) ? '' : `<div class="cat mono">${escHtml(p.category)}</div>`}
      <h3>${escHtml(pName(p))}</h3>
      <p class="desc">${escHtml(pDesc(p))}</p>
      ${!p.colors.length ? '' : isColoring(p)
        ? `<div class="swatches">${p.colors.map(c => `<span class="swatch" style="background:${c.hex}" title="${escHtml(c.name)}"></span>`).join('')}</div>`
        : swatchesHtml(p)}
      <div class="pcard-foot">
        <span class="price">${fmtJD(p.price)}</span>
        <button class="btn small accent" onclick="addToCart('${p.id}')">${t('prod.add')}</button>
      </div>
    </div>`;
}

// "Tanya Coloring" section: only products the admin put in that section
function renderColoring() {
  const grid = document.getElementById('coloringGrid');
  const list = products.filter(isColoring);
  grid.innerHTML = list.length
    ? list.map(productCardHtml).join('')
    : `<div class="empty-note" style="grid-column:1/-1;">${t('coloring.empty')}</div>`;
  initReveal();
}

/* ---------- Christmas offers (red strip at the top) ---------- */
function xmasCardHtml(p) {
  const hasOld = p.oldPrice && p.oldPrice > p.price;
  const pct = hasOld ? Math.round((1 - p.price / p.oldPrice) * 100) : 0;
  return `
    <article class="xmas-card">
      <div class="xmas-thumb">
        <img src="${p.images[0] || placeholderFor(p)}" alt="${escHtml(pName(p))}" loading="lazy">
        ${pct > 0 ? `<span class="xmas-off">${escHtml(t('xmas.save', { pct }))}</span>` : ''}
      </div>
      <h3>${escHtml(pName(p))}</h3>
      <p class="desc">${escHtml(pDesc(p))}</p>
      ${p.colors.length ? swatchesHtml(p) : ''}
      <div class="xmas-foot">
        <div class="xmas-prices">
          ${hasOld ? `<s class="xmas-old"><span class="sr-only">${escHtml(t('xmas.was'))} </span>${fmtJD(p.oldPrice)}</s>` : ''}
          <span class="xmas-new"><span class="sr-only">${escHtml(t('xmas.now'))} </span>${fmtJD(p.price)}</span>
        </div>
        <button class="btn small accent" onclick="addToCart('${p.id}')">${t('prod.add')}</button>
      </div>
    </article>`;
}
function xmasStepPx(track) {
  const card = track.querySelector('.xmas-card');
  if (!card) return 0;
  const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
  return card.getBoundingClientRect().width + gap;
}
function xmasIndex(track) {
  const step = xmasStepPx(track);
  return step ? Math.round(Math.abs(track.scrollLeft) / step) : 0;
}
function xmasUpdateDots() {
  const track = document.getElementById('xmasTrack');
  const idx = xmasIndex(track);
  document.querySelectorAll('#xmasDots button').forEach((d, i) => d.classList.toggle('on', i === idx));
}
// dir = 1 goes forward in reading direction (right in English, left in Arabic)
function xmasStep(dir, auto) {
  const track = document.getElementById('xmasTrack');
  const step = xmasStepPx(track);
  if (!step) return;
  const rtl = document.documentElement.dir === 'rtl';
  const atEnd = Math.abs(track.scrollLeft) + track.clientWidth >= track.scrollWidth - 4;
  const atStart = Math.abs(track.scrollLeft) < 4;
  if (dir > 0 && atEnd) track.scrollTo({ left: 0, behavior: 'smooth' });          // loop back to the first offer
  else if (dir < 0 && atStart) track.scrollTo({ left: rtl ? -track.scrollWidth : track.scrollWidth, behavior: 'smooth' });
  else track.scrollBy({ left: dir * step * (rtl ? -1 : 1), behavior: 'smooth' });
  if (!auto) xmasPauseFor(8000);
}
function xmasGoTo(i) {
  const track = document.getElementById('xmasTrack');
  const rtl = document.documentElement.dir === 'rtl';
  track.scrollTo({ left: i * xmasStepPx(track) * (rtl ? -1 : 1), behavior: 'smooth' });
  xmasPauseFor(8000);
}
let xmasPausedUntil = 0, xmasHover = false, xmasTimer = null;
function xmasPauseFor(ms) { xmasPausedUntil = Date.now() + ms; }
function xmasStartAuto() {
  if (xmasTimer || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  xmasTimer = setInterval(() => {
    const sec = document.getElementById('christmas');
    if (document.hidden || xmasHover || Date.now() < xmasPausedUntil || sec.classList.contains('hide')) return;
    xmasStep(1, true);
  }, 4000);
}
function renderChristmas() {
  const sec = document.getElementById('christmas');
  const track = document.getElementById('xmasTrack');
  const list = products.filter(isChristmas);
  sec.classList.toggle('hide', !list.length);   // nothing to show = the strip is not on the page at all
  if (!list.length) return;
  track.innerHTML = list.map(xmasCardHtml).join('');
  track.scrollLeft = 0;
  document.getElementById('xmasDots').innerHTML = list.length > 1 && list.length <= 14
    ? list.map((p, i) => `<button type="button" aria-label="${i + 1}" onclick="xmasGoTo(${i})"></button>`).join('') : '';
  document.querySelector('.xmas-nav').classList.toggle('hide', list.length < 2);
  xmasUpdateDots();
  xmasStartAuto();
}
(function initChristmasEvents() {
  const track = document.getElementById('xmasTrack');
  track.addEventListener('scroll', () => requestAnimationFrame(xmasUpdateDots), { passive: true });
  track.addEventListener('mouseenter', () => { xmasHover = true; });
  track.addEventListener('mouseleave', () => { xmasHover = false; });
  track.addEventListener('focusin', () => xmasPauseFor(10000));
  track.addEventListener('touchstart', () => xmasPauseFor(10000), { passive: true });
  track.addEventListener('keydown', e => {
    const rtl = document.documentElement.dir === 'rtl';
    if (e.key === 'ArrowRight') { e.preventDefault(); xmasStep(rtl ? -1 : 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); xmasStep(rtl ? 1 : -1); }
  });
})();

function renderProducts() {
  renderColoring();
  renderChristmas();
  const cat = document.getElementById('categoryFilter').value;
  const grid = document.getElementById('productGrid');
  const list = products.filter(p => !isColoring(p) && !isChristmas(p) && (cat === 'all' || p.category === cat));
  if (!list.length) {
    grid.innerHTML = `<div class="empty-note" style="grid-column:1/-1;">${t('prod.empty')}</div>`;
    return;
  }
  // Group the products under a header for each category (in the order the categories are set up in the admin).
  const names = categories.filter(c => list.some(p => p.category === c));
  list.forEach(p => { const c = p.category || ''; if (!names.includes(c)) names.push(c); });   // products whose category is not in the list
  grid.innerHTML = names.map(c => {
    const group = list.filter(p => (p.category || '') === c);
    return `<div class="cat-head" role="heading" aria-level="3"><span class="cat-name">${escHtml(c || t('prod.other'))}</span><span class="cat-count mono">${group.length}</span></div>`
      + group.map(productCardHtml).join('');
  }).join('');
  initReveal();
}
function placeholderFor(p) {
  const hex = (p.colors[0] && p.colors[0].hex) || '#2860C0';
  const label = p.name.slice(0, 12).toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><rect width="300" height="300" fill="${hex}"/><polygon points="150,60 225,100 225,200 150,240 75,200 75,100" fill="none" stroke="rgba(255,255,255,.85)" stroke-width="3"/><text x="150" y="272" font-family="monospace" font-size="15" fill="rgba(255,255,255,.85)" text-anchor="middle">${label}</text></svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

/* ---------- cart ---------- */
function loadCart() { try { cart = JSON.parse(localStorage.getItem(CART_KEY)) || []; } catch (e) { cart = []; } }
function saveCart() { localStorage.setItem(CART_KEY, JSON.stringify(cart)); renderCartCount(); }
function renderCartCount() {
  const n = cart.reduce((s, c) => s + c.qty, 0);
  const el = document.getElementById('cartCount');
  el.textContent = n;
  el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
}
function cartSubtotal() {
  return cart.reduce((sum, item) => {
    const p = products.find(x => x.id === item.productId);
    return sum + (p ? p.price * item.qty : 0);
  }, 0);
}
function addToCart(productId) {
  const p = products.find(x => x.id === productId);
  if (!p) return;
  const color = (!isColoring(p) && p.colors.length) ? p.colors[selectedColorIndex(p)].name : null;
  const existing = cart.find(c => c.productId === productId && c.color === color);
  if (existing) existing.qty += 1;
  else cart.push({ productId, color, qty: 1 });
  saveCart();
  toast(t('prod.added', { name: pName(p) }));
  openCart();
  revalidatePromo();
}
function renderCart() {
  const body = document.getElementById('cartBody');
  if (!cart.length) {
    body.innerHTML = `<div class="empty-note">${t('cart.empty')}</div>`;
  } else {
    body.innerHTML = cart.map((item, idx) => {
      const p = products.find(x => x.id === item.productId);
      if (!p) return '';
      return `
        <div class="cart-row">
          <div class="thumb"><img src="${p.images[0] || placeholderFor(p)}"></div>
          <div class="info">
            <h4>${escHtml(pName(p))}</h4>
            <div class="meta">${item.color ? escHtml(item.color) + ' · ' : ''}${fmtJD(p.price)}</div>
            <div class="qty-ctrl">
              <button onclick="changeQty(${idx}, -1)">−</button>
              <span class="n">${item.qty}</span>
              <button onclick="changeQty(${idx}, 1)">+</button>
              <button class="rm-line" onclick="removeFromCart(${idx})">${t('cart.remove')}</button>
            </div>
          </div>
        </div>`;
    }).join('');
  }
  const sub = cartSubtotal();
  document.getElementById('cartSubtotal').textContent = fmtJD(sub);
  renderPromoTotals();
  const belowMin = sub > 0 && sub < config.minOrderJD;
  const note = document.getElementById('minOrderNote');
  note.classList.toggle('hide', !belowMin);
  if (belowMin) note.textContent = t('cart.minNote', { min: fmtJD(config.minOrderJD), more: fmtJD(config.minOrderJD - sub) });
  document.getElementById('checkoutBtn').disabled = cart.length === 0 || sub < config.minOrderJD;

  // free delivery is judged on the amount actually paid (after any promo code)
  const pay = cartTotal();
  const hasItems = cart.length > 0 && sub > 0;
  const isFree = hasItems && pay >= config.freeDeliveryJD;
  document.getElementById('deliveryRow').classList.toggle('hide', !isFree);
  const dn = document.getElementById('deliveryNote');
  dn.classList.toggle('hide', !hasItems || isFree);
  if (hasItems && !isFree) dn.textContent = t('cart.deliveryNote', { more: fmtJD(config.freeDeliveryJD - pay) });
}
/* ---------- promo codes ---------- */
function cartItemsPayload() {
  return cart.map(item => ({ productId: item.productId, color: item.color, qty: item.qty }));
}
// Amount the customer actually pays (after any applied promo).
function cartTotal() {
  return appliedPromo ? Math.max(0, cartSubtotal() - appliedPromo.discount) : cartSubtotal();
}
function renderPromoTotals() {
  const has = !!appliedPromo;
  document.getElementById('discountRow').classList.toggle('hide', !has);
  document.getElementById('totalRow').classList.toggle('hide', !has);
  if (has) {
    document.getElementById('discountLabel').textContent = t('cart.promoLabel', { code: appliedPromo.code });
    document.getElementById('cartDiscount').textContent = fmtMoney(appliedPromo.discount, '-');
    document.getElementById('cartTotal').textContent = fmtJD(cartTotal());
  }
}
// The message is remembered as a key (not finished text) so it can be re-translated when the language changes.
let promoMsgState = null; // { key, vars, ok } | { raw, ok } | null
function setPromoMsg(spec, ok) {
  promoMsgState = spec ? Object.assign({ ok: !!ok }, spec) : null;
  renderPromoMsg();
}
function renderPromoMsg() {
  const el = document.getElementById('promoMsg');
  const st = promoMsgState;
  // vars may hold functions so money is formatted in the current language at draw time
  const vars = st && st.vars ? Object.fromEntries(Object.entries(st.vars).map(([k, v]) => [k, typeof v === 'function' ? v() : v])) : null;
  const text = !st ? '' : (st.key ? t(st.key, vars) : st.raw);
  el.textContent = text;
  el.classList.toggle('hide', !text);
  el.classList.toggle('ok', !!(st && st.ok));
}
function promoApplied(data) { return { key: 'promo.applied', vars: { code: data.code, amount: () => fmtJD(data.discount) } }; }
async function applyPromo() {
  if (appliedPromo) { removePromo(); return; }
  const code = document.getElementById('promoInput').value.trim();
  if (!code) { setPromoMsg({ key: 'promo.enter' }, false); return; }
  const btn = document.getElementById('promoApplyBtn');
  btn.disabled = true;
  try {
    const res = await fetch('/api/promo/validate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, items: cartItemsPayload() })
    });
    const data = await res.json();
    if (!res.ok) { setPromoMsg({ raw: tServer(data.error, 'promo.fail') }, false); return; }
    appliedPromo = { code: data.code, discount: data.discount };
    syncPromoUi();
    setPromoMsg(promoApplied(data), true);
    renderCart();
  } catch (e) {
    setPromoMsg({ key: 'err.network' }, false);
  } finally {
    btn.disabled = false;
  }
}
function removePromo() {
  appliedPromo = null;
  document.getElementById('promoInput').value = '';
  syncPromoUi();
  setPromoMsg(null);
  renderCart();
}
function syncPromoUi() {
  const input = document.getElementById('promoInput');
  input.disabled = !!appliedPromo;
  if (appliedPromo) input.value = appliedPromo.code;
  document.getElementById('promoApplyBtn').textContent = appliedPromo ? t('cart.removePromo') : t('cart.apply');
}
// The cart changed, so a previously accepted discount may no longer be right: re-check it quietly.
async function revalidatePromo() {
  if (!appliedPromo) return;
  if (!cart.length) { removePromo(); return; }
  try {
    const res = await fetch('/api/promo/validate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: appliedPromo.code, items: cartItemsPayload() })
    });
    const data = await res.json();
    if (!res.ok) { removePromo(); setPromoMsg({ raw: tServer(data.error, 'promo.fail') }, false); return; }
    appliedPromo = { code: data.code, discount: data.discount };
    setPromoMsg(promoApplied(data), true);
    renderCart();
  } catch (e) { /* keep showing the last known discount; the server re-checks at order time */ }
}

function changeQty(idx, delta) {
  cart[idx].qty += delta;
  if (cart[idx].qty <= 0) cart.splice(idx, 1);
  saveCart(); renderCart(); revalidatePromo();
}
function removeFromCart(idx) { cart.splice(idx, 1); saveCart(); renderCart(); revalidatePromo(); }
function openCart() {
  renderCart();
  document.getElementById('cartDrawer').classList.add('show');
  document.getElementById('overlay').classList.add('show');
}
function closeCart() {
  document.getElementById('cartDrawer').classList.remove('show');
  document.getElementById('overlay').classList.remove('show');
}

/* ---------- checkout ---------- */
function openCheckout() {
  if (cart.length === 0 || cartSubtotal() < config.minOrderJD) return;
  document.getElementById('checkoutModal').classList.add('show');
  goCheckoutStep(1);
}
function closeCheckout() { document.getElementById('checkoutModal').classList.remove('show'); }
function goCheckoutStep(n) {
  [1,2,3,4].forEach(i => document.getElementById('checkoutStep' + i).classList.toggle('hide', i !== n));
  [1,2,3].forEach(i => { const d = document.getElementById('dot'+i); if (d) d.classList.toggle('active', i <= n && n < 4); });
  if (n === 2) {
    const phone = document.getElementById('orderPhone').value.trim();
    if (!phone) { goCheckoutStep(1); return; }
    document.getElementById('payAmount').textContent = fmtJD(cartTotal());
  }
}

document.getElementById('invoiceInput').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  invoiceImageFile = file;
  const reader = new FileReader();
  reader.onload = () => {
    document.getElementById('invoicePreview').innerHTML =
      `<div class="upload-thumb"><img src="${reader.result}"><button type="button" class="rm" onclick="clearInvoiceImage()">✕</button></div>`;
    document.getElementById('placeOrderBtn').disabled = false;
  };
  reader.readAsDataURL(file);
});
function clearInvoiceImage() {
  invoiceImageFile = null;
  document.getElementById('invoicePreview').innerHTML = '';
  document.getElementById('placeOrderBtn').disabled = true;
}

let lastOrderId = '';
function renderConfirmBody() {
  const el = document.getElementById('confirmBody');
  if (!el || !lastOrderId) return;
  // order id is wrapped so it stays left-to-right inside Arabic text
  const html = t('co.sentBody', { id: '@@ID@@' });
  el.innerHTML = escHtml(html).replace('@@ID@@', `<span class="mono" dir="ltr">${escHtml(lastOrderId)}</span>`);
}
async function placeOrder() {
  if (!invoiceImageFile) return;
  const phone = document.getElementById('orderPhone').value.trim();
  const items = cartItemsPayload();
  const btn = document.getElementById('placeOrderBtn');
  setBtnLoading(btn, true);

  const fd = new FormData();
  fd.append('phone', phone);
  fd.append('items', JSON.stringify(items));
  if (appliedPromo) fd.append('promoCode', appliedPromo.code);
  fd.append('invoiceImage', invoiceImageFile);

  try {
    const res = await fetch('/api/orders', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) { toast(tServer(data.error, 'co.fail')); setBtnLoading(btn, false, t('co.place')); return; }

    cart = [];
    saveCart();
    removePromo();
    lastOrderId = data.order.id;
    renderConfirmBody();
    goCheckoutStep(4);
    window.open(data.whatsapp, '_blank');
    document.getElementById('orderPhone').value = '';
    clearInvoiceImage();
  } catch (e) {
    toast(t('err.network'));
  } finally {
    setBtnLoading(btn, false, t('co.place'));
  }
}

/* ---------- services / custom requests ---------- */
document.getElementById('svcImgInput').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  svcImageFile = file;
  const reader = new FileReader();
  reader.onload = () => {
    document.getElementById('svcImgPreview').innerHTML =
      `<div class="upload-thumb"><img src="${reader.result}"><button type="button" class="rm" onclick="clearSvcImage()">✕</button></div>`;
  };
  reader.readAsDataURL(file);
});
function clearSvcImage() {
  svcImageFile = null;
  document.getElementById('svcImgPreview').innerHTML = '';
}

document.getElementById('customForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const phone = document.getElementById('svcPhone').value.trim();
  const description = document.getElementById('svcDesc').value.trim();
  const btn = document.getElementById('svcSubmitBtn');
  setBtnLoading(btn, true);

  const fd = new FormData();
  fd.append('phone', phone);
  fd.append('description', description);
  if (svcImageFile) fd.append('image', svcImageFile);

  try {
    const res = await fetch('/api/custom-requests', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) { toast(tServer(data.error, 'err.sendFail')); return; }
    toast(t('svc.sent'));
    window.open(data.whatsapp, '_blank');
    document.getElementById('customForm').reset();
    clearSvcImage();
  } catch (err) {
    toast(t('err.network'));
  } finally {
    setBtnLoading(btn, false, t('svc.send'));
  }
});

/* ---------- graduation projects ---------- */
const GRAD_MAX_BYTES = 25 * 1024 * 1024;
let gradFile = null, gradDoneId = '', gradDoneWa = '';
function fmtBytes(n) {
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + ' KB';
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}
function renderGradFile() {
  const chip = document.getElementById('gradFileChip');
  chip.innerHTML = gradFile
    ? `<div class="file-chip"><span class="fname">${escHtml(gradFile.name)}</span><span class="fsize mono" dir="ltr">${fmtBytes(gradFile.size)}</span>
        <button type="button" class="rm" aria-label="${escHtml(t('grad.remove'))}" onclick="clearGradFile()">✕</button></div>`
    : '';
}
function clearGradFile() {
  gradFile = null;
  document.getElementById('gradFileInput').value = '';
  renderGradFile();
}
document.getElementById('gradFileInput').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  if (!/\.stl$/i.test(file.name)) { toast(t('grad.badFile')); e.target.value = ''; return; }
  if (file.size > GRAD_MAX_BYTES) { toast(t('grad.tooBig')); e.target.value = ''; return; }
  gradFile = file;
  renderGradFile();
});
function renderGradDone() {
  document.getElementById('gradDoneBody').textContent = t('grad.doneBody', { id: gradDoneId });
  document.getElementById('gradWaBtn').href = gradDoneWa || '#';
}
function gradAnother() {
  document.getElementById('gradDone').classList.add('hide');
  document.getElementById('gradFormWrap').classList.remove('hide');
}
document.getElementById('gradForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const phone = document.getElementById('gradPhone').value.trim();
  const description = document.getElementById('gradDesc').value.trim();
  if (!phone) { toast(tServer('Phone number is required')); document.getElementById('gradPhone').focus(); return; }
  if (!description) { toast(tServer('Description is required')); document.getElementById('gradDesc').focus(); return; }
  const btn = document.getElementById('gradSubmitBtn');
  setBtnLoading(btn, true);

  const fd = new FormData();
  fd.append('phone', phone);
  fd.append('description', description);
  if (gradFile) fd.append('stl', gradFile);

  try {
    const res = await fetch('/api/graduation-requests', { method: 'POST', body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast(tServer(data.error, 'err.sendFail')); return; }
    gradDoneId = data.request.id;
    gradDoneWa = data.whatsapp;
    document.getElementById('gradForm').reset();
    clearGradFile();
    document.getElementById('gradFormWrap').classList.add('hide');
    document.getElementById('gradDone').classList.remove('hide');
    renderGradDone();
  } catch (err) {
    toast(t('err.network'));
  } finally {
    setBtnLoading(btn, false, t('grad.send'));
  }
});

/* ---------- overlay click-to-close ---------- */
document.getElementById('overlay').addEventListener('click', () => { closeCart(); closeCheckout(); });

/* ---------- init ---------- */
/* ---------- flying background ---------- */
// Isometric cubes and the logo's "T" drift up the page, tumbling slowly.
const SKY_CUBE = '<svg viewBox="0 0 100 100"><polygon class="ft" points="50,6 94,28 50,50 6,28"/><polygon class="fl" points="6,28 50,50 50,96 6,74"/><polygon class="fr" points="94,28 50,50 50,96 94,74"/></svg>';
const SKY_WIRE = '<svg viewBox="0 0 100 100"><polygon class="fo" points="50,6 94,28 94,74 50,96 6,74 6,28"/><polyline class="fo" points="6,28 50,50 94,28"/><line class="fo" x1="50" y1="50" x2="50" y2="96"/></svg>';
const SKY_T = '<svg viewBox="0 0 100 100"><polygon class="ft" points="8,34 62,20 92,34 38,48"/><polygon class="fl" points="8,34 38,48 38,60 8,46"/><polygon class="fr" points="38,48 92,34 92,46 38,60"/><polygon class="ft" points="34,56 56,48 56,86 34,94"/><polygon class="fr" points="56,48 70,54 70,92 56,86"/></svg>';
function initSky() {
  const layer = document.getElementById('skyLayer');
  if (!layer) return;
  const small = window.innerWidth < 700;
  const count = small ? 9 : 18;
  const shapes = [SKY_CUBE, SKY_CUBE, SKY_WIRE, SKY_T];
  const rnd = (a, b) => a + Math.random() * (b - a);
  let html = '';
  for (let i = 0; i < count; i++) {
    const far = Math.random() < 0.45;              // far ones: small, faint, blurred, slow
    const size = far ? rnd(22, 44) : rnd(48, 96);
    const dur = far ? rnd(34, 52) : rnd(20, 32);
    const shape = shapes[i % shapes.length];
    html += `<div class="flyer${far ? ' blur' : ''}" style="--x:${rnd(-2, 96).toFixed(1)}%;--s:${size.toFixed(0)}px;--dur:${dur.toFixed(1)}s;--delay:${(-rnd(0, dur)).toFixed(1)}s;--drift:${rnd(-120, 120).toFixed(0)}px;--rot:${rnd(14, 55).toFixed(0)}deg;--spin:${rnd(5, 9).toFixed(1)}s;--o:${(far ? rnd(.18, .3) : rnd(.28, .45)).toFixed(2)};--still:${rnd(5, 90).toFixed(0)}%">${shape}</div>`;
  }
  layer.innerHTML = html;
  // gentle parallax: the whole sky shifts a little as the page scrolls
  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { layer.style.transform = `translate3d(0, ${(-window.scrollY * 0.08).toFixed(1)}px, 0)`; ticking = false; });
  }, { passive: true });
}

// Called by i18n.js after the language is switched: redraw everything that was built from JavaScript.
function onLangChange() {
  renderConfigUi();
  renderCategoryUi();
  renderProducts();
  renderCart();
  syncPromoUi();
  renderPromoMsg();
  renderConfirmBody();
  renderGradFile();
  renderGradDone();
  renderLangBtn();
}
function renderLangBtn() {
  const b = document.getElementById('langBtn');
  if (b) b.classList.toggle('is-ar', currentLang === 'ar');
}

async function init() {
  applyI18n();
  initSky();
  const savedTheme = localStorage.getItem('tanyatech_theme');
  if (savedTheme) document.documentElement.setAttribute('data-theme', savedTheme);
  renderThemeIcon();
  document.getElementById('themeBtn').addEventListener('click', toggleTheme);
  document.getElementById('yearNow').textContent = new Date().getFullYear();
  loadCart();
  renderCartCount();
  await loadConfig();
  await loadCategories();
  await loadProducts();
  initReveal();
}
init();
