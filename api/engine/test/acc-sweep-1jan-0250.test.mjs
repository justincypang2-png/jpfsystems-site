// Leak fix from the 1 Jan 2027 02:5x D1 sweep (sprint run): 14 hourly queries ranked with the real worker over that
// hour's real feed rows. "perfume gift set" was the leak: the feeds' whole top 10 were gift sets of other things —
// "Barbour Dog Socks Gift Set" (£29.95), "GANT Essential Beanie & Glove Gift Set" (£56.95), "Danielle Creations
// Scrunchie Gift Set" (£9.99) — while the four real fragrance gift sets Coes sells ("Barbour Fragrance for Her Trio
// Gift Set" £60 …) never showed. Two causes, two smallest fixes:
// 1. Shops write "fragrance" where shoppers type "perfume", so no row matched all three words and the most-words
//    fallback ran. SYN now pairs perfume ↔ fragrance, and the fragrance sets answer the AND search directly.
// 2. In the fallback, "gift" + "set" alone qualified a result: both name the bundle, not the thing in it, so a
//    result must also match a word that says what the thing is (BUNDLE, worker.js).
// The same bundle words also misfired inside forPart/partFor (all three copies): "Barbour Fragrance for Her Trio
// Gift Set" was demoted as made-for-the-thing because "gift" sat inside "for Her Trio Gift Set" — a recipient tail,
// not a part. Bundle words no longer count as key words there.
// The rest of the sweep was clean and is pinned below: "hdmi cable" leads with real £7.63–£8.88 Cables Direct leads,
// "slippers" all real (Padders £22.11 first), "scented candle" the two real Elsie & Tom candles; duvet, baby wipes,
// nappies, bike light, dog food, cat litter, wrapping paper, electric toothbrush, face moisturiser and advent
// calendar had no feed rows at all this hour. In-memory SQLite; no network.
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
  // The 02:5x "perfume gift set" leak, real rows from the Coes feed: the fragrance sets it should have shown…
  ['Barbour Fragrance for Her Trio Gift Set', 'Barbour', 60],
  ['Barbour Heritage for Him Hero Fragrance Gift Set', 'Barbour', 76],
  // …and the other-thing gift sets that filled its top 10 instead.
  ['Barbour Dog Socks Gift Set', 'Barbour', 29.95],
  ['GANT Essential Beanie & Glove Gift Set', 'GANT', 56.95],
  ['Danielle Creations Scrunchie Gift Set - 5 Pieces', 'Danielle Creations', 9.99],
  ['Paddywax Wick Trimmer & Candle Snuffer Gift Set', 'Paddywax', 25],
  // A plain perfume with no set words: real for "perfume", absent from "perfume gift set" (no "set" in the name).
  ['Laboratory Perfumes Gorse Eau De Toilette', 'Laboratory Perfumes', 90],
  // The clean rest of the sweep, pinned.
  ['Cables Direct 1m High Speed HDMI with Ethernet Cable HDMI cable HDMI', 'Cables Direct', 7.63],
  ['Padders Albert Slippers', 'Padders', 22.11],
  ['Elsie & Tom Essential Oil Scented 200G Candle (Various Fragrance Options)', 'Elsie & Tom', 28],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'Coes', name, brand, 'cat', price, 'https://t.test/' + (i + 1), '', 'tomorrow', 'Free delivery');
  insF.run(i + 1, name, brand, 'cat'); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

// "perfume gift set": the fragrance gift sets show, real and first; the other-thing gift sets don't show at all.
const p = await s('perfume gift set');
ok(p.length === 2, `the fragrance gift sets are the only results (got ${p.length}: ${p.map(x => x.name).join('; ')})`);
ok(p.some(x => x.name.includes('Fragrance for Her Trio')) && !p[0].accessory, 'Barbour Fragrance for Her Trio Gift Set shows as a real result');
ok(p.some(x => x.name.includes('Him Hero')), 'Barbour Heritage for Him Hero Fragrance Gift Set shows too');
ok(!p.some(x => /Socks|Beanie|Scrunchie|Wick Trimmer/.test(x.name)), 'sock, beanie, scrunchie and snuffer gift sets no longer pass for perfume');

// "perfume" alone now finds fragrance-named items too (shops' word for it), alongside the literal perfumes.
const pf = await s('perfume');
ok(pf.some(x => x.name.includes('Gorse Eau De Toilette')), 'a literal perfume still answers "perfume"');
ok(pf.some(x => x.name.includes('Fragrance for Her Trio')), 'a fragrance-named set answers "perfume" through the synonym');

// The forPart copies agree: a recipient tail ("for Her/Him … Gift Set") is not a part, a real "for" part still is.
ok(!isAccessory('barbour fragrance for her trio gift set', ['perfume', 'gift', 'set']), 'lib copy: "for Her Trio Gift Set" is a recipient, not made-for-the-thing');
ok(!partFor('barbour fragrance for her trio gift set', ['perfume', 'gift', 'set']), 'own-engine copy agrees');
ok(isAccessory('leather case for perfume gift set', ['perfume', 'gift', 'set']), 'a case FOR a perfume gift set is still an accessory');
ok(!isAccessory('perfume gift set for him', ['perfume', 'gift', 'set']), '"Perfume Gift Set for Him" stays real (perfume comes first)');
ok(isAccessory('bosch x440 best for wood and paint', ['paint']), 'the 30 Dec jigsaw-blade catch still holds');

// The bundle guard in the fallback: gift-set rows of other things can't ride in on "gift" + "set" when nothing
// matches every word ("matcha gift set": no row says matcha, so the feeds show nothing, not the sock set).
const m = await s('matcha gift set');
ok(m.length === 0, `"matcha gift set" shows nothing rather than other things' gift sets (got ${m.length})`);

// The clean rest of the sweep stays clean.
for (const [q, part] of [['hdmi cable', 'High Speed HDMI'], ['slippers', 'Padders Albert'], ['scented candle', 'Elsie & Tom']]) {
  const r = await s(q);
  ok(r.length && r.every(x => !x.accessory) && r.some(x => x.name.includes(part)), `"${q}" stays clean (${r.length} real results)`);
}

console.log(`${pass} passed, ${fail} failed`);
