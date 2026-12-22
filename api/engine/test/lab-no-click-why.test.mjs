// Tests for the Sandbox's "why did nobody click?" check (one no-click search re-run through the live search each hour).
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
import exp, { shopsOpenText, look, reasonFor, shorterSearch, nextDayLeads, broaderWords, thingWords, pickNext } from '../../lab/experiments/no-click-why.js';
import { EXPERIMENTS } from '../../lab/experiments/index.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } };

// What a shopper sees: real things versus parts, and what arrives by tomorrow.
const P = (name, price, speed, extra = {}) => ({ name, price, speed, shop: 'Shop ' + name.length, ...extra });
const s1 = look('ps5 dualsense controller', [P('Sony PS5 DualSense Wireless Controller White', 54.99, 'tomorrow'), P('DualSense Charging Station', 24.99, 'tomorrow'), P('Controller Silicone Skin Case', 6.99, 'later')]);
ok(s1.results === 3 && s1.real === 1 && s1.parts === 2 && s1.fast === 1 && s1.cheapest === 54.99, 'a charging station and a skin are parts, the controller is real (searched word "controller" is not a part word) — ' + JSON.stringify(s1));
ok(/Only 1 real result \(cheapest £54\.99\)/.test(reasonFor(s1, 2)), 'one real result: too little choice');
ok(look('x', [P('Thing', 5, 'later', { accessory: true })]).real === 0, 'the live search\'s own accessory mark counts');
ok(/still finds nothing/.test(reasonFor(look('calpol', []), 0)), 'nothing now: says no shop sells it yet');
ok(/All 2 results are accessories/.test(reasonFor(look('laptop', [P('Laptop Backpack', 20, 'tomorrow'), P('Laptop Riser', 15, 'today')]), 2)), 'only parts: says so');
ok(/none arrives today or tomorrow/.test(reasonFor(look('hair dryer', [P('Dyson Hair Dryer', 299, 'later')]), 1)), 'nothing fast: says so');
// Slow versus no known date: two different problems with different fixes (12:35 run, 14 Dec).
const slowOnly = look('calpol', [P('Calpol Infant 100ml', 4.38, 'later', { shop: 'eBay' }), P('Calpol Six Plus 80ml', 5.2, 'later', { shop: 'eBay' })]);
ok(slowOnly.slow === 2 && slowOnly.noDate === 0 && slowOnly.from === 'eBay 2', 'counts slow results and where they came from — ' + JSON.stringify(slowOnly));
ok(/all 2 take longer/.test(reasonFor(slowOnly, 2)) && /\(eBay 2\)/.test(reasonFor(slowOnly, 2)), 'all slow: says it needs a next-day shop');
const unknown = look('hair dryer', [P('Remington Hair Dryer', 25, 'unknown', { src: 'feeds' }), P('Babyliss Hair Dryer', 30, 'unknown', { src: 'own' })]);
ok(unknown.noDate === 2 && /doesn't know the delivery date/.test(reasonFor(unknown, 1)) && /all of them/.test(reasonFor(unknown, 1)), 'no known dates: says checking delivery would help more');
ok(unknown.from === 'shop feeds 1, NoLag Direct 1', 'own engine results are named NoLag Direct — ' + unknown.from);
const mixed = look('hair dryer', [P('Remington Hair Dryer', 25, 'unknown', { src: 'feeds' }), P('Babyliss Hair Dryer', 30, 'later', { shop: 'eBay seller' })]);
ok(/1 take longer and for 1 the delivery date is unknown/.test(reasonFor(mixed, 1)) && /eBay 1/.test(mixed.from), 'mixed: says both, eBay found by shop name');
// 18 Dec: the logged number counts shops open today, not products, so no comparison with it is made any more.
ok(!/saw at most|changed since/.test(reasonFor(mixed, 0)) && !/saw at most/.test(reasonFor(mixed, 1)), 'nothing fast: no claim about what the shopper saw');
const many = look('kettle', [P('Kettle A', 30, 'tomorrow'), P('Kettle B', 25, 'today'), P('Kettle C', 40, 'later')]);
ok(!/shown that week/.test(reasonFor(many, 1)) && /from £25\.00/.test(reasonFor(many, 1)), 'many now: no comparison with the shop count logged then');
ok(/look fine/.test(reasonFor(many, 5)), 'plenty shown then and now: the results look fine');
// Nothing found for a long search: try its last words once (15:35 run, 14 Dec, "laptop GTX1050 graphics card").
ok(shorterSearch('laptop GTX1050 graphics card') === 'graphics card' && shorterSearch('hair dryer') === 'dryer' && shorterSearch('calpol') === null, 'the shorter search is the last two words, or the last word');
ok(/shorter “graphics card” finds 3 real results \(1 by tomorrow\)/.test(reasonFor(look('x', []), 0, { q: 'graphics card', real: 3, fast: 1 })), 'shorter search finds things: says the search is too exact');
ok(/nor for the shorter “graphics card”/.test(reasonFor(look('x', []), 0, { q: 'graphics card', real: 0, fast: 0 })), 'shorter search finds nothing too: says so');

// Next-day leads from the source finder's list (descriptions as in shop_routes on 14 Dec).
const R = (name, notes, o = {}) => ({ name, notes, market: 'GB', delivery: 'next_day', status: 'checked', direct_fit: 1, hidden: 0, ...o });
const routes = [R('Cloud Nine', 'Harrogate hair-tool brand (straighteners, dryers) selling direct; fits the hair dryer gap.'),
  R('Simply Games', 'Video games and consoles retailer, for the PS5 console and DualSense controller searches.'),
  R('Gadcet', 'Romford electronics shop; sells phones, chargers, consoles and controllers.'),
  R('Chemist4U', 'Paracetamol, toothbrush and sunscreen searches. Online pharmacy.', { direct_fit: 0 }),
  R('Slow Pharmacy', 'Online pharmacy selling paracetamol.', { delivery: '2-3 days' }),
  R('Hidden Hair', 'Hair dryer shop.', { hidden: 1 }), R('US Hair', 'Hair dryer shop.', { market: 'US' }),
  R('Zatu Games', 'Board game and gift retailer.'), R('Genki', 'Import video games store.'), R('Cat Shop', 'Pet category leader, cat beds.')];
ok(thingWords('PS5 DualSense controller').join(' ') === 'dualsense controller' && thingWords('Calpol').join() === 'calpol', 'the thing is the last two words');
ok(nextDayLeads('Hair dryer', routes).join() === 'Cloud Nine', 'hair dryer: only the next-day UK shop that mentions both words (dryers counts) — ' + nextDayLeads('Hair dryer', routes));
ok(nextDayLeads('PS5 DualSense controller', routes).join() === 'Simply Games', 'controller: needs "dualsense" too, so the general shop is not named');
ok(nextDayLeads('Calpol', routes).join() === 'Chemist4U', 'Calpol counts as paracetamol; the slow pharmacy is left out');
ok(nextDayLeads('board game', routes).join() === 'Zatu Games', 'board game: the video-game shop is not named');
ok(nextDayLeads('cat', routes).join() === 'Cat Shop' && nextDayLeads('ego', routes).length === 0, 'words match from the start of a word only');
ok(nextDayLeads('', routes).length === 0 && nextDayLeads('kettle', null).length === 0, 'nothing to match: no leads');
const slowCal = look('calpol', [P('Calpol Infant 100ml', 4.38, 'later')]);
ok(/already lists 1 next-day shop whose description mentions it \(Chemist4U\)/.test(reasonFor(slowCal, 1, null, ['Chemist4U'])) && /unknown\)\.$/.test(reasonFor(slowCal, 1, null, ['Chemist4U'])), 'nothing fast: names the leads, honestly');
ok(!/source finder/.test(reasonFor(slowCal, 1, null, [])), 'no leads: no extra sentence');
const fastOne = look('kettle', [P('Kettle', 20, 'tomorrow'), P('Kettle 2', 22, 'today'), P('Kettle 3', 25, 'today')]);
ok(!/source finder/.test(reasonFor(fastOne, 3, null, ['X'])), 'something fast: leads are not mentioned');
ok(/source finder already lists 4 next-day shops .*A, B, C…/.test(reasonFor(look('x', []), 0, null, ['A', 'B', 'C', 'D'])), 'nothing found: leads shown too, at most three named');
// Broader leads (07:35 R&D run, 18 Dec): "laptop GTX1050 graphics card" matched no shop by "graphics card", so laptop shops follow.
const pcRoutes = [...routes, R('Laptop Outlet', 'UK laptop and electronics retailer, for laptop searches.', { direct_fit: 0 }),
  R('Direct Computers', 'Independent UK computer shop selling laptops and desktops.'), R('Laptop Bags', 'For the laptop gaps. Bags and sleeves only.'),
  R('Slow PCs', 'Laptops.', { delivery: '3-5 days' }), R('Red Shop', 'Everything red.')];
