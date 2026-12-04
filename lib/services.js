// Pricing engine, payment providers and email — the business core.
const db = require('./db');

const CUSTOM_FEE = 45; // SAR, embroidery / engraving at the Atelier
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// ---------------- Shipping ----------------
async function shippingZoneFor(country, city) {
  const zones = await db.all('SELECT * FROM shipping_zones WHERE active ORDER BY sort');
  const c = String(country || 'SA').toUpperCase();
  const ct = String(city || '').trim().toLowerCase();
  return (
    zones.find((z) => z.countries.includes(c) && z.cities.length && z.cities.some((x) => ct && ct.includes(x.toLowerCase()))) ||
    zones.find((z) => z.countries.includes(c) && !z.cities.length) ||
    zones.find((z) => z.countries.includes('*')) ||
    null
  );
}

// ---------------- Discounts ----------------
async function validateDiscount(code, { subtotal, email, userId }) {
  if (!code) return { discount: null };
  const d = await db.one('SELECT * FROM discounts WHERE upper(code)=upper($1)', [String(code).trim()]);
  const now = Date.now();
  if (!d || !d.active) return { error: 'invalid_code' };
  if (d.starts_at && new Date(d.starts_at).getTime() > now) return { error: 'code_not_started' };
  if (d.ends_at && new Date(d.ends_at).getTime() < now) return { error: 'code_expired' };
  if (d.max_uses != null && d.used >= d.max_uses) return { error: 'code_used_up' };
  if (Number(d.min_subtotal) > subtotal) return { error: 'code_min_subtotal', min: Number(d.min_subtotal) };
  if (d.owner_user_id && userId && d.owner_user_id === userId) return { error: 'code_own_referral' };
  if (d.once_per_customer && email) {
    const used = await db.one("SELECT 1 FROM orders WHERE lower(email)=lower($1) AND upper(discount_code)=upper($2) AND status<>'cancelled' LIMIT 1", [email, d.code]);
    if (used) return { error: 'code_already_used' };
  }
  if (d.owner_user_id && email) {
    const prior = await db.one("SELECT 1 FROM orders WHERE lower(email)=lower($1) AND status<>'cancelled' LIMIT 1", [email]);
    if (prior) return { error: 'code_first_order_only' };
  }
  return { discount: d };
}

/**
 * Price a cart entirely on the server. Never trust client prices.
 * items: [{ variant_id, qty, custom: {text, thread, placement, font} }]
 */
