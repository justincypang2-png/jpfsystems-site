// 31 Dec 2026, ~10:0x D1 sweep (sprint run): a dozen more never-swept HOURLY_QUERIES (hdmi cable, desk lamp,
// bluetooth speaker, board game, headphones, phone case, cordless drill, toaster, nintendo switch game,
// kids headphones; baby wipes, yoga mat, electric toothbrush, scented candle, perfume gift set and protein powder
// had no feed rows at all), each query's real top feed rows ranked with the real worker. NO new leak: the rules
// already in place catch everything clear-cut, and this file pins the ones that could silently regress.
// - "toaster": Zebra's RFID-reader cradles name "0 Toaster Slots" / "SLOT/0 TOASTER" (£251.88 and £142.50 that
//   morning) — the zero-of rule (c338b07) demotes both, and the real £31.31 Russell Hobbs leads.
// - "nintendo switch game": the £13.63 "Replacement Game Card Slot" repair part and the £14.20 BAQ card reader are
//   demoted (Replacement, a282e0f), the Belkin Travel Case too (case).
// - Judged and left alone: the "Nintendo Switch 2 Piranha Kamera Camera" (£61.99) ranks as a real result for
//   "nintendo switch game". It is Nintendo's own stand-alone Switch 2 camera, not a part or merch, and adding
//   camera to the accessory words would demote real cameras that carry the word as their kind ("GoPro HERO12
//   Action Camera" searched as "gopro hero12" never types "camera"), which is the worse harm. Pinned real here
//   so a future camera rule has to face that trade-off on purpose.
// In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const rows = [
  // "toaster", as the feed held them that morning.
  ['Russell Hobbs Textures 2 Slice Toaster - White', 'Russell Hobbs', 'Kitchen', 31.31],
  ['Zebra RFD40. 1 Device Slot/0 Toaster Slots. Communication Cradle with', 'Zebra', 'PC Components', 251.88],
  ['Zebra RFD40/RFD90 1DEV SLOT/0 TOASTER RFID reader Black AC Indoor', 'Zebra', 'Mobile Chargers', 142.5],
  // "nintendo switch game": real games and console, the repair parts, the case, and the stand-alone camera.
  ['Nintendo Switch Monster Hunter Rise Game', 'Nintendo', 'Games', 38.95],
  ['Nintendo Mario Kart 8 Deluxe Nintendo Switch', 'Nintendo', 'Games', 76.68],
  ['Nintendo For Nintendo Switch Lite Console | Replacement Game Card Slot', 'Nintendo', 'Gaming', 13.63],
  ['BAQ For Nintendo Switch | Replacement Cartridge / Game Card Reader', 'BAQ', 'Gaming', 14.2],
  ['Belkin Travel Case for Nintendo Switch 2', 'Belkin', 'Gaming accessories games', 30.24],
  ['Nintendo Switch 2 Piranha Kamera Camera', 'Nintendo', 'Gaming accessories games', 61.99],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, cat, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, cat, price, 'https://t.test/' + (i + 1), '', 'tomorrow', 'Free delivery');
  insF.run(i + 1, name, brand, cat); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];
const at = (list, part) => list.findIndex(p => p.name.includes(part));

const t = await s('toaster');
ok(!t[at(t, 'Russell Hobbs')].accessory, 'Russell Hobbs 2 Slice Toaster is real for "toaster"');
ok(t[at(t, 'Communication Cradle')].accessory, 'Zebra "Slot/0 Toaster Slots … Cradle" stays demoted (zero-of and cradle)');
ok(t[at(t, 'RFID reader')].accessory, 'Zebra "SLOT/0 TOASTER RFID reader" stays demoted (zero-of)');
ok(at(t, 'Russell Hobbs') < at(t, 'RFID reader'), 'the real toaster ranks above the RFID reader');

const g = await s('nintendo switch game');
ok(!g[at(g, 'Monster Hunter')].accessory, 'Monster Hunter Rise is real for "nintendo switch game"');
ok(!g[at(g, 'Mario Kart')].accessory, 'Mario Kart 8 Deluxe is real');
ok(g[at(g, 'Replacement Game Card Slot')].accessory, 'the Switch Lite "Replacement Game Card Slot" repair part stays demoted');
ok(g[at(g, 'Replacement Cartridge')].accessory, 'the BAQ replacement card reader stays demoted');
ok(g[at(g, 'Travel Case')].accessory, 'the Belkin travel case stays demoted');
ok(!g[at(g, 'Kamera')].accessory, 'the stand-alone Switch 2 camera stays real (see the header: a camera rule would hurt real cameras more)');

console.log(`${pass} passed, ${fail} failed`);
