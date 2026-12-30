// Two leaks found in the 30 Dec 2026 evening D1 sweep of the feeds index (19:5x, sprint run):
// 1) "umbrella" answered 6 of its top 12 with Cisco Umbrella SKUs ("Cisco UMBRELLA SUPPORT - PLATINUM",
//    "CISCO UMBRELLA SIG SECURITY", "CISCO UMBRELLA DNS SECURITY", "UMBRELLA CLOUD SECURITY FOR SP", brand "Cisco") —
//    a cloud security subscription, nothing that keeps rain off. Only "ENHANCED SUPPORT FOR UMBRELLA" was already
//    demoted ("support for", 29 Dec rule); the rest passed as real. SOFTWARE_LINES now names the line (written
//    evidence: the SKU names themselves say SUPPORT/SECURITY, none a physical thing), and searching the maker
//    ("cisco", "cisco umbrella") keeps its products real.
// 2) "toaster" answered with "Zebra RFD40. 1 Device Slot/0 Toaster Slots. Communication Cradle with" — a charging
//    cradle whose slots are merely toaster-shaped. A cradle is a holder a device sits in, never the thing itself,
//    so cradle joins ACC (here and in lab/experiments/lib.js); searching "cradle" has the word.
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
  // The four Cisco Umbrella shapes the sweep found passing as real (the "support for" one was already caught).
  ['Cisco UMBRELLA SUPPORT - PLATINUM', 'Cisco', 120.00],
  ['Cisco CISCO UMBRELLA SIG SECURITY', 'Cisco', 85.00],
  ['Cisco CISCO UMBRELLA DNS SECURITY', 'Cisco', 60.00],
  ['Cisco UMBRELLA CLOUD SECURITY FOR SP', 'Cisco', 95.00],
  // A real umbrella, so the SKUs would have sat beside or above it.
  ['Fulton Minilite 2 Folding Umbrella Black', 'Fulton', 14.99],
  // A studio umbrella is a real product named umbrella (genuinely ambiguous, judged 30 Dec): it must stay real.
  ['Elinchrom 26170 photo studio reflector Umbrella Grey', 'Elinchrom', 42.00],
  // A Cisco product whose name says a real thing stays real for that thing's search (the rule is the line, not the maker).
  ['Cisco CP-8821 Wireless IP Phone', 'Cisco', 230.00],
  // The toaster shapes: the cradle from the sweep, and a real toaster it must sit below.
  ['Zebra RFD40. 1 Device Slot/0 Toaster Slots. Communication Cradle with', 'Zebra', 210.00],
  ['Russell Hobbs Textures 2 Slice Toaster - White', 'Russell Hobbs', 31.31],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, 'cat', price, 'https://t.test/' + (i + 1), '', 'tomorrow', 'Free delivery');
  insF.run(i + 1, name, brand, 'cat'); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

const um = await s('umbrella');
console.log('umbrella ->', um.map(p => `${p.name}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(um.length === 6, 'nothing is removed: all 6 "umbrella" matches stay (got ' + um.length + ')');
ok(um.filter(p => /Cisco/i.test(p.brand)).length === 4 && um.filter(p => /Cisco/i.test(p.brand)).every(p => p.accessory), 'all 4 Cisco Umbrella SKUs move down: the line is a security service, not a rain umbrella (30 Dec sweep)');
ok(um[0] && /Fulton|Elinchrom/.test(um[0].name) && !um[0].accessory, 'a real umbrella comes first');
ok(um.some(p => /Elinchrom/.test(p.name) && !p.accessory), 'a studio umbrella is a real product named umbrella: it stays real');
const cu = await s('cisco umbrella');
ok(cu.length >= 4 && cu.filter(p => /UMBRELLA/.test(p.name)).some(p => !p.accessory), 'searching the maker ("cisco umbrella") keeps its SKUs real');
const ph = await s('phone');
ok(ph.length === 1 && !ph[0].accessory, 'a Cisco product named for a real thing ("CP-8821 Wireless IP Phone") stays real: the rule is the line, not the maker');

const to = await s('toaster');
console.log('toaster ->', to.map(p => `${p.name}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(to.length === 2, 'nothing is removed: both "toaster" matches stay (got ' + to.length + ')');
ok(to[0] && /Russell Hobbs/.test(to[0].name) && !to[0].accessory, 'the real toaster comes first');
ok(to[1] && /Cradle/.test(to[1].name) && to[1].accessory, 'the Zebra communication cradle moves below it: a cradle is a holder, not the thing');

// The lab copy judges the same way (R&D trials grade live results with it).
ok(isAccessory('Zebra RFD40. 1 Device Slot/0 Toaster Slots. Communication Cradle with', ['toaster']), 'lab copy: the cradle is an accessory for "toaster"');
ok(!isAccessory('Universal Adjustable Tablet Cradle', ['tablet', 'cradle']), 'lab copy: searching "tablet cradle" has the word, so cradles stay real');
ok(!isAccessory('Russell Hobbs Textures 2 Slice Toaster - White', ['toaster']), 'lab copy: a real toaster stays real');

console.log(`${pass} passed, ${fail} failed`);
