// Vefra Lab (sandbox): experiments run here, never on the live engine; JP's decisions need the control key; Claude web search is
// capped, cached, only links to shops that appeared in the search results, and never to Amazon or eBay. eBay and Claude are mocked.
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
const { app, trials, trialStep, hourlyTry, TRIAL_QUERIES, HOURLY_QUERIES } = await import('../../lab/lab.js?t=' + Date.now());
const { EXPERIMENTS: EXPERIMENTS_H } = await import('../../lab/experiments/index.js');
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const db = new DatabaseSync(':memory:');
readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(s => s.trim()).filter(Boolean).forEach(s => db.exec(s));
const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); }, _run() { return st.run(...a); } }; }, async batch(l) { return l.map(s => s._run()); } };
const AI = { run: async () => ({ response: 'エアフライヤー' }) };
const REGISTRY = readFileSync(new URL('../../../data/registry.json', import.meta.url), 'utf8');

// ---------- mocked outside world ----------
const days = n => new Date(Date.now() + n * 864e5).toISOString();
const item = (title, price, from, ship = 3, cur = 'GBP') => ({ title, price: { value: String(price), currency: cur }, itemWebUrl: 'https://www.ebay.co.uk/itm/' + Math.random().toString(36).slice(2),
  itemLocation: { country: from }, shippingOptions: ship == null ? [{ maxEstimatedDeliveryDate: days(9) }] : [{ shippingCost: { value: String(ship), currency: 'GBP' }, maxEstimatedDeliveryDate: days(from === 'GB' ? 1 : 10) }] });
const EBAY = {
  GB: [item('Tower air fryer 4L', 45, 'GB', 0), item('Ninja air fryer AF100', 79, 'GB', 0)],
  WORLDWIDE: [item('Tower air fryer 4L', 44, 'GB', 0), item('Air fryer 5L uk stock', 50, 'GB', 0)],  // what eBay really does: UK sellers first
  JP: [item('Air fryer compact 3L Japan UK plug', 30, 'JP', 9), item('Air fryer silicone case', 5, 'JP', 2), item('Rice cooker', 20, 'JP', 5)],
  CN: [item('Tower air fryer 4L digital UK plug', 25, 'CN', 8), item('Air fryer no postage price', 10, 'CN', null), item('Air fryer USD', 9, 'CN', 2, 'USD')],
  HK: [], KR: [item('Air fryer premium 6L', 90, 'KR', 20)], TW: 'error',
};
let ebayCalls = [], claudeCalls = [], claudeAnswer = null, robotsCalls = 0;
const ROBOTS = {
  'www.amazon.co.uk': 'User-agent: *\nDisallow: /s?\nAllow: /s?k=lego$\nDisallow: /dp/\n',
  'www.ebay.co.uk': '# Automated scraping, buy-for-me agents, LLM-driven bots ... is strictly prohibited.\nUser-agent: *\nDisallow: /sch/\n',
  'www.argos.co.uk': 'User-agent: Googlebot\nDisallow:\n\nUser-agent: *\nAllow: /\n',
  'www.johnlewis.com': 'User-agent: *\nDisallow: /search\n\nUser-agent: NoLagBot\nDisallow:\n',
  'www.boots.com': 403,
};
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (u.includes('/oauth2/token')) return new Response(JSON.stringify({ access_token: 't', expires_in: 7200 }));
  if (u.includes('/item_summary/search')) {
    const f = decodeURIComponent(new URL(u).searchParams.get('filter')); ebayCalls.push(f);
    const c = (f.match(/itemLocationCountry:([A-Z]{2})/) || [])[1] || (f.includes('WORLDWIDE') ? 'WORLDWIDE' : '');
    if (EBAY[c] === 'error') return new Response(JSON.stringify({ errors: [{ message: 'Temporary problem' }] }), { status: 500 });
    return new Response(JSON.stringify({ itemSummaries: EBAY[c] || [] }));
  }
  if (u.endsWith('/data/registry.json')) return new Response(REGISTRY);
  if (u.endsWith('/robots.txt')) { const r = ROBOTS[new URL(u).hostname]; robotsCalls++; return r === undefined ? new Response('', { status: 404 }) : r === 403 ? new Response('no', { status: 403 }) : new Response(r); }
  if (u === 'https://api.anthropic.com/v1/messages') { claudeCalls.push(JSON.parse(o.body)); return new Response(JSON.stringify(claudeAnswer)); }
  throw new Error('unexpected fetch ' + u);
};

