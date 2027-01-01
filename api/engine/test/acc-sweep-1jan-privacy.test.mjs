// Leak fix for the 04:5x sweep's noted leftover (1 Jan 2027): three StarTech privacy screens still passed for
// "laptop" after the category-leaf rule, because the feed cuts their names before "Privacy" and their leaf is bare
// "Peripherals" — "StarTech.com 14-inch MacBook Pro M1 M2 M3 M4 M5 Magnetic Laptop…" (£45.74), its 16-inch twin
// (£51.74) and "StarTech.com 13-inch MacBook Pro & MacBook Air Magnetic Laptop…" (£43.28), rows re-read from D1
// at 06:0x on 1 Jan. The name itself still carries the fit signal the cut left behind: no real laptop is five
// chips (fitRun: 3+ codes sharing a letter prefix), and no shop names one laptop both Pro and Air (pairFit: one
// model base twice with two different model words — twinFit's reasoning for "G20 / G20 Max"). A searched word
// BEFORE the fit phrase keeps a real product real: "StarTech.com USB-C Docking Station for MacBook Pro / Air
// M1 M2 M3 M4 M" (£176.69, same D1 read) stays a real docking station for "docking station", and "LogiLink Cable
// Tester RJ11. RJ12 & RJ45. with remote unit" (the 31 Dec tv sweep's fixture) a real tester for "cable tester" —
// a code run after the thing's own name lists its ports or chips. An "A4 A5 A6" run is a paper-size range.
// In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
// Real rows from the 06:0x D1 read of 1 Jan (name, brand, cat, price); the real laptops are from the 04:5x pull.
const rows = [
  ['StarTech.com 14-inch MacBook Pro M1 M2 M3 M4 M5 Magnetic Laptop…', 'StarTech.com', 'Peripherals', 45.74],
  ['StarTech.com 16-inch MacBook Pro M1 M2 M3 M4 M5 Magnetic Laptop…', 'StarTech.com', 'Peripherals', 51.74],
  ['StarTech.com 13-inch MacBook Pro & MacBook Air Magnetic Laptop…', 'StarTech.com', 'Peripherals', 43.28],
  ['StarTech.com USB-C Docking Station for MacBook Pro / Air M1 M2 M3 M4 M', 'StarTech.com', 'Peripherals', 176.69],
  ['HP EliteBook 6 G2i 14 inch Notebook AI PC Intel Core 5 320 Laptop 35.6', 'HP', 'Default Category>Laptops>PCHub Root>Laptops', 1090.64],
  ['Acer Chromebook 315 CB315-4H-C8UG', 'Acer', 'Default Category>Laptops>PCHub Root>Laptops', 231.15],
  // The shapes that must NOT match: a paper-size run, and a real laptop that names its one chip.
  ['Silvine A4 A5 A6 Notebook Set', 'Silvine', 'Stationery', 9.99],
  ['Apple MacBook Air 13-inch M2 Laptop 256GB', 'Apple', 'Default Category>Laptops>PCHub Root>Laptops', 849.00],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, cat, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, cat, price, 'https://t.test/' + (i + 1), 'in', 'later', 'Free delivery');
  insF.run(i + 1, name, brand, cat); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

// "laptop": the three cut privacy screens move down; the real laptops, including the one-chip MacBook, stay real.
const l = await s('laptop');
const acc = n => { const r = l.find(x => x.name.includes(n)); return r && r.accessory; };
ok(l.length >= 6, `laptop finds the rows (got ${l.length})`);
ok(acc('14-inch MacBook Pro M1 M2 M3 M4 M5'), 'the 14-inch five-chip privacy screen (£45.74) moves down (fitRun)');
ok(acc('16-inch MacBook Pro M1 M2 M3 M4 M5'), 'the 16-inch five-chip privacy screen (£51.74) moves down (fitRun)');
ok(acc('MacBook Pro & MacBook Air'), 'the Pro-&-Air privacy screen (£43.28) moves down (pairFit)');
ok(acc('Docking Station') === true, 'the docking station is still an accessory for "laptop" (no "laptop" in its name head)');
ok(!acc('EliteBook'), 'the real HP EliteBook stays real');
ok(!acc('Chromebook 315'), 'the real Acer Chromebook stays real');
ok(!acc('MacBook Air 13-inch M2 Laptop'), 'a real MacBook naming its ONE chip stays real');
const firstAcc = l.findIndex(x => x.accessory), lastReal = l.map(x => x.accessory).lastIndexOf(false);
ok(firstAcc === -1 || firstAcc > lastReal, 'every real laptop ranks above every fits-list row');

// "notebook": the A4 A5 A6 set is a size range, not a fits-list — it stays real.
const n = await s('notebook');
const nb = n.find(x => x.name.includes('A4 A5 A6'));
ok(nb && !nb.accessory, 'the A4 A5 A6 notebook set stays real for "notebook" (paper sizes are a size range)');

// "docking station": the searched words sit before the fit phrase, so the real docking station stays real.
const d = await s('docking station');
const dk = d.find(x => x.name.includes('Docking Station'));
ok(dk && !dk.accessory, 'the real docking station stays real for "docking station" (said what it is before the fits)');

// The lab copy judges the same rows the same way.
const { isAccessory } = await import('../../lab/experiments/lib.js');
ok(isAccessory('StarTech.com 14-inch MacBook Pro M1 M2 M3 M4 M5 Magnetic Laptop…', ['laptop']), 'lab copy: the five-chip run is a fits-list');
ok(isAccessory('StarTech.com 13-inch MacBook Pro & MacBook Air Magnetic Laptop…', ['laptop']), 'lab copy: Pro & Air fits both, never the thing');
ok(!isAccessory('Apple MacBook Air 13-inch M2 Laptop 256GB', ['laptop']), 'lab copy: one chip is one real laptop');
ok(!isAccessory('Silvine A4 A5 A6 Notebook Set', ['notebook']), 'lab copy: paper sizes stay real');
ok(!isAccessory('StarTech.com USB-C Docking Station for MacBook Pro / Air M1 M2 M3 M4 M', ['docking', 'station']), 'lab copy: a product that says what it is first stays real');
ok(!isAccessory('LogiLink Cable Tester RJ11. RJ12 & RJ45. with remote unit', ['cable', 'tester']), 'lab copy: a tester listing its ports after its own name stays real');

console.log(`${pass} passed, ${fail} failed`);