const gtx = nextDayLeads('laptop GTX1050 graphics card', pcRoutes);
ok(gtx.broader === 'laptop' && gtx.join() === 'Direct Computers,Laptop Outlet' && gtx.described === 0, 'no thing match: laptop shops by their own description, not the gap tag or slow shops — ' + gtx.join());
ok(broaderWords('laptop GTX1050 graphics card').join() === 'laptop' && broaderWords('cheap red kettle').length === 0, 'broader words skip spec codes, short words and filler');
ok(nextDayLeads('red hair dryer', pcRoutes).join() === 'Cloud Nine' && !nextDayLeads('red hair dryer', pcRoutes).broader, 'a thing match still wins over broader words');
const r1050 = reasonFor(look('laptop GTX1050 graphics card', [P('GTX1050 laptop', 360, 'later')]), 0, null, gtx);
ok(/doesn't say it sells this exact thing|says it sells this exact thing/.test(r1050) && /mentions “laptop” could be asked \(Direct Computers, Laptop Outlet\)/.test(r1050) && /unknown\.$/.test(r1050), 'broader leads: said honestly as weaker — ' + r1050);

// The whole run on a small database with a stubbed live search.
const db = new DatabaseSync(':memory:');
for (const s of readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(x => x.trim()).filter(Boolean)) db.exec(s);
const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); } }; } };
const ago = h => new Date(Date.now() - h * 3600e3).toISOString();
const ev = (type, q, results) => db.prepare('INSERT INTO events (ts, type, typed, understood, results) VALUES (?, ?, ?, ?, ?)').run(ago(5), type, q, q, results);
const env = { DB: D1 };
let r = await exp.run({ env, live: async () => ({ products: [] }) });
ok(r.ok && r.summary.onList === 0 && /nothing to check/.test(r.verdict), 'empty log: nothing to check, and the live search is not called');
ok(/^No shopper searched NoLag in the last 7 days, so/.test(r.verdict) && r.summary.searches === 0, 'empty log: says plainly nobody searched, not "led to a click" — ' + r.verdict);
// 22 Dec (04:35 R&D run): the last shopper search was on 14 Dec, so the verdict should name that day.
db.prepare('INSERT INTO events (ts, type, typed, understood, results) VALUES (?, ?, ?, ?, ?)').run(ago(24 * 9), 'search', 'old', 'old', 3);
r = await exp.run({ env, live: async () => ({ products: [] }) });
ok(/the last search was on \d+ [A-Z][a-z]{2}\)/.test(r.verdict) && r.summary.lastSearch, 'an old search outside the week: the verdict names its day — ' + r.verdict);
db.prepare('INSERT INTO events (ts, type, typed, understood, results) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)').run(ago(3), 'search', 'toaster', 'toaster', 4, ago(3), 'click', 'toaster', 'toaster', null);
r = await exp.run({ env, live: async () => ({ products: [] }) });
ok(/^The only search in the last 7 days led to a click/.test(r.verdict), 'every search clicked: says so with the count — ' + r.verdict);
db.exec("DELETE FROM events");
ev('search', 'PS5 DualSense controller', 2); ev('search', 'ps5 dualsense  controller', 1); ev('search', 'kettle', 6); ev('click', 'kettle', null);
let asked = [];
const live = async path => { asked.push(path); return { products: [P('Sony PS5 DualSense Wireless Controller', 54.99, 'tomorrow'), P('PS5 Controller Charging Dock', 19.99, 'today')] }; };
r = await exp.run({ env, live, at: new Date() });
ok(r.ok && asked.length === 1 && /q=PS5%20DualSense%20controller/.test(asked[0]), 'asks the live search exactly once, for the no-click search (the clicked kettle is not on the list) — ' + asked[0]);
ok(r.summary.found === 1 && r.summary.parts === 1 && r.summary.times === 2 && r.summary.shownThen === 2, 'the summary has the numbers — ' + JSON.stringify(r.summary));
ok(/searched 2× in 7 days/.test(r.verdict) && /Only 1 real result/.test(r.verdict), 'the verdict is plain — ' + r.verdict);
ev('search', 'calpol', 0);
const picked = new Set();
for (let h = 0; h < 4; h++) { const x = await exp.run({ env, live: async () => ({ products: [] }), at: new Date(Date.UTC(2026, 11, 14, h)) }); picked.add(x.summary.search); }
ok(picked.size === 2 && picked.has('calpol'), 'takes turns by the hour, including searches that found nothing — ' + [...picked].join(', '));
ev('search', 'laptop GTX1050 graphics card', 0);
const asked2 = [];
const liveG = async path => { asked2.push(path); return /GTX1050/.test(path) ? { products: [] } : { products: [P('Nvidia Graphics Card 8GB', 199, 'tomorrow'), P('Graphics Card Riser Cable', 12, 'later')] }; };
let g = null;
for (let h = 0; h < 6 && !g; h++) { const x = await exp.run({ env, live: liveG, at: new Date(Date.UTC(2026, 11, 14, h)) }); if (/GTX1050/.test(x.summary.search || '')) g = x; }
ok(g && g.ok && g.summary.shorter === 'graphics card' && g.summary.shorterReal === 1 && /too exact/.test(g.verdict), 'a long search with nothing found gets one shorter try — ' + (g && g.verdict));
db.prepare("INSERT INTO shop_routes (id, name, market, delivery, status, direct_fit, hidden, notes) VALUES ('ocuk', 'Overclockers UK', 'GB', 'next_day', 'checked', 0, 0, 'PC parts retailer: graphics cards, CPUs.')").run();
let g2 = null;
for (let h = 0; h < 6 && !g2; h++) { const x = await exp.run({ env, live: async () => ({ products: [] }), at: new Date(Date.UTC(2026, 11, 14, h)) }); if (/GTX1050/.test(x.summary.search || '')) g2 = x; }
ok(g2 && g2.summary.leads === 1 && g2.summary.leadNames === 'Overclockers UK' && /Overclockers UK/.test(g2.verdict), 'a whole run reads next-day leads from shop_routes — ' + (g2 && g2.verdict));
ok(asked2.filter(a => /q=graphics%20card$/.test(a)).length === 1, 'the shorter search is asked once — ' + asked2.join(' | '));
// Picking: a search never checked in the last day comes before ones already checked; otherwise the longest-ago one.
const T = s => ({ search: s });
const rr = (ts, s) => ({ ts, summary: JSON.stringify({ search: s }) });
const at0 = new Date(Date.UTC(2026, 11, 14, 18));
ok(pickNext([T('a'), T('b'), T('new one')], [rr('2026-12-14T16:17Z', 'a'), rr('2026-12-14T17:17Z', 'b')], at0).search === 'new one', 'a search not yet checked today goes first');
ok(pickNext([T('a'), T('b')], [rr('2026-12-14T17:17Z', 'a'), rr('2026-12-14T16:17Z', 'b'), rr('2026-12-14T10:17Z', 'a')], at0).search === 'b', 'all checked: the one checked longest ago');
ok(pickNext([T('Calpol')], [rr('2026-12-14T17:17Z', 'calpol')], at0).search === 'Calpol', 'case does not matter');
ok(pickNext([T('a'), T('b')], [{ ts: 'x', summary: 'not json' }], at0), 'a broken summary is ignored');
db.prepare('INSERT INTO lab_runs (ts, experiment, q, ok, summary, source) VALUES (?, ?, ?, 1, ?, ?)').run(ago(1), 'no-click-why', 'x', JSON.stringify({ search: 'calpol' }), 'auto-hourly');
const seenNow = new Set();
for (let h = 0; h < 6; h++) { const x = await exp.run({ env, live: async () => ({ products: [] }), at: new Date(Date.UTC(2026, 11, 14, h)) }); seenNow.add(x.summary.search); }
ok(!seenNow.has('calpol'), 'a whole run skips the search checked an hour ago while others wait — ' + [...seenNow].join(', '));
r = await exp.run({ env, live: async () => { throw new Error('down'); } });
ok(!r.ok && /didn’t answer/.test(r.error), 'a live search failure is a failed run, not a made-up reason');
r = await exp.run({ env: { DB: { prepare() { throw new Error('no table'); } } }, live });
ok(!r.ok && /search log/.test(r.error), 'no search log: says so');
// 06:35 R&D run, 17 Dec: a £9.59 add-on was the "cheapest" PS5 controller; prices under a third of the middle one are left out.
const pads = look('ps5 dualsense controller', [P('Sony DualSense Controller Black', 64, 'tomorrow'), P('DualSense Controller Midnight', 59.99, 'later'), P('DualSense Controller Pro Edition Lite', 9.59, 'later', { shop: 'eBay' }), P('PS5 DualSense Controller Cosmic Red', 69, 'tomorrow')]);
ok(pads.cheapest === 59.99 && pads.cheapestFast === 64 && pads.tooCheap === 1, 'a far-too-cheap result is not the cheapest controller — ' + JSON.stringify(pads));
const two = look('kettle', [P('Kettle A', 30, 'tomorrow'), P('Kettle B', 5, 'tomorrow')]);
ok(two.cheapest === 5 && two.tooCheap === 0, 'with only 2 prices nothing is left out of cheapest');
const close = look('kettle', [P('Kettle A', 30, 'tomorrow'), P('Kettle B', 12, 'tomorrow'), P('Kettle C', 40, 'later')]);
ok(close.cheapest === 12 && close.tooCheap === 0, 'a cheap but plausible price (over a third of the middle) still counts');
ok(EXPERIMENTS['no-click-why'] === exp, 'the lab lists the experiment');