const base = { DB: D1, AI, EBAY_CLIENT_ID: 'id', EBAY_CLIENT_SECRET: 's' };
const call = async (path, env = base, init) => { const r = await app.fetch(new Request('https://lab.test' + path, init), env, { waitUntil() {} }); return { status: r.status, j: await r.json().catch(() => null) }; };
const post = (path, body, env) => call(path, env, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain' } });
const seed = (id, status, title = id) => db.prepare('INSERT INTO experiments (id, title, kind, what, why, status, by, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .run(id, title, 'source', 'what', 'why', status, 'Claude', new Date().toISOString(), new Date().toISOString());

// 1) eBay Asia: one search per country finds overseas offers the worldwide search misses, cheaper than the UK all-in
let r = await call('/try/ebay-asia?q=air%20fryer&area=SE15%204AB');
const m = r.j.methods;
ok(r.status === 200 && r.j.ok && r.j.ukCheapest === 45, 'UK benchmark is the cheapest matching UK eBay offer all-in (£45, free postage)');
ok(m.today.found === 0 && m.today.shown === 0, 'today’s worldwide search finds no overseas sellers (eBay returns UK sellers)');
ok(m.perCountry.found === 3 && m.perCountry.shown === 2, 'per country: 3 matching overseas offers, 2 cheaper than the UK (accessory, rice cooker, USD and no-postage listings left out)');
ok(m.perCountry.sample[0].from === 'CN' && m.perCountry.sample[0].total === 33, 'cheapest first, total = price + postage (+ import costs only above £135)');
ok(m.perCountry.byCountry.find(c => c.code === 'TW').ok === false && /Taiwan/.test(r.j.verdict), 'a country eBay fails on is reported, the others still count');
ok(ebayCalls.length === 7 && ebayCalls.every(f => f.includes('deliveryCountry:GB')), '7 eBay calls, all only for items that post to the UK');
ok(r.j.area === 'SE15', 'postcode cut to the area');
ok(!ebayCalls.some(f => f.includes('itemLocationRegion:ASIA')), 'no Asia region filter (eBay UK doesn’t accept it)');
const sz = await import('../../lab/experiments/ebay-asia.js');
ok(sz.sizeKey('Biore UV Aqua Rich 50ml') === '50ml' && sz.sizeKey('Air fryer 4 Litre') === '4l' && sz.sizeKey('Batteries pack of 3') === '3pack' && sz.sizeKey('HDMI cable 2m 4K') === '2m' && sz.sizeKey('Air fryer digital') === '', 'sizes read from titles (50ml, 4 litre = 4L, pack of 3, 2m); no size means no pairing');
ok(r.j.sameSize.paired === 1 && r.j.sameSize.cheaper === 1 && r.j.sameSize.sample[0].size === '4l' && r.j.sameSize.sample[0].save === 12, 'like for like: the 4L air fryer from China (£33) is paired with the 4L UK one (£45), £12 less');
ok(r.j.summary.sameSizePaired === 1 && r.j.summary.bestSameSizeSave === 12 && /Like for like/.test(r.j.verdict), 'same-size numbers are in the summary and the plain verdict');
ok(/from abroad £33\.00 against ".*" in the UK £45\.00/.test(r.j.verdict) && /£33\.00/.test(r.j.summary.bestPair), 'the best like-for-like saving names both listings and their prices, so a wrong pairing can be spotted');
ok(sz.pairNames({ abroad: { name: 'x'.repeat(80), total: 1 }, uk: { name: 'UK set', total: 2.5 } }).includes('…" from abroad £1.00 against "UK set" in the UK £2.50'), 'long listing names are shortened in the pair note');
ok(r.j.sameSize.worthIt === 1 && r.j.summary.sameSizeWorthIt === 1 && /worth the overseas wait/.test(r.j.verdict), 'a £12 saving on £45 (27%) counts as worth the overseas wait');
ok(r.j.summary.found === 2 && r.j.summary.cheaperThanCheapestUK === 2, 'found counts overseas offers worth a look once each (the £33 4L fryer is both cheapest-beating and a same-size saving)');
ok(sz.modelKeys('Sony WH-1000XM5 Wireless Headphones BT5.3 2024').join() === 'wh1000xm5' && sz.modelKeys('Speaker IPX7 1080p USB3 20W 5000mAh').length === 0, 'model numbers read from titles (WH-1000XM5); spec words like BT5.3, IPX7, 1080p, 20W, 5000mAh and years are not models');
{ const uk = [{ name: 'Sony SRS-XB13 Speaker', total: 40 }, { name: 'Anker T110 speaker 20W', total: 25 }], ab = [{ name: 'SONY SRSXB13 portable speaker', total: 30 }, { name: 'Anker T110 speaker 10W', total: 15 }, { name: 'Random speaker', total: 5 }];
  const ps = sz.sameSizePairs(ab, uk);
  ok(ps.length === 1 && ps[0].by === 'model' && ps[0].size === 'model SRSXB13' && ps[0].save === 10, 'same model pairs an overseas speaker with no size (SRS-XB13, £10 less); a model match whose sizes disagree (20W vs 10W) is not paired'); }
{ const uk = [{ name: 'Remington D3010 hair dryer 2000W', total: 30 }, { name: 'Babyliss 800W travel hair dryer', total: 25 }], ab = [{ name: 'Mini hair dryer 800W foldable', total: 6 }, { name: 'BaByliss hair dryer 800W dual voltage', total: 15 }, { name: 'Generic 2000W hair dryer', total: 10 }];
  const ps = sz.sameSizePairs(ab, uk, 'hair dryer');
  ok(sz.specOnly('800w') && sz.specOnly('128gb 6.1in') && sz.specOnly('3l') && sz.specOnly('2m') && !sz.specOnly('50ml') && !sz.specOnly('500g') && !sz.specOnly('800w 3pack'), 'power, battery, screen, storage, litres and lengths alone are spec-only; ml, grams and packs are not');
  ok(ps.length === 1 && ps[0].abroad.name.startsWith('BaByliss') && ps[0].uk.name.startsWith('Babyliss') && ps[0].save === 10, 'an 800W hair dryer pairs only with the same brand (BaByliss with Babyliss, £10 less); an unbranded 800W or 2000W one is not paired'); }
{ const uk = [{ name: 'Russell Hobbs kettle 3L', total: 30 }, { name: 'Matcha powder 500g ceremonial', total: 60 }], ab = [{ name: 'Electric kettle 3L stainless', total: 25 }, { name: 'Japanese matcha 500g', total: 22 }];
  const ps = sz.sameSizePairs(ab, uk, 'kettle');
  ok(ps.length === 1 && ps[0].size === '500g', 'a 3L kettle with no shared brand is not paired with a different 3L kettle; 500g of matcha still pairs by weight alone'); }
{ const uk = [{ name: 'Chanel Chance Eau Tendre perfume 15ml', total: 95 }, { name: 'Dior Sauvage perfume gift set 15ml', total: 70 }], ab = [{ name: 'Perfume gift set 15ml women floral', total: 6.8 }, { name: 'DIOR Sauvage 15ml gift set', total: 40 }];
  const ps = sz.sameSizePairs(ab, uk, 'perfume gift set');
  ok(ps.length === 1 && ps[0].abroad.name.startsWith('DIOR') && ps[0].uk.name.startsWith('Dior') && ps[0].save === 30, 'a £6.80 15ml perfume is not paired with a £95 15ml Chanel (under a third of its price, no shared brand); the same-brand Dior pair still counts (£30 less)'); }
ok(sz.modelKeys('HDMI 2.1 cable 8K 96Gbps 48Gbps 120Hz 2m').length === 0 && sz.modelKeys('Ugreen HD140 cable 96Gbps').join() === 'hd140', 'speeds like 96Gbps and 48Gbps are specs, not model numbers; a real model (HD140) still counts');
ok(sz.modelKeys('Lattafa 4PIECE Perfume Gift Set 2pairs 3ply 12oz 6colours').length === 0 && sz.modelKeys('Dior J101 4-piece set').join() === 'j101', 'piece, pair, ply, oz and colour counts like 4PIECE are not model numbers; a real model (J101) still counts');
ok(sz.modelKeys('PS5 Controller GTA6 Edition FC25 FIFA23 NBA2K25 Switch2').length === 0 && sz.modelKeys('Sony CFI-ZCT1W DualSense GTA6').join() === 'cfizct1w', 'game and console names like GTA6, FC25 and Switch2 are not model numbers; a real model (CFI-ZCT1W) still counts');
ok(sz.modelKeys('FeuVision 24in Full HD LED Monitor 1920x1080 2560x1440p 60x90cm 10x10x5').length === 0 && sz.modelKeys('DVI 2 Port Switch DS-2112 1920X1080').join() === 'ds2112', 'resolutions and dimensions like 1920x1080 and 60x90cm are not model numbers (the 01:17 monitor trial on 20 Dec paired a DVI switch with a monitor by 1920X1080); a real model (DS-2112) still counts');
ok(sz.sizeKey('Wired Earphones 3.5mm Jack In-Ear') === '' && sz.sizeKey('Aux cable 3.5mm to 3.5mm 1m') === '1m' && sz.sizeKey('6.35mm jack adapter 5 pack') === '5pack' && sz.sizeKey('Drill bit 3.5mm') === '3.5mm', 'headphone jack sizes (2.5mm, 3.5mm, 6.35mm) are not read as the size of the product');
ok(!sz.sameBrand('Wired Earphones In-Ear 3.5mm', 'Wired Earphones Stereo Bass', 'headphones') && sz.sameBrand('Sony MDR-EX15 Earphones', 'Sony In-Ear Earphones', 'headphones'), 'words like wired and earphones are not taken for a brand; Sony still is');
ok(!sz.ukPlugOK('extension lead', 'Extension lead 4 way 2m EU plug') && sz.ukPlugOK('extension lead', '4 Gang extension lead 2m UK plug') && sz.ukPlugOK('extension lead', 'Extension socket 3-pin 13A') && !sz.ukPlugOK('', 'Electric kettle 1.7L') && sz.ukPlugOK('', 'Electric kettle 1.7L BS1363') && sz.ukPlugOK('matcha', 'Japanese matcha 500g') && sz.ukPlugOK('socket set', 'Socket set 40 piece'), 'mains items from abroad need a UK plug in the title (UK plug, 3-pin, BS1363); matcha and a tool socket set are not mains items');
ok(sz.ukPlugOK('lego', 'LEGO Marvel Iron Man Hulkbuster 76263') && sz.ukPlugOK('board game', 'Game of Thrones Iron Throne strategy game') && sz.ukPlugOK('board game', 'Connect 4 way family game') && !sz.ukPlugOK('', 'Philips steam iron 2400W EU') && !sz.ukPlugOK('iron', 'Iron 2400W') && !sz.ukPlugOK('', '4 way socket extension EU'), 'Iron Man and Iron Throne toys and a 4-way game are not mains items, but a steam iron, a searched iron and a 4-way socket still need a UK plug');
ok(sz.ukPlugOK('water bottle', 'Vacuum insulated stainless steel water bottle 750ml') && sz.ukPlugOK('water bottle', 'Double wall vacuum flask 1L') && sz.ukPlugOK('water bottle', 'Protein shaker bottle with blender ball 700ml') && sz.ukPlugOK('', 'Vacuum seal food storage bags 50 pack') && !sz.ukPlugOK('', 'Cordless vacuum cleaner 120W EU') && !sz.ukPlugOK('', 'Robot vacuum with mop') && !sz.ukPlugOK('', 'Countertop blender 1200W') && !sz.ukPlugOK('vacuum', 'Vacuum insulated bottle'), 'vacuum-insulated bottles, flasks, vacuum storage bags and shaker bottles with a blender ball are not mains items, but vacuum cleaners, blenders and a searched vacuum still need a UK plug');
ok(sz.ukPlugOK('water bottle', 'Vacuum water bottle 500ml stainless steel') && sz.ukPlugOK('water bottle', 'Vacuum thermos 1L') && sz.ukPlugOK('water bottle', 'Vacuum sports bottle with straw') && sz.ukPlugOK('', 'Vacuum coffee mug') && !sz.ukPlugOK('', 'Vacuum cleaner bagless 800W') && !sz.ukPlugOK('', 'Handheld vacuum 120W'), 'vacuum water bottles, thermoses, sports bottles and coffee mugs are not mains items, but vacuum cleaners still need a UK plug (23 Dec)');
ok(sz.ukPlugOK('extension lead', 'Extension Lead 2Way Power Strip(13A/3250W), Multi Plug Extension') && sz.ukPlugOK('extension lead', '4 gang extension lead 13 amp 2m') && !sz.ukPlugOK('extension lead', 'Caravan Hook Up Extension Cable Lead 16A 240V Motorhome Camp') && !sz.ukPlugOK('extension lead', 'Cube Extension Lead 3 Gang Plug Socket 4 USB Ports 2500W') && !sz.ukPlugOK('', 'Kettle 1.7L 2200W 10A EU'), 'a 13A or 13 amp rating means the fused UK-style plug, but a 16A caravan lead, a 3-gang lead with no plug named and a 10A EU kettle still need a UK plug (23 Dec)');
ok(!sz.ukTvOK('tv', '43 inch 4K smart TV Android') && !sz.ukTvOK('smart tv', 'TV box Android 4K') && sz.ukTvOK('tv', '50 inch 4K smart TV Freeview Play') && sz.ukTvOK('television', 'Sony 55in television DVB-T2 UK model') && sz.ukTvOK('matcha', 'Japanese matcha 500g') && sz.ukTvOK('hdmi cable', 'HDMI cable for TV 2m') && sz.ukTvOK('headphones', 'TV headphones wireless') && sz.ukTvOK('tv stand', 'Wooden TV stand 120cm') && sz.ukTvOK('tv wall bracket', 'TV wall bracket 32-65 inch'), 'on a TV search (not a TV stand or bracket) an overseas offer needs Freeview or DVB-T2 in its title; other searches that only mention TV in a title are not affected');
ok(sz.sizeKey('Apple iPhone 16 Pro 256GB 5G Unlocked') === '256gb' && sz.sizeKey('4G LTE router 300Mbps') === '' && sz.sizeKey('Matcha 5g sachet') === '5g', 'in phone, router and storage titles 5G and 4G mean the mobile network, not grams; a 5g matcha sachet keeps its weight');
ok(sz.generation('Apple iPhone 16 Pro Max 256GB', 'iphone') === '16 pro max' && sz.generation('Sony PS5 DualSense', 'ps5 controller') === '5' && sz.generation('Samsung Galaxy S24 Ultra', 'galaxy') === 's24 ultra' && sz.generation('Hair dryer 2000W', 'hair dryer') === '' && sz.generation('Apple iPhone 11', 'iphone 16') === '11', 'the generation after a searched word is read (iPhone 16 Pro Max, PS5, Galaxy S24 Ultra); a bare searched number is not a word to look after');
ok(sz.generation('NEW Apple iPhone 16e 128GB/256GB Unlocked', 'iphone') === '16e' && sz.generation('New Sealed Apple iPhone 12 mini 128GB/256GB', 'iphone') === '12 mini' && !sz.sameGeneration('New Sealed Apple iPhone 12 mini 128GB/256GB', 'NEW Apple iPhone 16e 128GB/256GB Unlocked', 'iphone') && sz.sameSizePairs([{ name: 'New Sealed Apple iPhone 12 mini 128GB/256GB', total: 238.79 }], [{ name: 'NEW Apple iPhone 16e 128GB/256GB Unlocked', total: 449.99 }], 'iphone').length === 0, 'an iPhone 16e is its own generation, so it no longer pairs with an iPhone 12 mini by storage (20:17 trial, 19 Dec)');
ok(sz.generation('New Sealed Apple iPhone SE 3rd Gen (2022) 128/256GB', 'iphone') === 'se 3' && sz.generation('Apple iPhone SE 64GB', 'iphone') === 'se' && sz.generation('BOXED Pack Apple iPhone 13 mini 128 / 256GB', 'iphone') === '13 mini' && sz.sameSizePairs([{ name: 'New Sealed Apple iPhone SE 3rd Gen (2022) 128/256GB', total: 201.59 }], [{ name: 'BOXED Pack Apple iPhone 13 mini 128 / 256GB', total: 224.99 }], 'iphone').length === 0 && sz.sameSizePairs([{ name: 'Apple iPhone SE 3rd Gen 128GB Unlocked', total: 150 }], [{ name: 'Apple iPhone SE 3rd Gen 128GB', total: 200 }], 'iphone').length === 1, 'an iPhone SE is its own generation, so it no longer pairs with an iPhone 13 mini by storage, but still pairs with another 3rd-gen SE (02:17 trial, 22 Dec)');
ok(sz.sameSizePairs([{ name: 'FORMENT Cotton Memory/ Cotton Hug Signature Perfume 50ml', total: 48.84 }], [{ name: 'Marc Jacobs Daisy Dream Kiss 50ml Perfume', total: 97.68 }], 'perfume').length === 0 && sz.sameSizePairs([{ name: 'Marc Jacobs Daisy Dream Eau de Toilette 50ml', total: 60 }], [{ name: 'Marc Jacobs Daisy Dream Kiss 50ml Perfume', total: 97.68 }], 'perfume').length === 1 && sz.sameSizePairs([{ name: 'Organic Ceremonial Matcha 500g', total: 22 }], [{ name: 'Japanese Matcha Green Tea Powder 500g', total: 60 }], 'matcha').length === 1, 'two different 50ml perfumes no longer pair by size alone; the same brand still pairs and matcha still pairs by weight (22:17 trial, 19 Dec)');
ok(sz.sameSizePairs([{ name: 'Sport Sunscreen Lotion Cream SPF 110 Ultra High 90ml', total: 9.46 }], [{ name: 'La Roche-Posay Anthelios SPF 100 Milk Sunscreen 90ml', total: 24.54 }], 'sunscreen').length === 0 && sz.sameSizePairs([{ name: 'Sunscreen Lotion SPF50 90ml waterproof', total: 5 }], [{ name: 'Sunscreen Lotion SPF50 kids 90ml', total: 9 }], 'sunscreen').length === 0 && sz.sameSizePairs([{ name: 'La Roche-Posay Anthelios UVMune SPF50 90ml', total: 14 }], [{ name: 'La Roche-Posay Anthelios SPF 100 Milk Sunscreen 90ml', total: 24.54 }], 'sunscreen').length === 1 && sz.sameSizePairs([{ name: 'Organic Ceremonial Matcha 500g', total: 22 }], [{ name: 'Japanese Matcha Green Tea Powder 500g', total: 60 }], 'matcha').length === 1, 'two different-brand 90ml sunscreens no longer pair by size alone, nor do two unbranded lotions; same-brand sunscreen still pairs and matcha still pairs by weight (09:17 trial, 20 Dec)');
ok(sz.sameSizePairs([{ name: '20G Bio Sun Stick Pro Sunscreen Stick SPF50+', total: 8.60 }], [{ name: 'SUPERGOOP! - Unseen Sunscreen Stick SPF30 20g', total: 12.94 }], 'sunscreen').length === 0 && sz.sameSizePairs([{ name: 'Supergoop Glow Stick Sunscreen SPF50 20g', total: 8 }], [{ name: 'SUPERGOOP! - Unseen Sunscreen Stick SPF30 20g', total: 12.94 }], 'sunscreen').length === 1 && sz.sameSizePairs([{ name: 'Organic Ceremonial Matcha 500g', total: 22 }], [{ name: 'Japanese Matcha Green Tea Powder 500g', total: 60 }], 'matcha').length === 1, 'two different 20g sunscreen sticks no longer pair because both say stick; same-brand sticks still pair, matcha still pairs by weight (09:17 trial, 24 Dec)');
ok(sz.sameSizePairs([{ name: '24Pcs Christmas Advent Calendar Bags 24 Day', total: 11.83 }], [{ name: '24PCS/Set Pokemon Blind Box Advent Calendar', total: 11.99 }], 'advent calendar').length === 0 && sz.sameSizePairs([{ name: 'Duracell AA batteries 12pcs', total: 4 }], [{ name: 'Duracell Plus AA 12pcs', total: 9 }], 'aa batteries').length === 1 && sz.sameSizePairs([{ name: 'Japanese matcha 500g', total: 22 }], [{ name: 'Matcha powder 500g ceremonial', total: 60 }], 'matcha').length === 1 && sz.countOnly('24pcs') && !sz.countOnly('500g'), 'two 24-piece advent calendars (empty bags and Pokemon toys) no longer pair by count alone; same-brand battery packs still pair and matcha still pairs by weight (11:17 trial, 20 Dec)');
ok(sz.sameSizePairs([{ name: '24Pcs Christmas Advent Calendar Bags 24 Day', total: 11.83 }], [{ name: '24PCS/Set Pokemon Blind Box Advent Calendar Christmas Countdown Gift 24 Days', total: 11.99 }], 'advent calendar').length === 0 && sz.sameSizePairs([{ name: 'Christmas Advent Calendar Bags 24pcs Kraft', total: 6 }], [{ name: 'Kraft Advent Calendar Bags 24pcs Christmas', total: 7 }], 'advent calendar').length === 1 && sz.sameSizePairs([{ name: 'Duracell AA batteries 12pcs', total: 4 }], [{ name: 'Duracell Plus AA 12pcs', total: 9 }], 'aa batteries').length === 1, 'occasion words (Christmas, countdown, gift, day) no longer pair two different 24-piece advent calendars; a real shared word (Kraft bags, Duracell) still pairs (17:17 trial, 22 Dec)');
ok(sz.sameSizePairs([{ name: 'Philips Sonicare 5500 HX7119/03 Electric Toothbrush 2 Pack Rechargeable Handle', total: 262.03 }], [{ name: 'ORAL-B iO 10 ULTIMATE DUO Electric Toothbrush 2 Pack Rechargeable Handle', total: 299.95 }], 'electric toothbrush').length === 0 && sz.brandsClash('Philips Sonicare 5500', 'ORAL-B iO 10', 'electric toothbrush') && !sz.brandsClash('Christmas Advent Calendar Bags 24pcs Kraft', 'Kraft Advent Calendar Bags 24pcs Christmas', 'advent calendar') && !sz.brandsClash('24Pcs Duracell AA', 'Duracell Plus AA 24pcs', 'aa') && sz.sameSizePairs([{ name: 'Philips Sonicare HX6062 brush heads 2 Pack', total: 10 }], [{ name: 'Philips Sonicare W2 Optimal brush heads 2 Pack', total: 14 }], 'brush heads').length === 1, 'a Philips and an Oral-B 2-pack no longer pair as like for like; same-brand 2-packs, Kraft bags and Duracell still pair (15:17 "electric toothbrush" trial, 23 Dec)');
ok(sz.sameSizePairs([{ name: '3 Pack Candles Holders Metal Tealight Scented Candle Holder', total: 13.81 }], [{ name: 'Kitchen Essentials Linen Room Scented Jar Candle 3 Pack', total: 16.15 }], 'scented candle').length === 0 && !sz.shareWord('3 Pack Candles Holders Metal', 'Linen Room Jar Candle 3 Pack', 'scented candle') && sz.holderClash('Tealight Candle Holder 3 Pack', 'Scented Jar Candle 3 Pack') && !sz.holderClash('Stand Mixer 5L', 'KitchenAid Stand Mixer 5L') && !sz.holderClash('Earbuds with charging case', 'Earbuds') && sz.sameSizePairs([{ name: 'Yankee Candle Linen Scented Jar 3 Pack', total: 20 }], [{ name: 'Yankee Candle Clean Cotton Scented Jar 3 Pack', total: 30 }], 'scented candle').length === 1, 'candle holders no longer pair with scented candles through the word "pack"; Yankee jar 3-packs still pair (20:17 "scented candle" trial, 23 Dec)');
ok(sz.sizeKey('2m 4 Way Extension Lead Power Socket Plug with USB') === '2m 4way' && sz.sizeKey('4 Gang extension lead 2m UK plug') === '2m 4way' && sz.sameSizePairs([{ name: '2m 4 Way Extension Lead Power Socket Plug with USB', total: 9.59 }], [{ name: 'Extension Lead 8 way 3 USB 1C Ports 6 Socket 2m', total: 13.98 }, { name: 'Extension Lead 2m 4 way surge protected', total: 13.98 }], 'extension lead').length === 0 && sz.sameSizePairs([{ name: 'Masterplug 4 Way Extension Lead 2m UK plug', total: 9 }], [{ name: 'Masterplug Extension Lead 2m 4 way', total: 14 }], 'extension lead').length === 1 && sz.sameSizePairs([{ name: 'Japanese matcha 500g', total: 22 }], [{ name: 'Matcha powder 500g ceremonial', total: 60 }], 'matcha').length === 1, 'a 4-way extension lead no longer pairs with an 8-way one, nor with another brand of 4-way lead because of the word "way"; same-brand 4-way leads still pair and matcha still pairs by weight (13:17 trial, 21 Dec)');
{ const uk = [{ name: 'Apple iPhone 16 Pro 256GB 5G', total: 899 }, { name: 'Apple iPhone 13 256GB', total: 420 }], ab = [{ name: 'Apple iPhone 11 256GB 5G Unlocked', total: 401.6 }, { name: 'Apple iPhone 13 Pro 256GB', total: 300 }, { name: 'Apple iPhone 13 256GB unlocked', total: 380 }];
  const ps = sz.sameSizePairs(ab, uk, 'iphone');
  ok(ps.length === 1 && ps[0].abroad.name === 'Apple iPhone 13 256GB unlocked' && ps[0].save === 40, 'a 256GB iPhone 11 is not paired with a 256GB iPhone 16 Pro, nor a 13 Pro with a plain 13; the same 256GB iPhone 13 still pairs (£40 less)'); }
ok(!sz.worthIt({ save: 0.61, uk: { total: 5 } }) && !sz.worthIt({ save: 3.5, uk: { total: 60 } }) && sz.worthIt({ save: 5.03, uk: { total: 30 } }), 'worth it needs at least £3 and 10%: 61p no, £3.50 off £60 no, £5.03 off £30 yes');
EBAY.CN.push(item('Air fryer rubber feet set of 4', 3, 'CN', 1), item('Air fryer 2L mini', 8, 'CN', 1));
r = await call('/try/ebay-asia?q=air%20fryer&area=SE1');
ok(!r.j.methods.perCountry.sample.some(o => /feet/.test(o.name)), 'spare parts (rubber feet) are not counted as the product');
EBAY.CN.push(item('Air fryer 4L EU plug', 40, 'CN', 1));
r = await call('/try/ebay-asia?q=air%20fryer&area=SE1');
ok(r.j.summary.noUkPlug === 2 && /Air fryer 4L EU plug/.test(r.j.summary.noUkPlugNames) && !r.j.methods.perCountry.sample.some(o => /EU plug/.test(o.name)) && /UK plug/.test(r.j.verdict) && !r.j.sameSize.sample.some(p => /EU plug/.test(p.abroad.name)), 'a 4L air fryer from China with an EU plug is left out of the savings and counted as no UK plug (with the 6L Korean one, whose title names no plug)');
EBAY.CN.pop();
r = await call('/try/ebay-asia?q=air%20fryer&area=SE1');
ok(r.j.summary.tooCheapToBeTheProduct === 1 && !r.j.methods.perCountry.sample.some(o => o.total < 20), 'an offer under a third of the typical UK price is left out as too cheap to be the product');
EBAY.CN.splice(-2, 2);

// 2) Open every shop: links only, UK shops that reach the postcode, Amazon links carry the Vefra tag, overseas from the supplier list
db.prepare(`INSERT INTO suppliers (id, name, market, kind, website, sells, uk_route, via, lang, search_url, sources, status, added, updated)
  VALUES ('rakuten', 'Rakuten Ichiba', 'JP', 'marketplace', 'https://www.rakuten.co.jp', 'everything', 'direct', '', 'ja', 'https://search.rakuten.co.jp/search/mall/{q}/', '[]', 'verified', ?, ?)`).run(new Date().toISOString(), new Date().toISOString());
db.prepare(`INSERT INTO suppliers (id, name, market, kind, website, sells, uk_route, lang, search_url, sources, status, added, updated)
  VALUES ('nouk', 'No UK shop', 'HK', 'marketplace', 'https://nouk.example', 'everything', 'none', 'zh-Hant', 'https://nouk.example/s?q={q}', '[]', 'candidate', ?, ?)`).run(new Date().toISOString(), new Date().toISOString());
const before = ebayCalls.length;
r = await call('/try/open-every-shop?q=air%20fryer&area=SE15');
ok(r.j.ok && r.j.uk.length >= 5 && r.j.uk.every(s => s.url.startsWith('https://')), 'UK shops each get their own search link');
ok(r.j.uk.find(s => s.id === 'amazon').url.includes('tag=jpfsystems-21'), 'Amazon link carries the Vefra Associates tag');
ok(!r.j.uk.some(s => /ubereats|deliveroo/.test(s.url)), 'parked food-delivery apps are not included');
ok(r.j.abroad.length === 1 && r.j.abroad[0].url.includes(encodeURIComponent('エアフライヤー')), 'overseas shops from the private list, searched in their language; shops that can’t reach the UK left out');
ok(ebayCalls.length === before, 'no shop data is fetched: it only builds links');
ok(!r.j.uk.some(s => s.id === 'boots'), 'a shop that doesn’t sell the item (Boots for an air fryer) is left out');
r = await call('/try/open-every-shop?q=scented%20candle&area=SE15');
ok(!r.j.uk.some(s => s.id === 'currys' || s.id === 'boots') && r.j.uk.some(s => s.id === 'amazon') && r.j.uk.some(s => s.id === 'ebay') && /Left out/.test(r.j.verdict), 'a candle skips the appliance shop and the chemist, keeps the everything shops and says so');
r = await call('/try/open-every-shop?q=running%20shoes&area=SE15');
ok(r.j.uk.some(s => s.id === 'johnlewis') && r.j.uk.some(s => s.id === 'argos') && !r.j.uk.some(s => s.id === 'currys' || s.id === 'boots'), 'running shoes keep John Lewis and Argos (both sell sports kit) and skip Currys and Boots');
r = await call('/try/open-every-shop?q=zxqv%20thing&area=SE15');
ok(r.j.uk.length === 6 && r.j.summary.ukLeftOut === 0, 'when the kind of item isn’t clear, all 6 UK shops still open');
r = await call('/try/open-every-shop?q=air%20fryer&area=BT1');
ok(!r.j.uk.some(s => s.id === 'argos'), 'shops that don’t deliver to the postcode (Argos in Northern Ireland) are left out');

{ // a slow live look-up never holds the button up: shops still open without it, and the verdict says what was skipped
  const oes = (await import('../../lab/experiments/open-every-shop.js')).default;
  const t0 = Date.now();
  const slow = await oes.run({ env: {}, q: 'air fryer', area: 'SE15', live: () => new Promise(res => setTimeout(() => res({ services: [], matches: [] }), 8000).unref()) });
  ok(Date.now() - t0 < 4500 && slow.uk.length >= 5 && slow.summary.lateParts === 2 && /Didn’t wait for delivery times and overseas shops/.test(slow.verdict), 'a look-up slower than 3 seconds is skipped, UK shops still open and the verdict says so');
  const quick = await oes.run({ env: {}, q: 'air fryer', area: 'SE15', live: async () => ({ services: [], matches: [] }) });
  ok(quick.summary.lateParts === 0 && !/Didn’t wait/.test(quick.verdict), 'a quick look-up is used as before');
}

// 3) Claude web search: needs its API key and the control key; capped; cached; only links from the search results; never Amazon or eBay
r = await call('/try/claude-web-search?q=air%20fryer');
ok(r.status === 401 && r.j.locked, 'without a control key the paid experiment doesn’t run at all');
const keyed = { ...base, REPORT_KEY: 'k3y' };
r = await call('/try/claude-web-search?q=air%20fryer&key=k3y', keyed);
ok(r.j.ok === false && r.j.needs === 'ANTHROPIC_API_KEY' && claudeCalls.length === 0, 'without a Claude API key it says what’s needed and calls nothing');
const env3 = { ...keyed, ANTHROPIC_API_KEY: 'sk-test', LAB_CLAUDE_DAILY_CAP: '3' };
claudeAnswer = { content: [
  { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'air fryer uk' } },
  { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url: 'https://www.lakeland.co.uk/air-fryers', title: 'Lakeland' }, { type: 'web_search_result', url: 'https://ao.com/l/air_fryers', title: 'AO' }] },
  { type: 'text', text: 'Here you go: {"shops":[{"shop":"Lakeland","url":"https://www.lakeland.co.uk/air-fryers","price":59.99,"delivery":"Next day £5.99"},' +
    '{"shop":"AO","url":"https://ao.com/l/air_fryers","price":"cheap","delivery":null},{"shop":"Made up","url":"https://invented.example/fryer","price":10},' +
    '{"shop":"Amazon","url":"https://www.amazon.co.uk/x","price":40},{"shop":"Bad","url":"javascript:alert(1)"}]}' }],
  usage: { input_tokens: 900, output_tokens: 200, server_tool_use: { web_search_requests: 2 } } };
