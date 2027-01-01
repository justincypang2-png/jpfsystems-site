// Tests for the Sandbox's "own engine" search over the tracker's products.
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
import own, { rank, joinPlugs, buildIndex, lookup, addLayers, mergeLayers, keysOf, otherThing, goesWith, vatFix, variantsOf, notACandle, flavourOnly, lipNotSun, notPlainHdmi, notPlainUsbC, searchWords, describedItem } from '../../lab/experiments/own-engine.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } };
const db = new DatabaseSync(':memory:');
for (const s of readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(x => x.trim()).filter(Boolean)) db.exec(s);
const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); } }; } };
const now = new Date().toISOString(), old = new Date(Date.now() - 5 * 864e5).toISOString();
db.prepare("INSERT INTO shop_routes (id, name, site, delivery, cutoff, fee) VALUES ('uh', 'Umbrella Heaven', 'https://uh.test', 'next_day', '14:00', '£4.95, free over £40')").run();
db.prepare("INSERT INTO shop_routes (id, name, site, delivery, cutoff, fee) VALUES ('gw', 'Garden Things', 'https://gw.test', 'next_day', '13:00', '')").run();
db.prepare("INSERT INTO shop_routes (id, name, site, delivery, cutoff, fee) VALUES ('zz', 'Not Read Lately', 'https://zz.test', 'next_day', '13:00', '')").run();
db.prepare("INSERT INTO shop_routes (id, name, site, delivery, cutoff, fee, hidden) VALUES ('hd', 'Hidden Shop', 'https://hd.test', 'next_day', '13:00', '', 1)").run();
const add = (id, shop, name, price, stock = 'in', seen = now) => db.prepare('INSERT INTO tracked_products (id, shop, name, price, stock, url, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, shop, name, price, stock, 'https://' + shop + '.test/p/' + id, seen);
add('uh:1', 'uh', 'Golf umbrella, black', 29.99); add('uh:2', 'uh', 'Compact umbrella', 45); add('uh:3', 'uh', 'Umbrella cover strap', 3.5);
add('gw:1', 'gw', 'Garden umbrella stand', 19); add('gw:2', 'gw', 'Kids umbrella', 9, 'out'); add('gw:3', 'gw', 'Old umbrella', 5, 'in', new Date(Date.now() - 20 * 864e5).toISOString()); add('uh:4', 'uh', 'Steady umbrella', 15, 'in', new Date(Date.now() - 20 * 864e5).toISOString()); add('zz:1', 'zz', 'Stale shop umbrella', 2);
add('hd:1', 'hd', 'Hidden umbrella', 1);
for (const sh of ['uh', 'hd']) db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, ?, 'shopify', 'ok', 3)").run(now, sh);
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'gw', 'sitemap', 'ok', 3)").run(now);
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'zz', 'shopify', 'ok', 3)").run(old);
db.prepare("INSERT INTO tracked_prices (pid, ts, price, stock) VALUES ('uh:1', ?, 34.99, 'in'), ('uh:1', ?, 29.99, 'in')").run(old, now);
const r = await own.run({ env: { DB: D1 }, q: 'umbrella' });
const names = r.items.map(i => i.name);
ok(r.ok && r.tracked === 2 && names.includes('Golf umbrella, black') && names.includes('Compact umbrella'), 'finds tracked products for the words searched');
ok(!names.includes('Kids umbrella') && !names.includes('Old umbrella') && !names.includes('Hidden umbrella') && !names.includes('Stale shop umbrella'), 'leaves out sold-out items, sitemap-shop products not seen for 2 weeks, shops not read in 3 days and shops JP hid');
ok(names.includes('Steady umbrella'), 'a Shopify shop read in full today keeps its unchanged products, however long ago they were first saved');
const golf = r.items.find(i => i.name.startsWith('Golf')), compact = r.items.find(i => i.name === 'Compact umbrella');
ok(golf.total === 34.94 && golf.feeKnown && compact.total === 45 && golf.was === 34.99, 'total includes the shop’s delivery charge (free over £40), and a price that fell shows its old price');
ok(!names.includes('Umbrella cover strap') && !names.includes('Garden umbrella stand'), 'accessories (a strap, a stand) stay out of an umbrella search');
ok(r.items.every(i => i.arrives) && /products from 1 of the 2 shops/.test(r.verdict), 'every result has an arrival day and the verdict says how many shops it drew on');
ok((await own.run({ env: { DB: D1 }, q: '' })).ok === false, 'an empty search asks what you’re looking for');
const sorted = rank([{ name: 'Blue umbrella', price: 20, delivery: 'next_day', cutoff: '23:59', fee: '£2' }, { name: 'Red umbrella', price: 10, delivery: 'standard', fee: '' }], 'umbrella');
ok(sorted[0].name === 'Blue umbrella' && sorted[1].arrivesLabel === 'Delivery time not known', 'sooner arrival comes first, and unknown delivery times are said plainly');
const ranged = rank([{ name: 'Saddle pad', price: 20, delivery: 'next_day', cutoff: '', fee: 'from £2.99, free over £50' }], 'saddle pad')[0];
ok(ranged.feeFrom && ranged.total === 22.99 && ranged.arrivesLabel.startsWith('probably '), 'a delivery charge given as a range says from, and a missing cut-off says probably');
const by = q => rank([{ name: 'Fork Dust Wiper Upgrade Kit', price: 37 }, { name: 'Battles Alcohol Free Wet Wipes', price: 9.55 }, { name: 'Competition Kettlebell 16kg', price: 40 }, { name: 'Graef Electric Kettle / Black', price: 170 }, { name: 'Reading Glasses', price: 8 }, { name: 'Storage Box', price: 12 }], q).map(i => i.name);
ok(JSON.stringify(by('wet wipes')) === '["Battles Alcohol Free Wet Wipes"]' && JSON.stringify(by('kettle')) === '["Graef Electric Kettle / Black"]', 'a word inside another word does not match (wipes is not Wiper, kettle is not Kettlebell)');
ok(by('glass').includes('Reading Glasses') && by('boxes').includes('Storage Box') && by('wipe').includes('Battles Alcohol Free Wet Wipes'), 'plurals and singulars still match (glass/glasses, boxes/box, wipe/wipes)');
const cables = [{ name: 'USB-A to USB-C Cable - 1.5m', price: 12.95 }, { name: 'Ethos USB C Charging Cable', price: 10.95 }, { name: 'Type-C fast cable', price: 6 }, { name: 'LED Micro USB Cable', price: 3.6 }, { name: 'USB-A to Apple Cable', price: 12.95 }, { name: 'Blinder USB Extension Cable', price: 4.15 }];
const plugs = q => rank(cables, q).map(i => i.name).sort();
ok(JSON.stringify(plugs('usb c cable')) === JSON.stringify(['Ethos USB C Charging Cable', 'Type-C fast cable', 'USB-A to USB-C Cable - 1.5m']) && JSON.stringify(plugs('usb-c cable')) === JSON.stringify(plugs('type c cable')), 'usb c, usb-c and type c all mean a USB-C plug: Micro USB, Apple and plain USB cables stay out');
ok(plugs('usb cable').length === 6 && joinPlugs('usb charger and usb adapter') === 'usb charger and usb adapter', 'a plain usb search still finds every USB cable, and words like charger or and are not taken for a plug letter');
add('uh:5', 'uh', 'Umbrella USB-C cable', 5); add('uh:6', 'uh', 'Umbrella micro USB cable', 4);
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'uh', 'shopify', 'ok', 6)").run(new Date(Date.now() + 500).toISOString());
const pr = await own.run({ env: { DB: D1 }, q: 'umbrella usb c cable' });
ok(pr.items.map(i => i.name).join() === 'Umbrella USB-C cable', 'the database search finds the USB-C cable and not the micro USB one');
// Word index: built once per tracker run, then searches read only the matching products.
const metaOf = () => JSON.parse(db.prepare("SELECT v FROM lab_cache WHERE k = 'own-index:meta'").get()?.v || 'null');
ok(metaOf() && pr.summary.indexed === true, 'the searches above built and used the word index, kept in 4 small lab_cache rows');
ok(pr.summary.ms && ['idx', 'stats', 'wait', 'main', 'rank'].every(k => Number.isFinite(pr.summary.ms[k])), 'the summary times the engine’s own reads (idx, stats, wait, main, rank), so a slow trial says which read was the wait');
const again = await own.run({ env: { DB: D1 }, q: 'umbrella' });
ok(again.summary.indexed && !again.summary.indexBuilt && JSON.stringify(again.items.map(i => i.name).sort()) === JSON.stringify(r.items.map(i => i.name).sort()), 'a later search reuses the index and finds exactly what the full read found');
add('uh:7', 'uh', 'Travel umbrella, red', 12);
const stale = await own.run({ env: { DB: D1 }, q: 'travel umbrella' });
ok(stale.summary.indexBuilt && stale.items.map(i => i.name).join() === 'Travel umbrella, red', 'a product the tracker adds after the index was built (same run, still writing) is found: the index is rebuilt');
const steady = await own.run({ env: { DB: D1 }, q: 'travel umbrella' });
ok(!steady.summary.indexBuilt && steady.summary.found === 1, 'with no newer products, the next search reuses the index instead of rebuilding');
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'uh', 'shopify', 'ok', 7)").run(new Date(Date.now() + 1000).toISOString());
add('uh:8', 'uh', 'Travel umbrella, blue', 13);
const fresh = await own.run({ env: { DB: D1 }, q: 'travel umbrella' });
ok(fresh.summary.indexBuilt && fresh.items.map(i => i.name).sort().join() === 'Travel umbrella, blue,Travel umbrella, red', 'a new tracker run rebuilds the index, so new products are found');
// A shop whose delivery time Vefra doesn't know: the verdict says so plainly instead of "arrives Delivery time not known".
db.prepare("INSERT INTO shop_routes (id, name, site) VALUES ('nk', 'Cable Barn', 'https://nk.test')").run();
add('nk:1', 'nk', 'HDMI cable 5m', 13.2);
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'nk', 'shopify', 'ok', 1)").run(new Date(Date.now() + 1500).toISOString());
const unk = await own.run({ env: { DB: D1 }, q: 'hdmi cable' });
ok(unk.summary.found === 1 && unk.summary.nextDay === 0 && /none of them says when it would arrive/.test(unk.verdict) && /£13\.20 plus delivery from Cable Barn/.test(unk.verdict) && !/arrives Delivery/.test(unk.verdict), 'when no result has a known delivery day, the verdict says so in plain words and names the cheapest shop');
const known = await own.run({ env: { DB: D1 }, q: 'golf umbrella' });
ok(known.summary.nextDay === 1 && /arrives .* from Umbrella Heaven\.$/.test(known.verdict), 'a result with a known delivery day names its shop and counts as next day');
const none = await own.run({ env: { DB: D1 }, q: 'zebra' });
ok(none.summary.indexed && none.summary.candidates === 0 && none.summary.found === 0 && /sells “zebra”/.test(none.verdict), 'a word no product has reads no products at all');
const sh = buildIndex([{ rid: 3, name: 'Fork Dust Wiper Kit' }, { rid: 9, name: 'Wet Wipes 80 pack' }, { rid: 40, name: 'USB-C cable' }, { rid: 1000, name: 'Glasses case' }]);
const look = w => lookup(Object.fromEntries(sh.map((v, i) => [i, v])), w);
ok(JSON.stringify(look(['wipes'])) === '[9]' && JSON.stringify(look(['usbc', 'cable'])) === '[40]' && JSON.stringify(look(['usb'])) === '[40]' && JSON.stringify(look(['glass'])) === '[1000]' && look(['kit', 'wipes']).length === 0, 'the index keeps whole words and plurals the same way the search does (wipes is not Wiper, usb finds USB-C, glass finds Glasses)');
ok(keysOf('A b USB C').has('usbc') && !keysOf('A b').size, 'one- and two-letter words are not indexed, plug types are');
// The database refuses saves (daily limit): a search with a stale index still answers, from a fresh index it couldn't save
db.prepare("DELETE FROM lab_cache WHERE k LIKE 'own-index:%'").run();
const failingDB = { prepare: D1.prepare, batch() { throw new Error('exceeded daily row write limit'); } };
const rCap = await own.run({ env: { DB: failingDB }, q: 'umbrella' });
ok(rCap.ok && rCap.items.length >= 2, 'when the database refuses saves, search still answers from a fresh unsaved index');
// 13 Dec: rebuilding the whole index from 103,234 products stopped the hourly run. Now the big index stays and new products
// go into small extra layers; only the newest layer is rebuilt.
db.prepare("DELETE FROM lab_cache WHERE k LIKE 'own-index:%'").run();
await own.run({ env: { DB: D1 }, q: 'umbrella' });
const mainBefore = db.prepare("SELECT v FROM lab_cache WHERE k = 'own-index:0'").get().v;
add('uh:s1', 'uh', 'Storm umbrella, green', 16);
const lay1 = await own.run({ env: { DB: D1 }, q: 'storm umbrella' });
const layersOf = () => JSON.parse(db.prepare("SELECT v FROM lab_cache WHERE k = 'own-index:layers'").get()?.v || '[]');
ok(lay1.summary.indexBuilt && lay1.items.map(i => i.name).join() === 'Storm umbrella, green' && layersOf().length === 1 && db.prepare("SELECT v FROM lab_cache WHERE k = 'own-index:0'").get().v === mainBefore, 'a new product goes into a small extra layer and is found, without rebuilding the big index');
add('uh:s2', 'uh', 'Storm umbrella, yellow', 17);
const lay2 = await own.run({ env: { DB: D1 }, q: 'storm umbrella' });
ok(lay2.items.length === 2 && layersOf().length === 1 && layersOf()[0].products === 2, 'the next new product is added to the same unfinished layer');
const lay3 = await own.run({ env: { DB: D1 }, q: 'umbrella' });
ok(!lay3.summary.indexBuilt && lay3.items.some(i => i.name === 'Golf umbrella, black') && lay3.items.some(i => i.name === 'Storm umbrella, yellow'), 'with nothing new, a search reuses the big index and the layer together');
// 26 Dec: the 16:18 "perfume" speed trial timed the own engine at 1141ms, the whole live search's wait, because each search
// made 6 database reads one after another. Now the two shop counts run alongside the index read, which brings meta, shards,
// every layer row and the newest product number in one statement, so an ordinary indexed search makes 4 reads and only the
// products read waits for another.
let reads = 0;
const countingDB = { prepare(sql) { const p = D1.prepare(sql); return { bind(...x) { p.bind(...x); return this; }, async all() { reads++; return p.all(); }, async run() { return p.run(); } }; } };
const quick = await own.run({ env: { DB: countingDB }, q: 'storm umbrella' });
ok(reads === 4 && quick.summary.indexed && !quick.summary.indexBuilt && quick.items.length === 2, 'an ordinary indexed search makes 4 database reads in 2 waits (counts and index together, then the products)');
const big = Array.from({ length: 45000 }, (_, i) => ({ rid: 1001 + i, name: 'thing ' + (i % 7 ? 'lamp' : 'kettle') }));
const ls = addLayers([], big, 1000, 50000, false);
ok(ls.length === 3 && ls[0].products === 20000 && ls[0].from === 1000 && ls[1].from === ls[0].to && ls[2].to === 46000 && JSON.parse(ls[2].data).lamp, 'many new products are split into layers of at most 20,000, and a partial read ends at the last product read');
const lsDone = addLayers([{ from: 0, to: 1000, products: 20000 }, { from: 1000, to: 1500, products: 5 }], big.slice(0, 10), 1000, 9999, true);
ok(lsDone.length === 2 && lsDone[0].to === 1000 && lsDone[1].to === 9999 && lsDone[1].products === 10, 'the unfinished layer is replaced, finished ones are kept');
const bigDB = { prepare(sql) { const p = D1.prepare(sql); return /COUNT\(\*\) AS n FROM tracked_products WHERE stock/.test(sql) ? { bind() { return this; }, async all() { return { results: [{ n: 70000 }] }; } } : p; } };
db.prepare("DELETE FROM lab_cache WHERE k LIKE 'own-index:%'").run();
const noIdx = await own.run({ env: { DB: bigDB }, q: 'umbrella' });
ok(noIdx.ok && !noIdx.summary.indexed && noIdx.items.length >= 2 && !db.prepare("SELECT v FROM lab_cache WHERE k = 'own-index:meta'").get(), 'with no index and over 60,000 products in stock, the search uses the plain database read instead of building one huge index');
// 10 Dec: a "usb c cable" search listed a USB-C hub and a USB-C to DisplayPort cable; those are different things unless searched for
const cab = n => ({ shop: 's', shop_name: 'S', name: n, price: 5, fee: '', delivery: 'next_day', cutoff: '14:00', url: 'https://s.test' });
const cabNames = rank(['USB-C 30 cm Cable', '3-Port USB-C Hub with Ethernet - USB Type-C Host Cable', 'USB-C to DisplayPort 1.2 Cable', 'USB C to HDMI Cable', 'Manhattan USB-C to USB-C Cable, 5m'].map(cab), 'usb c cable').map(i => i.name);
ok(cabNames.length === 2 && cabNames.includes('USB-C 30 cm Cable') && cabNames.includes('Manhattan USB-C to USB-C Cable, 5m'), 'a cable search leaves out hubs and video cables (HDMI, DisplayPort) built around a cable');
ok(!otherThing('USB-C to HDMI Cable', ['usbc', 'hdmi', 'cable']) && !otherThing('USB-C Docking Station', ['usbc', 'dock']) && !otherThing('USB-C Hub', ['usbc', 'hub']) && !otherThing('Bike hub', ['bike']), 'a hub, dock or HDMI cable still shows when that word was searched, and the rule only applies to cable searches');
// 10 Dec: an "air fryer" search put an air fryer cleaner first, with moulds and cookbooks; those go with the item, they aren't it
const afNames = rank(['Air Fryer Cleaner 500ml', '2 Lakeland Air Fryer Silicone Muffin Moulds', 'Air Fryer Cookbook', 'Spare Rubber Bungs for Lakeland Dual Air Fryer', 'Lakeland 5.7L Air Fryer', 'Lakeland 12-in-1 Air Fryer Grill'].map(cab), 'air fryer').map(i => i.name);
ok(afNames.length === 2 && afNames.includes('Lakeland 5.7L Air Fryer') && afNames.includes('Lakeland 12-in-1 Air Fryer Grill'), 'an air fryer search leaves out cleaners, moulds, cookbooks and spare bungs');
ok(otherThing('Lithe Audio 6.5" Bluetooth 5 Ceiling Speaker (SINGLE)', ['bluetooth', 'speaker']) && otherThing('Polk In-Wall Speakers', ['speakers']) && !otherThing('Lithe Audio Ceiling Speaker', ['ceiling', 'speaker']) && !otherThing('Roberts Reunion Portable Waterproof Bluetooth Speaker', ['bluetooth', 'speaker']) && !otherThing('Ceiling Speaker', ['bluetooth']), 'a ceiling or in-wall speaker is left out of a plain speaker search, but shows when ceiling was searched');
ok(!goesWith('Robot Vacuum Cleaner', ['robot', 'vacuum']) && !goesWith('Karcher Window Cleaner', ['window']) && !goesWith('Air Fryer Cookbook', ['air', 'fryer', 'cookbook']) && !goesWith('Silicone muffin moulds', ['muffin', 'mould']) && goesWith('Kettle descaler and cleaner', ['kettle']), 'a cleaning machine, or a cookbook or mould that was searched for, still shows');
ok(vatFix('lakeland', 20.83) === 1.2 && vatFix('lakeland', 41.66) === 1.2 && vatFix('lakeland', 24.99) === 1 && vatFix('uh', 20.83) === 1 && vatFix('lakeland', 12.34) === 1, 'a Lakeland price that only looks like a shop price with VAT added gets VAT added; others are left alone');
ok(vatFix('hifiheadphones', 10.83) === 1.2 && vatFix('doubletopdarts', 83.29) === 1.2 && vatFix('hifiheadphones', 24.99) === 1 && vatFix('directcomputers', 10.83) === 1, 'Hifi Headphones and Double Top Darts prices read before VAT get VAT added too');
{ const r = rank([{ id: 1, shop: 'hifiheadphones', shop_name: 'Hifi Headphones', name: '1MORE SonoFlow Mini Wireless Kids Headphones', price: 10.83, url: 'https://x', delivery: 'next_day', cutoff: '14:00', fee: null }], 'headphones');
  ok(r.length === 1 && r[0].price === 13 && r[0].vatAdded, 'the 15:17 headphones trial: £10.83 from Hifi Headphones is shown as £13.00'); }
