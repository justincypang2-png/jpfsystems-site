// Pin from the 1 Jan 2027 18:5x sprint run's offline D1 sweep: "Atrix Omega OMEGA3M Vacuum Filter" (£31.84) ranked
// SECOND for "vacuum" — a spare filter above real vacuums from £40.21 — because "filter" was in the lab accessory list
// (lab/experiments/lib.js) but never in the live copy (worker.js ACC). The word joins live with this test. The other
// suspects that sweep turned up were already caught: "COUGAR Bunker S Vacuum Headset Stand" by "stand", "Dreame TriCut
// Brush for Robot Vacuum" by "brush", and the Zebra "0 TOASTER" RFID reader by the two-model rule. Rows are real D1
// reads from that sweep (name, price). Accessories move below real things, never removed. In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
const { default: worker } = await import('../../worker.js?sweep1jan1850=1');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const rows = [
  // Real vacuums from the sweep.
  ['AMICA *vacuum cleaner VIENTO', 90.85],
  ['Sharper Image VACUUM HANDHELD CORDLESS', 80.51],
  ['Xiaomi Vacuum Cleaner G20 / G20 Max Fi', 40.21],
  // The leak: a spare filter, ranked second that day.
  ['Atrix Omega OMEGA3M Vacuum Filter', 31.84],
  // A real filter coffee machine: "filter" right before a searched word describes the thing, so it must stay real.
  ['Russell Hobbs Textures Filter Coffee Machine - White', 34.99],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, '', 'Home', price, 'https://t.test/' + (i + 1), 'in', 'later', 'Free delivery');
  insF.run(i + 1, name, '', 'Home'); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

const v = await s('vacuum');
console.log('vacuum ->', v.map(p => `${p.name}${p.accessory ? ' (down)' : ''}`).join(' / '));
ok(v.length === 4, 'nothing is removed: all 4 vacuum matches stay (got ' + v.length + ')');
ok(v.filter(p => /Atrix/.test(p.name)).every(p => p.accessory) && v.some(p => /Atrix/.test(p.name)), 'the Atrix spare filter moves down: a filter is not the vacuum');
ok(v.filter(p => !/Atrix/.test(p.name)).every(p => !p.accessory), 'the three real vacuums stay real');

const h = await s('hoover');
ok(h.some(p => /Atrix/.test(p.name) && p.accessory), 'the synonym route ("hoover") moves the filter down the same way');

const c = await s('coffee machine');
console.log('coffee machine ->', c.map(p => `${p.name}${p.accessory ? ' (down)' : ''}`).join(' / '));
ok(c.length === 1 && !c[0].accessory, 'a "Filter Coffee Machine" stays a real coffee machine: the word right before a searched word describes it');

const f = await s('vacuum filter');
ok(f.some(p => /Atrix/.test(p.name) && !p.accessory), 'someone who types "vacuum filter" wants the filter: it stays real');

console.log(`${pass} passed, ${fail} failed`);