r = await call('/try/claude-web-search?q=air%20fryer&key=k3y', env3);
const req = claudeCalls[0], tool = req.tools[0];
ok(tool.type === 'web_search_20250305' && tool.max_uses === 2 && tool.blocked_domains.includes('amazon.co.uk') && tool.blocked_domains.includes('ebay.co.uk'), 'uses Anthropic’s web search tool, at most 2 searches, Amazon and eBay blocked');
ok(r.j.ok && r.j.shops.length === 2 && r.j.shops[0].shop === 'Lakeland' && r.j.shops[0].price === 59.99, 'shops whose links appeared in the search results are kept');
ok(r.j.shops[1].price === null, 'a price that isn’t a number is blanked, not guessed');
ok(r.j.dropped.length === 3, 'invented link, Amazon link and unsafe link dropped');
ok(r.j.paid === 2 && r.j.costUSD === 0.02, 'paid searches counted ($10 per 1,000)');
r = await call('/try/claude-web-search?q=Air%20Fryer&key=k3y', env3);
ok(r.j.cached && claudeCalls.length === 1, 'the same search within 24 hours comes from the cache at no cost');
await call('/try/claude-web-search?q=kettle&key=k3y', env3);
r = await call('/try/claude-web-search?q=toaster&key=k3y', env3);
ok(r.j.ok === false && /limit of 3/.test(r.j.error) && claudeCalls.length === 2, 'daily limit stops further paid searches');

