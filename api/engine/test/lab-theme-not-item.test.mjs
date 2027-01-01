// Tests for the Sandbox's "theme, not the item" rule (a shirt or mug with the searched word on it is not the thing).
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
import exp, { themeOf, PROBES, probeFor, brandsOf } from '../../lab/experiments/theme-not-item.js';
import { EXPERIMENTS } from '../../lab/experiments/index.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } };

// The rule on its own, with the real names from the 14 Dec live check and sweep.
ok(themeOf('Bullseye TV Game Show Custom Dart Shirt', ['tv']) === 'shirt', 'the dart shirt is not a TV (14 Dec 01:55 live check)');
ok(themeOf('Watch Me Grow Photo Blanket', ['watch']) === 'blanket', 'the photo blanket is not a watch');
ok(themeOf('Samsung 43 inch Crystal UHD 4K Smart TV', ['tv']) === null, 'a real TV stays');
ok(themeOf('Striped Shirt Dress', ['dress']) === null, 'a shirt dress stays in a dress search: "shirt" comes before "dress"');
ok(themeOf('Linen Dress Shirt', ['shirt']) === null, 'a searched theme word is never a reason to drop');
ok(themeOf('Casio Classic Watch with Gift Card', ['watch']) === null, '"with" between them means it comes with a card, so it stays');
ok(themeOf('Kettle and Toaster Set', ['kettle']) === null, 'no theme word: stays');
ok(themeOf('Funny Kettle Mug', ['kettle']) === 'mug', 'a kettle mug is a mug');
ok(themeOf('Smeg Kettle Cream', ['tv']) === null, 'the searched word missing: no opinion');
ok(themeOf('Monitor Lizard T-Shirt', ['t-shirt']) === null, 'searching t-shirt keeps t-shirts');
ok(themeOf('Air Fryer Recipe Book', ['air', 'fryer']) === 'book', 'two-word searches work: a recipe book is not an air fryer');
// Real names from tracked_products that the first version got wrong (checked 14 Dec, 04:00 R&D run).
ok(themeOf('Cotton Jersey Baby Blanket, Sky Blue Hare Print', ['baby', 'blanket']) === null, '"print" is a pattern, not a poster: the blanket stays');
ok(themeOf('Hy Liza Dog Print Waterproof Dog Coat', ['dog', 'coat']) === null, 'a dog-print dog coat is a dog coat');
ok(themeOf('House of Games Card Game', ['board', 'game']) === null, 'a card game is a game: "game" comes again after "card"');
ok(themeOf('Hannspree HannsNote2 e-book reader Touchscreen 64 GB', ['reader']) === null, 'an e-book reader is not a book');
ok(themeOf('Hannspree HannsNote2 e-book reader', ['e-book', 'reader']) === null, 'searching e-book reader keeps it');
ok(themeOf('Bullseye TV Game Show Custom Dart Shirt', ['game']) === 'shirt', 'still catches the shirt when the searched word is before it');
ok(themeOf('Paperback Dictionary', ['card']) === null, 'whole words only');
ok(themeOf('Cat Reflective Collar Charm - Ninja', ['cat']) === null, 'a charm for a cat collar is a cat accessory (07:17 probe, 14 Dec)');
ok(themeOf('Cat Face Socks-Kids (Age 2-6)', ['cat']) === 'socks', 'cat-face socks are still merchandise');
ok(themeOf('Dog Bed Blanket', ['dog']) === null, 'a blanket for a dog bed stays in a dog search');
ok(themeOf('Gingham Lambswool Baby Blanket', ['baby']) === null, 'a baby blanket stays in a baby search (09:35 check, 14 Dec)');
ok(themeOf('White Stay-on Towelling Premature Baby Socks', ['baby']) === null, 'baby socks stay in a baby search');
ok(themeOf('High Contrast Baby Book - British Animals', ['kids', 'baby']) === null, 'who-it-is-for words only: keeps everything');
ok(themeOf('Funny Baby Monitor Tee', ['baby', 'monitor']) === 'tee', 'baby monitor search still drops a tee');
ok(themeOf('Universal Bike Wheel Magnet', ['bike']) === null, 'a wheel magnet is a bike part');
ok(themeOf('E-Bike Speed Sensor Magnet 6-Bolt R24', ['bike']) === null, 'a speed sensor magnet is a bike part');
ok(themeOf('Tea Infuser Mug Gift For One', ['tea']) === null, 'a tea infuser mug is for tea');
ok(themeOf('Abercrombie & Fitch Boys World Champion Bike T-Shirt in Beige', ['bike']) === 't-shirt', 'a bike t-shirt is still merchandise');