async function priceCart({ items, code, country, city, paymentMethod, user, email, pointsToUse }, client) {
  const run = client ? (t, p) => client.query(t, p).then((r) => r.rows) : db.all;
  const settings = await db.getSettings();
  const clean = (Array.isArray(items) ? items : []).slice(0, 50)
    .map((i) => ({ variant_id: parseInt(i.variant_id, 10), qty: Math.max(1, Math.min(10, parseInt(i.qty, 10) || 1)), custom: sanitizeCustom(i.custom) }))
    .filter((i) => i.variant_id > 0);
  const ids = [...new Set(clean.map((i) => i.variant_id))];
  const rows = ids.length ? await run(`SELECT v.*, p.slug, p.name_en, p.name_ar, p.price, p.cost, p.active, p.art, p.customizable, p.edition_size, p.editions_sold,
      (SELECT bool_or(c.is_drop AND c.drop_at > now()) FROM product_collections pc JOIN collections c ON c.id=pc.collection_id WHERE pc.product_id=p.id) AS locked
      FROM variants v JOIN products p ON p.id=v.product_id WHERE v.id = ANY($1)`, [ids]) : [];
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  const lines = []; const errors = [];
  const qtyByVariant = {};
  for (const i of clean) {
    const v = byId[i.variant_id];
    if (!v || !v.active) { errors.push({ variant_id: i.variant_id, error: 'unavailable' }); continue; }
    if (v.locked) { errors.push({ variant_id: i.variant_id, error: 'drop_locked' }); continue; }
    if (i.custom && !v.customizable) i.custom = null;
    qtyByVariant[v.id] = (qtyByVariant[v.id] || 0) + i.qty;
    const unit = round2(Number(v.price) + Number(v.price_delta || 0) + (i.custom ? CUSTOM_FEE : 0));
    lines.push({
      variant_id: v.id, product_id: v.product_id, slug: v.slug, name_en: v.name_en, name_ar: v.name_ar, sku: v.sku, size: v.size,
      color_en: v.color_en, color_ar: v.color_ar, color_hex: v.color_hex, art: v.art, qty: i.qty, unit_price: unit,
      line_total: round2(unit * i.qty), unit_cost: Number(v.cost || 0) + (i.custom ? 8 : 0), custom: i.custom, stock: v.stock,
      edition_size: v.edition_size,
    });
  }
  for (const l of lines) if (qtyByVariant[l.variant_id] > l.stock) { l.insufficient = true; errors.push({ variant_id: l.variant_id, error: 'insufficient_stock', available: l.stock }); }
  const subtotal = round2(lines.reduce((s, l) => s + l.line_total, 0));

  let discount = 0; let freeShip = false; let codeError = null; let appliedCode = null;
  if (code) {
    const r = await validateDiscount(code, { subtotal, email: email || (user && user.email), userId: user && user.id });
    if (r.error) codeError = r;
    else if (r.discount) {
      const d = r.discount; appliedCode = d.code;
      if (d.type === 'percent') discount = round2(subtotal * Math.min(Number(d.value), 100) / 100);
      else if (d.type === 'fixed') discount = Math.min(subtotal, Number(d.value));
      else if (d.type === 'free_shipping') freeShip = true;
    }
  }
  let pointsValue = 0; let pointsUsed = 0;
  if (user && pointsToUse > 0) {
    const rv = Number(settings.points.redeem_value || 0.1);
    const cap = Math.floor(((subtotal - discount) * 0.3) / rv);
    pointsUsed = Math.max(0, Math.min(parseInt(pointsToUse, 10) || 0, user.points || 0, cap));
    pointsValue = round2(pointsUsed * rv);
  }
  const zone = await shippingZoneFor(country, city);
  const afterDiscount = subtotal - discount - pointsValue;
  let shipping = zone ? Number(zone.rate) : 0;
  if (!lines.length || freeShip || (zone && zone.free_over != null && afterDiscount >= Number(zone.free_over))) shipping = 0;
  const codFee = paymentMethod === 'cod' && settings.cod.enabled ? Number(settings.cod.fee || 0) : 0;
  const total = round2(Math.max(0, afterDiscount) + shipping + codFee);
  const vatRate = Number(settings.vat_rate || 0.15);
  const vat = round2(total - total / (1 + vatRate));
  return {
    lines, errors, subtotal, discount: round2(discount), code: appliedCode, code_error: codeError, free_shipping: freeShip,
    points_used: pointsUsed, points_value: pointsValue, shipping: round2(shipping), cod_fee: codFee, total, vat, vat_rate: vatRate,
    zone: zone && { id: zone.id, name_en: zone.name_en, name_ar: zone.name_ar, eta_en: zone.eta_en, eta_ar: zone.eta_ar, free_over: zone.free_over && Number(zone.free_over) },
    cost_total: round2(lines.reduce((s, l) => s + l.unit_cost * l.qty, 0)),
  };
}

function sanitizeCustom(c) {
  if (!c || typeof c !== 'object' || !c.text) return null;
  const text = String(c.text).replace(/[<>{}\\]/g, '').trim().slice(0, 16);
  if (!text) return null;
  return {
    text,
    thread: /^#[0-9a-fA-F]{6}$/.test(c.thread) ? c.thread : '#EFEAE0',
    placement: c.placement === 'back' ? 'back' : 'chest',
    font: ['kufi', 'serif', 'sans'].includes(c.font) ? c.font : 'sans',
  };
}

// ---------------- Payments ----------------
// Each provider reports whether it is configured; unconfigured providers are never offered to shoppers.
const env = process.env;
const providers = {
  cod: { label_en: 'Cash on delivery', label_ar: 'الدفع عند الاستلام', online: false, configured: (s) => !!(s.cod && s.cod.enabled) },
  bank_transfer: { label_en: 'Bank transfer', label_ar: 'تحويل بنكي', online: false, configured: (s) => !!(s.bank_transfer && s.bank_transfer.enabled && s.bank_transfer.iban) },
  moyasar: {
    label_en: 'Card, mada, Apple Pay, STC Pay', label_ar: 'بطاقة، مدى، Apple Pay، STC Pay', online: true,
    needs: ['MOYASAR_PUBLISHABLE_KEY', 'MOYASAR_SECRET_KEY'], configured: () => !!(env.MOYASAR_PUBLISHABLE_KEY && env.MOYASAR_SECRET_KEY),
  },
  tap: { label_en: 'Card / mada / Apple Pay (Tap)', label_ar: 'بطاقة / مدى / Apple Pay (Tap)', online: true, needs: ['TAP_SECRET_KEY'], configured: () => !!env.TAP_SECRET_KEY },
  hyperpay: {
    label_en: 'Card / mada (HyperPay)', label_ar: 'بطاقة / مدى (HyperPay)', online: true,
    needs: ['HYPERPAY_ACCESS_TOKEN', 'HYPERPAY_ENTITY_ID', 'HYPERPAY_MADA_ENTITY_ID'], configured: () => false, // adapter prepared; activation requires merchant onboarding + widget review
  },
};

