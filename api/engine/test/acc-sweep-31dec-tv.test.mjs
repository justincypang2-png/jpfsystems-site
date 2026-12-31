// Leak fixes from the 31 Dec 2026 00:5x D1 sweep (sprint run) of never-swept HOURLY_QUERIES (hdmi cable, headphones,
// tv, hair dryer, vacuum cleaner and others ranked with the real worker over real feed rows; hdmi cable, headphones,
// hair dryer and vacuum cleaner came back clean). "tv" leaked twice, both above every real TV:
// 1) "Savio RC-07 do TV Samsung remote control IR Wireless TV. TV Tuner Pres" (£34.07) ranked FIRST — a remote is the
//    TV's accessory. Fix: the two-word phrase "remote control" joins ACC. Bare "remote" stays off: the same sweep read
//    real products whose names carry it as spec wording ("Targus Laser Presentation Remote", "LogiLink Cable Tester …
//    with remote unit", Microsoft Remote Desktop licences). Typing either word keeps remotes real ("tv remote",
//    "remote control car"), and the phrase is never read as a descriptor of the word after it ("Sony RMF-TX200E
//    remote control TV Press buttons" is the TV's remote, not a "remote-control TV").
// 2) "Gembird TV Standfuß mit Rollen 37 - 100 TVS-70T-02" (£558.48, a rolling TV stand) ranked SECOND — German writes
//    compounds as one word, so \bstand\b never fires. Fix: GERMAN_PART matches the stems read in the feeds
//    (standfuß/standfuss, halterung) as substrings; "ONEFORALL … TV Wandhalterung 77 Ultras" (£158.40) goes down too.
// In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
import { isAccessory } from '../../lab/experiments/lib.js';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const rows = [
  // The two 31 Dec "tv" leaks, the Sony remote the next-word forgiveness would have kept real, and real TVs.
  ['Savio RC-07 do TV Samsung remote control IR Wireless TV. TV Tuner Pres', 'Savio', 34.07],
  ['Gembird TV Standfuß mit Rollen 37 - 100 TVS-70T-02', 'Gembird', 558.48],
  ['ONEFORALL One for All TV Wandhalterung 77 Ultras', 'One For All', 158.40],
  ['Sony RMF-TX200E remote control TV Press buttons', 'Sony', 54.47],
  ['Samsung LH43BEHHLGKXXU TV 109.2 cm (43") 4K Ultra HD Smart TV Wi-Fi', 'Samsung', 468.28],
  ['Hisense 32A4STUK TV 81.3 cm (32") HD Smart TV Wi-Fi Black', 'Hisense', 199.00],
  // A real switch that comes WITH a remote stays real (the with-window), read in the same sweep.
  ['FDL 5 WAY HDMI 2.0 SWITCH WITH REMOTE CONTROL - 4K @ 60Hz', 'FDL', 24.30],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, 'cat', price, 'https://t.test/' + (i + 1), '', 'tomorrow', 'Free delivery');
  insF.run(i + 1, name, brand, 'cat'); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

const tv = await s('tv');
console.log('tv ->', tv.map(p => `${p.name.slice(0, 40)}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(tv.some(p => /Savio/.test(p.name) && p.accessory), 'a Samsung TV remote control is the TV\'s accessory (00:5x sweep: £34.07, ranked FIRST before)');
ok(tv.some(p => /Gembird/.test(p.name) && p.accessory), 'a TV Standfuß (German rolling stand) is the TV\'s accessory (00:5x sweep: £558.48, ranked SECOND before)');
ok(tv.some(p => /Wandhalterung/.test(p.name) && p.accessory), 'a TV Wandhalterung (German wall mount) is the TV\'s accessory');
ok(tv.some(p => /RMF-TX200E/.test(p.name) && p.accessory), 'a remote whose name says "remote control TV" is still the remote, not a remote-control TV');
ok(tv.some(p => /Samsung LH43/.test(p.name) && !p.accessory), 'a real Samsung TV stays real');
ok(tv.some(p => /Hisense/.test(p.name) && !p.accessory), 'a real Hisense TV stays real');
const realFirst = tv.findIndex(p => !p.accessory), accFirst = tv.findIndex(p => p.accessory);
ok(realFirst >= 0 && (accFirst < 0 || realFirst < accFirst), 'real TVs rank above the remotes and stands');

// Typing either word of the phrase keeps remotes real; a bundled remote after "with" never demotes its product.
ok(!isAccessory('Samsung AA59-00818A remote control IR Wireless TV Press buttons', ['tv', 'remote']), 'searching "tv remote" keeps a TV remote real');
ok(!isAccessory('Carrera RC Ferrari remote control car 1:16', ['remote', 'control', 'car']), 'searching "remote control car" keeps the toy car real');
ok(isAccessory('Carrera RC Ferrari remote control racing toy 1:16', ['tv']), 'the same phrase stays an accessory for an unrelated search');
const sw = await s('hdmi switch');
ok(sw.some(p => /FDL 5 WAY/.test(p.name) && !p.accessory), 'a switch sold WITH a remote control is the real thing (with-window)');

// Bare "remote" stays off the list: the sweep's real products keep their rank.
ok(!isAccessory('Targus Laser Presentation Remote wireless presenter Black. Grey', ['presenter']), 'a presentation remote is not demoted for the bare word "remote"');
ok(!isAccessory('LogiLink Cable Tester RJ11. RJ12 & RJ45. with remote unit', ['cable', 'tester']), 'a cable tester with a remote unit stays real');

// German substring matching needs the word stem, and typing it keeps the thing real.
ok(isAccessory('TERRA TERRA LCD Multifunktionsstandfuß V3.1 schwarz', ['lcd']), 'a Multifunktionsstandfuß (compound) is an accessory for "lcd"');
ok(!isAccessory('Gembird TV Standfuß mit Rollen 37 - 100 TVS-70T-02', ['tv', 'standfuß']), 'typing "standfuß" keeps stands real');

console.log(`${pass} passed, ${fail} failed`);
