// Leak fix from the 1 Jan 2027 10:5x sprint run's offline D1 sweep: "tv" was answered FIRST by three Clementoni
// jigsaw puzzles — "Clementoni Batman Jigsaw puzzle 1000 pc(s) Television/films" (£38.15), "Frozen 2 … 60 pc(s)
// Television/films" (£34.96) and "Harry Potter … 104 pc(s) Television/films" (£39.43) — above the first real TV
// (Samsung HG50Q60AAEU, £654.14). "Television" appears ONLY in the feed's genre column, which the Awin import writes
// after the piece count: a 10:5x read of all 649 "pc(s)" rows in products showed every such tail is a descriptor
// (a genre, a colour, a shape — "Cartoons", "Comics", "Black", "White Rectangle") and the thing itself is always
// named BEFORE the count ("Jigsaw puzzle", "ink cartridge", "port dust cover"). The new tailOnly rule (worker.js and
// lab/experiments/lib.js): a row whose every searched-word match sits after the count is the tail's subject, never
// the searched thing, and moves below real things — never removed.
// In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
const { default: worker } = await import('../../worker.js');
const { isAccessory } = await import('../../lab/experiments/lib.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
// Real rows read from D1 at 10:5x on 1 Jan 2027 (name, brand, cat, price), IT-Supplies (UK) feed.
const PUZZLE_LEAF = 'Default Category>Gaming & Gadgets>Others>board & desktop games>puzzles';
const rows = [
  ['Clementoni Batman Jigsaw puzzle 1000 pc(s) Television/films', 'Clementoni', PUZZLE_LEAF, 38.15],
  ['Clementoni Frozen 2 Jigsaw puzzle 60 pc(s) Television/films', 'Clementoni', PUZZLE_LEAF, 34.96],
  ['Clementoni Harry Potter Jigsaw puzzle 104 pc(s) Television/films', 'Clementoni', PUZZLE_LEAF, 39.43],
  ['Clementoni Paw Patrol Jigsaw puzzle 104 pc(s) Cartoons', 'Clementoni', PUZZLE_LEAF, 35.72],
  ['Samsung HG50Q60AAEU 127 cm (50") 4K Ultra HD Smart TV Black 20…', 'Samsung', 'Default Category>Audio Visual>AV & Accessories>Televisions & Accessories>Televisions>Hospitality TVs>PCHub Root>Audio Vi', 654.14],
  ['KMP H11 ink cartridge 1 pc(s) Black', 'KMP', 'Printer Consumables', 39.72],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, cat, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, cat, price, 'https://t.test/' + (i + 1), 'in', 'later', 'Free delivery');
  insF.run(i + 1, name, brand, cat); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

// "tv": every genre-tail puzzle moves down; the real TV ranks above them all.
const tv = await s('tv');
const puzzles = tv.filter(x => x.name.includes('Jigsaw'));
ok(puzzles.length === 3 && puzzles.every(x => x.accessory), 'all three Television/films jigsaws move down for "tv"');
const realTv = tv.find(x => x.name.includes('HG50Q60AAEU'));
ok(realTv && !realTv.accessory, 'the real Samsung TV stays real');
ok(tv.indexOf(realTv) < tv.findIndex(x => x.accessory), 'the real TV ranks above every genre-tail puzzle');

// A theme search keeps its merchandise: the theme is written before the count.
const paw = await s('paw patrol');
ok(paw.some(x => x.name.includes('Paw Patrol') && !x.accessory), '"paw patrol" keeps its jigsaw real');

// A searched word before the count keeps the row real: the KMP cartridge IS black ink.
const ink = await s('black ink');
const kmp = ink.find(x => x.name.includes('KMP H11'));
ok(kmp && !kmp.accessory, '"black ink" keeps "KMP H11 ink cartridge 1 pc(s) Black" real');

// The lab judges the same names the same way (lab/experiments/lib.js).
ok(isAccessory('clementoni batman jigsaw puzzle 1000 pc(s) television/films', ['television']) === true, 'lib: the genre tail never makes a puzzle a television');
ok(!isAccessory('clementoni paw patrol jigsaw puzzle 104 pc(s) cartoons', ['paw', 'patrol']), 'lib: a theme before the count stays real');
ok(!isAccessory('kmp h11 ink cartridge 1 pc(s) black', ['black', 'ink']), 'lib: ink before the count stays real for "black ink"');

console.log(`${pass} passed, ${fail} failed`);