// 4) Listing, locking and JP's decisions
seed('ebay-asia', 'ready', 'Sellers in Asia on eBay'); seed('open-every-shop', 'testing'); seed('claude-web-search', 'testing'); seed('old-idea', 'idea');
r = await call('/experiments');
ok(r.j.ready && r.j.experiments[0].id === 'ebay-asia' && r.j.experiments[0].trials.length >= 1, 'experiments listed, waiting-for-you first, with their recent trials');
ok(r.j.keys.ebay === true && r.j.keys.claude === false && !JSON.stringify(r.j).includes('sk-test'), 'says which keys exist, never the keys');
r = await call('/experiments', keyed);
ok(r.status === 401 && r.j.locked, 'once the control key exists, the sandbox needs it');
r = await call('/experiments?key=k3y', keyed);
ok(r.status === 200 && r.j.controlKeySet, 'with the key it opens');
r = await post('/decide', { id: 'ebay-asia', decision: 'approve' }, base);
ok(r.status === 403 && /switched off/.test(r.j.error), 'decisions are off until a control key exists');
r = await post('/decide', { id: 'ebay-asia', decision: 'approve', key: 'wrong' }, keyed);
ok(r.status === 403 && db.prepare("SELECT status FROM experiments WHERE id = 'ebay-asia'").get().status === 'ready', 'wrong key: nothing changes');
r = await post('/decide', { id: 'old-idea', decision: 'approve', key: 'k3y' }, keyed);
ok(r.status === 409, 'an untested idea can’t be approved to publish');
r = await post('/decide', { id: 'ebay-asia', decision: 'approve', note: 'go', key: 'k3y' }, keyed);
const row = db.prepare("SELECT * FROM experiments WHERE id = 'ebay-asia'").get();
ok(r.j.ok && row.status === 'approved' && row.decided_by === 'JP in HQ' && row.decision_note === 'go', 'JP’s approval is recorded as his, with the time');
ok(db.prepare("SELECT text FROM lab_log WHERE who = 'JP' ORDER BY id DESC").get().text.startsWith('Approved to publish'), 'and logged');
// The Sprint task writes lab_log timestamps as "2026-12-28 01:02:50" (SQLite's datetime, no T), and a space sorts before "T":
// on 28 Dec its 01:03 lines ranked below every ISO line of the day in HQ's log and the R&D health row. The log must order by real time.
db.prepare("INSERT INTO lab_log (ts, who, text) VALUES (?, 'Sprint', 'newest line, space-format timestamp')")
  .run(new Date(Date.now() + 60000).toISOString().replace('T', ' ').slice(0, 19));
r = await call('/experiments?key=k3y', keyed);
ok(r.j.log[0].who === 'Sprint' && r.j.log[0].text.startsWith('newest line'), 'a newer space-format timestamp still tops the log (28 Dec: Sprint’s 01:03 lines fell below the day’s ISO lines)');
r = await post('/suggest', { title: 'Price drop alerts <b>', why: 'People asked', key: 'k3y' }, keyed);
const sug = db.prepare('SELECT * FROM experiments WHERE id = ?').get(r.j.id);
ok(r.j.ok && sug.status === 'idea' && sug.by === 'JP' && !sug.title.includes('<'), 'JP can add an idea; text cleaned');

// 5) Morning trial: tested experiments run on the five sample searches; the paid one is skipped without its key
db.prepare("UPDATE experiments SET status = 'testing' WHERE id = 'ebay-asia'").run();
const runsBefore = db.prepare("SELECT COUNT(*) AS n FROM lab_runs WHERE source = 'auto'").get().n;
await trials(base);
const auto = db.prepare("SELECT experiment, COUNT(*) AS n FROM lab_runs WHERE source = 'auto' GROUP BY experiment").all();
ok(runsBefore === 0 && auto.find(a => a.experiment === 'ebay-asia').n === TRIAL_QUERIES.length && auto.find(a => a.experiment === 'open-every-shop').n === TRIAL_QUERIES.length, 'morning trial runs each tested experiment on 5 searches');
ok(!auto.some(a => a.experiment === 'claude-web-search'), 'paid experiment skipped when the lab has no Claude key');
{ const cBefore = claudeCalls.length, pBefore = db.prepare("SELECT COUNT(*) AS n FROM lab_runs WHERE experiment = 'claude-web-search' AND source = 'auto'").get().n;
  const maxId = db.prepare('SELECT MAX(id) AS m FROM lab_runs').get().m || 0;
  await trialStep({ ...base, ANTHROPIC_API_KEY: 'sk-test' }, 1);
  const pAfter = db.prepare("SELECT COUNT(*) AS n FROM lab_runs WHERE experiment = 'claude-web-search' AND source = 'auto'").get().n;
  ok(claudeCalls.length === cBefore && pAfter === pBefore, 'morning trial: the paid experiment never runs on its own, even with its key');
  db.prepare('DELETE FROM lab_runs WHERE id > ?').run(maxId); }