// The whole run on a small database.
const db = new DatabaseSync(':memory:');
for (const s of readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(x => x.trim()).filter(Boolean)) db.exec(s);
const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); } }; } };
const at = d => new Date(Date.now() - d * 864e5).toISOString();
db.prepare("INSERT INTO shop_routes (id, name, site, delivery, cutoff, fee) VALUES ('ws', 'Watch Shop', 'https://ws.test', 'next_day', '14:00', '£3.95')").run();
const add = (id, name, price) => db.prepare('INSERT INTO tracked_products (id, shop, name, price, stock, url, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, 'ws', name, price, 'in', 'https://ws.test/p/' + id, at(3), at(0));
add('ws:1', 'Casio Digital Watch', 24.99); add('ws:2', 'Watch Collector Poster', 9.99);
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'ws', 'shopify', 'ok', 2)").run(at(0));
const r = await exp.run({ env: { DB: D1 }, q: 'watch' });
ok(r.ok && r.summary.checked === 2 && r.summary.flagged === 1 && r.items.length === 1 && r.items[0].name === 'Casio Digital Watch', 'a real run leaves out the poster and keeps the watch — ' + JSON.stringify(r.summary));
ok(/1 of 2 NoLag Direct results would be left out/.test(r.verdict) && /Watch Collector Poster/.test(r.verdict), 'the verdict names what would be left out so JP can check it');
const none = await exp.run({ env: { DB: D1 }, q: 'kettle' });
ok(none.ok && none.items.length === 0 && /nothing to check/.test(none.verdict), 'no results: says there was nothing to check');
// The probe (05:35 R&D run, 14 Dec): one theme-prone search per trial, reported next to the main one.
const pr = await exp.run({ env: { DB: D1 }, q: 'kettle', probe: 'watch' });
ok(pr.ok && pr.items.length === 0 && pr.summary.probe === 'watch' && pr.summary.probeChecked === 2 && pr.summary.probeFlagged === 1 && /Watch Collector Poster/.test(pr.summary.probeNames), 'the probe search is checked and its left-out names reported — ' + JSON.stringify(pr.summary));
ok(/Probe "watch": 1 of 2 would be left out/.test(pr.verdict), 'the verdict says what the probe found — ' + pr.verdict);
const same = await exp.run({ env: { DB: D1 }, q: 'watch', probe: 'watch' });
ok(same.summary.probe === null && !/Probe/.test(same.verdict), 'no probe when it is the same search as the trial');
const off = await exp.run({ env: { DB: D1 }, q: 'watch', probe: '' });
ok(off.summary.flagged === 1 && off.summary.probe === null, 'the main result is unchanged without a probe');
// 27 Dec (19:36 R&D run): the searched word as the maker's name, from the 19:17 "penguin" probe and the tracked brands.
ok(themeOf('Original Penguin Blocked Performance Tennis T-Shirt - Blue Grotto', ['penguin'], 'Original Penguin') === null, 'an Original Penguin T-shirt is the brand, not a penguin print');
ok(themeOf('Fox Head Heavyweight SS Tee', ['fox'], 'Fox') === null, 'a Fox brand tee stays for "fox"');
ok(themeOf('Unicorn Callan Rydz 2025 Dart Shirt', ['unicorn'], 'Unicorn') === null, 'a Unicorn darts shirt stays for "unicorn"');
ok(themeOf('Fox Socks-Kids (Age 2-6)', ['fox'], 'IzzyBee') === 'socks', 'fox socks from another brand are still left out');
ok(themeOf('Original Penguin Blocked Performance Tennis T-Shirt - Blue Grotto', ['penguin']) === 't-shirt', 'without a brand the old rule applies');
ok(themeOf('Bee Happy Mug', ['bee'], 'Beehive Gifts') === 'mug', 'a brand only containing the word inside a longer word does not count');
{ add('ws:3', 'Club Watch Poster', 5); db.prepare("UPDATE tracked_products SET brand = 'Watch Club' WHERE id = 'ws:3'").run();
  const m = await brandsOf({ DB: D1 }, [{ url: 'https://ws.test/p/ws:3', shopId: 'ws' }, { url: 'https://ws.test/p/ws:2', shopId: 'ws' }]);
  ok(m.get('https://ws.test/p/ws:3') === 'Watch Club' && !m.has('https://ws.test/p/ws:2'), 'brands are read from the tracked products');
  const r3 = await exp.run({ env: { DB: D1 }, q: 'watch', probe: '' });
  ok(r3.summary.checked === 3 && r3.summary.flagged === 1 && !/Club Watch/.test(r3.summary.flaggedNames), 'a run keeps the poster whose brand is the searched word — ' + JSON.stringify(r3.summary));
  const bad = await brandsOf({ DB: { prepare() { throw new Error('down'); } } }, [{ url: 'x', shopId: 'ws' }]);
  ok(bad.size === 0, 'a failed brand read is ignored'); }
