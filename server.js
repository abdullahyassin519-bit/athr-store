require('./lib/env');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const sharp = require('sharp');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { z } = require('zod');
const db = require('./lib/db');
const S = require('./lib/services');
const Art = require('./public/js/art');

const app = express();
const PROD = process.env.NODE_ENV === 'production';
const PORT = process.env.PORT || 3000;
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'", 'https://cdn.moyasar.com', 'https://www.googletagmanager.com', 'https://connect.facebook.net', 'https://applepay.cdn-apple.com'],
      'style-src': ["'self'", "'unsafe-inline'", 'https://cdn.moyasar.com'],
      'img-src': ["'self'", 'data:', 'blob:', 'https:'],
      'font-src': ["'self'", 'data:'],
      'connect-src': ["'self'", 'https://api.moyasar.com', 'https://www.google-analytics.com', 'https://*.google-analytics.com'],
      'frame-src': ["'self'", 'https://api.moyasar.com', 'https://*.moyasar.com', 'https://*.tap.company'],
      'form-action': ["'self'", 'https://api.moyasar.com', 'https://*.moyasar.com'],
      'upgrade-insecure-requests': PROD ? [] : null,
    },
  },
  crossOriginEmbedderPolicy: false,
}));
app.use(compression());
app.use(express.json({ limit: '200kb' }));
app.use(cookieParser());

// ---------------- helpers ----------------
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const token = (n = 24) => crypto.randomBytes(n).toString('base64url');
const cookieOpts = { httpOnly: true, sameSite: 'lax', secure: PROD, path: '/' };
const bad = (res, error, status = 400, extra = {}) => res.status(status).json({ error, ...extra });
const baseUrl = (req) => process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
const parse = (schema, data) => { const r = schema.safeParse(data); if (!r.success) { const e = new Error('validation'); e.status = 400; e.issues = r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })); throw e; } return r.data; };

// session
app.use(ah(async (req, res, next) => {
  req.user = null;
  const t = req.cookies.athr_s;
  if (t) {
    const u = await db.one('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=$1 AND s.expires_at>now()', [crypto.createHash('sha256').update(t).digest('hex')]);
    if (u) req.user = u;
  }
  if (!req.cookies.athr_sid) { req.sid = token(12); res.cookie('athr_sid', req.sid, { ...cookieOpts, httpOnly: false, maxAge: 31536e6 }); } else req.sid = req.cookies.athr_sid;
  req.lang = (req.query.lang === 'en' || req.query.lang === 'ar') ? req.query.lang : (req.cookies.athr_lang === 'en' ? 'en' : 'ar');
  next();
}));

// CSRF: every state-changing API call must carry a custom header (browsers block cross-site custom headers without CORS).
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.path.startsWith('/pay/') && req.path.endsWith('/webhook')) return next();
  if (req.get('x-athr') !== '1') return bad(res, 'csrf', 403);
  next();
});

const authLimiter = rateLimit({ windowMs: 15 * 60e3, limit: 20, standardHeaders: true, legacyHeaders: false });
const writeLimiter = rateLimit({ windowMs: 60e3, limit: 60, standardHeaders: true, legacyHeaders: false });
const requireUser = (req, res, next) => (req.user ? next() : bad(res, 'auth_required', 401));
const requireAdmin = (req, res, next) => (req.user && req.user.role === 'admin' ? next() : bad(res, 'forbidden', 403));
const publicUser = (u) => u && { id: u.id, email: u.email, name: u.name, phone: u.phone, role: u.role, points: u.points, referral_code: u.referral_code, style_dna: u.style_dna, lang: u.lang, marketing_opt_in: u.marketing_opt_in };

async function createSession(res, userId) {
  const t = token(32);
  await db.q("INSERT INTO sessions(token,user_id,expires_at) VALUES($1,$2,now()+interval '30 days')", [crypto.createHash('sha256').update(t).digest('hex'), userId]);
  res.cookie('athr_s', t, { ...cookieOpts, maxAge: 30 * 864e5 });
}

async function ensureReferral(userId) {
  const s = await db.getSettings();
  const code = 'REF-' + crypto.randomBytes(3).toString('hex').toUpperCase();
  await db.q('UPDATE users SET referral_code=$1 WHERE id=$2 AND referral_code IS NULL', [code, userId]);
  const u = await db.one('SELECT referral_code FROM users WHERE id=$1', [userId]);
  await db.q("INSERT INTO discounts(code,type,value,once_per_customer,owner_user_id) VALUES($1,'percent',$2,true,$3) ON CONFLICT (code) DO NOTHING", [u.referral_code, s.points.referee_pct || 10, userId]);
}

// ---------------- auth ----------------
const emailS = z.string().trim().toLowerCase().email().max(160);
app.post('/api/auth/register', authLimiter, ah(async (req, res) => {
  const b = parse(z.object({ email: emailS, password: z.string().min(8).max(100), name: z.string().trim().min(1).max(80), phone: z.string().trim().max(20).optional().default(''), marketing: z.boolean().optional(), lang: z.enum(['ar', 'en']).optional() }), req.body);
  if (await db.one('SELECT 1 FROM users WHERE email=$1', [b.email])) return bad(res, 'email_taken', 409);
  const hash = await bcrypt.hash(b.password, 11);
  const u = await db.one('INSERT INTO users(email,password_hash,name,phone,marketing_opt_in,lang) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [b.email, hash, b.name, b.phone, !!b.marketing, b.lang || req.lang]);
  await ensureReferral(u.id);
  if (b.marketing) await db.q('INSERT INTO newsletter(email,lang,source) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [b.email, b.lang || req.lang, 'register']);
  await db.q('UPDATE orders SET user_id=$1 WHERE lower(email)=$2 AND user_id IS NULL', [u.id, b.email]);
  await createSession(res, u.id);
  S.sendEmail(u.email, req.lang === 'en' ? 'Welcome to ATHR' : 'أهلاً بك في أثر', S.emailShell(req.lang === 'en' ? `Welcome, ${b.name}` : `أهلاً ${b.name}`, `<p>${req.lang === 'en' ? 'Your account is ready.' : 'حسابك جاهز.'}</p>`, req.lang)).catch(() => {});
  res.json({ user: publicUser(await db.one('SELECT * FROM users WHERE id=$1', [u.id])) });
}));
app.post('/api/auth/login', authLimiter, ah(async (req, res) => {
  const b = parse(z.object({ email: emailS, password: z.string().min(1).max(100) }), req.body);
  const u = await db.one('SELECT * FROM users WHERE email=$1', [b.email]);
  if (!u || !(await bcrypt.compare(b.password, u.password_hash))) return bad(res, 'invalid_credentials', 401);
  await createSession(res, u.id);
  res.json({ user: publicUser(u) });
}));
app.post('/api/auth/logout', ah(async (req, res) => {
  if (req.cookies.athr_s) await db.q('DELETE FROM sessions WHERE token=$1', [crypto.createHash('sha256').update(req.cookies.athr_s).digest('hex')]);
  res.clearCookie('athr_s', cookieOpts); res.json({ ok: true });
}));
app.get('/api/auth/me', (req, res) => res.json({ user: publicUser(req.user) }));
app.put('/api/account', requireUser, ah(async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(1).max(80).optional(), phone: z.string().trim().max(20).optional(), lang: z.enum(['ar', 'en']).optional(), marketing_opt_in: z.boolean().optional(), style_dna: z.record(z.string(), z.any()).optional() }), req.body);
  const u = await db.one('UPDATE users SET name=COALESCE($2,name), phone=COALESCE($3,phone), lang=COALESCE($4,lang), marketing_opt_in=COALESCE($5,marketing_opt_in), style_dna=COALESCE($6,style_dna) WHERE id=$1 RETURNING *',
    [req.user.id, b.name, b.phone, b.lang, b.marketing_opt_in, b.style_dna ? JSON.stringify(b.style_dna) : null]);
  res.json({ user: publicUser(u) });
}));

