// Tests for the Sandbox's "branded item from abroad far below the UK price" check (approved idea #18: a £11 "DualSense"
// from China against a UK lowest of £47.32, gaps table 17 Dec).
import exp, { brandsIn, tooCheap, describe, describeAddOns, isAddOn, saysUnofficial, isGame, TARGETS, RATIO, targetAt, testable, fallbackFor } from '../../lab/experiments/abroad-too-cheap.js';
import { EXPERIMENTS } from '../../lab/experiments/index.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } };

ok(EXPERIMENTS['abroad-too-cheap'] === exp, 'the lab knows the experiment');
ok(RATIO === 0.4 && TARGETS.includes('ps5 controller') && !TARGETS.includes('ps5 dualsense controller'), 'the 40% line is there, and "ps5 controller" (2 overseas results at 08:17 on 1 Jan) replaced "ps5 dualsense controller" (nothing to test in its 3 checks since 09:17 on 31 Dec)');
ok(brandsIn('Sony DualSense Wireless Controller PS5').join() === 'sony,ps5,dualsense', 'finds every brand word');
ok(brandsIn('Light switch cover plate').length === 0 && brandsIn('Galaxy projector night light').length === 0, 'generic words are not brands');
ok(brandsIn('Oral-B iO Series 5').includes('oral-b') && brandsIn('Applesauce pouches').length === 0, 'hyphenated brands match; brands are whole words');

const DS = [
  { name: 'Sony DualSense Wireless Controller', price: 47.32, shop: 'Currys' },
  { name: 'Sony PS5 DualSense Controller Midnight Black', price: 54.99, shop: 'eBay' },
  { name: 'DualSense Controller for PS5 Wireless', price: 11, abroad: true, from: 'CN', fromName: 'China' },
  { name: 'Sony DualSense Controller Cosmic Red', price: 39.5, abroad: true, fromName: 'Japan' },
  { name: 'PS5 controller charging dock', price: 3, abroad: true, fromName: 'China', accessory: true },
  { name: 'Wireless Gamepad', price: 8, abroad: true, fromName: 'China' }];