const res = JSON.parse(db.prepare("SELECT results FROM experiments WHERE id = 'ebay-asia'").get().results);
ok(res.searches === 5 && res.perQuery.length === 5 && 'found' in res.averages, 'results saved per experiment');
ok(db.prepare("SELECT COUNT(*) AS n FROM experiments WHERE id = 'old-idea' AND results IS NULL").get().n === 1, 'ideas that aren’t built yet are not run');

// 5a) Added 28 Dec: the 07:17 morning-trial step saved 3 of 7 experiments and silently lost the rest. A second run at :47
// catches up only the missed ones (at most HOURLY_MAX), logs which, and a repeated step never runs an experiment twice.
{ const { HOURLY_MAX } = await import('../../lab/lab.js?t=' + Date.now());
  const maxId = db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM lab_runs').get().m, since = new Date(Date.now() + 2).toISOString();
  await new Promise(r => setTimeout(r, 10));  // the morning trial above ran a moment ago: those runs are "yesterday" here
  const tested = db.prepare("SELECT id FROM experiments WHERE status IN ('building', 'testing', 'ready') ORDER BY id").all().map(r => r.id).filter(id => id !== 'claude-web-search');
  // pretend the 07:17 run saved only the first experiment, then was cut off
  db.prepare("INSERT INTO lab_runs (ts, experiment, q, ok, ms, source) VALUES (?, ?, ?, 1, 5, 'auto')").run(new Date().toISOString(), tested[0], TRIAL_QUERIES[1]);
  await trialStep(base, 1, new Date(), since, { catchUp: true });
  const got = db.prepare("SELECT experiment FROM lab_runs WHERE id > ? AND experiment != ?").all(maxId, tested[0]).map(r => r.experiment);
  ok(got.length === Math.min(HOURLY_MAX, tested.length - 1) && !got.includes(tested[0]) && !got.includes('claude-web-search'), 'catch-up: only experiments the :17 run missed get the search, at most HOURLY_MAX — ' + got.join());
  ok(/07:17 morning-trial search \("phone charger"\) stopped before/.test(db.prepare("SELECT text FROM lab_log WHERE who = 'Lab' ORDER BY id DESC").get().text), 'catch-up: the log says which search and which experiments were missed');
  const n1 = db.prepare('SELECT COUNT(*) AS n FROM lab_runs WHERE id > ?').get(maxId).n, l1 = db.prepare('SELECT COUNT(*) AS n FROM lab_log').get().n;
  await trialStep(base, 1, new Date(), since, { catchUp: true });
  await trialStep(base, 1, new Date(), since);
  ok(db.prepare('SELECT COUNT(*) AS n FROM lab_runs WHERE id > ?').get(maxId).n === n1 + Math.max(0, tested.length - 1 - got.length) && db.prepare("SELECT COUNT(*) AS n FROM lab_runs WHERE id > ? AND experiment = ?").get(maxId, tested[0]).n === 1,
    'a repeated step never runs an experiment that already has this search today');
  await trialStep(base, 1, new Date(), since, { catchUp: true });
  ok(db.prepare('SELECT COUNT(*) AS n FROM lab_log').get().n === l1, 'catch-up with nothing missed logs nothing');
  ok(db.prepare('SELECT COUNT(*) AS n FROM lab_runs WHERE id > ?').get(maxId).n === n1 + Math.max(0, tested.length - 1 - got.length), 'catch-up with nothing missed adds no trials');
  // fewest trials today go first: a cut-off never hits the same experiments twice
  db.prepare('DELETE FROM lab_runs WHERE id > ?').run(maxId);
  db.prepare("INSERT INTO lab_runs (ts, experiment, q, ok, ms, source) VALUES (?, ?, ?, 1, 5, 'auto')").run(new Date().toISOString(), tested[0], TRIAL_QUERIES[0]);
  const m2 = db.prepare('SELECT MAX(id) AS m FROM lab_runs').get().m;
  await trialStep(base, 2, new Date(), since);
  const order = db.prepare('SELECT experiment FROM lab_runs WHERE id > ? ORDER BY id').all(m2).map(r => r.experiment);
  const light = order.filter(id => !EXPERIMENTS_H[id]?.heavy);
  ok(tested.length < 2 || light[light.length - 1] === tested[0] || EXPERIMENTS_H[tested[0]]?.heavy, 'the experiment with the most trials today goes last (heavy ones aside) — ' + order.join());
  ok(order.findIndex(id => EXPERIMENTS_H[id]?.heavy) === -1 || order.slice(order.findIndex(id => EXPERIMENTS_H[id]?.heavy)).every(id => EXPERIMENTS_H[id]?.heavy), 'heavy experiments run after all the others — ' + order.join());
  db.prepare('DELETE FROM lab_runs WHERE id > ?').run(maxId); }

// 5a1) Added 28 Dec (09:35 R&D run): 08:17, 08:47 and 08:57 that morning saved nothing, each time with same-product-grouping
// next in line. Heavy experiments now go last, and a run cut off mid-experiment leaves a note the next run logs by name.
{ const { heavyLast, noteCutOff } = await import('../../lab/lab.js?t=' + Date.now());
  ok(EXPERIMENTS_H['same-product-grouping']?.heavy === true, 'same-product-grouping is marked heavy');
  ok(heavyLast([{ id: 'same-product-grouping' }, { id: 'search-speed' }, { id: 'theme-not-item' }]).map(r => r.id).join() === 'search-speed,theme-not-item,same-product-grouping', 'heavyLast keeps the order and moves heavy ones to the end');
  db.prepare("DELETE FROM lab_cache WHERE k = 'lab|running'").run();
  await hourlyTry(base, new Date('2026-12-05T20:17:00Z'));
  ok(db.prepare("SELECT COUNT(*) AS n FROM lab_cache WHERE k = 'lab|running'").get().n === 0, 'a run that finishes leaves no running note');
  db.prepare("DELETE FROM lab_runs WHERE source = 'auto-hourly'").run();
  const old = new Date(Date.now() - 40 * 60e3).toISOString();
  db.prepare("INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES ('lab|running', ?, ?)").run(old, JSON.stringify({ id: 'same-product-grouping', q: 'ps5 controller', run: '2026-12-28T08:17:00.000Z' }));
  const n0 = db.prepare('SELECT COUNT(*) AS n FROM lab_log').get().n;
  ok(await noteCutOff(base) === 'same-product-grouping', 'a leftover running note is read as a cut-off');
  const line = db.prepare('SELECT experiment, text FROM lab_log ORDER BY id DESC LIMIT 1').get();
  ok(db.prepare('SELECT COUNT(*) AS n FROM lab_log').get().n === n0 + 1 && line.experiment === 'same-product-grouping' && /The 08:17 run was cut off while same-product-grouping was trying "ps5 controller"/.test(line.text), 'the log names the run, the experiment and the search — ' + line.text);
  ok(await noteCutOff(base) === null && db.prepare('SELECT COUNT(*) AS n FROM lab_log').get().n === n0 + 1, 'the note is logged once, then cleared');
  // 29 Dec: the cut-off is saved as a failed trial under the cut-off run's source, so a catch-up doesn't retry the same search.
  const cut = db.prepare("SELECT ts, q, ok, source, summary FROM lab_runs WHERE experiment = 'same-product-grouping' ORDER BY id DESC LIMIT 1").get();
  ok(cut && cut.q === 'ps5 controller' && cut.ok === 0 && cut.ts === old && cut.source === 'auto-hourly' && JSON.parse(cut.summary).cutOff === true, 'a cut-off is saved as a failed trial at the time it started — ' + JSON.stringify(cut));
  db.prepare("INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES ('lab|running', ?, ?)").run(old, JSON.stringify({ id: 'theme-not-item', q: 'phone charger', source: 'auto', run: '2026-12-28T07:47:00.000Z' }));
  await noteCutOff(base);
  ok(db.prepare("SELECT source FROM lab_runs WHERE experiment = 'theme-not-item' AND q = 'phone charger' ORDER BY id DESC LIMIT 1").get()?.source === 'auto', 'a morning-trial cut-off keeps the morning-trial source, so the catch-up counts it as tried');
  db.prepare("DELETE FROM lab_runs WHERE ts = ?").run(old);
  db.prepare("INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES ('lab|running', ?, ?)").run(new Date().toISOString(), JSON.stringify({ id: 'search-speed', q: 'kettle' }));
  ok(await noteCutOff(base) === null && db.prepare("SELECT COUNT(*) AS n FROM lab_cache WHERE k = 'lab|running'").get().n === 1, 'a fresh note (a run maybe still going) is left alone');
  db.prepare("DELETE FROM lab_cache WHERE k = 'lab|running'").run(); }

// 5b) Hourly extra search: one new everyday item per free experiment, never the paid one, recorded for the research run
const hb = db.prepare("SELECT COUNT(*) AS n FROM lab_runs WHERE source = 'auto-hourly'").get().n;
await hourlyTry({ ...base, ANTHROPIC_API_KEY: 'sk-test' }, new Date('2026-12-05T21:17:00Z'));
const hr = db.prepare("SELECT experiment, q FROM lab_runs WHERE source = 'auto-hourly'").all();
ok(hb === 0 && hr.length === 2 && hr.every(x => x.q === hr[0].q && HOURLY_QUERIES.includes(x.q)), 'hourly: one search per free experiment, same item for each');
ok(!hr.some(x => x.experiment === 'claude-web-search') && claudeCalls.length === 2, 'hourly: the paid experiment never runs on its own, even with its key');
await hourlyTry(base, new Date('2026-12-05T22:17:00Z'));
ok(db.prepare("SELECT COUNT(DISTINCT q) AS n FROM lab_runs WHERE source = 'auto-hourly'").get().n === 2, 'hourly: a different item each hour');
db.prepare("INSERT INTO experiments (id, title, status) VALUES ('webgains-box-feed', 'Box feed', 'building')").run();
await hourlyTry(base, new Date('2026-12-05T23:17:00Z'));
await trials(base);
ok(db.prepare("SELECT COUNT(*) AS n FROM lab_runs WHERE experiment = 'webgains-box-feed'").get().n === 0, 'a connector waiting for its key is skipped by the hourly search and the morning trial');
db.prepare("DELETE FROM experiments WHERE id = 'webgains-box-feed'").run();

