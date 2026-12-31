// The "for" rule's window was too narrow. The 31 Dec 2026 01:4x overnight rank sweep (the proxy blocked live search
// that night, so the sweep ran the own engine's rank() locally over the tracker's real rows for "watch") found two
// FoneFunShop spare parts among the top 10 real watches:
//   7th: "Rear Housing For Series 4 Apple Watch 44MM GPS Cellular LTE A2008" (£78) — a replacement back casing;
//   9th: "iBus S2 Tool For MFC Dongle Flash Apple Watch S2 & S3" (£143) — a repair tool.
// Both say "watch" only after "for" and never before it, but with three and four words between, and the rule only
// looked two words past "for". Now up to four count, in all three copies (api/worker.js forPart,
// api/lab/experiments/lib.js isAccessory, api/lab/experiments/own-engine.js partFor).
// Accessories are moved below real things, never removed. In-memory SQLite; no network.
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
  // The two leaks the 31 Dec 01:4x sweep found, as the tracker holds them.
  ['Rear Housing For Series 4 Apple Watch 44MM GPS Cellular LTE A2008', 'FoneFunShop', 78.00],
  ['iBus S2 Tool For MFC Dongle Flash Apple Watch S2 & S3', 'FoneFunShop', 143.00],
  // Real watches the parts sat among (7th and 9th of the top 10 in that sweep).
  ['Seiko 5 Sports Field series SRPG41K1 Men\u2019s Watch \u2013 39.4mm Black Dial Leather', 'Seiko', 249.00],
  ['Budi Smart Watch 10X 2.01 inch Large Display, IP65 Water Resistant, Bluetooth 5.0', 'Budi', 39.00],
  // Safe cases the wider window must not catch: the searched word before "for" keeps the thing real.
  ['Smeg Mini Kettle for travel', 'Smeg', 89.99],
  ['Casio Classic Digital Watch for Men with Resin Strap', 'Casio', 29.99],
  // The same sweep's "foundation" find: beekeeping wire (for fixing beeswax foundation sheets into frames) was the
  // cheapest "foundation" at £4.99 and topped real makeup foundations from £6.74. "wire" joins the accessory words.
  ['250g Galvanised Steel Foundation Wire', 'Simon The Beekeeper', 4.99],
  ['Essence I Love Flawless Skin Foundation 30ml', 'Essence', 6.74],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, 'cat', price, 'https://t.test/' + (i + 1), '', 'tomorrow', 'Free delivery');
  insF.run(i + 1, name, brand, 'cat'); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

const wa = await s('watch');
console.log('watch ->', wa.map(p => `${p.name.slice(0, 40)}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(wa.length === 5, 'nothing is removed: all 5 "watch" matches stay, the two parts included (got ' + wa.length + ')');
ok(wa.some(p => /Rear Housing/.test(p.name) && p.accessory), 'the spare back casing moves down: "watch" only comes three words after "for" (31 Dec 01:4x sweep, £78)');
ok(wa.some(p => /iBus S2 Tool/.test(p.name) && p.accessory), 'the repair tool moves down: "watch" only comes four words after "for" (31 Dec 01:4x sweep, £143)');
ok(wa.some(p => /Seiko/.test(p.name) && !p.accessory), 'a real watch stays real');
ok(wa.some(p => /Casio/.test(p.name) && !p.accessory), 'a watch "for Men" stays real: the word comes before "for"');
ok(wa[0] && !wa[0].accessory, 'a real watch comes first');
const ke = await s('kettle');
ok(ke.length === 1 && !ke[0].accessory, '"Smeg Mini Kettle for travel" still stays real with the wider window');

// The lab copy judges the same way (R&D trials grade live results with it).
ok(isAccessory('Rear Housing For Series 4 Apple Watch 44MM GPS Cellular LTE A2008', ['watch']), 'lab copy: the back casing is for a watch, not a watch');
ok(isAccessory('iBus S2 Tool For MFC Dongle Flash Apple Watch S2 & S3', ['watch']), 'lab copy: the repair tool is for a watch, not a watch');
ok(!isAccessory('Casio Classic Digital Watch for Men with Resin Strap', ['watch']), 'lab copy: a watch "for Men" stays real');
ok(!isAccessory('Smeg Mini Kettle for travel', ['kettle']), 'lab copy: the kettle before "for" stays real');

const fo = await s('foundation');
console.log('foundation ->', fo.map(p => `${p.name.slice(0, 40)}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(fo.length === 2, 'both "foundation" matches stay (got ' + fo.length + ')');
ok(fo[0] && /Essence/.test(fo[0].name) && !fo[0].accessory, 'the real makeup foundation comes first');
ok(fo.some(p => /Foundation Wire/.test(p.name) && p.accessory), 'beekeeping foundation wire moves down: wire for a thing is not the thing (31 Dec 01:5x sweep, £4.99)');
const wi = await s('foundation wire');
ok(wi.some(p => /Foundation Wire/.test(p.name) && !p.accessory), 'searching "foundation wire" keeps the wire real');

ok(isAccessory('250g Galvanised Steel Foundation Wire', ['foundation']), 'lab copy: foundation wire is not foundation');
ok(!isAccessory('250g Galvanised Steel Foundation Wire', ['foundation', 'wire']), 'lab copy: searching "foundation wire" keeps it real');
ok(!isAccessory('Vonhaus 3-Tier Wire Shelving Unit', ['shelving']), 'lab copy: "Wire Shelving" stays real — wire describes the searched thing');

// And the own engine's partFor, which ranked the sweep that found them (names arrive lowercased there).
ok(partFor('rear housing for series 4 apple watch 44mm gps cellular lte a2008', ['watch']), 'own engine: the back casing is a part');
ok(partFor('ibus s2 tool for mfc dongle flash apple watch s2 & s3', ['watch']), 'own engine: the repair tool is a part');
ok(!partFor('casio classic digital watch for men with resin strap', ['watch']), 'own engine: a watch "for Men" stays real');
ok(!partFor('smeg mini kettle for travel', ['kettle']), 'own engine: the kettle before "for" stays real');
ok(partFor('250g galvanised steel foundation wire', ['foundation']), 'own engine: foundation wire is a part — "wires?" joins the trailing words');
ok(!partFor('250g galvanised steel foundation wire', ['foundation', 'wire']), 'own engine: searching "foundation wire" keeps it real');

console.log(`${pass} passed, ${fail} failed`);