// 21:35 R&D run, 17 Dec: the source finder's opening "For the hair dryer / beauty gaps." tag is not a description of the shop.
{
  const tagged = [
    { id: 'al', name: 'Additional Lengths', market: 'GB', delivery: 'next_day', status: 'checked', direct_fit: 1, hidden: 0, notes: 'For the hair dryer / beauty gaps. UK hair extensions and haircare shop.' },
    { id: 'c9', name: 'Cloud Nine', market: 'GB', delivery: 'next_day', status: 'candidate', direct_fit: 0, hidden: 0, notes: 'For the hair dryer gap. Harrogate hair-tool brand (straighteners, dryers).' },
  ];
  const l = nextDayLeads('Hair dryer', tagged);
  ok(l.join() === 'Cloud Nine,Additional Lengths' && l.described === 1, 'own description beats the gap tag, tag-only shop comes after — ' + l.join() + ' / ' + l.described);
  const only = nextDayLeads('Hair dryer', tagged.slice(0, 1));
  ok(only.length === 1 && only.described === 0, 'a tag-only match is still a weaker lead');
  const slow = { results: 5, real: 5, fast: 0, slow: 5, noDate: 0, from: 'eBay 5' };
  ok(/1 next-day shop whose description mentions it and 1 more it looked at for this kind of search \(Cloud Nine, Additional Lengths\)/.test(reasonFor(slow, 5, null, l)), 'reason counts the two kinds apart — ' + reasonFor(slow, 5, null, l));
  ok(/1 next-day shop it looked at for this kind of search \(their descriptions don't say they sell it\)/.test(reasonFor(slow, 5, null, only)), 'tag-only lead is described honestly');
  ok(nextDayLeads('beauty', [{ ...tagged[0], notes: 'For the beauty gap.' }]).described === 0, 'a word only in the tag never counts as described');
}
ok(shopsOpenText(0) === 'no shop could still deliver it today when searched, though products may still have shown', 'logged 0: says shops, not products');
ok(shopsOpenText(1) === 'at most 1 shop could still deliver it today when searched' && /at most 3 shops/.test(shopsOpenText(3)), 'logged count named as shops open today');
console.log(`${pass} passed, ${fail} failed`); if (fail) process.exit(1);
