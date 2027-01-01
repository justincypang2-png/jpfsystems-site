// How /search merges its sources into the four arrival groups (today, tomorrow, no estimate, later): the limits per group,
// what is dropped as a duplicate, where accessories and local shops go, and the order sources are added in
// (shop feeds and sign-up shops, then Vefra Direct, then live eBay). Real SQLite stands in for D1; eBay is mocked.
// Before 14 Dec 2026 the limits were only checked for eBay on its own (nextday.test.mjs): nothing filled a group from the
// database, so "at most 8 per group", "local shops keep a place" and the duplicate rule had never been run by a test.
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
const { default: worker, SEARCH_CACHE } = await import('../../worker.js?merge=' + Date.now());
// A fixed ordinary Monday, not the real clock: this file's local shops are open every day and expected "today", which
// stopped being true on the real 25 Dec 2026 once daysUntilOpen learnt the days shops shut (25 Dec overnight sweep).
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-14T12:00:00Z') });
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); process.exitCode = 1; } };
const db = new DatabaseSync(':memory:');
readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(s => s.trim()).filter(Boolean).forEach(s => db.exec(s));
const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); } }; } };
let rid = 0;
const add = (id, shop, name, price, speed, dfee = '£3.95 delivery') => { rid++;
  db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, img, url, stock, speed, arrive, dfee, updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(rid, id, shop, name, '', '', price, '', 'https://t.test/' + rid, 'in', speed, '', dfee, '2026-12-14');
  db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?,?,?,?)').run(rid, name, '', ''); };
const two = n => String(n).padStart(2, '0');
let EBAY = {}; // search words -> listings, each [title, days until the seller's latest delivery date (null = no estimate), price]
globalThis.fetch = async u => { u = String(u);
  if (u.includes('oauth2/token')) return new Response(JSON.stringify({ access_token: 'T', expires_in: 7200 }));
  if (!u.includes('itemLocationCountry%3AGB')) return new Response(JSON.stringify({ itemSummaries: [] })); // sellers abroad: none here (abroad.test.mjs)
  const q = new URL(u).searchParams.get('q');
  return new Response(JSON.stringify({ itemSummaries: (EBAY[q] || []).map(([title, days, price], i) => ({ title, price: { value: String(price || 30 + i) }, itemWebUrl: 'https://www.ebay.co.uk/itm/' + q.replace(/\W/g, '') + i,
    shippingOptions: [days == null ? { shippingCost: { value: '0.00' } } : { shippingCost: { value: '0.00' }, maxEstimatedDeliveryDate: new Date(Date.now() + days * 864e5).toISOString() }] })) })); };
const KEYS = { EBAY_CLIENT_ID: 'e', EBAY_CLIENT_SECRET: 's' };
const search = async (q, env = {}, area = 'SE15') => (await (await worker.fetch(new Request('https://api.test/search?trace=1&q=' + encodeURIComponent(q) + (area ? '&area=' + area : '')), { DB: D1, OWN_GATE_MS: 0, OWN_RACE_MS: 30000, ...env }, { waitUntil() {} })).json());
const by = (list, speed) => list.filter(p => p.speed === speed);

// ---------- A. at most 8 per arrival group from the database, cheapest first, groups in order of arrival ----------
// 12 shops sell the same kettle in each of three speeds, and 3 more give no speed at all.
for (let i = 1; i <= 12; i++) { add('aw:kt' + i, 'Today Shop ' + two(i), 'Travel kettle 1L', 30 - i, 'today'); add('aw:km' + i, 'Tomorrow Shop ' + two(i), 'Travel kettle 1L', 10 + i, 'tomorrow'); add('aw:kl' + i, 'Later Shop ' + two(i), 'Travel kettle 1L', 5 + i, 'later'); }
for (let i = 1; i <= 3; i++) add('aw:ku' + i, 'Vague Shop ' + i, 'Travel kettle 1L', 2 + i, i === 1 ? '' : i === 2 ? 'soon' : 'week');
let j = await search('kettle'), P = j.products;
ok(by(P, 'today').length === 8 && by(P, 'tomorrow').length === 8 && by(P, 'later').length === 8, '39 kettles in the database: 8 shown for today, 8 for tomorrow, 8 for later (got ' + ['today', 'tomorrow', 'later'].map(s => by(P, s).length).join('/') + ')');
ok(by(P, 'unknown').length === 3 && P.length === 27, 'a product whose speed is blank or a word Vefra doesn’t use ("soon", "week") goes in the no-estimate group and is sent as "unknown"');
ok(P.map(p => p.speed).join().replace(/(\w+)(,\1)+/g, '$1') === 'today,tomorrow,unknown,later', 'groups come in order: today, tomorrow, no estimate, later — even though the later ones are the cheapest');
ok(by(P, 'today').map(p => p.price).join() === '18,19,20,21,22,23,24,25' && by(P, 'tomorrow').map(p => p.price).join() === '11,12,13,14,15,16,17,18', 'when the match is equally good, the 8 kept in a group are the 8 cheapest, cheapest first');
ok(j.trace.groups.today === 8 && j.trace.groups.unknown === 3 && j.trace.sources.find(s => s.id === 'feeds').found === 39 && j.trace.sources.find(s => s.id === 'feeds').kept === 27, 'the trace says 39 found, 27 kept');
ok(j.trace.ukCheapest === 6.95, 'trace: the cheapest UK total counts delivery (£3 + £3.95), whichever group it is in');

