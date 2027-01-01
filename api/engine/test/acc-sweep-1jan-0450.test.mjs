// Leak fix from the 1 Jan 2027 04:5x D1 sweep (sprint run): 12 hourly queries not covered by the 02:5x and 04:0x
// sweeps, ranked with the real worker over that hour's real feed rows. "laptop" was the leak: its top feed result
// was "Tucano IDEA Notebook 13"/14" and MacBook Pro 14" Messen" (£22.56) — a messenger BAG whose telling word the
// feed cut off mid-word — with "Kensington FLYLIGHT USB NOTEBOOK" (a clip-on light, £8.14) 4th and two Manhattan
// charging cabinets (£946.37, £1,238.99) 6th and 7th, above every real Chromebook; "nintendo switch game" ranked
// the "Nintendo Switch 2 Piranha Kamera Camera" (£61.99) 8th. The name rules can't see a word the feed cut away,
// but every one of those rows was filed by the shop under a category whose leaf names its kind ("Laptops > Cases &
// Covers", "Laptops > Laptop Accessories", "Portable Device Management Carts & Cabinets", "Console Accessories >
// Game Accessories"), so the leaf now counts as the shop's word for what the row is (CAT_KINDS, worker.js), with
// the kind words a shopper could type to mean it keeping those rows real ("laptop case", "monitor arm").
// Still leaking after this fix, noted for a later run: three StarTech privacy screens whose names the feed cuts
// before "Privacy" ("… M1 M2 M3 M4 M5 Magnetic Laptop…", leaf just "Peripherals" — nothing to judge by).
// The rest of the sweep was clean: umbrella (8 real Fultons first), trainers, toaster (Zebra "0 TOASTER" cradles
// already down), monitor, watch (Renata batteries already down), power bank, printer ink (InkLab refills lead),
// kids headphones, phone case (the Cases & Covers leaf stays real — "case" was typed), cordless drill.
// In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
// Real rows from the 1 Jan 04:5x pull of the IT-Supplies (UK) feed (name, brand, cat, price).
const rows = [
  // The "laptop" leaks: a bag, a light and a cart, each named past the feed's cut, each filed under a telling leaf.
  ['Tucano IDEA Notebook 13"/14" and MacBook Pro 14" Messen', 'Tucano', 'Default Category>Laptops>Cases & Covers>PCHub Root>Laptops>Cases & Covers', 22.56],
  ['Kensington FLYLIGHT USB NOTEBOOK', 'Kensington', 'Default Category>Laptops>Laptop Accessories>PCHub Root>Laptops>Laptop Accessories', 8.14],
  ['Manhattan iPad to 13". MacBook Air to 15" & Chromebook…', 'Manhattan', 'Default Category>Power Conditioning>Batteries & Accessories>Portable Device Management Carts & Cabinets>PCHub Root>Power', 946.37],
  // …and the real laptops that should outrank them.
  ['HP EliteBook 6 G2i 14 inch Notebook AI PC Intel Core 5 320 Laptop 35.6', 'HP', 'Default Category>Laptops>PCHub Root>Laptops', 1090.64],
  ['Acer Chromebook 315 CB315-4H-C8UG', 'Acer', 'Default Category>Laptops>PCHub Root>Laptops', 231.15],
  // A case a "laptop case" shopper wants: the typed kind word keeps the Cases & Covers leaf real.
  ['Techair TACWI012 Meet the ultimate 13-14” Chromebook case – it\'s', 'Techair', 'Default Category>Laptops>Cases & Covers>PCHub Root>Laptops>Cases & Covers', 16.38],
  // The "nintendo switch game" leak (Game Accessories leaf) and a real game.
  ['Nintendo Switch 2 Piranha Kamera Camera', 'Nintendo', 'Default Category>Gaming & Gadgets>Console Accessories>Game Accessories>PCHub Root>Gaming & Gadgets>Console Accessories>G', 61.99],
  ['Nintendo Minecraft Switch Edition Standard Nintendo Switch', 'Nintendo', 'Default Category>Gaming & Gadgets>Games>PCHub Root>Gaming & Gadgets>Games', 51.56],
  // A real power bank whose PARENT segment says "Mobile & Accessories": only the leaf judges, so it stays real.
  ['Ugreen 20000mAh Power Bank 30W 2C1A', 'Ugreen', 'Default Category>Storage>Telecom & Navigation>Mobile & Accessories>Power Banks>PCHub Root>Storage>Telecom & Navigation>M', 36.29],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, cat, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, cat, price, 'https://t.test/' + (i + 1), 'in', 'later', 'Free delivery');
  insF.run(i + 1, name, brand, cat); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

// "laptop": the bag, the light and the cart move down as accessories; the real laptops lead.
const l = await s('laptop');
const accNames = l.filter(x => x.accessory).map(x => x.name);
ok(l.length >= 5, `laptop finds the rows (got ${l.length})`);
ok(accNames.some(n => n.includes('Tucano IDEA')), 'the Tucano messenger bag (Cases & Covers) moves down');
ok(accNames.some(n => n.includes('FLYLIGHT')), 'the Kensington clip-on light (Laptop Accessories) moves down');
ok(accNames.some(n => n.includes('Manhattan iPad')), 'the Manhattan charging cabinet (Carts & Cabinets) moves down');
ok(!l.find(x => x.name.includes('EliteBook')).accessory, 'the real HP EliteBook stays real');
ok(!l.find(x => x.name.includes('Chromebook 315')).accessory, 'the real Acer Chromebook stays real');
const firstAcc = l.findIndex(x => x.accessory), lastReal = l.map(x => x.accessory).lastIndexOf(false);
ok(firstAcc === -1 || firstAcc > lastReal, 'every real laptop ranks above every accessory');

// "laptop case": the shopper typed the kind word, so the Cases & Covers rows are the real thing again.
const lc = await s('laptop case');
const tech = lc.find(x => x.name.includes('Techair'));
ok(tech && !tech.accessory, 'a Chromebook case is real for "laptop case" (the typed kind keeps the leaf real)');

// "nintendo switch game": the camera (Game Accessories) moves down; the real game leads.
const n = await s('nintendo switch game');
ok(n.find(x => x.name.includes('Kamera Camera'))?.accessory === true, 'the Switch camera (Game Accessories) moves down');
ok(n[0].name.includes('Minecraft'), 'the real game ranks first');

// "power bank": a parent segment saying "Mobile & Accessories" is not the leaf, so the real power bank stays real.
const pb = await s('power bank');
ok(pb.length === 1 && !pb[0].accessory, 'a real power bank under a "Mobile & Accessories" parent stays real');

console.log(`${pass} passed, ${fail} failed`);
