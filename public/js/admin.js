/* ATHR admin — لوحة التحكم */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sar = (n) => new Intl.NumberFormat('ar-SA-u-nu-latn', { style: 'currency', currency: 'SAR', maximumFractionDigits: 0 }).format(Number(n) || 0);
  const num = (n) => new Intl.NumberFormat('en-US').format(Number(n) || 0);
  const dt = (d) => (d ? new Date(d).toLocaleString('ar-SA-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  async function api(path, opts = {}) {
    const o = { method: opts.method || 'GET', headers: { 'x-athr': '1' } };
    if (opts.form) o.body = opts.form; else if (opts.body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opts.body); }
    const r = await fetch(path, o); let j = null; try { j = await r.json(); } catch {}
    if (!r.ok) throw Object.assign({ status: r.status }, j || {});
    return j;
  }
  function toast(m, err) { const el = document.createElement('div'); el.className = 'toast' + (err ? ' err' : ''); el.textContent = m; $('#toasts').appendChild(el); setTimeout(() => el.remove(), 3500); }
  const fail = (e) => toast(e.issues ? e.issues.map((i) => `${i.path}: ${i.message}`).join(' · ') : e.error || 'خطأ', true);
  function modal(html) { const m = $('#modal'); $('.modal-panel', m).innerHTML = `<button class="icon-btn modal-x" data-close aria-label="إغلاق">✕</button>` + html; m.classList.add('open'); }
  const closeModal = () => $('#modal').classList.remove('open');
  document.addEventListener('click', (e) => { if (e.target.closest('#modal [data-close]')) closeModal(); });
  const ST = { pending_payment: 'بانتظار الدفع', paid: 'مدفوع', processing: 'قيد التجهيز', shipped: 'تم الشحن', delivered: 'تم التسليم', cancelled: 'ملغي', refunded: 'مسترد' };
  const PM = { cod: 'عند الاستلام', bank_transfer: 'تحويل بنكي', moyasar: 'Moyasar', tap: 'Tap', hyperpay: 'HyperPay' };

  let BOOT = null;
  const NAV = [
    ['', 'الرئيسية'], ['grp', 'المبيعات'], ['orders', 'الطلبات'], ['customers', 'العملاء'], ['abandoned', 'السلات المتروكة'],
    ['grp', 'الكتالوج'], ['products', 'المنتجات'], ['inventory', 'المخزون'], ['categories', 'الأقسام'], ['collections', 'المجموعات والإصدارات'],
    ['grp', 'التسويق'], ['discounts', 'أكواد الخصم'], ['campaigns', 'الحملات والمؤثرون'], ['newsletter', 'المشتركون'], ['reviews', 'التقييمات'], ['concepts', 'تصويت التصاميم'],
    ['grp', 'الإعدادات'], ['shipping_zones', 'مناطق الشحن'], ['outbox', 'البريد المرسل'], ['settings', 'الإعدادات والتكاملات'],
  ];

  function shell(active, title, actions = '') {
    $('#app').innerHTML = `<div class="adm-shell"><aside class="adm-side"><div class="brand"><img src="/brand/mark.svg" width="28" height="28" alt="">ATHR</div>
      ${NAV.map(([k, t]) => (k === 'grp' ? `<div class="grp">${t}</div>` : `<a href="/admin/${k}" class="${k === active ? 'on' : ''}" data-nav>${t}${k === 'orders' && BOOT.pending ? `<span class="cnt">${BOOT.pending}</span>` : ''}</a>`)).join('')}
      <div class="grp">—</div><a href="/" target="_blank">↗ عرض المتجر</a><a href="#" id="lo">تسجيل الخروج</a></aside>
      <main class="adm-main"><div class="adm-top"><h1>${title}</h1><div style="display:flex;gap:8px;flex-wrap:wrap">${actions}</div></div><div id="view"></div></main></div>`;
    $('#lo').onclick = async (e) => { e.preventDefault(); await api('/api/auth/logout', { method: 'POST' }); location.href = '/admin'; };
    return $('#view');
  }
  document.addEventListener('click', (e) => { const a = e.target.closest('a[data-nav]'); if (a) { e.preventDefault(); history.pushState({}, '', a.getAttribute('href')); route(); } });
  window.addEventListener('popstate', route);

  // ---------- charts ----------
  function lineChart(series, key) {
    const W = 800, H = 220, P = 28;
    const max = Math.max(1, ...series.map((d) => d[key]));
    const x = (i) => P + (i * (W - P * 2)) / Math.max(1, series.length - 1);
    const y = (v) => H - P - (v / max) * (H - P * 2);
    const pts = series.map((d, i) => `${x(i)},${y(d[key])}`).join(' ');
    const ticks = [0, 0.5, 1].map((t) => `<line x1="${P}" x2="${W - P}" y1="${y(max * t)}" y2="${y(max * t)}" stroke="#e8e3d8"/><text x="${W - P + 4}" y="${y(max * t) + 4}" font-size="10" fill="#8C877C">${num(Math.round(max * t))}</text>`).join('');
    const labels = series.filter((_, i) => i % Math.ceil(series.length / 6) === 0).map((d) => `<text x="${x(series.indexOf(d))}" y="${H - 6}" font-size="10" fill="#8C877C" text-anchor="middle">${d.day.slice(5)}</text>`).join('');
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${key}">${ticks}<polygon points="${P},${H - P} ${pts} ${W - P},${H - P}" fill="rgba(164,70,42,.08)"/><polyline points="${pts}" fill="none" stroke="#A4462A" stroke-width="2"/>${series.map((d, i) => `<circle cx="${x(i)}" cy="${y(d[key])}" r="${d[key] ? 2.5 : 0}" fill="#A4462A"><title>${d.day}: ${num(d[key])}</title></circle>`).join('')}${labels}</svg>`;
  }

  // ---------- DASHBOARD ----------
  async function dashboard() {
    const days = Number(new URLSearchParams(location.search).get('days') || 30);
    const v = shell('', 'نظرة عامة', `<select id="days" style="width:auto">${[7, 30, 90, 365].map((d) => `<option value="${d}" ${d === days ? 'selected' : ''}>آخر ${d} يوم</option>`).join('')}</select>`);
    $('#days').onchange = (e) => { history.replaceState({}, '', '/admin?days=' + e.target.value); route(); };
    const s = await api('/api/admin/stats?days=' + days);
    const k = s.kpi; const f = s.funnel;
    const delta = (a, b) => (b ? `<small class="${a >= b ? 'up' : 'down'}">${a >= b ? '▲' : '▼'} ${Math.abs(pct(a - b, b))}% عن الفترة السابقة</small>` : '<small class="muted">لا توجد فترة سابقة</small>');
    v.innerHTML = `
      <div class="kpis">
        <div class="kpi"><span>الإيرادات (شامل الضريبة)</span><b>${sar(k.revenue)}</b>${delta(k.revenue, s.prev.revenue)}</div>
        <div class="kpi"><span>الطلبات</span><b>${num(k.orders)}</b>${delta(k.orders, s.prev.orders)}</div>
        <div class="kpi"><span>متوسط قيمة الطلب</span><b>${sar(k.aov)}</b><small class="muted">${num(k.customers)} عميل</small></div>
        <div class="kpi"><span>إجمالي الربح (بعد الضريبة والتكلفة)</span><b>${sar(k.gross_profit)}</b><small class="muted">هامش ${pct(k.gross_profit, k.net_sales)}% · ضريبة ${sar(k.vat)}</small></div>
      </div>
      <div class="kpis">
        <div class="kpi"><span>معدل التحويل</span><b>${pct(f.purchased, f.visitors)}%</b><small class="muted">${num(f.visitors)} زائر</small></div>
        <div class="kpi"><span>عملاء متكررون</span><b>${pct(s.repeat.repeat, s.repeat.total)}%</b><small class="muted">${num(s.repeat.repeat)} من ${num(s.repeat.total)}</small></div>
        <div class="kpi"><span>سلات متروكة</span><b>${num(s.abandoned.n)}</b><small class="muted">قيمة ${sar(s.abandoned.value)}</small></div>
        <div class="kpi"><span>قيمة المخزون (تكلفة / بيع)</span><b>${sar(s.inventory.cost_value)}</b><small class="muted">${sar(s.inventory.retail_value)} · ${num(s.inventory.units)} قطعة</small></div>
      </div>
      <div class="cards2"><div class="panel chart"><h3>الإيرادات اليومية</h3>${lineChart(s.series, 'revenue')}</div>
        <div class="panel"><h3>قمع التحويل</h3><div class="funnel">${[['زوار', f.visitors], ['شاهدوا منتجاً', f.product_viewers], ['أضافوا للسلة', f.add_to_cart], ['بدأوا الدفع', f.checkout], ['أتمّوا الطلب', f.purchased]].map(([t, n]) => `<div><span>${t}</span><span class="b"><i style="width:${pct(n, f.visitors || 1)}%"></i></span><span class="num">${num(n)}</span></div>`).join('')}</div>
        <h3 style="margin-top:18px">بانتظار إجراء</h3><p style="font-size:14px;margin:0"><a class="link" href="/admin/orders?status=processing" data-nav>${s.pending.to_ship} للتجهيز والشحن</a><br><a class="link" href="/admin/orders?status=paid" data-nav>${s.pending.paid_to_process} مدفوعة للتجهيز</a><br><a class="link" href="/admin/orders?status=pending_payment" data-nav>${s.pending.awaiting_payment} بانتظار الدفع</a></p></div></div>
      <div class="cards2"><div class="panel"><h3>الأكثر مبيعاً</h3><div class="tbl-wrap"><table class="t"><tr><th>المنتج</th><th>الوحدات</th><th>الإيراد</th><th>الربح</th><th>الهامش</th></tr>${s.best.map((b) => `<tr><td>${esc(b.name_ar)}</td><td class="num">${b.units}</td><td class="num">${sar(b.revenue)}</td><td class="num">${sar(b.profit)}</td><td class="num">${pct(b.profit, b.revenue / 1.15)}%</td></tr>`).join('') || '<tr><td colspan=5 class="muted">لا مبيعات بعد</td></tr>'}</table></div></div>
        <div class="panel"><h3>مخزون منخفض <a class="link" href="/admin/inventory" data-nav style="font-weight:400;font-size:12px">إدارة</a></h3><table class="t">${s.lowStock.slice(0, 10).map((l) => `<tr><td>${esc(l.name_ar)}<br><small class="muted">${esc(l.color_en)} · ${esc(l.size)}</small></td><td class="num ${l.stock ? '' : 'down'}">${l.stock}</td></tr>`).join('') || '<tr><td class="muted">كل شيء متوفر</td></tr>'}</table></div></div>
      <div class="cards3">
        <div class="panel"><h3>الحملات</h3><table class="t"><tr><th>الحملة</th><th>طلبات</th><th>إيراد</th><th>ROAS</th></tr>${s.byCampaign.map((c) => `<tr><td>${esc(c.campaign)}${c.influencer ? `<br><small class="muted">${esc(c.influencer)}</small>` : ''}</td><td class="num">${c.orders}</td><td class="num">${sar(c.revenue)}</td><td class="num">${c.budget ? (c.revenue / c.budget).toFixed(1) + 'x' : '—'}</td></tr>`).join('') || '<tr><td class="muted">—</td></tr>'}</table></div>
        <div class="panel"><h3>المصادر</h3><table class="t">${s.bySource.map((c) => `<tr><td>${esc(c.source)}</td><td class="num">${c.orders}</td><td class="num">${sar(c.revenue)}</td></tr>`).join('') || '<tr><td class="muted">—</td></tr>'}</table><h3 style="margin-top:16px">طرق الدفع</h3><table class="t">${s.byPayment.map((c) => `<tr><td>${PM[c.payment_method] || c.payment_method}</td><td class="num">${c.orders}</td><td class="num">${sar(c.revenue)}</td></tr>`).join('') || '<tr><td class="muted">—</td></tr>'}</table></div>
        <div class="panel"><h3>المدن</h3><table class="t">${s.byCity.map((c) => `<tr><td>${esc(c.city)}</td><td class="num">${c.orders}</td><td class="num">${sar(c.revenue)}</td></tr>`).join('') || '<tr><td class="muted">—</td></tr>'}</table></div>
      </div>`;
  }

  // ---------- ORDERS ----------
  async function orders() {
    const qs = new URLSearchParams(location.search);
    const v = shell('orders', 'الطلبات', `<input class="search-in-adm" id="oq" placeholder="بحث: رقم، بريد، اسم، جوال" value="${esc(qs.get('q') || '')}"><select id="os" style="width:auto"><option value="">كل الحالات</option>${Object.entries(ST).map(([k, t]) => `<option value="${k}" ${qs.get('status') === k ? 'selected' : ''}>${t}</option>`).join('')}</select><a class="btn ghost" href="/api/admin/orders.csv">تصدير CSV</a>`);
    const load = async () => {
      const p = new URLSearchParams(); if ($('#os').value) p.set('status', $('#os').value); if ($('#oq').value) p.set('q', $('#oq').value);
      history.replaceState({}, '', '/admin/orders' + (p.toString() ? '?' + p : ''));
      const list = await api('/api/admin/orders?' + p);
      v.innerHTML = `<div class="panel tbl-wrap"><table class="t"><tr><th>الطلب</th><th>التاريخ</th><th>العميل</th><th>المدينة</th><th>القطع</th><th>الإجمالي</th><th>الدفع</th><th>الحالة</th><th>الحملة</th></tr>
        ${list.map((o) => `<tr style="cursor:pointer" data-o="${o.id}"><td class="num"><b>${o.number}</b></td><td>${dt(o.created_at)}</td><td>${esc(o.name)}<br><small class="muted">${esc(o.email)}</small></td><td>${esc(o.city)}</td><td class="num">${o.item_count}</td><td class="num">${sar(o.total)}</td><td>${PM[o.payment_method] || o.payment_method}<br><small class="muted">${esc(o.payment_status)}</small></td><td><span class="status ${o.status}">${ST[o.status]}</span></td><td>${esc(o.campaign || '')}</td></tr>`).join('') || '<tr><td colspan=9 class="muted">لا توجد طلبات</td></tr>'}</table></div>`;
      v.onclick = (e) => { const r = e.target.closest('[data-o]'); if (r) orderDetail(r.dataset.o, load); };
    };
    $('#os').onchange = load; $('#oq').oninput = debounce(load, 300);
    await load();
  }
  async function orderDetail(id, reload) {
    const o = await api('/api/admin/orders/' + id);
    const a = o.address || {};
    modal(`<h2 style="margin:0 0 4px" class="num">${o.number} <span class="status ${o.status}">${ST[o.status]}</span></h2><p class="muted" style="margin:0 0 16px">${dt(o.created_at)} · ${PM[o.payment_method]} (${esc(o.payment_status)})${o.payment_ref ? ' · ref ' + esc(o.payment_ref) : ''}</p>
      <div class="cards2" style="grid-template-columns:1fr 1fr"><div class="panel"><h3>العميل</h3><b>${esc(o.name)}</b><br>${esc(o.email)}<br><span dir="ltr">${esc(o.phone)}</span><br><br>${esc(a.street)}، ${esc(a.district)}<br>${esc(a.city)} ${esc(a.postal)} — ${esc(a.country)}${a.national_address ? `<br>العنوان الوطني: ${esc(a.national_address)}` : ''}${o.notes ? `<br><br><b>ملاحظات:</b> ${esc(o.notes)}` : ''}</div>
      <div class="panel"><h3>المبالغ</h3><table class="t"><tr><td>المجموع</td><td class="num">${sar(o.subtotal)}</td></tr><tr><td>الخصم ${o.discount_code ? `(${esc(o.discount_code)})` : ''}</td><td class="num">−${sar(o.discount)}</td></tr><tr><td>الشحن</td><td class="num">${sar(o.shipping)}</td></tr><tr><td>رسوم الاستلام</td><td class="num">${sar(o.cod_fee)}</td></tr><tr><td><b>الإجمالي</b></td><td class="num"><b>${sar(o.total)}</b></td></tr><tr><td>منها ضريبة</td><td class="num">${sar(o.vat)}</td></tr><tr><td>التكلفة</td><td class="num">${sar(o.cost_total)}</td></tr><tr><td>الربح</td><td class="num">${sar(o.total - o.vat - o.shipping - o.cod_fee - o.cost_total)}</td></tr></table></div></div>
      <div class="panel" style="margin:12px 0"><h3>القطع</h3><table class="t">${o.items.map((i) => `<tr><td><div class="th">${AthrArt.render(i.art, { color: i.color_hex, custom: i.custom })}</div></td><td>${esc(i.name_ar)}<br><small class="muted">${esc(i.sku)} · ${esc(i.color_ar)} · ${esc(i.size)}</small>${i.custom ? `<br><b style="color:var(--clay)">✦ تخصيص: «${esc(i.custom.text)}» · ${i.custom.font} · ${i.custom.thread} · ${i.custom.placement === 'back' ? 'الظهر' : 'الصدر'}</b>` : ''}${i.edition_numbers ? `<br><b>أرقام الإصدار: ${i.edition_numbers.join(', ')} / ${i.edition_size}</b>` : ''}</td><td class="num">×${i.qty}</td><td class="num">${sar(i.line_total)}</td></tr>`).join('')}</table></div>
      <div class="panel"><h3>تحديث الحالة</h3><div class="fgrid"><label class="f">الحالة<select id="ns">${['paid', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'].map((s) => `<option value="${s}">${ST[s]}</option>`).join('')}</select></label><label class="f">شركة الشحن<input id="nc" value="${esc(o.carrier || '')}" placeholder="SMSA / Aramex / SPL"></label><label class="f">رقم التتبع<input id="nt" value="${esc(o.tracking_no || '')}"></label><label class="f">ملاحظة<input id="nn"></label></div>
      <p class="muted" style="font-size:12px">الإلغاء يعيد المخزون والنقاط تلقائياً. تحويل الحالة إلى «مدفوع» أو «تم التسليم» (للدفع عند الاستلام) يمنح العميل نقاط الولاء.</p><button class="btn" id="saveSt">حفظ</button></div>
      <div class="panel" style="margin-top:12px"><h3>السجل</h3><table class="t">${o.events.map((e) => `<tr><td>${dt(e.created_at)}</td><td>${ST[e.status] || e.status}</td><td>${esc(e.note || '')}</td></tr>`).join('')}</table></div>`);
    $('#saveSt').onclick = async () => {
      const status = $('#ns').value;
      if (status === 'cancelled' && !confirm('تأكيد إلغاء الطلب وإرجاع المخزون؟')) return;
      try { await api(`/api/admin/orders/${id}/status`, { method: 'POST', body: { status, carrier: $('#nc').value || undefined, tracking_no: $('#nt').value || undefined, note: $('#nn').value || undefined } }); toast('تم التحديث'); closeModal(); reload && reload(); } catch (e) { fail(e); }
    };
  }

  // ---------- PRODUCTS ----------
  async function products() {
    const v = shell('products', 'المنتجات', `<input class="search-in-adm" id="pq" placeholder="بحث"><button class="btn" id="newP">+ منتج جديد</button>`);
    const list = await api('/api/admin/products');
    const draw = () => {
      const q = ($('#pq').value || '').toLowerCase();
      v.innerHTML = `<div class="panel tbl-wrap"><table class="t"><tr><th></th><th>المنتج</th><th>القسم</th><th>السعر</th><th>التكلفة</th><th>الهامش</th><th>المخزون</th><th>الحالة</th></tr>
        ${list.filter((p) => !q || p.name_en.toLowerCase().includes(q) || p.name_ar.includes(q)).map((p) => { const net = p.price / 1.15; return `<tr style="cursor:pointer" data-p="${p.id}"><td><div class="th">${p.image_id ? `<img src="/img/${p.image_id}?w=120">` : AthrArt.render(p.art, { color: p.hex })}</div></td><td><b>${esc(p.name_ar)}</b><br><small class="muted">${esc(p.name_en)}</small></td><td>${esc(p.category || '')}</td><td class="num">${sar(p.price)}${p.compare_price ? `<br><s class="muted">${sar(p.compare_price)}</s>` : ''}</td><td class="num">${sar(p.cost)}</td><td class="num">${pct(net - p.cost, net)}%</td><td class="num ${p.stock < 10 ? 'down' : ''}">${p.stock}</td><td>${p.active ? '<span class="pillx ok">نشط</span>' : '<span class="pillx no">مؤرشف</span>'}${p.featured ? ' <span class="pillx">مميز</span>' : ''}</td></tr>`; }).join('')}</table></div>`;
    };
    draw(); $('#pq').oninput = draw;
    v.onclick = (e) => { const r = e.target.closest('[data-p]'); if (r) productEditor(r.dataset.p); };
    $('#newP').onclick = () => productEditor(null);
  }
  async function productEditor(id) {
    const [cats, cols] = await Promise.all([api('/api/admin/categories'), api('/api/admin/collections')]);
    const p = id ? await api('/api/admin/products/' + id) : { name_en: '', name_ar: '', price: 0, cost: 0, art: { type: 'tee', print: 'none' }, tags: [], gender: 'unisex', active: true, featured: false, customizable: false, variants: [], images: [], collection_ids: [] };
    let variants = p.variants.map((v) => ({ ...v }));
    const types = AthrArt.types; const prints = ['none', 'arch', 'dune', 'script', 'grid', 'mono', 'number'];
    modal(`<h2 style="margin:0 0 16px">${id ? 'تعديل منتج' : 'منتج جديد'}</h2><form id="pf"><div class="fgrid">
      <label class="f">الاسم (عربي)<input name="name_ar" required value="${esc(p.name_ar)}"></label><label class="f">Name (English)<input name="name_en" required value="${esc(p.name_en)}" dir="ltr"></label>
      <label class="f">الرابط (slug)<input name="slug" value="${esc(p.slug || '')}" dir="ltr" placeholder="يُنشأ تلقائياً"></label><label class="f">القسم<select name="category_id"><option value="">—</option>${cats.map((c) => `<option value="${c.id}" ${c.id === p.category_id ? 'selected' : ''}>${esc(c.name_ar)}</option>`).join('')}</select></label>
      <label class="f">السعر شامل الضريبة (ر.س)<input name="price" type="number" step="0.01" min="0" required value="${p.price}"></label><label class="f">السعر قبل التخفيض (اختياري)<input name="compare_price" type="number" step="0.01" min="0" value="${p.compare_price || ''}"></label>
      <label class="f">تكلفة الوحدة (لحساب الربح)<input name="cost" type="number" step="0.01" min="0" value="${p.cost || 0}"></label><label class="f">الفئة<select name="gender">${[['unisex', 'للجميع'], ['men', 'رجالي'], ['women', 'نسائي']].map(([v, t]) => `<option value="${v}" ${p.gender === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="f full">الوصف (عربي)<textarea name="desc_ar">${esc(p.desc_ar)}</textarea></label><label class="f full">Description (English)<textarea name="desc_en" dir="ltr">${esc(p.desc_en)}</textarea></label>
      <label class="f full">حكاية القطعة (عربي)<textarea name="story_ar">${esc(p.story_ar)}</textarea></label><label class="f full">Story (English)<textarea name="story_en" dir="ltr">${esc(p.story_en)}</textarea></label>
      <label class="f">الخامات (عربي)<input name="materials_ar" value="${esc(p.materials_ar)}"></label><label class="f">Materials (EN)<input name="materials_en" value="${esc(p.materials_en)}" dir="ltr"></label>
      <label class="f">الوسوم (مفصولة بفواصل)<input name="tags" value="${esc((p.tags || []).join(', '))}" dir="ltr" placeholder="minimal, street, gift"></label><label class="f">إصدار مرقّم — عدد القطع (اختياري)<input name="edition_size" type="number" min="1" value="${p.edition_size || ''}"></label>
      <label class="f">شكل الرسم الافتراضي<select name="art_type">${types.map((t) => `<option ${p.art.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label class="f">الطباعة<select name="art_print">${prints.map((t) => `<option ${(p.art.print || 'none') === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <div class="full" style="display:flex;gap:18px;flex-wrap:wrap"><label class="chk"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}>نشط</label><label class="chk"><input type="checkbox" name="featured" ${p.featured ? 'checked' : ''}>مميز في الرئيسية</label><label class="chk"><input type="checkbox" name="customizable" ${p.customizable ? 'checked' : ''}>قابل للتخصيص (الأتيليه)</label></div>
      <div class="full"><div class="f" style="font-size:12px;color:var(--muted);margin-bottom:6px">المجموعات</div><div style="display:flex;gap:12px;flex-wrap:wrap">${cols.map((c) => `<label class="chk"><input type="checkbox" name="col" value="${c.id}" ${p.collection_ids.includes(c.id) ? 'checked' : ''}>${esc(c.name_ar)}</label>`).join('')}</div></div>
    </div>
    <h3 style="margin:22px 0 8px">المتغيرات (المقاس × اللون × المخزون)</h3>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;align-items:end"><label class="f" style="width:220px">مقاسات (فواصل)<input id="gS" value="S, M, L, XL" dir="ltr"></label><label class="f" style="width:110px">لون EN<input id="gCe" value="Ink" dir="ltr"></label><label class="f" style="width:110px">لون عربي<input id="gCa" value="حبر"></label><label class="f" style="width:70px">HEX<input id="gH" type="color" value="#151514" style="padding:2px"></label><label class="f" style="width:80px">مخزون<input id="gQ" type="number" value="10"></label><button type="button" class="btn ghost" id="gen">+ توليد</button></div>
    <div class="tbl-wrap"><table class="t vtable" id="vt"></table></div>
    ${id ? `<h3 style="margin:22px 0 8px">الصور</h3><p class="muted" style="font-size:12px;margin:0 0 8px">تُضغط تلقائياً إلى WebP وتُعرض قبل الرسوم. حدّد اللون لربط الصورة به (اختياري).</p><div class="imgs" id="imgs">${p.images.map((im) => `<div><img src="/img/${im.id}?w=200"><button type="button" data-delimg="${im.id}">✕</button></div>`).join('')}</div>
      <div style="display:flex;gap:8px;margin-top:8px;align-items:center"><input type="file" id="up" accept="image/jpeg,image/png,image/webp,image/avif" multiple style="height:auto;padding:6px"><select id="upC" style="width:160px"><option value="">كل الألوان</option>${[...new Set(variants.map((v) => v.color_hex))].map((h) => `<option value="${h}">${h}</option>`).join('')}</select><button type="button" class="btn ghost" id="upB">رفع</button></div>` : '<p class="muted">احفظ المنتج أولاً لرفع الصور.</p>'}
    <div style="display:flex;gap:8px;margin-top:22px"><button class="btn">حفظ</button>${id ? '<button type="button" class="btn danger" id="arch">أرشفة</button>' : ''}${id ? `<a class="btn ghost" target="_blank" href="/p/${esc(p.slug)}">عرض ↗</a>` : ''}</div></form>`);
    const drawV = () => {
      $('#vt').innerHTML = `<tr><th>المقاس</th><th>لون EN</th><th>لون عربي</th><th>HEX</th><th>المخزون</th><th>فرق السعر</th><th>SKU</th><th></th></tr>` + variants.map((v, i) => `<tr><td><input data-i="${i}" data-k="size" value="${esc(v.size)}" style="width:70px"></td><td><input data-i="${i}" data-k="color_en" value="${esc(v.color_en)}" style="width:90px"></td><td><input data-i="${i}" data-k="color_ar" value="${esc(v.color_ar)}" style="width:90px"></td><td><input data-i="${i}" data-k="color_hex" type="color" value="${esc(v.color_hex)}" style="width:50px;padding:1px"></td><td><input data-i="${i}" data-k="stock" type="number" min="0" value="${v.stock}" style="width:70px"></td><td><input data-i="${i}" data-k="price_delta" type="number" step="0.01" value="${v.price_delta || 0}" style="width:70px"></td><td><small class="muted">${esc(v.sku || 'تلقائي')}</small></td><td><button type="button" data-rmv="${i}">✕</button></td></tr>`).join('');
    };
    drawV();
    $('#vt').oninput = (e) => { const t = e.target; if (t.dataset.i) variants[t.dataset.i][t.dataset.k] = ['stock', 'price_delta'].includes(t.dataset.k) ? Number(t.value) : t.value; };
    $('#vt').onclick = (e) => { const b = e.target.closest('[data-rmv]'); if (b) { variants.splice(Number(b.dataset.rmv), 1); drawV(); } };
    $('#gen').onclick = () => { $('#gS').value.split(',').map((s) => s.trim()).filter(Boolean).forEach((s) => variants.push({ size: s, color_en: $('#gCe').value, color_ar: $('#gCa').value, color_hex: $('#gH').value, stock: Number($('#gQ').value) || 0, price_delta: 0 })); drawV(); };
    if (id) {
      $('#upB').onclick = async () => { const fd = new FormData(); [...$('#up').files].forEach((f) => fd.append('images', f)); if ($('#upC').value) fd.append('color_hex', $('#upC').value); try { await api(`/api/admin/products/${id}/images`, { method: 'POST', form: fd }); toast('تم الرفع'); productEditor(id); } catch (e) { fail(e); } };
      $('#imgs').onclick = async (e) => { const b = e.target.closest('[data-delimg]'); if (b && confirm('حذف الصورة؟')) { await api('/api/admin/images/' + b.dataset.delimg, { method: 'DELETE' }); productEditor(id); } };
      $('#arch').onclick = async () => { if (confirm('أرشفة المنتج؟ سيختفي من المتجر ويبقى في الطلبات.')) { await api('/api/admin/products/' + id, { method: 'DELETE' }); closeModal(); products(); } };
    }
    $('#pf').onsubmit = async (e) => {
      e.preventDefault(); const f = e.target.elements;
      const body = { name_ar: f.name_ar.value, name_en: f.name_en.value, slug: f.slug.value || undefined, category_id: f.category_id.value ? Number(f.category_id.value) : null, price: Number(f.price.value), compare_price: f.compare_price.value ? Number(f.compare_price.value) : null, cost: Number(f.cost.value || 0), gender: f.gender.value,
        desc_ar: f.desc_ar.value, desc_en: f.desc_en.value, story_ar: f.story_ar.value, story_en: f.story_en.value, materials_ar: f.materials_ar.value, materials_en: f.materials_en.value,
        tags: f.tags.value.split(',').map((s) => s.trim()).filter(Boolean), edition_size: f.edition_size.value ? Number(f.edition_size.value) : null, art: { ...p.art, type: f.art_type.value, print: f.art_print.value },
        active: f.active.checked, featured: f.featured.checked, customizable: f.customizable.checked, collection_ids: $$('input[name=col]:checked').map((c) => Number(c.value)),
        variants: variants.map((v) => ({ id: v.id, sku: v.sku || undefined, size: String(v.size), color_en: v.color_en, color_ar: v.color_ar, color_hex: v.color_hex, stock: Number(v.stock) || 0, price_delta: Number(v.price_delta) || 0 })) };
      try { const r = await api('/api/admin/products' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body }); toast('تم الحفظ'); if (!id) productEditor(r.id); else { closeModal(); products(); } } catch (er) { fail(er); }
    };
  }

  // ---------- INVENTORY (fast stock editing) ----------
  async function inventory() {
    const v = shell('inventory', 'المخزون', '<input class="search-in-adm" id="iq" placeholder="بحث بالمنتج أو SKU">');
    const list = await api('/api/admin/products');
    const details = await Promise.all(list.map((p) => api('/api/admin/products/' + p.id)));
    const rows = details.flatMap((p) => p.variants.map((x) => ({ ...x, name: p.name_ar, cost: p.cost, price: p.price })));
    const draw = () => {
      const q = ($('#iq').value || '').toLowerCase();
      v.innerHTML = `<div class="panel tbl-wrap"><p class="muted" style="font-size:12px;margin-top:0">عدّل الكمية واضغط خارج الحقل للحفظ فوراً.</p><table class="t"><tr><th>المنتج</th><th>SKU</th><th>اللون</th><th>المقاس</th><th>المخزون</th><th>قيمة التكلفة</th></tr>${rows.filter((r) => !q || r.name.includes(q) || (r.sku || '').toLowerCase().includes(q)).map((r) => `<tr><td>${esc(r.name)}</td><td class="num"><small>${esc(r.sku)}</small></td><td><span class="sw" style="display:inline-block;background:${esc(r.color_hex)};vertical-align:middle"></span> ${esc(r.color_ar)}</td><td>${esc(r.size)}</td><td><input class="stockin num" type="number" min="0" value="${r.stock}" data-v="${r.id}" style="${r.stock <= 5 ? 'border-color:var(--clay)' : ''}"></td><td class="num">${sar(r.stock * r.cost)}</td></tr>`).join('')}</table></div>`;
    };
    draw(); $('#iq').oninput = draw;
    v.addEventListener('change', async (e) => { const i = e.target.closest('[data-v]'); if (!i) return; try { await api('/api/admin/variants/' + i.dataset.v, { method: 'PATCH', body: { stock: Number(i.value) } }); rows.find((r) => r.id == i.dataset.v).stock = Number(i.value); toast('تم تحديث المخزون'); } catch (er) { fail(er); } });
  }

  // ---------- GENERIC RESOURCES ----------
  const RES = {
    categories: { t: 'الأقسام', cols: [['name_ar', 'الاسم'], ['name_en', 'Name'], ['slug', 'slug'], ['sort', 'الترتيب'], ['active', 'نشط']], f: [['name_ar', 'الاسم (عربي)'], ['name_en', 'Name (EN)'], ['slug', 'slug'], ['sort', 'الترتيب', 'number'], ['active', 'نشط', 'bool']] },
    collections: { t: 'المجموعات والإصدارات', cols: [['name_ar', 'الاسم'], ['slug', 'slug'], ['is_drop', 'إصدار'], ['drop_at', 'موعد الإطلاق'], ['products', 'منتجات'], ['waitlist', 'قائمة الانتظار'], ['active', 'نشط']], f: [['name_ar', 'الاسم (عربي)'], ['name_en', 'Name (EN)'], ['slug', 'slug (رابط صفحة الهبوط /c/...)'], ['color', 'لون الخلفية', 'color'], ['desc_ar', 'الوصف (عربي)', 'text'], ['desc_en', 'Description (EN)', 'text'], ['is_drop', 'إصدار محدود بعدّاد تنازلي', 'bool'], ['drop_at', 'موعد الإطلاق', 'datetime'], ['is_landing', 'صفحة هبوط للحملات', 'bool'], ['sort', 'الترتيب', 'number'], ['active', 'نشط', 'bool']] },
    discounts: { t: 'أكواد الخصم', cols: [['code', 'الكود'], ['type', 'النوع'], ['value', 'القيمة'], ['min_subtotal', 'حد أدنى'], ['used', 'الاستخدام'], ['max_uses', 'الحد'], ['ends_at', 'ينتهي'], ['active', 'نشط']], f: [['code', 'الكود'], ['type', 'النوع', 'select', [['percent', 'نسبة ٪'], ['fixed', 'مبلغ ثابت'], ['free_shipping', 'شحن مجاني']]], ['value', 'القيمة', 'number'], ['min_subtotal', 'حد أدنى للطلب', 'number'], ['max_uses', 'أقصى عدد استخدامات', 'number'], ['starts_at', 'يبدأ', 'datetime'], ['ends_at', 'ينتهي', 'datetime'], ['once_per_customer', 'مرة واحدة لكل عميل', 'bool'], ['campaign_id', 'ربط بحملة', 'campaign'], ['active', 'نشط', 'bool']] },
    campaigns: { t: 'الحملات والمؤثرون', cols: [['name', 'الحملة'], ['slug', 'utm_campaign'], ['channel', 'القناة'], ['influencer', 'المؤثر'], ['visitors', 'زوار'], ['orders', 'طلبات'], ['revenue', 'إيراد'], ['budget', 'الميزانية'], ['commission_pct', 'عمولة ٪']], f: [['name', 'اسم الحملة'], ['slug', 'المعرّف (utm_campaign)'], ['channel', 'القناة (instagram, tiktok, snapchat…)'], ['influencer', 'حساب المؤثر'], ['budget', 'الميزانية (ر.س)', 'number'], ['commission_pct', 'عمولة المؤثر ٪', 'number'], ['active', 'نشطة', 'bool']] },
    shipping_zones: { t: 'مناطق الشحن', cols: [['name_ar', 'المنطقة'], ['countries', 'الدول'], ['cities', 'المدن'], ['rate', 'السعر'], ['free_over', 'مجاني فوق'], ['eta_ar', 'المدة']], f: [['name_ar', 'الاسم (عربي)'], ['name_en', 'Name (EN)'], ['countries', 'رموز الدول (SA, AE… أو * للكل)', 'list'], ['cities', 'مدن محددة (اختياري)', 'list'], ['rate', 'سعر الشحن', 'number'], ['free_over', 'شحن مجاني فوق', 'number'], ['eta_ar', 'المدة (عربي)'], ['eta_en', 'ETA (EN)'], ['sort', 'الأولوية', 'number'], ['active', 'نشط', 'bool']] },
    concepts: { t: 'تصويت التصاميم', cols: [['title_ar', 'التصميم'], ['votes', 'الأصوات'], ['goal', 'الهدف'], ['active', 'نشط']], f: [['title_ar', 'العنوان (عربي)'], ['title_en', 'Title (EN)'], ['desc_ar', 'الوصف (عربي)', 'text'], ['desc_en', 'Description (EN)', 'text'], ['color', 'اللون', 'color'], ['goal', 'هدف الأصوات', 'number'], ['active', 'نشط', 'bool']] },
  };
  async function resource(name) {
    const cfg = RES[name];
    const v = shell(name, cfg.t, `<button class="btn" id="newR">+ إضافة</button>`);
    const list = await api('/api/admin/' + name);
    const camps = name === 'discounts' ? await api('/api/admin/campaigns') : [];
    const fmt = (k, val) => (typeof val === 'boolean' ? (val ? '✓' : '—') : /_at$/.test(k) ? dt(val) : Array.isArray(val) ? val.join(', ') : ['revenue', 'budget', 'rate', 'free_over', 'min_subtotal'].includes(k) && val != null ? sar(val) : esc(val ?? '—'));
    v.innerHTML = `<div class="panel tbl-wrap"><table class="t"><tr>${cfg.cols.map((c) => `<th>${c[1]}</th>`).join('')}<th></th></tr>${list.map((r) => `<tr data-r="${r.id}" style="cursor:pointer">${cfg.cols.map(([k]) => `<td class="${typeof r[k] === 'number' ? 'num' : ''}">${fmt(k, r[k])}</td>`).join('')}<td>${name === 'campaigns' ? `<button class="btn ghost sm" data-link-c="${esc(r.slug)}">رابط التتبع</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="${cfg.cols.length + 1}" class="muted">لا شيء بعد</td></tr>`}</table></div>
      ${name === 'campaigns' ? '<p class="muted" style="font-size:12px">كل طلب يأتي عبر رابط الحملة أو كود خصم مرتبط بها يُنسب إليها تلقائياً. ROAS = الإيراد ÷ الميزانية.</p>' : ''}`;
    const edit = (row) => {
      const r = row || {};
      const toLocal = (d) => (d ? new Date(new Date(d).getTime() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : '');
      modal(`<h2 style="margin:0 0 16px">${row ? 'تعديل' : 'إضافة'} — ${cfg.t}</h2><form id="rf"><div class="fgrid">${cfg.f.map(([k, label, type, opts]) => {
        if (type === 'bool') return `<label class="chk full"><input type="checkbox" name="${k}" ${r[k] ?? (k === 'active' || k === 'is_landing') ? 'checked' : ''}>${label}</label>`;
        if (type === 'text') return `<label class="f full">${label}<textarea name="${k}">${esc(r[k] || '')}</textarea></label>`;
        if (type === 'select') return `<label class="f">${label}<select name="${k}">${opts.map(([v2, t]) => `<option value="${v2}" ${r[k] === v2 ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
        if (type === 'campaign') return `<label class="f">${label}<select name="${k}"><option value="">—</option>${camps.map((c) => `<option value="${c.id}" ${r[k] === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>`;
        if (type === 'datetime') return `<label class="f">${label}<input type="datetime-local" name="${k}" value="${toLocal(r[k])}"></label>`;
        if (type === 'list') return `<label class="f">${label}<input name="${k}" value="${esc((r[k] || []).join(', '))}" dir="ltr"></label>`;
        if (type === 'color') return `<label class="f">${label}<input type="color" name="${k}" value="${esc(r[k] || '#151514')}" style="padding:2px"></label>`;
        return `<label class="f">${label}<input name="${k}" type="${type === 'number' ? 'number' : 'text'}" ${type === 'number' ? 'step="0.01"' : ''} value="${esc(r[k] ?? '')}"></label>`;
      }).join('')}</div><div style="display:flex;gap:8px;margin-top:18px"><button class="btn">حفظ</button>${row ? '<button type="button" class="btn danger" id="delR">حذف</button>' : ''}</div></form>`);
      $('#rf').onsubmit = async (e) => {
        e.preventDefault(); const f = e.target.elements; const body = {};
        cfg.f.forEach(([k, , type]) => {
          if (type === 'bool') body[k] = f[k].checked;
          else if (type === 'number') body[k] = f[k].value === '' ? null : Number(f[k].value);
          else if (type === 'campaign') body[k] = f[k].value ? Number(f[k].value) : null;
          else if (type === 'datetime') body[k] = f[k].value ? new Date(f[k].value).toISOString() : null;
          else if (type === 'list') body[k] = f[k].value.split(',').map((s) => s.trim()).filter(Boolean);
          else body[k] = f[k].value;
        });
        if (name === 'concepts') body.art = r.art || { type: 'tee', print: 'arch' };
        ['sort', 'value', 'min_subtotal', 'rate', 'budget', 'commission_pct', 'goal'].forEach((k) => { if (k in body && body[k] == null) body[k] = 0; });
        try { await api(`/api/admin/${name}${row ? '/' + row.id : ''}`, { method: row ? 'PUT' : 'POST', body }); toast('تم الحفظ'); closeModal(); resource(name); } catch (er) { fail(er); }
      };
      if (row) $('#delR').onclick = async () => { if (!confirm('حذف نهائياً؟')) return; try { await api(`/api/admin/${name}/${row.id}`, { method: 'DELETE' }); closeModal(); resource(name); } catch (er) { toast(er.error === 'in_use_deactivate_instead' ? 'مستخدم في بيانات أخرى — عطّله بدلاً من الحذف' : 'خطأ', true); } };
    };
    $('#newR').onclick = () => edit(null);
    v.onclick = (e) => {
      const lc = e.target.closest('[data-link-c]');
      if (lc) { e.stopPropagation(); const c = list.find((x) => x.slug === lc.dataset.linkC); const url = `${location.origin}/?utm_source=${encodeURIComponent(c.channel || 'social')}&utm_medium=${c.influencer ? 'influencer' : 'paid'}&utm_campaign=${encodeURIComponent(c.slug)}`; navigator.clipboard.writeText(url); toast('نُسخ الرابط: ' + url); return; }
      const tr = e.target.closest('[data-r]'); if (tr) edit(list.find((x) => x.id == tr.dataset.r));
    };
  }

  // ---------- CUSTOMERS ----------
  async function customers() {
    const v = shell('customers', 'العملاء', '<input class="search-in-adm" id="cq" placeholder="بحث">');
    const list = await api('/api/admin/customers');
    const draw = () => { const q = ($('#cq').value || '').toLowerCase(); v.innerHTML = `<div class="panel tbl-wrap"><table class="t"><tr><th>العميل</th><th>الجوال</th><th>الطلبات</th><th>القيمة الدائمة (LTV)</th><th>آخر طلب</th><th>حساب</th><th>النقاط</th></tr>${list.filter((c) => !q || (c.email || '').includes(q) || (c.name || '').toLowerCase().includes(q)).map((c) => `<tr><td><b>${esc(c.name || '—')}</b><br><small class="muted">${esc(c.email)}</small></td><td dir="ltr">${esc(c.phone || '')}</td><td class="num">${c.orders}</td><td class="num">${sar(c.ltv)}</td><td>${dt(c.last_order)}</td><td>${c.has_account ? '✓' : 'ضيف'}</td><td class="num">${c.points ?? '—'}</td></tr>`).join('')}</table></div>`; };
    draw(); $('#cq').oninput = draw;
  }
  async function abandoned() {
    const v = shell('abandoned', 'السلات المتروكة');
    const list = await api('/api/admin/abandoned');
    v.innerHTML = `<div class="panel tbl-wrap"><p class="muted" style="font-size:12px;margin-top:0">السلات التي لم تتحول إلى طلب منذ أكثر من ساعة. إرسال التذكير يرسل بريداً برابط يعيد السلة كما هي. للإرسال الآلي فعّل مهمة مجدولة على <code dir="ltr">POST /api/cron/abandoned</code>.</p><table class="t"><tr><th>البريد</th><th>القطع</th><th>القيمة</th><th>آخر نشاط</th><th>تذكير</th><th></th></tr>${list.map((c) => `<tr><td>${esc(c.email || 'بدون بريد')}</td><td class="num">${c.items.reduce((s, i) => s + i.qty, 0)}</td><td class="num">${sar(c.subtotal)}</td><td>${dt(c.updated_at)}</td><td>${c.reminded_at ? dt(c.reminded_at) : '—'}</td><td>${c.email ? `<button class="btn ghost sm" data-rem="${c.id}">إرسال تذكير</button>` : ''}</td></tr>`).join('') || '<tr><td colspan=6 class="muted">لا سلات متروكة</td></tr>'}</table></div>`;
    v.onclick = async (e) => { const b = e.target.closest('[data-rem]'); if (!b) return; try { const r = await api(`/api/admin/abandoned/${b.dataset.rem}/remind`, { method: 'POST' }); toast(r.status === 'sent' ? 'أُرسل التذكير' : 'سُجّل في البريد الصادر — مزوّد البريد غير مفعّل بعد'); abandoned(); } catch (er) { fail(er); } };
  }
  async function reviews() {
    const v = shell('reviews', 'التقييمات');
    const list = await api('/api/admin/reviews');
    v.innerHTML = `<div class="panel tbl-wrap"><table class="t"><tr><th>المنتج</th><th>التقييم</th><th>النص</th><th>الكاتب</th><th>التاريخ</th><th></th></tr>${list.map((r) => `<tr><td>${esc(r.name_ar)}</td><td>${'★'.repeat(r.rating)}</td><td><b>${esc(r.title)}</b><br>${esc(r.body)}</td><td>${esc(r.author)}${r.verified ? ' ✓' : ''}</td><td>${dt(r.created_at)}</td><td style="white-space:nowrap"><button class="btn ghost sm" data-ap="${r.id}" data-v="${!r.approved}">${r.approved ? 'إخفاء' : 'إظهار'}</button> <button class="btn danger sm" data-del="${r.id}">حذف</button></td></tr>`).join('') || '<tr><td colspan=6 class="muted">لا توجد تقييمات</td></tr>'}</table></div>`;
    v.onclick = async (e) => { const a = e.target.closest('[data-ap]'); const d = e.target.closest('[data-del]'); if (a) { await api('/api/admin/reviews/' + a.dataset.ap, { method: 'PATCH', body: { approved: a.dataset.v === 'true' } }); reviews(); } if (d && confirm('حذف؟')) { await api('/api/admin/reviews/' + d.dataset.del, { method: 'DELETE' }); reviews(); } };
  }
  async function newsletter() {
    const v = shell('newsletter', 'المشتركون', '<a class="btn ghost" href="/api/admin/newsletter.csv">تصدير CSV</a>');
    const list = await api('/api/admin/newsletter');
    v.innerHTML = `<div class="panel tbl-wrap"><p class="muted" style="margin-top:0">${list.length} مشترك</p><table class="t"><tr><th>البريد</th><th>اللغة</th><th>المصدر</th><th>التاريخ</th></tr>${list.map((n) => `<tr><td>${esc(n.email)}</td><td>${esc(n.lang)}</td><td>${esc(n.source)}</td><td>${dt(n.created_at)}</td></tr>`).join('')}</table></div>`;
  }
  async function outbox() {
    const v = shell('outbox', 'البريد المرسل');
    const list = await api('/api/admin/outbox');
    v.innerHTML = `<div class="panel tbl-wrap"><table class="t"><tr><th>إلى</th><th>الموضوع</th><th>الحالة</th><th>التاريخ</th></tr>${list.map((m) => `<tr><td>${esc(m.to_email)}</td><td>${esc(m.subject)}</td><td><span class="pillx ${m.status === 'sent' ? 'ok' : 'no'}">${m.status === 'not_sent_no_provider' ? 'لم يُرسل — مزوّد البريد غير مفعّل' : esc(m.status)}</span>${m.error ? `<br><small class="muted">${esc(m.error)}</small>` : ''}</td><td>${dt(m.created_at)}</td></tr>`).join('')}</table></div>`;
  }
  async function settings() {
    const v = shell('settings', 'الإعدادات والتكاملات');
    const { settings: s, integrations: it } = await api('/api/admin/settings');
    const badge = (ok) => `<span class="pillx ${ok ? 'ok' : 'no'}">${ok ? 'مفعّل' : 'غير مفعّل'}</span>`;
    v.innerHTML = `<div class="cards2" style="grid-template-columns:1fr 1fr">
      <div class="panel"><h3>بوابات الدفع</h3><table class="t">${it.payments.map((p) => `<tr><td><b>${PM[p.id] || p.id}</b>${p.needs.length ? `<br><small class="muted" dir="ltr">${p.needs.join(', ')}</small>` : ''}</td><td>${badge(p.configured)}</td></tr>`).join('')}</table>
        <p class="muted" style="font-size:12px">البوابات الإلكترونية تُفعّل بإضافة المفاتيح كمتغيرات بيئة على الخادم (Render → Environment). لا يُعرض للعميل إلا ما هو مفعّل فعلاً. Moyasar يغطي: مدى، فيزا، ماستركارد، Apple Pay، STC Pay.</p>
        <h3 style="margin-top:18px">البريد والتحليلات</h3><table class="t"><tr><td>البريد (Resend)<br><small class="muted" dir="ltr">RESEND_API_KEY, EMAIL_FROM</small></td><td>${badge(it.email.configured)}</td></tr><tr><td>Google Analytics 4<br><small class="muted" dir="ltr">GA4_ID</small></td><td>${badge(it.analytics.ga4)}</td></tr><tr><td>Meta Pixel<br><small class="muted" dir="ltr">META_PIXEL_ID</small></td><td>${badge(it.analytics.meta_pixel)}</td></tr></table></div>
      <form class="panel" id="sf"><h3>إعدادات المتجر</h3><div class="fgrid">
        <label class="f full">شريط الإعلان (عربي)<input name="announcement_ar" value="${esc(s.announcement_ar)}"></label><label class="f full">Announcement (EN)<input name="announcement_en" value="${esc(s.announcement_en)}" dir="ltr"></label>
        <label class="f">الرقم الضريبي (VAT)<input name="vat_number" value="${esc(s.vat_number || '')}" dir="ltr"></label><label class="f">نسبة الضريبة<input name="vat_rate" type="number" step="0.01" value="${s.vat_rate}"></label>
        <label class="chk full"><input type="checkbox" name="cod_enabled" ${s.cod.enabled ? 'checked' : ''}>تفعيل الدفع عند الاستلام</label><label class="f">رسوم الاستلام<input name="cod_fee" type="number" value="${s.cod.fee}"></label><label class="f">الحد الأعلى للطلب<input name="cod_max" type="number" value="${s.cod.max_total}"></label>
        <label class="chk full"><input type="checkbox" name="bt_enabled" ${s.bank_transfer.enabled ? 'checked' : ''}>تفعيل التحويل البنكي (يظهر عند إدخال الآيبان)</label><label class="f">البنك<input name="bt_bank" value="${esc(s.bank_transfer.bank)}"></label><label class="f">اسم المستفيد<input name="bt_ben" value="${esc(s.bank_transfer.beneficiary)}"></label><label class="f full">IBAN<input name="bt_iban" value="${esc(s.bank_transfer.iban)}" dir="ltr"></label>
        <label class="f">نقاط لكل ريال<input name="p_earn" type="number" step="0.1" value="${s.points.earn_per_sar}"></label><label class="f">قيمة النقطة (ر.س)<input name="p_val" type="number" step="0.01" value="${s.points.redeem_value}"></label><label class="f">مكافأة الإحالة (نقاط)<input name="p_ref" type="number" value="${s.points.referral_bonus}"></label><label class="f">خصم الصديق المُحال ٪<input name="p_pct" type="number" value="${s.points.referee_pct}"></label>
        <label class="f">حد تنبيه المخزون<input name="low" type="number" value="${s.low_stock_threshold}"></label>
        <label class="f full">أسعار صرف العرض (مقابل ١ ريال)<input name="cur" value="${esc(Object.entries(s.currencies).map(([k, v2]) => `${k}=${v2}`).join(', '))}" dir="ltr"></label>
      </div><button class="btn" style="margin-top:14px">حفظ الإعدادات</button></form></div>`;
    $('#sf').onsubmit = async (e) => {
      e.preventDefault(); const f = e.target.elements;
      const currencies = Object.fromEntries(f.cur.value.split(',').map((x) => x.split('=').map((y) => y.trim())).filter((x) => x[0] && !isNaN(Number(x[1]))).map(([k, v2]) => [k.toUpperCase(), Number(v2)])); currencies.SAR = 1;
      try { await api('/api/admin/settings', { method: 'PUT', body: { announcement_ar: f.announcement_ar.value, announcement_en: f.announcement_en.value, vat_number: f.vat_number.value, vat_rate: Number(f.vat_rate.value), cod: { enabled: f.cod_enabled.checked, fee: Number(f.cod_fee.value), max_total: Number(f.cod_max.value) }, bank_transfer: { enabled: f.bt_enabled.checked, bank: f.bt_bank.value, beneficiary: f.bt_ben.value, iban: f.bt_iban.value.replace(/\s/g, '') }, points: { earn_per_sar: Number(f.p_earn.value), redeem_value: Number(f.p_val.value), referral_bonus: Number(f.p_ref.value), referee_pct: Number(f.p_pct.value) }, low_stock_threshold: Number(f.low.value), currencies } }); toast('تم الحفظ'); } catch (er) { fail(er); }
    };
  }

  function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

  async function loginView() {
    $('#app').innerHTML = `<form class="login form" id="lf"><img src="/brand/logo.svg" alt="ATHR" style="height:34px;margin-bottom:8px"><h2 style="margin:0">لوحة التحكم</h2><label class="fld"><span>البريد</span><input name="email" type="email" required autocomplete="username" dir="ltr"></label><label class="fld"><span>كلمة المرور</span><input name="password" type="password" required autocomplete="current-password" dir="ltr"></label><button class="btn block">دخول</button></form>`;
    $('#lf').onsubmit = async (e) => { e.preventDefault(); const f = e.target.elements; try { const r = await api('/api/auth/login', { method: 'POST', body: { email: f.email.value, password: f.password.value } }); if (r.user.role !== 'admin') return toast('هذا الحساب ليس حساب مدير', true); init(); } catch (er) { toast('بيانات الدخول غير صحيحة', true); } };
  }

  async function route() {
    const seg = location.pathname.replace(/^\/admin\/?/, '').split('/')[0];
    try {
      if (!seg) return await dashboard();
      if (seg === 'orders') return await orders();
      if (seg === 'products') return await products();
      if (seg === 'inventory') return await inventory();
      if (seg === 'customers') return await customers();
      if (seg === 'abandoned') return await abandoned();
      if (seg === 'reviews') return await reviews();
      if (seg === 'newsletter') return await newsletter();
      if (seg === 'outbox') return await outbox();
      if (seg === 'settings') return await settings();
      if (RES[seg]) return await resource(seg);
      return await dashboard();
    } catch (e) { if (e.status === 403 || e.status === 401) return loginView(); console.error(e); toast('خطأ في التحميل', true); }
  }
  async function init() {
    const me = await api('/api/auth/me');
    if (!me.user || me.user.role !== 'admin') return loginView();
    const st = await api('/api/admin/stats?days=1').catch(() => null);
    BOOT = { pending: st ? st.pending.to_ship + st.pending.paid_to_process : 0 };
    route();
  }
  init();
})();