// ---------- B. the same product from the same shop is shown once ----------
add('aw:t1', 'Argos', 'Two slice toaster white', 20, 'tomorrow'); add('aw:t2', 'Argos', 'Two slice toaster white', 18, 'tomorrow');
add('aw:t3', 'Argos', 'TWO SLICE TOASTER WHITE', 17, 'today'); add('aw:t4', 'Currys', 'Two slice toaster white', 19, 'tomorrow');
P = (await search('toaster')).products;
ok(P.filter(p => p.shop === 'Argos').length === 1 && P.find(p => p.shop === 'Argos').price === 17, 'Argos lists one toaster three times (two prices, one in capitals): shown once, at its lowest price (got ' + P.filter(p => p.shop === 'Argos').map(p => '£' + p.price).join(', ') + ')');
ok(P.filter(p => p.shop === 'Currys').length === 1 && P.length === 2, 'the same toaster at another shop is a different offer and stays');

// ---------- C. accessories only fill what real products leave ----------
for (let i = 1; i <= 6; i++) add('aw:b' + i, 'Blender Shop ' + i, 'Jug blender 600W', 40 + i, 'today');
for (let i = 1; i <= 4; i++) add('aw:ba' + i, 'Spares Shop ' + i, 'Jug blender replacement lid', i, 'today');
j = await search('blender'); P = j.products;
ok(P.length === 8 && P.slice(0, 6).every(p => !p.accessory) && P.slice(6).every(p => p.accessory), '6 blenders and 4 cheap spare lids arriving today: the 6 blenders first, then 2 lids (8 in all)');
ok(j.trace.accessoriesMovedDown === 2 && j.trace.ukCheapest === 44.95, 'trace: 2 accessories moved down, and the cheapest UK total is a blender (£41 + £3.95), not a £1 lid');
for (let i = 7; i <= 9; i++) add('aw:b' + i, 'Blender Shop ' + i, 'Jug blender 600W', 40 + i, 'today');
P = (await search('blender')).products;
ok(P.length === 8 && P.every(p => !p.accessory), 'with 9 blenders arriving today, no spare lid takes a place');
P = (await search('blender replacement lid')).products;
ok(P.length === 4 && P.every(p => !p.accessory), 'someone who types "replacement" wants the spare: it is not an accessory then');