const kettles = rank([{ shop: 'lakeland', name: 'Lakeland 1.7L Kettle', price: 20.83, was: 25, delivery: 'next_day', cutoff: '23:59', fee: '' }, { shop: 'lakeland', name: 'Simply Lakeland Black Kettle', price: 24.99, delivery: 'next_day', cutoff: '23:59', fee: '' }], 'kettle');
ok(kettles[0].name === 'Simply Lakeland Black Kettle' && kettles[1].total === 25 && kettles[1].vatAdded && kettles[1].was === 30 && !kettles[0].vatAdded, 'the £20.83 kettle shows as £25.00 with VAT, its old price too, and ranks after the £24.99 one');
// 10 Dec 10:17 "hair dryer" trial: a dryer attachment came first, and "Hairdryer" names were missed
const dryers = rank([{ name: 'Wahl Professional Afro One Pik Hair Dryer Attachment', price: 4.99 }, { name: 'ghd Helios Wide Styling Hair Dryer Nozzle', price: 17.99 }, { name: 'Remington On The Go 2000W Compact Travel Hairdryer D1500', price: 13.99 }, { name: 'Wahl Power Shine Hair Dryer 2000W Black', price: 18.99 }, { name: 'Hair bobbles', price: 2 }], 'hair dryer').map(i => i.name);
ok(JSON.stringify(dryers) === '["Remington On The Go 2000W Compact Travel Hairdryer D1500","Wahl Power Shine Hair Dryer 2000W Black"]', 'a hair dryer search finds "Hairdryer" names and leaves out attachments and nozzles');
// 10 Dec 12:17 "water bottle" trial: a bottle brush, cage bolts and hot water bottles were listed among the bottles
const bottles = rank([{ name: 'LoofCo Water Bottle Brush', price: 4.16 }, { name: 'Water Bottle Cage Bolts', price: 8 }, { name: 'Mini Striped Hot Water Bottle', price: 16 }, { name: 'Clear Branded Water Bottle, Wide Neck, 600ml', price: 3.95 }], 'water bottle').map(i => i.name);
ok(JSON.stringify(bottles) === '["Clear Branded Water Bottle, Wide Neck, 600ml"]', 'a water bottle search leaves out bottle brushes, cage bolts and hot water bottles');
ok(rank([{ name: 'Mini Striped Hot Water Bottle', price: 16 }], 'hot water bottle').length === 1 && !goesWith('Bottle Cage', ['bottle', 'cage']), 'a hot water bottle or a bottle cage that was searched for still shows');
ok(!goesWith('Hair Dryer Diffuser',['hair', 'dryer', 'diffuser']) && JSON.stringify(variantsOf(['hair', 'dryer'])) === '[["hair","dryer"],["hairdryer"]]' && variantsOf(['a1', 'b1', 'c1', 'd1', 'e1']).length === 4, 'a diffuser that was searched for still shows, and joined pairs are capped at 3');
// 10 Dec 15:17 "headphones" trial: headphone amplifiers and DACs were counted among the headphones
const phones = rank([{ name: 'FiiO GIGAS 1 Desktop Headphone Amplifier - Black', price: 49 }, { name: 'HifiMan Goldenwave Serenade DAC & Headphone Amp - Black', price: 1149 }, { name: 'FiiO EH11 Wireless Semi-open Headphones - Transparent', price: 24 }], 'headphones').map(i => i.name);
ok(JSON.stringify(phones) === '["FiiO EH11 Wireless Semi-open Headphones - Transparent"]', 'a headphones search leaves out headphone amplifiers and DACs');
ok(goesWith('3 Quickshine Kettle Limescale Descaler Sachets', ['kettle']) && !goesWith('Lakeland 1.7L Kettle – Stone', ['kettle']) && !goesWith('Kettle descaler', ['kettle', 'descaler']), 'descaler sachets are left out of a kettle search unless a descaler was searched');
// 28 Dec 21:17 "trainers" trial: "Fitness Mad Safety Resistance Trainer Medium - Blue" (£11.00, Central Sports), an
// exercise band, was the badged top result. Shops name the shoes in the plural (a 28 Dec read of tracked_products:
// HOKA, New Balance, Shires all "Trainers"), so singular "X Trainer" machines are another thing — unless the word
// before "Trainer" was searched too ("turbo trainers" still finds a Turbo Trainer), and the singular search word
// "trainer" is left alone (it isn't the plural-only shoe name).
ok(otherThing('Fitness Mad Safety Resistance Trainer Medium - Blue', ['trainers'])
  && otherThing('Novo Force Turbo Trainer', ['trainers'])
  && otherThing('LeMieux Cushioned Trainer Socks 3 Pack for Riding', ['trainers'])
  && !otherThing('HOKA Kids Clifton 10 Trainers in Black', ['trainers'])
  && !otherThing('Shires Moretta Romana Trainers', ['trainers'])
  && !otherThing('Novo Force Turbo Trainer', ['turbo', 'trainers'])
  && !otherThing('Fitness Mad Safety Resistance Trainer Medium', ['resistance', 'trainer']),
  'a trainers search leaves out resistance and turbo trainers and trainer socks, but turbo/resistance trainer searches still find them');
{ const t = rank([{ shop: 'centralsports', shop_name: 'Central Sports', name: 'Fitness Mad Safety Resistance Trainer Medium - Blue', price: 11 },
    { shop: 'childsplayclothing', shop_name: 'Childsplay Clothing', name: 'HOKA Kids Clifton 10 Trainers in Black', price: 95 }], 'trainers');
  ok(t.length === 1 && t[0].name === 'HOKA Kids Clifton 10 Trainers in Black', 'the 28 Dec trainers trial now shows the shoes, not the £11 resistance band'); }