ok(PROBES.length >= 6 && PROBES.every(x => typeof x === 'string' && x), 'there is a list of probe searches');
// 18 Dec (00:35 R&D run): wrong catches found by running the rule over real names for 11 new probe words.
ok(themeOf('Golf Tee and Ball Holder with Carabiner Hook Holder Clasp in Yellow', ['golf']) === null, 'a golf tee is golf kit, not a T-shirt');
ok(themeOf('Guess Boys Bear Golf Club Hoodie in Brown', ['golf']) === 'hoodie', 'a golf hoodie is still left out');
ok(themeOf('Maplin Lightning Camera Download Adapter SD / MicroSD Card Reader & USB-A Port', ['camera']) === null, 'an SD card reader is not a greetings card');
ok(themeOf('Camera Birthday Card', ['camera']) === 'card', 'a camera birthday card is still left out');
ok(themeOf('Rhinegold Ladies Performance Horse Riding Socks', ['horse']) === null, 'riding socks are riding kit');
ok(themeOf('HKM Hobby Horse Fly Rug Mesh Neck Blanket Toy', ['horse']) === null, 'a blanket that is a horse rug is horse kit');
ok(themeOf('Fendi Boys Horse Print T-Shirt in White', ['horse']) === 't-shirt', 'a horse-print T-shirt is still left out');
ok(PROBES.length === 48 && new Set(PROBES).size === 48 && ['golf', 'horse', 'camera'].every(w => PROBES.includes(w)), 'one probe word per hour, none repeated');
// 18 Dec (18:35 R&D run): the 18:17 "reindeer" probe left out a reindeer baby comforter, which is a reindeer soft toy.
ok(themeOf('Reindeer Plush Comforter Blanket', ['reindeer']) === null, 'a plush reindeer comforter is a reindeer toy');
ok(themeOf('MiniDream Soft Baby Comforter Blanket - Pink Bunny', ['bunny']) === null, 'a bunny named after the blanket is not caught');
ok(themeOf('Reindeer Fleece Blanket', ['reindeer']) === 'blanket', 'a plain reindeer blanket is still left out');
ok(themeOf('Reindeer Christmas Card', ['reindeer']) === 'card', 'a reindeer card is still left out');
// 23 Dec (23:35 R&D run): the 23:17 "christmas" probe left out Christmas cards and present toppers; an occasion search wants them.
ok(themeOf('Blank Christmas Gift Card With Envelope', ['christmas']) === null, 'a Christmas card stays in a christmas search');
ok(themeOf('Glick Christmas Sprigs Present Toppers', ['christmas']) === null, 'present toppers stay in a christmas search');
ok(themeOf('Happy Birthday Mug', ['birthday']) === null, 'a birthday mug stays in a birthday search');
ok(themeOf('Kids Christmas Jumper', ['kids', 'christmas']) === null, 'who-for plus occasion words keep everything');
ok(themeOf('Christmas Tree Card', ['christmas', 'tree']) === 'card', 'a christmas tree search still drops a card');
ok(themeOf('Gift Bag Card', ['gift', 'bag']) === 'card', '"gift" alone does not make an occasion search');
ok(themeOf('Reindeer Christmas Card', ['reindeer']) === 'card', 'a reindeer search still drops a Christmas card');
// 27 Dec (10:35 R&D run): wrong catches found by running the rule over 6,000 real names for 23 new probe words.
ok(themeOf('Gray Nicolls Matrix V2 Cricket Shirt Adult', ['cricket']) === null, 'a cricket shirt is cricket kit');
ok(themeOf('Hrc+ Merino Wool Cycling Socks', ['cycling']) === null, 'cycling socks are cycling kit');
ok(themeOf('SuperTee Carter Rugby Kicking Tee', ['rugby']) === null, 'a rugby kicking tee is rugby kit');
ok(themeOf('Tommy Hilfiger Boys Rugby Sweatshirt in Beige', ['rugby']) === 'sweatshirt', 'a rugby sweatshirt is still left out');
ok(themeOf('Rhino South Africa Supporters Mini Rugby Ball Keyring', ['rugby']) === 'keyring', 'a rugby keyring is still left out');
ok(themeOf('Bullseye TV Game Show Custom Dart Shirt', ['tv']) === 'shirt', 'the dart shirt is still left out for tv');
ok(themeOf('GIGABYTE Radeon RX 9070 XT GAMING OC 16G Graphics Card', ['gaming']) === null, 'a graphics card is not a greetings card');
ok(themeOf('Ortofon Concorde Music Red Moving Magnet Cartridge', ['music']) === null, 'a moving magnet cartridge is a record-player part');
ok(themeOf('Digby & Fox Cushion Web Slip Lead', ['fox']) === null, 'a cushion web lead is a dog lead');
ok(themeOf('Cuddly Elephant Blanket 32cm - 100% Recycled', ['elephant']) === null, 'a cuddly elephant comforter is a soft toy');
ok(themeOf('Elephant Family Mug, Large', ['elephant']) === 'mug', 'an elephant mug is still left out');
ok(themeOf('Mini Rodini Unisex Organic Cotton Elephant T-Shirt', ['elephant']) === 't-shirt', 'an elephant T-shirt is still left out');
{ const a = probeFor(new Date('2026-12-27T10:17:00Z')), b = probeFor(new Date('2026-12-28T10:17:00Z'));
  ok(PROBES.includes(a) && PROBES.includes(b) && a !== b, `the same hour gets a different probe the next day (${a}, ${b})`); }