// ---------- C2. the 17 Dec 2026 overnight sweep ----------
// That night's live "kettle" search led with "Origin Storage C13 (Kettle) to UK Power Cord" (£17.48) and "Lindy 30446 1m UK
// 3 Pin Plug To Right Angle IEC C13 (Kettle)" (£7.58) — IEC jargon calls the cord a "kettle lead" — so cord and plug are now
// accessory words; and the real "Apple Watch Series 9 … Graphite Stainless Steel Case" (£621.32) was flagged as an accessory
// because of the word "case", so a material before "case" (the watchmaker's sense) no longer counts.
add('aw:w1', 'Watch Shop', 'Apple Watch Series 9 GPS + Cellular 41mm Graphite Stainless Steel Case', 621.32, 'today');
add('aw:w2', 'Strap Shop', 'Classic watch strap 22mm leather', 9, 'today');
P = (await search('watch')).products;
ok(P.length === 2 && P[0].price === 621.32 && !P[0].accessory && P[1].accessory, 'the watchmaker’s "Stainless Steel Case" is the watch itself: it stays above the £9 strap');
add('aw:pj1', 'Beamer Shop', 'Mini projector 1080p portable', 89, 'today');
add('aw:pj2', 'Cord Shop', 'Projector power cord with UK 3 pin plug', 7.58, 'today');
P = (await search('projector')).products;
ok(P.length === 2 && P[0].price === 89 && !P[0].accessory && P[1].accessory, 'a mains cord with a plug sits below the real thing, not above it');
// The same sweep found 2,348 rows showing feed HTML entities to shoppers ("…MacBook Pro &amp; MacBook Air…", "it&#039;s"):
// rows imported before the importer decoded them are decoded on the way out.
add('aw:e1', 'Entity Shop', 'Dell &quot;Latitude&quot; 5420 it&#039;s got 16GB &amp; 512GB', 299, 'today');
P = (await search('latitude')).products;
ok(P.length === 1 && P[0].name === 'Dell "Latitude" 5420 it\'s got 16GB & 512GB', 'HTML entities left in older imported names are decoded before a shopper sees them (got "' + (P[0] || {}).name + '")');

// ---------- D. local shops: only where they deliver, and they keep a place when big shops fill the group ----------
db.prepare("INSERT INTO local_shops (id, name, areas, how, days, phone) VALUES ('rye', 'Rye Lane Lighting', 'SE15 SE22', 'own', '', '020 7000 0000'), ('manc', 'Northern Lights', 'M', 'courier', '', ''), ('old', 'Stale List Lamps', 'SE15', 'own', '', ''), ('coll', 'Collect Only Lamps', 'SE', 'collect', '', '')").run();
db.prepare("UPDATE local_shops SET list_ok = ? WHERE id = 'old'").run(new Date(Date.now() - 4 * 864e5).toISOString());
db.prepare("UPDATE local_shops SET list_ok = ? WHERE id = 'rye'").run(new Date(Date.now() - 2 * 864e5).toISOString());
for (let i = 1; i <= 8; i++) add('aw:l' + i, 'Big Lamp Shop ' + i, 'Bedside lamp brass', 10 + i, 'today');
for (let i = 1; i <= 6; i++) add('local:rye:' + i, 'Rye Lane Lighting', 'Bedside lamp brass no ' + i, 30 + i, 'today', 'Delivery charge set by the shop');
add('local:manc:1', 'Northern Lights', 'Bedside lamp brass', 5, 'today'); add('local:old:1', 'Stale List Lamps', 'Bedside lamp brass', 5, 'today'); add('local:coll:1', 'Collect Only Lamps', 'Bedside lamp brass', 50, 'today');
add('local:gone:1', 'Closed Down Lamps', 'Bedside lamp brass', 4, 'today'); // a product left behind by a shop no longer in the list
P = (await search('bedside lamp', {}, 'SE15 4AA')).products;
const loc = P.filter(p => p.local);
ok(by(P, 'today').length === 12 && P.filter(p => !p.local).length === 8, 'SE15: 8 big-shop lamps and 7 local ones arrive today: the group grows to 12 so local shops are still seen (got ' + by(P, 'today').length + ')');
ok(loc.length === 4 && loc.filter(p => p.shopId === 'rye' && p.phone === '020 7000 0000' && p.collect === false).length === 3 && loc.filter(p => p.shopId === 'coll' && p.collect === true).length === 1,
  'the 4 local places go to the two shops that serve SE15: 3 from the one that delivers (with its phone number) and 1 from the collect-only shop, marked as collect');
ok(!P.some(p => /Northern|Stale|Closed Down/.test(p.shop)), 'not shown: a Manchester shop, a shop whose list was last read 4 days ago, and products of a shop no longer on the list');
P = (await search('bedside lamp', {}, 'SE22')).products;
ok(P.filter(p => p.local).length === 4, 'SE22 is also on the Rye Lane shop’s list');
P = (await search('bedside lamp', {}, 'SE1')).products;
ok(P.filter(p => p.local).length === 1 && P.find(p => p.local).collect === true && P.find(p => p.local).shopId === 'coll', 'SE1: only the shop that covers all of "SE" appears, marked collect-only (the SE15 shop does not deliver there)');
P = (await search('bedside lamp', {}, 'M1 1AE')).products;
ok(P.filter(p => p.local).length === 1 && P.find(p => p.local).shop === 'Northern Lights' && P[0].local, 'Manchester (M1): the Manchester shop appears, and first, being the cheapest that arrives today');
P = (await search('bedside lamp', {}, '')).products;
ok(P.length === 8 && !P.some(p => p.local), 'no postcode given: no local shop is promised, the 8 national results still show');
P = (await search('bedside lamp', {}, 'S15')).products;
ok(!P.some(p => p.local), 'Sheffield S15 is not London SE15: no local results');

