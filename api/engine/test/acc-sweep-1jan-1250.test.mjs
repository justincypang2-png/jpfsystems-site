// Clean-sweep pin from the 1 Jan 2027 11:5x sprint run's offline D1 sweep of 16 never-swept HOURLY_QUERIES
// (hdmi cable, baby wipes, electric toothbrush, hair dryer, board game, scented candle, headphones, face moisturiser,
// running shoes, duvet, dog food, cat litter, protein powder, nappies, wrapping paper, slippers, plus fan heater,
// kids headphones, advent calendar, bike light): the only candidate leak was "scented candle" listing two Stoneglow
// reed diffusers ("Stoneglow Candles Explorer Scented Reed Diffuser 150ml" £30, "… The Walled Garden Scented Reed
// Diffuser 160ml" £30) among real candles — "candle" lives only inside the brand "Stoneglow Candles", which the shop
// writes at the front of the name. brandOnly (worker.js, 29 Dec) already moves them down, so nothing shipped; this
// test pins the shape the ProGlove test doesn't cover: a brand that itself names the searched THING, where a real
// product ("Stoneglow Candles Luna Scented Candle") is told apart from its sibling diffusers only by the word
// appearing again OUTSIDE the brand phrase. Rows are real D1 reads from that sweep (name, brand, price).
// Accessories move below real things, never removed. In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
const { default: worker } = await import('../../worker.js?sweep1jan1250=1');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const rows = [
  // Real candles: the brand says "Candles", and the name says candle again outside it.
  ['Stoneglow Candles Luna Scented Candle', 'Stoneglow Candles', 28],
  ['The Icon Collection Scented Candle', 'Stoneglow Candles', 26],
  // The sweep's two diffusers: "candle" appears ONLY as the brand at the front of the name.
  ['Stoneglow Candles Explorer Scented Reed Diffuser 150ml', 'Stoneglow Candles', 30],
  ['Stoneglow Candles The Walled Garden Scented Reed Diffuser 160ml', 'Stoneglow Candles', 30],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'Gifts Shop', name, brand, 'Gifts', price, 'https://t.test/' + (i + 1), 'in', 'later', 'Free delivery');
  insF.run(i + 1, name, brand, 'Gifts'); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

const sc = await s('scented candle');
console.log('scented candle ->', sc.map(p => `${p.name}${p.accessory ? ' (down)' : ''}`).join(' / '));
ok(sc.length === 4, 'nothing is removed: all 4 matches stay (got ' + sc.length + ')');
const diff = sc.filter(p => /Diffuser/.test(p.name));
ok(diff.length === 2 && diff.every(p => p.accessory), 'both reed diffusers move down: "candle" lives only inside the brand');
const real = sc.filter(p => !/Diffuser/.test(p.name));
ok(real.every(p => !p.accessory), 'both real candles stay real: the word appears again outside the brand phrase');
ok(sc.findIndex(p => /Diffuser/.test(p.name)) > sc.map(p => !/Diffuser/.test(p.name)).lastIndexOf(true), 'the diffusers sit below every real candle');

// Searching the brand itself keeps its whole range real, diffusers included.
const br = await s('stoneglow candles');
ok(br.length === 4 && br.every(p => !p.accessory), 'searching the brand ("stoneglow candles") keeps all its products real');

// Typing the thing's own word keeps real diffusers real: the shopper named what they want.
const rd = await s('reed diffuser');
ok(rd.length === 2 && rd.every(p => !p.accessory), 'searching "reed diffuser" keeps the diffusers real');

console.log(`${pass} passed, ${fail} failed`);
