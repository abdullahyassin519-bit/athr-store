/* ATHR storefront — vanilla JS SPA (no framework, fast on mid-range phones) */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get: (k, d) => { try { const v = localStorage.getItem('athr_' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem('athr_' + k, JSON.stringify(v)); } catch {} },
  };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  const S = {
    lang: document.documentElement.lang === 'en' ? 'en' : 'ar',
    cur: store.get('cur', 'SAR'),
    boot: null, user: null,
    cart: store.get('cart', null) || { id: uid(), items: [] },
    wish: store.get('wish', []),
    viewed: store.get('viewed', []),
    dna: store.get('dna', null),
    utm: store.get('utm', null),
    cleanup: [],
  };
  const T = (k, ...a) => { const d = I18N[S.lang]; let v = d[k]; if (v === undefined) v = I18N.en[k]; if (v === undefined) return k; return typeof v === 'function' ? v(...a) : v; };
  const L = (o, base) => (o ? o[`${base}_${S.lang}`] || o[`${base}_en`] || '' : '');
  const errMsg = (e) => (e && e.error && I18N[S.lang].errors[e.error]) || (e && e.error === 'validation' ? T('err_validation') : e && e.error === 'cart_errors' ? T('err_stock') : T('err_generic'));

  // ---------- API ----------
  async function api(path, opts = {}) {
    const o = { method: opts.method || 'GET', headers: { 'x-athr': '1' }, credentials: 'same-origin' };
    if (opts.body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opts.body); }
    const r = await fetch(path, o);
    let j = null; try { j = await r.json(); } catch {}
    if (!r.ok) throw Object.assign({ status: r.status }, j || { error: 'network' });
    return j;
  }
  const track = (type, extra = {}) => {
    const u = S.utm || {};
    api('/api/events', { method: 'POST', body: { type, source: u.utm_source, campaign: u.utm_campaign || u.ref, ...extra } }).catch(() => {});
    if (window.gtag) window.gtag('event', type, extra);
    if (window.fbq && ({ add_to_cart: 'AddToCart', product_view: 'ViewContent', checkout_start: 'InitiateCheckout' })[type]) window.fbq('track', ({ add_to_cart: 'AddToCart', product_view: 'ViewContent', checkout_start: 'InitiateCheckout' })[type]);
  };

  // ---------- money ----------
  function money(sar, opts = {}) {
    const cur = opts.sar ? 'SAR' : S.cur;
    const rate = (S.boot && S.boot.currencies[cur]) || 1;
    const v = Number(sar) * rate;
    try {
      return new Intl.NumberFormat(S.lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-US', { style: 'currency', currency: cur, maximumFractionDigits: v % 1 && cur !== 'SAR' ? 2 : (Number(sar) % 1 ? 2 : 0) }).format(v);
    } catch { return `${cur} ${v.toFixed(2)}`; }
  }

  // ---------- art ----------
  function visual(p, opts = {}) {
    const color = opts.color || (p.colors && p.colors[0] && p.colors[0].hex) || (p.variants && p.variants[0] && p.variants[0].color_hex) || '#151514';
    const view = opts.view || 'front';
    if (view === 'front' && !opts.forceArt && p.image_ids && p.image_ids.length) return `<img src="/img/${p.image_ids[0]}?w=${opts.w || 800}" alt="${esc(L(p, 'name'))}" loading="lazy" decoding="async">`;
    return AthrArt.render(p.art, { color, view, custom: opts.custom, label: opts.label || 'Athr', alt: L(p, 'name') });
  }

  // ---------- toasts ----------
  function toast(msg, opts = {}) {
    const el = document.createElement('div');
    el.className = 'toast' + (opts.err ? ' err' : '');
    el.innerHTML = `<span>${esc(msg)}</span>${opts.action ? `<a href="#" data-act>${esc(opts.action)}</a>` : ''}`;
    if (opts.onAction) el.querySelector('[data-act]').onclick = (e) => { e.preventDefault(); opts.onAction(); el.remove(); };
    $('#toasts').appendChild(el);
    setTimeout(() => { el.style.transition = 'opacity .4s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 400); }, opts.ms || 3600);
  }

  // ---------- icons ----------
  const I = {
    heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>',
    x: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    truck: '<svg viewBox="0 0 24 24"><path d="M3 6h11v10H3zM14 9h4l3 3v4h-7"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/></svg>',
    cash: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="1"/><circle cx="12" cy="12" r="2.5"/></svg>',
    ret: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 3-6.2M4 4v4h4"/></svg>',
    lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="1"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    home: '<svg viewBox="0 0 24 24"><path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/></svg>',
    grid: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/></svg>',
    needle: '<svg viewBox="0 0 24 24"><path d="M4 20 18 6M15 4l5 5M6 12c2-1 4 1 3 3s1 4 3 3"/></svg>',
    bag: '<svg viewBox="0 0 24 24"><path d="M5 8h14l-1 13H6L5 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
    user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
    filter: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 6h16M7 12h10M10 18h4"/></svg>',
  };

  // ---------- layout chrome ----------
  function renderChrome() {
    const b = S.boot;
    $('#announce').textContent = L(b, 'announcement');
    const drop = b.collections.find((c) => c.is_drop);
    const nav = [['/shop', T('shop')], ['/shop?gender=men', T('men')], ['/shop?gender=women', T('women')], ['/drops', T('drops'), drop && 'hot'], ['/atelier', T('atelier')], ['/story', T('story')]];
    $('#navD').innerHTML = nav.map(([h, t, c]) => `<a href="${h}" data-link class="${c || ''}">${esc(t)}</a>`).join('');
    $('#langBtn').textContent = S.lang === 'ar' ? 'EN' : 'عربي';
    $('#curSel').innerHTML = Object.keys(b.currencies).map((c) => `<option ${c === S.cur ? 'selected' : ''}>${c}</option>`).join('');
    $('#tabbar').innerHTML = `<a href="/" data-link data-tab="/">${I.home}<span>${T('home')}</span></a><a href="/shop" data-link data-tab="/shop">${I.grid}<span>${T('shop')}</span></a><a href="/atelier" data-link data-tab="/atelier">${I.needle}<span>${T('atelier')}</span></a><a href="/account" data-link data-tab="/account">${I.user}<span>${T('account')}</span></a><button id="bagTab">${I.bag}<span>${T('bag')}</span><span class="badge" data-count="bag"></span></button>`;
    $('#bagTab').onclick = openCart;
    $('#ftr').innerHTML = `<div class="wrap"><div class="ftr-grid">
      <div><p class="ftr-big">${T('footer_big')}</p><p style="max-width:380px;color:rgba(239,234,224,.7)">${T('news_d')}</p>
        <form class="inline-form" id="newsF" style="color:var(--bone)"><label class="sr" for="newsE">${T('email_ph')}</label><input id="newsE" type="email" required placeholder="${T('email_ph')}" autocomplete="email"><button>${T('subscribe')}</button></form></div>
      <div><h4>${T('shop')}</h4>${b.categories.map((c) => `<a href="/shop?cat=${c.slug}" data-link>${esc(L(c, 'name'))}</a>`).join('')}</div>
      <div><h4>${T('company')}</h4><a href="/story" data-link>${T('story')}</a><a href="/drops" data-link>${T('drops')}</a><a href="/atelier" data-link>${T('atelier')}</a><a href="/vote" data-link>${T('vote')}</a><a href="/dna" data-link>${T('dna')}</a></div>
      <div><h4>${T('help')}</h4><a href="/track" data-link>${T('faq')}</a><a href="/page/returns" data-link>${T('returns')}</a><a href="/page/shipping" data-link>${T('shipping')}</a><a href="/page/privacy" data-link>${T('privacy')}</a><a href="/page/terms" data-link>${T('terms')}</a></div>
    </div><div class="ftr-bottom"><span>© ${new Date().getFullYear()} ATHR · أثر — ${T('rights')}</span><span>${T('made_in')}${b.vat_number ? ' · VAT ' + esc(b.vat_number) : ''}</span></div></div>`;
    $('#newsF').onsubmit = async (e) => { e.preventDefault(); try { await api('/api/newsletter', { method: 'POST', body: { email: $('#newsE').value, source: 'footer' } }); $('#newsE').value = ''; toast(T('subscribed')); } catch (er) { toast(errMsg(er), { err: true }); } };
    updateCounts();
  }
  function updateCounts(pop) {
    const n = S.cart.items.reduce((s, i) => s + i.qty, 0);
    $$('[data-count=bag]').forEach((b) => { b.textContent = n; b.classList.toggle('on', n > 0); if (pop) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); } });
    $$('[data-count=wish]').forEach((b) => { b.textContent = S.wish.length; b.classList.toggle('on', S.wish.length > 0); });
  }

  // ---------- product card ----------
  function badges(p) {
    const out = [];
    if (p.locked_drop) out.push(`<span class="pill ink">${T('drops')}</span>`);
    if (p.edition_size) out.push(`<span class="pill clay">${T('limited')} · ${p.edition_size - p.editions_sold}/${p.edition_size}</span>`);
    else if (p.stock === 0) out.push(`<span class="pill">${T('sold_out')}</span>`);
    else if (p.compare_price && Number(p.compare_price) > Number(p.price)) out.push(`<span class="pill clay">${T('sale')}</span>`);
    else if (Date.now() - new Date(p.created_at) < 6 * 864e5) out.push(`<span class="pill">${T('new')}</span>`);
    if (p.customizable) out.push(`<span class="pill">${T('custom')}</span>`);
    return out.slice(0, 2).join('');
  }
  function card(p) {
    const c0 = p.colors && p.colors[0] ? p.colors[0].hex : '#151514';
    const sizes = (p.sizes || []).slice().sort(sizeSort);
    return `<article class="card" data-pid="${p.id}" data-slug="${esc(p.slug)}">
      <a href="/p/${esc(p.slug)}" data-link class="card-media" aria-label="${esc(L(p, 'name'))}">${visual(p, { color: c0 })}${p.image_ids && p.image_ids[1] ? `<img class="alt" src="/img/${p.image_ids[1]}?w=800" alt="" loading="lazy">` : AthrArt.render(p.art, { color: c0, view: 'editorial', label: 'Athr' }).replace('<svg ', '<svg class="alt" ')}</a>
      <div class="card-badges">${badges(p)}</div>
      <button class="card-fav ${S.wish.includes(p.id) ? 'on' : ''}" data-fav="${p.id}" aria-label="${T('wishlist')}" aria-pressed="${S.wish.includes(p.id)}">${I.heart}</button>
      ${!p.locked_drop && p.stock > 0 ? `<div class="quick"><div class="quick-t">${T('add')} — ${T('size')}</div><div class="quick-sizes">${sizes.map((s) => `<button data-quick="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>` : ''}
      <div class="card-info"><a href="/p/${esc(p.slug)}" data-link class="card-name">${esc(L(p, 'name'))}</a>
        <div class="card-price num">${p.compare_price && Number(p.compare_price) > Number(p.price) ? `<s>${money(p.compare_price)}</s>` : ''}${money(p.price)}</div>
        <div class="card-meta"><div class="swatches">${(p.colors || []).map((c, i) => `<button class="sw ${i === 0 ? 'on' : ''}" style="background:${esc(c.hex)}" data-sw="${esc(c.hex)}" aria-label="${esc(S.lang === 'ar' ? c.ar : c.en)}"></button>`).join('')}</div>${p.review_count ? `<span class="stars">★ ${p.rating}</span><span>(${p.review_count})</span>` : ''}</div>
        ${p.edition_size ? `<div class="edition-bar"><i style="width:${Math.round((p.editions_sold / p.edition_size) * 100)}%"></i></div>` : ''}
      </div></article>`;
  }
  const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'One size'];
  function sizeSort(a, b) { const ia = SIZE_ORDER.indexOf(a), ib = SIZE_ORDER.indexOf(b); if (ia > -1 && ib > -1) return ia - ib; return parseFloat(a) - parseFloat(b) || String(a).localeCompare(b); }

  // card interactions (delegated)
  document.addEventListener('click', async (e) => {
    const fav = e.target.closest('[data-fav]');
    if (fav) { e.preventDefault(); toggleWish(Number(fav.dataset.fav)); return; }
    const sw = e.target.closest('[data-sw]');
    if (sw) {
      e.preventDefault();
      const c = sw.closest('.card'); const hex = sw.dataset.sw;
      $$('.sw', c).forEach((x) => x.classList.toggle('on', x === sw));
      const p = (S.cardCache || {})[c.dataset.pid];
      if (p) { const m = $('.card-media', c); m.innerHTML = AthrArt.render(p.art, { color: hex }) + AthrArt.render(p.art, { color: hex, view: 'editorial' }).replace('<svg ', '<svg class="alt" '); }
      c.dataset.color = hex; return;
    }
    const q = e.target.closest('[data-quick]');
    if (q) {
      e.preventDefault();
      const c = q.closest('.card');
      try {
        const p = await api('/api/products/' + c.dataset.slug);
        const color = c.dataset.color || p.variants[0].color_hex;
        const v = p.variants.find((x) => x.color_hex === color && x.size === q.dataset.quick && x.stock > 0) || p.variants.find((x) => x.size === q.dataset.quick && x.stock > 0);
        if (!v) return toast(T('out_stock'), { err: true });
        addToCart(p, v, 1);
      } catch (er) { toast(errMsg(er), { err: true }); }
    }
  });
  function cacheCards(list) { S.cardCache = S.cardCache || {}; list.forEach((p) => (S.cardCache[p.id] = p)); }

  // ---------- wishlist ----------
  async function toggleWish(id) {
    const on = !S.wish.includes(id);
    S.wish = on ? [...S.wish, id] : S.wish.filter((x) => x !== id);
    store.set('wish', S.wish); updateCounts();
    $$(`[data-fav="${id}"]`).forEach((b) => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    if (on) track('wishlist_add', { product_id: id });
    if (S.user) api('/api/wishlist/' + id, { method: on ? 'POST' : 'DELETE' }).catch(() => {});
  }

  // ---------- cart ----------
  const saveCart = () => { store.set('cart', S.cart); updateCounts(); syncCart(); };
  const syncCart = debounce(() => {
    const email = (S.user && S.user.email) || store.get('email', undefined);
    api('/api/cart/sync', { method: 'POST', body: { id: S.cart.id, items: S.cart.items.map((i) => ({ variant_id: i.variant_id, qty: i.qty, custom: i.custom || undefined })), email } }).catch(() => {});
  }, 1200);
  function addToCart(p, v, qty, custom) {
    const key = (i) => i.variant_id === v.id && JSON.stringify(i.custom || null) === JSON.stringify(custom || null);
    const ex = S.cart.items.find(key);
    if (ex) ex.qty = Math.min(10, ex.qty + qty);
    else S.cart.items.push({ variant_id: v.id, qty, custom: custom || null, p: { id: p.id, slug: p.slug, name_en: p.name_en, name_ar: p.name_ar, art: p.art, hex: v.color_hex, size: v.size, color_en: v.color_en, color_ar: v.color_ar, price: Number(p.price) + Number(v.price_delta || 0) + (custom ? S.boot.custom_fee : 0), image_id: p.image_ids && p.image_ids[0] } });
    saveCart(); updateCounts(true);
    track('add_to_cart', { product_id: p.id, value: Number(p.price) });
    toast(`${T('added')} — ${L(p, 'name')}`, { action: T('view_bag'), onAction: openCart });
  }
  function lineThumb(i) { return i.p.image_id && !i.custom ? `<img src="/img/${i.p.image_id}?w=200" alt="">` : AthrArt.render(i.p.art, { color: i.p.hex, custom: i.custom }); }

  async function openCart() {
    openDrawer(`<div class="dr-h"><h3 id="drawerTitle">${T('your_bag')} <span class="muted num">(${S.cart.items.reduce((s, i) => s + i.qty, 0)})</span></h3><button class="icon-btn" data-close aria-label="close">${I.x}</button></div><div class="dr-b" id="cartBody"></div><div class="dr-f" id="cartFoot"></div>`);
    renderCartBody();
  }
  async function renderCartBody() {
    const body = $('#cartBody'); const foot = $('#cartFoot');
    if (!body) return;
    if (!S.cart.items.length) {
      body.innerHTML = `<div class="empty" style="padding:60px 0"><p class="disp" style="font-size:40px">${T('empty_bag')}</p><a href="/shop" data-link class="btn ghost" style="margin-top:18px">${T('continue')}</a></div>`;
      foot.innerHTML = ''; return;
    }
    let priced = null;
    try { priced = await api('/api/cart/price', { method: 'POST', body: { items: S.cart.items.map((i) => ({ variant_id: i.variant_id, qty: i.qty, custom: i.custom || undefined })), country: 'SA', city: 'Riyadh' } }); } catch {}
    const errs = priced ? Object.fromEntries(priced.errors.map((e) => [e.variant_id, e])) : {};
    const sub = priced ? priced.subtotal : S.cart.items.reduce((s, i) => s + i.p.price * i.qty, 0);
    const freeOver = priced && priced.zone && priced.zone.free_over;
    body.innerHTML = (freeOver ? `<div class="ship-prog">${sub >= freeOver ? T('free_ship_ok') : T('free_ship_left', money(freeOver - sub))}<div class="bar"><i style="width:${Math.min(100, (sub / freeOver) * 100)}%"></i></div></div>` : '') +
      S.cart.items.map((i, idx) => {
        const line = priced && priced.lines.find((l) => l.variant_id === i.variant_id && JSON.stringify(l.custom || null) === JSON.stringify(i.custom || null));
        const er = errs[i.variant_id];
        return `<div class="line"><a class="th" href="/p/${esc(i.p.slug)}" data-link>${lineThumb(i)}</a><div>
          <div class="t"><a href="/p/${esc(i.p.slug)}" data-link>${esc(L(i.p, 'name'))}</a><span class="num">${money(line ? line.line_total : i.p.price * i.qty)}</span></div>
          <small>${esc(S.lang === 'ar' ? i.p.color_ar : i.p.color_en)} · ${esc(i.p.size)}</small>
          ${i.custom ? `<small>✦ “${esc(i.custom.text)}” · ${T(i.custom.placement)}</small>` : ''}
          ${er ? `<div class="warn">${er.error === 'insufficient_stock' ? T('low_stock', er.available || 0) : errMsg(er)}</div>` : ''}
          <div class="ctl"><div class="qty"><button data-q="${idx}" data-d="-1" aria-label="-">−</button><span class="num">${i.qty}</span><button data-q="${idx}" data-d="1" aria-label="+">+</button></div><button class="rm" data-rm="${idx}">${T('remove')}</button></div>
        </div></div>`;
      }).join('');
    foot.innerHTML = `<div class="sum-line"><span>${T('subtotal')}</span><b class="num">${money(sub)}</b></div><small class="muted">${T('vat_incl')} · ${T('shipping')}: ${T('calc_next')}</small>
      <a href="/checkout" data-link class="btn block" ${priced && priced.errors.length ? 'aria-disabled="true"' : ''}>${T('checkout')} ${I.arrow}</a>
      <div class="trust" style="justify-content:center;margin-top:0"><span>${I.lock}${T('trust4')}</span>${S.boot.cod && S.boot.cod.enabled ? `<span>${I.cash}${T('trust2')}</span>` : ''}</div>`;
    body.onclick = (e) => {
      const q = e.target.closest('[data-q]'); const rm = e.target.closest('[data-rm]');
      if (q) { const it = S.cart.items[q.dataset.q]; it.qty = Math.max(1, Math.min(10, it.qty + Number(q.dataset.d))); saveCart(); renderCartBody(); }
      if (rm) { S.cart.items.splice(Number(rm.dataset.rm), 1); saveCart(); renderCartBody(); }
    };
  }

  // ---------- drawers / modals ----------
  let lastFocus = null;
  function openDrawer(html, left) {
    lastFocus = document.activeElement;
    const d = $('#drawer'); d.classList.toggle('left', !!left);
    $('.drawer-panel', d).innerHTML = html; d.classList.add('open'); d.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    setTimeout(() => { const f = $('.drawer-panel button, .drawer-panel a', d); f && f.focus(); }, 60);
  }
  function closeDrawer() { const d = $('#drawer'); d.classList.remove('open'); d.setAttribute('aria-hidden', 'true'); document.body.style.overflow = ''; lastFocus && lastFocus.focus && lastFocus.focus(); }
  function openModal(html) { const m = $('#modal'); $('.modal-panel', m).innerHTML = `<button class="icon-btn modal-x" data-close aria-label="close">${I.x}</button>` + html; m.classList.add('open'); m.setAttribute('aria-hidden', 'false'); }
  function closeModal() { const m = $('#modal'); m.classList.remove('open'); m.setAttribute('aria-hidden', 'true'); }
  document.addEventListener('click', (e) => { if (e.target.closest('#drawer [data-close]')) closeDrawer(); if (e.target.closest('#modal [data-close]')) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeDrawer(); closeModal(); closeSearch(); } });

  // ---------- search ----------
  function openSearch() {
    const ov = $('#searchOv');
    ov.innerHTML = `<div class="search-in"><div class="search-bar"><label class="sr" for="sq">${T('search')}</label><input id="sq" type="search" placeholder="${T('search')}…" autocomplete="off"><button class="icon-btn" id="sx" aria-label="close">${I.x}</button></div>
      <div class="search-sugg">${['hoodie', 'Sadu', 'tee', 'gift', 'limited'].map((w) => `<button class="chip-btn" data-sugg="${w}">${w}</button>`).join('')}${S.boot.categories.map((c) => `<a class="chip-btn" style="display:inline-flex;align-items:center" href="/shop?cat=${c.slug}" data-link>${esc(L(c, 'name'))}</a>`).join('')}</div><div id="sres"></div></div>`;
    ov.classList.add('open'); ov.setAttribute('aria-hidden', 'false');
    const inp = $('#sq'); inp.focus();
    const run = debounce(async () => {
      const q = inp.value.trim();
      if (!q) { $('#sres').innerHTML = ''; return; }
      const r = await api('/api/search?q=' + encodeURIComponent(q));
      cacheCards(r.products);
      $('#sres').innerHTML = (r.collections.length || r.categories.length ? `<div class="search-sugg">${[...r.categories.map((c) => `<a class="chip-btn" style="display:inline-flex;align-items:center" href="/shop?cat=${c.slug}" data-link>${esc(L(c, 'name'))}</a>`), ...r.collections.map((c) => `<a class="chip-btn" style="display:inline-flex;align-items:center" href="/c/${c.slug}" data-link>${esc(L(c, 'name'))}</a>`)].join('')}</div>` : '') +
        (r.products.length ? `<div class="search-res">${r.products.map(card).join('')}</div><p style="margin-top:20px"><a class="link" href="/shop?q=${encodeURIComponent(q)}" data-link>${T('view_all')} →</a></p>` : `<p class="muted" style="margin-top:20px">${T('no_results')}</p>`);
      track('search', { meta: { q } });
    }, 220);
    inp.oninput = run;
    inp.onkeydown = (e) => { if (e.key === 'Enter' && inp.value.trim()) { closeSearch(); go('/shop?q=' + encodeURIComponent(inp.value.trim())); } };
    $('#sx').onclick = closeSearch;
    ov.onclick = (e) => { const s = e.target.closest('[data-sugg]'); if (s) { inp.value = s.dataset.sugg; run(); } if (e.target.closest('a[data-link]')) closeSearch(); };
  }
  function closeSearch() { const ov = $('#searchOv'); ov.classList.remove('open'); ov.setAttribute('aria-hidden', 'true'); }

  // ---------- router ----------
  const routes = [];
  const route = (re, fn) => routes.push([re, fn]);
  function go(url, replace) { if (replace) history.replaceState({}, '', url); else history.pushState({}, '', url); render(); }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank' || a.hasAttribute('download')) return;
    const href = a.getAttribute('href');
    if (!href.startsWith('/') || href.startsWith('/admin') || href.startsWith('/api') || href.startsWith('//')) return;
    e.preventDefault(); closeDrawer(); closeSearch(); closeModal();
    if (href !== location.pathname + location.search) go(href);
  });
  window.addEventListener('popstate', render);
  async function render() {
    S.cleanup.forEach((f) => f()); S.cleanup = [];
    const path = location.pathname;
    const main = $('#main');
    $('#hdr').classList.toggle('dark', path === '/');
    $$('#navD a, #tabbar a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === path || (a.dataset.tab && a.dataset.tab !== '/' && path.startsWith(a.dataset.tab))));
    for (const [re, fn] of routes) {
      const m = path.match(re);
      if (m) {
        try { await fn(main, ...m.slice(1)); } catch (e) { console.error(e); main.innerHTML = `<div class="wrap empty page"><p class="disp">${e.status === 404 ? '404' : T('err_generic')}</p><a class="btn" style="margin-top:20px" href="/shop" data-link>${T('shop_now')}</a></div>`; }
        if (!history.state || !history.state.keepScroll) window.scrollTo(0, 0);
        observeReveal(); track('page_view', { meta: { path } });
        return;
      }
    }
    main.innerHTML = `<div class="wrap empty page"><p class="disp">404</p><a class="btn" style="margin-top:20px" href="/" data-link>${T('home')}</a></div>`;
  }
  function observeReveal() {
    const io = new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }), { rootMargin: '0px 0px -8% 0px' });
    $$('.reveal').forEach((el) => io.observe(el));
    S.cleanup.push(() => io.disconnect());
  }
  function setTitle(t) { document.title = t ? `${t} — ${S.lang === 'ar' ? 'أثر' : 'ATHR'}` : (S.lang === 'ar' ? 'أثر — علامة أزياء وأسلوب حياة من الرياض' : 'ATHR — Fashion & lifestyle house from Riyadh'); }

  // countdown helper
  function countdown(el, to, onDone) {
    const tick = () => {
      let d = Math.max(0, new Date(to) - Date.now());
      if (d <= 0) { clearInterval(t); onDone && onDone(); }
      const parts = [Math.floor(d / 864e5), Math.floor((d % 864e5) / 36e5), Math.floor((d % 36e5) / 6e4), Math.floor((d % 6e4) / 1e3)];
      el.innerHTML = parts.map((n, i) => `<div><b>${String(n).padStart(2, '0')}</b><span>${T(['days', 'hours', 'mins', 'secs'][i])}</span></div>`).join('');
    };
    tick(); const t = setInterval(tick, 1000); S.cleanup.push(() => clearInterval(t));
  }

  // ================= PAGES =================
  // HOME
  route(/^\/$/, async (main) => {
    setTitle();
    const b = S.boot;
    const drop = b.collections.find((c) => c.is_drop);
    const [featured, newest] = await Promise.all([api('/api/products?featured=1&sort=featured'), api('/api/products?sort=new')]);
    cacheCards([...featured, ...newest]);
    const heroPieces = ['edition-01-hoodie', 'najd-heavyweight-tee', 'qahwa-flask'].map((s) => [...featured, ...newest].find((p) => p.slug === s)).filter(Boolean);
    const cats = b.categories;
    const catArt = { tops: ['hoodie', '#2F3B2E', 'dune'], outerwear: ['jacket', '#5C5B3A'], bottoms: ['pants', '#8C877C'], shoes: ['sneaker', '#EFEAE0'], accessories: ['scarf', '#EFEAE0'], lifestyle: ['flask', '#151514', 'grid'] };
    main.innerHTML = `<div class="page">
    <section class="hero" aria-label="ATHR">
      <div class="hero-sun"></div>
      <svg class="hero-dunes" viewBox="0 0 1440 400" preserveAspectRatio="none" aria-hidden="true"><path d="M0 300 C240 180 420 340 720 250 S1200 150 1440 260"/><path d="M0 340 C300 240 520 380 820 300 S1240 220 1440 320"/><path d="M0 370 C260 300 560 400 860 340 S1260 280 1440 360"/><path d="M0 250 C200 160 460 280 700 200 S1180 110 1440 200"/></svg>
      <div class="hero-grain"></div>
      <div class="hero-in">
        <div>
          ${drop ? `<a href="/drops" data-link class="drop-chip"><span class="dot"></span><span id="heroDrop">${new Date(drop.drop_at) > Date.now() ? T('drop_in') : T('drop_live')}</span></a>` : ''}
          <h1 class="disp"><span class="ln"><span>${T('hero_l1')}</span></span><span class="ln"><span class="accent">${T('hero_l2')}</span></span></h1>
          <p class="hero-sub">${T('hero_sub')}</p>
          <div class="hero-ctas"><a href="/shop" data-link class="btn light">${T('shop_now')} ${I.arrow}</a>${drop ? `<a href="/drops" data-link class="btn ghost" style="color:var(--bone);border-color:rgba(239,234,224,.4)">${T('explore_drop')}</a>` : ''}</div>
        </div>
        <div class="hero-art"><div class="frame" id="heroFrame"></div><a class="tag" id="heroTag" data-link href="/shop"></a></div>
      </div>
      <div class="hero-foot"><span>Riyadh — 24.71° N</span><span class="scroll"><i></i></span><span>${new Date().getFullYear()}</span></div>
    </section>
    <div class="marquee" aria-hidden="true"><div class="marquee-track">${[...T('marquee'), ...T('marquee')].map((m) => `<span>${esc(m)}</span>`).join('')}</div></div>

    <section class="sec"><div class="wrap">
      <div class="sec-h reveal"><div><div class="eyebrow">${T('categories')}</div><h2 class="disp">${T('the_house')}</h2></div><a href="/shop" data-link class="link">${T('view_all')}</a></div>
      <div class="mosaic reveal">${cats.map((c, i) => { const a = catArt[c.slug] || ['tee', '#151514']; const svg = AthrArt.render({ type: a[0], print: a[2] }, { color: a[1], view: i % 2 ? 'front' : 'editorial', label: '' }); return `<a class="tile t${i + 1}" href="/shop?cat=${c.slug}" data-link>${i === 5 ? svg.replace('xMidYMid slice', 'xMidYMid meet') : svg}<span class="lbl"><b>${esc(L(c, 'name'))}</b><span class="arrow">${I.arrow}</span></span></a>`; }).join('')}</div>
    </div></section>

    ${drop ? `<section class="sec drop"><div class="wrap drop-in">
      <div class="reveal"><div class="eyebrow" style="color:rgba(255,255,255,.7)">${esc(L(drop, 'name'))}</div><h2 class="disp" style="font-size:clamp(54px,8vw,120px);margin:10px 0 0">${T('drop_title')}</h2>
        <p style="max-width:440px;opacity:.85">${T('drop_desc')}</p><div class="count" id="dropCount"></div>
        ${new Date(drop.drop_at) > Date.now() ? `<form class="inline-form" id="dropF"><label class="sr" for="dropE">${T('email_ph')}</label><input id="dropE" type="email" required placeholder="${T('email_ph')}"><button>${T('notify_me')}</button></form>` : `<a href="/c/${drop.slug}" data-link class="btn light">${T('drop_live')} ${I.arrow}</a>`}</div>
      <div class="drop-pieces reveal" id="dropPieces"></div></div></section>` : ''}

    <section class="sec"><div class="wrap">
      <div class="sec-h reveal"><div><div class="eyebrow">${T('featured')}</div><h2 class="disp">${T('new_in')}</h2></div><a href="/shop?sort=new" data-link class="link">${T('view_all')}</a></div>
      <div class="rail reveal">${newest.slice(0, 10).map(card).join('')}</div>
    </div></section>

    <section class="sec bone"><div class="wrap atelier-tz">
      <div class="atelier-stage reveal" id="atStage"></div>
      <div class="reveal"><div class="eyebrow">${T('atelier')}</div><h2 class="disp" style="font-size:clamp(46px,6vw,96px);margin:10px 0 16px">${T('atelier_t')}</h2><p class="muted" style="max-width:460px">${T('atelier_d')}</p>
        <label class="sr" for="atTry">${T('atelier_try')}</label><input class="big-input" id="atTry" maxlength="14" placeholder="${T('atelier_try')}" value="${S.lang === 'ar' ? 'نوف' : 'Noura'}">
        <a href="/atelier" data-link class="btn" style="margin-top:28px" id="atGo">${T('atelier_open')} ${I.arrow}</a></div>
    </div></section>

    <section class="sec"><div class="wrap">
      <div class="sec-h reveal"><div><div class="eyebrow">${S.dna ? esc(S.dna.name[S.lang]) : T('dna')}</div><h2 class="disp">${T('for_you')}</h2><p class="muted" style="max-width:520px">${T('for_you_d')}</p></div><a href="/dna" data-link class="btn ghost sm">${S.dna ? T('retake') : T('take_dna')}</a></div>
      <div class="rail reveal" id="forYou">${Array.from({ length: 4 }, () => '<div class="card-media skeleton"></div>').join('')}</div>
    </div></section>

    <section class="sec dark"><div class="wrap split">
      <div class="reveal"><div class="eyebrow">${T('vote')}</div><h2 class="disp" style="font-size:clamp(44px,6vw,92px);margin:10px 0 16px">${T('vote_t')}</h2><p class="muted" style="max-width:460px">${T('vote_d')}</p><a href="/vote" data-link class="btn light" style="margin-top:20px">${T('vote')} ${I.arrow}</a></div>
      <div class="drop-pieces reveal" id="votePrev"></div>
    </div></section>

    <section class="wrap"><div class="trust-strip">
      <div>${I.truck}<span><b>${T('trust1')}</b>${T('trust1d')}</span></div><div>${I.cash}<span><b>${T('trust2')}</b>${T('trust2d')}</span></div><div>${I.ret}<span><b>${T('trust3')}</b>${T('trust3d')}</span></div><div>${I.lock}<span><b>${T('trust4')}</b>${T('trust4d')}</span></div>
    </div></section>
    <section class="sec"><div class="wrap" style="text-align:center"><div class="eyebrow">${T('story')}</div><p class="manifesto reveal" style="margin:18px auto 30px">${S.lang === 'ar' ? 'لا نصنع ملابس <em>للموسم</em>. نصنع قطعاً تبقى، وتحمل أثر من صنعها ومن ارتداها.' : 'We don’t make clothes for a <em>season</em>. We make pieces that stay — and carry the trace of who made them, and who wore them.'}</p><a href="/story" data-link class="link">${T('story')} →</a></div></section>
    </div>`;

    // hero carousel (cross-fades between pieces to show the range, pauses offscreen)
    const frame = $('#heroFrame'); const tag = $('#heroTag');
    let hi = 0;
    const showHero = () => {
      const p = heroPieces[hi % heroPieces.length]; if (!p) return;
      frame.innerHTML = AthrArt.render(p.art, { color: p.colors[0].hex, view: 'front', bg: '#2a2722' });
      tag.href = '/p/' + p.slug; tag.innerHTML = `<b>${esc(L(p, 'name'))}</b><span class="num">${money(p.price)}</span>`;
      frame.firstElementChild.animate([{ opacity: 0, transform: 'scale(1.04)' }, { opacity: 1, transform: 'none' }], { duration: 900, easing: 'cubic-bezier(.2,.7,.1,1)' });
      hi++;
    };
    showHero();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) { const t = setInterval(() => { if (!document.hidden && window.scrollY < innerHeight) showHero(); }, 4200); S.cleanup.push(() => clearInterval(t)); }
    // header becomes solid after hero
    const onScroll = () => $('#hdr').classList.toggle('scrolled', scrollY > 40);
    addEventListener('scroll', onScroll, { passive: true }); onScroll(); S.cleanup.push(() => { removeEventListener('scroll', onScroll); $('#hdr').classList.remove('scrolled'); });

    if (drop) {
      countdown($('#dropCount'), drop.drop_at);
      const pieces = await api('/api/products?collection=' + drop.slug);
      $('#dropPieces').innerHTML = pieces.slice(0, 2).map(card).join(''); cacheCards(pieces);
      const f = $('#dropF');
      if (f) f.onsubmit = async (e) => { e.preventDefault(); try { const r = await api(`/api/drops/${drop.slug}/notify`, { method: 'POST', body: { email: $('#dropE').value } }); store.set('email', $('#dropE').value); f.outerHTML = `<p>✓ ${T('on_list')} <span class="num">${r.count}</span> ${T('people_waiting')}</p>`; } catch (er) { toast(errMsg(er), { err: true }); } };
    }
    // atelier teaser
    const stage = $('#atStage'); const inp = $('#atTry');
    const drawAt = () => { stage.innerHTML = AthrArt.render({ type: 'hoodie' }, { color: '#2F3B2E', custom: { text: inp.value || ' ', thread: '#C9A25E', font: S.lang === 'ar' ? 'kufi' : 'serif', placement: 'chest' } }); $('#atGo').href = '/atelier?text=' + encodeURIComponent(inp.value); };
    inp.oninput = drawAt; drawAt();
    // for you
    api('/api/recommend', { method: 'POST', body: { tags: (S.dna && S.dna.tags) || [], viewed: S.viewed.slice(0, 20), gender: S.dna && S.dna.gender } }).then((r) => { cacheCards(r); $('#forYou').innerHTML = r.map(card).join(''); });
    api('/api/concepts').then((cs) => { $('#votePrev').innerHTML = cs.slice(0, 2).map((c) => `<a href="/vote" data-link class="card"><div class="card-media">${AthrArt.render(c.art, { color: c.color, view: 'editorial', label: '?' })}</div><div class="card-info"><span class="card-name">${esc(L(c, 'title'))}</span><span class="num">${c.votes}/${c.goal}</span></div></a>`).join(''); });
  });

  // SHOP & COLLECTION
  async function shopPage(main, collectionSlug) {
    const qs = new URLSearchParams(location.search);
    const b = S.boot;
    let col = null;
    if (collectionSlug) col = await api('/api/collections/' + collectionSlug);
    const cat = b.categories.find((c) => c.slug === qs.get('cat'));
    const title = col ? L(col, 'name') : cat ? L(cat, 'name') : qs.get('q') ? `“${qs.get('q')}”` : qs.get('gender') ? T(qs.get('gender')) : T('shop');
    setTitle(title);
    const all = await api('/api/products');
    const colorSet = new Map(); const sizeSet = new Set();
    all.forEach((p) => { (p.colors || []).forEach((c) => colorSet.set(c.hex, c)); (p.sizes || []).forEach((s) => sizeSet.add(s)); });
    const sizes = [...sizeSet].sort(sizeSort);
    const filtersHTML = () => `
      <h4>${T('category')}</h4><label><input type="radio" name="cat" value="" ${!qs.get('cat') ? 'checked' : ''}> ${T('all')}</label>${b.categories.map((c) => `<label><input type="radio" name="cat" value="${c.slug}" ${qs.get('cat') === c.slug ? 'checked' : ''}> ${esc(L(c, 'name'))}</label>`).join('')}
      <h4>${T('gender')}</h4>${[['', T('all')], ['men', T('men')], ['women', T('women')]].map(([v, t]) => `<label><input type="radio" name="gender" value="${v}" ${(qs.get('gender') || '') === v ? 'checked' : ''}> ${t}</label>`).join('')}
      <h4>${T('size')}</h4><div class="f-sizes">${sizes.map((s) => `<button type="button" data-fsize="${esc(s)}" class="${(qs.get('size') || '').split(',').includes(s) ? 'on' : ''}">${esc(s)}</button>`).join('')}</div>
      <h4>${T('color')}</h4><div class="f-colors">${[...colorSet.values()].map((c) => `<button type="button" data-fcolor="${c.hex}" title="${esc(S.lang === 'ar' ? c.ar : c.en)}" aria-label="${esc(S.lang === 'ar' ? c.ar : c.en)}" style="background:${c.hex}" class="${(qs.get('color') || '').split(',').includes(c.hex) ? 'on' : ''}"></button>`).join('')}</div>
      <h4>${T('price')}</h4><div class="row2" style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><input class="fld-in" style="height:40px;border:1px solid var(--line-2);padding:0 8px" type="number" inputmode="numeric" name="min" placeholder="0" value="${esc(qs.get('min') || '')}" aria-label="min"><input style="height:40px;border:1px solid var(--line-2);padding:0 8px" type="number" inputmode="numeric" name="max" placeholder="2000" value="${esc(qs.get('max') || '')}" aria-label="max"></div>
      <h4>${T('availability')}</h4><label><input type="checkbox" name="instock" ${qs.get('instock') ? 'checked' : ''}> ${T('in_stock_only')}</label>`;
    main.innerHTML = `<div class="page wrap">
      ${col ? `<section style="margin:18px 0 8px;background:${esc(col.color)};color:#fff;padding:clamp(28px,6vw,80px);position:relative;overflow:hidden;border-radius:2px"><div class="eyebrow" style="color:rgba(255,255,255,.7)">${col.is_drop ? T('drops') : T('the_house')}</div><h1 class="disp" style="font-size:clamp(48px,8vw,120px);margin:8px 0">${esc(L(col, 'name'))}</h1><p style="max-width:520px;opacity:.85">${esc(L(col, 'desc'))}</p>${col.is_drop && new Date(col.drop_at) > Date.now() ? `<div class="count" id="colCount"></div><form class="inline-form" id="colF"><input type="email" required placeholder="${T('email_ph')}" id="colE" aria-label="${T('email_ph')}"><button>${T('notify_me')}</button></form>` : ''}</section>` : ''}
      <div class="shop-head"><div>${!col ? `<div class="crumbs"><a href="/" data-link>${T('home')}</a><span>/</span><span>${T('shop')}</span></div><h1 class="disp">${esc(title)}</h1>` : ''}</div></div>
      <div class="shop-layout"><aside class="filters" id="filters">${filtersHTML()}</aside>
      <div><div class="toolbar"><div style="display:flex;gap:10px;align-items:center"><button class="btn ghost sm only-m" id="fBtn" style="display:inline-flex!important">${I.filter} ${T('filters')}</button><span class="muted num" id="count"></span></div>
        <div class="active-f" id="activeF"></div>
        <label><span class="sr">${T('sort')}</span><select id="sort">${['featured', 'new', 'price_asc', 'price_desc', 'popular'].map((s) => `<option value="${s}" ${qs.get('sort') === s ? 'selected' : ''}>${T('sort_' + s)}</option>`).join('')}</select></label></div>
      <div class="grid" id="results"></div></div></div></div>`;
    if (col && col.is_drop && $('#colCount')) {
      countdown($('#colCount'), col.drop_at, () => render());
      $('#colF').onsubmit = async (e) => { e.preventDefault(); try { await api(`/api/drops/${col.slug}/notify`, { method: 'POST', body: { email: $('#colE').value } }); $('#colF').outerHTML = `<p>✓ ${T('on_list')}</p>`; } catch (er) { toast(errMsg(er), { err: true }); } };
    }
    const load = async () => {
      const p = new URLSearchParams(location.search);
      if (collectionSlug) p.set('collection', collectionSlug);
      $('#results').innerHTML = Array.from({ length: 8 }, () => '<div><div class="card-media skeleton"></div></div>').join('');
      const list = await api('/api/products?' + p.toString());
      cacheCards(list);
      $('#count').textContent = T('results', list.length);
      $('#results').innerHTML = list.length ? list.map(card).join('') : `<div class="empty" style="grid-column:1/-1"><p class="disp">${T('no_results')}</p><p class="muted">${T('no_results_d')}</p></div>`;
      const act = [];
      ['cat', 'gender', 'size', 'color', 'min', 'max', 'q', 'instock'].forEach((k) => { if (p.get(k)) act.push(`<button data-clear="${k}">${esc(k === 'cat' ? L(b.categories.find((c) => c.slug === p.get(k)) || {}, 'name') || p.get(k) : k === 'color' ? T('color') : k === 'instock' ? T('in_stock_only') : p.get(k))} ✕</button>`); });
      $('#activeF').innerHTML = act.join('') + (act.length > 1 ? `<button data-clear="*">${T('clear')}</button>` : '');
    };
    const setQ = (k, v) => { const p = new URLSearchParams(location.search); if (v) p.set(k, v); else p.delete(k); history.replaceState({ keepScroll: true }, '', location.pathname + (p.toString() ? '?' + p : '')); load(); };
    const bindFilters = (root) => {
      root.onchange = (e) => { const t = e.target; if (t.name === 'instock') setQ('instock', t.checked ? '1' : ''); else if (t.name) setQ(t.name, t.value); };
      root.onclick = (e) => {
        const s = e.target.closest('[data-fsize]'); const c = e.target.closest('[data-fcolor]');
        if (s || c) {
          const k = s ? 'size' : 'color'; const v = s ? s.dataset.fsize : c.dataset.fcolor; (s || c).classList.toggle('on');
          const cur = new Set((new URLSearchParams(location.search).get(k) || '').split(',').filter(Boolean)); cur.has(v) ? cur.delete(v) : cur.add(v); setQ(k, [...cur].join(','));
        }
      };
    };
    bindFilters($('#filters'));
    $('#sort').onchange = (e) => setQ('sort', e.target.value);
    $('#activeF').onclick = (e) => { const c = e.target.closest('[data-clear]'); if (!c) return; if (c.dataset.clear === '*') { history.replaceState({}, '', location.pathname); } else setQ(c.dataset.clear, ''); $('#filters').innerHTML = filtersHTML.call(null); load(); };
    $('#fBtn').onclick = () => { openDrawer(`<div class="dr-h"><h3>${T('filters')}</h3><button class="icon-btn" data-close>${I.x}</button></div><div class="dr-b filters" id="mFilters" style="display:block;position:static;max-height:none">${filtersHTML()}</div><div class="dr-f"><button class="btn block" data-close>${T('apply')}</button></div>`, true); bindFilters($('#mFilters')); };
    load();
  }
  route(/^\/shop$/, (m) => shopPage(m));
  route(/^\/c\/([\w-]+)$/, (m, slug) => shopPage(m, slug));

  // PRODUCT
  route(/^\/p\/([\w-]+)$/, async (main, slug) => {
    const p = await api('/api/products/' + slug);
    setTitle(L(p, 'name'));
    S.viewed = [p.id, ...S.viewed.filter((x) => x !== p.id)].slice(0, 20); store.set('viewed', S.viewed);
    track('product_view', { product_id: p.id, value: Number(p.price) });
    const colors = [...new Map(p.variants.map((v) => [v.color_hex, v])).values()];
    const qs = new URLSearchParams(location.search);
    let color = qs.get('color') && colors.find((c) => c.color_hex === qs.get('color')) ? qs.get('color') : colors[0].color_hex;
    let size = null; let qty = 1;
    const locked = p.locked_drop;
    const cat = S.boot.categories.find((c) => c.slug === p.category_slug);
    const left = p.edition_size ? p.edition_size - p.editions_sold : null;
    const storyBits = (L(p, 'story') || '').split(/(?<=[.!؟?])\s+/).filter(Boolean);
    main.innerHTML = `<div class="page wrap">
      <div class="crumbs"><a href="/" data-link>${T('home')}</a><span>/</span><a href="/shop?cat=${esc(p.category_slug)}" data-link>${esc(cat ? L(cat, 'name') : '')}</a><span>/</span><span>${esc(L(p, 'name'))}</span></div>
      <div class="pdp">
        <div><div class="gallery" id="gal"></div><div class="dots" id="dots"></div></div>
        <div class="pdp-info">
          <div class="eyebrow">${esc(cat ? L(cat, 'name') : '')}${p.edition_size ? ' · ' + T('edition') : ''}</div>
          <h1 class="disp">${esc(L(p, 'name'))}</h1>
          <div class="price-row num"><span>${money(p.price)}</span>${p.compare_price && Number(p.compare_price) > Number(p.price) ? `<s>${money(p.compare_price)}</s><span class="pill clay">−${Math.round((1 - p.price / p.compare_price) * 100)}%</span>` : ''}</div>
          <div class="vat-note">${T('vat_incl')}${S.cur !== 'SAR' ? ' · ' + T('charged_sar') : ''}</div>
          ${p.review_count ? `<a href="#reviews" class="stars" style="display:inline-block;margin-top:8px">★★★★★ <span class="muted">${p.rating} (${p.review_count})</span></a>` : ''}
          ${p.edition_size ? `<div class="edition-box"><div style="display:flex;justify-content:space-between;font-size:13px"><b>${T('edition')}</b><span class="num">${T('edition_left', left, p.edition_size)}</span></div><div class="bar"><i style="width:${(p.editions_sold / p.edition_size) * 100}%"></i></div></div>` : ''}
          <div class="field-h"><span>${T('color')}: <b id="colorName"></b></span></div><div class="colors" id="colors">${colors.map((c) => `<button data-color="${c.color_hex}" style="background:${c.color_hex}" aria-label="${esc(S.lang === 'ar' ? c.color_ar : c.color_en)}"></button>`).join('')}</div>
          <div class="field-h"><span>${T('size')}</span><button class="link" id="sgBtn" style="font-size:12px">${T('size_guide')}</button></div><div class="sizes" id="sizes"></div>
          <div class="stock-line" id="stock"></div>
          ${locked ? `<div class="notice">${T('locked')} — <a class="link" href="/c/${esc(locked.slug)}" data-link>${T('notify_me')}</a></div>` : `
          <div class="buy-row"><div class="qty"><button id="qm" aria-label="-">−</button><span id="qv" class="num">1</span><button id="qp" aria-label="+">+</button></div><button class="btn" id="addBtn">${T('add')}</button><button class="fav-btn ${S.wish.includes(p.id) ? 'on' : ''}" data-fav="${p.id}" aria-label="${T('wishlist')}">${I.heart}</button></div>`}
          ${p.customizable && !locked ? `<a class="btn ghost block" style="margin-top:8px" href="/atelier?p=${esc(p.slug)}" data-link>✦ ${T('customize')} <span class="muted" style="font-size:12px">(${T('custom_fee', money(S.boot.custom_fee))})</span></a>` : ''}
          <div class="perks"><div>${I.truck}${T('trust1d')}</div><div>${I.cash}${T('trust2')}</div><div>${I.ret}${T('trust3')}</div><div>${I.lock}${T('trust4')}</div></div>
          <div class="acc">
            <details open><summary>${T('details')}</summary><div class="body">${esc(L(p, 'desc'))}</div></details>
            ${storyBits.length ? `<details><summary>${T('the_trace')}</summary><div class="body"><ol class="trace">${storyBits.map((s) => `<li>${esc(s)}</li>`).join('')}<li>${S.lang === 'ar' ? 'صُممت في الرياض وأُنتجت بدفعات صغيرة.' : 'Designed in Riyadh, produced in small batches.'}</li></ol></div></details>` : ''}
            <details><summary>${T('materials')}</summary><div class="body">${esc(L(p, 'materials'))}</div></details>
            <details><summary>${T('shipping_returns')}</summary><div class="body">${T('ship_txt')}</div></details>
          </div>
          <div class="share"><button class="btn ghost sm" id="shareBtn">${T('share')}</button><a class="btn ghost sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(L(p, 'name') + ' ' + location.origin + '/p/' + p.slug)}">WhatsApp</a><a class="btn ghost sm" target="_blank" rel="noopener" href="https://twitter.com/intent/tweet?url=${encodeURIComponent(location.origin + '/p/' + p.slug)}&text=${encodeURIComponent(L(p, 'name'))}">X</a><button class="btn ghost sm" id="copyBtn">${T('copy_link')}</button></div>
        </div>
      </div>
      <section class="sec" id="reviews" style="padding-bottom:40px"><div class="sec-h"><h2 class="disp">${T('reviews')}</h2></div><div class="reviews" id="revs"></div></section>
      ${p.also_bought.length ? `<section style="padding-bottom:60px"><div class="sec-h"><h2 class="disp" style="font-size:clamp(32px,4vw,56px)">${T('also_bought')}</h2></div><div class="rail">${p.also_bought.map(card).join('')}</div></section>` : ''}
      <section style="padding-bottom:60px"><div class="sec-h"><h2 class="disp" style="font-size:clamp(32px,4vw,56px)">${T('related')}</h2></div><div class="rail">${p.related.map(card).join('')}</div></section>
      <section style="padding-bottom:80px" id="recentSec" hidden><div class="sec-h"><h2 class="disp" style="font-size:clamp(32px,4vw,56px)">${T('recently')}</h2></div><div class="rail" id="recent"></div></section>
    </div>
    ${locked ? '' : `<div class="sticky-buy" id="stickyBuy"><div style="flex:1;min-width:0"><div style="font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(L(p, 'name'))}</div><div class="num muted" style="font-size:13px">${money(p.price)}</div></div><button class="btn sm" id="addBtn2">${T('add')}</button></div>`}`;
    cacheCards([...p.related, ...p.also_bought]);

    const views = ['front', 'back', 'detail', 'editorial'];
    const drawGallery = () => {
      const imgs = p.images.filter((im) => !im.color_hex || im.color_hex === color);
      const items = [...imgs.map((im) => `<div class="g"><img src="/img/${im.id}?w=1200" alt="${esc(L(p, 'name'))}" ${imgs.indexOf(im) ? 'loading="lazy"' : ''}></div>`),
        ...views.map((v) => `<div class="g">${AthrArt.render(p.art, { color, view: v, label: 'Athr', alt: `${L(p, 'name')} — ${T(v === 'editorial' ? 'story' : v)}` })}</div>`)];
      $('#gal').innerHTML = items.join('');
      $('#dots').innerHTML = items.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('');
    };
    const sizesFor = () => p.variants.filter((v) => v.color_hex === color).sort((a, b) => sizeSort(a.size, b.size));
    const drawOptions = () => {
      $$('#colors button').forEach((b) => b.classList.toggle('on', b.dataset.color === color));
      const cv = colors.find((c) => c.color_hex === color); $('#colorName').textContent = S.lang === 'ar' ? cv.color_ar : cv.color_en;
      $('#sizes').innerHTML = sizesFor().map((v) => `<button data-size="${esc(v.size)}" class="${v.stock <= 0 ? 'oos' : ''} ${size === v.size ? 'on' : ''}" aria-label="${esc(v.size)}${v.stock <= 0 ? ' — ' + T('out_stock') : ''}">${esc(v.size)}${v.stock > 0 && v.stock <= 3 ? '<span class="low"></span>' : ''}</button>`).join('');
      const v = size && sizesFor().find((x) => x.size === size);
      const total = sizesFor().reduce((s, x) => s + x.stock, 0);
      const st = $('#stock');
      if (v) { st.className = 'stock-line ' + (v.stock <= 0 ? 'out' : v.stock <= 5 ? 'low' : ''); st.innerHTML = `<i></i>${v.stock <= 0 ? T('notify_restock') : v.stock <= 5 ? T('low_stock', v.stock) : T('in_stock')}`; }
      else { st.className = 'stock-line ' + (total <= 0 ? 'out' : ''); st.innerHTML = `<i></i>${total <= 0 ? T('out_stock') : T('in_stock')}`; }
      const btns = [$('#addBtn'), $('#addBtn2')].filter(Boolean);
      btns.forEach((b) => { b.disabled = total <= 0 || (v && v.stock <= 0); b.textContent = total <= 0 ? T('out_stock') : `${T('add')} — ${money((Number(p.price) + Number(v ? v.price_delta : 0)) * qty)}`; });
    };
    drawGallery(); drawOptions();
    $('#colors').onclick = (e) => { const b = e.target.closest('[data-color]'); if (!b) return; color = b.dataset.color; const still = sizesFor().find((v) => v.size === size); if (!still) size = null; drawGallery(); drawOptions(); history.replaceState({ keepScroll: true }, '', `/p/${p.slug}?color=${encodeURIComponent(color)}`); };
    $('#sizes').onclick = (e) => { const b = e.target.closest('[data-size]'); if (!b) return; size = b.dataset.size; drawOptions(); };
    const add = () => {
      if (!size) { const vs = sizesFor().filter((v) => v.stock > 0); if (vs.length === 1) size = vs[0].size; }
      if (!size) { toast(T('select_size'), { err: true }); $('#sizes').scrollIntoView({ block: 'center', behavior: 'smooth' }); $('#sizes').animate([{ transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'none' }], { duration: 300 }); return; }
      const v = sizesFor().find((x) => x.size === size);
      if (!v || v.stock <= 0) return toast(T('out_stock'), { err: true });
      if (qty > v.stock) return toast(T('low_stock', v.stock), { err: true });
      addToCart(p, v, qty);
    };
    if (!locked) {
      $('#addBtn').onclick = add; $('#addBtn2').onclick = add;
      $('#qm').onclick = () => { qty = Math.max(1, qty - 1); $('#qv').textContent = qty; drawOptions(); };
      $('#qp').onclick = () => { qty = Math.min(10, qty + 1); $('#qv').textContent = qty; drawOptions(); };
      const io = new IntersectionObserver(([x]) => $('#stickyBuy').classList.toggle('on', !x.isIntersecting && x.boundingClientRect.top < 0));
      io.observe($('#addBtn')); S.cleanup.push(() => io.disconnect());
    }
    // gallery: hover-zoom on desktop, dots on mobile swipe
    $('#gal').addEventListener('click', (e) => { const g = e.target.closest('.g'); if (g && matchMedia('(hover:hover)').matches) g.classList.toggle('zoom'); });
    $('#gal').addEventListener('mousemove', (e) => { const g = e.target.closest('.g.zoom'); if (!g) return; const r = g.getBoundingClientRect(); const el = g.firstElementChild; el.style.transformOrigin = `${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`; });
    $('#gal').addEventListener('scroll', debounce(() => { const g = $('#gal'); const i = Math.round(Math.abs(g.scrollLeft) / g.clientWidth); $$('#dots i').forEach((d, k) => d.classList.toggle('on', k === i)); }, 60), { passive: true });
    $('#sgBtn').onclick = () => openModal(sizeGuide(p));
    const url = location.origin + '/p/' + p.slug;
    $('#shareBtn').onclick = async () => { track('share', { product_id: p.id }); if (navigator.share) { try { await navigator.share({ title: L(p, 'name'), url }); } catch {} } else { navigator.clipboard.writeText(url); toast(T('copied')); } };
    $('#copyBtn').onclick = () => { navigator.clipboard.writeText(url).then(() => toast(T('copied'))); track('share', { product_id: p.id, meta: { via: 'copy' } }); };
    drawReviews(p);
    const rec = S.viewed.filter((x) => x !== p.id).slice(0, 8);
    if (rec.length) api('/api/products?ids=' + rec.join(',')).then((r) => { if (!r.length) return; cacheCards(r); $('#recent').innerHTML = r.map(card).join(''); $('#recentSec').hidden = false; });
  });

  function sizeGuide(p) {
    if (p.art.type === 'sneaker') return `<h3 class="disp" style="font-size:36px;margin:0 0 16px">${T('size_guide')}</h3><table class="size-t"><tr><th>EU</th><th>UK</th><th>US</th><th>cm</th></tr>${[[36, 3.5, 5, 22.5], [37, 4, 6, 23.5], [38, 5, 7, 24], [39, 6, 7.5, 25], [40, 6.5, 8, 25.5], [41, 7.5, 8.5, 26], [42, 8, 9, 27], [43, 9, 10, 27.5], [44, 9.5, 10.5, 28.5], [45, 10.5, 11.5, 29]].map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
    return `<h3 class="disp" style="font-size:36px;margin:0 0 6px">${T('size_guide')}</h3><p class="muted" style="font-size:13px">${S.lang === 'ar' ? 'القياسات بالسنتيمتر للجسم. قصّاتنا مريحة — إن كنت بين مقاسين اختر الأصغر.' : 'Body measurements in cm. Our fits are relaxed — between sizes, size down.'}</p><table class="size-t"><tr><th>${T('size')}</th><th>${S.lang === 'ar' ? 'الصدر' : 'Chest'}</th><th>${S.lang === 'ar' ? 'الخصر' : 'Waist'}</th><th>${S.lang === 'ar' ? 'الطول' : 'Height'}</th></tr>${[['XS', '84–88', '70–74', '160–166'], ['S', '89–94', '75–80', '165–172'], ['M', '95–100', '81–86', '170–178'], ['L', '101–107', '87–93', '176–184'], ['XL', '108–115', '94–101', '180–188'], ['XXL', '116–124', '102–110', '184–192']].map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
  }

  function drawReviews(p) {
    const el = $('#revs');
    const dist = [5, 4, 3, 2, 1].map((s) => p.reviews.filter((r) => r.rating === s).length);
    el.innerHTML = `<div>${p.review_count ? `<div class="rating-big num">${p.rating}</div><div class="stars">${'★'.repeat(Math.round(p.rating))}${'☆'.repeat(5 - Math.round(p.rating))}</div><p class="muted">${p.review_count} ${T('reviews')}</p><div class="bars">${dist.map((n, i) => `<div><span>${5 - i}★</span><span class="b"><i style="width:${p.review_count ? (n / p.review_count) * 100 : 0}%"></i></span><span class="num">${n}</span></div>`).join('')}</div>` : `<p class="muted">${T('no_reviews')}</p>`}
      <div style="margin-top:22px">${S.user ? `<button class="btn ghost sm" id="wrBtn">${T('write_review')}</button>` : `<a class="link" href="/account?next=${encodeURIComponent(location.pathname)}" data-link>${T('review_login')}</a>`}</div></div>
      <div>${p.reviews.map((r) => `<div class="rev"><div class="stars">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</div><h4>${esc(r.title)}</h4><p style="margin:4px 0 8px">${esc(r.body)}</p><small class="muted">${esc(r.author)}${r.verified ? ' · ✓ ' + T('verified') : ''} · ${new Date(r.created_at).toLocaleDateString(S.lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-GB')}</small></div>`).join('')}</div>`;
    const wr = $('#wrBtn');
    if (wr) wr.onclick = () => {
      let rating = 5;
      openModal(`<h3 class="disp" style="font-size:36px;margin:0 0 16px">${T('write_review')}</h3><form class="form" id="revF"><div class="fld"><span>${T('rating')}</span><div class="star-in" id="starIn">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-st="${n}" class="on" aria-label="${n}">★</button>`).join('')}</div></div>
        <label class="fld"><span>${T('title')}</span><input name="title" maxlength="80"></label><label class="fld"><span>${T('review')}</span><textarea name="body" required minlength="3" maxlength="1500"></textarea></label><button class="btn">${T('submit')}</button></form>`);
      $('#starIn').onclick = (e) => { const b = e.target.closest('[data-st]'); if (!b) return; rating = Number(b.dataset.st); $$('#starIn button').forEach((x) => x.classList.toggle('on', Number(x.dataset.st) <= rating)); };
      $('#revF').onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target); try { await api(`/api/products/${p.id}/reviews`, { method: 'POST', body: { rating, title: f.get('title'), body: f.get('body') } }); closeModal(); toast(T('thanks_review')); render(); } catch (er) { toast(errMsg(er), { err: true }); } };
    };
  }

  // DROPS
  route(/^\/drops$/, async (main) => {
    setTitle(T('drops'));
    const drops = S.boot.collections.filter((c) => c.is_drop);
    main.innerHTML = `<div class="page"><div class="wrap shop-head"><div><div class="eyebrow">${T('drops')}</div><h1 class="disp">${S.lang === 'ar' ? 'إصدارات مرقّمة.' : 'Numbered drops.'}</h1><p class="muted" style="max-width:560px">${T('drop_desc')}</p></div></div><div id="dl"></div></div>`;
    for (const d of drops) {
      const ps = await api('/api/products?collection=' + d.slug); cacheCards(ps);
      const sec = document.createElement('section'); sec.className = 'sec drop';
      sec.innerHTML = `<div class="wrap drop-in"><div><div class="eyebrow" style="color:rgba(255,255,255,.7)">${new Date(d.drop_at) > Date.now() ? T('drop_in') : T('drop_live')}</div><h2 class="disp" style="font-size:clamp(48px,7vw,110px);margin:8px 0">${esc(L(d, 'name'))}</h2><p style="opacity:.85;max-width:460px">${esc(L(d, 'desc'))}</p><div class="count" data-cd></div>
        ${new Date(d.drop_at) > Date.now() ? `<form class="inline-form" data-nf><input type="email" required placeholder="${T('email_ph')}" aria-label="${T('email_ph')}"><button>${T('notify_me')}</button></form>` : `<a class="btn light" href="/c/${d.slug}" data-link>${T('shop_now')}</a>`}</div><div class="drop-pieces">${ps.map(card).join('')}</div></div>`;
      $('#dl').appendChild(sec);
      countdown($('[data-cd]', sec), d.drop_at);
      const f = $('[data-nf]', sec);
      if (f) f.onsubmit = async (e) => { e.preventDefault(); try { await api(`/api/drops/${d.slug}/notify`, { method: 'POST', body: { email: $('input', f).value } }); f.outerHTML = `<p>✓ ${T('on_list')}</p>`; } catch (er) { toast(errMsg(er), { err: true }); } };
    }
  });

  // ATELIER (personalisation)
  route(/^\/atelier$/, async (main) => {
    setTitle(T('atelier'));
    const qs = new URLSearchParams(location.search);
    const list = (await api('/api/products')).filter((p) => p.customizable && !p.locked_drop);
    let p = await api('/api/products/' + (qs.get('p') && list.find((x) => x.slug === qs.get('p')) ? qs.get('p') : list[0].slug));
    const st = { text: qs.get('text') || (S.lang === 'ar' ? 'نوف' : 'Noura'), font: S.lang === 'ar' ? 'kufi' : 'serif', thread: '#C9A25E', placement: 'chest', color: p.variants[0].color_hex, size: null, view: 'front' };
    const threads = [['#C9A25E', 'Gold', 'ذهبي'], ['#EFEAE0', 'Bone', 'عاجي'], ['#A4462A', 'Clay', 'طيني'], ['#151514', 'Ink', 'حبر'], ['#2F3B2E', 'Palm', 'نخيلي']];
    main.innerHTML = `<div class="page wrap"><div class="shop-head"><div><div class="eyebrow">${T('atelier')}</div><h1 class="disp">${T('atelier_t')}</h1></div><p class="muted" style="max-width:420px">${T('atelier_d')}</p></div>
      <div class="at-layout"><div class="at-stage-wrap"><div class="atelier-stage" id="stage"></div><div class="at-views" id="views"></div></div>
      <div class="at-panel" id="panel"></div></div></div>`;
    const draw = () => {
      const canBack = ['tee', 'hoodie', 'jacket'].includes(p.art.type);
      if (!canBack) st.placement = 'chest';
      $('#stage').innerHTML = AthrArt.render(p.art, { color: st.color, view: st.view, custom: { text: st.text, font: st.font, thread: st.thread, placement: st.placement } });
      $('#views').innerHTML = ['front', ...(canBack ? ['back'] : []), 'detail'].map((v) => `<button class="opt ${st.view === v ? 'on' : ''}" data-view="${v}">${T(v)}</button>`).join('');
      const colors = [...new Map(p.variants.map((v) => [v.color_hex, v])).values()];
      const sizes = p.variants.filter((v) => v.color_hex === st.color).sort((a, b) => sizeSort(a.size, b.size));
      $('#panel').innerHTML = `
        <h3>1 · ${T('base')}</h3><div class="opt-row">${list.map((x) => `<button class="opt ${x.id === p.id ? 'on' : ''}" data-base="${x.slug}">${esc(L(x, 'name'))}</button>`).join('')}</div>
        <h3>2 · ${T('color')}</h3><div class="opt-row">${colors.map((c) => `<button class="opt sw-opt ${c.color_hex === st.color ? 'on' : ''}" style="background:${c.color_hex}" data-col="${c.color_hex}" aria-label="${esc(S.lang === 'ar' ? c.color_ar : c.color_en)}"></button>`).join('')}</div>
        <h3>3 · ${T('your_text')}</h3><input class="big-input" id="txt" maxlength="14" value="${esc(st.text)}" placeholder="${T('text_ph')}" style="font-size:36px" aria-label="${T('your_text')}"><small class="muted num" id="cnt">${[...st.text].length}/14</small>
        <h3>4 · ${T('font')}</h3><div class="opt-row">${['kufi', 'serif', 'sans'].map((f) => `<button class="opt ${st.font === f ? 'on' : ''}" data-font="${f}" style="font-family:${f === 'kufi' ? 'Reem Kufi' : f === 'serif' ? 'Instrument Serif;font-style:italic' : 'Inter Tight;font-weight:600'}">${T('font_' + f)}</button>`).join('')}</div>
        <h3>5 · ${T('thread')}</h3><div class="opt-row">${threads.map(([h, en, ar]) => `<button class="opt sw-opt ${st.thread === h ? 'on' : ''}" style="background:${h}" data-thr="${h}" aria-label="${S.lang === 'ar' ? ar : en}"></button>`).join('')}</div>
        ${canBack ? `<h3>6 · ${T('placement')}</h3><div class="opt-row">${['chest', 'back'].map((pl) => `<button class="opt ${st.placement === pl ? 'on' : ''}" data-pl="${pl}">${T(pl)}</button>`).join('')}</div>` : ''}
        <h3>${T('size')}</h3><div class="sizes">${sizes.map((v) => `<button data-sz="${esc(v.size)}" class="${v.stock <= 0 ? 'oos' : ''} ${st.size === v.size ? 'on' : ''}" ${v.stock <= 0 ? 'disabled' : ''}>${esc(v.size)}</button>`).join('')}</div>
        <div style="margin:26px 0 10px;display:flex;justify-content:space-between;font-size:14px"><span>${esc(L(p, 'name'))} <span class="muted">+ ${T('custom_fee', money(S.boot.custom_fee))}</span></span><b class="num">${money(Number(p.price) + S.boot.custom_fee)}</b></div>
        <button class="btn block" id="atAdd">${T('add')}</button><p class="muted" style="font-size:12px;margin-top:10px">${T('made_for_you')}</p>`;
      const txt = $('#txt');
      txt.oninput = () => { st.text = [...txt.value].slice(0, 14).join(''); $('#cnt').textContent = `${[...st.text].length}/14`; $('#stage').innerHTML = AthrArt.render(p.art, { color: st.color, view: st.view, custom: { text: st.text, font: st.font, thread: st.thread, placement: st.placement } }); };
    };
    draw(); track('atelier_use');
    main.onclick = async (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.view) st.view = t.dataset.view;
      else if (t.dataset.base) { p = await api('/api/products/' + t.dataset.base); st.color = p.variants[0].color_hex; st.size = null; st.view = 'front'; }
      else if (t.dataset.col) { st.color = t.dataset.col; st.size = null; }
      else if (t.dataset.font) st.font = t.dataset.font;
      else if (t.dataset.thr) st.thread = t.dataset.thr;
      else if (t.dataset.pl) { st.placement = t.dataset.pl; st.view = t.dataset.pl === 'back' ? 'back' : 'front'; }
      else if (t.dataset.sz) st.size = t.dataset.sz;
      else if (t.id === 'atAdd') {
        if (!st.text.trim()) return toast(T('text_ph'), { err: true });
        if (!st.size) return toast(T('select_size'), { err: true });
        const v = p.variants.find((x) => x.color_hex === st.color && x.size === st.size);
        return addToCart(p, v, 1, { text: st.text.trim(), font: st.font, thread: st.thread, placement: st.placement });
      } else return;
      draw();
    };
    S.cleanup.push(() => { main.onclick = null; });
  });

  // STYLE DNA
  const DNA_Q = [
    { k: 'vibe', en: 'What does your wardrobe sound like?', ar: 'كيف تبدو خزانتك؟', o: [['Quiet and precise', 'هادئة ودقيقة', ['minimal', 'neutral'], ['#EFEAE0', '#8C877C', '#151514']], ['Loud on the street', 'صاخبة في الشارع', ['street', 'oversized'], ['#151514', '#A4462A', '#CDB48C']], ['Rooted, but modern', 'متجذرة لكن عصرية', ['heritage'], ['#A4462A', '#C9A25E', '#2F3B2E']], ['Rare and collectable', 'نادرة وقابلة للاقتناء', ['statement', 'limited'], ['#151514', '#C9A25E', '#F6F4EF']]] },
    { k: 'palette', en: 'Pick a palette.', ar: 'اختر لوحة ألوان.', o: [['Sand & bone', 'رمل وعاج', ['neutral'], ['#E2D3B5', '#EFEAE0', '#CDB48C']], ['Ink & night', 'حبر وليل', ['minimal'], ['#151514', '#1E2533', '#2a2a27']], ['Clay & rust', 'طين وصدأ', ['heritage', 'statement'], ['#A4462A', '#7A3B1F', '#CDB48C']], ['Palm & olive', 'نخيل وزيتون', ['layering'], ['#2F3B2E', '#5C5B3A', '#8C877C']]] },
    { k: 'fit', en: 'How should it fit?', ar: 'كيف تفضّل القصّة؟', o: [['Oversized', 'واسعة', ['oversized', 'relaxed'], []], ['Tailored', 'مفصّلة', ['smart'], []], ['Relaxed, not baggy', 'مريحة دون مبالغة', ['everyday', 'relaxed'], []]] },
    { k: 'moment', en: 'Where will you wear it?', ar: 'أين سترتديها؟', o: [['Every day', 'كل يوم', ['everyday'], []], ['Evenings & majlis', 'الأمسيات والمجلس', ['smart', 'heritage', 'layering'], []], ['Desert trips & travel', 'رحلات البر والسفر', ['layering', 'innovation'], []], ['As a gift', 'كهدية', ['gift'], []]] },
    { k: 'gender', en: 'You are shopping for…', ar: 'تتسوق لـ…', o: [['Menswear', 'ملابس رجالية', [], [], 'men'], ['Womenswear', 'ملابس نسائية', [], [], 'women'], ['Both', 'الاثنين', [], [], null]] },
  ];
  const DNA_TYPES = { minimal: { en: 'The Quiet Architect', ar: 'المعماري الهادئ' }, street: { en: 'The Night Runner', ar: 'عدّاء الليل' }, heritage: { en: 'The Modern Bedouin', ar: 'البدوي المعاصر' }, statement: { en: 'The Collector', ar: 'المقتني' } };
  route(/^\/dna$/, async (main) => {
    setTitle(T('dna'));
    let step = -1; const picks = [];
    const draw = async () => {
      if (step < 0) { main.innerHTML = `<div class="page wrap dna-q"><div class="eyebrow">${T('dna')}</div><h2 class="disp">${T('dna_intro')}</h2><button class="btn" id="dnaGo">${T('start')} ${I.arrow}</button></div>`; $('#dnaGo').onclick = () => { step = 0; draw(); }; return; }
      if (step < DNA_Q.length) {
        const q = DNA_Q[step];
        main.innerHTML = `<div class="page wrap dna-q"><div class="progress-dots">${DNA_Q.map((_, i) => `<i class="${i <= step ? 'on' : ''}"></i>`).join('')}</div><h2 class="disp">${S.lang === 'ar' ? q.ar : q.en}</h2><div class="dna-opts">${q.o.map((o, i) => `<button class="dna-opt" data-o="${i}">${o[3] && o[3].length ? `<div class="pal">${o[3].map((c) => `<i style="background:${c}"></i>`).join('')}</div>` : ''}<b>${S.lang === 'ar' ? o[1] : o[0]}</b></button>`).join('')}</div></div>`;
        main.querySelector('.dna-opts').onclick = (e) => { const b = e.target.closest('[data-o]'); if (!b) return; picks[step] = q.o[b.dataset.o]; step++; draw(); };
        return;
      }
      const tags = picks.flatMap((p) => p[2]);
      const count = {}; tags.forEach((t) => (count[t] = (count[t] || 0) + 1));
      const top = ['minimal', 'street', 'heritage', 'statement'].map((k) => [k, (count[k] || 0) + (k === 'street' ? count.oversized || 0 : 0) + (k === 'minimal' ? count.neutral || 0 : 0)]).sort((a, b) => b[1] - a[1])[0][0];
      S.dna = { tags: [...new Set(tags)], gender: picks[4][4] || null, type: top, name: DNA_TYPES[top] };
      store.set('dna', S.dna); track('dna_complete', { meta: { type: top } });
      if (S.user) api('/api/account', { method: 'PUT', body: { style_dna: S.dna } }).catch(() => {});
      const recs = await api('/api/recommend', { method: 'POST', body: { tags: S.dna.tags, viewed: S.viewed, gender: S.dna.gender } }); cacheCards(recs);
      main.innerHTML = `<div class="page"><section class="sec dark" style="text-align:center"><div class="wrap"><div class="eyebrow">${T('dna_result')}</div><h1 class="disp" style="font-size:clamp(56px,9vw,140px);margin:14px 0">${esc(S.dna.name[S.lang])}</h1><p class="muted">${S.dna.tags.map((t) => '#' + t).join('  ')}</p><button class="btn ghost" style="color:var(--bone);border-color:rgba(239,234,224,.4);margin-top:16px" id="again">${T('retake')}</button></div></section>
        <section class="sec"><div class="wrap"><div class="sec-h"><h2 class="disp">${T('see_picks')}</h2></div><div class="grid">${recs.map(card).join('')}</div></div></section></div>`;
      $('#again').onclick = () => { step = 0; picks.length = 0; draw(); };
    };
    draw();
  });

  // VOTE
  route(/^\/vote$/, async (main) => {
    setTitle(T('vote'));
    const cs = await api('/api/concepts');
    main.innerHTML = `<div class="page wrap"><div class="shop-head"><div><div class="eyebrow">${T('vote')}</div><h1 class="disp">${T('vote_t')}</h1><p class="muted" style="max-width:560px">${T('vote_d')}</p></div></div>
      <div class="vote-grid" style="padding-bottom:80px">${cs.map((c) => `<article class="vote-card"><div class="media">${AthrArt.render(c.art, { color: c.color, view: 'front' })}</div><h3>${esc(L(c, 'title'))}</h3><p class="muted">${esc(L(c, 'desc'))}</p>
        <div class="meter"><i style="width:${Math.min(100, (c.votes / c.goal) * 100)}%"></i></div><div style="display:flex;justify-content:space-between;align-items:center;font-size:13px"><span class="num">${T('of_goal', c.votes, c.goal)}</span>
        ${S.user ? `<button class="btn sm ${c.voted ? 'ghost' : ''}" data-vote="${c.id}" ${c.voted ? 'disabled' : ''}>${c.voted ? '✓ ' + T('voted') : T('vote_cta')}</button>` : `<a class="btn sm ghost" href="/account?next=/vote" data-link>${T('vote_login')}</a>`}</div></article>`).join('')}</div></div>`;
    main.querySelector('.vote-grid').onclick = async (e) => { const b = e.target.closest('[data-vote]'); if (!b) return; try { await api(`/api/concepts/${b.dataset.vote}/vote`, { method: 'POST' }); render(); } catch (er) { toast(errMsg(er), { err: true }); } };
  });

  // STORY
  route(/^\/story$/, async (main) => {
    setTitle(T('story'));
    const ar = S.lang === 'ar';
    main.innerHTML = `<div class="page"><section class="sec"><div class="wrap"><div class="eyebrow">${T('story')}</div><h1 class="disp" style="font-size:clamp(56px,10vw,160px);margin:14px 0 40px">${T('story_h')}</h1>
      <p class="manifesto reveal">${ar ? '«أثر» كلمة تعني ما يبقى بعد أن تمضي. بدأنا في الرياض بسؤال بسيط: لماذا لا تشبهنا الملابس التي نشتريها؟ فصنعنا قطعاً تحمل <em>الأقواس النجدية</em>، وتموّجات <em>الكثبان</em>، ونقش <em>السدو</em> — بلغة اليوم.' : '“Athr” means what remains after you have passed. We started in Riyadh with a simple question: why don’t the clothes we buy look like us? So we made pieces that carry <em>Najdi arches</em>, the ripples of <em>dunes</em>, the geometry of <em>Sadu</em> — in today’s language.'}</p>
      <div class="pillars reveal"><div><b>01</b>${ar ? 'إصدارات مرقّمة بدل الإنتاج الضخم. كل قطعة تعرف رقمها.' : 'Numbered drops over mass production. Every piece knows its number.'}</div><div><b>02</b>${ar ? 'التخصيص حق، لا رفاهية. اسمك يُطرّز في الرياض.' : 'Personalisation is a right, not a luxury. Your name, stitched in Riyadh.'}</div><div><b>03</b>${ar ? 'نخترع أدواتنا: من دلّة القهوة الحرارية إلى إبزيم الصقر.' : 'We invent our own objects — from the thermal dallah to the falcon buckle.'}</div><div><b>04</b>${ar ? 'المجتمع يقرر: تصاميمنا القادمة يختارها التصويت.' : 'The community decides: our next designs are chosen by vote.'}</div></div>
    </div></section><section class="sec bone"><div class="wrap split"><div class="atelier-stage reveal">${AthrArt.render({ type: 'flask', print: 'grid' }, { color: '#151514', view: 'editorial', label: 'Lab' })}</div><div class="reveal"><div class="eyebrow">ATHR Lab</div><h2 class="disp" style="font-size:clamp(42px,5vw,80px);margin:10px 0 16px">${ar ? 'من المنديل إلى المنتج.' : 'From napkin to product.'}</h2><p class="muted">${ar ? 'مختبر أثر هو المكان الذي نحوّل فيه الأفكار إلى أدوات حقيقية. نرسم، نصنع نماذج، نختبر في البر، ثم نُطلق بكميات صغيرة.' : 'ATHR Lab is where ideas become real objects. We sketch, prototype, test in the desert, then release in small runs.'}</p><a class="btn" style="margin-top:18px" href="/c/inventions" data-link>${ar ? 'اكتشف المختبر' : 'Explore the Lab'} ${I.arrow}</a></div></div></section></div>`;
  });

  // LEGAL / INFO pages
  const PAGES = {
    returns: { en: ['Returns', 'Return unworn items with tags within 14 days of delivery. Personalised and numbered-edition pieces are final sale unless faulty. Start a return by replying to your order email or contacting us with your order number. Refunds go back to the original payment method within 5–10 business days after inspection; cash-on-delivery orders are refunded by bank transfer.'], ar: ['الإرجاع', 'يمكن إرجاع القطع غير الملبوسة مع بطاقاتها خلال 14 يوماً من التسليم. القطع المخصصة والإصدارات المرقّمة غير قابلة للإرجاع إلا في حال وجود عيب. لبدء الإرجاع راسلنا برقم طلبك. يُعاد المبلغ لوسيلة الدفع الأصلية خلال 5–10 أيام عمل بعد الفحص، وطلبات الدفع عند الاستلام تُسترد بتحويل بنكي.'] },
    shipping: { en: ['Shipping', 'Riyadh: 1–2 business days. Rest of Saudi Arabia: 2–5 days. GCC: 4–7 days. International: 7–14 days. Free shipping in Saudi Arabia on orders over SAR 400. Cash on delivery is available within Saudi Arabia. All prices include 15% VAT.'], ar: ['الشحن', 'الرياض: 1–2 يوم عمل. باقي مناطق المملكة: 2–5 أيام. دول الخليج: 4–7 أيام. دولي: 7–14 يوماً. شحن مجاني داخل المملكة للطلبات فوق 400 ريال. الدفع عند الاستلام متاح داخل المملكة. جميع الأسعار شاملة ضريبة القيمة المضافة 15٪.'] },
    privacy: { en: ['Privacy', 'We collect only what we need to fulfil your order and run your account: name, contact details, address and order history. Card details are handled by our licensed payment providers and never stored on our servers. We use first-party analytics to improve the store. You can ask us to export or delete your data at any time. We process data in line with the Saudi Personal Data Protection Law (PDPL).'], ar: ['الخصوصية', 'نجمع فقط ما نحتاجه لتنفيذ طلبك وإدارة حسابك: الاسم وبيانات التواصل والعنوان وسجل الطلبات. بيانات البطاقات تعالجها جهات دفع مرخّصة ولا تُخزّن على خوادمنا. نستخدم تحليلات داخلية لتحسين المتجر. يمكنك طلب تصدير بياناتك أو حذفها في أي وقت. نعالج البيانات وفق نظام حماية البيانات الشخصية في المملكة.'] },
    terms: { en: ['Terms', 'Prices are in Saudi riyals and include VAT. Other currencies are shown for reference; you are charged in SAR. Orders are confirmed when payment is verified, or for cash on delivery when the order is placed. We may cancel orders affected by pricing errors or stock discrepancies and will refund any payment in full. Numbered editions are limited to the stated quantity.'], ar: ['الشروط', 'الأسعار بالريال السعودي وشاملة الضريبة. العملات الأخرى للاسترشاد فقط ويتم الخصم بالريال. يُؤكد الطلب عند التحقق من الدفع، أو عند إنشائه في حالة الدفع عند الاستلام. يحق لنا إلغاء الطلبات المتأثرة بأخطاء التسعير أو المخزون مع رد المبلغ كاملاً. الإصدارات المرقّمة محدودة بالكمية المعلنة.'] },
  };
  route(/^\/page\/([\w-]+)$/, async (main, slug) => {
    const pg = PAGES[slug]; if (!pg) throw { status: 404 };
    const [t, body] = pg[S.lang]; setTitle(t);
    main.innerHTML = `<div class="page wrap" style="max-width:820px;padding-bottom:100px"><h1 class="disp" style="font-size:clamp(48px,7vw,96px);margin:36px 0 24px">${t}</h1><p style="font-size:17px;line-height:1.8">${body}</p></div>`;
  });

  // WISHLIST
  route(/^\/wishlist$/, async (main) => {
    setTitle(T('wishlist'));
    const list = S.wish.length ? await api('/api/products?ids=' + S.wish.join(',')) : [];
    cacheCards(list);
    main.innerHTML = `<div class="page wrap" style="padding-bottom:80px"><div class="shop-head"><h1 class="disp">${T('wishlist')}</h1></div>${list.length ? `<div class="grid">${list.map(card).join('')}</div>` : `<div class="empty"><p class="disp">${T('wl_empty')}</p><p class="muted">${T('wl_d')}</p><a class="btn" href="/shop" data-link style="margin-top:16px">${T('shop_now')}</a></div>`}</div>`;
  });

  // CHECKOUT
  const COUNTRIES = ['SA', 'AE', 'KW', 'BH', 'QA', 'OM', 'EG', 'JO', 'GB', 'US', 'FR', 'DE', 'TR'];
  const KSA_CITIES = [['Riyadh', 'الرياض'], ['Jeddah', 'جدة'], ['Makkah', 'مكة المكرمة'], ['Madinah', 'المدينة المنورة'], ['Dammam', 'الدمام'], ['Khobar', 'الخبر'], ['Dhahran', 'الظهران'], ['Taif', 'الطائف'], ['Tabuk', 'تبوك'], ['Abha', 'أبها'], ['Khamis Mushait', 'خميس مشيط'], ['Buraidah', 'بريدة'], ['Hail', 'حائل'], ['Jazan', 'جازان'], ['Najran', 'نجران'], ['Al Ahsa', 'الأحساء'], ['Jubail', 'الجبيل'], ['Yanbu', 'ينبع'], ['AlUla', 'العلا'], ['Al Kharj', 'الخرج']];
  route(/^\/checkout$/, async (main) => {
    setTitle(T('checkout'));
    if (!S.cart.items.length) { main.innerHTML = `<div class="page wrap empty"><p class="disp">${T('empty_bag')}</p><a class="btn" href="/shop" data-link style="margin-top:16px">${T('continue')}</a></div>`; return; }
    track('checkout_start', { value: S.cart.items.reduce((s, i) => s + i.p.price * i.qty, 0) });
    const methods = S.boot.payment_methods;
    const hasOnline = methods.some((m) => m.online);
    const addrs = S.user ? await api('/api/account/addresses').catch(() => []) : [];
    const a0 = addrs[0] || {};
    const dn = (() => { try { return new Intl.DisplayNames([S.lang], { type: 'region' }); } catch { return { of: (c) => c }; } })();
    const st = { code: '', points: 0, method: (methods.find((m) => m.online) || methods[0] || {}).id };
    main.innerHTML = `<div class="page wrap"><div class="crumbs"><a href="/" data-link>${T('home')}</a><span>/</span><span>${T('checkout')}</span></div>
      <div class="co"><form id="coF" class="form" novalidate>
        <h2><i>1</i>${T('contact')}</h2>
        ${S.user ? `<p class="muted" style="margin:0">${esc(S.user.email)}</p><input type="hidden" name="email" value="${esc(S.user.email)}">` : `<p class="muted" style="margin:0;font-size:13px">${T('have_account')} <a class="link" href="/account?next=/checkout" data-link>${T('sign_in')}</a> · ${T('guest_ok')}</p>
        <label class="fld"><span>${T('email')}</span><input name="email" type="email" autocomplete="email" required value="${esc(store.get('email', ''))}"><span class="msg"></span></label>`}
        <label class="fld"><span>${T('phone')}</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" required placeholder="05xxxxxxxx" value="${esc(a0.phone || (S.user && S.user.phone) || '')}" dir="ltr"><span class="msg"></span></label>
        <label class="check"><input type="checkbox" name="newsletter" checked> ${T('join_news')}</label>
        <h2><i>2</i>${T('delivery')}</h2>
        ${addrs.length ? `<label class="fld"><span>${T('addresses')}</span><select id="savedAddr">${addrs.map((a, i) => `<option value="${i}">${esc(a.name)} — ${esc(a.city)}, ${esc(a.street)}</option>`).join('')}<option value="-1">+ ${T('add_address')}</option></select></label>` : ''}
        <label class="fld"><span>${T('full_name')}</span><input name="name" autocomplete="name" required value="${esc(a0.name || (S.user && S.user.name) || '')}"><span class="msg"></span></label>
        <div class="row2"><label class="fld"><span>${T('country')}</span><select name="country" autocomplete="country">${COUNTRIES.map((c) => `<option value="${c}" ${(a0.country || 'SA') === c ? 'selected' : ''}>${esc(dn.of(c))}</option>`).join('')}</select></label>
        <label class="fld"><span>${T('city')}</span><input name="city" list="cities" autocomplete="address-level2" required value="${esc(a0.city || '')}"><datalist id="cities">${KSA_CITIES.map((c) => `<option value="${S.lang === 'ar' ? c[1] : c[0]}">`).join('')}</datalist><span class="msg"></span></label></div>
        <div class="row2"><label class="fld"><span>${T('district')}</span><input name="district" autocomplete="address-level3" value="${esc(a0.district || '')}"></label><label class="fld"><span>${T('postal')}</span><input name="postal" autocomplete="postal-code" inputmode="numeric" value="${esc(a0.postal || '')}" dir="ltr"></label></div>
        <label class="fld"><span>${T('street')}</span><input name="street" autocomplete="street-address" required value="${esc(a0.street || '')}"><span class="msg"></span></label>
        <label class="fld"><span>${T('short_addr')}</span><input name="national_address" maxlength="12" placeholder="RRRD2929" value="${esc(a0.national_address || '')}" dir="ltr"></label>
        ${S.user && !addrs.length ? `<label class="check"><input type="checkbox" name="save_address" checked> ${T('save_addr')}</label>` : ''}
        <label class="fld"><span>${T('notes')}</span><input name="notes" maxlength="400"></label>
        <h2><i>3</i>${T('payment')}</h2>
        ${!hasOnline ? `<div class="notice">${T('no_online')}</div>` : ''}
        <div class="pay-opts">${methods.map((m) => `<label class="pay-opt"><input type="radio" name="pm" value="${m.id}" ${m.id === st.method ? 'checked' : ''}><span><b>${esc(L(m, 'label'))}</b><small>${m.id === 'cod' ? T('pay_cod_d') + (S.boot.cod.fee ? ` (+${money(S.boot.cod.fee)})` : '') : m.id === 'bank_transfer' ? T('pay_bank_d') : T('pay_online_d')}</small></span></label>`).join('')}</div>
        <div id="payBox"></div>
        <button class="btn block" id="placeBtn" style="margin-top:20px;height:58px">${T('place_order')}</button>
        <div class="trust">${S.cur !== 'SAR' ? `<span>${T('charged_sar')}</span>` : ''}<span>${I.lock}${T('trust4d')}</span><span>${I.ret}${T('trust3')}</span></div>
      </form>
      <aside class="co-sum"><div id="sumLines"></div>
        <div style="display:flex;gap:8px;margin:14px 0"><label class="sr" for="code">${T('discount_code')}</label><input id="code" placeholder="${T('discount_code')}" style="flex:1;height:44px;border:1px solid var(--line-2);padding:0 12px;background:#fff;text-transform:uppercase;min-width:0" value="${esc(store.get('code', ''))}"><button class="btn sm" type="button" id="codeBtn" style="height:44px">${T('apply_code')}</button></div>
        <div id="codeMsg" class="muted" style="font-size:12px"></div>
        ${S.user && S.user.points >= 10 ? `<label class="check" style="margin:10px 0"><input type="checkbox" id="usePts"> <span id="ptsLbl"></span></label>` : ''}
        <div id="sumTotals"></div></aside></div></div>`;

    const f = $('#coF');
    if ($('#savedAddr')) $('#savedAddr').onchange = (e) => { const a = addrs[e.target.value] || {}; ['name', 'phone', 'city', 'district', 'street', 'postal', 'national_address'].forEach((k) => (f.elements[k].value = a[k] || '')); f.elements.country.value = a.country || 'SA'; reprice(); };
    let priced = null;
    const reprice = debounce(async () => {
      const body = { items: S.cart.items.map((i) => ({ variant_id: i.variant_id, qty: i.qty, custom: i.custom || undefined })), code: st.code || undefined, country: f.elements.country.value, city: f.elements.city.value, payment_method: st.method, email: f.elements.email.value || undefined, points: st.points };
      try { priced = await api('/api/cart/price', { method: 'POST', body }); } catch (e) { return; }
      $('#sumLines').innerHTML = priced.lines.map((l) => `<div class="mini-line"><div class="th">${l.custom ? AthrArt.render(l.art, { color: l.color_hex, custom: l.custom }) : AthrArt.render(l.art, { color: l.color_hex })}<b>${l.qty}</b></div><div><span style="font-size:14px">${esc(L(l, 'name'))}</span><small>${esc(S.lang === 'ar' ? l.color_ar : l.color_en)} · ${esc(l.size)}${l.custom ? ` · “${esc(l.custom.text)}”` : ''}</small>${l.insufficient ? `<small style="color:var(--clay)">${T('low_stock', l.stock)}</small>` : ''}</div><span class="num">${money(l.line_total)}</span></div>`).join('');
      const z = priced.zone;
      $('#sumTotals').innerHTML = `<div class="sum-line"><span>${T('subtotal')}</span><span class="num">${money(priced.subtotal)}</span></div>
        ${priced.discount ? `<div class="sum-line"><span>${T('discount')} (${esc(priced.code)})</span><span class="num">−${money(priced.discount)}</span></div>` : ''}
        ${priced.points_value ? `<div class="sum-line"><span>${T('points')}</span><span class="num">−${money(priced.points_value)}</span></div>` : ''}
        <div class="sum-line"><span>${T('shipping')}${z ? ` <small class="muted">(${esc(L(z, 'name'))} · ${esc(L(z, 'eta'))})</small>` : ''}</span><span class="num">${priced.shipping ? money(priced.shipping) : T('free')}</span></div>
        ${priced.cod_fee ? `<div class="sum-line"><span>${T('cod_fee')}</span><span class="num">${money(priced.cod_fee)}</span></div>` : ''}
        <div class="sum-line total"><span>${T('total')}</span><span class="num">${money(priced.total)}</span></div><div class="sum-line muted" style="font-size:12px"><span>${T('vat')}</span><span class="num">${money(priced.vat)}</span></div>
        ${S.cur !== 'SAR' ? `<div class="muted" style="font-size:12px">${T('charged_sar')} (${money(priced.total, { sar: true })})</div>` : ''}`;
      $('#codeMsg').textContent = priced.code_error ? (I18N[S.lang].errors[priced.code_error.error] || T('err_code')) : priced.code ? '✓ ' + priced.code : '';
      $('#codeMsg').style.color = priced.code_error ? 'var(--clay)' : '';
      if ($('#ptsLbl')) { const maxP = Math.min(S.user.points, Math.floor(((priced.subtotal - priced.discount) * 0.3) / S.boot.points.redeem_value)); $('#ptsLbl').textContent = T('use_points', maxP, money(maxP * S.boot.points.redeem_value)); $('#usePts').dataset.max = maxP; }
      $('#placeBtn').textContent = st.method && methods.find((m) => m.id === st.method && m.online) ? `${T('pay_now')} ${money(priced.total, { sar: true })}` : `${T('place_order')} — ${money(priced.total)}`;
      $('#placeBtn').disabled = priced.errors.length > 0;
    }, 150);
    reprice();
    f.addEventListener('input', (e) => { if (['city', 'country', 'email'].includes(e.target.name)) reprice(); });
    f.addEventListener('change', (e) => { if (e.target.name === 'pm') { st.method = e.target.value; reprice(); } if (e.target.name === 'country') reprice(); });
    f.elements.email && f.elements.email.addEventListener('blur', () => { const v = f.elements.email.value; if (/.+@.+\..+/.test(v)) { store.set('email', v); syncCart(); } });
    $('#codeBtn').onclick = () => { st.code = $('#code').value.trim().toUpperCase(); store.set('code', st.code); reprice(); };
    if (st.code === '' && $('#code').value) { st.code = $('#code').value.trim().toUpperCase(); reprice(); }
    if ($('#usePts')) $('#usePts').onchange = (e) => { st.points = e.target.checked ? Number(e.target.dataset.max || 0) : 0; reprice(); };

    const validate = () => {
      let ok = true;
      const setErr = (name, bad) => { const el = f.elements[name]; if (!el || el.type === 'hidden') return; const w = el.closest('.fld'); w && w.classList.toggle('err', bad); if (bad) ok = false; };
      setErr('email', !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.elements.email.value));
      const phone = f.elements.phone.value.replace(/\s/g, '');
      setErr('phone', f.elements.country.value === 'SA' ? !/^(\+?966|0)?5\d{8}$/.test(phone) : !/^\+?\d{8,15}$/.test(phone));
      setErr('name', f.elements.name.value.trim().length < 2);
      setErr('city', f.elements.city.value.trim().length < 2);
      setErr('street', f.elements.street.value.trim().length < 2);
      return ok;
    };
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (!validate()) { toast(T('err_validation'), { err: true }); const first = $('.fld.err input', f); first && first.focus(); return; }
      if (!st.method) return toast(I18N[S.lang].errors.payment_method_unavailable, { err: true });
      const btn = $('#placeBtn'); btn.disabled = true; btn.textContent = T('placing');
      let phone = f.elements.phone.value.replace(/\s/g, '');
      if (f.elements.country.value === 'SA') phone = '+966' + phone.replace(/^(\+?966|0)/, '');
      try {
        const r = await api('/api/checkout', { method: 'POST', body: {
          items: S.cart.items.map((i) => ({ variant_id: i.variant_id, qty: i.qty, custom: i.custom || undefined })), email: f.elements.email.value.trim(), name: f.elements.name.value.trim(), phone,
          address: { country: f.elements.country.value, city: f.elements.city.value.trim(), district: f.elements.district.value.trim(), street: f.elements.street.value.trim(), postal: f.elements.postal.value.trim(), national_address: f.elements.national_address.value.trim() },
          payment_method: st.method, code: st.code || undefined, points: st.points || undefined, notes: f.elements.notes.value || undefined, cart_id: S.cart.id, utm: S.utm ? Object.fromEntries(Object.entries(S.utm).filter(([k]) => k !== 'at')) : undefined,
          newsletter: f.elements.newsletter.checked, save_address: !!(f.elements.save_address && f.elements.save_address.checked) } });
        S.cart = { id: uid(), items: [] }; store.set('cart', S.cart); store.set('code', ''); updateCounts();
        if (r.payment && r.payment.provider === 'tap') { location.href = r.payment.redirect; return; }
        if (r.payment && r.payment.provider === 'moyasar') { go(`/order/${r.number}?t=${r.token}&pay=1`); return; }
        go(`/order/${r.number}?t=${r.token}&new=1`);
      } catch (er) {
        btn.disabled = false; btn.textContent = T('place_order');
        toast(errMsg(er), { err: true, ms: 6000 });
        if (er.error === 'cart_errors') reprice();
      }
    };
  });

  // Moyasar hosted form (cards, mada, Apple Pay, STC Pay) — loaded only when the provider is configured
  function loadMoyasar() {
    if (window.Moyasar) return Promise.resolve();
    const v = (S.boot && S.boot.moyasar_version) || '1.14.0';
    return new Promise((res, rej) => {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = `https://cdn.moyasar.com/mpf/${v}/moyasar.css`; document.head.appendChild(l);
      const s = document.createElement('script'); s.src = `https://cdn.moyasar.com/mpf/${v}/moyasar.js`; s.onload = res; s.onerror = rej; document.head.appendChild(s);
    });
  }
  async function mountMoyasar(el, pay) {
    el.innerHTML = '<div class="mysr-form"></div>';
    try {
      await loadMoyasar();
      window.Moyasar.init({ element: '.mysr-form', amount: pay.amount, currency: pay.currency, description: pay.description, publishable_api_key: pay.publishable_key, callback_url: pay.callback_url, metadata: pay.metadata, methods: ['creditcard', 'stcpay', 'applepay'], supported_networks: ['mada', 'visa', 'mastercard'], language: S.lang, apple_pay: { country: 'SA', label: 'ATHR', validate_merchant_url: 'https://api.moyasar.com/v1/applepay/initiate' } });
    } catch { el.innerHTML = `<div class="notice">${T('err_generic')}</div>`; }
  }

  // ORDER CONFIRMATION / TRACKING
  route(/^\/order\/([\w-]+)$/, async (main, number) => {
    const qs = new URLSearchParams(location.search);
    const o = await api(`/api/orders/${number}${qs.get('t') ? '?t=' + encodeURIComponent(qs.get('t')) : ''}`);
    setTitle(`${T('order_no')} ${o.number}`);
    const steps = ['pending_payment', 'processing', 'shipped', 'delivered'];
    const idx = o.status === 'paid' ? 1 : steps.indexOf(o.status);
    const editions = o.items.filter((i) => i.edition_numbers);
    main.innerHTML = `<div class="page wrap" style="max-width:900px;padding-bottom:100px">
      <div style="padding:48px 0 10px"><div class="eyebrow">${T('order_no')} <span class="num">${esc(o.number)}</span></div><h1 class="disp" style="font-size:clamp(52px,8vw,110px);margin:10px 0">${o.status === 'pending_payment' ? T('order_pending') : T('order_thanks')}</h1>
      <p class="muted">${o.status === 'pending_payment' ? '' : T('order_received')} ${esc(o.email)}</p><span class="status ${o.status}">${T('st_' + o.status)}</span></div>
      ${qs.get('pay') === 'failed' ? `<div class="notice">${T('pay_failed')}</div>` : ''}
      <div id="payArea"></div>
      ${o.status !== 'cancelled' ? `<div class="timeline">${steps.map((s, i) => `<div class="${i <= idx ? 'on' : ''}"><i></i>${T('st_' + (s === 'pending_payment' && o.payment_method === 'cod' ? 'processing' : s))}</div>`).filter((_, i) => !(i === 0 && o.payment_method === 'cod')).join('')}</div>` : ''}
      ${o.tracking_no ? `<div class="box"><b>${esc(o.carrier || '')}</b> · <span class="num">${esc(o.tracking_no)}</span></div>` : ''}
      ${editions.map((i) => i.edition_numbers.map((n) => `<div class="cert"><div class="eyebrow">${T('your_number')} — ${esc(L(i, 'name'))}</div><div class="no num">No. ${String(n).padStart(3, '0')} <span style="font-size:28px" class="muted">/ ${i.edition_size}</span></div></div>`).join('')).join('')}
      ${o.bank && o.status === 'pending_payment' ? `<div class="box" style="margin:20px 0"><h3 style="margin-top:0">${T('bank_details')}</h3><p>${esc(o.bank.bank)}<br>${esc(o.bank.beneficiary)}<br><b class="num" dir="ltr">${esc(o.bank.iban)}</b></p><p class="muted">${T('bank_ref')} <b>${esc(o.number)}</b></p></div>` : ''}
      <div class="box" style="margin-top:20px">${o.items.map((l) => `<div class="mini-line"><div class="th">${AthrArt.render(l.art, { color: l.color_hex, custom: l.custom })}<b>${l.qty}</b></div><div><span>${esc(L(l, 'name'))}</span><small>${esc(S.lang === 'ar' ? l.color_ar : l.color_en)} · ${esc(l.size)}${l.custom ? ` · “${esc(l.custom.text)}”` : ''}</small></div><span class="num">${money(l.line_total, { sar: true })}</span></div>`).join('')}
        <div class="sum-line" style="margin-top:10px"><span>${T('subtotal')}</span><span class="num">${money(o.subtotal, { sar: true })}</span></div>${Number(o.discount) ? `<div class="sum-line"><span>${T('discount')}</span><span class="num">−${money(o.discount, { sar: true })}</span></div>` : ''}<div class="sum-line"><span>${T('shipping')}</span><span class="num">${Number(o.shipping) ? money(o.shipping, { sar: true }) : T('free')}</span></div>${Number(o.cod_fee) ? `<div class="sum-line"><span>${T('cod_fee')}</span><span class="num">${money(o.cod_fee, { sar: true })}</span></div>` : ''}
        <div class="sum-line total"><span>${T('total')}</span><span class="num">${money(o.total, { sar: true })}</span></div><div class="sum-line muted" style="font-size:12px"><span>${T('vat')}</span><span class="num">${money(o.vat, { sar: true })}</span></div></div>
      <div class="box" style="margin-top:12px;font-size:14px"><b>${esc(o.name)}</b><br>${esc(o.address.street)}${o.address.district ? ', ' + esc(o.address.district) : ''}<br>${esc(o.address.city)}, ${esc(o.address.country)}</div>
      <div style="margin-top:24px;display:flex;gap:10px;flex-wrap:wrap"><a class="btn" href="/shop" data-link>${T('continue')}</a>${!S.user ? `<a class="btn ghost" href="/account?email=${encodeURIComponent(o.email)}" data-link>${T('register')}</a>` : ''}</div></div>`;
    if (o.payment && (qs.get('pay') || o.status === 'pending_payment')) mountMoyasar($('#payArea'), o.payment);
  });
  route(/^\/track$/, async (main) => {
    setTitle(T('track'));
    main.innerHTML = `<div class="page wrap" style="max-width:560px;padding:60px var(--pad) 100px"><h1 class="disp" style="font-size:clamp(48px,7vw,90px);margin:0 0 10px">${T('track')}</h1><p class="muted">${T('track_d')}</p>
      <form class="form" id="trF"><label class="fld"><span>${T('order_no')}</span><input name="number" required placeholder="ATH-…" dir="ltr"></label><label class="fld"><span>${T('email')}</span><input name="email" type="email" required></label><button class="btn">${T('find')}</button></form></div>`;
    $('#trF').onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(e.target); try { const r = await api('/api/track', { method: 'POST', body: { number: fd.get('number').trim(), email: fd.get('email').trim() } }); go(`/order/${r.number}?t=${r.token}`); } catch (er) { toast(errMsg(er), { err: true }); } };
  });

  // ACCOUNT
  route(/^\/account$/, async (main) => {
    setTitle(T('account'));
    const qs = new URLSearchParams(location.search);
    if (!S.user) {
      let mode = qs.get('email') ? 'register' : 'login';
      const draw = () => {
        main.innerHTML = `<div class="page wrap" style="max-width:520px;padding:48px var(--pad) 100px"><h1 class="disp" style="font-size:clamp(48px,7vw,90px);margin:0 0 20px">${mode === 'login' ? T('login') : T('register')}</h1>
          <div class="tabs"><button class="${mode === 'login' ? 'on' : ''}" data-m="login">${T('login')}</button><button class="${mode === 'register' ? 'on' : ''}" data-m="register">${T('register')}</button></div>
          <form class="form" id="authF">${mode === 'register' ? `<label class="fld"><span>${T('name')}</span><input name="name" required autocomplete="name"></label>` : ''}
          <label class="fld"><span>${T('email')}</span><input name="email" type="email" required autocomplete="email" value="${esc(qs.get('email') || store.get('email', ''))}"></label>
          <label class="fld"><span>${T('password')}</span><input name="password" type="password" required minlength="${mode === 'register' ? 8 : 1}" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}"></label>
          ${mode === 'register' ? `<label class="fld"><span>${T('phone')}</span><input name="phone" type="tel" dir="ltr" placeholder="05xxxxxxxx"></label><label class="check"><input type="checkbox" name="marketing" checked> ${T('marketing_ok')}</label>` : ''}
          <button class="btn block">${mode === 'login' ? T('login') : T('register')}</button></form></div>`;
        main.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) { mode = b.dataset.m; draw(); } };
        $('#authF').onsubmit = async (e) => {
          e.preventDefault(); const fd = new FormData(e.target);
          try {
            const r = await api('/api/auth/' + mode, { method: 'POST', body: mode === 'login' ? { email: fd.get('email'), password: fd.get('password') } : { name: fd.get('name'), email: fd.get('email'), password: fd.get('password'), phone: fd.get('phone') || '', marketing: !!fd.get('marketing'), lang: S.lang } });
            await onLogin(r.user);
            go(qs.get('next') || '/account', true);
          } catch (er) { toast(er.error === 'validation' ? (mode === 'register' ? (S.lang === 'ar' ? 'كلمة المرور 8 أحرف على الأقل، وتحقق من البريد.' : 'Password needs 8+ characters; check your email.') : T('err_validation')) : errMsg(er), { err: true }); }
        };
      };
      return draw();
    }
    const tab = qs.get('tab') || 'orders';
    const u = S.user;
    main.innerHTML = `<div class="page wrap"><div class="shop-head"><div><div class="eyebrow">${T('account')}</div><h1 class="disp">${T('welcome_back', esc((u.name || '').split(' ')[0]))}</h1></div>${u.role === 'admin' ? '<a class="btn" href="/admin">Admin</a>' : ''}</div>
      <div class="acct"><nav class="tabs" style="flex-direction:column;border:0" aria-label="account">${[['orders', T('orders')], ['points', T('points')], ['addresses', T('addresses')], ['profile', T('profile')]].map(([k, t]) => `<a href="/account?tab=${k}" data-link style="padding:12px 0;border-bottom:1px solid var(--line);${tab === k ? 'font-weight:600' : ''}">${t}</a>`).join('')}<a href="/wishlist" data-link style="padding:12px 0;border-bottom:1px solid var(--line)">${T('wishlist')}</a><button id="logout" style="text-align:start;padding:12px 0" class="muted">${T('logout')}</button></nav><div id="acctBody"></div></div></div>`;
    $('#logout').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); S.user = null; go('/'); };
    const body = $('#acctBody');
    if (tab === 'orders') {
      const os = await api('/api/account/orders');
      body.innerHTML = os.length ? `<table class="orders-t"><thead><tr><th>${T('order_no')}</th><th></th><th>${T('total')}</th><th></th></tr></thead><tbody>${os.map((o) => `<tr><td class="num"><a class="link" href="/order/${o.number}?t=${o.access_token}" data-link>${o.number}</a><br><small class="muted">${new Date(o.created_at).toLocaleDateString(S.lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-GB')}</small></td><td><span class="status ${o.status}">${T('st_' + o.status)}</span></td><td class="num">${money(o.total, { sar: true })}</td><td><a class="link" href="/order/${o.number}?t=${o.access_token}" data-link>${T('track')}</a></td></tr>`).join('')}</tbody></table>` : `<div class="empty" style="padding:40px 0"><p class="disp" style="font-size:40px">${T('no_orders')}</p><a class="btn" href="/shop" data-link style="margin-top:12px">${T('shop_now')}</a></div>`;
    } else if (tab === 'points') {
      const pt = await api('/api/account/points');
      const link = `${location.origin}/?ref=${pt.referral_code}`;
      body.innerHTML = `<div class="split" style="align-items:start"><div class="box"><div class="eyebrow">${T('points')}</div><div class="disp num" style="font-size:96px">${pt.points}</div><p class="muted">${T('points_d', money(100 * pt.redeem_value))}</p></div>
        <div class="box"><div class="eyebrow">${T('referral')}</div><div class="disp num" style="font-size:44px;margin:10px 0">${esc(pt.referral_code)}</div><p class="muted">${T('ref_d', pt.referee_pct, pt.referral_bonus)}</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" id="cpRef">${T('copy_link')}</button><a class="btn ghost sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent((S.lang === 'ar' ? `خصم ${pt.referee_pct}٪ على أول طلب من أثر بكود ${pt.referral_code}: ` : `${pt.referee_pct}% off your first ATHR order with ${pt.referral_code}: `) + link)}">WhatsApp</a></div></div></div>
        <table class="orders-t" style="margin-top:24px">${pt.ledger.map((l) => `<tr><td>${esc(l.reason)}</td><td class="num">${l.delta > 0 ? '+' : ''}${l.delta}</td><td class="muted">${new Date(l.created_at).toLocaleDateString()}</td></tr>`).join('')}</table>`;
      $('#cpRef').onclick = () => navigator.clipboard.writeText(link).then(() => toast(T('copied')));
    } else if (tab === 'addresses') {
      const as = await api('/api/account/addresses');
      body.innerHTML = `${as.map((a) => `<div class="box" style="margin-bottom:10px;display:flex;justify-content:space-between;gap:12px"><div><b>${esc(a.name)}</b> <span class="muted num">${esc(a.phone)}</span><br>${esc(a.street)}, ${esc(a.district)}<br>${esc(a.city)}, ${esc(a.country)}</div><button class="link" data-del="${a.id}">${T('delete')}</button></div>`).join('')}
        <h3>${T('add_address')}</h3><form class="form" id="adF"><div class="row2"><label class="fld"><span>${T('full_name')}</span><input name="name" required></label><label class="fld"><span>${T('phone')}</span><input name="phone" required dir="ltr" placeholder="+9665xxxxxxxx"></label></div>
        <div class="row2"><label class="fld"><span>${T('city')}</span><input name="city" required list="cities2"><datalist id="cities2">${KSA_CITIES.map((c) => `<option value="${S.lang === 'ar' ? c[1] : c[0]}">`).join('')}</datalist></label><label class="fld"><span>${T('district')}</span><input name="district"></label></div>
        <label class="fld"><span>${T('street')}</span><input name="street" required></label><div class="row2"><label class="fld"><span>${T('postal')}</span><input name="postal"></label><label class="fld"><span>${T('short_addr')}</span><input name="national_address" maxlength="12"></label></div><button class="btn">${T('save')}</button></form>`;
      body.onclick = async (e) => { const d = e.target.closest('[data-del]'); if (d) { await api('/api/account/addresses/' + d.dataset.del, { method: 'DELETE' }); render(); } };
      $('#adF').onsubmit = async (e) => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)); try { await api('/api/account/addresses', { method: 'POST', body: { ...fd, country: 'SA', is_default: !as.length } }); render(); } catch (er) { toast(errMsg(er), { err: true }); } };
    } else {
      body.innerHTML = `<form class="form" id="pfF" style="max-width:520px"><label class="fld"><span>${T('name')}</span><input name="name" value="${esc(u.name || '')}"></label><label class="fld"><span>${T('phone')}</span><input name="phone" value="${esc(u.phone || '')}" dir="ltr"></label><label class="check"><input type="checkbox" name="marketing_opt_in" ${u.marketing_opt_in ? 'checked' : ''}> ${T('marketing_ok')}</label><button class="btn">${T('save')}</button></form>
        <div class="box" style="margin-top:24px;max-width:520px"><div class="eyebrow">${T('dna')}</div><p style="font-size:20px">${S.dna ? esc(S.dna.name[S.lang]) : '—'}</p><a class="link" href="/dna" data-link>${S.dna ? T('retake') : T('take_dna')}</a></div>`;
      $('#pfF').onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(e.target); const r = await api('/api/account', { method: 'PUT', body: { name: fd.get('name'), phone: fd.get('phone'), marketing_opt_in: !!fd.get('marketing_opt_in') } }); S.user = r.user; toast('✓'); };
    }
  });

  async function onLogin(user) {
    S.user = user;
    if (S.wish.length) S.wish = await api('/api/wishlist-sync', { method: 'POST', body: { ids: S.wish } }); else S.wish = await api('/api/wishlist');
    store.set('wish', S.wish);
    if (user.style_dna && !S.dna) { S.dna = user.style_dna; store.set('dna', S.dna); }
    updateCounts(); syncCart();
  }

  // ---------- boot ----------
  async function boot() {
    const qs = new URLSearchParams(location.search);
    // first-touch attribution (30 days): utm_* and influencer ref codes
    const utm = {}; ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'ref'].forEach((k) => { if (qs.get(k)) utm[k] = qs.get(k).slice(0, 80); });
    if (Object.keys(utm).length) { S.utm = { ...utm, at: Date.now() }; store.set('utm', S.utm); if (utm.ref && /^REF-/i.test(utm.ref)) store.set('code', utm.ref.toUpperCase()); }
    else if (S.utm && Date.now() - S.utm.at > 30 * 864e5) { S.utm = null; store.set('utm', null); }
    S.boot = await api('/api/bootstrap');
    S.user = S.boot.user;
    if (!S.boot.currencies[S.cur]) S.cur = 'SAR';
    if (qs.get('restore')) { try { const c = await api('/api/cart/' + encodeURIComponent(qs.get('restore'))); const items = []; for (const it of c.items) { const v = await api('/api/cart/price', { method: 'POST', body: { items: [it] } }); const l = v.lines[0]; if (l) items.push({ variant_id: l.variant_id, qty: it.qty, custom: l.custom, p: { id: l.product_id, slug: l.slug, name_en: l.name_en, name_ar: l.name_ar, art: l.art, hex: l.color_hex, size: l.size, color_en: l.color_en, color_ar: l.color_ar, price: l.unit_price } }); } S.cart = { id: qs.get('restore'), items }; store.set('cart', S.cart); setTimeout(openCart, 600); } catch {} }
    if (S.user) onLogin(S.user).catch(() => {});
    renderChrome();
    $('#bagBtn').onclick = openCart;
    $('#searchBtn').onclick = openSearch;
    $('#langBtn').onclick = () => { const l = S.lang === 'ar' ? 'en' : 'ar'; document.cookie = `athr_lang=${l};path=/;max-age=31536000;samesite=lax`; if (S.user) api('/api/account', { method: 'PUT', body: { lang: l } }).catch(() => {}); location.reload(); };
    $('#curSel').onchange = (e) => { S.cur = e.target.value; store.set('cur', S.cur); render(); };
    $('#menuBtn').onclick = () => openDrawer(`<div class="dr-h"><h3>${T('menu')}</h3><button class="icon-btn" data-close>${I.x}</button></div><div class="dr-b mobile-nav">
      <a href="/shop" data-link>${T('shop')}</a><a href="/shop?gender=men" data-link>${T('men')}</a><a href="/shop?gender=women" data-link>${T('women')}</a><a href="/drops" data-link>${T('drops')}</a><a href="/atelier" data-link>${T('atelier')}</a><a href="/dna" data-link>${T('dna')}</a><a href="/vote" data-link>${T('vote')}</a><a href="/story" data-link>${T('story')}</a><a href="/wishlist" data-link>${T('wishlist')}</a><a href="/track" data-link>${T('track')}</a>
      <div style="display:flex;gap:10px;margin-top:22px"><button class="btn ghost sm" id="mLang">${S.lang === 'ar' ? 'English' : 'العربية'}</button><select class="cur-sel" id="mCur" aria-label="Currency" style="height:40px">${Object.keys(S.boot.currencies).map((c) => `<option ${c === S.cur ? 'selected' : ''}>${c}</option>`).join('')}</select></div></div>`, true) || (setTimeout(() => { $('#mLang').onclick = $('#langBtn').onclick; $('#mCur').onchange = (e) => { S.cur = e.target.value; store.set('cur', S.cur); closeDrawer(); render(); }; }, 0));
    const onScroll = () => $('#hdr').classList.toggle('scrolled', scrollY > 10);
    addEventListener('scroll', onScroll, { passive: true });
    // marketing pixels — only when IDs are configured
    if (S.boot.pixels.ga4) { const s = document.createElement('script'); s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + S.boot.pixels.ga4; document.head.appendChild(s); window.dataLayer = window.dataLayer || []; window.gtag = function () { dataLayer.push(arguments); }; gtag('js', new Date()); gtag('config', S.boot.pixels.ga4); }
    if (qs.has('restore') || qs.has('ref') || qs.has('utm_source')) { ['restore', 'ref', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content'].forEach((k) => qs.delete(k)); history.replaceState({}, '', location.pathname + (qs.toString() ? '?' + qs : '')); }
    await render();
  }
  boot().catch((e) => { console.error(e); $('#main').innerHTML = `<div class="wrap empty"><p class="disp">${T('err_generic')}</p></div>`; });
})();