// ---------- E. wordy searches: every word if anything has them all, otherwise at least half the words ----------
add('aw:h1', 'Garden Co', 'Garden hose 15m', 12, 'tomorrow'); add('aw:h2', 'Garden Co', 'Garden hose reel cart', 25, 'tomorrow'); add('aw:h3', 'Garden Co', 'Garden gnome', 8, 'tomorrow'); add('aw:h4', 'Pipe Co', 'Hose 30m yellow', 14, 'tomorrow');
P = (await search('garden hose 30m')).products;
ok(P.length === 3 && !P.some(p => /gnome/.test(p.name)), '"garden hose 30m": nothing has all three words, so products with two of them show (both garden hoses and the 30m hose), not the gnome with one');
add('aw:h5', 'Garden Co', 'Garden hose 30m', 19, 'tomorrow');
P = (await search('garden hose 30m')).products;
ok(P.length === 1 && P[0].price === 19, 'once a product has all three words, only it shows');
P = (await search('a b c !!')).products;
ok(P.length === 0, 'a search of single letters and punctuation finds nothing and does not fail');
P = (await search('garden hose 30m one two three four five six seven')).products;
ok(Array.isArray(P), 'a ten-word search is cut to its first six words and still answers');

// ---------- E2. a search word only counts at the start of a word in the name ----------
// The 22:18 "hot water bottle" live check on 17 Dec (lab_runs, variant-not-item while searching "jeans") listed four Epson
// "Ink bottle … Photos 70ml" printer refills in the first 8: plain includes() found "hot" hiding inside "Photos", and with
// "bottle" that made 2 of 3 words. A word matches only where a word in the product's name starts with it.
add('aw:hw1', 'Printer Shop', 'Epson 106 Ink bottle yellow 5K pages 3400 Photos 70ml', 15.83, 'tomorrow');
add('aw:hw2', 'Flask Shop', 'Insulated water bottle 500ml steel', 11, 'tomorrow');
P = (await search('hot water bottle')).products;
ok(P.length === 1 && P[0].price === 11, '"hot water bottle" with nothing exact in the feeds: the water bottle (2 of 3 words) shows, the Epson ink refill ("Photos" is not "hot") does not (got ' + P.map(p => p.name).join('; ') + ')');
// ---------- E3. the most-words fallback must still contain the thing itself ----------
// Every hourly live check on 20 Dec (lab_runs, variant-not-item) listed "tado° Wireless Smart Thermostat with Hot Water
// Control Starter Kit V3+" (£156.17) 3rd of 11 for "hot water bottle": "hot" + "water" made 2 of 3 words, and no feed
// sells a real hot water bottle to outrank it. The fallback now also requires the query's last word that isn't a
// measurement ("hot water bottle" → bottle, "garden hose 30m" → hose), so a thermostat never passes for a bottle.
add('aw:hw3', 'Heating Shop', 'tado Wireless Smart Thermostat with Hot Water Control Starter Kit V3+', 156.17, 'tomorrow');
P = (await search('hot water bottle')).products;
ok(P.length === 1 && P[0].price === 11, '"hot water bottle": the thermostat with "hot water control" (2 of 3 words but no bottle) is dropped, the water bottle stays (got ' + P.map(p => p.name).join('; ') + ')');
P = (await search('garden hose 30m')).products;
ok(P.length === 1 && P[0].price === 19, 'the "garden hose 30m" exact match still shows: a trailing measurement is not the head word');

// The same rule for live listings, which must have every word: "Swatch" is not a watch match.
EBAY['watch'] = [['Swatch bracelet 20mm silver', 1], ['Casio watch silver F-91W', 1]];
P = (await search('watch', KEYS)).products;
ok(P.some(p => /Casio watch/.test(p.name)) && !P.some(p => /Swatch/.test(p.name)), 'live listings: "Casio watch" has the word, "Swatch bracelet" only contains its letters and is dropped');

