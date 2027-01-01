// Pin from the 1 Jan 2027 19:5x sprint run's offline D1 sweep: "Fellowes 8026501 chair back support Black" (£40.19)
// and "Kensington SmartFit Conform Back Rest" (£73.26) passed as REAL chairs for "office chair" — their feed category
// is "Office Furniture Accessories>chair back supports", but their names carried no ACC word ("support" alone is spec
// wording on cables, and a one-word "backrest" describes real chairs). The sibling "Fellowes Back Support for Office
// Chair …" rows were already caught (made FOR a thing); these two names never say "for". The phrases "back support(s)"
// and "back rest(s)" join ACC in worker.js and lab/experiments/lib.js: a 19:5x read found every feed name with either
// phrase IS a back support (8 rows), so nothing real is touched. Rows are real D1 reads from that sweep (name, brand,
// cat, price). Accessories move below real things, never removed. In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
const { default: worker } = await import('../../worker.js?sweep1jan1950=1');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const ACC_CAT = 'Default Category>Peripherals>Office Supply>Office Furniture>Office Furniture Accessories>chair back supports>PCHub Root>';
const rows = [
  // The two leaks: names with no ACC word, categories that say "chair", shown as real chairs that day.
  ['Fellowes 8026501 chair back support Black', 'Fellowes', ACC_CAT, 40.19],
  ['Kensington SmartFit Conform Back Rest', 'Kensington', ACC_CAT, 73.26],
  // Real chairs from the same sweep. The LC-Power one says "backrest" as one word, which must never match the phrase.
  ['Atlas Style Ergonomic Office Chair', '', 'Office Furniture', 411.19],
  ['LC-Power CL-RC-BR office/computer chair Padded seat Padded backrest', 'LC-Power', 'Office Furniture', 149.26],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, cat, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, cat, price, 'https://t.test/' + (i + 1), 'in', 'later', 'Free delivery');
  insF.run(i + 1, name, brand, cat); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

const c = await s('office chair');
console.log('office chair ->', c.map(p => `${p.name}${p.accessory ? ' (down)' : ''}`).join(' / '));
ok(c.length === 4, 'nothing is removed: all 4 matches stay (got ' + c.length + ')');
ok(c.filter(p => /8026501|Kensington/.test(p.name)).every(p => p.accessory) && c.some(p => /8026501/.test(p.name)) && c.some(p => /Kensington/.test(p.name)),
  'the chair back support and the back rest move down: neither is the chair');
ok(c.filter(p => /Atlas|LC-Power/.test(p.name)).every(p => !p.accessory), 'the two real chairs stay real ("Padded backrest" as one word never matches)');

const ch = await s('chair');
ok(ch.filter(p => /8026501/.test(p.name)).every(p => p.accessory) && ch.some(p => /8026501/.test(p.name)), 'plain "chair" moves the back support down too');

const bs = await s('back support');
ok(bs.some(p => /8026501/.test(p.name) && !p.accessory), 'someone who types "back support" wants it: it stays real');

console.log(`${pass} passed, ${fail} failed`);
