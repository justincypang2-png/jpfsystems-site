// Two leaks found in the 29 Dec 2026 afternoon D1 sweep of the feeds index (14:5x, sprint run):
// 1) "gloves" answered 12 of 12 with ProGlove barcode-scanner gear and care contracts ("PRO GLOVE Reel Lanyard" £14.05,
//    "PRO GLOVE LANA PROGLOVE CARE 3Y" £343.56) — porter stems "gloves" to "glove", which those names only ever say
//    inside the shop's stated brand "PRO GLOVE". A searched word that lives only inside the brand is the maker's name,
//    not the thing; searching the brand itself ("pro glove", "dyson") keeps its products real.
// 2) "foundation" answered 12 of 12 with enterprise service SKUs ("Opengear 5-YEAR FOUNDATION SUPPORT FOR" £331.45,
//    "Zebra FOUNDATION COURSE 1 DAY" £468.35, "AudioCodes CHAMPS 24X7 SUPPORT CONTRACT") — a support or training plan
//    is a service for a thing, never the thing. It only counts with a plan marker (term of years/days, 24x7, 9x5, NBD,
//    renewal, contract, on-site, training, certification) or "support for", so a cable saying "PD support" and a
//    "Lumbar Support Cushion" (searched by name) stay judged as before.
// Accessories are moved below real things, never removed. The database is in-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
import { isAccessory } from '../../lab/experiments/lib.js';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const rows = [
  // The two ProGlove shapes from the sweep: hardware named only by the brand, and a care contract.
  ['PRO GLOVE Reel Lanyard', 'PRO GLOVE', 14.05],
  ['PRO GLOVE LANA PROGLOVE CARE 3Y', 'PRO GLOVE', 343.56],
  // A real pair of gloves, so the sweep's leak would have sat above or beside it.
  ['Nitrile Work Gloves Box of 100 Size L', 'Generic', 8.99],
  // A brand search must keep the brand's products real.
  ['Dyson V8 Cordless Vacuum Cleaner', 'Dyson', 229.00],
  // The searched word written outside the brand still counts.
  ['Samsonite Airglow 55cm Cabin Suitcase Black', 'Samsonite', 107.22],
  // The foundation shapes from the sweep: a term-of-years support plan, a course, a 24x7 contract.
  ['Opengear 5-YEAR FOUNDATION SUPPORT FOR ACM7000', 'Opengear', 331.45],
  ['Zebra FOUNDATION COURSE 1 DAY', 'Zebra', 468.35],
  ['AudioCodes CHAMPS 24X7 SUPPORT CONTRACT', 'AudioCodes', 887.50],
  // Spec wording and real products that say "support" must stay judged as before.
  ['FIXED Cable USB-C to USB-C with PD support 1.2m 100W', 'FIXED', 9.99],
  ['Memory Foam Lumbar Support Cushion for Office Chair', 'Generic', 11.86],
  // A real foundation (the thing a shopper means), so the plans must sit below it.
  ['Maybelline Fit Me Matte Foundation 115 Ivory 30ml', 'Maybelline', 6.99],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, 'cat', price, 'https://t.test/' + (i + 1), '', 'tomorrow', 'Free delivery');
  insF.run(i + 1, name, brand, 'cat'); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

const gl = await s('gloves');
console.log('gloves ->', gl.map(p => `${p.name}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(gl.length === 3, 'nothing is removed: all 3 "gloves" matches stay (got ' + gl.length + ')');
ok(gl[0] && /Nitrile/.test(gl[0].name) && !gl[0].accessory, 'the real work gloves come first');
ok(gl.filter(p => /PRO GLOVE/.test(p.name)).every(p => p.accessory), 'both ProGlove rows move below them: "glove" only appears inside the brand (29 Dec sweep)');
const pg = await s('pro glove');
ok(pg.length >= 2 && pg.filter(p => /PRO GLOVE/.test(p.name)).some(p => !p.accessory), 'searching the brand itself ("pro glove") keeps its products real');
const dy = await s('dyson');
ok(dy.length === 1 && !dy[0].accessory, 'a one-word brand search ("dyson") keeps the brand\'s products real');
const su = await s('suitcase');
ok(su.length === 1 && !su[0].accessory, 'a searched word written outside the brand still counts ("Samsonite … Suitcase")');

const fo = await s('foundation');
console.log('foundation ->', fo.map(p => `${p.name}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(fo.length === 3, 'nothing is removed: all 3 "foundation" matches stay (the 24x7 contract never says foundation, got ' + fo.length + ')');
ok(fo[0] && /Maybelline/.test(fo[0].name) && !fo[0].accessory, 'the real foundation comes first');
ok(fo.filter(p => /SUPPORT|COURSE/.test(p.name)).every(p => p.accessory), 'the support plans and the course move below it (29 Dec sweep)');
const sp = await s('foundation support');
ok(sp.filter(p => /Opengear/.test(p.name)).every(p => !p.accessory), 'searching "foundation support" keeps the support plan real');
const cab = await s('usb c cable');
ok(cab.length === 1 && !cab[0].accessory, 'a cable whose name says "PD support" (spec wording, no plan marker) stays real');
const lu = await s('lumbar support cushion');
ok(lu.length === 1 && !lu[0].accessory, 'a "Lumbar Support Cushion" searched by name stays real');

// The lab's copy (api/lab/experiments/lib.js) follows the same service-plan rule: the Sandbox grades live results with it.
ok(isAccessory('Opengear 5-YEAR FOUNDATION SUPPORT FOR ACM7000', ['foundation']), 'lab copy: a term-of-years support plan is a service');
ok(isAccessory('Zebra FOUNDATION COURSE 1 DAY', ['foundation']), 'lab copy: a 1-day course is a service');
ok(isAccessory('AudioCodes CHAMPS 24X7 SUPPORT CONTRACT', ['foundation']), 'lab copy: a 24x7 support contract is a service');
ok(!isAccessory('FIXED Cable USB-C to USB-C with PD support 1.2m 100W', ['usb', 'c', 'cable']), 'lab copy: "PD support" spec wording is not');
ok(!isAccessory('Zebra FOUNDATION COURSE 1 DAY', ['foundation', 'course']), 'lab copy: searching for the course keeps it real');

console.log(`${pass} passed, ${fail} failed`);
