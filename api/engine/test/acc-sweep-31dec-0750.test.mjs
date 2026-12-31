// Leak fix from the 31 Dec 2026 07:5x D1 sweep (sprint run): a dozen never-swept HOURLY_QUERIES (watch, suitcase,
// duvet, fan heater, dog food, cat litter, bike light, vacuum cleaner, slippers, pram-adjacent, wrapping paper,
// backpack, power bank) ranked with the real worker over that hour's real feed rows. One leak:
// "Xiaomi Vacuum Cleaner G20 / G20 Max Fi" (£40.21, feed category "PC Components > Other") ranked FIRST for
// "vacuum cleaner", above the real £65.40 Rediffusion stick vacuum. The feed cuts the name at "Fi": its EAN
// 6941812791646 is sold by Xiaomi's own shops as the "Vacuum Cleaner G20 / G20 Max Filter Kit" (mi-home.lv and
// proshop.nl product pages, read 31 Dec 2026). No shop names one vacuum "G20 / G20 Max" — a real product is one
// model — so the searched phrase followed by the same code twice, plain then with a model word, is demoted (twinFit,
// worker.js and the lab copy). The rest of the sweep was clean and is pinned here too: watch batteries and the
// Twelve South laptop "SuitCase" stay demoted, real watches, suitcases, vacuums, power banks, fan heaters and
// backpacks stay real. In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
import { isAccessory } from '../../lab/experiments/lib.js';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const rows = [
  // The 07:5x "vacuum cleaner" leak and the real vacuum that should lead.
  ['Xiaomi Vacuum Cleaner G20 / G20 Max Fi', 'Xiaomi', 40.21],
  ['Rediffusion Turbo 2 in 1 Cordless Stick Vacuum Cleaner - Red', 'Rediffusion', 65.4],
  // The clean rest of the sweep, pinned: batteries and the laptop shell case stay demoted, real things stay real.
  ['Timex Expedition Camper Watch', 'Timex', 40.74],
  ['Renata Watch Battery 357 (SR44W)', 'Renata', 14.82],
  ['Twelve South SuitCase 40.6 cm (16") Shell case Light grey', 'Twelve South', 94.69],
  ['American Tourister Diablast 55 Suitcase Hard shell Black 35 L Polyprop', 'American Tourister', 107.22],
  ['ANKER NANO POWER BANK 22.5W VIOLET', 'Anker', 36.22],
  ['STATUS 2000W Upright Fan Heater', 'Status', 21.53],
  ['Targus CityGear backpack Casual backpack Black', 'Targus', 78.24],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, 'cat', price, 'https://t.test/' + (i + 1), '', 'tomorrow', 'Free delivery');
  insF.run(i + 1, name, brand, 'cat'); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];
const at = (list, part) => list.findIndex(p => p.name.includes(part));

// "vacuum cleaner": the G20 / G20 Max filter kit is demoted; the real Rediffusion vacuum leads.
const vc = await s('vacuum cleaner');
ok(vc[at(vc, 'G20')].accessory, 'Xiaomi "G20 / G20 Max Fi" (the Filter Kit, EAN 6941812791646) is demoted for "vacuum cleaner"');
ok(!vc[at(vc, 'Rediffusion')].accessory && at(vc, 'Rediffusion') < at(vc, 'G20'), 'the real Rediffusion vacuum is real and ranks above it');

// The lab copy agrees, and the guard rails hold.
ok(isAccessory('Xiaomi Vacuum Cleaner G20 / G20 Max Fi', ['vacuum', 'cleaner']), 'lab copy demotes the twin-model filter kit');
ok(!isAccessory('Xiaomi Vacuum Cleaner G20 / G20 Max Filter Kit', ['vacuum', 'cleaner', 'filter', 'kit']), 'the shopper naming the filter kit keeps it real (the phrase does not end at the code)');
ok(!isAccessory('USB-C Charger for iPhone 15 / 15 Pro 20W', ['iphone', 'charger']), '"Charger for iPhone 15 / 15 Pro" stays a real charger for "iphone charger"');
ok(isAccessory('Charger for iPhone 15 / 15 Pro 20W', ['iphone']), 'the same charger is an accessory for a plain "iphone" search');
ok(!isAccessory('Samsung Crystal 55 TV / 65 TV range', ['tv']), 'a "55 TV / 65 TV" size range never matches (different codes, and two-letter phrase)');
ok(!isAccessory('Xiaomi Vacuum Cleaner G20 Max', ['vacuum', 'cleaner']), 'one model named once stays a real vacuum');
ok(!isAccessory('God of War Ragnarok PS4 / PS5 Game', ['ps5', 'game']), 'a cross-generation game (different codes) stays real');

// The clean rest of the sweep, pinned so the next change can't silently undo it.
const w = await s('watch');
ok(!w[at(w, 'Timex')].accessory, 'Timex Expedition Camper Watch is real for "watch"');
ok(w[at(w, 'Renata')].accessory && at(w, 'Timex') < at(w, 'Renata'), 'Renata Watch Battery stays demoted below the real watch');
const su = await s('suitcase');
ok(!su[at(su, 'Diablast')].accessory, 'American Tourister Diablast is real for "suitcase"');
ok(su[at(su, 'Twelve South')].accessory, 'Twelve South laptop "SuitCase … Shell case" stays demoted for "suitcase"');
const pb = await s('power bank');
ok(!pb[at(pb, 'ANKER')].accessory, 'Anker Nano Power Bank is real for "power bank"');
const fh = await s('fan heater');
ok(!fh[at(fh, 'STATUS')].accessory, 'Status upright fan heater is real for "fan heater"');
const bp = await s('backpack');
ok(!bp[at(bp, 'Targus')].accessory, 'Targus backpack is real for "backpack" (the shopper typed the word)');

console.log(`${pass} passed, ${fail} failed`);