function availableMethods(settings) {
  return Object.entries(providers).filter(([, p]) => p.configured(settings)).map(([id, p]) => ({ id, label_en: p.label_en, label_ar: p.label_ar, online: p.online }));
}
function integrationStatus(settings) {
  return {
    payments: Object.entries(providers).map(([id, p]) => ({ id, configured: p.configured(settings), needs: p.needs || [] })),
    email: { configured: !!(env.RESEND_API_KEY && env.EMAIL_FROM), needs: ['RESEND_API_KEY', 'EMAIL_FROM'] },
    analytics: { ga4: !!env.GA4_ID, meta_pixel: !!env.META_PIXEL_ID, tiktok_pixel: !!env.TIKTOK_PIXEL_ID, needs: ['GA4_ID', 'META_PIXEL_ID', 'TIKTOK_PIXEL_ID'] },
  };
}

async function moyasarFetchPayment(id) {
  const auth = Buffer.from(env.MOYASAR_SECRET_KEY + ':').toString('base64');
  const r = await fetch(`https://api.moyasar.com/v1/payments/${encodeURIComponent(id)}`, { headers: { Authorization: `Basic ${auth}` } });
  if (!r.ok) throw new Error('moyasar_lookup_failed_' + r.status);
  return r.json();
}

async function tapCreateCharge(order, baseUrl) {
  const r = await fetch('https://api.tap.company/v2/charges', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.TAP_SECRET_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount: Number(order.total), currency: 'SAR', threeDSecure: true, save_card: false,
      description: `ATHR order ${order.number}`, reference: { order: order.number }, metadata: { order: order.number },
      customer: { first_name: order.name || 'Customer', email: order.email, phone: { country_code: '966', number: String(order.phone || '').replace(/\D/g, '').slice(-9) } },
      source: { id: 'src_all' }, redirect: { url: `${baseUrl}/api/pay/tap/return` },
    }),
  });
  const j = await r.json();
  if (!r.ok || !j.transaction || !j.transaction.url) throw new Error('tap_create_failed');
  return j;
}
async function tapFetchCharge(id) {
  const r = await fetch(`https://api.tap.company/v2/charges/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${env.TAP_SECRET_KEY}` } });
  if (!r.ok) throw new Error('tap_lookup_failed');
  return r.json();
}

// ---------------- Email ----------------
async function sendEmail(to, subject, html) {
  const configured = !!(env.RESEND_API_KEY && env.EMAIL_FROM);
  let status = 'not_sent_no_provider'; let error = null;
  if (configured) {
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, html }),
      });
      status = r.ok ? 'sent' : 'failed';
      if (!r.ok) error = (await r.text()).slice(0, 300);
    } catch (e) { status = 'failed'; error = e.message; }
  }
  await db.q('INSERT INTO outbox(to_email,subject,body,status,error) VALUES($1,$2,$3,$4,$5)', [to, subject, html, status, error]);
  return status;
}

function emailShell(title, body, lang) {
  const dir = lang === 'en' ? 'ltr' : 'rtl';
  return `<div dir="${dir}" style="background:#EFEAE0;padding:32px;font-family:Arial,sans-serif;color:#151514"><div style="max-width:560px;margin:auto;background:#fff;padding:32px">
<div style="letter-spacing:8px;font-weight:700;font-size:18px">ATHR · أثر</div><h1 style="font-weight:400;font-size:24px">${title}</h1>${body}
<p style="color:#8C877C;font-size:12px;margin-top:32px">ATHR — Riyadh, Saudi Arabia</p></div></div>`;
}

module.exports = { priceCart, validateDiscount, shippingZoneFor, providers, availableMethods, integrationStatus, moyasarFetchPayment, tapCreateCharge, tapFetchCharge, sendEmail, emailShell, round2, CUSTOM_FEE, sanitizeCustom };