// 1 Jan (03:35 R&D run): the 03:17 "slippers" trial showed a nail polish whose colour is called "Ballet Slippers".
ok(themeOf('Essie Nail Lacquer 6 Ballet Slippers 13.5ml', ['slippers']) === 'shade', 'a polish colour called Ballet Slippers is not slippers');
ok(themeOf('Halo Mermaid Gel Polish 8ml', ['mermaid']) === 'shade', 'a gel polish called Mermaid is not a mermaid item');
ok(themeOf('Glitterbels Hazelnut Latte Gel Polish 8ml', ['latte']) === 'shade', 'a latte-coloured polish is not a latte');
ok(themeOf('Essie Nail Lacquer 6 Ballet Slippers 13.5ml', ['essie', 'ballet', 'slippers']) === null, 'searching the polish by name still finds it');
ok(themeOf('Essie Nail Lacquer 6 Ballet Slippers 13.5ml', ['nail', 'polish']) === null, 'a nail polish search keeps polishes');
ok(themeOf('Nails Inc. Salted Caramel Scented Rapid Nail Polish Remover Pot 50ml', ['caramel']) === null, 'a remover is judged the normal way');
ok(themeOf('Givenchy L\'Interdit Eau De Parfum & Lipstick Gift Set 50ml', ['perfume', 'gift', 'set']) === null, 'a perfume and lipstick set is not a shade');
ok(themeOf('Dunlop Mens Ballet Slippers Navy', ['slippers']) === null, 'real slippers stay');
ok(themeOf('The Ordinary Niacinamide 5% Face & Body Emulsion 100ml', ['face']) === null, 'a skincare emulsion is not paint');
// 1 Jan (10:35 R&D run): franchise and character searches want the merchandise.
ok(themeOf('Monnalisa Girls Disney Toy Story Best Friends T-Shirt in Ivory', ['disney'], 'Monnalisa') === null, 'a Disney T-shirt stays for "disney"');
ok(themeOf('Adidas Marvel Spider-Man Socks Kids - Black/Dark Blue/White KR2366', ['marvel'], 'Adidas') === null, 'Marvel socks stay for "marvel"');
ok(themeOf('Childsplay Beeswax Crayons Kids Paw Patrol Bundle (Colouring Book, 2 Activity Packs)', ['paw', 'patrol']) === null, 'a Paw Patrol colouring bundle stays');
ok(themeOf('Harry Potter Travel Mug 295ml', ['harry', 'potter', 'mug']) === null, 'a Harry Potter mug stays for "harry potter mug"');
ok(themeOf('Star Wars Darth Vader T-Shirt', ['star', 'wars']) === null, 'a Star Wars T-shirt stays for "star wars"');
ok(themeOf('Frozen Peas Fridge Magnet', ['frozen', 'peas']) === 'magnet', '"frozen" is not a franchise word, so a magnet is still left out');
ok(themeOf('Bullseye TV Game Show Custom Dart Shirt', ['tv']) === 'shirt', 'ordinary searches are unchanged');
ok(themeOf('Brain Train Logic Puzzles', ['train']) === 'puzzles', 'a puzzle book is not a train');
ok(themeOf('Wars Of The Roses Poster', ['roses']) === 'poster', '"wars" alone is not star wars');
ok(PROBES.includes('disney') && PROBES.includes('paw patrol'), 'franchise probes re-check the fix');
ok(EXPERIMENTS['theme-not-item'] === exp, 'the lab lists the experiment');
console.log(`${pass} passed, ${fail} failed`); if (fail) process.exit(1);
