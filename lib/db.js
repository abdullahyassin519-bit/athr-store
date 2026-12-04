const { Pool } = require('pg');

const connectionString = process.env.DATABASE_URL || 'postgres://postgres@localhost:5432/athr?host=/tmp';
const pool = new Pool({
  connectionString,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  max: 10,
});

const q = (text, params) => pool.query(text, params);
const one = async (text, params) => (await pool.query(text, params)).rows[0] || null;
const all = async (text, params) => (await pool.query(text, params)).rows;

async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await fn(client);
    await client.query('COMMIT');
    return r;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, name TEXT, phone TEXT,
  role TEXT NOT NULL DEFAULT 'customer', points INT NOT NULL DEFAULT 0, referral_code TEXT UNIQUE, referred_by INT,
  style_dna JSONB, lang TEXT DEFAULT 'ar', marketing_opt_in BOOLEAN DEFAULT false, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL);
CREATE TABLE IF NOT EXISTS addresses (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, name TEXT, phone TEXT,
  country TEXT DEFAULT 'SA', city TEXT, district TEXT, street TEXT, postal TEXT, national_address TEXT, is_default BOOLEAN DEFAULT false);
CREATE TABLE IF NOT EXISTS categories (id SERIAL PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name_en TEXT NOT NULL, name_ar TEXT NOT NULL, sort INT DEFAULT 0, active BOOLEAN DEFAULT true);
CREATE TABLE IF NOT EXISTS collections (id SERIAL PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name_en TEXT NOT NULL, name_ar TEXT NOT NULL,
  desc_en TEXT, desc_ar TEXT, is_drop BOOLEAN DEFAULT false, drop_at TIMESTAMPTZ, color TEXT DEFAULT '#151514', active BOOLEAN DEFAULT true,
  is_landing BOOLEAN DEFAULT false, sort INT DEFAULT 0);