ok(otherThing('Le Toy Van Wooden Toy Kettle - Vintage', ['kettle']) && otherThing('Le Toy Van Vintage Wooden Kettle (W:12cm x D:9cm x H:13.5cm)', ['kettle']) && !otherThing('Le Toy Van Wooden Toy Kettle', ['toy', 'kettle']) && !otherThing('Lakeland Stainless Steel Kettle 1.7L', ['kettle']) && !otherThing('LEGO City Police Station Toy', ['lego']), 'a toy kettle is left out of a kettle search but shows when a toy was searched');
{ const k = rank([{ shop: 'lakeland', shop_name: 'Lakeland', name: '3 Quickshine Kettle Limescale Descaler Sachets', price: 4.16, fee: '£5', delivery: 'next_day' }, { shop: 'smallsmart', shop_name: 'Small Smart', name: 'Le Toy Van Wooden Toy Kettle - Vintage', price: 14.21 }, { shop: 'lakeland', shop_name: 'Lakeland', name: 'Lakeland 1.7L Kettle – Stone', price: 20.83, fee: '£5', delivery: 'next_day' }], 'kettle');
  ok(k.length === 1 && k[0].price === 25, 'the 11 Dec kettle trial now shows the real £25 kettle first, not descaler sachets or a toy'); }
