// Leak fix from the 1 Jan 2027 09:5x sprint run's D1 sweep (10 queries through the live ranking over real feed rows):
// "vacuum cleaner" demoted "TP-Link Robot Vacuum Cleaner & Auto-Empty Dock" (£256.39, leaf only "Personal Stock") as
// an accessory — "dock" is an ACC word and the "with"-forgiveness didn't cover "&", yet the dock is the vacuum's own
// base, sold in the same box. New shape in worker.js and lab/experiments/lib.js: an ACC word within 28 chars after an
// "&" whose PREVIOUS word was searched is something the product comes with, not what it is. Guards, so the "&" in a
// brand name forgives nothing: "Marks & Spencer … Kettle Leads" stays down for "kettle" (the word before its "&" is
// the brand's, not searched), and a STATUS word (replacement, spare, compatible) is never forgiven even after a
// searched "&" ("Black & Decker Drill & Replacement Brush" stays a part for "black decker drill").
// The same sweep showed the other demotions healthy: kettle leads down, real kettles up; watch batteries, privacy
// screens, TV antennas and chair back-supports all below the real things. In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
const { default: worker } = await import('../../worker.js');
const { isAccessory } = await import('../../lab/experiments/lib.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
// The real rows the 09:5x D1 read answered for "vacuum cleaner" (name, brand, cat, price), IT-Supplies (UK) feed,
// plus two invented guard rows of the risky "&" shapes.
const OTHER = 'Default Category>PC Components>Other>PCHub Root>PC Components>Other';
const rows = [
  ['TP-Link Robot Vacuum Cleaner & Auto-Empty Dock', 'TP-Link', 'Default Category>Personal Stock>PCHub Root>Personal Stock', 256.39],
  ['AMICA *vacuum cleaner VIENTO', 'Amica', OTHER, 90.85],
  ['Rediffusion Turbo 2 in 1 Cordless Stick Vacuum Cleaner - Red', 'Rediffusion', OTHER, 65.4],
  ['Marks & Spencer 1M Kettle Leads', 'M&S', OTHER, 11.30],
  ['Breville VKT257 BOLD KETTLE WHITE', 'Breville', OTHER, 34.27],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, cat, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, cat, price, 'https://t.test/' + (i + 1), 'in', 'later', 'Free delivery');
  insF.run(i + 1, name, brand, cat); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

// "vacuum cleaner": the robot vacuum with its dock is real, above nothing it shouldn't be.
const p = await s('vacuum cleaner');
const tp = p.find(x => x.name.includes('TP-Link'));
ok(tp && !tp.accessory, 'the TP-Link robot vacuum & its auto-empty dock stays real for "vacuum cleaner"');
ok(p.filter(x => /AMICA|Rediffusion/.test(x.name)).every(x => !x.accessory), 'the plain vacuums stay real too');

// The "&" in a brand name forgives nothing: the M&S kettle lead stays an accessory for "kettle".
const k = await s('kettle');
const lead = k.find(x => x.name.includes('Kettle Leads'));
ok(lead && lead.accessory, 'the Marks & Spencer kettle lead stays down for "kettle" (brand "&" forgives nothing)');
ok(k.find(x => x.name.includes('Breville')) && !k.find(x => x.name.includes('Breville')).accessory, 'the real Breville kettle stays real');
const firstAcc = k.findIndex(x => x.accessory), lastReal = k.map(x => !!x.accessory).lastIndexOf(false);
ok(firstAcc === -1 || firstAcc > lastReal, 'the real kettle ranks above the lead');

// STATUS words are never forgiven, even right after a searched "&" (lib.js mirror, same rule).
ok(isAccessory('Black & Decker Drill & Replacement Brush', ['black', 'decker', 'drill']), 'a replacement brush after a searched "&" stays a part (STATUS word)');
ok(!isAccessory('TP-Link Robot Vacuum Cleaner & Auto-Empty Dock', ['vacuum', 'cleaner']), 'lib.js mirror keeps the robot vacuum real');
ok(isAccessory('Marks & Spencer 1M Kettle Leads', ['kettle']), 'lib.js mirror keeps the brand-"&" lead down');

console.log(`${pass} passed, ${fail} failed`);