let f = tooCheap(DS);
ok(f.length === 1 && f[0].price === 11 && f[0].from === 'China' && f[0].ukMin === 47.32 && f[0].pct === 23, 'the £11 "DualSense" is flagged against the UK £47.32 — ' + JSON.stringify(f));
ok(!f.some(x => /Cosmic/.test(x.name)), 'a real discount (83% of the UK price) is not flagged');
ok(!f.some(x => /dock/.test(x.name)), 'accessories already moved down are left alone');
ok(!f.some(x => /Gamepad/.test(x.name)), 'an unbranded item is not judged');
ok(tooCheap([{ name: 'Dyson Airwrap', price: 30, abroad: true }]).length === 0, 'no UK result naming the brand: nothing to compare, nothing flagged');
ok(tooCheap([]).length === 0 && tooCheap(null).length === 0, 'no results: nothing');
ok(/"DualSense Controller for PS5 Wireless" from China at £11\.00, 23% of the UK's cheapest/.test(describe(f)), 'plain description — ' + describe(f));

// The whole run with a stubbed live search.
let asked = [];
const live = async path => { asked.push(path); return /airpods/.test(path)
  ? { products: [{ name: 'Apple AirPods Pro (2nd generation)', price: 199 }, { name: 'AirPods Pro 2 Wireless Earbuds', price: 9.99, abroad: true, fromName: 'China' }] }
  : { products: DS }; };
let r = await exp.run({ q: 'ps5 dualsense controller', live, target: 'airpods pro' });
ok(r.ok && asked.length === 2 && r.summary.flagged === 1 && r.summary.abroad === 4 && r.summary.targetFlagged === 1, 'trial and target check both run and count — ' + JSON.stringify(r.summary));
ok(/would be marked "probably not the official item"/.test(r.verdict) && /Live check "airpods pro"/.test(r.verdict) && /too strict/.test(r.verdict), 'the verdict names what would be marked — ' + r.verdict);
asked = [];
r = await exp.run({ q: 'airpods pro', live, target: 'airpods pro' });
ok(r.ok && asked.length === 1 && r.summary.target === null, 'no second search when the trial search is the target');
r = await exp.run({ q: 'kettle', live: async p => /kettle/.test(p) ? { products: [{ name: 'Kettle', price: 20 }] } : { products: [] }, target: 'dyson airwrap' });
ok(r.ok && r.summary.found === 0 && /no overseas results/.test(r.verdict), 'nothing from abroad: says so — ' + r.verdict);
let n = 0;
r = await exp.run({ q: 'kettle', live: async () => { if (n++) throw new Error('down'); return { products: [] }; }, target: 'airpods pro' });
ok(r.ok && r.summary.target === null, 'a failing target check never fails the trial');
r = await exp.run({ q: 'kettle', live: async () => { throw new Error('down'); } });
ok(!r.ok && /didn’t answer/.test(r.error), 'a live search failure is a failed run, not a made-up result');
r = await exp.run({ q: 'kettle', live: async () => ({ products: [] }), at: new Date('2026-12-28T07:17:00Z') });
ok(TARGETS.includes(r.summary.target), 'without a target given, the hour picks one — ' + r.summary.target);
// 31 Dec: trials land mostly on odd hours, so the rotation must still reach every target from odd hours alone.
const oddPicks = new Set([13, 15, 17, 19, 21, 23, 1, 3].map(h => targetAt(new Date(Date.UTC(2026, 11, h < 12 ? 32 : 31, h, 17)))));
ok(oddPicks.size === TARGETS.length, 'odd-hour trials alone reach all ' + TARGETS.length + ' targets — ' + [...oddPicks].join(', '));
ok(TARGETS.includes('ps5 console'), '"ps5 console" (abroad from £50.07 vs £549 UK at 07:51 on 31 Dec) is checked');
// 18:36 on 31 Dec: an hour-picked target with no overseas results hands over to the next target, once.
{
  const at = new Date('2026-12-31T19:17:00Z'), first = targetAt(at), next = fallbackFor(first, 'kettle');
  const seen = [];
  const lv = async p => { const q = decodeURIComponent(p.split('q=')[1]); seen.push(q);
    return q === next ? { products: [{ name: 'Wireless Earbuds', price: 30, abroad: true, fromName: 'China' }] } : { products: [{ name: 'Kettle', price: 20 }] }; };
  let x = await exp.run({ q: 'kettle', live: lv, at });
  ok(x.ok && seen.length === 3 && x.summary.target === next && x.summary.targetEmpty === first && x.summary.targetAbroad === 1, 'an empty hour target hands over to "' + next + '" — ' + x.verdict);
  ok(/no overseas results, nothing to test, so tried/.test(x.verdict), 'the verdict says the first target was empty — ' + x.verdict);
  seen.length = 0;
  x = await exp.run({ q: 'kettle', live: async p => { seen.push(p); return { products: [] }; }, at });
  ok(x.ok && seen.length === 3 && x.summary.targetAbroad === 0, 'both empty: two checks, no more — ' + x.verdict);
  seen.length = 0;
  x = await exp.run({ q: 'kettle', live: async p => { seen.push(p); return { products: [] }; }, target: 'dyson airwrap' });
  ok(x.ok && seen.length === 2 && !x.summary.targetEmpty, 'a target given by hand is never swapped');
}
// 20:17 on 31 Dec: "airpods pro" had 2 overseas results, both Korean earphone cases (add-ons), so it tested nothing.
{
  ok(fallbackFor('airpods pro') === 'lego' && fallbackFor('ps5 console') === 'lego' && fallbackFor('lego') === 'ps5 console', 'hand-over goes to "lego" first, else the next in turn');
  ok(fallbackFor('ps5 console', 'lego') === 'ps5 controller' && fallbackFor('airpods pro', 'lego') === 'ps5 console', 'never the trial\'s own search');
  ok(TARGETS.includes('lego') && !TARGETS.includes('dyson airwrap'), '"lego" (the only search that exercised the rule, 10:17 on 31 Dec) replaced "dyson airwrap" (0 overseas results all of 31 Dec)');
  ok(!testable({ abroad: 2, addOns: 2 }) && !testable({ abroad: 0, addOns: 0 }) && testable({ abroad: 3, addOns: 2 }), 'only non-add-on overseas results make a check testable');
  const at = new Date('2026-12-31T20:17:00Z'), first = targetAt(at), seen = [];
  // The 10:17 "lego" trial on 31 Dec: a custom minifigure set from abroad at £3.59.
  const LEGO = [{ name: 'LEGO Star Wars Millennium Falcon 75375', price: 79.99 }, { name: 'Custom Lego Star Wars Minifigures Set', price: 3.59, abroad: true, fromName: 'China' }];
  const CASE = { name: 'Lookism Official MD Goods Shirooni Earphone PVC Case [Airpods Pro] Korea Webtoon', price: 12.6, abroad: true, fromName: 'South Korea' };
  const lv = async p => { const q = decodeURIComponent(p.split('q=')[1]); seen.push(q);
    if (q === first) return { products: [{ name: 'Apple AirPods Pro (2nd generation)', price: 199 }, CASE, { ...CASE, price: 15.11 }] };
    if (q === fallbackFor(first, 'cat litter')) return { products: LEGO };
    return { products: [] }; };
  const x = await exp.run({ q: 'cat litter', live: lv, at });
  ok(first === 'airpods pro', 'the 20:17 slot picks "airpods pro" — ' + first);
  ok(x.ok && seen.length === 3 && x.summary.targetEmpty === 'airpods pro' && x.summary.targetEmptyWhy === 'only add-ons' && x.summary.target === 'lego' && x.summary.targetFlagged === 1,
    'an add-ons-only target hands over to "lego", which then tests something — ' + x.verdict);
  ok(/"airpods pro": only add-ons, nothing to test, so tried "lego" instead/.test(x.verdict), 'the verdict says why it moved on');
}

// 06:17 on 28 Dec: all 6 flagged overseas results were joystick caps "For PS5 ...", parts rather than fakes.
const CAPS = [{ name: 'Sony DualSense Wireless Controller', price: 42.30 },
  { name: 'For PS5 Dualsense EDGE Controller Handle Joystick Cap+Back Button Puller Set', price: 11, abroad: true, fromName: 'China' },
  { name: 'Replace For PS5 Dualsense EDGE Controller Handle Joystick Cap+Back Button Puller', price: 11, abroad: true, fromName: 'China' },
  { name: 'Silicone Thumb Grips for Sony DualSense', price: 2, abroad: true, fromName: 'China' }];
ok(tooCheap(CAPS).length === 0, 'the 28 Dec joystick caps are add-ons, not fakes, so nothing is flagged');
ok(isAddOn('For PS5 Dualsense EDGE Controller Handle Joystick Cap') && isAddOn('Compatible with AirPods Pro ear tips') && isAddOn('Dyson Airwrap storage case'), 'add-ons are recognised');
ok(!isAddOn('DualSense Controller for PS5 Wireless') && !isAddOn('Apple AirPods Pro (2nd generation)') && !isAddOn('Dyson Airwrap Complete Long'), 'the item itself is not an add-on');
r = await exp.run({ q: 'ps5 dualsense controller', live: async () => ({ products: CAPS }), target: null });
ok(r.ok && r.summary.addOns === 3 && r.summary.flagged === 0 && /3 are add-ons made to fit it, left alone/.test(r.verdict), 'the verdict counts add-ons separately — ' + r.verdict);

// 07:47 on 28 Dec: the "airpods pro" live check flagged 3 of 3 overseas add-ons (filter mesh, lanyard, ear hook clip).
const PODS = [{ name: 'Apple AirPods Pro (2nd generation)', price: 18.49 },
  { name: "2 Set Earphone Repair Parts Dust Filter Mesh For Airpods Pro 'Protective Filter", price: 3.89, abroad: true, fromName: 'China' },
  { name: 'Incase Lanyard for Airpods Pro 2nd Generation Badges Consoles Rope Anti-Drop TPU', price: 2.38, abroad: true, fromName: 'China' },
  { name: '2x Silicone Multicolor Sports Anti-lost Ear Hook Earphone Clip For AirPods 3 Pro', price: 5.10, abroad: true, fromName: 'China' },
  { name: 'AirPods Pro Wireless Earbuds', price: 4, abroad: true, fromName: 'China' }];
f = tooCheap(PODS);
ok(f.length === 1 && f[0].name === 'AirPods Pro Wireless Earbuds', 'the 28 Dec AirPods add-ons are left alone, a £4 "AirPods Pro" is still flagged — ' + JSON.stringify(f.map(x => x.name)));
ok(!isAddOn('Apple AirPods Pro (2nd generation)') && !isAddOn('AirPods Pro Wireless Earbuds'), 'the earbuds themselves are not add-ons');
// 11:17 on 28 Dec, "dyson airwrap" live check: two attachments were flagged as fakes.
ok(isAddOn('Universal Diffuser Nozzle for Dyson Airwrap HS01/HS05 | Hair Dryer Accessory') && isAddOn('Auto Hair Dryer Curling Attachment 20/30mm Curling Nozzle For Dyson Airwrap&Hair'), 'nozzles and attachments are add-ons');
ok(!isAddOn('Dyson Airwrap Multi-Styler Complete with 6 attachments') && !isAddOn('Dyson Supersonic Hair Dryer with diffuser'), 'the item sold with its attachments is still judged');
ok(isAddOn('New LIP1708 Battery For Sony PlayStation 5 PS5 DualSense Wireless Controller') && isAddOn('2x Battery For Sony Playstation 5 PS5 DualSense Controller CFI-1015A CFI-ZCT1W'), 'spare batteries are add-ons (18:17 trial, 28 Dec)');
ok(!isAddOn('Sony DualSense Wireless Controller with rechargeable battery'), 'a controller sold with its battery is still judged');
ok(isAddOn('3D Printing Mini Steering Wheel for PS5 for PS5 Pro/ Slim Racing Game Controller') && isAddOn('Mini Racing Steering Wheel for PS5 Controller, Racing Simulator Auxiliary Wheel'), 'clip-on mini wheels are add-ons (08:17 trial, 29 Dec)');
ok(!isAddOn('Wireless Controller for PS5') && !isAddOn('Sony PlayStation 5 DualSense Wireless Controller'), 'a plain controller, fake or real, is still judged');
ok(isAddOn('3D Printed Steering Wheel for PS5 for PS5 Pro/Slim Controller with Right Stick') && isAddOn('3D Printing Steering Wheel For PS5 Controller'), 'a 3D-printed steering wheel for the controller is an add-on (08:17 trial, 30 Dec)');
ok(!isAddOn('Wireless Controller for PS5 with 3D printed design') && !isAddOn('Sony DualSense Controller with steering wheel for racing'), 'the controller itself, sold with a printed or wheel extra, is still judged');
// 10:17 morning trial on 31 Dec, "lego": custom and MOC builds say so themselves; a minifigure pair is just a smaller thing.
const LEGO = [
  { name: 'LEGO Classic Creative Bricks 11016', price: 34.43, shop: 'Feeds' },
  { name: 'Custom Lego Star Wars Hero Toy Mini Figures Han Solo Luke Anakin Skywalker Leia', price: 3.59, abroad: true, fromName: 'China' },
  { name: 'Moc Lego Jurassic World Dinosaur - Bundle and Save', price: 8.39, abroad: true, fromName: 'Japan' },
  { name: 'Cute LEGO Gingerbread Man & Woman Minifigures | Genuine LEGO Figures', price: 5.70, abroad: true, fromName: 'China' },
  { name: 'Custom LEGO Technic Supercar Display Stand Build', price: 30, abroad: true, fromName: 'China' },
  { name: 'LEGO Creator 3in1 Space Shuttle 31134', price: 9.99, abroad: true, fromName: 'Japan' }];
f = tooCheap(LEGO);
const fn = f.map(x => x.name.slice(0, 12));
ok(f.length === 3 && f.some(x => /^Custom Lego Star/.test(x.name) && x.reason === 'says so itself') && f.some(x => /^Moc Lego/.test(x.name) && x.reason === 'says so itself'), 'custom and MOC builds are flagged by their own words — ' + JSON.stringify(fn));
ok(!f.some(x => /Gingerbread/.test(x.name)), 'a minifigure pair is not compared with a boxed set, so it is left alone');
ok(f.some(x => /Space Shuttle/.test(x.name) && x.reason === 'price'), 'a whole set far below the UK price is still flagged by price');
ok(!f.some(x => /Display Stand/.test(x.name)), 'a stand is still an add-on, custom or not');
ok(/its own name says custom or unofficial/.test(describe(f)) && /29% of the UK's cheapest lego result/.test(describe(f)), 'plain description for both reasons — ' + describe(f));
ok(tooCheap([{ name: 'Custom Lego minifigure', price: 3, abroad: true }]).length === 0, 'no UK result sharing the brand: still nothing flagged');
ok(saysUnofficial('Building Blocks Compatible With Lego Technic') && !saysUnofficial('LEGO Creator Customs Car') && !saysUnofficial('Sony DualSense Controller'), 'own words: custom, MOC, compatible with; plain names are not');
ok(tooCheap([{ name: 'Sony DualSense Controller', price: 47 }, { name: 'Replica Sony DualSense Controller', price: 40, abroad: true }]).length === 1, 'a replica is flagged even when not far cheaper');

// 17:17 on 31 Dec ("advent calendar"): "1 is an add-on" with no name, so a wrong wave-through could not be checked.
ok(r.summary.addOnNames.includes('"For PS5 Dualsense EDGE Controller Handle Joystick Cap+Back Button Puller Set" from China at £11.00')
  && r.summary.addOnNames.split('; ').length === 3, 'the add-ons left alone are named with country and price — ' + r.summary.addOnNames);
ok(/left alone: "For PS5/.test(r.verdict), 'the verdict names the add-ons it left alone');
ok(describeAddOns([]) === '' && describeAddOns(null) === '' && describeAddOns([{ name: 'Nozzle for Dyson Airwrap' }]) === '"Nozzle for Dyson Airwrap"', 'no add-ons, no names; missing country and price are left out');
ok(describeAddOns([1, 2, 3, 4].map(i => ({ name: 'For PS5 cap ' + i, price: 1 }))).split('; ').length === 3, 'at most 3 add-ons are named');
{ // 20:17 "airpods pro" on 31 Dec: the same Korean case listed twice was named twice
  const kc = 'Lookism Official MD Goods Shirooni Earphone PVC Case [Airpods Pro] Korea Webtoon';
  const d = describeAddOns([{ name: kc, fromName: 'South Korea', price: 12.6 }, { name: kc, fromName: 'South Korea', price: 15.11 }]);
  ok(d === `2 listings of "${kc}" from South Korea at £12.60 to £15.11`, 'identical listings from one country are named once with their price range: ' + d);
  ok(describeAddOns([{ name: 'Case for AirPods', from: 'CN', price: 3 }, { name: 'case for airpods', from: 'CN', price: 3 }]) === '2 listings of "Case for AirPods" from CN at £3.00 each', 'same name in other letter case, same price, says each');
  ok(describeAddOns([{ name: 'Case for AirPods', from: 'CN', price: 3 }, { name: 'Case for AirPods', from: 'HK', price: 4 }]).split('; ').length === 2, 'same name from two countries stays two entries');
  const four = describeAddOns([{ name: 'A for PS5', price: 1 }, { name: 'A for PS5', price: 2 }, { name: 'B for PS5', price: 1 }, { name: 'C for PS5', price: 1 }]);
  ok(four.split('; ').length === 3 && four.includes('"C for PS5"'), 'a repeat no longer uses up one of the 3 slots');
}
// 22:17 on 31 Dec, the first "ps5 console" live check: 6 of 6 flagged, and the three named were Korean PS5 games.
{
  const KG = [{ name: 'Sony PlayStation 5 Console Slim', price: 475.90 },
    { name: 'ANNO 1800 Console Edition [Korean English Chinese Japanese] PS5', price: 40.62, abroad: true, fromName: 'South Korea' },
    { name: 'PS5 ANNO 1800 Console Edition [Korean Version] English + Multi Language', price: 44.39, abroad: true, fromName: 'South Korea' },
    { name: 'PS5 Football Manager 2026 Console Korean English Multi Language FM26', price: 51.95, abroad: true, fromName: 'South Korea' },
    { name: 'Sony PS5 Console', price: 50.07, abroad: true, fromName: 'South Korea' }];
  const g = tooCheap(KG);
  ok(g.length === 1 && g[0].name === 'Sony PS5 Console', 'the 22:17 Korean games are left alone, a £50 "PS5 Console" is still flagged — ' + JSON.stringify(g.map(x => x.name)));
  ok(isGame('Super Mario Odyssey Nintendo Switch Japanese Version') && isGame('PS5 video game Elden Ring') && isGame('Gran Turismo 7 PS5 game disc'), 'other game wordings are recognised');
  ok(isGame('Football Manager 2024 Console - PS5') && isGame('FIFA 2023 Console Edition'), 'a year straight before Console names a game (00:17 check, 1 Jan)');
  ok(!isGame('Sony PS5 Slim 2023 Console 1TB') && !isGame('PlayStation 5 2023 Console') && !isGame('Xbox Series X 2024 Console') && !isGame('PS5 Console 2024 model'), 'a console with its model year is still judged');
  ok(tooCheap([{ name: 'Sony PS5 Console', price: 659.5 }, { name: 'Football Manager 2024 Console - PS5', price: 40.6, abroad: true, fromName: 'Japan' }]).length === 0, 'the Football Manager game is no longer flagged');
  ok(!isGame('Sony PlayStation 5 Digital Edition Console') && !isGame('PS5 games console 1TB') && !isGame('Retro game console 10000 games') && !isGame('Sony DualSense Controller'), 'consoles (Digital Edition, games console, clones) and controllers are not games');
  ok(tooCheap([{ name: 'Sony PS5 Console', price: 475 }, { name: 'Custom PS5 Console Edition skin', price: 30, abroad: true }]).length === 0, 'a skin is still an add-on');
  ok(!testable({ abroad: 3, addOns: 1, games: 2 }) && testable({ abroad: 3, addOns: 1, games: 1 }), 'games, like add-ons, do not make a check testable');
  const x = await exp.run({ q: 'ps5 console', live: async () => ({ products: KG }), target: null });
  ok(x.ok && x.summary.games === 3 && x.summary.flagged === 1 && /3 are games, a different thing, left alone: "ANNO 1800/.test(x.verdict), 'the verdict counts and names the games — ' + x.verdict);
  const at = new Date('2026-12-31T20:17:00Z'), first = targetAt(at);
  const y = await exp.run({ q: 'cat litter', at, live: async p => { const q = decodeURIComponent(p.split('q=')[1]);
    if (q === first) return { products: [KG[0], { ...KG[1], name: 'AirPods Pro game disc' }] };
    if (q === fallbackFor(first, 'cat litter')) return { products: KG };
    return { products: [] }; } });
  ok(y.summary.targetEmpty === first && y.summary.targetEmptyWhy === 'only games' && y.summary.target === 'lego', 'a games-only target hands over too — ' + y.verdict);
  // 02:17 on 1 Jan: unbranded search, add-on-only target, games-only hand-over -> the rule judged nothing.
  const GAMES = [{ name: 'Sony PS5 Console', price: 659.5 }, { name: 'Football Manager 2024 Console - PS5', price: 40.6, abroad: true, fromName: 'Japan' }, { name: 'ANNO 1800 Console Edition [Korean English Chinese Japanese] PS5', price: 40.62, abroad: true, fromName: 'South Korea' }];
  const z = await exp.run({ q: 'wrapping paper', live: async p => { const q = decodeURIComponent(p.split('q=')[1]);
    if (q === 'wrapping paper') return { products: [{ name: 'Christmas wrapping paper 10m', price: 3.2, abroad: true, fromName: 'China' }] };
    return { products: GAMES }; }, target: 'ps5 console' });
  ok(z.ok && z.summary.tested === false && /rule was not exercised/.test(z.verdict), 'an hour with only unbranded items and games says the rule was not exercised — ' + z.verdict);
  const w = await exp.run({ q: 'wrapping paper', live: async () => ({ products: [{ name: 'Sony PS5 Console', price: 659.5 }, { name: 'Sony PS5 Slim Console 1TB', price: 520, abroad: true, fromName: 'Japan' }] }), target: null });
  ok(w.summary.tested === true && w.summary.flagged === 0 && !/not exercised/.test(w.verdict), 'a branded overseas console at a fair price counts as judged');
  const v = await exp.run({ q: 'ps5 console', live: async () => ({ products: KG }), target: null });
  ok(v.summary.tested === true, 'a flagged item counts as judged');
}
r = await exp.run({ q: 'kettle', live: async () => ({ products: [] }), target: null });
ok(r.ok && r.summary.addOnNames === '' && r.summary.targetAddOnNames === '', 'empty when there are no add-ons');

// 07:17 "phone charger" trial on 1 Jan: real chargers were left alone as "add-ons" because "charger" is a part word.
{
  const { claimedBrands } = await import('../../lab/experiments/abroad-too-cheap.js');
  const GENERIC = '4-Port Phone Charger Plug UK Fast USB Quick Charge Type C PD 120W iPhone Samsung';
  ok(isAddOn(GENERIC) && !isAddOn(GENERIC, 'phone charger'), 'a charger is an add-on to a phone, but the thing itself in a "phone charger" search');
  ok(isAddOn('Dyson Airwrap storage case', 'dyson airwrap') && !isAddOn('iPhone 15 clear cases', 'iphone case'), 'plural part words match the typed word ("cases" = "case")');
  ok(isAddOn('For iPhone 15 Fast Charger', 'phone charger'), 'a name starting "For ..." is still left alone');
  ok(claimedBrands(GENERIC, 'phone charger').length === 0, 'phones listed after "charger" are what it charges, not a claimed brand');
  ok(claimedBrands('Apple 20W USB-C Power Adapter Charger', 'phone charger').join() === 'apple', 'a maker named before the item word is a claim');
  ok(claimedBrands('iPhone 15 Case Clear', 'iphone case').length === 0, 'a device named before the item word only says what it fits');
  ok(claimedBrands('Sony DualSense Controller', 'ps5 controller').join() === 'sony,dualsense', 'no typed part word in the name: every brand counts as before');
  const CH = [{ name: 'Apple 20W USB-C Power Adapter Charger', price: 19 }, { name: 'Samsung 25W Super Fast Charger', price: 14.99 },
    { name: GENERIC, price: 1.19, abroad: true, fromName: 'China' },
    { name: 'Apple 20W USB-C Charger Original', price: 1.99, abroad: true, fromName: 'China' }];
  const fc = tooCheap(CH, RATIO, 'phone charger');
  ok(fc.length === 1 && /^Apple 20W/.test(fc[0].name) && fc[0].brand === 'apple', 'a £1.99 "Apple" charger is judged and flagged; the generic charger is not — ' + JSON.stringify(fc));
  ok(tooCheap(CH).length === 0, 'without the search words both were add-ons and nothing was judged (the old behaviour)');
  const x = await exp.run({ q: 'phone charger', live: async () => ({ products: CH }), target: null });
  ok(x.ok && x.summary.addOns === 0 && x.summary.flagged === 1 && x.summary.tested === true, 'the trial no longer calls the chargers add-ons — ' + x.verdict);
}

// 11:17 hourly trial on 1 Jan ("desk lamp"): two real desk lamps were waved through as add-ons.
ok(!isAddOn('Portable LED Folding Desk Lamp AAA Battery Powered Reading Bedside Study Light', 'desk lamp'), '"battery powered" describes the lamp, not a spare battery');
ok(!isAddOn('USB Flexible Reading LED Light Clip-on Beside Bed Desk Table Lamp Book Lamp 5V', 'desk lamp'), 'a clip-on lamp is the lamp itself');
ok(isAddOn('Battery For Sony PS5 DualSense Controller', 'ps5 controller') && isAddOn('Mini Steering Wheel PS5 Controller', 'ps5 controller') && isAddOn('Thumb Grips Cap Controller PS5', 'ps5 controller') && isAddOn('PS5 Controller Charging Dock', 'ps5 controller'), 'real add-ons stay add-ons ("for", a brand, another part word, or the part after the item)');
ok(isAddOn('Case Cover iPhone 15', 'iphone') && isAddOn('Desk Lamp Stand Holder', 'desk lamp') && isAddOn('20x PS5 Controller Thumb Stick Analog Analogs Grips, PlayStation 5 Joysticks', 'ps5 controller'), 'cases, stands and thumb grips stay add-ons');
ok(!isAddOn('Philips Clip-on Desk Lamp', 'desk lamp'), 'a maker named first is judged');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