ok(!goesWith('Marantz PM6007 Integrated Amplifier', ['amplifier']) && !goesWith('Chord Hugo TT 2 DAC', ['dac']) && !goesWith('AMP 500S Front Bike Light', ['bike', 'light']), 'an amplifier or DAC that was searched for still shows, and an AMP bike light is not taken for one');
// 10 Dec 16:17 "phone case" trial: iPhone cases were missed because their names say "iPhone"
const cases = rank([{ name: 'MAG Case - iPhone 17', price: 26.95 }, { name: 'Ocarina Mobile Phone Case in Black (18cm)', price: 55 }, { name: 'Samsung Galaxy Smartphone Case', price: 9 }, { name: 'TMA-2 Modular Headphones Hard Case, Large', price: 33.99 }, { name: 'iPhone 17 Screen Protector', price: 5 }], 'phone case').map(i => i.name).sort();
ok(JSON.stringify(cases) === '["MAG Case - iPhone 17","Ocarina Mobile Phone Case in Black (18cm)","Samsung Galaxy Smartphone Case"]', 'a phone case search finds iPhone and smartphone cases, not a headphones case');
ok(variantsOf(['headphones']).length === 1 && variantsOf(['phone', 'case']).length === 5, 'only "phone" gets the iPhone and smartphone ways, not "headphones"');
// 10 Dec 18:17 "face moisturiser" trial: "Facial Moisturiser" items were missed because their names say "Facial"
const faces = rank([{ name: 'Biovene Blemish Control Clear Complexion Facial Moisturiser Lotion 50ml', price: 4.99 }, { name: 'Face Moisturiser SPF15 50ml', price: 10.54 }, { name: 'Keratex Hoof Moisturiser', price: 8 }, { name: 'Cetraben Moisture Protect Facial Cleanser 200ml', price: 9.85 }], 'face moisturiser').map(i => i.name).sort();
ok(JSON.stringify(faces) === '["Biovene Blemish Control Clear Complexion Facial Moisturiser Lotion 50ml","Face Moisturiser SPF15 50ml"]', 'a face moisturiser search finds facial moisturisers, not a hoof moisturiser or a facial cleanser');
ok(variantsOf(['face', 'moisturiser']).some(v => v[0] === 'facial') && !variantsOf(['surface', 'cleaner']).some(v => v.includes('facial')), 'only the word "face" also tries "facial"');
// 10 Dec 20:17 "printer ink" trial: 152 "Ink Cartridge" items were missed because their names never say "printer"
const inks = rank([{ name: 'Canon PGI-35BK Black Ink Cartridge', price: 14.54 }, { name: 'Brother LC3211C ink cartridge 1 pc(s) Original Standard Yield Cyan', price: 15.99 }, { name: 'Printer Cable USB 2m', price: 4 }, { name: 'Brother Toner Cartridge TN2420', price: 40 }], 'printer ink').map(i => i.name).sort();
ok(JSON.stringify(inks) === '["Brother LC3211C ink cartridge 1 pc(s) Original Standard Yield Cyan","Canon PGI-35BK Black Ink Cartridge"]', 'a printer ink search finds ink cartridges, not a printer cable or a toner cartridge');
ok(variantsOf(['printer', 'ink']).some(v => v.join(' ') === 'cartridge ink') && !variantsOf(['printer', 'paper']).some(v => v.includes('cartridge')), 'only "printer" with "ink" also tries "cartridge"');
// 12 Dec 13:17 "extension lead" trial: an in-stock 8-way Belkin surge protector was missed because its name never says "extension lead"
const leads = rank([{ name: 'Belkin BSV804AF2M surge protector White 8 AC outlet(s) 2 m', price: 45.99 }, { name: 'Lindy 2m USB 2.0 Type A Extension Cable, Anthra Line, Grey', price: 6 }, { name: 'SilentPower HDMI iSilencer - HDMI Noise Filter with Surge Protection', price: 99 }, { name: 'Screen Protector for iPhone 17', price: 5 }], 'extension lead').map(i => i.name);
ok(JSON.stringify(leads) === '["Belkin BSV804AF2M surge protector White 8 AC outlet(s) 2 m"]', 'an extension lead search finds a mains surge protector, not a USB extension cable, an HDMI filter or a screen protector');
ok(variantsOf(['extension', 'lead']).some(v => v.join(' ') === 'surge protector') && !variantsOf(['extension', 'cable']).some(v => v.includes('surge')) && !variantsOf(['screen', 'protector']).some(v => v.includes('surge')), 'only "extension" with "lead" or "socket" also tries "surge protector"');
const screens = rank([{ name: 'Screen Protector for iPhone 17', price: 5 }, { name: 'Phone Case with Screen Protector', price: 9 }], 'screen protector').map(i => i.name);
ok(screens.includes('Screen Protector for iPhone 17'), 'a plain search still works as before');
// 23 Dec 19:18 "extension lead" trial: the real Maplin "SMJ … Extension Cable Lead" (£9.99) and "VonHaus Tower Extension Lead …
// 2M Cable" (£36.99) were dropped for the word "cable", while "ProperAV Extension Lead Clamp for Mobile Desk Trolley
// Workstations" (£9.99), a clamp, passed for a lead.
const exleads = rank([
  { name: 'ProperAV Extension Lead Clamp for Mobile Desk Trolley Workstations', price: 9.99 },
  { name: 'SMJ 2m 4 Socket 13A plus 2x USB-A Ports Extension Cable Lead', price: 9.99 },
  { name: 'VonHaus Tower Extension Lead with USB, Power Surge Protection 2M Cable Black, 8 x UK Mains Sockets, Three-Pin 13A Plugs, Arranged Vertically With 2 Sockets On Each Of The 4 Sides', price: 36.99 },
  { name: 'Maplin 2m 4 Socket 13A Extension Lead with Neon Indicators - White', price: 9.99 },
], 'extension lead').map(i => i.name);
ok(!exleads.some(n => n.includes('Clamp')) && exleads.some(n => n.includes('Cable Lead')) && exleads.some(n => n.includes('VonHaus')) && exleads.some(n => n.includes('Neon')),
  'an extension lead search keeps the real leads (even ones whose names also say "cable") and drops the clamp for one');
ok(rank([{ name: 'Clamp-On Desk Lamp, White', price: 15 }], 'desk lamp').length === 1, 'a clamp-on desk lamp is still a desk lamp');
ok(rank([{ name: 'Kettle Lead 1.8m C13', price: 7 }], 'kettle').length === 0 && rank([{ name: 'Mains Kettle Lead 1.8m', price: 7 }], 'kettle lead').length === 1,
  'a "Kettle Lead" is still not a kettle, and still shows when a kettle lead is what was searched');