CREATE TABLE IF NOT EXISTS products (id SERIAL PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name_en TEXT NOT NULL, name_ar TEXT NOT NULL,
  desc_en TEXT, desc_ar TEXT, story_en TEXT, story_ar TEXT, materials_en TEXT, materials_ar TEXT,
  category_id INT REFERENCES categories(id), price NUMERIC(10,2) NOT NULL, compare_price NUMERIC(10,2), cost NUMERIC(10,2) DEFAULT 0,
  art JSONB DEFAULT '{}', tags TEXT[] DEFAULT '{}', gender TEXT DEFAULT 'unisex', customizable BOOLEAN DEFAULT false,
  edition_size INT, editions_sold INT DEFAULT 0, active BOOLEAN DEFAULT true, featured BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS product_collections (product_id INT REFERENCES products(id) ON DELETE CASCADE, collection_id INT REFERENCES collections(id) ON DELETE CASCADE, PRIMARY KEY(product_id, collection_id));
CREATE TABLE IF NOT EXISTS variants (id SERIAL PRIMARY KEY, product_id INT REFERENCES products(id) ON DELETE CASCADE, sku TEXT UNIQUE,
  size TEXT, color_en TEXT, color_ar TEXT, color_hex TEXT, stock INT NOT NULL DEFAULT 0, price_delta NUMERIC(10,2) DEFAULT 0);
CREATE TABLE IF NOT EXISTS images (id SERIAL PRIMARY KEY, product_id INT REFERENCES products(id) ON DELETE CASCADE, color_hex TEXT,
  mime TEXT, data BYTEA, width INT, height INT, sort INT DEFAULT 0, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS reviews (id SERIAL PRIMARY KEY, product_id INT REFERENCES products(id) ON DELETE CASCADE, user_id INT REFERENCES users(id) ON DELETE SET NULL,
  author TEXT, rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5), title TEXT, body TEXT, verified BOOLEAN DEFAULT false, approved BOOLEAN DEFAULT true, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS wishlist (user_id INT REFERENCES users(id) ON DELETE CASCADE, product_id INT REFERENCES products(id) ON DELETE CASCADE, created_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(user_id, product_id));
CREATE TABLE IF NOT EXISTS carts (id TEXT PRIMARY KEY, user_id INT, email TEXT, items JSONB DEFAULT '[]', subtotal NUMERIC(10,2) DEFAULT 0,
  lang TEXT DEFAULT 'ar', updated_at TIMESTAMPTZ DEFAULT now(), reminded_at TIMESTAMPTZ, converted BOOLEAN DEFAULT false);
CREATE TABLE IF NOT EXISTS campaigns (id SERIAL PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, channel TEXT, influencer TEXT,
  budget NUMERIC(10,2) DEFAULT 0, commission_pct NUMERIC(5,2) DEFAULT 0, active BOOLEAN DEFAULT true, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS discounts (id SERIAL PRIMARY KEY, code TEXT UNIQUE NOT NULL, type TEXT NOT NULL DEFAULT 'percent', value NUMERIC(10,2) NOT NULL DEFAULT 0,
  min_subtotal NUMERIC(10,2) DEFAULT 0, max_uses INT, used INT DEFAULT 0, starts_at TIMESTAMPTZ, ends_at TIMESTAMPTZ, active BOOLEAN DEFAULT true,
  once_per_customer BOOLEAN DEFAULT false, campaign_id INT REFERENCES campaigns(id) ON DELETE SET NULL, owner_user_id INT, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS shipping_zones (id SERIAL PRIMARY KEY, name_en TEXT, name_ar TEXT, countries TEXT[] DEFAULT '{}', cities TEXT[] DEFAULT '{}',
  rate NUMERIC(10,2) NOT NULL DEFAULT 0, free_over NUMERIC(10,2), eta_en TEXT, eta_ar TEXT, sort INT DEFAULT 0, active BOOLEAN DEFAULT true);
CREATE TABLE IF NOT EXISTS orders (id SERIAL PRIMARY KEY, number TEXT UNIQUE NOT NULL, user_id INT REFERENCES users(id) ON DELETE SET NULL,
  email TEXT NOT NULL, phone TEXT, name TEXT, address JSONB, items JSONB NOT NULL, subtotal NUMERIC(10,2), discount NUMERIC(10,2) DEFAULT 0,
  points_used INT DEFAULT 0, shipping NUMERIC(10,2) DEFAULT 0, cod_fee NUMERIC(10,2) DEFAULT 0, vat NUMERIC(10,2), total NUMERIC(10,2), cost_total NUMERIC(10,2) DEFAULT 0,
  currency TEXT DEFAULT 'SAR', status TEXT NOT NULL DEFAULT 'pending_payment', payment_method TEXT, payment_status TEXT DEFAULT 'unpaid',
  payment_ref TEXT, discount_code TEXT, campaign TEXT, utm JSONB, tracking_no TEXT, carrier TEXT, notes TEXT, lang TEXT DEFAULT 'ar',
  access_token TEXT, points_awarded BOOLEAN DEFAULT false, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS order_events (id SERIAL PRIMARY KEY, order_id INT REFERENCES orders(id) ON DELETE CASCADE, status TEXT, note TEXT, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS events (id BIGSERIAL PRIMARY KEY, type TEXT NOT NULL, product_id INT, sid TEXT, user_id INT, source TEXT, campaign TEXT,
  value NUMERIC(10,2), meta JSONB, created_at TIMESTAMPTZ DEFAULT now());
CREATE INDEX IF NOT EXISTS events_type_time ON events(type, created_at);
CREATE TABLE IF NOT EXISTS newsletter (email TEXT PRIMARY KEY, lang TEXT, source TEXT, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS drop_waitlist (email TEXT, collection_id INT REFERENCES collections(id) ON DELETE CASCADE, created_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(email, collection_id));
CREATE TABLE IF NOT EXISTS concepts (id SERIAL PRIMARY KEY, title_en TEXT, title_ar TEXT, desc_en TEXT, desc_ar TEXT, art JSONB, color TEXT, goal INT DEFAULT 300, active BOOLEAN DEFAULT true, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS votes (concept_id INT REFERENCES concepts(id) ON DELETE CASCADE, user_id INT REFERENCES users(id) ON DELETE CASCADE, created_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(concept_id, user_id));
CREATE TABLE IF NOT EXISTS points_ledger (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, delta INT, reason TEXT, order_id INT, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value JSONB);
CREATE TABLE IF NOT EXISTS outbox (id SERIAL PRIMARY KEY, to_email TEXT, subject TEXT, body TEXT, status TEXT, error TEXT, created_at TIMESTAMPTZ DEFAULT now());
`;

const DEFAULT_SETTINGS = {
  currencies: { SAR: 1, USD: 0.2666, AED: 0.9793, KWD: 0.0819, EUR: 0.2460, GBP: 0.2100 },
  vat_rate: 0.15,
  vat_number: '',
  cod: { enabled: true, fee: 15, max_total: 3000 },
  bank_transfer: { enabled: true, bank: '', iban: '', beneficiary: '' },
  points: { earn_per_sar: 1, redeem_value: 0.1, referral_bonus: 200, referee_pct: 10 },
  announcement_en: 'Free shipping in Saudi Arabia on orders over SAR 400',
  announcement_ar: 'شحن مجاني داخل المملكة للطلبات فوق 400 ريال',
  low_stock_threshold: 5,
};

// ---------- Seed data ----------
const C = {
  ink: ['#151514', 'Ink', 'حبر'], bone: ['#EFEAE0', 'Bone', 'عاجي'], dune: ['#CDB48C', 'Dune', 'كثيب'], clay: ['#A4462A', 'Clay', 'طين'],
  palm: ['#2F3B2E', 'Palm', 'نخيلي'], stone: ['#8C877C', 'Stone', 'حجري'], night: ['#1E2533', 'Night', 'ليلي'], sand: ['#E2D3B5', 'Sand', 'رملي'],
  olive: ['#5C5B3A', 'Olive', 'زيتي'], white: ['#F6F4EF', 'Chalk', 'طباشيري'], rust: ['#7A3B1F', 'Rust', 'صدئي'], silver: ['#C9C7C1', 'Silver', 'فضي'], gold: ['#C9A25E', 'Gold', 'ذهبي'],
};
const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const P = (o) => o;
const SEED_PRODUCTS = [
  P({ slug: 'najd-heavyweight-tee', en: 'Najd Heavyweight Tee', ar: 'تيشيرت نجد الثقيل', cat: 'tops', price: 189, cost: 52, art: { type: 'tee', print: 'arch' }, colors: ['ink', 'bone', 'clay'], sizes: SIZES, tags: ['minimal', 'street', 'everyday', 'neutral'], gender: 'unisex', featured: true, cols: ['foundation'], customizable: true,
    den: '300 GSM combed cotton tee with a boxy, dropped-shoulder fit. The Najdi arch is printed in water-based ink on the chest.', dar: 'تيشيرت قطن ممشط بوزن 300 جرام، قصة مربعة وأكتاف منخفضة. القوس النجدي مطبوع بحبر مائي على الصدر.',
    sen: 'Drawn from the mud-brick doorways of old Diriyah. We redrew the arch a hundred times until it felt like it was drawn by hand.', sar: 'مستوحى من أبواب الطين في الدرعية القديمة. أعدنا رسم القوس مئة مرة حتى بدا كأنه مرسوم باليد.' }),
  P({ slug: 'dune-line-hoodie', en: 'Dune Line Hoodie', ar: 'هودي خطوط الكثبان', cat: 'tops', price: 349, compare: 399, cost: 98, art: { type: 'hoodie', print: 'dune' }, colors: ['sand', 'ink', 'palm'], sizes: SIZES, tags: ['street', 'cozy', 'neutral', 'oversized'], featured: true, cols: ['foundation', 'winter-in-riyadh'], customizable: true,
    den: '480 GSM brushed fleece hoodie with a double-layer hood and a tonal dune embroidery.', dar: 'هودي فليس مصقول بوزن 480 جرام، قبعة مزدوجة وتطريز كثبان بلون القماش.',
    sen: 'The lines follow the wind ripples of the Empty Quarter, traced from photographs taken at dawn.', sar: 'الخطوط تتبع تموّجات الرياح في الربع الخالي، منقولة من صور التقطناها عند الفجر.' }),
  P({ slug: 'diriyah-overshirt', en: 'Diriyah Overshirt Jacket', ar: 'جاكيت الدرعية', cat: 'outerwear', price: 549, cost: 165, art: { type: 'jacket', print: 'none' }, colors: ['olive', 'ink', 'dune'], sizes: SIZES.slice(1), tags: ['minimal', 'smart', 'neutral', 'layering'], gender: 'men', featured: true, cols: ['foundation', 'winter-in-riyadh'],
    den: 'Cotton-twill overshirt with horn-effect buttons and a hidden phone pocket. Wear it open over a tee.', dar: 'جاكيت قطني بنسيج تويل وأزرار بلمسة القرن وجيب مخفي للجوال. يُلبس مفتوحاً فوق التيشيرت.',
    sen: 'Built for Riyadh evenings in December, when the air finally turns.', sar: 'صُمم لأمسيات الرياض في ديسمبر حين يتبدل الهواء أخيراً.' }),
  P({ slug: 'wadi-wide-trouser', en: 'Wadi Wide Trouser', ar: 'بنطال وادي الواسع', cat: 'bottoms', price: 329, cost: 86, art: { type: 'pants' }, colors: ['stone', 'ink', 'bone'], sizes: SIZES, tags: ['minimal', 'smart', 'neutral', 'relaxed'], cols: ['foundation'],
    den: 'Pleated wide-leg trouser in a fluid crepe that moves when you walk.', dar: 'بنطال واسع بثنيات من قماش كريب انسيابي يتحرك مع خطوتك.', sen: 'Proportions borrowed from the thobe — space for air.', sar: 'نِسب مستعارة من الثوب — مساحة للهواء.' }),
  P({ slug: 'sadu-band-scarf', en: 'Sadu Band Scarf', ar: 'وشاح سدو', cat: 'accessories', price: 229, cost: 48, art: { type: 'scarf', accent: '#A4462A' }, colors: ['bone', 'ink'], sizes: ['One size'], tags: ['heritage', 'statement', 'gift'], gender: 'women', featured: true, cols: ['heritage-code'],
    den: 'Fine merino-blend scarf with a woven Sadu band at each end.', dar: 'وشاح ناعم من مزيج الميرينو مع شريط سدو منسوج على الطرفين.', sen: 'The triangles are a Bedouin weaving motif — we worked with a weaver in Hail to scale it down.', sar: 'المثلثات من زخارف نسيج السدو البدوي — عملنا مع حائكة في حائل لتصغيرها.' }),
  P({ slug: 'atelier-cap', en: 'Atelier Six-Panel Cap', ar: 'كاب الأتيليه', cat: 'accessories', price: 139, cost: 28, art: { type: 'cap', print: 'mono' }, colors: ['ink', 'dune', 'palm'], sizes: ['One size'], tags: ['street', 'everyday', 'gift'], cols: ['foundation'], customizable: true,
    den: 'Washed cotton six-panel cap with a brass adjuster and embroidered wordmark.', dar: 'كاب قطني مغسول بستة ألواح وإبزيم نحاسي وشعار مطرز.', sen: 'The cap that started the brand — first sewn as a sample for friends.', sar: 'الكاب الذي بدأت به العلامة — خِيط أول مرة كعيّنة للأصدقاء.' }),
  P({ slug: 'souq-tote', en: 'Souq Canvas Tote', ar: 'حقيبة السوق', cat: 'accessories', price: 119, cost: 24, art: { type: 'tote', print: 'script' }, colors: ['bone', 'ink'], sizes: ['One size'], tags: ['everyday', 'gift', 'minimal'], cols: ['foundation'], customizable: true,
    den: '16 oz canvas tote with an inner zip pocket. Holds a laptop and a day.', dar: 'حقيبة كانفاس 16 أونصة بجيب داخلي بسحاب. تتسع للابتوب ويومٍ كامل.', sen: 'For Thursday nights at Al-Zal market.', sar: 'لليالي الخميس في سوق الزل.' }),
  P({ slug: 'trace-runner', en: 'Trace Runner Sneaker', ar: 'حذاء ترِيس رانر', cat: 'shoes', price: 689, cost: 230, art: { type: 'sneaker', soleColor: '#F4F1EA' }, colors: ['bone', 'ink', 'clay'], sizes: ['39', '40', '41', '42', '43', '44', '45'], tags: ['street', 'statement', 'everyday'], featured: true, cols: ['foundation'],
    den: 'Suede and mesh runner on a recycled-rubber sole. The heel carries a raised dune ripple.', dar: 'حذاء جري من الشمواه والشبك بنعل مطاطي معاد تدويره. الكعب يحمل تموّج كثيب بارز.', sen: 'Every pair leaves the same footprint in sand: our logo.', sar: 'كل زوج يترك الأثر نفسه في الرمل: شعارنا.' }),
  P({ slug: 'qahwa-flask', en: 'Qahwa Thermal Flask', ar: 'دلّة قهوة حرارية', cat: 'lifestyle', price: 259, cost: 61, art: { type: 'flask', print: 'grid', accent: '#A4462A' }, colors: ['ink', 'bone', 'gold'], sizes: ['750 ml'], tags: ['innovation', 'gift', 'heritage'], featured: true, cols: ['inventions', 'heritage-code'],
    den: 'Our first invention: a double-wall flask with a pour spout shaped like a dallah beak. Keeps qahwa hot for 12 hours.', dar: 'اختراعنا الأول: ترمس بجدار مزدوج وفوهة صبّ على شكل منقار الدلّة. يحفظ القهوة حارة 12 ساعة.',
    sen: 'Sketched on a napkin on a desert trip, prototyped 14 times. The spout pours without dripping — that took 9 of those prototypes.', sar: 'رُسم على منديل في رحلة برّ، وصنعنا منه 14 نموذجاً أولياً. الفوهة تصب بلا تنقيط — وهذا وحده أخذ 9 نماذج.' }),
  P({ slug: 'oud-noir-50', en: 'Oud Noir — 50 ml', ar: 'عود نوار — 50 مل', cat: 'lifestyle', price: 420, cost: 95, art: { type: 'bottle', print: 'mono' }, colors: ['ink', 'gold'], sizes: ['50 ml'], tags: ['statement', 'gift', 'heritage'], cols: ['heritage-code'],
    den: 'Eau de parfum: Cambodian oud, saffron and dry cedar. Long-lasting, made for evenings.', dar: 'ماء عطر: عود كمبودي وزعفران وأرز جاف. ثابت، مصنوع للمساء.', sen: 'Blended with a Taif perfumer over two summers.', sar: 'مزجناه مع عطّار في الطائف على مدى صيفين.' }),
  P({ slug: 'mirage-ring', en: 'Mirage Signet Ring', ar: 'خاتم السراب', cat: 'accessories', price: 299, cost: 70, art: { type: 'ring' }, colors: ['silver', 'gold'], sizes: ['S', 'M', 'L'], tags: ['minimal', 'statement', 'gift'], cols: ['heritage-code'],
    den: 'Solid 925 silver signet with a brushed face. Engravable at the Atelier.', dar: 'خاتم فضة 925 صلب بوجه مصقول. قابل للنقش في الأتيليه.', sen: 'Shaped like heat haze over the road to Al-Ula.', sar: 'مشكّل مثل سراب الحر على طريق العلا.' }),
  P({ slug: 'majlis-knit', en: 'Majlis Knit Sweater', ar: 'كنزة المجلس', cat: 'tops', price: 379, cost: 102, art: { type: 'hoodie', print: 'grid' }, colors: ['bone', 'rust', 'night'], sizes: SIZES, tags: ['cozy', 'heritage', 'layering'], gender: 'women', cols: ['winter-in-riyadh', 'heritage-code'],
    den: 'Relaxed hooded knit with a Sadu jacquard across the chest.', dar: 'كنزة محبوكة مريحة بقبعة وزخرفة سدو جاكار على الصدر.', sen: 'For long nights in the majlis.', sar: 'لليالي المجلس الطويلة.' }),
  P({ slug: 'edition-01-tee', en: 'Edition 01 — Numbered Tee', ar: 'الإصدار 01 — تيشيرت مرقّم', cat: 'tops', price: 260, cost: 60, art: { type: 'tee', print: 'number', backPrint: 'script' }, colors: ['white'], sizes: SIZES, tags: ['limited', 'street', 'statement'], featured: true, cols: ['drop-01'], edition: 150,
    den: 'Limited to 150 pieces. Each tee is numbered on the inner label and on your order.', dar: 'محدود بـ 150 قطعة. كل تيشيرت مرقّم على الملصق الداخلي وفي طلبك.', sen: 'The first drop. When it is gone, it is gone.', sar: 'الإصدار الأول. حين ينفد، لن يعود.' }),
  P({ slug: 'edition-01-hoodie', en: 'Edition 01 — Clay Hoodie', ar: 'الإصدار 01 — هودي طيني', cat: 'tops', price: 420, cost: 110, art: { type: 'hoodie', print: 'arch' }, colors: ['clay'], sizes: SIZES, tags: ['limited', 'street', 'statement', 'oversized'], cols: ['drop-01'], edition: 80,
    den: '80 pieces, garment-dyed in clay. Numbered.', dar: '80 قطعة، مصبوغة بلون الطين بعد الخياطة. مرقّمة.', sen: 'Dyed to match the walls of Ushaiqer.', sar: 'مصبوغ ليطابق جدران أشيقر.' }),
  P({ slug: 'noor-shirt', en: 'Noor Linen Shirt', ar: 'قميص نور الكتان', cat: 'tops', price: 299, cost: 79, art: { type: 'jacket', print: 'none' }, colors: ['white', 'sand', 'stone'], sizes: SIZES, tags: ['minimal', 'smart', 'summer', 'neutral'], gender: 'women', cols: ['foundation'],
    den: 'Washed European linen shirt with a soft collar.', dar: 'قميص كتان أوروبي مغسول بياقة ناعمة.', sen: 'Light enough for August in Jeddah.', sar: 'خفيف بما يكفي لأغسطس في جدة.' }),
  P({ slug: 'riyadh-cargo', en: 'Riyadh Utility Cargo', ar: 'كارجو الرياض', cat: 'bottoms', price: 359, cost: 92, art: { type: 'pants' }, colors: ['olive', 'ink', 'dune'], sizes: SIZES, tags: ['street', 'relaxed', 'everyday'], gender: 'men', cols: ['foundation'],
    den: 'Ripstop cargo with articulated knees and six pockets.', dar: 'كارجو ريب ستوب بركب مفصلية وستة جيوب.', sen: 'Tested on weekend camping trips to Thumamah.', sar: 'جُرّب في رحلات التخييم في الثمامة.' }),
  P({ slug: 'falcon-sling', en: 'Falcon Sling Bag', ar: 'حقيبة الصقر', cat: 'accessories', price: 279, cost: 66, art: { type: 'tote', print: 'mono' }, colors: ['ink', 'olive'], sizes: ['One size'], tags: ['street', 'everyday'], cols: ['inventions'],
    den: 'Water-resistant sling with a magnetic quick-release buckle we designed in-house.', dar: 'حقيبة كتف مقاومة للماء مع إبزيم مغناطيسي سريع الفك صممناه داخلياً.', sen: 'The buckle opens with one hand — like releasing a falcon.', sar: 'الإبزيم يُفتح بيد واحدة — كإطلاق الصقر.' }),
  P({ slug: 'desert-runner-w', en: 'Dune Glide Sneaker', ar: 'حذاء ديون جلايد', cat: 'shoes', price: 619, cost: 205, art: { type: 'sneaker', soleColor: '#EFEAE0' }, colors: ['sand', 'white'], sizes: ['36', '37', '38', '39', '40', '41'], tags: ['minimal', 'everyday', 'neutral'], gender: 'women', cols: ['foundation'],
    den: 'Low-profile leather sneaker with a cushioned cork footbed.', dar: 'حذاء جلد منخفض بقاعدة فلّين مبطّنة.', sen: 'Made to walk the whole of Boulevard in one night.', sar: 'مصنوع لتمشي البوليفارد كاملاً في ليلة.' }),
];

async function migrate() {
  await q(SCHEMA);
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    await q('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT (key) DO NOTHING', [k, JSON.stringify(v)]);
  }
  const has = await one('SELECT count(*)::int n FROM products');
  if (has.n === 0 && process.env.SEED !== 'false') await seed();
}

async function seed() {
  const cats = [['tops', 'Tops', 'القطع العلوية'], ['outerwear', 'Outerwear', 'الجاكيتات'], ['bottoms', 'Bottoms', 'البناطيل'], ['shoes', 'Shoes', 'الأحذية'], ['accessories', 'Accessories', 'الإكسسوارات'], ['lifestyle', 'Lifestyle & Inventions', 'أسلوب حياة واختراعات']];
  const catId = {};
  for (const [i, [slug, en, ar]] of cats.entries()) catId[slug] = (await one('INSERT INTO categories(slug,name_en,name_ar,sort) VALUES($1,$2,$3,$4) RETURNING id', [slug, en, ar, i])).id;
  const dropAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 9);
  const cols = [
    ['foundation', 'The Foundation', 'الأساس', 'Permanent pieces. Built to be worn for years.', 'قطع دائمة، مصنوعة لتُلبس لسنوات.', false, null, '#151514', 0],
    ['winter-in-riyadh', 'Winter in Riyadh', 'شتاء الرياض', 'Layers for desert nights.', 'طبقات لليالي الصحراء.', false, null, '#2F3B2E', 1],
    ['heritage-code', 'Heritage Code', 'شيفرة التراث', 'Sadu, arches and oud — rewritten.', 'السدو والأقواس والعود — بلغة جديدة.', false, null, '#A4462A', 2],
    ['inventions', 'ATHR Lab', 'مختبر أثر', 'Objects we designed and invented ourselves.', 'أدوات صممناها واخترعناها بأنفسنا.', false, null, '#1E2533', 3],
    ['drop-01', 'Drop 01 — First Trace', 'الإصدار 01 — الأثر الأول', 'Numbered pieces. One release. No restock.', 'قطع مرقّمة. إصدار واحد. بلا إعادة.', true, dropAt, '#A4462A', 4],
  ];
  const colId = {};
  for (const c of cols) colId[c[0]] = (await one('INSERT INTO collections(slug,name_en,name_ar,desc_en,desc_ar,is_drop,drop_at,color,sort,is_landing) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,true) RETURNING id', c)).id;
  let n = 0;
  for (const p of SEED_PRODUCTS) {
    n++;
    const row = await one(`INSERT INTO products(slug,name_en,name_ar,desc_en,desc_ar,story_en,story_ar,materials_en,materials_ar,category_id,price,compare_price,cost,art,tags,gender,customizable,edition_size,featured,created_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19, now() - ($20 || ' days')::interval) RETURNING id`,
    [p.slug, p.en, p.ar, p.den, p.dar, p.sen, p.sar, 'Designed in Riyadh. Care: cold wash, hang dry.', 'صُمم في الرياض. العناية: غسيل بارد وتجفيف بالتعليق.', catId[p.cat], p.price, p.compare || null, p.cost, JSON.stringify(p.art), p.tags, p.gender || 'unisex', !!p.customizable, p.edition || null, !!p.featured, String(SEED_PRODUCTS.length - n)]);
    for (const c of p.cols) await q('INSERT INTO product_collections VALUES($1,$2)', [row.id, colId[c]]);
    for (const ck of p.colors) {
      const [hex, cen, car] = C[ck];
      for (const s of p.sizes) {
        const stock = p.edition ? Math.floor(p.edition / p.sizes.length) : [8, 14, 22, 18, 3, 11, 0, 16, 25][(p.sizes.indexOf(s) * 3 + p.colors.indexOf(ck) * 5 + n) % 9];
        await q('INSERT INTO variants(product_id,sku,size,color_en,color_ar,color_hex,stock) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [row.id, `ATH-${String(row.id).padStart(3, '0')}-${ck.slice(0, 3).toUpperCase()}-${s.replace(/\s+/g, '')}`, s, cen, car, hex, stock]);
      }
    }
  }
  const zones = [
    ['Riyadh', 'الرياض', ['SA'], ['riyadh', 'الرياض'], 19, 400, '1–2 days', '1–2 يوم', 0],
    ['Saudi Arabia', 'المملكة العربية السعودية', ['SA'], [], 29, 400, '2–5 days', '2–5 أيام', 1],
    ['GCC', 'دول الخليج', ['AE', 'KW', 'BH', 'QA', 'OM'], [], 69, 900, '4–7 days', '4–7 أيام', 2],
    ['International', 'دولي', ['*'], [], 149, 1500, '7–14 days', '7–14 يوم', 3],
  ];
  for (const z of zones) await q('INSERT INTO shipping_zones(name_en,name_ar,countries,cities,rate,free_over,eta_en,eta_ar,sort) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)', z);
  const camp = await one("INSERT INTO campaigns(name,slug,channel,influencer,budget,commission_pct) VALUES('Launch — Instagram','launch-ig','instagram',null,5000,0) RETURNING id");
  await q("INSERT INTO campaigns(name,slug,channel,influencer,budget,commission_pct) VALUES('Creator — sample partner','creator-sample','instagram','@partner_handle',0,10)");
  await q("INSERT INTO discounts(code,type,value,min_subtotal,campaign_id) VALUES('WELCOME10','percent',10,0,$1)", [camp.id]);
  await q("INSERT INTO discounts(code,type,value,min_subtotal) VALUES('FREESHIP','free_shipping',0,150)");
  const concepts = [
    ['The Majlis Coat', 'معطف المجلس', 'A long wool coat cut like a bisht, with modern pockets.', 'معطف صوف طويل بقصّة البشت وجيوب عصرية.', { type: 'jacket', print: 'none' }, '#3B2A1E'],
    ['Palm Frond Sandal', 'صندل سعف النخيل', 'A slide with a woven palm-texture strap.', 'صندل بحزام منسوج بملمس سعف النخيل.', { type: 'sneaker' }, '#CDB48C'],
    ['Najm Night Hoodie', 'هودي نجم الليل', 'Reflective star map of the Riyadh sky, 1 Jan 2027.', 'خريطة نجوم عاكسة لسماء الرياض، 1 يناير 2027.', { type: 'hoodie', print: 'dune' }, '#1E2533'],
  ];
  for (const c of concepts) await q('INSERT INTO concepts(title_en,title_ar,desc_en,desc_ar,art,color) VALUES($1,$2,$3,$4,$5,$6)', [c[0], c[1], c[2], c[3], JSON.stringify(c[4]), c[5]]);
}

async function getSettings() {
  const rows = await all('SELECT key, value FROM settings');
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows) s[r.key] = r.value;
  return s;
}

module.exports = { pool, q, one, all, tx, migrate, getSettings, DEFAULT_SETTINGS };