// 5b1) Added 27 Dec: the 13:17 hourly search that day saved only 3 of 6 experiments. A stuck experiment is now stopped after a
// time limit and saved as a failed run, the others still run, and each hour starts with a different experiment.
{ const { EXPERIMENTS } = await import('../../lab/experiments/index.js');
  const { runExperiment } = await import('../../lab/lab.js?t=' + Date.now());
  EXPERIMENTS['zz-stuck'] = { id: 'zz-stuck', run: () => new Promise(() => {}) };
  const t0 = Date.now(), r = await runExperiment({ ...base, LAB_RUN_LIMIT_MS: 50 }, 'zz-stuck', 'kettle', 'SE1', 'auto-hourly');
  const saved = db.prepare("SELECT ok, summary FROM lab_runs WHERE experiment = 'zz-stuck'").get();
  ok(!r.ok && Date.now() - t0 < 2000 && saved && saved.ok === 0 && /Stopped after 0.1 seconds/.test(saved.summary), 'a stuck experiment is stopped at the time limit and saved as a failed run with the reason');
  db.prepare("INSERT INTO experiments (id, title, status) VALUES ('zz-stuck', 'Stuck', 'testing')").run();
  const before = db.prepare("SELECT COALESCE(MAX(id), 0) AS m FROM lab_runs").get().m;
  await hourlyTry({ ...base, LAB_RUN_LIMIT_MS: 50 }, new Date('2026-12-06T01:17:00Z'));
  const got = db.prepare("SELECT experiment FROM lab_runs WHERE id > ? ORDER BY id").all(before).map(x => x.experiment);
  ok(got.length === 3 && got.includes('zz-stuck'), 'hourly: the experiments after a stuck one still run');
  const b2 = db.prepare("SELECT MAX(id) AS m FROM lab_runs").get().m;
  await hourlyTry({ ...base, LAB_RUN_LIMIT_MS: 50 }, new Date('2026-12-06T02:17:00Z'));
  const got2 = db.prepare("SELECT experiment FROM lab_runs WHERE id > ? ORDER BY id").all(b2).map(x => x.experiment);
  ok(got2.length === 3 && got2[0] !== got[0] && [...got2].sort().join() === [...got].sort().join(), 'hourly: each hour starts with a different experiment');
  db.prepare("DELETE FROM experiments WHERE id = 'zz-stuck'").run(); db.prepare('DELETE FROM lab_runs WHERE id > ?').run(before); delete EXPERIMENTS['zz-stuck']; }

// 5b1b) Added 27 Dec: the 16:17 hourly search stopped silently after 4 of 6 (no failed row either). Experiments that had a trial
// the hour before last but none last hour now go first, and the log names the last one saved.
{ const { missedFirst } = await import('../../lab/lab.js?t=' + Date.now());
  const before = db.prepare("SELECT COALESCE(MAX(id), 0) AS m FROM lab_runs").get().m;
  const ins = db.prepare("INSERT INTO lab_runs (ts, experiment, q, ok, ms, found, paid, summary, source) VALUES (?, ?, 'x', 1, 1, 0, 0, '{}', 'auto-hourly')");
  for (const id of ['ebay-asia', 'own-engine']) ins.run('2026-12-07T15:17:50Z', id);
  ins.run('2026-12-07T16:17:50Z', 'ebay-asia');
  const rows = [{ id: 'ebay-asia' }, { id: 'own-engine' }];
  const out = await missedFirst(base, rows, new Date('2026-12-07T17:17:00Z'));
  const line = db.prepare("SELECT text FROM lab_log ORDER BY id DESC LIMIT 1").get().text;
  ok(out.map(r => r.id).join() === 'own-engine,ebay-asia' && /16:17 hourly search stopped before own-engine.*last one saved was ebay-asia/.test(line), 'hourly: an experiment cut off last hour goes first and the log says so');
  const n = db.prepare("SELECT COUNT(*) AS n FROM lab_log").get().n;
  const same = await missedFirst(base, rows, new Date('2026-12-07T16:17:00Z'));
  ok(same.map(r => r.id).join() === 'ebay-asia,own-engine' && db.prepare("SELECT COUNT(*) AS n FROM lab_log").get().n === n, 'hourly: nothing moves and nothing is logged when every experiment got its trial');
  const fresh = await missedFirst(base, [{ id: 'brand-new' }, ...rows], new Date('2026-12-07T16:17:00Z'));
  ok(fresh[0].id === 'brand-new', 'hourly: a newly built experiment is not mistaken for a cut-off one');
  // Added 27 Dec (21:35 run): an hour that saved its full share (HOURLY_MAX) skipped the rest on purpose, not because it stopped.
  for (const id of ['zz-x', 'zz-y']) ins.run('2026-12-07T16:17:51Z', id);
  const n2 = db.prepare("SELECT COUNT(*) AS n FROM lab_log").get().n;
  const capped = await missedFirst(base, rows, new Date('2026-12-07T17:17:00Z'));
  ok(capped.map(r => r.id).join() === 'ebay-asia,own-engine' && db.prepare("SELECT COUNT(*) AS n FROM lab_log").get().n === n2, 'hourly: skipping experiments over the hourly cap is not logged as a cut-off');
  db.prepare('DELETE FROM lab_runs WHERE id > ?').run(before); }

// 5b1c) Added 27 Dec (17:35 run): the 17:17 hourly search saved nothing at all, the third cut-off in five hours. With more
// than HOURLY_MAX experiments, each hour runs only the ones whose latest trial is oldest, so every run does less.
{ const { fewestFirst, HOURLY_MAX } = await import('../../lab/lab.js?t=' + Date.now());
  const before = db.prepare("SELECT COALESCE(MAX(id), 0) AS m FROM lab_runs").get().m;
  const ins = db.prepare("INSERT INTO lab_runs (ts, experiment, q, ok, ms, found, paid, summary, source) VALUES (?, ?, 'x', 1, 1, 0, 0, '{}', 'auto-hourly')");
  const t = m => new Date(Date.now() - m * 6e4).toISOString();
  ins.run(t(10), 'zz-a'); ins.run(t(70), 'zz-b'); ins.run(t(130), 'zz-c'); ins.run(t(20), 'zz-d'); // zz-e never tried
  const rows = ['zz-a', 'zz-b', 'zz-c', 'zz-d', 'zz-e'].map(id => ({ id }));
  const out = await fewestFirst(base, rows, 3);
  ok(HOURLY_MAX === 3 && out.map(r => r.id).join() === 'zz-b,zz-c,zz-e', 'hourly: with too many experiments, only the 3 longest without a trial run, in the usual order');
  ok((await fewestFirst(base, rows.slice(0, 3), 3)).map(r => r.id).join() === 'zz-a,zz-b,zz-c', 'hourly: with 3 or fewer, all run and nothing is reordered');
  db.prepare('DELETE FROM lab_runs WHERE id > ?').run(before); }

// 5b2) Added 11 Dec: the morning trial is spread over 06:17 to 10:17 UTC, one sample search per experiment each hour, so no single
// run goes over the free plan's 50 outside calls; the last step saves the summary from all five.
db.prepare("DELETE FROM lab_runs WHERE source = 'auto'").run();
db.prepare("UPDATE experiments SET results = NULL WHERE id = 'ebay-asia'").run();
ebayCalls = [];
await trialStep(base, 0, new Date('2026-12-06T06:17:00Z'));
const step0 = db.prepare("SELECT experiment, q FROM lab_runs WHERE source = 'auto'").all();
ok(step0.length > 0 && step0.every(x => x.q === TRIAL_QUERIES[0]) && new Set(step0.map(x => x.experiment)).size === step0.length, 'morning step 1: one search per experiment, the first sample item');
ok(ebayCalls.length <= 8, 'morning step 1 stays well inside the 50-call allowance (' + ebayCalls.length + ' eBay calls)');
ok(db.prepare("SELECT results FROM experiments WHERE id = 'ebay-asia'").get().results === null, 'no summary until the last step');
for (let i = 1; i < TRIAL_QUERIES.length; i++) await trialStep(base, i, new Date('2026-12-06T' + String(6 + i).padStart(2, '0') + ':17:00Z'));
const res2 = JSON.parse(db.prepare("SELECT results FROM experiments WHERE id = 'ebay-asia'").get().results || 'null');
ok(res2 && res2.searches === 5 && res2.perQuery.map(p => p.q).join() === TRIAL_QUERIES.join(), 'after the fifth step the summary covers all five sample searches');
{
  const w = (await import('../../lab/worker.js?t=' + Date.now())).default;
  // the steps above already ran this search "today"; a step never repeats a search, so clear it to test the 08:17 run itself
  db.prepare("DELETE FROM lab_runs WHERE source = 'auto' AND q = ?").run(TRIAL_QUERIES[2]);
  const before = db.prepare("SELECT COUNT(*) AS n FROM lab_runs").get().n; let p;
  w.scheduled({ scheduledTime: Date.parse('2026-12-06T08:17:00Z') }, base, { waitUntil(x) { p = x; } }); await p;
  const last = db.prepare("SELECT q, source FROM lab_runs ORDER BY id DESC LIMIT 1").get();
  ok(db.prepare("SELECT COUNT(*) AS n FROM lab_runs").get().n > before && last.source === 'auto' && last.q === TRIAL_QUERIES[2], 'the 08:17 run is the third morning step');
  w.scheduled({ scheduledTime: Date.parse('2026-12-06T11:17:00Z') }, base, { waitUntil(x) { p = x; } }); await p;
  ok(db.prepare("SELECT source FROM lab_runs ORDER BY id DESC LIMIT 1").get().source === 'auto-hourly', 'the 11:17 run is an hourly search again');
  // Added 28 Dec: the :47 run catches up the morning trial only; it never runs an hourly search
  let c = db.prepare("SELECT COUNT(*) AS n FROM lab_runs").get().n; p = null;
  w.scheduled({ scheduledTime: Date.parse('2026-12-06T08:47:00Z') }, base, { waitUntil(x) { p = x; } }); await p;
  ok(db.prepare("SELECT COUNT(*) AS n FROM lab_runs").get().n === c, 'the 08:47 catch-up adds nothing when the 08:17 run finished');
  p = null; w.scheduled({ scheduledTime: Date.parse('2026-12-06T12:47:00Z') }, base, { waitUntil(x) { p = x; } }); await p;
  ok(p === null && db.prepare("SELECT COUNT(*) AS n FROM lab_runs").get().n === c, 'a :47 run outside the morning does nothing');
  // Added 28 Dec (07:50 sprint run): the first real :47 catch-up (07:47 that morning) was itself cut off after saving 1 of
  // the 3 it announced, so a second pass fires at :57 (wrangler.toml, one cron expression for both minutes). It must run
  // the catch-up, not an hourly search, and pick up an experiment the :47 pass still left without the search.
  const cut = db.prepare("SELECT experiment FROM lab_runs WHERE source = 'auto' AND q = ? ORDER BY id DESC LIMIT 1").get(TRIAL_QUERIES[2]).experiment;
  db.prepare("DELETE FROM lab_runs WHERE source = 'auto' AND q = ? AND experiment = ?").run(TRIAL_QUERIES[2], cut);
  c = db.prepare("SELECT COUNT(*) AS n FROM lab_runs").get().n; p = null;
  w.scheduled({ scheduledTime: Date.parse('2026-12-06T08:57:00Z') }, base, { waitUntil(x) { p = x; } }); await p;
  const got57 = db.prepare("SELECT experiment, q, source FROM lab_runs ORDER BY id DESC LIMIT 1").get();
  ok(db.prepare("SELECT COUNT(*) AS n FROM lab_runs").get().n === c + 1 && got57.source === 'auto' && got57.q === TRIAL_QUERIES[2] && got57.experiment === cut,
    'the 08:57 second catch-up runs only the experiment still missing the search — ' + got57.experiment);
}