add('uh:9', 'uh', 'Compact Travel Hairdryer', 14); add('uh:10', 'uh', 'Salon Hair Dryer', 20);
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'uh', 'shopify', 'ok', 9)").run(new Date(Date.now() + 2000).toISOString());
const hd = await own.run({ env: { DB: D1 }, q: 'hair dryer' });
const hd2 = await own.run({ env: { DB: D1 }, q: 'hair dryer' });
ok(hd.summary.indexed && hd.items.map(i => i.name).sort().join() === 'Compact Travel Hairdryer,Salon Hair Dryer' && hd2.items.length === 2 && !hd2.summary.indexBuilt, 'the word index finds both "Hair Dryer" and "Hairdryer" products');
// 10 Dec 19:35: the trial says how many allowed shops are still waiting to be read, using the tracker's own rules
db.prepare("UPDATE shop_routes SET direct_fit = 1 WHERE id IN ('uh', 'zz', 'hd')").run();
db.prepare("INSERT INTO shop_routes (id, name, site, direct_fit) VALUES ('nf', 'Not A Fit', 'https://nf.test', 0)").run();
const scan = (id, overall, checked = now) => db.prepare('INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES (?, ?, ?)').run('permscan|' + id, now, JSON.stringify({ id, overall, checked }));
scan('uh', 'green'); scan('zz', 'green'); scan('hd', 'green'); scan('nf', 'green'); scan('gw', 'red'); scan('summary', 'green');
const wq = await own.run({ env: { DB: D1 }, q: 'garden gnome statue' });
ok(wq.summary.waitingShops === 1 && /1 more shop that allows reading is still waiting/.test(wq.verdict), 'only the allowed, fitting, visible shop not read lately counts as waiting: ' + wq.verdict);
scan('zz', 'green', new Date(Date.now() - 10 * 864e5).toISOString());
const wq2 = await own.run({ env: { DB: D1 }, q: 'garden gnome statue' });
ok(wq2.summary.waitingShops === 0 && !/waiting/.test(wq2.verdict), 'a scan older than 9 days doesn’t count, and nothing is added to the verdict');
// 11 Dec 14:17 "scented candle": "Candle" in a brand name doesn't make an air freshener or wax melt a candle.
{ const c = ['scented', 'candle'];
  ok(otherThing('Yankee Candle Midsummer\'s Night Ultimate Car Jar Air Freshener', c) && otherThing('Yankee Candle Wild Orchid Scent Plug Refills 2 x 18.5ml', ['candle'])
    && otherThing('Ironbridge Candle Company Lavender Wax Melts', ['candles']), 'Yankee Candle air fresheners, plug refills and a candle company’s wax melts are left out of a candle search');
  ok(!otherThing('Yankee Candle Large Jar Scented Candle', c) && !otherThing('Supreme Products Christmasspice Scented Soy Candle', c)
    && !otherThing('Yankee Candle Magical Christmas Moments Collection 3 Tea Light & Holder Gift Set', ['candle']) && !otherThing('Ironbridge Candle Company Lavender Candle', ['candle']), 'real candles and tea lights still show, including Yankee Candle’s own candles');
  ok(otherThing('Battles Sulphur Candles', ['candles']) && !notACandle('battles sulphur candles', ['sulphur', 'candles']), 'stable sulphur candles only show when sulphur is searched');
  ok(!notACandle('yankee candle car jar air freshener', ['air', 'freshener']) && !notACandle('yankee candle car jar air freshener', ['yankee']), 'a Yankee Candle air freshener still shows for an air freshener search');
  const r = rank([{ id: 1, shop: 'x', shop_name: 'X', name: 'Yankee Candle Car Jar Air Freshener', price: 3, delivery: 'next_day', cutoff: '12:00', fee: '' },
    { id: 2, shop: 'x', shop_name: 'X', name: 'Supreme Products Scented Soy Candle', price: 9.3, delivery: 'next_day', cutoff: '12:00', fee: '' }], 'scented candle');
  ok(r.length === 1 && r[0].price === 9.3, 'the scented candle trial ranks the real candle, not the cheaper air freshener'); }
{ // A flavour word searched alone means the thing, not a face mask or candle that smells of it (11 Dec 23:17 "matcha").
  const m = ['matcha'];
  ok(otherThing('Some By Mi Real Super Matcha Pore Care Mask 20g', m) && otherThing('Dr. PawPaw Charm Balm Matcha Lip Balm 10ml', m) && otherThing('Ceremonial Matcha Candle', m)
    && otherThing("Levi's Girls Matcha Oversized T-Shirt in White", m) && otherThing('SnuzStudio Bedside Crib with mattress - Tokyo Matcha', m) && otherThing('Moya Matcha Chasen Bamboo Matcha Whisk / Dark', m)
    && otherThing('Goli Nutrition Matcha Mind Cognitive Gummies x60', m) && otherThing('Lattafa Matcha Swirl Eau De Parfum 75ml', m), 'masks, balms, candles, T-shirts, a crib, whisks, gummies and perfume are left out of a matcha search');
  ok(!otherThing('Ceremonial Matcha Powder Sachet', m) && !otherThing('Sencha Iri Matcha - Loose Leaf Tea', m) && !otherThing('The Complete Matcha Gift Set', m) && !otherThing('Creamy Matcha Latte Powder', m), 'real matcha (powder, tea, gift sets, "creamy" latte powder) still shows');
  ok(!otherThing('Moya Matcha Whisk Holder', ['matcha', 'whisk', 'holder']) && !otherThing('Bamboo Matcha Whisk', ['matcha', 'whisk']) && !otherThing('WoodWick Vanilla Candle', ['vanilla', 'candle']) && !otherThing('Matcha Oversized T-Shirt', ['matcha', 't-shirt']), 'a matcha whisk or vanilla candle that was searched for still shows');
  ok(!flavourOnly('facial moisturiser cream 50ml', ['face', 'moisturiser']) && !flavourOnly('anti-dandruff shampoo', ['shampoo']) && !flavourOnly('ceramic cereal bowl', ['bowl']), 'searches without a flavour word are not touched');
  const r = rank([{ id: 1, shop: 'j', shop_name: 'J', name: 'Some By Mi Real Super Matcha Pore Care Mask 20g', price: 1.5, delivery: 'next_day', cutoff: '12:00', fee: '' },
    { id: 2, shop: 't', shop_name: 'T', name: 'Ceremonial Matcha Powder Sachet', price: 2.95, delivery: 'next_day', cutoff: '12:00', fee: '' }], 'matcha');
  ok(r.length === 1 && r[0].price === 2.95, 'the matcha trial ranks matcha powder, not the cheaper face mask');
  ok(!goesWith('Ceremonial Matcha Powder Sachet', m) && goesWith('3 Quickshine Kettle Limescale Descaler Sachets', ['kettle']), 'a matcha sachet is the thing itself, while kettle descaler sachets are still left out'); }
{ // A sunscreen search means skin sun protection, not an SPF lip balm (12 Dec 09:17 "sunscreen": a £3.95 lip balm came first).
  const s = ['sunscreen'];
  ok(otherThing('Sun Bum Original Sunscreen Lip Balm SPF30 4.25g', s) && otherThing('Elizabeth Arden Eight Hour Cream Lip Protectant Sunscreen Balm SPF15 15ml', ['sun', 'cream']), 'an SPF lip balm is left out of a sunscreen or sun cream search');
  ok(!otherThing('Altruist Dermatologist Sunscreen SPF50 100ml', s) && !otherThing('Sun Bum Original Sunscreen Face Stick SPF30 13g', s) && !otherThing('Childs Farm Sunscreen Roll On SPF50+ 50ml', ['spf50']), 'real sunscreens, face sticks and roll-ons still show');
  ok(!otherThing('Sun Bum Original Sunscreen Lip Balm SPF30 4.25g', ['spf', 'lip', 'balm']) && !lipNotSun('burt\'s bees lip balm', ['lip', 'balm']) && !lipNotSun('lip balm spf15', ['lip', 'balm']), 'a lip balm still shows when lips are searched');
  const r = rank([{ id: 1, shop: 'j', shop_name: 'J', name: 'Sun Bum Original Sunscreen Lip Balm SPF30 4.25g', price: 3.95, delivery: 'next_day', cutoff: '12:00', fee: '' },
    { id: 2, shop: 'j', shop_name: 'J', name: 'Altruist Dermatologist Sunscreen SPF50 100ml', price: 4.75, delivery: 'next_day', cutoff: '12:00', fee: '' }], 'sunscreen');
  ok(r.length === 1 && r[0].price === 4.75, 'the sunscreen trial ranks a real sunscreen, not the cheaper lip balm'); }
{ // An HDMI cable search means a plain HDMI to HDMI cable (12 Dec 00:17 "hdmi cable": USB-C, Mini/Micro HDMI and extensions listed).
  const h = ['hdmi', 'cable'];
  ok(otherThing('Manhattan USB-C to HDMI Cable, 4K@60Hz, 1m, Black', h) && otherThing('StarTech.com 6ft (2m) USB C to HDMI Cable - 4K 60Hz USB Type C to HDMI 2.0', h)
    && otherThing('StarTech.com 1m Micro HDMI to HDMI Cable with Ethernet', h) && otherThing('Panasonic RP-CHEM15E-K 1.5m Mini HDMI Cable', h)
    && otherThing('StarTech.com 2m (6ft) HDMI Extension Cable - HDMI Male to Female Cable', h), 'USB-C, Mini and Micro HDMI cables and extensions are left out of a plain hdmi cable search');
  ok(!otherThing('HDMI 1.4 (M) to HDMI 1.4 (M) 1m High Speed HDMI Cable With Ethernet, Black', h) && !otherThing('AudioQuest Pearl 48 10K 48Gbps HDMI Cable', h) && !otherThing('Panasonic RP-CDHX50E-K 5m HDMI Cable - Black', h), 'plain HDMI cables still show');
  ok(!notPlainHdmi('manhattan usb-c to hdmi cable', searchWords('usb c to hdmi cable')) && !notPlainHdmi('manhattan usb-c to hdmi cable', searchWords('usb-c hdmi cable'))
    && !notPlainHdmi('panasonic mini hdmi cable', searchWords('mini hdmi cable')) && !notPlainHdmi('startech hdmi extension cable', searchWords('hdmi extension cable')), 'each kind still shows when its own word is searched');
  ok(!notPlainHdmi('usb-c charging cable', ['usb', 'cable']) && !notPlainHdmi('micro usb cable', ['usb', 'cable']), 'searches without hdmi are not touched'); }
{ // A USB-C cable search means a charging or data cable (12 Dec 04:17 "usb c cable": audio, parallel printer and Ethernet listed).
  const u = searchWords('usb c cable');
  ok(otherThing('Belkin RockStar™ 3.5mm with USB-C™ Connector audio cable USB C Black', u) && otherThing('StarTech.com USB-C to Parallel Printer Cable', u)
    && otherThing('StarTech.com USB-C to Ethernet Adapter, USB 3.0 to Gigabit Ethernet Network Adapter, 12in Attached Cable', u), 'audio, parallel and Ethernet cables are left out of a plain usb c cable search');
  ok(!otherThing('USB-C 30 cm Cable', u) && !otherThing('StarTech.com USB-C to USB-B Printer Cable - M/M - 1 m', u) && !otherThing('Samsung EP-DN975 USB cable USB 2.0 1 m USB C Black', u), 'ordinary USB-C cables, including a USB-C printer cable, still show');
  ok(!notPlainUsbC('belkin 3.5mm usb-c audio cable', searchWords('usb c audio cable')) && !notPlainUsbC('belkin 3.5mm usb-c audio cable', searchWords('usb c aux cable'))
    && !notPlainUsbC('startech usb-c to ethernet cable', searchWords('usb c ethernet cable')) && !notPlainUsbC('usb-c to parallel printer cable', searchWords('usb c parallel cable')), 'each kind still shows when its own word is searched');
  ok(!notPlainUsbC('3.5mm audio cable', searchWords('audio cable')), 'searches without usb c are not touched'); }
{ // A big shop can't crowd out cheaper products past the first 300 matches (11 Dec "running shoes": £35 shown, £30 in stock).
  for (let i = 0; i < 340; i++) add('uh:ts' + i, 'uh', 'Trail Sock Model ' + i, 40 + i);
  add('uh:tscheap', 'uh', 'Trail Sock Budget', 9.5); add('gw:ts1', 'gw', 'Garden Trail Sock', 12);
  db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'uh', 'shopify', 'ok', 342)").run(new Date(Date.now() + 2500).toISOString());
  const ts = await own.run({ env: { DB: D1 }, q: 'trail sock' });
  // summary.shops counts all 300 that made the cut; ts.items is only the top 15, and after Garden Things' 13:00 cut-off its sock
  // arrives a day later and drops out of the top 15, so checking items made this test fail every afternoon (seen 13:35, 14 Dec).
  ok(ts.summary.found === 300 && ts.summary.shops === 2 && ts.items.some(i => i.name === 'Trail Sock Budget'), 'with over 300 matches, the cheapest product and the smaller shop still make the cut: ' + JSON.stringify(ts.summary)); }
{ // Spare parts and leads made for the searched item (12 Dec 01:17 "kettle": Smeg filter and base plates, kettle leads).
  const k = ['kettle'];
  ok(otherThing('Smeg KLF03 Spout Mesh Grill Filter for KLF03 Kettle', k) && otherThing('Smeg KLF04 Variable Temperature Power Base Plate for KLF04 Kettle', k)
    && otherThing('Lindy 2m Mains UK 3 Pin Plug to Hot Conditioned IEC C15 Power Cable  Kettle Lead', k)
    && otherThing('StarTech.com 6ft (2m) UK Computer Power Cable Y Splitter, 18AWG, BS 1363 to 2x C13, 10A 250V, Black Replacement AC Power Cord, Kettle Lead / Dual UK P', k), 'kettle spare parts and kettle leads are left out of a kettle search');
  ok(!otherThing('Smeg KLF05 MINI Kettle 0.8L – Compact 3 Cup Small Size', k) && !otherThing('Smeg Bundle Set KLF03 Kettle & TSF01 2 Slice Toaster', k) && !otherThing('Lakeland Dual Voltage Portable Travel Kettle 0.5L', k)
    && !otherThing('Smeg Mini Kettle for travel', k) && !otherThing('Fellow Stagg EKG Pro Pour-Over Electric Kettle / Matte Black', k), 'real kettles, bundles and a kettle "for travel" still show');
  ok(!otherThing('Lindy Kettle Lead 2m', ['kettle', 'lead']) && !otherThing('Base Plate for KLF03 Kettle', ['kettle', 'base', 'plate']) && !otherThing('Running shoes for women', ['running', 'shoes'])
    && !otherThing('Gift for Him - Whisky Glasses', ['whisky', 'glasses']) && !otherThing('Dog Lead', ['lead']), 'a lead or part that was searched for still shows, and things only named before "for" are untouched');
  ok(rank([{ id: 1, shop: 'm', shop_name: 'M', name: 'Smeg KLF03 Spout Mesh Grill Filter for KLF03 Kettle', price: 11.95, delivery: 'next_day', cutoff: '12:00', fee: '' },
    { id: 2, shop: 'l', shop_name: 'L', name: 'Simply Lakeland Black Kettle', price: 24.99, delivery: 'next_day', cutoff: '12:00', fee: '' }], 'kettle').length === 1, 'the kettle trial ranks the kettle, not the cheaper spare filter'); }
{ // A basket or tray named before the searched words describes the item (12 Dec 06:17 "air fryer": Lakeland's 9L basket fryer was missed).
  const a = ['air', 'fryer'];
  ok(describedItem('Lakeland Adjustable Basket 9L Air Fryer', a) && describedItem('Tower Dual Basket Air Fryer - Black', a) && describedItem('Russell Hobbs Glass Lid Kettle', ['kettle']),
    'a basket fryer or a glass lid kettle is the item itself');
  ok(!describedItem('Lakeland Non-Stick Air Fryer Basket', a) && !describedItem('Small Spare Base Tray for Lakeland Dual Basket Air Fryer', a) && !describedItem('Lakeland Heat Resistant Air Fryer Mat', a)
    && !describedItem('Silicone Liner Basket Air Fryer', a) && !describedItem('Replacement Basket Air Fryer', a), 'a basket, spare tray, mat or liner made for an air fryer still goes');
  const rows = ['Lakeland Adjustable Basket 9L Air Fryer', 'Lakeland Non-Stick Air Fryer Basket', 'Lakeland Air Fryer Rack With Skewers', 'Lakeland 5.7L Air Fryer']
    .map((name, i) => ({ id: i, shop: 'x', shop_name: 'X', name, price: 10 + i, delivery: 'next_day', cutoff: '12:00', fee: '' }));
  const got = rank(rows, 'air fryer').map(r => r.name);
  ok(got.length === 2 && got.includes('Lakeland Adjustable Basket 9L Air Fryer') && got.includes('Lakeland 5.7L Air Fryer'), 'the air fryer trial keeps both fryers and drops the basket and rack: ' + JSON.stringify(got)); }
{ // "Wireless charging" describes a charger (12 Dec 07:17 "phone charger": 5 Belkin and HYPER wireless chargers were left out).
  const rows = ['Belkin WIA011HQBK mobile device charger Headset, Smartphone Black USB Wireless charging Fast charging Indoor', 'Belkin WCB002VFWH mobile device charger Smartphone, Tablet White AC Indoor',
    'Apple iPhone Charging Cable 1m', 'Smartphone Charging Case Black', 'Phone Charger Replacement Plug']
    .map((name, i) => ({ id: i, shop: 'x', shop_name: 'X', name, price: 10 + i, delivery: 'next_day', cutoff: '12:00', fee: '' }));
  const got = rank(rows, 'phone charger').map(r => r.name);
  ok(got.length === 2 && got.every(n => n.startsWith('Belkin')), 'a phone charger search keeps wireless chargers and drops a charging cable, a charging case and a spare plug: ' + JSON.stringify(got)); }
