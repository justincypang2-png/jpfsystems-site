// Two leak families found in the 30 Dec 2026 late-evening D1 sweep of the feeds index (20:5x, sprint run), across
// 12 hourly queries not swept before (paint, vacuum cleaner, hair dryer, bluetooth speaker, electric toothbrush,
// duvet, backpack, dog food, power bank, slippers, yoga mat, fan heater — only "paint" and the follow-up "dress"
// check leaked):
// 1) A searched word the name only says with "-ing" on the end is the activity or a thing used for it, never the
//    thing: porter stems "painting"/"dressing" to the searched word, so "paint" listed Sihl "Clara Painting Rolled
//    canvas" (£57.61–£92.02, 4 of the top 7) among real paints, and "dress" answered ONLY sterile wound dressings
//    ("Safety First Aid Group HypaCover Adhesive Dressing. Large 10cm" £11.89 — all 6 feed matches). The new
//    ingOnly rule demotes them; typing the -ing word keeps them real.
// 2) A name whose only mention of a searched word comes just after "for" (at most two words between), never before
//    it, is made FOR the thing: "Bosch X440 Best for Wood and Paint" (jigsaw blades, £31.21–£31.70, 3 rows) passed
//    for paint — noted unfixed in the 19:5x sweep. The new forPart rule is the own engine's partFor "for" branch
//    (running there since 12 Dec); a name saying the word before "for" stays real.
// Accessories are moved below real things, never removed. In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
import { isAccessory } from '../../lab/experiments/lib.js';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const rows = [
  // The paint shapes the sweep found: canvases matching through "Painting", blades matching after "for".
  ['Sihl Clara Painting Rolled canvas', 'Sihl', 57.61],
  ['Bosch X440 Best for Wood and Paint', 'Bosch', 31.21],
  // Real paint, so the canvas and the blades would have sat beside or above it.
  ['Staedtler 8816 D art/craft paint 6 pc(s)', 'Staedtler', 37.51],
  // A name that says the word itself as well as the -ing form stays real.
  ['Daler Rowney Acrylic Paint Set for Glass Painting', 'Daler Rowney', 12.99],
  // The dress shape: every feed match for "dress" was a wound dressing (30 Dec late sweep).
  ['Safety First Aid Group HypaCover Adhesive Dressing. Large 10cm', 'Safety First Aid Group', 11.89],
  ['Quiz Ladies Black Midi Dress', 'Quiz', 24.99],
  // The same -ing shape elsewhere: an ironing board is not an iron.
  ['Minky Ergo Plus Ironing Board', 'Minky', 42.00],
  ['Tefal Express Steam Iron 2400W', 'Tefal', 34.99],
  // forPart safety: the word before "for" keeps the real thing real (own-engine partFor's own safe case).
  ['Smeg Mini Kettle for travel', 'Smeg', 89.99],
  ['Perfume Gift Set for Him Woody Notes', 'No Brand', 19.99],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, 'cat', price, 'https://t.test/' + (i + 1), '', 'tomorrow', 'Free delivery');
  insF.run(i + 1, name, brand, 'cat'); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

const pa = await s('paint');
console.log('paint ->', pa.map(p => `${p.name}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(pa.length === 4, 'nothing is removed: all 4 "paint" matches stay (got ' + pa.length + ')');
ok(pa[0] && /Staedtler|Daler/.test(pa[0].name) && !pa[0].accessory, 'real paint comes first');
ok(pa.some(p => /Sihl/.test(p.name) && p.accessory), 'a painting canvas moves down: the name only says "Painting", never "paint" (30 Dec late sweep)');
ok(pa.some(p => /Bosch X440/.test(p.name) && p.accessory), 'blades "Best for Wood and Paint" move down: paint only comes after "for" (30 Dec late sweep)');
ok(pa.some(p => /Daler/.test(p.name) && !p.accessory), 'a paint set whose name also says "Painting" stays real: it says "Paint" itself');

const pg = await s('painting');
ok(pg.some(p => /Sihl/.test(p.name) && !p.accessory), 'typing the -ing word ("painting") keeps the canvas real');

const dr = await s('dress');
console.log('dress ->', dr.map(p => `${p.name}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(dr.length === 2, 'nothing is removed: both "dress" matches stay (got ' + dr.length + ')');
ok(dr[0] && /Quiz/.test(dr[0].name) && !dr[0].accessory, 'the real dress comes first');
ok(dr[1] && /Dressing/.test(dr[1].name) && dr[1].accessory, 'a wound dressing moves below it (all 6 live "dress" feed matches were dressings, 30 Dec)');
const wd = await s('adhesive dressing');
ok(wd.some(p => /HypaCover/.test(p.name) && !p.accessory), 'searching "adhesive dressing" types the -ing word and keeps dressings real');

const ir = await s('iron');
ok(ir.some(p => /Tefal/.test(p.name) && !p.accessory) && ir.some(p => /Ironing Board/.test(p.name) && p.accessory), 'an ironing board is not an iron; the steam iron stays real');
const ib = await s('ironing board');
ok(ib.some(p => /Minky/.test(p.name) && !p.accessory), 'searching "ironing board" keeps the board real');

const ke = await s('kettle');
ok(ke.length === 1 && !ke[0].accessory, '"Smeg Mini Kettle for travel" stays real: the word comes before "for"');
const pe = await s('perfume');
ok(pe.length === 1 && !pe[0].accessory, 'a "Perfume Gift Set for Him" stays real: perfume comes before "for"');

// The lab copy judges the same way (R&D trials grade live results with it, and the own engine ranks with it).
ok(isAccessory('Sihl Clara Painting Rolled canvas', ['paint']), 'lab copy: the canvas is not paint');
ok(isAccessory('Safety First Aid Group HypaCover Adhesive Dressing. Large 10cm', ['dress']), 'lab copy: a dressing is not a dress');
ok(!isAccessory('Safety First Aid Group HypaCover Adhesive Dressing. Large 10cm', ['wound', 'dressing']), 'lab copy: searching "wound dressing" keeps it real');
ok(isAccessory('Bosch X440 Best for Wood and Paint', ['paint']), 'lab copy: the blades are for paint, not paint');
ok(!isAccessory('Smeg Mini Kettle for travel', ['kettle']), 'lab copy: the kettle before "for" stays real');
ok(!isAccessory('Staedtler 8816 D art/craft paint 6 pc(s)', ['paint']), 'lab copy: real paint stays real');

console.log(`${pass} passed, ${fail} failed`);