// 5c) Which shops allow automated price reading: robots.txt read live (and only robots.txt), combined with the shop's terms
const { rulesFor, allowed } = await import('../../lab/experiments/shop-permissions.js');
const rr = rulesFor('User-agent: *\nDisallow: /a\nAllow: /a/ok\nDisallow: /*.pdf$\n\nUser-agent: OtherBot\nDisallow: /');
ok(!allowed(rr, '/a/x') && allowed(rr, '/a/ok/1') && allowed(rr, '/b') && !allowed(rr, '/doc.pdf') && allowed(rr, '/doc.pdf?x'), 'robots.txt rules: longest match wins, Allow beats Disallow, * and $ work');
ok(allowed(rulesFor('User-agent: *\nDisallow: /\n\nUser-agent: NoLagBot\nDisallow:'), '/search'), 'a group naming NoLagBot overrides the * group');
r = await call('/try/shop-permissions?q=anything');
const sp = Object.fromEntries(r.j.shops.map(x => [x.id, x]));
ok(r.j.ok && sp.amazon.recorded && sp.amazon.overall === 'red', 'Amazon: never read (rule 1); its terms forbid it, so red');
ok(sp.ebay.recorded && sp.ebay.robots === 'blocks' && sp.ebay.overall === 'red' && sp.ebay.robotsNotes.length === 0, 'eBay: recorded answer, red');
ok(sp.argos.recorded && sp.argos.overall === 'red', 'Argos: terms forbid it, so still red without reading it');
ok(sp.currys.robots === 'allows' && sp.currys.overall === 'amber', 'Currys: no robots.txt (allowed) but terms not checked yet: amber, not green');
ok(sp.johnlewis.recorded && sp.johnlewis.overall === 'red' && sp.boots.recorded && sp.boots.overall === 'amber', 'John Lewis stays red from its recorded robots.txt; Boots stays amber');
ok(r.j.summary.green === 0 && r.j.summary.red === 4 && r.j.summary.amber === 2 && r.j.summary.readLive === 1 && /0 allow/.test(r.j.verdict) && /never reads these sites/.test(r.j.verdict), 'summary counts green, amber and red, and says five were not read');
const rc = robotsCalls; await call('/try/shop-permissions?q=other');
ok(rc === 1 && robotsCalls === rc, 'only Currys’ robots.txt is fetched (Amazon, eBay, Argos, John Lewis and Boots never), and it is kept for 12 hours');
ok(r.j.shops.length === 6, 'six shops reported');
{
  // 18 Dec: Currys refused the robots.txt read every hour; the verdict should say how it refused and name the official route.
  ROBOTS['www.currys.co.uk'] = 403; db.prepare("DELETE FROM lab_cache WHERE k LIKE 'robots|%'").run();
  const r403 = await call('/try/shop-permissions?q=refused');
  const c = r403.j.shops.find(x => x.id === 'currys');
  ok(c.robots === 'unreachable' && c.overall === 'amber' && /Currys \(answer 403\) didn’t let/.test(r403.j.verdict) && /official way to get Currys’s prices is its Awin affiliate programme/.test(r403.j.verdict)
    && /currys:amber\(robots unreachable 403/.test(r403.j.summary.shops), 'a refused robots.txt is reported with its answer code and points to Currys’ Awin feed');
  delete ROBOTS['www.currys.co.uk']; db.prepare("DELETE FROM lab_cache WHERE k LIKE 'robots|%'").run();
}
ok(r.j.scan === null && r.j.summary.scanChecked === 0 && /hasn’t run/.test(r.j.verdict), 'without a recent weekly scan it says so and counts nothing extra');
const { mergeScan } = await import('../../lab/experiments/shop-permissions.js');
const scanSum = { ts: '2026-12-06T19:08:00Z', shops: [
  { id: 'amazon', name: 'Amazon UK', overall: 'amber' }, { id: 'lakeland', name: 'Lakeland', overall: 'green' },
  { id: 'toolstation', name: 'Toolstation', overall: 'green' }, { id: 'ao', name: 'AO.com', overall: 'red' }, { id: 'dunelm', name: 'Dunelm', overall: 'amber' }] };
const ms = mergeScan(scanSum, r.j.shops);
ok(ms.checked === 5 && ms.green.join() === 'Lakeland,Toolstation' && ms.red === 2 && ms.amber === 1 && ms.corrected.join() === 'Amazon UK' && ms.date === '2026-12-06',
  'the weekly scan is combined with the checks here: Amazon’s researched terms make it red even though the scan found no terms page');
ok(mergeScan(null, r.j.shops) === null && mergeScan({ shops: [] }) === null, 'no scan, or an empty one, gives nothing');
db.prepare("INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES ('permscan|summary', ?, ?)").run(new Date().toISOString(), JSON.stringify(scanSum));
r = await call('/try/shop-permissions?q=again');
ok(r.j.summary.scanChecked === 5 && r.j.summary.scanGreen === 2 && r.j.summary.found === 2 && r.j.summary.greenShops === 'Lakeland, Toolstation'
  && /weekly scan of 5 shops/.test(r.j.verdict) && /not the same as permission/.test(r.j.verdict), 'a recent weekly scan is read from the lab’s store and reported in plain words');
db.prepare("INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES ('permscan|summary', ?, ?)").run('2026-11-01T00:00:00Z', JSON.stringify(scanSum));
r = await call('/try/shop-permissions?q=old');
ok(r.j.summary.scanChecked === 0, 'a scan older than 8 days is ignored');
db.prepare("DELETE FROM lab_cache WHERE k = 'permscan|summary'").run();

// 6) Unknown experiment, empty search, the live engine untouched
r = await call('/try/nope?q=x'); ok(r.status === 404, 'unknown experiment: 404');
r = await call('/try/ebay-asia?q='); ok(r.status === 400, 'empty search: asks for words');
ok(db.prepare('SELECT COUNT(*) AS n FROM gaps').get().n === 0 && db.prepare('SELECT COUNT(*) AS n FROM events').get().n === 0, 'the lab writes nothing to the live engine’s tables');

// 7) Searches nobody clicked: reads only Vefra's own anonymous search log for the last 7 days (no outside calls)
const ev = (ts, type, understood, results = null, area = null) => db.prepare('INSERT INTO events (ts, type, typed, understood, results, area) VALUES (?, ?, ?, ?, ?, ?)').run(ts, type, understood, understood, results, area);
const fc = ebayCalls.length;
r = await call('/try/no-click-list?q=x');
ok(r.j.ok && r.j.summary.searches === 0 && /No searches/.test(r.j.verdict), 'no-click list: an empty week says so');
for (let i = 0; i < 4; i++) ev(days(-1), 'search', 'PS5 DualSense controller', 3, 'DH1');
ev(days(-2), 'search', 'ps5 dualsense  controller', 2, 'SE15');
ev(days(-1), 'search', 'Laptop', 0); ev(days(-1), 'search', 'air fryer', 5); ev(days(-1), 'click', 'Air Fryer');
ev(days(-9), 'search', 'old search', 4);
r = await call('/try/no-click-list?q=PS5%20DualSense%20controller');
ok(r.j.ok && r.j.summary.searches === 7 && r.j.summary.clicks === 1, 'counts only the last 7 days of searches and clicks');
ok(r.j.noClick.length === 1 && r.j.noClick[0].times === 5 && r.j.noClick[0].areas.length === 2, 'the same search typed differently is counted together, with its areas');
ok(r.j.nothingFound.length === 1 && r.j.nothingFound[0].search === 'Laptop', 'searches that found nothing are listed separately');
ok(!r.j.noClick.some(x => /air fryer/i.test(x.search)), 'a search someone clicked on is not on the list');
ok(/is on the list/.test(r.j.verdict) && r.j.summary.found === 1, 'the Try search says whether it is on the list');
ok(ebayCalls.length === fc, 'the no-click list makes no eBay calls');
ok(/at most 3 results/.test(r.j.noClick[0].hint) && r.j.summary.oneResultOnly === 0, 'each no-click search gets a plain likely reason from how many results it showed');
ev(days(-1), 'search', 'PS5 console', 1); ev(days(-1), 'search', 'PS5 console', 0);
r = await call('/try/no-click-list?q=x');
const ps5 = r.j.noClick.find(x => x.search === 'PS5 console');
ok(ps5 && /Never showed more than 1 result and 1 of 2 times it found nothing/.test(ps5.hint) && r.j.summary.oneResultOnly === 1 && /too little choice/.test(r.j.verdict), 'a search that only ever showed 1 result is called out as too little choice');

// A failed save answers politely with CORS headers, naming the real reason (instead of the browser's bare "Failed to fetch")
{
  const { default: entry } = await import('../../lab/worker.js');
  const throwingEnv = { REPORT_KEY: 'k3ytest', DB: { prepare() { return { bind() { return this; }, async all() { throw new Error('exceeded daily row write limit'); }, async run() { throw new Error('exceeded daily row write limit'); } }; }, async batch() { throw new Error('exceeded daily row write limit'); } } };
  const r = await entry.fetch(new Request('https://nolag-lab.test/decide', { method: 'POST', headers: { Origin: 'https://www.jpfsystems.co' }, body: JSON.stringify({ key: 'k3ytest', id: 'own-engine', decision: 'approve' }) }), throwingEnv, { waitUntil() {} });
  const j = await r.json();
  ok(r.status === 500 && j.ok === false && /midnight/.test(j.error) && r.headers.get('Access-Control-Allow-Origin') === 'https://www.jpfsystems.co', 'a refused save answers with the real reason and CORS headers: ' + (j.error || '').slice(0, 80));
}

// 8) Added 11 Dec: when the Claude API says the account has no credit, the lab's own trials stop calling it for 20 hours,
// while JP's Try in HQ always checks again (so a top-up shows at once) and clears the pause when it works.
{
  const cws = (await import('../../lab/experiments/claude-web-search.js')).default;
  const store = new Map();
  const ctx = (source, q) => ({ env: { ANTHROPIC_API_KEY: 'sk-test' }, q, source, paidToday: async () => 0,
    cacheGet: async k => store.has(k) ? store.get(k) : null, cachePut: async (k, v) => { store.set(k, v); } });
  const realFetch = globalThis.fetch; let calls = 0, broke = true;
  globalThis.fetch = async () => { calls++; return broke
    ? new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }), { status: 400 })
    : new Response(JSON.stringify({ content: [{ type: 'text', text: '{"shops":[]}' }], usage: {} })); };
  try {
    let x = await cws.run(ctx('auto', 'nc kettle'));
    ok(!x.ok && calls === 1 && store.get('cws|nocredit')?.at, 'no credit: the first refusal is remembered');
    x = await cws.run(ctx('auto', 'nc toaster'));
    ok(!x.ok && calls === 1 && x.skipped === 'no-credit' && x.paid === 0 && /Try in HQ/.test(x.error), 'no credit: later lab trials don’t call the API');
    x = await cws.run(ctx('hq', 'nc toaster'));
    ok(!x.ok && calls === 2, 'no credit: JP’s Try still checks again');
    broke = false;
    x = await cws.run(ctx('hq', 'nc lamp'));
    ok(x.ok && calls === 3 && !store.get('cws|nocredit')?.at, 'credit back: JP’s Try works and clears the pause');
    x = await cws.run(ctx('auto', 'nc fan'));
    ok(x.ok && calls === 4, 'credit back: lab trials call again');
    store.set('cws|nocredit', { at: new Date().toISOString() }); calls = 0;
    x = await cws.run({ ...ctx('auto', 'nc lamp') });
    ok(x.cached && calls === 0, 'a cached answer is still served while paused');
  } finally { globalThis.fetch = realFetch; }
}