// 12 Dec 16:17 "phone case" trial: Biketart's £2.95 "iPhone 11 Ridecase" was missed because "Ridecase" is one word
const rideCases = rank([{ name: 'iPhone 11 Ridecase', price: 2.95 }, { name: 'MAG Case - iPhone 15 Pro', price: 25.95 }, { name: 'Ridecase II Stemcap Mount', price: 25.75 }, { name: 'Leather Briefcase', price: 40 }], 'phone case').map(i => i.name);
ok(rideCases.includes('iPhone 11 Ridecase') && rideCases.includes('MAG Case - iPhone 15 Pro') && !rideCases.includes('Ridecase II Stemcap Mount') && !rideCases.includes('Leather Briefcase'), 'a phone case search finds an iPhone Ridecase, not a Ridecase mount or a briefcase');
ok(!variantsOf(['phone', 'charger']).some(v => v.includes('ridecase')) && !variantsOf(['pencil', 'case']).some(v => v.includes('ridecase')), 'only "phone" with "case" also tries "iphone ridecase"');
{ // 13 Dec 23:52, JP's live "laptop" search: 8 of 16 results were laptop backpacks, a riser and a lock — no permitted shop sells laptops.
  const rows = ['HP Everyday 16.1 laptop backpack', 'Kensington universal tabletop laptop riser', 'Kensington Slim N17 laptop lock', 'Dell Latitude 5440 14 Laptop', 'Grey felt laptop sleeve 13 inch', 'Lenovo laptop docking station']
    .map((name, i) => ({ id: i, shop: 'x', shop_name: 'X', name, price: 20 + i, delivery: 'next_day', cutoff: '12:00', fee: '' }));
  const got = rank(rows, 'laptop').map(r => r.name);
  ok(got.length === 1 && got[0] === 'Dell Latitude 5440 14 Laptop', 'a laptop search keeps the laptop and drops backpacks, risers, locks, sleeves and docking stations: ' + JSON.stringify(got)); }
{ // 14 Dec 01:05 live check, "laptop": four more leaks with their real full names — a backpack abbreviated "BP",
  // a privacy screen whose "for 14\" Laptops" broke the for-clause on the quote mark, and a USB hub.
  const rows = ['Wenger PlayerOne 17 Laptop BP Black', 'Targus 4Vu Magnetic Privacy Screen for 14" Laptops (16:10)', 'StarTech.com 4-Port Portable USB 3.0 Hub for Laptops', 'Refurbished Dell Latitude 5420 Laptop']
    .map((name, i) => ({ id: i, shop: 'x', shop_name: 'X', name, price: 50 + i, delivery: 'next_day', cutoff: '12:00', fee: '' }));
  const got = rank(rows, 'laptop').map(r => r.name);
  ok(got.length === 1 && /Latitude/.test(got[0]), 'a laptop search drops a Laptop BP, a privacy screen for 14" laptops and a USB hub for laptops: ' + JSON.stringify(got)); }
{ // 14 Dec 04:50 dawn sweep across tv, iphone, trainers, perfume, pram and dog food: cases passed for iPhones,
  // socks for trainers, empty atomisers for perfume, hanging toys and an activity book for a pram.
  const mk = (name, i) => ({ id: i, shop: 'x', shop_name: 'X', name, price: 20 + i, delivery: 'next_day', cutoff: '12:00', fee: '' });
  const ip = rank(['iPhone 11 Ridecase', 'Apple iPhone Duo Folio with Kickstand', 'iPhone 8 64GB Space Grey, Grade B'].map(mk), 'iphone').map(r => r.name);
  ok(ip.length === 1 && /Grade B/.test(ip[0]), 'an iphone search keeps the phone, not Ridecases or folios: ' + JSON.stringify(ip));
  const pc = rank(['iPhone 11 Ridecase'].map(mk), 'phone case').map(r => r.name);
  ok(pc.length === 1, 'a phone case search still finds a Ridecase: ' + JSON.stringify(pc));
  const tr = rank(['LeMieux Cushioned Trainer Socks 3 Pack', 'Puma Caven PS Kids Trainers'].map(mk), 'trainers').map(r => r.name);
  ok(tr.length === 1 && /Puma/.test(tr[0]), 'a trainers search keeps the shoes, not trainer socks: ' + JSON.stringify(tr));
  const pf = rank(['Perfume Pod Pure Refillable Atomiser Blue 5ml', 'Al-Rehab Spanish Vanilla Concentrated Perfume Oil 6ml'].map(mk), 'perfume').map(r => r.name);
  ok(pf.length === 1 && /Al-Rehab/.test(pf[0]), 'a perfume search keeps perfume, not empty atomisers: ' + JSON.stringify(pf));
  const pr = rank(['Knitted Pink Bear Pram Toy', 'Activity Pram Book, The Angry Fox', 'Silver Cross Reef Pram'].map(mk), 'pram').map(r => r.name);
  ok(pr.length === 1 && /Silver Cross/.test(pr[0]), 'a pram search keeps the pram, not pram toys or pram books: ' + JSON.stringify(pr)); }
{ // Searching for the carrier itself still finds it.
  const got = rank([{ id: 1, shop: 'x', shop_name: 'X', name: 'Targus laptop bag 15.6 inch', price: 24, delivery: 'next_day', cutoff: '12:00', fee: '' }], 'laptop bag').map(r => r.name);
  ok(got.length === 1, 'a laptop bag search still finds laptop bags: ' + JSON.stringify(got));
  const ruck = rank([{ id: 2, shop: 'x', shop_name: 'X', name: 'Osprey 30L hiking backpack', price: 89, delivery: 'next_day', cutoff: '12:00', fee: '' }], 'backpack').map(r => r.name);
  ok(ruck.length === 1, 'a backpack search still finds backpacks: ' + JSON.stringify(ruck)); }
{ // 14 Dec overnight sweep: "tv" (an HOURLY_QUERIES search) answered "Type what you\u2019re looking for." because
  // two-letter words were dropped, and once they count, the tracker's "tv" matches were brackets, figures and headphones.
  ok(JSON.stringify(searchWords('tv')) === '["tv"]' && JSON.stringify(searchWords('4k tv')) === '["4k","tv"]', 'a two-letter search like "tv" now has words: ' + JSON.stringify(searchWords('tv')));
  const rows = ['McFarlane Outcast Action Figure TV Sidney (Color) 15 cm Toys Figures', 'Funko POP! TV: Futurama - Zapp Brannigan',
    'ProperAV Flat TV Wall Bracket (23" - 43" / 25kg Capacity / VESA Max. 200x200) - Black', 'Mixx StreamPort TV Audio Transmitter',
    'Philips Wireless Over-Ear TV Headphones, Black - SHC5200M2/12', 'Maplin TV Aerial Extension Cable Coaxial RF Male to RF Female',
    'Samsung 43 Inch Full HD Smart TV']
    .map((name, i) => ({ id: i, shop: 'x', shop_name: 'X', name, price: 2 + i, delivery: 'next_day', cutoff: '12:00', fee: '' }));
  const got = rank(rows, 'tv').map(r => r.name);
  ok(got.length === 1 && /Samsung/.test(got[0]), 'a tv search keeps the TV and drops action figures, Funko figures, wall brackets, a transmitter, TV headphones and aerial cables: ' + JSON.stringify(got));
  ok(rank(rows.slice(4, 5), 'tv headphones').length === 1, 'a tv headphones search still finds TV headphones'); }
{ // 14 Dec overnight sweep, "monitor": a \u00a338.99 dual monitor arm and a \u00a351.18 set up kit passed for a monitor.
  const rows = ['Origin Storage Basic Dual Monitor Arm with VESA 75x75 and 100x100', 'Maplin Dual Monitor Set Up Kit',
    'FIFINE HD8 Studio Monitor Headphones', 'AOC AM400B computer monitor Black', 'Motorola Nursery VM75 Video Baby Monitor']
    .map((name, i) => ({ id: i, shop: 'x', shop_name: 'X', name, price: 30 + i, delivery: 'next_day', cutoff: '12:00', fee: '' }));
  const got = rank(rows, 'monitor').map(r => r.name);
  ok(got.length === 2 && got.some(n => /AOC/.test(n)) && got.some(n => /Motorola/.test(n)), 'a monitor search keeps the monitors and drops a monitor arm, a set up kit and studio monitor headphones: ' + JSON.stringify(got));
  ok(rank(rows.slice(0, 1), 'monitor arm').length === 1, 'a monitor arm search still finds monitor arms'); }
{ // 14 Dec overnight sweep, "toaster": "2 Lakeland Toastabags - Toasted Sandwiches In A Toaster" (\u00a36.66) was the cheapest toaster.
  const rows = ['2 Lakeland Toastabags - Toasted Sandwiches In A Toaster', 'Simply Lakeland Black 2 Slice Toaster', 'Architect 2-Slot Toaster in Grey']
    .map((name, i) => ({ id: i, shop: 'x', shop_name: 'X', name, price: 6 + i, delivery: 'next_day', cutoff: '12:00', fee: '' }));
  const got = rank(rows, 'toaster').map(r => r.name);
  ok(got.length === 2 && got.every(n => !/Toastabags/.test(n)), 'a toaster search drops bags that go in a toaster but keeps a toaster "in Grey": ' + JSON.stringify(got)); }
{ // 14 Dec overnight sweep, "watch": "Watch Me Grow Photo Blanket, Black/White" (\u00a34.00) was the cheapest watch.
  const rows = ['Watch Me Grow Photo Blanket, Black/White', 'Oregon Scientific SE332 Zone Trainer 2.0 ECG Heart Rate Monitor Watch - Black']
    .map((name, i) => ({ id: i, shop: 'x', shop_name: 'X', name, price: 4 + i, delivery: 'next_day', cutoff: '12:00', fee: '' }));
  const got = rank(rows, 'watch').map(r => r.name);
  ok(got.length === 1 && /Oregon/.test(got[0]), 'a watch search drops a "Watch Me Grow" blanket and keeps a real watch: ' + JSON.stringify(got)); }
{ // 26 Dec: after the reads were combined, the 18:18 "toaster" speed trial still timed the own engine at 1677ms (86ms at
  // 17:17) — a search ships ~1.9MB of index rows out of the database, and that transfer swings with where the Worker runs.
  // With OWN_IDX_CACHE_MS set (wrangler.toml, 5 minutes) the rows are kept in Worker memory between searches.
  const env = { DB: D1, OWN_IDX_CACHE_MS: 60000 };
  const warm = await own.run({ env, q: 'umbrella' });
  ok(warm.summary.indexed, 'with the memory copy on, the first search still reads and uses the index');
  db.prepare("DELETE FROM lab_cache WHERE k LIKE 'own-index:%'").run();
  const fromMem = await own.run({ env, q: 'umbrella' });
  ok(fromMem.summary.indexed && !fromMem.summary.indexBuilt && fromMem.items.map(i => i.name).join() === warm.items.map(i => i.name).join(),
    'within the 5 minutes the index comes from Worker memory: the database copy was deleted and the search still answered from the index, unchanged');
  add('uh:memnew', 'uh', 'Collapsible Travel Umbrella, red', 13.5);
  const freshRun = await own.run({ env, q: 'travel umbrella' });
  ok(freshRun.items.some(i => i.name === 'Collapsible Travel Umbrella, red'),
    'a product added while the memory copy is live still appears at once, because the newest product number is read fresh every search'); }
{ // 26 Dec, 19:55 size read: the own-index rows total 3.47MB (shards 0.44 to 0.64MB each, layers L0–L2 1.37MB), and a
  // one-word search only ever opens one shard, so the cold read fetching all four shipped ~1.6MB it never looked at.
  // Now it fetches only the shards the search's words hash to, and a later search whose words need a shard the memory
  // copy lacks fetches just that shard and keeps it. "umbrella" hashes to shard 1, "travel" to shard 0.
  db.prepare("DELETE FROM lab_cache WHERE k LIKE 'own-index:%'").run();
  await own.run({ env: { DB: D1 }, q: 'umbrella' }); // rebuilds the full index in the database (and in memory, unused below)
  const bound = [];
  const spyDB = { prepare(sql) { const p = D1.prepare(sql); return { bind(...x) { bound.push(...x.map(String)); p.bind(...x); return this; }, all: () => p.all(), run: () => p.run() }; } };
  await new Promise(r => setTimeout(r, 10)); // the 1ms memory copy from the line above has expired: the next search reads cold
  const cold = await own.run({ env: { DB: spyDB, OWN_IDX_CACHE_MS: 1 }, q: 'umbrella' });
  ok(cold.summary.indexed && cold.items.some(i => i.name === 'Golf umbrella, black')
    && bound.includes('own-index:1') && !bound.some(a => ['own-index:0', 'own-index:2', 'own-index:3'].includes(a)),
    'a cold "umbrella" read fetches its own shard and not the three shards the search never opens');
  const env = { DB: D1, OWN_IDX_CACHE_MS: 60000 };
  const merge = await own.run({ env, q: 'travel umbrella' }); // "travel" needs shard 0, which the cold read above skipped
  ok(merge.summary.indexed && merge.items.some(i => i.name === 'Travel umbrella, red'),
    'a search needing a shard the memory copy lacks fetches it and still answers from the index');
  db.prepare("DELETE FROM lab_cache WHERE k LIKE 'own-index:%'").run();
  const kept = await own.run({ env, q: 'travel umbrella' });
  ok(kept.summary.indexed && kept.items.map(i => i.name).sort().join() === merge.items.map(i => i.name).sort().join(),
    'the fetched shard joined the memory copy: with the database rows deleted, the same search still answers unchanged'); }
{ // 26 Dec, 19:55 size read: the closed layers L0–L1 plus the open L2 were 1.37MB of the 3.47MB index, and every cold
  // search read every layer row whole, because layers aren't sharded. A closed layer (20,000 products) is never rebuilt
  // again, so it is now merged into the big shards once and its row deleted; only the open layer still rides along.
  const basis = buildIndex([{ rid: 2, name: 'Steel Kettle' }, { rid: 5, name: 'Desk Lamp' }]);
  const extra = Object.fromEntries(buildIndex([{ rid: 9, name: 'Travel Kettle' }]).flatMap(j => Object.entries(JSON.parse(j))));
  const merged = mergeLayers(basis, [extra]);
  const find = w => lookup(Object.fromEntries(merged.map((v, i) => [i, v])), [w]);
  ok(JSON.stringify(find('kettle')) === '[2,9]' && JSON.stringify(find('travel')) === '[9]' && JSON.stringify(find('lamp')) === '[5]',
    'mergeLayers folds a layer’s words into the right shards, keeping each word’s row numbers in order');
  ok(mergeLayers(['{}', '{}', '{}', '{}'], [{ kettle: Array(1000000).fill('1').join(',') }]) === null,
    'a merge that would push a shard past the size cap is refused, so the layers are kept instead'); }
{ db.prepare("DELETE FROM lab_cache WHERE k LIKE 'own-index:%'").run();
  // Build the index state by hand: a main index over the oldest third of the products, a closed layer (marked full at
  // 20,000 products) over the middle third, and an open layer over the rest, exactly as the live rows looked on 26 Dec.
  const rows = db.prepare("SELECT rowid AS rid, name FROM tracked_products WHERE stock = 'in' ORDER BY rowid").all().map(r => ({ rid: Number(r.rid), name: r.name }));
  const cut1 = Math.floor(rows.length / 3), cut2 = Math.floor(2 * rows.length / 3), maxRid = rows[rows.length - 1].rid;
  const main = rows.slice(0, cut1), closedRows = rows.slice(cut1, cut2), openRows = rows.slice(cut2);
  const flat = part => JSON.stringify(Object.fromEntries(buildIndex(part).flatMap(j => Object.entries(JSON.parse(j)))));
  const putRow = (k, v) => db.prepare('INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES (?, ?, ?)').run(k, now, v);
  buildIndex(main).forEach((v, i) => putRow('own-index:' + i, v));
  putRow('own-index:meta', JSON.stringify({ built: now, maxRid: main[main.length - 1].rid, products: main.length, bytes: 1 }));
  putRow('own-index:layers', JSON.stringify([{ from: main[main.length - 1].rid, to: closedRows[closedRows.length - 1].rid, products: 20000 },
    { from: closedRows[closedRows.length - 1].rid, to: maxRid, products: openRows.length }]));
  putRow('own-index:L0', flat(closedRows)); putRow('own-index:L1', flat(openRows));
  const before = await own.run({ env: { DB: D1 }, q: 'umbrella' });
  const layersNow = JSON.parse(db.prepare("SELECT v FROM lab_cache WHERE k = 'own-index:layers'").get().v);
  const metaNow = JSON.parse(db.prepare("SELECT v FROM lab_cache WHERE k = 'own-index:meta'").get().v);
  ok(before.summary.indexed && before.items.some(i => i.name === 'Golf umbrella, black') && before.items.some(i => i.name === 'Collapsible Travel Umbrella, red'),
    'with a closed layer present, the search still finds products from the main index and the layers');
  ok(layersNow.length === 1 && layersNow[0].to === maxRid && metaNow.maxRid === closedRows[closedRows.length - 1].rid && metaNow.products === main.length + 20000
    && !db.prepare("SELECT v FROM lab_cache WHERE k = 'own-index:L1'").get()
    && db.prepare("SELECT v FROM lab_cache WHERE k = 'own-index:L0'").get().v === flat(openRows),
    'that search merged the closed layer into the shards and deleted its row; the open layer became L0');
  let mergedReads = 0;
  const countAfter = { prepare(sql) { const p = D1.prepare(sql); return { bind(...x) { p.bind(...x); return this; }, async all() { mergedReads++; return p.all(); }, async run() { return p.run(); } }; } };
  const after = await own.run({ env: { DB: countAfter }, q: 'umbrella' });
  ok(mergedReads === 4 && after.items.map(i => i.name).sort().join() === before.items.map(i => i.name).sort().join(),
    'after the merge an ordinary search is back to 4 reads and answers exactly as before'); }
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