// ---------- F. live eBay listings take the places the database leaves, never more than 8 in a group ----------
for (let i = 1; i <= 5; i++) add('aw:r' + i, 'Coat Shop ' + i, 'Kids raincoat yellow', 20 + i, 'tomorrow');
EBAY['raincoat'] = [...Array(10)].map((_, i) => ['Raincoat for adults size ' + i, 1]);
j = await search('raincoat', KEYS); P = j.products;
const tm = by(P, 'tomorrow');
ok(tm.length === 8 && tm.slice(0, 5).every(p => p.src === 'feeds') && tm.slice(5).every(p => p.src === 'ebay'), '5 shop raincoats and 10 eBay ones arrive tomorrow: the 5 shops first, then 3 from eBay, 8 in all (got ' + tm.map(p => p.src).join(',') + ')');
ok(j.trace.sources.find(s => s.id === 'ebay').matched === 10 && j.trace.sources.find(s => s.id === 'ebay').kept === 3, 'the trace says eBay matched 10 and 3 were kept');
for (let i = 6; i <= 9; i++) add('aw:r' + i, 'Coat Shop ' + i, 'Kids raincoat yellow', 20 + i, 'tomorrow');
EBAY['raincoat yellow'] = [['Raincoat yellow adults', 1], ['Raincoat yellow adults slow post', 4], ['Raincoat yellow cover bag', 1]];
P = (await search('raincoat yellow', KEYS)).products;
ok(by(P, 'tomorrow').length === 8 && by(P, 'tomorrow').every(p => p.src === 'feeds'), 'when shops already fill tomorrow’s 8 places, eBay adds none there');
ok(by(P, 'later').length === 1 && by(P, 'later')[0].src === 'ebay', 'but eBay’s slower listing still shows under "later"');
// Different eBay sellers selling an identically-worded listing are one line, not ten.
EBAY['wellies'] = [...Array(5)].map(() => ['Green wellies size 5', 1]);
P = (await search('wellies', KEYS)).products;
ok(P.length === 1, 'five eBay listings with word-for-word the same title show once');

