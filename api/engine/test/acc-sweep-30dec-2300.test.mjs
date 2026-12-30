// Two accessory words found in the 30 Dec 2026 22:5x D1 sweep (sprint run) of the 10 hourly queries no earlier sweep
// had touched (hdmi cable, board game, extension lead, nintendo switch game, face moisturiser, running shoes, monitor,
// bike light, cat litter, protein powder — five were empty in the feeds, and only two leaked):
// 1) clamp: "extension lead" listed "ProperAV Extension Lead Clamp for Mobile Desk Workstation PB152" (£13.76) among
//    real leads — a clamp grips the thing, it never is the thing.
// 2) speaker: "monitor" keeps answering studio speakers — the 21:17 parts-not-products probe flagged "Gemini Sound
//    SMX-3BT 100W Bluetooth Studio Monitor Speakers" (£67.00, NoLag Direct) for the second night running, and the feeds
//    hold "Dynaudio LYD-5 Active Nearfield Monitor Speaker" (£364.97). An audio "monitor" is a speaker, not the screen
//    a shopper typing "monitor" means. Searching "speaker", "speakers" or "bluetooth speaker" has the word, so real
//    speakers stay real; same for "clamp". That sweep also showed "nintendo switch game" leading with "Nintendo For
//    Nintendo Switch Lite Console | Replacement Game Card Slot" (£13.63) — already demoted by the existing
//    "replacement" word, checked below so it stays that way.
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
  // The extension-lead shape the sweep found, beside a real lead it would have sat with.
  ['ProperAV Extension Lead Clamp for Mobile Desk Workstation PB152', 'ProperAV', 13.76],
  ['Maplin 2m 4 Socket 13A Extension Lead with Neon Indicators - White', 'Maplin', 13.76],
  // The monitor shape: both real studio speakers the feeds and Direct hold, beside a real display.
  ['Dynaudio LYD-5 Active Nearfield Monitor Speaker', 'Dynaudio Acoustics', 364.97],
  ['Gemini Sound SMX-3BT 100W Bluetooth Studio Monitor Speakers', 'Gemini Sound', 67.00],
  ['Philips V Line Monitor 221V8 LCD monitor', 'Philips', 70.31],
  // A real bluetooth speaker: typing "speaker" or "bluetooth speaker" keeps it real.
  ['JBL Flip 6 Portable Bluetooth Speaker Black', 'JBL', 99.99],
  // The nintendo-switch-game shape: the spare part the sweep saw first, already demoted by "replacement".
  ['Nintendo For Nintendo Switch Lite Console | Replacement Game Card Slot', 'Nintendo', 13.63],
  ['Nintendo Switch Monster Hunter Rise Game', 'Nintendo', 38.95],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, 'cat', price, 'https://t.test/' + (i + 1), '', 'tomorrow', 'Free delivery');
  insF.run(i + 1, name, brand, 'cat'); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

const el = await s('extension lead');
console.log('extension lead ->', el.map(p => `${p.name.slice(0, 40)}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(el.length === 2, 'nothing is removed: both "extension lead" matches stay (got ' + el.length + ')');
ok(el[0] && /Maplin/.test(el[0].name) && !el[0].accessory, 'the real lead comes first');
ok(el.some(p => /Clamp/.test(p.name) && p.accessory), 'the lead clamp moves down: a clamp grips the thing, it never is the thing (22:5x sweep)');

const mo = await s('monitor');
console.log('monitor ->', mo.map(p => `${p.name.slice(0, 40)}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(mo[0] && /Philips/.test(mo[0].name) && !mo[0].accessory, 'the real display comes first for "monitor"');
ok(mo.some(p => /Dynaudio/.test(p.name) && p.accessory), 'a nearfield monitor speaker moves down: an audio monitor is a speaker, not the screen meant');
ok(mo.some(p => /Gemini/.test(p.name) && p.accessory), 'the studio monitor speakers the 21:17 probe flagged move down');

const sp = await s('bluetooth speaker');
ok(sp.some(p => /JBL/.test(p.name) && !p.accessory), 'typing "bluetooth speaker" keeps a real speaker real: the word is searched');
const sp2 = await s('speaker');
ok(sp2.some(p => /JBL/.test(p.name) && !p.accessory), 'typing "speaker" alone also keeps it real');

const ng = await s('nintendo switch game');
ok(ng[0] && /Monster Hunter/.test(ng[0].name) && !ng[0].accessory, 'the real game comes first for "nintendo switch game"');
ok(ng.some(p => /Card Slot/.test(p.name) && p.accessory), 'the replacement game card slot stays demoted (existing "replacement" word)');

ok(isAccessory('ProperAV Extension Lead Clamp for Mobile Desk Workstation', ['extension', 'lead']), 'lab copy: the clamp is an accessory for "extension lead"');
ok(isAccessory('Gemini Sound SMX-3BT 100W Bluetooth Studio Monitor Speakers', ['monitor']), 'lab copy: studio monitor speakers are an accessory for "monitor"');
ok(!isAccessory('JBL Flip 6 Portable Bluetooth Speaker Black', ['bluetooth', 'speaker']), 'lab copy: a searched speaker stays real');
ok(!isAccessory('Humanscale Alu/White sliding Clamp 25mm', ['clamp']), 'lab copy: a searched clamp stays real');
ok(!isAccessory('Clamp-On Desk Lamp, White', ['desk', 'lamp']), 'lab copy: a clamp-on desk lamp is still a desk lamp (the own engine keeps this too)');

console.log(`${pass} passed, ${fail} failed`);