// Leak fix from the 31 Dec 2026 14:5x D1 sweep (sprint run): 13 never-swept HOURLY_QUERIES (baby wipes, yoga mat,
// perfume gift set, electric toothbrush, hair dryer, board game, headphones, face moisturiser, running shoes, matcha,
// advent calendar, protein powder, nappies) ranked with the real worker over that hour's real feed rows. One leak:
// "Fujifilm Instax mini LiPlay - Matcha Green VN EX D 1/5\" 2560 x…" (£143.52, feed category "Instant Print Cameras")
// was the feeds' ONLY answer for "matcha" — an instant camera in the shade "Matcha Green", shown as a real result for
// a tea search. A searched word written between a separator and a plain colour ("- Matcha Green") is the product's
// colour, never the product, so it is demoted (colourNamed, worker.js and the lab copy). The shape is strict: a
// spaced dash must come right before the searched word and a base colour right after it, so "Kettle White" and
// "Watch Black" (product, then its colour, no dash) stay real, a comma stays a list (real chargers say "… charger
// Headset, Smartphone Black …" — the devices they charge plus the colour, caught by the first full-suite run of this
// test), and "<colour> tea/powder/blend/latte" is the drink.
// The rest of the sweep was clean and is pinned here: "yoga mat" already leads with the real £33 Warrior II mat (the
// £9.50 Carry Strap demoted by "strap"), hair dryers, board games, earphones, running shoes and protein powder all
// real; baby wipes, perfume gift set, electric toothbrush, face moisturiser, advent calendar and nappies had no feed
// rows at all. In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
import { isAccessory } from '../../lab/experiments/lib.js';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const rows = [
  // The 14:5x "matcha" leak, with a real matcha product of the shape shops sell (none in the feeds yet) as the control.
  ['Fujifilm Instax mini LiPlay - Matcha Green VN EX D 1/5" 2560 x', 'Fujifilm', 143.52],
  ['Clearspring Organic Japanese Matcha Green Tea Powder 40g', 'Clearspring', 12.99],
  // The clean rest of the sweep, pinned: the strap stays demoted below the real mat, real things stay real.
  ['Fitness Mad Yoga Mat Carry Strap', 'Fitness Mad', 9.5],
  ['Fitness Mad Warrior II Plus Yoga Mat 6mm', 'Fitness Mad', 33],
  ['Wahl PowerPik 2 Hair Dryer 1500W', 'Wahl', 30.79],
  ['Paddington Sightseeing Board Game', 'Paddington', 19.99],
  ['Sandberg Saver Earphones', 'Sandberg', 13.99],
  ['Salomon Thundercross Running Shoes', 'Salomon', 70],
  ['Awesome Protein Powder', 'Awesome', 36],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, 'cat', price, 'https://t.test/' + (i + 1), '', 'tomorrow', 'Free delivery');
  insF.run(i + 1, name, brand, 'cat'); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];
const at = (list, part) => list.findIndex(p => p.name.includes(part));

// "matcha": the camera in the "Matcha Green" shade is demoted; the real matcha green tea powder leads.
const m = await s('matcha');
ok(m[at(m, 'Instax')].accessory, 'Fujifilm Instax "- Matcha Green" (a camera in that shade) is demoted for "matcha"');
ok(!m[at(m, 'Clearspring')].accessory && at(m, 'Clearspring') < at(m, 'Instax'), 'real Matcha Green Tea Powder is real and ranks above it');

// The lab copy agrees, and the guard rails hold.
ok(isAccessory('Fujifilm Instax mini LiPlay - Matcha Green VN EX D 1/5" 2560 x', ['matcha']), 'lab copy demotes the colour-named camera');
ok(!isAccessory('Clearspring Organic Japanese Matcha Green Tea Powder 40g', ['matcha']), 'matcha green tea powder stays real (colour + tea is the drink)');
ok(!isAccessory('Teapigs - Matcha Green Tea 30 Servings', ['matcha']), 'a brand-dash before "Matcha Green Tea" still reads as the drink');
ok(!isAccessory('Russell Hobbs Kettle White 1.7L 3kW', ['kettle']), '"Kettle White" (the product, then its colour, no dash) stays a real kettle');
ok(!isAccessory('Casio Collection Watch Black', ['watch']), '"Watch Black" (the product, then its colour, no dash) stays a real watch');
ok(!isAccessory('Sony WH-CH520 Headphones - Blue', ['headphones']), '"Headphones - Blue" stays real (the dash sits before the colour, not the searched word)');
ok(!isAccessory('Instax mini LiPlay - Matcha Green', ['matcha', 'green']), 'typing the colour ("matcha green") keeps colour-named items real');
ok(!isAccessory('Belkin WIA011HQBK mobile device charger Headset, Smartphone Black USB Wireless charging', ['smartphone', 'charger']),
  'a comma is a list, not a colour position: "… Headset, Smartphone Black …" stays a real charger');

// The clean rest of the sweep, pinned so the next change can't silently undo it.
const y = await s('yoga mat');
ok(!y[at(y, 'Warrior')].accessory, 'Fitness Mad Warrior II Plus Yoga Mat is real for "yoga mat"');
ok(y[at(y, 'Strap')].accessory && at(y, 'Warrior') < at(y, 'Strap'), 'the £9.50 Carry Strap stays demoted below the real mat');
for (const [q, part] of [['hair dryer', 'PowerPik'], ['board game', 'Paddington'], ['headphones', 'Sandberg'], ['running shoes', 'Thundercross'], ['protein powder', 'Awesome']]) {
  const list = await s(q);
  ok(list.length && !list[at(list, part)].accessory, `"${q}" keeps ${part} a real result`);
}

console.log(`${pass} passed, ${fail} failed`);