// ---------- G. Vefra Direct (the own engine): after the shops' own rows, before eBay, and never the same product twice ----------
const now = new Date().toISOString();
db.prepare("INSERT INTO shop_routes (id, name, site, delivery, cutoff, fee) VALUES ('uh', 'Umbrella Heaven', 'https://uh.test', '', '', '£4.95, free over £40')").run();
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'uh', 'shopify', 'ok', 3)").run(now);
const track = (id, name, price) => db.prepare("INSERT INTO tracked_products (id, shop, name, price, stock, url, last_seen) VALUES (?, 'uh', ?, ?, 'in', ?, ?)").run(id, name, price, 'https://uh.test/p/' + id, now);
track('uh:1', 'Golf umbrella, black', 29.99); track('uh:2', 'Compact umbrella', 45);
add('aw:u1', 'Umbrella Heaven', 'Golf umbrella, black', 29.99, '', '£4.95, free over £40'); // the same shop also sends a feed, with the same product
add('aw:u2', 'Brolly Barn', 'Golf umbrella, black', 27, '');
EBAY['umbrella'] = [['Umbrella windproof no estimate', null], ['Umbrella golf no estimate', null], ['Umbrella third no estimate', null]];
P = (await search('umbrella', KEYS)).products;
ok(!P.some(p => p.src === 'own'), 'Vefra Direct stays out of live search until JP approves it in HQ (no row for the experiment: off)');
db.prepare("INSERT INTO experiments (id, title, status) VALUES ('own-engine', 'Own engine', 'running')").run();
P = (await search('umbrella', KEYS)).products;
ok(!P.some(p => p.src === 'own'), 'still off while the experiment is only running in the Sandbox');
db.prepare("UPDATE experiments SET status = 'approved' WHERE id = 'own-engine'").run(); // in this test database only; live, only JP's Approve button in HQ does this
j = await search('umbrella', KEYS); P = j.products;
const golf = P.filter(p => p.shop === 'Umbrella Heaven' && /^Golf umbrella/.test(p.name));
ok(P.some(p => p.src === 'own' && p.name === 'Compact umbrella'), 'approved: Vefra Direct’s products join the results');
ok(golf.length === 1, 'Umbrella Heaven’s golf umbrella is in its feed and in Vefra Direct: shown once, not twice (got ' + golf.length + ': ' + golf.map(p => p.src).join(', ') + ')');
ok(golf[0] && golf[0].src === 'feeds', 'the feed’s row is the one kept (it was added first)');
ok(P.filter(p => /^Golf umbrella/.test(p.name)).length === 2, 'the same umbrella at Brolly Barn is a different offer and stays');
const order = by(P, 'unknown').map(p => p.src).join(',').replace(/(\w+)(,\1)+/g, '$1');
ok(order === 'feeds,own,ebay', 'within a group: shops’ own rows, then Vefra Direct, then eBay (got ' + order + ')');
ok(by(P, 'unknown').filter(p => p.src === 'ebay').length === 2, 'eBay listings with no delivery estimate: 2 at most');
const own = P.find(p => p.src === 'own' && p.name === 'Compact umbrella');
ok(own.fee === 'Free delivery' && own.stock === 'in' && own.price === 45, 'a Vefra Direct result says what delivery costs for that item (£45 is over the shop’s £40 free-delivery level)');
// The trace says where Vefra Direct's own time went (27 Dec: the 22:17 speed trial could only say "own 1179ms").
const ownSrc = j.trace.sources.find(s => s.id === 'own');
ok(ownSrc.detail && ['idx', 'stats', 'wait', 'main', 'rank'].every(k => Number.isFinite(ownSrc.detail[k])), 'the traced own source carries the engine’s intra-read timings (idx, stats, wait, main, rank)');
// Price-history badges (approved by JP in HQ, 1 Jan 2027): a real saved fall shows as a small line; no history, no badge.
ok(!P.some(p => p.hist), 'no saved price history yet: no badge on any result');
db.prepare("UPDATE tracked_products SET first_seen = ?, variants = 1 WHERE id = 'uh:2'").run(new Date(Date.now() - 10 * 864e5).toISOString());
db.prepare("INSERT INTO tracked_prices (pid, ts, price) VALUES ('uh:2', ?, 55), ('uh:2', ?, 45)").run(new Date(Date.now() - 10 * 864e5).toISOString(), new Date(Date.now() - 2 * 864e5).toISOString());
SEARCH_CACHE.clear();
j = await search('umbrella', KEYS); P = j.products;
const badged = P.find(p => p.src === 'own' && p.name === 'Compact umbrella');
ok(badged && badged.hist === 'Down £10.00 in the last 7 days (was £55.00)', 'Compact umbrella fell from £55 to £45 two days ago: it says so in plain words (got ' + (badged && badged.hist) + ')');
ok(P.filter(p => p.hist).length === 1, 'only the product whose saved price really fell carries a badge');
db.prepare("UPDATE tracked_products SET variants = 3 WHERE id = 'uh:2'").run(); SEARCH_CACHE.clear();
P = (await search('umbrella', KEYS)).products;
ok(!P.some(p => p.hist), 'the same fall on a product with several sizes or colours earns no badge (the cheapest size may just be back in stock)');
// Vefra Direct's items pass the same accessory rules as every other source. The 17:50 sprint run on 1 Jan 2027 found
// live "laptop" STILL led by "Screwdriver Set Relife RL728B Laptop Repair" (£19, FoneFunShop) 45 minutes after e456ed3
// taught partOf to catch it: the rule was deployed, but own-engine rows were the one source merged without isAcc.
track('uh:4', 'Umbrella Repair Tool Kit with Tweezers', 3);
SEARCH_CACHE.clear();
P = (await search('umbrella', KEYS)).products;
const tool = P.find(p => p.src === 'own' && /Repair Tool Kit/.test(p.name));
ok(tool && tool.accessory === true, 'a repair tool kit from Vefra Direct is flagged as not the thing itself (got ' + (tool ? 'accessory: ' + tool.accessory : 'no such result') + ')');
const ownG = tool ? P.filter(p => p.src === 'own' && p.speed === tool.speed) : [];
ok(ownG.length >= 2 && ownG[0].name === 'Compact umbrella' && ownG[ownG.length - 1] === tool, 'within Vefra Direct, the real umbrella comes before the repair tool (got ' + ownG.map(p => p.name).join(' | ') + ')');
const plain = await (await worker.fetch(new Request('https://api.test/search?q=umbrella&area=SE15'), { DB: D1, OWN_GATE_MS: 0, ...KEYS }, { waitUntil() {} })).json();
ok(plain.products.length === P.length && plain.products.every(p => !('src' in p)) && !('rescue' in plain), 'the shopper’s (untraced) answer has the same products, without source tags or rescue links');
console.log(`\n${pass} passed, ${fail} failed`);
