// Leak fixes from the 31 Dec 2026 03:5x D1 sweep (sprint run): iphone, trainers, toaster, dress, umbrella ranked with
// the real worker over real feed rows (dress held — wound dressings all demoted since 287c023; the sleep-trainer
// clocks for "trainers" and the Elinchrom photo-studio umbrellas for "umbrella" were judged honest and left real).
// 1) "iphone" showed NO phone in the top 8 — all cases and screen protectors passing as real: "dbramante1928
//    Greenland - iPhone 18 Pro/iPhone 17 Pro - Clear" (£39.25) FIRST and 6 kin (names that never say "case"), plus
//    "PanzerGlass SAFE. by ® Screen Protector iPhone 17 | iPhone 16 Pro" (£12.73) second, while every real
//    "Apple iPhone … (Renewed)" sat below. Fixes: a name that says the searched word with two different model
//    numbers fits both, so it is an accessory (multiFit); and "screen protector" is a phrase in ACC, so the
//    word after it no longer forgives it.
// 2) "toaster" ranked "Zebra RFD40/RFD90 1DEV SLOT/0 TOASTER RFID reader" (£142.50) third, as real — "0 TOASTER"
//    counts its toaster-style charging slots, i.e. it has none. Fix: zero of a thing is not the thing (zeroOf).
// In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
import { isAccessory } from '../../lab/experiments/lib.js';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const rows = [
  // The 03:5x "iphone" leaks: the two-model case names and the screen protector that all outranked real phones.
  ['dbramante1928 Greenland - iPhone 18 Pro/iPhone 17 Pro - Clear', 'dbramante1928', 39.25],
  ['PanzerGlass SAFE. by ® Screen Protector iPhone 17 | iPhone 16 Pro | Ultra-Wide Fit', 'PanzerGlass', 12.73],
  ['Apple iPhone 15 256GB Pink (Renewed)', 'Apple', 318.97],
  // The case/protector makers whose names never say what the product is (or say it garbled): all four sat above
  // the first real phone (£147.10) even with multiFit live.
  ['Noname SCREENOR EMPERED iPHONE 15', 'Noname', 19.39],
  ['Apple Otterbox Iphone 16 MagSafe', 'Apple', 27.97],
  ['Krusell Broby Cover iPhone 11 Olive', 'Krusell', 19.03],
  // The 03:5x "toaster" leak and the real toaster that should lead.
  ['Zebra RFD40/RFD90 1DEV SLOT/0 TOASTER RFID reader Black AC Indoor', 'Zebra', 142.5],
  ['Russell Hobbs Textures 2 Slice Toaster - White', 'Russell Hobbs', 31.31],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, 'cat', price, 'https://t.test/' + (i + 1), '', 'tomorrow', 'Free delivery');
  insF.run(i + 1, name, brand, 'cat'); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];
const at = (list, part) => list.findIndex(p => p.name.includes(part));

// "iphone": the real Renewed phone leads; the two-model case and the screen protector are demoted below it.
const ip = await s('iphone');
ok(at(ip, 'Renewed') >= 0 && !ip[at(ip, 'Renewed')].accessory, 'Apple iPhone 15 (Renewed) is real for "iphone"');
ok(ip[at(ip, 'Greenland')].accessory, 'dbramante1928 iPhone 18 Pro/iPhone 17 Pro (two models fitted) is demoted for "iphone"');
ok(ip[at(ip, 'PanzerGlass')].accessory, 'PanzerGlass Screen Protector iPhone 17 is demoted for "iphone"');
ok(at(ip, 'Renewed') < at(ip, 'Greenland') && at(ip, 'Renewed') < at(ip, 'PanzerGlass'), 'the real phone ranks above both');

// The case/protector makers are demoted below the real phone.
for (const part of ['SCREENOR', 'Otterbox', 'Krusell'])
  ok(ip[at(ip, part)].accessory && at(ip, 'Renewed') < at(ip, part), `${part} row is demoted below the real phone for "iphone"`);
// Searching the maker, or protective gear, keeps them real.
const kr = await s('krusell cover');
ok(at(kr, 'Krusell') >= 0 && !kr[at(kr, 'Krusell')].accessory, 'Krusell cover is real for "krusell cover"');
ok(!isAccessory('Apple Otterbox Iphone 16 MagSafe', ['iphone', 'case']), 'lab copy keeps Otterbox real when the shopper wants a case');

// Typing what the accessory is keeps it real: "iphone screen protector" wants the protector.
const sp = await s('iphone screen protector');
ok(at(sp, 'PanzerGlass') >= 0 && !sp[at(sp, 'PanzerGlass')].accessory, 'PanzerGlass is real for "iphone screen protector"');

// "toaster": zero toaster slots is not a toaster; the £31.31 Russell Hobbs leads the £142.50 RFID reader.
const to = await s('toaster');
ok(to[at(to, 'Zebra')].accessory, 'Zebra "0 TOASTER" RFID reader is demoted for "toaster"');
ok(!to[at(to, 'Russell Hobbs')].accessory && at(to, 'Russell Hobbs') < at(to, 'Zebra'), 'Russell Hobbs toaster is real and ranks above it');

// The lab copy agrees, and the guard rails hold: one model stays real, size 0 stays real, a size range two-letter
// word never matches.
ok(isAccessory('dbramante1928 Greenland - iPhone 18 Pro/iPhone 17 Pro - Clear', ['iphone']), 'lab copy demotes the two-model case');
ok(!isAccessory('Apple iPhone 15 256GB Pink (Renewed)', ['iphone']), 'lab copy keeps the one-model phone real');
ok(isAccessory('Zebra RFD40/RFD90 1DEV SLOT/0 TOASTER RFID reader', ['toaster']), 'lab copy demotes "0 TOASTER"');
ok(!isAccessory('Floral Midi Dress Size 0 Red', ['dress']), '"Size 0 Dress" stays a real dress');
ok(!isAccessory('FDL 5 WAY HDMI 2.0 SWITCH WITH REMOTE CONTROL - 4K @ 60Hz', ['hdmi', 'switch']), 'the 0 in "HDMI 2.0 SWITCH" is a version digit, not an absence');
ok(!isAccessory('Samsung Crystal 55 TV and 65 TV range', ['tv']), 'two-letter "tv" never triggers multiFit');
ok(!isAccessory('PanzerGlass Screen Protector iPhone 17 | iPhone 16 Pro', ['iphone', 'screen', 'protector']), 'lab copy keeps the protector real when the shopper names it');

console.log(`${pass} passed, ${fail} failed`);