// addresses
const addrS = z.object({ name: z.string().trim().min(1).max(80), phone: z.string().trim().regex(/^[+0-9 ]{8,16}$/), country: z.string().trim().length(2).default('SA'), city: z.string().trim().min(2).max(60), district: z.string().trim().max(60).optional().default(''), street: z.string().trim().min(2).max(160), postal: z.string().trim().max(10).optional().default(''), national_address: z.string().trim().max(12).optional().default(''), is_default: z.boolean().optional() });
app.get('/api/account/addresses', requireUser, ah(async (req, res) => res.json(await db.all('SELECT * FROM addresses WHERE user_id=$1 ORDER BY is_default DESC, id DESC', [req.user.id]))));
app.post('/api/account/addresses', requireUser, ah(async (req, res) => {
  const b = parse(addrS, req.body);
  if (b.is_default) await db.q('UPDATE addresses SET is_default=false WHERE user_id=$1', [req.user.id]);
  res.json(await db.one('INSERT INTO addresses(user_id,name,phone,country,city,district,street,postal,national_address,is_default) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *', [req.user.id, b.name, b.phone, b.country.toUpperCase(), b.city, b.district, b.street, b.postal, b.national_address, !!b.is_default]));
}));
app.delete('/api/account/addresses/:id', requireUser, ah(async (req, res) => { await db.q('DELETE FROM addresses WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]); res.json({ ok: true }); }));
app.get('/api/account/orders', requireUser, ah(async (req, res) => res.json(await db.all('SELECT number,status,total,created_at,items,payment_method,payment_status,tracking_no,carrier,access_token FROM orders WHERE user_id=$1 ORDER BY id DESC', [req.user.id]))));
app.get('/api/account/points', requireUser, ah(async (req, res) => {
  const s = await db.getSettings();
  res.json({ points: req.user.points, referral_code: req.user.referral_code, redeem_value: s.points.redeem_value, referral_bonus: s.points.referral_bonus, referee_pct: s.points.referee_pct, ledger: await db.all('SELECT delta,reason,created_at FROM points_ledger WHERE user_id=$1 ORDER BY id DESC LIMIT 50', [req.user.id]) });
}));

// ---------------- catalog ----------------
const PRODUCT_CARD = `p.id, p.slug, p.name_en, p.name_ar, p.price, p.compare_price, p.art, p.tags, p.gender, p.customizable, p.edition_size, p.editions_sold, p.featured, p.created_at, p.category_id,
  c.slug AS category_slug,
  (SELECT json_agg(json_build_object('hex',x.color_hex,'en',x.color_en,'ar',x.color_ar)) FROM (SELECT DISTINCT ON (color_hex) color_hex,color_en,color_ar,id FROM variants WHERE product_id=p.id ORDER BY color_hex,id) x) AS colors,
  (SELECT array_agg(DISTINCT size) FROM variants WHERE product_id=p.id) AS sizes,
  (SELECT COALESCE(sum(stock),0)::int FROM variants WHERE product_id=p.id) AS stock,
  (SELECT array_agg(id ORDER BY sort,id) FROM images WHERE product_id=p.id) AS image_ids,
  (SELECT round(avg(rating)::numeric,1) FROM reviews WHERE product_id=p.id AND approved) AS rating,
  (SELECT count(*)::int FROM reviews WHERE product_id=p.id AND approved) AS review_count,
  (SELECT json_build_object('slug',co.slug,'drop_at',co.drop_at) FROM product_collections pc JOIN collections co ON co.id=pc.collection_id WHERE pc.product_id=p.id AND co.is_drop AND co.drop_at>now() LIMIT 1) AS locked_drop,
  (SELECT array_agg(co.slug) FROM product_collections pc JOIN collections co ON co.id=pc.collection_id WHERE pc.product_id=p.id) AS collections`;

app.get('/api/bootstrap', ah(async (req, res) => {
  const s = await db.getSettings();
  res.json({
    categories: await db.all('SELECT id,slug,name_en,name_ar FROM categories WHERE active ORDER BY sort'),
    collections: await db.all('SELECT id,slug,name_en,name_ar,desc_en,desc_ar,is_drop,drop_at,color,is_landing FROM collections WHERE active ORDER BY sort'),
    currencies: s.currencies, vat_rate: s.vat_rate, announcement_en: s.announcement_en, announcement_ar: s.announcement_ar,
    payment_methods: S.availableMethods(s), cod: s.cod, custom_fee: S.CUSTOM_FEE, points: s.points,
    moyasar_pk: process.env.MOYASAR_PUBLISHABLE_KEY || null, moyasar_version: process.env.MOYASAR_FORM_VERSION || '1.14.0', vat_number: s.vat_number || '',
    pixels: { ga4: process.env.GA4_ID || null, meta: process.env.META_PIXEL_ID || null },
    user: publicUser(req.user),
  });
}));

app.get('/api/products', ah(async (req, res) => {
  const w = ['p.active']; const v = [];
  const add = (sql, val) => { v.push(val); w.push(sql.replace('$?', '$' + v.length)); };
  const qs = req.query;
  if (qs.q) add(`(p.name_en ILIKE $? OR p.name_ar ILIKE $? OR array_to_string(p.tags,' ') ILIKE $? OR p.desc_en ILIKE $? OR p.desc_ar ILIKE $?)`.replace(/\$\?/g, '$' + (v.length + 1)), `%${String(qs.q).slice(0, 60)}%`);
  if (qs.cat) add('c.slug = $?', String(qs.cat));
  if (qs.collection) add('EXISTS (SELECT 1 FROM product_collections pc JOIN collections co ON co.id=pc.collection_id WHERE pc.product_id=p.id AND co.slug=$?)', String(qs.collection));
  if (qs.color) add('EXISTS (SELECT 1 FROM variants WHERE product_id=p.id AND color_hex = ANY($?))', String(qs.color).split(',').slice(0, 10));
  if (qs.size) add('EXISTS (SELECT 1 FROM variants WHERE product_id=p.id AND size = ANY($?) AND stock>0)', String(qs.size).split(',').slice(0, 10));
  if (qs.min) add('p.price >= $?', Number(qs.min) || 0);
  if (qs.max) add('p.price <= $?', Number(qs.max) || 1e9);
  if (qs.gender && ['men', 'women'].includes(qs.gender)) add("p.gender IN ($?, 'unisex')", qs.gender);
  if (qs.tag) add('$? = ANY(p.tags)', String(qs.tag));
  if (qs.ids) add('p.id = ANY($?)', String(qs.ids).split(',').map(Number).filter(Boolean).slice(0, 50));
  if (qs.instock === '1') w.push('(SELECT COALESCE(sum(stock),0) FROM variants WHERE product_id=p.id) > 0');
  if (qs.featured === '1') w.push('p.featured');
  const sorts = { new: 'p.created_at DESC', price_asc: 'p.price ASC', price_desc: 'p.price DESC', popular: '(SELECT count(*) FROM events e WHERE e.product_id=p.id) DESC', featured: 'p.featured DESC, p.created_at DESC' };
  const order = sorts[qs.sort] || sorts.featured;
  const rows = await db.all(`SELECT ${PRODUCT_CARD} FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE ${w.join(' AND ')} ORDER BY ${order} LIMIT 120`, v);
  if (qs.ids) { const order = String(qs.ids).split(',').map(Number); rows.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)); }
  res.json(rows);
}));

app.get('/api/products/:slug', ah(async (req, res) => {
  const p = await db.one(`SELECT ${PRODUCT_CARD}, p.desc_en, p.desc_ar, p.story_en, p.story_ar, p.materials_en, p.materials_ar, c.name_en AS category_en, c.name_ar AS category_ar FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.slug=$1 AND p.active`, [req.params.slug]);
  if (!p) return bad(res, 'not_found', 404);
  p.variants = await db.all('SELECT id,sku,size,color_en,color_ar,color_hex,stock,price_delta FROM variants WHERE product_id=$1 ORDER BY id', [p.id]);
  p.images = await db.all('SELECT id,color_hex FROM images WHERE product_id=$1 ORDER BY sort,id', [p.id]);
  p.reviews = await db.all('SELECT id,author,rating,title,body,verified,created_at FROM reviews WHERE product_id=$1 AND approved ORDER BY created_at DESC LIMIT 50', [p.id]);
  p.related = await db.all(`SELECT ${PRODUCT_CARD} FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.active AND p.id<>$1 ORDER BY (p.category_id=$2)::int + cardinality(ARRAY(SELECT unnest(p.tags) INTERSECT SELECT unnest($3::text[]))) DESC, p.featured DESC LIMIT 8`, [p.id, p.category_id, p.tags]);
  p.also_bought = await db.all(`SELECT ${PRODUCT_CARD} FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.active AND p.id IN (
      SELECT (li->>'product_id')::int FROM orders o, jsonb_array_elements(o.items) li WHERE o.status<>'cancelled' AND o.items @> $1::jsonb AND (li->>'product_id')::int <> $2 GROUP BY 1 ORDER BY count(*) DESC LIMIT 4)`, [JSON.stringify([{ product_id: p.id }]), p.id]);
  res.json(p);
}));

// rule-based personalisation: Style DNA tags + recently viewed categories (transparent, no black box)
app.post('/api/recommend', ah(async (req, res) => {
  const b = parse(z.object({ tags: z.array(z.string().max(30)).max(12).optional().default([]), viewed: z.array(z.number().int()).max(20).optional().default([]), gender: z.string().max(10).nullish() }), req.body);
  const rows = await db.all(`SELECT ${PRODUCT_CARD},
      cardinality(ARRAY(SELECT unnest(p.tags) INTERSECT SELECT unnest($1::text[]))) * 3
      + (CASE WHEN p.category_id IN (SELECT category_id FROM products WHERE id = ANY($2)) THEN 2 ELSE 0 END)
      + (CASE WHEN $3::text IS NOT NULL AND p.gender IN ($3,'unisex') THEN 1 ELSE 0 END) + p.featured::int AS score
    FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.active AND NOT (p.id = ANY($2)) ORDER BY score DESC, p.created_at DESC LIMIT 8`, [b.tags, b.viewed, b.gender || null]);
  res.json(rows);
}));

app.get('/api/search', ah(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 60);
  if (q.length < 1) return res.json({ products: [], categories: [], collections: [] });
  const like = `%${q}%`;
  res.json({
    products: await db.all(`SELECT ${PRODUCT_CARD} FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.active AND (p.name_en ILIKE $1 OR p.name_ar ILIKE $1 OR array_to_string(p.tags,' ') ILIKE $1 OR c.name_en ILIKE $1 OR c.name_ar ILIKE $1) ORDER BY p.featured DESC LIMIT 6`, [like]),
    categories: await db.all('SELECT slug,name_en,name_ar FROM categories WHERE active AND (name_en ILIKE $1 OR name_ar ILIKE $1) LIMIT 4', [like]),
    collections: await db.all('SELECT slug,name_en,name_ar FROM collections WHERE active AND (name_en ILIKE $1 OR name_ar ILIKE $1) LIMIT 4', [like]),
  });
}));

app.get('/api/collections/:slug', ah(async (req, res) => {
  const c = await db.one('SELECT *, (SELECT count(*)::int FROM drop_waitlist WHERE collection_id=collections.id) AS waitlist FROM collections WHERE slug=$1 AND active', [req.params.slug]);
  if (!c) return bad(res, 'not_found', 404);
  res.json(c);
}));

// reviews: only signed-in customers; "verified" when they bought the product
app.post('/api/products/:id/reviews', requireUser, writeLimiter, ah(async (req, res) => {
  const b = parse(z.object({ rating: z.number().int().min(1).max(5), title: z.string().trim().max(80).optional().default(''), body: z.string().trim().min(3).max(1500) }), req.body);
  const pid = parseInt(req.params.id, 10);
  if (await db.one('SELECT 1 FROM reviews WHERE product_id=$1 AND user_id=$2', [pid, req.user.id])) return bad(res, 'already_reviewed', 409);
  const bought = await db.one("SELECT 1 FROM orders WHERE user_id=$1 AND status IN ('paid','processing','shipped','delivered') AND items @> $2::jsonb LIMIT 1", [req.user.id, JSON.stringify([{ product_id: pid }])]);
  const r = await db.one('INSERT INTO reviews(product_id,user_id,author,rating,title,body,verified) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *', [pid, req.user.id, (req.user.name || 'Customer').split(' ')[0], b.rating, b.title, b.body, !!bought]);
  res.json(r);
}));

