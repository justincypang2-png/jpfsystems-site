// Leak fix from the 1 Jan 2027 08:5x sprint run, chasing the 07:5x D1 sweep's noted leftover: "iphone" led with
// "eSTUFF 50 pcs. iPhone 15 Screen" (£184.93 — a trade lot of fifty replacement screens, category only
// "PC Components>Other") above every real phone (Apple iPhone 15 128GB - Blue £612.83 the cheapest). The feeds hold
// four more of the family at the same £184.93, and some arrive cut before any part word — "eSTUFF 50 pcs. iPhone 15
// Pro Mx" (read from D1 at 08:5x) — so no ACC word can catch them all; the lot shape has to. The new TRADELOT rule
// (worker.js and lab/experiments/lib.js): a count of pieces right BEFORE a model-numbered device ("50 pcs. iPhone 15")
// is a lot of parts FOR that device, never the device. Every real multipack in the feeds writes the count AFTER the
// thing — "LogiLink Modular Plug RJ45 Cat.6 UTP. pass through. 50 pcs." (£11.66), "Jabra Ear gels. 10 pcs" (£24.31),
// same 08:5x read — so those stay real, and a shopper who searched a protective word ("iphone screen") wants the
// part, so the lots stay real for them too.
// In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
// Real rows read from D1 at 08:5x on 1 Jan 2027 (name, brand, cat, price), IT-Supplies (UK) feed.
const LOT_LEAF = 'Default Category>PC Components>Other>PCHub Root>PC Components>Other';
const PHONE_LEAF = 'Default Category>Storage>Telecom & Navigation>Mobile & Accessories>Smartphones>PCHub Root>Storage>Telecom & Navigation>M';
const rows = [
  ['eSTUFF 50 pcs. iPhone 15 Screen', 'eSTUFF', LOT_LEAF, 184.93],
  ['eSTUFF 50 pcs. iPhone 15 Pro Mx', 'eSTUFF', LOT_LEAF, 184.93],
  ['Apple iPhone 15 128GB - Blue', 'Apple', PHONE_LEAF, 612.83],
  ['Apple iPhone 16 128GB Black', 'Apple', PHONE_LEAF, 747.07],
  ['LogiLink Modular Plug RJ45 Cat.6 UTP. pass through. 50 pcs.', 'Logilink', 'Default Category>PC Components>Cables & Adaptors>Wire Connectors>PCHub Root>PC Components>Cables & Adaptors>Wire Connect', 11.66],
  ['Jabra Ear gels. 10 pcs', 'Jabra', 'Default Category>Audio Visual>AV & Accessories>Televisions & Accessories>audio equipment parts & accessories>Portable Au', 24.31],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, cat, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, cat, price, 'https://t.test/' + (i + 1), 'in', 'later', 'Free delivery');
  insF.run(i + 1, name, brand, cat); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

// "iphone": both trade lots move down; every real phone ranks above every lot.
const p = await s('iphone');
ok(p.length >= 4, `iphone finds the lots and the phones (got ${p.length})`);
ok(p.filter(x => x.name.includes('50 pcs')).length === 2 && p.filter(x => x.name.includes('50 pcs')).every(x => x.accessory), 'both eSTUFF 50 pcs. lots move down as parts lots');
ok(p.filter(x => x.name.includes('128GB')).every(x => !x.accessory), 'both real Apple phones stay real');
const firstAcc = p.findIndex(x => x.accessory), lastReal = p.map(x => !!x.accessory).lastIndexOf(false);
ok(firstAcc === -1 || firstAcc > lastReal, 'every real phone ranks above every trade lot');

// A shopper searching the part keeps the lots real: "iphone screen" wants screens.
const sc = await s('iphone screen');
ok(sc.filter(x => x.name.includes('50 pcs. iPhone 15 Screen')).every(x => !x.accessory), 'searching "iphone screen" keeps the screen lot real');

// A count AFTER the thing is a real multipack: the RJ45 plugs and the ear gels stay real.
const rj = await s('rj45 plug');
ok(rj.some(x => x.name.includes('Modular Plug')) && rj.filter(x => x.name.includes('Modular Plug')).every(x => !x.accessory), 'the 50-pack of RJ45 plugs stays real for "rj45 plug"');
const eg = await s('ear gels');
ok(eg.some(x => x.name.includes('Ear gels')) && eg.filter(x => x.name.includes('Ear gels')).every(x => !x.accessory), 'the 10-pack of ear gels stays real for "ear gels"');

console.log(`${pass} passed, ${fail} failed`);
