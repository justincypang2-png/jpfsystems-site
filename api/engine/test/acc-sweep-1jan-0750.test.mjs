// Leak fix from the 1 Jan 2027 07:5x D1 sweep (sprint run): 26 hourly queries not covered by that day's 02:5x,
// 04:5x and 06:5x sweeps, ranked with the real worker over that hour's real feed rows. "tv" was the leak: it led
// with "Hisense HT002A Smart TV dongle USB White" (£72.26), with the Xiaomi PFJ4197EU (£112.42) and two Hikvision
// DS-D5SC3B dongles close behind, all above every real TV (LG 50UA751C £379.61 first among them) — the feed cuts
// their category to the leaf "Television", so the category-leaf rule read each dongle as a real TV, and "dongle"
// was not an accessory word. Now it is (ACC in worker.js and lab/experiments/lib.js): a dongle hangs off a thing,
// never is it, and typing "dongle" keeps real dongles real, like every other ACC word.
// Noted leftovers from the same sweep, not fixed here: the Amazon Fire TV Sticks (£47.75, £80.08) still pass for a
// TV — bare "stick" can't join ACC ("Memory Stick" is the real thing for "usb memory", as "plug" and "lcd" were
// kept out before); "eSTUFF 50 pcs. iPhone 15 Screen" (£184.93, a trade lot of replacement screens, category only
// "PC Components>Other") still leads "iphone" — bare "screen" would wrongly demote real flat-screen TVs; "LEGO
// Classic - Creative Suitcase" (£40.30) leads "suitcase"; "bookspeed How To Look, Draw and Paint" (£19.99, a book)
// leads "paint"; "ASUS Fragrance MD101 mouse" (£33.97) shows last for "perfume". The rest of the sweep was clean:
// dress (real Never Fully Dressed dresses only — the brand's cardigans and shorts never shown), backpack, jeans,
// gloves, office chair, suitcase's real luggage, vacuum cleaner, fan heater, foundation (enterprise SKUs all
// already marked), perfume's real fragrances first, tv's real sets once dongles move; baby wipes, electric
// toothbrush, coffee machine, advent calendar, bike light, dog food, cat litter, nappies, pram, wrapping paper and
// matcha had no feed rows or only already-guarded ones (the Instax "Matcha Green" camera stays down via
// colourNamed, 31 Dec).
// In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
// Real rows from the 1 Jan 07:5x pull of the IT-Supplies (UK) feed (name, brand, cat, price). The dongles' category
// arrives cut mid-path, leaving the leaf "Television "; the real TVs keep their full Hospitality TVs leaf.
const CUT_LEAF = 'Default Category>Audio Visual>AV & Accessories>Televisions & Accessories>audio equipment parts & accessories>Television ';
const TV_LEAF = 'Default Category>Audio Visual>AV & Accessories>Televisions & Accessories>Televisions>Hospitality TVs>PCHub Root>Audio Vi';
const rows = [
  ['Hisense HT002A Smart TV dongle USB White', 'Hikvision', CUT_LEAF, 72.26],
  ['Xiaomi PFJ4197EU Smart TV dongle HDMI 4K Ultra HD Android Black', 'Xiaomi', CUT_LEAF, 112.42],
  ['Hikvision DS-D5SC3B-B Smart TV dongle USB 4K Ultra HD Black', 'Hikvision', CUT_LEAF, 139.32],
  ['LG 50UA751C hospitality TV 127 cm (50") 4K Ultra HD Smart TV Blac', 'LG', TV_LEAF, 379.61],
  ['LG 32LN661H hospitality TV 81.3 cm (32") HD Smart TV Black 10 W', 'LG', TV_LEAF, 333.78],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, cat, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, cat, price, 'https://t.test/' + (i + 1), 'in', 'later', 'Free delivery');
  insF.run(i + 1, name, brand, cat); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

// "tv": every dongle moves down as an accessory; every real TV ranks above every dongle.
const t = await s('tv');
ok(t.length === 5, `tv finds all 5 rows (got ${t.length})`);
ok(t.filter(x => x.name.includes('dongle')).every(x => x.accessory), 'all three Smart TV dongles move down as accessories');
ok(t.filter(x => x.name.includes('hospitality TV')).every(x => !x.accessory), 'both real LG TVs stay real');
const firstAcc = t.findIndex(x => x.accessory), lastReal = t.map(x => !!x.accessory).lastIndexOf(false);
ok(firstAcc === -1 || firstAcc > lastReal, 'every real TV ranks above every dongle');

// Typing the word keeps dongles real: a "dongle" shopper wants the dongle itself.
const d = await s('dongle');
ok(d.length >= 3 && d.filter(x => x.name.includes('dongle')).every(x => !x.accessory), 'searching "dongle" keeps the dongles real');
const hd = await s('tv dongle');
ok(hd.filter(x => x.name.includes('dongle')).every(x => !x.accessory), 'searching "tv dongle" keeps the dongles real');

console.log(`${pass} passed, ${fail} failed`);