// wishlist
app.get('/api/wishlist', requireUser, ah(async (req, res) => res.json((await db.all('SELECT product_id FROM wishlist WHERE user_id=$1', [req.user.id])).map((r) => r.product_id))));
app.post('/api/wishlist/:pid', requireUser, ah(async (req, res) => { await db.q('INSERT INTO wishlist(user_id,product_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [req.user.id, req.params.pid]); res.json({ ok: true }); }));
app.delete('/api/wishlist/:pid', requireUser, ah(async (req, res) => { await db.q('DELETE FROM wishlist WHERE user_id=$1 AND product_id=$2', [req.user.id, req.params.pid]); res.json({ ok: true }); }));
app.post('/api/wishlist-sync', requireUser, ah(async (req, res) => {
  const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter(Boolean).slice(0, 100);
  for (const id of ids) await db.q('INSERT INTO wishlist(user_id,product_id) SELECT $1,$2 WHERE EXISTS(SELECT 1 FROM products WHERE id=$2) ON CONFLICT DO NOTHING', [req.user.id, id]);
  res.json((await db.all('SELECT product_id FROM wishlist WHERE user_id=$1', [req.user.id])).map((r) => r.product_id));
}));

// ---------------- cart & pricing ----------------
const itemsS = z.array(z.object({ variant_id: z.number().int().positive(), qty: z.number().int().min(1).max(10), custom: z.any().optional() })).max(50);
app.post('/api/cart/price', ah(async (req, res) => {
  const b = parse(z.object({ items: itemsS, code: z.string().max(40).optional(), country: z.string().max(2).optional(), city: z.string().max(60).optional(), payment_method: z.string().max(20).optional(), email: z.string().max(160).optional(), points: z.number().int().min(0).optional() }), req.body);
  res.json(await S.priceCart({ items: b.items, code: b.code, country: b.country, city: b.city, paymentMethod: b.payment_method, user: req.user, email: b.email, pointsToUse: b.points }));
}));
// persist carts server-side so abandoned carts can be recovered
app.post('/api/cart/sync', writeLimiter, ah(async (req, res) => {
  const b = parse(z.object({ id: z.string().min(8).max(40), items: itemsS, email: z.string().max(160).optional() }), req.body);
  const email = b.email && emailS.safeParse(b.email).success ? b.email.toLowerCase() : (req.user && req.user.email) || null;
  const priced = await S.priceCart({ items: b.items });
  await db.q(`INSERT INTO carts(id,user_id,email,items,subtotal,lang,updated_at) VALUES($1,$2,$3,$4,$5,$6,now())
    ON CONFLICT (id) DO UPDATE SET user_id=COALESCE(EXCLUDED.user_id,carts.user_id), email=COALESCE(EXCLUDED.email,carts.email), items=EXCLUDED.items, subtotal=EXCLUDED.subtotal, lang=EXCLUDED.lang, updated_at=now() WHERE carts.converted=false`,
  [b.id, req.user ? req.user.id : null, email, JSON.stringify(b.items), priced.subtotal, req.lang]);
  res.json({ ok: true });
}));
app.get('/api/cart/:id', ah(async (req, res) => {
  const c = await db.one('SELECT items FROM carts WHERE id=$1 AND converted=false', [req.params.id]);
  if (!c) return bad(res, 'not_found', 404);
  await db.q("INSERT INTO events(type,sid,meta) VALUES('cart_recovered',$1,$2)", [req.sid, JSON.stringify({ cart: req.params.id })]);
  res.json(c);
}));

// ---------------- checkout ----------------
const checkoutS = z.object({
  items: itemsS.min(1), email: emailS, name: z.string().trim().min(2).max(80), phone: z.string().trim().regex(/^[+0-9 ]{8,16}$/),
  address: z.object({ country: z.string().trim().length(2), city: z.string().trim().min(2).max(60), district: z.string().trim().max(60).optional().default(''), street: z.string().trim().min(2).max(160), postal: z.string().trim().max(10).optional().default(''), national_address: z.string().trim().max(12).optional().default('') }),
  payment_method: z.string().max(20), code: z.string().max(40).optional(), points: z.number().int().min(0).optional(), notes: z.string().max(400).optional(),
  cart_id: z.string().max(40).optional(), utm: z.record(z.string(), z.union([z.string().max(80), z.number()])).optional(), newsletter: z.boolean().optional(), save_address: z.boolean().optional(),
});

async function nextOrderNumber() {
  const d = new Date();
  return `ATH-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}-${crypto.randomInt(10000, 99999)}`;
}

app.post('/api/checkout', writeLimiter, ah(async (req, res) => {
  const b = parse(checkoutS, req.body);
  const settings = await db.getSettings();
  const methods = S.availableMethods(settings).map((m) => m.id);
  if (!methods.includes(b.payment_method)) return bad(res, 'payment_method_unavailable');
  if (b.payment_method === 'cod' && b.address.country.toUpperCase() !== 'SA') return bad(res, 'cod_sa_only');

  const order = await db.tx(async (cx) => {
    const priced = await S.priceCart({ items: b.items, code: b.code, country: b.address.country.toUpperCase(), city: b.address.city, paymentMethod: b.payment_method, user: req.user, email: b.email, pointsToUse: b.points }, cx);
    if (!priced.lines.length) { const e = new Error('empty_cart'); e.status = 400; throw e; }
    if (priced.errors.length) { const e = new Error('cart_errors'); e.status = 409; e.extra = { errors: priced.errors }; throw e; }
    if (b.code && priced.code_error) { const e = new Error(priced.code_error.error); e.status = 400; throw e; }
    if (b.payment_method === 'cod' && priced.total > Number(settings.cod.max_total || 1e9)) { const e = new Error('cod_limit'); e.status = 400; throw e; }
    // reserve stock atomically
    for (const l of priced.lines) {
      const r = await cx.query('UPDATE variants SET stock=stock-$1 WHERE id=$2 AND stock>=$1 RETURNING stock', [l.qty, l.variant_id]);
      if (!r.rowCount) { const e = new Error('cart_errors'); e.status = 409; e.extra = { errors: [{ variant_id: l.variant_id, error: 'insufficient_stock' }] }; throw e; }
      if (l.edition_size) {
        const ed = await cx.query('UPDATE products SET editions_sold=editions_sold+$1 WHERE id=$2 AND editions_sold+$1<=edition_size RETURNING editions_sold', [l.qty, l.product_id]);
        if (!ed.rowCount) { const e = new Error('edition_sold_out'); e.status = 409; throw e; }
        const last = ed.rows[0].editions_sold; l.edition_numbers = Array.from({ length: l.qty }, (_, k) => last - l.qty + 1 + k);
      }
    }
    if (priced.code) await cx.query('UPDATE discounts SET used=used+1 WHERE upper(code)=upper($1)', [priced.code]);
    if (priced.points_used && req.user) {
      const pr = await cx.query('UPDATE users SET points=points-$1 WHERE id=$2 AND points>=$1', [priced.points_used, req.user.id]);
      if (!pr.rowCount) { const e = new Error('points_insufficient'); e.status = 400; throw e; }
    }
    const number = await nextOrderNumber();
    const isOnline = ['moyasar', 'tap', 'hyperpay'].includes(b.payment_method);
    const status = b.payment_method === 'cod' ? 'processing' : 'pending_payment';
    const campaign = (b.utm && (b.utm.utm_campaign || b.utm.ref)) || (priced.code ? (await cx.query('SELECT c.slug FROM discounts d JOIN campaigns c ON c.id=d.campaign_id WHERE upper(d.code)=upper($1)', [priced.code])).rows[0]?.slug : null) || null;
    const items = priced.lines.map((l) => ({ product_id: l.product_id, variant_id: l.variant_id, slug: l.slug, name_en: l.name_en, name_ar: l.name_ar, sku: l.sku, size: l.size, color_en: l.color_en, color_ar: l.color_ar, color_hex: l.color_hex, art: l.art, qty: l.qty, unit_price: l.unit_price, line_total: l.line_total, unit_cost: l.unit_cost, custom: l.custom, edition_numbers: l.edition_numbers || null, edition_size: l.edition_size || null }));
    const r = await cx.query(`INSERT INTO orders(number,user_id,email,phone,name,address,items,subtotal,discount,points_used,shipping,cod_fee,vat,total,cost_total,status,payment_method,payment_status,discount_code,campaign,utm,notes,lang,access_token)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24) RETURNING *`,
    [number, req.user ? req.user.id : null, b.email, b.phone, b.name, JSON.stringify({ ...b.address, country: b.address.country.toUpperCase() }), JSON.stringify(items), priced.subtotal, round(priced.discount + priced.points_value), priced.points_used, priced.shipping, priced.cod_fee, priced.vat, priced.total, priced.cost_total,
      status, b.payment_method, isOnline ? 'awaiting' : (b.payment_method === 'cod' ? 'cod_due' : 'awaiting_transfer'), priced.code, campaign, JSON.stringify(b.utm || {}), b.notes || null, req.lang, token(18)]);
    await cx.query('INSERT INTO order_events(order_id,status,note) VALUES($1,$2,$3)', [r.rows[0].id, status, 'Order placed']);
    if (priced.points_used && req.user) await cx.query('INSERT INTO points_ledger(user_id,delta,reason,order_id) VALUES($1,$2,$3,$4)', [req.user.id, -priced.points_used, 'redeemed', r.rows[0].id]);
    if (b.cart_id) await cx.query('UPDATE carts SET converted=true WHERE id=$1', [b.cart_id]);
    return r.rows[0];
  }).catch((e) => { if (e.status) { e.expose = true; } throw e; });

  if (b.newsletter) await db.q('INSERT INTO newsletter(email,lang,source) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [b.email, req.lang, 'checkout']);
  if (b.save_address && req.user) await db.q('INSERT INTO addresses(user_id,name,phone,country,city,district,street,postal,national_address) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)', [req.user.id, b.name, b.phone, b.address.country.toUpperCase(), b.address.city, b.address.district, b.address.street, b.address.postal, b.address.national_address]);
  await db.q("INSERT INTO events(type,sid,user_id,value,source,campaign) VALUES('order_placed',$1,$2,$3,$4,$5)", [req.sid, req.user && req.user.id, order.total, b.utm && b.utm.utm_source, order.campaign]);

  const out = { number: order.number, token: order.access_token, total: Number(order.total), payment_method: order.payment_method };
  if (order.payment_method === 'moyasar') {
    out.payment = { provider: 'moyasar', publishable_key: process.env.MOYASAR_PUBLISHABLE_KEY, amount: Math.round(Number(order.total) * 100), currency: 'SAR', description: `ATHR ${order.number}`, callback_url: `${baseUrl(req)}/api/pay/moyasar/callback?order=${order.number}`, metadata: { order: order.number } };
  } else if (order.payment_method === 'tap') {
    try { const ch = await S.tapCreateCharge(order, baseUrl(req)); await db.q('UPDATE orders SET payment_ref=$1 WHERE id=$2', [ch.id, order.id]); out.payment = { provider: 'tap', redirect: ch.transaction.url }; }
    catch (e) { await cancelOrder(order.id, 'Payment initiation failed'); return bad(res, 'payment_init_failed', 502); }
  } else {
    await orderConfirmationEmail(order);
  }
  res.json(out);
}));
const round = S.round2;

async function orderConfirmationEmail(order) {
  const en = order.lang === 'en';
  const items = (order.items || []).map((i) => `<tr><td>${en ? i.name_en : i.name_ar} · ${i.size} · ${en ? i.color_en : i.color_ar} × ${i.qty}${i.edition_numbers ? ` · No. ${i.edition_numbers.join(', ')}/${i.edition_size}` : ''}</td><td style="text-align:end">${Number(i.line_total).toFixed(2)}</td></tr>`).join('');
  const body = `<p>${en ? 'Order' : 'رقم الطلب'}: <b>${order.number}</b></p><table width="100%" style="font-size:14px">${items}<tr><td><b>${en ? 'Total (incl. VAT)' : 'الإجمالي (شامل الضريبة)'}</b></td><td style="text-align:end"><b>SAR ${Number(order.total).toFixed(2)}</b></td></tr></table>`;
  await S.sendEmail(order.email, en ? `Order ${order.number} confirmed` : `تم تأكيد طلبك ${order.number}`, S.emailShell(en ? 'Thank you for your order' : 'شكراً لطلبك', body, order.lang));
}

async function setOrderStatus(orderId, status, note, extra = {}) {
  return db.tx(async (cx) => {
    const o = (await cx.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [orderId])).rows[0];
    if (!o) return null;
    if (o.status === 'cancelled' && status !== 'cancelled') { const e = new Error('order_cancelled'); e.status = 400; throw e; }
    let paymentStatus = extra.payment_status || o.payment_status;
    if (status === 'paid') paymentStatus = 'paid';
    if (status === 'delivered' && o.payment_method === 'cod') paymentStatus = 'paid';
    if (status === 'refunded') paymentStatus = 'refunded';
    const nextStatus = status === 'paid' ? (o.status === 'pending_payment' ? 'paid' : o.status) : status;
    if (status === 'cancelled' && o.status !== 'cancelled') {
      for (const i of o.items) await cx.query('UPDATE variants SET stock=stock+$1 WHERE id=$2', [i.qty, i.variant_id]);
      if (o.points_used && o.user_id) { await cx.query('UPDATE users SET points=points+$1 WHERE id=$2', [o.points_used, o.user_id]); await cx.query('INSERT INTO points_ledger(user_id,delta,reason,order_id) VALUES($1,$2,$3,$4)', [o.user_id, o.points_used, 'refund_cancelled', o.id]); }
      if (o.discount_code) await cx.query('UPDATE discounts SET used=GREATEST(used-1,0) WHERE upper(code)=upper($1)', [o.discount_code]);
    }
    await cx.query('UPDATE orders SET status=$2, payment_status=$3, payment_ref=COALESCE($4,payment_ref), tracking_no=COALESCE($5,tracking_no), carrier=COALESCE($6,carrier), updated_at=now() WHERE id=$1',
      [o.id, nextStatus, paymentStatus, extra.payment_ref || null, extra.tracking_no || null, extra.carrier || null]);
    await cx.query('INSERT INTO order_events(order_id,status,note) VALUES($1,$2,$3)', [o.id, nextStatus, note || null]);
    // loyalty: award once money is actually collected
    if (paymentStatus === 'paid' && !o.points_awarded) {
      const s = await db.getSettings();
      if (o.user_id) {
        const pts = Math.floor((Number(o.total) - Number(o.shipping)) * Number(s.points.earn_per_sar || 1));
        await cx.query('UPDATE users SET points=points+$1 WHERE id=$2', [pts, o.user_id]);
        await cx.query('INSERT INTO points_ledger(user_id,delta,reason,order_id) VALUES($1,$2,$3,$4)', [o.user_id, pts, 'purchase', o.id]);
      }
      if (o.discount_code) {
        const ref = (await cx.query('SELECT owner_user_id FROM discounts WHERE upper(code)=upper($1) AND owner_user_id IS NOT NULL', [o.discount_code])).rows[0];
        if (ref) { await cx.query('UPDATE users SET points=points+$1 WHERE id=$2', [s.points.referral_bonus, ref.owner_user_id]); await cx.query('INSERT INTO points_ledger(user_id,delta,reason,order_id) VALUES($1,$2,$3,$4)', [ref.owner_user_id, s.points.referral_bonus, 'referral', o.id]); }
      }
      await cx.query('UPDATE orders SET points_awarded=true WHERE id=$1', [o.id]);
    }
    return (await cx.query('SELECT * FROM orders WHERE id=$1', [o.id])).rows[0];
  });
}
const cancelOrder = (id, note) => setOrderStatus(id, 'cancelled', note);

// Moyasar: the browser is redirected here; we never trust the query string — we look the payment up with the secret key.
app.get('/api/pay/moyasar/callback', ah(async (req, res) => {
  const o = await db.one('SELECT * FROM orders WHERE number=$1', [String(req.query.order || '')]);
  if (!o) return res.redirect('/');
  const dest = `/order/${o.number}?t=${o.access_token}`;
  if (!S.providers.moyasar.configured() || !req.query.id) return res.redirect(dest + '&pay=failed');
  try {
    const p = await S.moyasarFetchPayment(String(req.query.id));
    const ok = p.status === 'paid' && p.amount === Math.round(Number(o.total) * 100) && p.currency === 'SAR' && (!p.metadata || !p.metadata.order || p.metadata.order === o.number);
    if (ok && o.payment_status !== 'paid') { const u = await setOrderStatus(o.id, 'paid', `Moyasar ${p.source && p.source.type}`, { payment_ref: p.id }); await orderConfirmationEmail(u); }
    else if (!ok) await db.q("UPDATE orders SET payment_status='failed', payment_ref=$2 WHERE id=$1 AND payment_status<>'paid'", [o.id, p.id]);
    return res.redirect(dest + (ok ? '' : '&pay=failed'));
  } catch (e) { console.error(e); return res.redirect(dest + '&pay=failed'); }
}));
// Moyasar webhook (configure in Moyasar dashboard with secret token = MOYASAR_WEBHOOK_SECRET)
app.post('/api/pay/moyasar/webhook', ah(async (req, res) => {
  if (!process.env.MOYASAR_WEBHOOK_SECRET || req.body.secret_token !== process.env.MOYASAR_WEBHOOK_SECRET) return bad(res, 'unauthorized', 401);
  const pid = req.body.data && req.body.data.id;
  if (!pid) return res.json({ ok: true });
  const p = await S.moyasarFetchPayment(pid);
  const o = p.metadata && p.metadata.order && await db.one('SELECT * FROM orders WHERE number=$1', [p.metadata.order]);
  if (o && p.status === 'paid' && p.amount === Math.round(Number(o.total) * 100) && o.payment_status !== 'paid') { const u = await setOrderStatus(o.id, 'paid', 'Moyasar webhook', { payment_ref: p.id }); await orderConfirmationEmail(u); }
  res.json({ ok: true });
}));
app.get('/api/pay/tap/return', ah(async (req, res) => {
  if (!S.providers.tap.configured() || !req.query.tap_id) return res.redirect('/');
  const ch = await S.tapFetchCharge(String(req.query.tap_id));
  const o = await db.one('SELECT * FROM orders WHERE number=$1', [ch.reference && ch.reference.order]);
  if (!o) return res.redirect('/');
  const ok = ch.status === 'CAPTURED' && Number(ch.amount) === Number(o.total) && ch.currency === 'SAR';
  if (ok && o.payment_status !== 'paid') { const u = await setOrderStatus(o.id, 'paid', 'Tap', { payment_ref: ch.id }); await orderConfirmationEmail(u); }
  res.redirect(`/order/${o.number}?t=${o.access_token}${ok ? '' : '&pay=failed'}`);
}));

// order lookup — by secret link token, by owner, or by number + email (tracking)
const orderPublic = (o) => ({ number: o.number, status: o.status, payment_method: o.payment_method, payment_status: o.payment_status, items: o.items, subtotal: o.subtotal, discount: o.discount, shipping: o.shipping, cod_fee: o.cod_fee, vat: o.vat, total: o.total, name: o.name, email: o.email, address: o.address, tracking_no: o.tracking_no, carrier: o.carrier, created_at: o.created_at });
app.get('/api/orders/:number', ah(async (req, res) => {
  const o = await db.one('SELECT * FROM orders WHERE number=$1', [req.params.number]);
  const h = (x) => crypto.createHash('sha256').update(String(x)).digest();
  const allowed = o && ((req.query.t && crypto.timingSafeEqual(h(req.query.t), h(o.access_token))) || (req.user && (req.user.id === o.user_id || req.user.role === 'admin')));
  if (!allowed) return bad(res, 'not_found', 404);
  const out = orderPublic(o);
  out.events = await db.all('SELECT status,note,created_at FROM order_events WHERE order_id=$1 ORDER BY id', [o.id]);
  const s = await db.getSettings();
  if (o.payment_method === 'bank_transfer') out.bank = s.bank_transfer;
  if (o.payment_method === 'moyasar' && o.payment_status !== 'paid' && o.status === 'pending_payment') out.payment = { provider: 'moyasar', publishable_key: process.env.MOYASAR_PUBLISHABLE_KEY, amount: Math.round(Number(o.total) * 100), currency: 'SAR', description: `ATHR ${o.number}`, callback_url: `${baseUrl(req)}/api/pay/moyasar/callback?order=${o.number}`, metadata: { order: o.number } };
  res.json(out);
}));
app.post('/api/track', authLimiter, ah(async (req, res) => {
  const b = parse(z.object({ number: z.string().trim().max(30), email: emailS }), req.body);
  const o = await db.one('SELECT number, access_token FROM orders WHERE upper(number)=upper($1) AND lower(email)=$2', [b.number, b.email]);
  if (!o) return bad(res, 'not_found', 404);
  res.json({ number: o.number, token: o.access_token });
}));

// ---------------- growth ----------------
app.post('/api/newsletter', writeLimiter, ah(async (req, res) => {
  const b = parse(z.object({ email: emailS, source: z.string().max(40).optional() }), req.body);
  await db.q('INSERT INTO newsletter(email,lang,source) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [b.email, req.lang, b.source || 'footer']);
  res.json({ ok: true });
}));
app.post('/api/drops/:slug/notify', writeLimiter, ah(async (req, res) => {
  const b = parse(z.object({ email: emailS }), req.body);
  const c = await db.one('SELECT id FROM collections WHERE slug=$1', [req.params.slug]);
  if (!c) return bad(res, 'not_found', 404);
  await db.q('INSERT INTO drop_waitlist(email,collection_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [b.email, c.id]);
  res.json({ ok: true, count: (await db.one('SELECT count(*)::int n FROM drop_waitlist WHERE collection_id=$1', [c.id])).n });
}));
app.get('/api/concepts', ah(async (req, res) => {
  res.json(await db.all('SELECT c.*, (SELECT count(*)::int FROM votes v WHERE v.concept_id=c.id) AS votes, EXISTS(SELECT 1 FROM votes v WHERE v.concept_id=c.id AND v.user_id=$1) AS voted FROM concepts c WHERE active ORDER BY id', [req.user ? req.user.id : 0]));
}));
app.post('/api/concepts/:id/vote', requireUser, ah(async (req, res) => {
  await db.q('INSERT INTO votes(concept_id,user_id) SELECT $1,$2 WHERE EXISTS(SELECT 1 FROM concepts WHERE id=$1 AND active) ON CONFLICT DO NOTHING', [req.params.id, req.user.id]);
  res.json({ ok: true });
}));
app.post('/api/events', rateLimit({ windowMs: 60e3, limit: 120 }), ah(async (req, res) => {
  const b = parse(z.object({ type: z.enum(['page_view', 'product_view', 'add_to_cart', 'checkout_start', 'search', 'wishlist_add', 'share', 'atelier_use', 'dna_complete']), product_id: z.number().int().optional(), value: z.number().optional(), source: z.string().max(60).nullish(), campaign: z.string().max(80).nullish(), meta: z.record(z.string(), z.any()).optional() }), req.body);
  await db.q('INSERT INTO events(type,product_id,sid,user_id,source,campaign,value,meta) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [b.type, b.product_id || null, req.sid, req.user && req.user.id, b.source || null, b.campaign || null, b.value || null, b.meta ? JSON.stringify(b.meta).slice(0, 1000) : null]);
  res.json({ ok: true });
}));

// ---------------- images ----------------
app.get('/img/:id', ah(async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(404).end();
  const w = Math.min(1600, Math.max(0, parseInt(req.query.w, 10) || 0));
  const im = await db.one('SELECT mime,data FROM images WHERE id=$1', [req.params.id]);
  if (!im) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  if (w) { res.type('image/webp'); return res.send(await sharp(im.data).resize({ width: w, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer()); }
  res.type(im.mime).send(im.data);
}));
// Raster version of product art for social sharing (Open Graph / WhatsApp / X) and emails.
const artCache = new Map();
app.get('/art/:slug.png', ah(async (req, res) => {
  const key = req.params.slug + (req.query.c || '') + (req.query.v || '');
  if (!artCache.has(key)) {
    const p = await db.one('SELECT p.art, p.name_en, (SELECT color_hex FROM variants WHERE product_id=p.id ORDER BY id LIMIT 1) hex FROM products p WHERE slug=$1', [req.params.slug]);
    if (!p) return res.status(404).end();
    const color = /^#[0-9a-fA-F]{6}$/.test(req.query.c) ? req.query.c : p.hex;
    const svg = Art.render(p.art, { color, view: req.query.v === 'editorial' ? 'editorial' : 'front', label: 'Athr' });
    const fontsCss = ''; // system fallback for text in raster
    artCache.set(key, await sharp(Buffer.from(svg + fontsCss)).resize(1200, 1500, { fit: 'cover' }).png({ compressionLevel: 9 }).toBuffer());
    if (artCache.size > 300) artCache.delete(artCache.keys().next().value);
  }
  res.set('Cache-Control', 'public, max-age=86400').type('png').send(artCache.get(key));
}));

// ---------------- admin ----------------
const admin = express.Router();
admin.use(requireAdmin);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 10 }, fileFilter: (req, f, cb) => cb(null, /^image\/(jpeg|png|webp|avif)$/.test(f.mimetype)) });

admin.get('/stats', ah(async (req, res) => {
  const days = Math.min(365, Math.max(1, parseInt(req.query.days, 10) || 30));
  const since = `now() - interval '${days} days'`;
  const PAID = "status NOT IN ('cancelled','pending_payment','refunded')";
  const k = await db.one(`SELECT COALESCE(sum(total),0)::float revenue, count(*)::int orders, COALESCE(avg(total),0)::float aov, COALESCE(sum(vat),0)::float vat,
      COALESCE(sum(total - vat - shipping - cod_fee - cost_total),0)::float gross_profit, COALESCE(sum(total - vat - shipping - cod_fee),0)::float net_sales, count(DISTINCT lower(email))::int customers
      FROM orders WHERE ${PAID} AND created_at > ${since}`);
  const prev = await db.one(`SELECT COALESCE(sum(total),0)::float revenue, count(*)::int orders FROM orders WHERE ${PAID} AND created_at BETWEEN now() - interval '${days * 2} days' AND ${since}`);
  const series = await db.all(`SELECT to_char(d,'YYYY-MM-DD') AS day, COALESCE(sum(o.total),0)::float revenue, count(o.id)::int orders FROM generate_series((${since})::date, now()::date, '1 day') d
      LEFT JOIN orders o ON o.created_at::date = d AND o.${PAID.replace('status', 'status')} GROUP BY d ORDER BY d`);
  const funnel = await db.one(`SELECT count(DISTINCT sid) FILTER (WHERE type='page_view')::int visitors, count(DISTINCT sid) FILTER (WHERE type='product_view')::int product_viewers,
      count(DISTINCT sid) FILTER (WHERE type='add_to_cart')::int add_to_cart, count(DISTINCT sid) FILTER (WHERE type='checkout_start')::int checkout, count(DISTINCT sid) FILTER (WHERE type='order_placed')::int purchased
      FROM events WHERE created_at > ${since}`);
  const best = await db.all(`SELECT li->>'name_en' name_en, li->>'name_ar' name_ar, li->>'slug' slug, sum((li->>'qty')::int)::int units, sum((li->>'line_total')::numeric)::float revenue,
      sum((li->>'line_total')::numeric/1.15 - (li->>'unit_cost')::numeric*(li->>'qty')::int)::float profit
      FROM orders o, jsonb_array_elements(o.items) li WHERE o.${PAID} AND o.created_at > ${since} GROUP BY 1,2,3 ORDER BY revenue DESC LIMIT 10`);
  const byCampaign = await db.all(`SELECT COALESCE(o.campaign,'(direct)') campaign, count(*)::int orders, sum(o.total)::float revenue, c.budget::float budget, c.commission_pct::float commission_pct, c.influencer
      FROM orders o LEFT JOIN campaigns c ON c.slug=o.campaign WHERE o.${PAID} AND o.created_at > ${since} GROUP BY 1,4,5,6 ORDER BY revenue DESC`);
  const bySource = await db.all(`SELECT COALESCE(utm->>'utm_source','direct') source, count(*)::int orders, sum(total)::float revenue FROM orders WHERE ${PAID} AND created_at > ${since} GROUP BY 1 ORDER BY 3 DESC`);
  const byPayment = await db.all(`SELECT payment_method, count(*)::int orders, sum(total)::float revenue FROM orders WHERE ${PAID} AND created_at > ${since} GROUP BY 1`);
  const byCity = await db.all(`SELECT address->>'city' city, count(*)::int orders, sum(total)::float revenue FROM orders WHERE ${PAID} AND created_at > ${since} GROUP BY 1 ORDER BY 3 DESC LIMIT 8`);
  const s = await db.getSettings();
  const lowStock = await db.all('SELECT v.id, v.sku, v.size, v.color_en, v.stock, p.name_en, p.name_ar, p.id product_id FROM variants v JOIN products p ON p.id=v.product_id WHERE v.stock <= $1 AND p.active ORDER BY v.stock, p.name_en LIMIT 30', [s.low_stock_threshold || 5]);
  const pending = await db.one("SELECT count(*) FILTER (WHERE status='processing')::int to_ship, count(*) FILTER (WHERE status='pending_payment')::int awaiting_payment, count(*) FILTER (WHERE status='paid')::int paid_to_process FROM orders");
  const abandoned = await db.one(`SELECT count(*)::int n, COALESCE(sum(subtotal),0)::float value FROM carts WHERE converted=false AND jsonb_array_length(items)>0 AND updated_at < now()-interval '1 hour' AND updated_at > ${since}`);
  const repeat = await db.one(`SELECT count(*) FILTER (WHERE n>1)::int repeat, count(*)::int total FROM (SELECT lower(email), count(*) n FROM orders WHERE ${PAID} GROUP BY 1) x`);
  const inventory = await db.one('SELECT COALESCE(sum(v.stock),0)::int units, COALESCE(sum(v.stock*p.cost),0)::float cost_value, COALESCE(sum(v.stock*p.price),0)::float retail_value FROM variants v JOIN products p ON p.id=v.product_id');
  res.json({ days, kpi: k, prev, series, funnel, best, byCampaign, bySource, byPayment, byCity, lowStock, pending, abandoned, repeat, inventory });
}));

// products
admin.get('/products', ah(async (req, res) => res.json(await db.all(`SELECT p.id,p.slug,p.name_en,p.name_ar,p.price,p.compare_price,p.cost,p.active,p.featured,p.art,c.name_en category, (SELECT COALESCE(sum(stock),0)::int FROM variants WHERE product_id=p.id) stock, (SELECT min(id) FROM images WHERE product_id=p.id) image_id, (SELECT color_hex FROM variants WHERE product_id=p.id ORDER BY id LIMIT 1) hex FROM products p LEFT JOIN categories c ON c.id=p.category_id ORDER BY p.id DESC`))));
admin.get('/products/:id', ah(async (req, res) => {
  const p = await db.one('SELECT * FROM products WHERE id=$1', [req.params.id]);
  if (!p) return bad(res, 'not_found', 404);
  p.variants = await db.all('SELECT * FROM variants WHERE product_id=$1 ORDER BY id', [p.id]);
  p.images = await db.all('SELECT id,color_hex,sort,width,height FROM images WHERE product_id=$1 ORDER BY sort,id', [p.id]);
  p.collection_ids = (await db.all('SELECT collection_id FROM product_collections WHERE product_id=$1', [p.id])).map((r) => r.collection_id);
  res.json(p);
}));
const slugify = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 80) || 'item-' + Date.now();
const productS = z.object({
  name_en: z.string().trim().min(1).max(120), name_ar: z.string().trim().min(1).max(120), slug: z.string().trim().max(80).optional(),
  desc_en: z.string().max(4000).optional().default(''), desc_ar: z.string().max(4000).optional().default(''), story_en: z.string().max(4000).optional().default(''), story_ar: z.string().max(4000).optional().default(''),
  materials_en: z.string().max(2000).optional().default(''), materials_ar: z.string().max(2000).optional().default(''),
  category_id: z.number().int().nullable().optional(), price: z.number().min(0), compare_price: z.number().min(0).nullable().optional(), cost: z.number().min(0).optional().default(0),
  art: z.object({ type: z.string().max(20), print: z.string().max(20).optional(), backPrint: z.string().max(20).optional(), accent: z.string().max(9).optional() }).optional(),
  tags: z.array(z.string().trim().max(30)).max(20).optional().default([]), gender: z.enum(['men', 'women', 'unisex']).optional().default('unisex'),
  customizable: z.boolean().optional().default(false), edition_size: z.number().int().min(1).nullable().optional(), active: z.boolean().optional().default(true), featured: z.boolean().optional().default(false),
  collection_ids: z.array(z.number().int()).optional().default([]),
  variants: z.array(z.object({ id: z.number().int().optional(), sku: z.string().trim().max(60).optional(), size: z.string().trim().min(1).max(20), color_en: z.string().trim().max(40), color_ar: z.string().trim().max(40), color_hex: z.string().regex(/^#[0-9a-fA-F]{6}$/), stock: z.number().int().min(0), price_delta: z.number().optional().default(0) })).max(200).optional().default([]),
});
async function saveProduct(id, b) {
  return db.tx(async (cx) => {
    const slug = slugify(b.slug || b.name_en);
    const vals = [slug, b.name_en, b.name_ar, b.desc_en, b.desc_ar, b.story_en, b.story_ar, b.materials_en, b.materials_ar, b.category_id || null, b.price, b.compare_price || null, b.cost, JSON.stringify(b.art || { type: 'tee' }), b.tags, b.gender, b.customizable, b.edition_size || null, b.active, b.featured];
    let pid = id;
    if (id) await cx.query('UPDATE products SET slug=$1,name_en=$2,name_ar=$3,desc_en=$4,desc_ar=$5,story_en=$6,story_ar=$7,materials_en=$8,materials_ar=$9,category_id=$10,price=$11,compare_price=$12,cost=$13,art=$14,tags=$15,gender=$16,customizable=$17,edition_size=$18,active=$19,featured=$20 WHERE id=$21', [...vals, id]);
    else pid = (await cx.query('INSERT INTO products(slug,name_en,name_ar,desc_en,desc_ar,story_en,story_ar,materials_en,materials_ar,category_id,price,compare_price,cost,art,tags,gender,customizable,edition_size,active,featured) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id', vals)).rows[0].id;
    await cx.query('DELETE FROM product_collections WHERE product_id=$1', [pid]);
    for (const c of b.collection_ids) await cx.query('INSERT INTO product_collections VALUES($1,$2) ON CONFLICT DO NOTHING', [pid, c]);
    const keep = b.variants.filter((v) => v.id).map((v) => v.id);
    await cx.query('DELETE FROM variants WHERE product_id=$1 AND NOT (id = ANY($2)) AND NOT EXISTS (SELECT 1 FROM orders o, jsonb_array_elements(o.items) li WHERE (li->>\'variant_id\')::int = variants.id)', [pid, keep]);
    await cx.query('UPDATE variants SET stock=0 WHERE product_id=$1 AND NOT (id = ANY($2))', [pid, keep]);
    for (const v of b.variants) {
      const sku = v.sku || `ATH-${String(pid).padStart(3, '0')}-${v.color_en.slice(0, 3).toUpperCase()}-${v.size.replace(/\s+/g, '')}-${crypto.randomBytes(2).toString('hex')}`;
      if (v.id) await cx.query('UPDATE variants SET sku=$1,size=$2,color_en=$3,color_ar=$4,color_hex=$5,stock=$6,price_delta=$7 WHERE id=$8 AND product_id=$9', [sku, v.size, v.color_en, v.color_ar, v.color_hex, v.stock, v.price_delta, v.id, pid]);
      else await cx.query('INSERT INTO variants(product_id,sku,size,color_en,color_ar,color_hex,stock,price_delta) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [pid, sku, v.size, v.color_en, v.color_ar, v.color_hex, v.stock, v.price_delta]);
    }
    return pid;
  });
}
admin.post('/products', ah(async (req, res) => res.json({ id: await saveProduct(null, parse(productS, req.body)) })));
admin.put('/products/:id', ah(async (req, res) => res.json({ id: await saveProduct(parseInt(req.params.id, 10), parse(productS, req.body)) })));
admin.delete('/products/:id', ah(async (req, res) => { await db.q('UPDATE products SET active=false WHERE id=$1', [req.params.id]); res.json({ ok: true, archived: true }); }));
admin.patch('/variants/:id', ah(async (req, res) => { const b = parse(z.object({ stock: z.number().int().min(0) }), req.body); res.json(await db.one('UPDATE variants SET stock=$1 WHERE id=$2 RETURNING id,stock', [b.stock, req.params.id])); }));
admin.post('/products/:id/images', upload.array('images', 10), ah(async (req, res) => {
  const out = [];
  for (const f of req.files || []) {
    const img = sharp(f.buffer).rotate().resize({ width: 1600, height: 2000, fit: 'inside', withoutEnlargement: true });
    const buf = await img.webp({ quality: 84 }).toBuffer();
    const meta = await sharp(buf).metadata();
    out.push(await db.one('INSERT INTO images(product_id,color_hex,mime,data,width,height,sort) VALUES($1,$2,$3,$4,$5,$6,(SELECT COALESCE(max(sort),0)+1 FROM images WHERE product_id=$1)) RETURNING id', [req.params.id, req.body.color_hex || null, 'image/webp', buf, meta.width, meta.height]));
  }
  if (!out.length) return bad(res, 'no_valid_images');
  res.json(out);
}));
admin.delete('/images/:id', ah(async (req, res) => { await db.q('DELETE FROM images WHERE id=$1', [req.params.id]); res.json({ ok: true }); }));

// simple resources (categories, collections, discounts, campaigns, shipping zones, concepts)
const RES = {
  categories: { order: 'sort,id', fields: { slug: z.string().trim().min(1).max(60), name_en: z.string().trim().min(1).max(80), name_ar: z.string().trim().min(1).max(80), sort: z.number().int().optional().default(0), active: z.boolean().optional().default(true) } },
  collections: { order: 'sort,id', extra: ', (SELECT count(*)::int FROM drop_waitlist w WHERE w.collection_id=collections.id) waitlist, (SELECT count(*)::int FROM product_collections pc WHERE pc.collection_id=collections.id) products', fields: { slug: z.string().trim().min(1).max(60), name_en: z.string().trim().min(1).max(120), name_ar: z.string().trim().min(1).max(120), desc_en: z.string().max(1000).optional().default(''), desc_ar: z.string().max(1000).optional().default(''), is_drop: z.boolean().optional().default(false), drop_at: z.string().nullable().optional(), color: z.string().max(9).optional().default('#151514'), active: z.boolean().optional().default(true), is_landing: z.boolean().optional().default(true), sort: z.number().int().optional().default(0) } },
  discounts: { order: 'id DESC', fields: { code: z.string().trim().min(2).max(40).transform((s) => s.toUpperCase()), type: z.enum(['percent', 'fixed', 'free_shipping']), value: z.number().min(0), min_subtotal: z.number().min(0).optional().default(0), max_uses: z.number().int().nullable().optional(), starts_at: z.string().nullable().optional(), ends_at: z.string().nullable().optional(), active: z.boolean().optional().default(true), once_per_customer: z.boolean().optional().default(false), campaign_id: z.number().int().nullable().optional() } },
  campaigns: { order: 'id DESC', extra: ", (SELECT count(*)::int FROM orders o WHERE o.campaign=campaigns.slug AND o.status NOT IN ('cancelled','pending_payment')) orders, (SELECT COALESCE(sum(total),0)::float FROM orders o WHERE o.campaign=campaigns.slug AND o.status NOT IN ('cancelled','pending_payment')) revenue, (SELECT count(DISTINCT sid)::int FROM events e WHERE e.campaign=campaigns.slug) visitors", fields: { name: z.string().trim().min(1).max(120), slug: z.string().trim().min(1).max(60), channel: z.string().max(40).optional().default(''), influencer: z.string().max(80).nullable().optional(), budget: z.number().min(0).optional().default(0), commission_pct: z.number().min(0).max(100).optional().default(0), active: z.boolean().optional().default(true) } },
  shipping_zones: { order: 'sort,id', fields: { name_en: z.string().max(80), name_ar: z.string().max(80), countries: z.array(z.string().max(2)).default([]), cities: z.array(z.string().max(60)).default([]), rate: z.number().min(0), free_over: z.number().min(0).nullable().optional(), eta_en: z.string().max(40).optional().default(''), eta_ar: z.string().max(40).optional().default(''), sort: z.number().int().optional().default(0), active: z.boolean().optional().default(true) } },
  concepts: { order: 'id', extra: ', (SELECT count(*)::int FROM votes v WHERE v.concept_id=concepts.id) votes', fields: { title_en: z.string().max(120), title_ar: z.string().max(120), desc_en: z.string().max(1000).optional().default(''), desc_ar: z.string().max(1000).optional().default(''), art: z.object({ type: z.string(), print: z.string().optional() }).optional().default({ type: 'tee' }), color: z.string().max(9).optional().default('#151514'), goal: z.number().int().optional().default(300), active: z.boolean().optional().default(true) } },
};
for (const [name, cfg] of Object.entries(RES)) {
  const schema = z.object(cfg.fields);
  const cols = Object.keys(cfg.fields);
  const val = (b) => cols.map((c) => (b[c] !== null && typeof b[c] === 'object' && !Array.isArray(b[c]) ? JSON.stringify(b[c]) : (b[c] === '' && /_at$/.test(c) ? null : b[c] ?? null)));
  admin.get(`/${name}`, ah(async (req, res) => res.json(await db.all(`SELECT *${cfg.extra || ''} FROM ${name} ORDER BY ${cfg.order}`))));
  admin.post(`/${name}`, ah(async (req, res) => { const b = parse(schema, req.body); res.json(await db.one(`INSERT INTO ${name}(${cols.join(',')}) VALUES(${cols.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`, val(b))); }));
  admin.put(`/${name}/:id`, ah(async (req, res) => { const b = parse(schema, req.body); res.json(await db.one(`UPDATE ${name} SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(',')} WHERE id=$${cols.length + 1} RETURNING *`, [...val(b), req.params.id])); }));
  admin.delete(`/${name}/:id`, ah(async (req, res) => {
    try { await db.q(`DELETE FROM ${name} WHERE id=$1`, [req.params.id]); res.json({ ok: true }); }
    catch (e) { if (e.code === '23503') return bad(res, 'in_use_deactivate_instead', 409); throw e; }
  }));
}

// orders
admin.get('/orders', ah(async (req, res) => {
  const w = []; const v = [];
  if (req.query.status) { v.push(req.query.status); w.push(`status=$${v.length}`); }
  if (req.query.q) { v.push(`%${req.query.q}%`); w.push(`(number ILIKE $${v.length} OR email ILIKE $${v.length} OR name ILIKE $${v.length} OR phone ILIKE $${v.length})`); }
  res.json(await db.all(`SELECT id,number,name,email,phone,total,status,payment_method,payment_status,created_at,jsonb_array_length(items) item_count,address->>'city' city,campaign FROM orders ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT 300`, v));
}));
admin.get('/orders.csv', ah(async (req, res) => {
  const rows = await db.all("SELECT number,created_at,name,email,phone,address->>'city' city,status,payment_method,payment_status,subtotal,discount,shipping,cod_fee,vat,total,cost_total,discount_code,campaign FROM orders ORDER BY id DESC");
  sendCsv(res, 'orders.csv', rows);
}));
admin.get('/orders/:id', ah(async (req, res) => {
  const o = await db.one('SELECT * FROM orders WHERE id=$1', [req.params.id]);
  if (!o) return bad(res, 'not_found', 404);
  o.events = await db.all('SELECT * FROM order_events WHERE order_id=$1 ORDER BY id', [o.id]);
  res.json(o);
}));
admin.post('/orders/:id/status', ah(async (req, res) => {
  const b = parse(z.object({ status: z.enum(['paid', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded']), note: z.string().max(300).optional(), tracking_no: z.string().max(60).optional(), carrier: z.string().max(40).optional() }), req.body);
  const o = await setOrderStatus(parseInt(req.params.id, 10), b.status, b.note || `Set to ${b.status} by admin`, { tracking_no: b.tracking_no, carrier: b.carrier });
  if (o && ['shipped', 'delivered'].includes(b.status)) {
    const en = o.lang === 'en';
    S.sendEmail(o.email, en ? `Order ${o.number}: ${b.status}` : `طلبك ${o.number}: ${b.status === 'shipped' ? 'تم الشحن' : 'تم التسليم'}`, S.emailShell(en ? `Your order is ${b.status}` : (b.status === 'shipped' ? 'طلبك في الطريق' : 'تم تسليم طلبك'), `<p>${o.carrier || ''} ${o.tracking_no || ''}</p><p><a href="${baseUrl(req)}/order/${o.number}?t=${o.access_token}">${en ? 'Track order' : 'تتبّع الطلب'}</a></p>`, o.lang)).catch(() => {});
  }
  res.json(o);
}));

admin.get('/customers', ah(async (req, res) => res.json(await db.all(`SELECT x.*, (SELECT points FROM users u WHERE u.email=x.email) points FROM (SELECT lower(o.email) email, max(o.name) name, max(o.phone) phone, count(*)::int orders, sum(o.total)::float ltv, max(o.created_at) last_order, min(o.created_at) first_order, bool_or(o.user_id IS NOT NULL) has_account
  FROM orders o WHERE o.status NOT IN ('cancelled','pending_payment') GROUP BY lower(o.email)) x
  UNION ALL SELECT u.email, u.name, u.phone, 0, 0, null, null, true, u.points FROM users u WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE lower(o.email)=u.email AND o.status NOT IN ('cancelled','pending_payment'))
  ORDER BY ltv DESC NULLS LAST LIMIT 500`))));
admin.get('/abandoned', ah(async (req, res) => res.json(await db.all(`SELECT id,email,items,subtotal::float,updated_at,reminded_at,lang FROM carts WHERE converted=false AND jsonb_array_length(items)>0 AND updated_at < now()-interval '1 hour' ORDER BY updated_at DESC LIMIT 200`))));
async function sendRecovery(cart, req) {
  const en = cart.lang === 'en';
  const link = `${baseUrl(req)}/?restore=${cart.id}`;
  const st = await S.sendEmail(cart.email, en ? 'You left something behind' : 'تركت شيئاً في سلتك', S.emailShell(en ? 'Your pieces are still waiting' : 'قطعك ما زالت بانتظارك', `<p>${en ? 'We saved your bag. Stock is limited.' : 'حفظنا سلتك، والكميات محدودة.'}</p><p><a style="background:#151514;color:#fff;padding:12px 20px;text-decoration:none" href="${link}">${en ? 'Return to your bag' : 'العودة إلى السلة'}</a></p>`, cart.lang));
  await db.q('UPDATE carts SET reminded_at=now() WHERE id=$1', [cart.id]);
  return st;
}
admin.post('/abandoned/:id/remind', ah(async (req, res) => {
  const c = await db.one('SELECT * FROM carts WHERE id=$1 AND converted=false', [req.params.id]);
  if (!c || !c.email) return bad(res, 'no_email');
  res.json({ status: await sendRecovery(c, req) });
}));
// cron-friendly endpoint (Render Cron Job / any scheduler) — recovers carts idle 2–48h
app.post('/api/cron/abandoned', ah(async (req, res) => {
  if (!process.env.CRON_SECRET || req.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) return bad(res, 'unauthorized', 401);
  const carts = await db.all("SELECT * FROM carts WHERE converted=false AND email IS NOT NULL AND reminded_at IS NULL AND jsonb_array_length(items)>0 AND updated_at BETWEEN now()-interval '48 hours' AND now()-interval '2 hours' LIMIT 100");
  for (const c of carts) await sendRecovery(c, req);
  res.json({ reminded: carts.length });
}));

admin.get('/reviews', ah(async (req, res) => res.json(await db.all('SELECT r.*, p.name_en, p.name_ar FROM reviews r JOIN products p ON p.id=r.product_id ORDER BY r.id DESC LIMIT 300'))));
admin.patch('/reviews/:id', ah(async (req, res) => res.json(await db.one('UPDATE reviews SET approved=$1 WHERE id=$2 RETURNING *', [!!req.body.approved, req.params.id]))));
admin.delete('/reviews/:id', ah(async (req, res) => { await db.q('DELETE FROM reviews WHERE id=$1', [req.params.id]); res.json({ ok: true }); }));
admin.get('/newsletter', ah(async (req, res) => res.json(await db.all('SELECT * FROM newsletter ORDER BY created_at DESC'))));
admin.get('/newsletter.csv', ah(async (req, res) => sendCsv(res, 'subscribers.csv', await db.all('SELECT email,lang,source,created_at FROM newsletter ORDER BY created_at DESC'))));
admin.get('/outbox', ah(async (req, res) => res.json(await db.all('SELECT id,to_email,subject,status,error,created_at FROM outbox ORDER BY id DESC LIMIT 200'))));
admin.get('/settings', ah(async (req, res) => { const s = await db.getSettings(); res.json({ settings: s, integrations: S.integrationStatus(s) }); }));
admin.put('/settings', ah(async (req, res) => {
  const allowed = ['currencies', 'vat_rate', 'vat_number', 'cod', 'bank_transfer', 'points', 'announcement_en', 'announcement_ar', 'low_stock_threshold'];
  for (const k of allowed) if (req.body[k] !== undefined) await db.q('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [k, JSON.stringify(req.body[k])]);
  res.json({ ok: true });
}));
admin.get('/users', ah(async (req, res) => res.json(await db.all('SELECT id,email,name,role,points,created_at FROM users ORDER BY id DESC LIMIT 500'))));
admin.post('/users/:id/points', ah(async (req, res) => {
  const b = parse(z.object({ delta: z.number().int(), reason: z.string().max(80).optional() }), req.body);
  await db.q('UPDATE users SET points=GREATEST(points+$1,0) WHERE id=$2', [b.delta, req.params.id]);
  await db.q('INSERT INTO points_ledger(user_id,delta,reason) VALUES($1,$2,$3)', [req.params.id, b.delta, b.reason || 'admin_adjustment']);
  res.json({ ok: true });
}));
app.use('/api/admin', admin);

function sendCsv(res, name, rows) {
  const cols = rows.length ? Object.keys(rows[0]) : [];
  const cell = (v) => { let s = v == null ? '' : v instanceof Date ? v.toISOString() : String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  res.set('Content-Disposition', `attachment; filename="${name}"`).type('text/csv; charset=utf-8').send('\ufeff' + [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n'));
}

// ---------------- SEO + pages ----------------
app.get('/robots.txt', (req, res) => res.type('text').send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nDisallow: /checkout\nDisallow: /account\nSitemap: ${baseUrl(req)}/sitemap.xml\n`));
app.get('/sitemap.xml', ah(async (req, res) => {
  const b = baseUrl(req);
  const prods = await db.all('SELECT slug, created_at FROM products WHERE active');
  const cols = await db.all('SELECT slug FROM collections WHERE active');
  const urls = ['/', '/shop', '/drops', '/atelier', '/dna', '/vote', '/story', ...cols.map((c) => `/c/${c.slug}`), ...prods.map((p) => `/p/${p.slug}`)];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.map((u) => `<url><loc>${b}${u}</loc><xhtml:link rel="alternate" hreflang="ar" href="${b}${u}${u.includes('?') ? '&' : '?'}lang=ar"/><xhtml:link rel="alternate" hreflang="en" href="${b}${u}${u.includes('?') ? '&' : '?'}lang=en"/></url>`).join('')}</urlset>`);
}));

app.get('/healthz', ah(async (req, res) => { await db.q('SELECT 1'); res.json({ ok: true }); }));

const staticOpts = { maxAge: PROD ? '7d' : 0, setHeaders: (res, p) => { if (/fonts\//.test(p)) res.set('Cache-Control', 'public, max-age=31536000, immutable'); } };
app.use(express.static(path.join(__dirname, 'public'), { ...staticOpts, index: false }));

const SHELL = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
const ADMIN = fs.readFileSync(path.join(__dirname, 'public', 'admin.html'), 'utf8');
const escH = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

app.get('/admin{/*rest}', (req, res) => res.type('html').set('X-Robots-Tag', 'noindex').send(ADMIN));

app.get('/{*any}', ah(async (req, res) => {
  if (req.query.lang) res.cookie('athr_lang', req.lang, { ...cookieOpts, httpOnly: false, maxAge: 31536e6 });
  const ar = req.lang === 'ar';
  const b = baseUrl(req);
  let title = ar ? 'أثر — علامة أزياء وأسلوب حياة من الرياض' : 'ATHR — Fashion & lifestyle house from Riyadh';
  let desc = ar ? 'أثر: ملابس رجالية ونسائية، ستريت وير، إكسسوارات، أحذية، واختراعات أصلية. صُممت في الرياض. شحن سريع داخل المملكة.' : 'ATHR: menswear, womenswear, streetwear, accessories, shoes and original inventions. Designed in Riyadh. Fast shipping across Saudi Arabia.';
  let image = `${b}/art/najd-heavyweight-tee.png?v=editorial`;
  let jsonld = { '@context': 'https://schema.org', '@type': 'Organization', name: 'ATHR', alternateName: 'أثر', url: b, logo: `${b}/brand/logo.svg` };
  let ssr = '';
  let status = 200;
  const m = req.path.match(/^\/p\/([\w-]+)$/);
  const mc = req.path.match(/^\/c\/([\w-]+)$/);
  if (m) {
    const p = await db.one('SELECT p.*, (SELECT COALESCE(sum(stock),0) FROM variants WHERE product_id=p.id) stock, (SELECT round(avg(rating)::numeric,1) FROM reviews WHERE product_id=p.id AND approved) rating, (SELECT count(*) FROM reviews WHERE product_id=p.id AND approved)::int rc FROM products p WHERE slug=$1 AND active', [m[1]]);
    if (p) {
      const name = ar ? p.name_ar : p.name_en;
      title = `${name} — ${ar ? 'أثر' : 'ATHR'}`; desc = (ar ? p.desc_ar : p.desc_en) || desc; image = `${b}/art/${p.slug}.png`;
      jsonld = { '@context': 'https://schema.org', '@type': 'Product', name, description: desc, image: [image], sku: `ATH-${p.id}`, brand: { '@type': 'Brand', name: 'ATHR' },
        offers: { '@type': 'Offer', priceCurrency: 'SAR', price: Number(p.price).toFixed(2), availability: Number(p.stock) > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', url: `${b}/p/${p.slug}` } };
      if (p.rc > 0) jsonld.aggregateRating = { '@type': 'AggregateRating', ratingValue: p.rating, reviewCount: p.rc };
      ssr = `<article><h1>${escH(name)}</h1><p>${escH(desc)}</p><p>SAR ${Number(p.price).toFixed(2)}</p></article>`;
    } else status = 404;
  } else if (mc) {
    const c = await db.one('SELECT * FROM collections WHERE slug=$1 AND active', [mc[1]]);
    if (c) { title = `${ar ? c.name_ar : c.name_en} — ${ar ? 'أثر' : 'ATHR'}`; desc = (ar ? c.desc_ar : c.desc_en) || desc; ssr = `<h1>${escH(ar ? c.name_ar : c.name_en)}</h1><p>${escH(desc)}</p>`; } else status = 404;
  }
  const canonical = `${b}${req.path}`;
  const head = `<title>${escH(title)}</title><meta name="description" content="${escH(desc)}"><link rel="canonical" href="${canonical}">
<link rel="alternate" hreflang="ar" href="${canonical}?lang=ar"><link rel="alternate" hreflang="en" href="${canonical}?lang=en"><link rel="alternate" hreflang="x-default" href="${canonical}">
<meta property="og:type" content="${m ? 'product' : 'website'}"><meta property="og:site_name" content="ATHR"><meta property="og:title" content="${escH(title)}"><meta property="og:description" content="${escH(desc)}"><meta property="og:image" content="${image}"><meta property="og:url" content="${canonical}"><meta property="og:locale" content="${ar ? 'ar_SA' : 'en_US'}">
<meta name="twitter:card" content="summary_large_image"><script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>`;
  const html = SHELL.replace('<html lang="ar" dir="rtl">', `<html lang="${req.lang}" dir="${ar ? 'rtl' : 'ltr'}">`).replace('<!--HEAD-->', head).replace('<!--SSR-->', ssr);
  res.status(status).type('html').set('Cache-Control', 'no-cache').send(html);
}));

// errors
app.use((err, req, res, next) => {
  if (err.message === 'validation') return bad(res, 'validation', 400, { issues: err.issues });
  if (err.status && err.status < 500) return bad(res, err.message, err.status, err.extra || {});
  if (err instanceof multer.MulterError) return bad(res, err.code.toLowerCase(), 400);
  console.error(err);
  bad(res, 'server_error', 500);
});

// housekeeping: release stock held by unpaid online orders after 60 minutes
async function housekeeping() {
  try {
    const stale = await db.all("SELECT id FROM orders WHERE status='pending_payment' AND payment_method IN ('moyasar','tap','hyperpay') AND payment_status<>'paid' AND created_at < now()-interval '60 minutes'");
    for (const o of stale) await cancelOrder(o.id, 'Payment not completed within 60 minutes — stock released');
    await db.q('DELETE FROM sessions WHERE expires_at < now()');
  } catch (e) { console.error('housekeeping', e.message); }
}

async function ensureAdmin() {
  const email = (process.env.ADMIN_EMAIL || 'admin@athr.local').toLowerCase();
  const existing = await db.one('SELECT id FROM users WHERE email=$1', [email]);
  if (existing) {
    await db.q("UPDATE users SET role='admin' WHERE id=$1", [existing.id]);
    // ADMIN_PASSWORD in the environment is the source of truth: changing it on Render resets the admin password.
    if (process.env.ADMIN_PASSWORD) await db.q('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(process.env.ADMIN_PASSWORD, 11), existing.id]);
    return;
  }
  const pw = process.env.ADMIN_PASSWORD || token(12);
  const u = await db.one("INSERT INTO users(email,password_hash,name,role) VALUES($1,$2,'Admin','admin') RETURNING id", [email, await bcrypt.hash(pw, 11)]);
  await ensureReferral(u.id);
  if (!process.env.ADMIN_PASSWORD) console.log(`\n[ATHR] Admin created: ${email} / ${pw}\n`);
}

(async () => {
  await db.migrate();
  await ensureAdmin();
  setInterval(housekeeping, 5 * 60e3); housekeeping();
  app.listen(PORT, () => console.log(`ATHR running on :${PORT}`));
})().catch((e) => { console.error(e); process.exit(1); });
