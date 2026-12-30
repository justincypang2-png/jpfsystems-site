// Two leak families found in the 30 Dec 2026 21:5x D1 sweep of the feeds index (sprint run), across 15 hourly
// queries not swept before (kettle, baby wipes, desk lamp, scented candle, phone case, watch, foundation, toaster,
// tv, trainers, suitcase, advent calendar, matcha, nappies, wrapping paper — only "foundation" and "trainers"
// leaked; kettle leads, watch batteries, tv aerials and toaster-slot cradles were already demoted by earlier rules):
// 1) Every one of the 37 feed matches for "foundation" was an enterprise software or service SKU and not one a
//    makeup foundation. Service/course/support rows were already demoted, but "CISCO ONE FOUNDATION LICENSE"
//    (£890.47), "Cisco C1 BRANCH WAN FOUNDATION" (£2,094.65), "HPE Aruba Networking 90xx SD-Branch Gateway
//    Foundation Base Plus" (£1,179.06), "HPE Veeam Data Platform Foundation Enterprise Perpetual" (£919.01) and
//    "Microsoft Visual Studio Team Foundation Server - License & Software Assurance" (£107.81) passed as the real
//    thing. Their SKU names say LICENSE / SW / Perpetual / Gateway, never a physical thing, so Cisco, HPE and
//    Microsoft "Foundation" lines join SOFTWARE_LINES (the Cisco Umbrella mechanism, same written-evidence bar).
// 2) "trainers" listed "Allied Telesis TRAIN THE TRAINER FOR CERTIFIED" (£1,820.72, twice) and "Educate Training
//    Keytools Train the Trainer - Remote - single session" (£1,033.46) among the sleep-trainer clocks — no plan
//    marker for SERVICEPLAN, and "trainer" sits before "for" so forPart stayed quiet. "Train the trainer" is a
//    course by name, so the phrase alone now counts, in both copies.
// Demoted rows move below real things, never removed. In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
import { isAccessory } from '../../lab/experiments/lib.js';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const rows = [
  // The foundation shapes the sweep found, one per maker, plus one already caught by "service".
  ['CISCO ONE FOUNDATION LICENSE', 'Cisco', 890.47],
  ['Cisco C1 BRANCH WAN FOUNDATION', 'Cisco', 2094.65],
  ['HPE Aruba Networking 90xx SD-Branch Gateway Foundation Base Plus', 'HPE', 1179.06],
  ['Microsoft Visual Studio Team Foundation Server - License & Software Assurance - 1 SAL', 'Microsoft', 107.81],
  ['Lenovo Foundation Service + YourDrive', 'Lenovo', 652.55],
  // A real makeup foundation, so the SKUs would have sat beside or above it.
  ['Maybelline Fit Me Matte & Poreless Foundation 115 Ivory', 'Maybelline', 8.99],
  // The trainers shapes: the courses that leaked, the cable already caught, and the clock that is a real match.
  ['Allied Telesis TRAIN THE TRAINER FOR CERTIFIED', 'Allied Telesis', 1820.72],
  ['Educate Training Keytools Train the Trainer - Remote - single session', 'Educate Training', 1033.46],
  ['Yealink USB-Y Trainer Cable', 'Yealink', 31.31],
  ['GROOV-E Kidz Sleep Trainer Alarm Clock - White', 'GROOV-E', 29.98],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, 'cat', price, 'https://t.test/' + (i + 1), '', 'tomorrow', 'Free delivery');
  insF.run(i + 1, name, brand, 'cat'); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

const fo = await s('foundation');
console.log('foundation ->', fo.map(p => `${p.name.slice(0, 40)}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(fo.length === 6, 'nothing is removed: all 6 "foundation" matches stay (got ' + fo.length + ')');
ok(fo[0] && /Maybelline/.test(fo[0].name) && !fo[0].accessory, 'the real makeup foundation comes first');
ok(fo.some(p => /ONE FOUNDATION LICENSE/.test(p.name) && p.accessory), 'a Cisco ONE Foundation licence moves down (21:5x sweep, £890.47)');
ok(fo.some(p => /C1 BRANCH WAN/.test(p.name) && p.accessory), 'a Cisco C1 Branch WAN Foundation SKU moves down (21:5x sweep, £2,094.65)');
ok(fo.some(p => /Aruba/.test(p.name) && p.accessory), 'an HPE Aruba Gateway Foundation tier moves down (21:5x sweep, £1,179.06)');
ok(fo.some(p => /Team Foundation Server/.test(p.name) && p.accessory), 'Microsoft Team Foundation Server licence moves down (21:5x sweep, £107.81)');
ok(fo.some(p => /Lenovo/.test(p.name) && p.accessory), 'the Lenovo Foundation Service stays demoted (already caught by "service")');

// Searching the maker keeps its own line real, as with Cisco Umbrella.
const cf = await s('cisco foundation');
ok(cf.length === 2 && cf.every(p => !p.accessory), 'searching "cisco foundation" keeps both Cisco SKUs real (got ' + cf.length + ')');

const tr = await s('trainers');
console.log('trainers ->', tr.map(p => `${p.name.slice(0, 40)}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(tr.length === 4, 'nothing is removed: all 4 "trainers" matches stay (got ' + tr.length + ')');
ok(tr[0] && /Sleep Trainer/.test(tr[0].name) && !tr[0].accessory, 'the sleep-trainer clock comes first: a real match, not a course');
ok(tr.some(p => /TRAIN THE TRAINER/.test(p.name) && p.accessory), 'the £1,820.72 Train the Trainer package moves down (21:5x sweep)');
ok(tr.some(p => /single session/.test(p.name) && p.accessory), 'the £1,033.46 single-session course moves down (21:5x sweep)');
ok(tr.some(p => /Trainer Cable/.test(p.name) && p.accessory), 'the trainer cable stays demoted (already caught by "cable")');

// The lab copy judges the courses the same way (R&D trials grade live results with it).
ok(isAccessory('Allied Telesis TRAIN THE TRAINER FOR CERTIFIED', ['trainers']), 'lab copy: a train-the-trainer package is a course, not trainers');
ok(isAccessory('Educate Training Keytools Train the Trainer - Remote - single session', ['trainers']), 'lab copy: the single-session course too');
ok(!isAccessory('GROOV-E Kidz Sleep Trainer Alarm Clock - White', ['trainers']), 'lab copy: the sleep-trainer clock stays real');
ok(!isAccessory('Maybelline Fit Me Matte & Poreless Foundation 115 Ivory', ['foundation']), 'lab copy: real makeup foundation stays real');

console.log(`${pass} passed, ${fail} failed`);
