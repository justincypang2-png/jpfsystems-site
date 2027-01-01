// Leak fixes from the 05:17 trials on 31 Dec 2026 (parts-not-products, lab_runs 3085), worked in that morning's sprint:
// 1) The live engine ranked "1PC Coffee Machine Modified Reusable Steam Nozzle For Breville 8 Series Coffee" (£8.27)
//    as a real coffee machine. The own engine's GOES_WITH has demoted nozzles since the 10:17 "hair dryer" trial on
//    10 Dec, but the merged-source ACC lists (worker.js, lab/experiments/lib.js) never got the word. Fix: nozzle joins
//    both. A dryer sold "with Diffuser Nozzle" is forgiven by the with-window; searching "nozzle" types the word.
// 2) The same run's "printer" probe flagged "CLEVERCLOGS Printer Head Kit" (£19.94, replacement printheads) among
//    Vefra Direct's real printers. Fix: "heads?" joins own-engine partFor's trailing words — a head named after the
//    searched thing (printer head, mop head, razor head) is its spare; typing "head" keeps real heads real.
// In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
import { isAccessory } from '../../lab/experiments/lib.js';
import { partFor } from '../../lab/experiments/own-engine.js';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const rows = [
  // The 05:17 leak, a real machine it outranked, and a machine bundled "with ... Nozzle" that must stay real.
  ['1PC Coffee Machine Modified Reusable Steam Nozzle For Breville 8 Series Coffee', 'Unbranded', 8.27],
  ['De\'Longhi Dedica Style EC685.M Espresso Coffee Machine - Silver', 'De\'Longhi', 179.00],
  ['Sage Bambino Plus Coffee Machine with Steam Nozzle and Milk Jug', 'Sage', 329.00],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'Coffee Shop (UK)', name, brand, 'cat', price, 'https://t.test/' + (i + 1), '', 'tomorrow', 'Free delivery');
  insF.run(i + 1, name, brand, 'cat'); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

const cm = await s('coffee machine');
console.log('coffee machine ->', cm.map(p => `${p.name.slice(0, 40)}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(cm.some(p => /Steam Nozzle For Breville/.test(p.name) && p.accessory), 'the £8.27 Breville steam nozzle is the machine\'s accessory (05:17 trial: shown as the real thing before)');
ok(cm.some(p => /Dedica/.test(p.name) && !p.accessory), 'a real espresso machine stays real');
ok(cm.some(p => /Bambino/.test(p.name) && !p.accessory), 'a machine sold WITH a steam nozzle is the real thing (with-window)');
const realFirst = cm.findIndex(p => !p.accessory), accFirst = cm.findIndex(p => p.accessory);
ok(realFirst >= 0 && (accFirst < 0 || realFirst < accFirst), 'real machines rank above the nozzle');

// The experiments' mirror list, and typing the word.
ok(isAccessory('1PC Coffee Machine Modified Reusable Steam Nozzle For Breville 8 Series Coffee', ['coffee', 'machine']), 'lib.js mirror: the nozzle is an accessory');
ok(!isAccessory('Karcher Multi-Purpose Hose Nozzle for Garden Watering', ['hose', 'nozzle']), 'searching "hose nozzle" keeps nozzles real');

// The own engine's partFor: a head named after the searched thing is its spare (names arrive lowercased there).
ok(partFor('cleverclogs printer head kit', ['printer']), 'own engine: a printer head kit is the printer\'s spare (05:17 probe: £19.94, ranked real before)');
ok(partFor('vileda supermop replacement mop head', ['mop']), 'own engine: a mop head is the mop\'s spare');
ok(!partFor('mira beat 4-spray shower head chrome', ['shower', 'head']), 'own engine: searching "shower head" keeps real heads real');
ok(!partFor('cleverclogs printer head kit', ['printer', 'head']), 'own engine: typing "printer head" finds the kit');
ok(!partFor('hp laserjet pro m404dn laser printer', ['printer']), 'own engine: a real printer stays real');

console.log(`${pass} passed, ${fail} failed`);