// Saved summaries stay valid JSON and keep the verdict (17 Dec: 3 of 11 variant-not-item runs were cut mid-verdict at 1,500 characters).
{
  const { fitSummary } = await import('../../lab/lab.js?t=' + Date.now());
  const long = { found: 0, targetNames: 'x'.repeat(900), targetFirst: 'y'.repeat(700), targetMoves: 'z'.repeat(300), verdict: 'Of 16 live results, 9 were look-alikes.' };
  const s = fitSummary(long), o = JSON.parse(s);
  ok(s.length <= 1500 && o.verdict === long.verdict && o.found === 0, 'a long summary is shortened to valid JSON that keeps the whole verdict');
  ok(o.targetNames.endsWith('…') && o.targetNames.length < 900, 'the longest name list is the one shortened, marked with …');
  const short = { found: 3, verdict: 'fine' };
  ok(fitSummary(short) === JSON.stringify(short), 'a short summary is saved unchanged');
  const v = JSON.parse(fitSummary({ found: 1, verdict: 'v'.repeat(3000) }));
  ok(JSON.stringify(v).length <= 1500 && v.verdict.endsWith('…') && v.found === 1, 'a verdict that alone is too long is shortened, still valid JSON');
  const lbl = JSON.parse(fitSummary({ found: 0, target: 'hot water bottle', probe: 'paracetamol', targetNames: 'n'.repeat(800), verdict: 'w'.repeat(1300) }));
  ok(JSON.stringify(lbl).length <= 1500 && lbl.target === 'hot water bottle' && lbl.probe === 'paracetamol', 'short labels like the searched words survive when the verdict is long');
}

// The trial self-check counts words the search itself brings in as asked for: the 19:18 "extension lead" trials on 23 Dec
// said "3 of 4 results look like accessories" about three real Belkin surge protectors, which the search found on purpose
// (variantsOf tries "surge protector" for "extension lead") — an untrue warning in HQ.
{
  const { selfCheckOf } = await import('../../lab/lab.js?t=' + Date.now() + 1);
  const protectors = ['Belkin BSV804AF2M surge protector White 8 AC outlet(s) 2 m', 'Belkin BSV603AF2M surge protector White 6 AC outlet(s) 2 m', 'Belkin BSV401AF2M surge protector White 4 AC outlet(s) 2 m', 'Maplin 2m 4 Socket 13A Extension Lead with Neon Indicators - White'].map(name => ({ name }));
  ok(selfCheckOf('extension lead', protectors) === undefined, 'surge protectors found on purpose for "extension lead" raise no accessory warning');
  const straps = ['Umbrella cover strap', 'Garden umbrella stand', 'Umbrella holder', 'Blue umbrella'].map(name => ({ name }));
  ok(String(selfCheckOf('umbrella', straps)).startsWith('3 of 4'), 'real accessories still raise the warning');
  ok(selfCheckOf('umbrella', straps.slice(0, 3)) === undefined, 'fewer than 4 results stay unjudged, as before');
  // "Wireless charging Fast charging" describes a charger when a charger was searched, the same forgiveness rank() gives:
  // the 07:17 "phone charger" trial on 31 Dec flagged 9 of 15 real chargers (Belkin WIA012HQBK and kin) for "charging".
  const chargers = ['Belkin WIA012HQBK mobile device charger Smartphone Black AC Wireless charging Fast charging Indoor',
    'Belkin WIA014HQBK mobile device charger Headphones, Smartphone Black USB Wireless charging Fast charging Indoor',
    'HYPER HJ3004WHGL mobile device charger Headphones, Smartphone, Smartwatch Silver, White DC, USB Wireless charging Fast charging Indoor',
    'Ugreen PD 20W FAST CHARGER BLACK UK Mobile phone AC Indoor'].map(name => ({ name }));
  ok(selfCheckOf('phone charger', chargers) === undefined, 'real chargers saying "Wireless charging" raise no accessory warning');
  const chargerJunk = ['Phone charger case cover', 'Phone charger stand mount', 'Phone charger holder grip', 'Anker 20W phone charger'].map(name => ({ name }));
  ok(String(selfCheckOf('phone charger', chargerJunk)).startsWith('3 of 4'), 'real charger accessories still raise the warning when a charger was searched');
}

// Search words count only at word starts in the lab too (18 Dec: the live search was fixed for "Photos" passing as "hot").
{
  const { hasWords, wordsOf } = await import('../../lab/experiments/lib.js');
  ok(!hasWords('Epson C13T00R440 Ink bottle yellow 3400 Photos 70ml', wordsOf('hot water bottle')), 'an ink bottle for "Photos" is not a hot water bottle');
  ok(!hasWords('Swatch Gent Originals strap', wordsOf('watch')), 'Swatch is not a watch match');
  ok(hasWords('Fashy Hot Water Bottles 2L with cover', wordsOf('hot water bottle')), 'plural "Bottles" still matches "bottle"');
  ok(hasWords('Casio F-91W digital watch', wordsOf('watch')) && hasWords('Café-crème mug', wordsOf('crème')), 'plain and accented words still match');
}

// search-speed: times the live /search per source so the foundation sprint can read the wait from lab_runs (26 Dec:
// unattended runs cannot fetch the live URL, so the trace comes from the lab's in-process live engine instead).
{
  const { speedReport, default: ss } = await import('../../lab/experiments/search-speed.js');
  const trace = { q: 'kettle', words: ['kettle'], area: 'SE1', ms: 1200, sources: [
    { id: 'feeds', on: true, ms: 150, found: 40, kept: 9 },
    { id: 'local', on: true, ms: 150, found: 0, kept: 0 },
    { id: 'ebay', on: true, ms: 800, found: 20, kept: 5 },
    { id: 'amazon', on: false, ms: 2, found: 0, kept: 0 },
    { id: 'cj', on: false, ms: 1, found: 0, kept: 0, error: 'no token' },
    { id: 'abroad', on: true, ms: 700, found: 3, kept: 1 },
    { id: 'own', on: true, ms: 90, found: 6, kept: 4, detail: { idx: 40, stats: 12, wait: 25, main: 30, rank: 3 } },
  ] };
  const s = speedReport({ products: new Array(15), trace });
  ok(s.totalMs === 1200 && s.slowest === 'ebay' && s.slowestMs === 800, 'the slowest switched-on source is named with its milliseconds');
  ok(s.afterMs === 400, 'work not hidden behind the slowest source is total minus that source (1200 − 800)');
  ok(s.feedsMs === 150 && s.ebayMs === 800 && s.ownMs === 90 && s.sourcesOn === 5 && s.products === 15, 'per-source milliseconds and counts are plain summary numbers');
  ok(/amazon 2ms \(off\)/.test(s.perSource) && /cj 1ms \(off\) error: no token/.test(s.perSource), 'switched-off sources and errors are readable in one line');
  ok(speedReport({ products: [] }) === null && speedReport(null) === null, 'no trace means nothing to time');
  ok(s.ownDetail === 'index back at 40ms, shop count at 12ms, waiting count at 25ms; then the product read took 30ms and ranking 3ms', 'the own engine’s intra-read timings read as one plain line');
  const noDetail = speedReport({ products: [], trace: { ...trace, sources: trace.sources.map(x => x.id === 'own' ? { ...x, detail: undefined } : x) } });
  ok(noDetail.ownDetail === '', 'a trace without the own engine’s detail (it raced out, or an old worker) says nothing rather than zeros');
  const r = await ss.run({ q: 'kettle', area: 'SE1', live: async path => (ok(/trace=1/.test(path) && /q=kettle/.test(path), 'the live call asks for the trace'), { products: new Array(15), trace }) });
  ok(r.ok && r.summary.found === 15 && r.summary.slowest === 'ebay' && /took 1\.2 s\. The wait was live eBay \(0\.8 s\); next was From abroad \(0\.7 s\), so making live eBay instant would save about 0\.1 s/.test(r.verdict) && /further 0\.4 s was Vefra's own work/.test(r.verdict), 'the verdict says where the wait went in plain words, with what fixing the slowest would save');
  ok(s.runnerUp === 'abroad' && s.runnerUpMs === 700, 'the runner-up source is recorded so one trial shows what fixing the slowest could save');
  ok(/Inside Vefra Direct: index back at 40ms/.test(r.verdict), 'the verdict shows where Vefra Direct’s own time went when the trace carries it');
  const { plainVerdict } = await import('../../lab/experiments/search-speed.js');
  const tie = plainVerdict('yoga mat', { totalMs: 1070, slowest: 'abroad', slowestMs: 1070, runnerUp: 'ebay', runnerUpMs: 1069, afterMs: 0 });
  ok(/live eBay finished at the same moment \(1\.1 s\), so both would need to be faster/.test(tie) && !/save about 0\.0 s/.test(tie), 'two sources finishing together are called a tie, not a "0.0 s" saving (00:17 yoga mat, 28 Dec)');
  const none = await ss.run({ q: 'kettle', area: 'SE1', live: async () => ({ products: [] }) });
  ok(!none.ok && /no trace/.test(none.error), 'a live answer without a trace fails plainly instead of timing nothing');
}
