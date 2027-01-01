// Tests for the Sandbox's "a look-alike is not the thing" rule (approved idea #11: electric heat pads in a hot water bottle
// search, cold-and-flu combos in a paracetamol search).
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
import exp, { variantOf, topShift, firstNames, moves, movesText, firstAfter, singleStrength, PROBES, TARGETS } from '../../lab/experiments/variant-not-item.js';
import { EXPERIMENTS } from '../../lab/experiments/index.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } };
const HWB = ['hot', 'water', 'bottle'];

// (a) powered versions of plain things
ok(variantOf('Rechargeable Electric Hot Water Bottle with Plush Cover', HWB) === 'rechargeable', 'a rechargeable hot water bottle is a different kind');
ok(variantOf('USB Heated Gloves for Women', ['gloves']) === 'usb', 'USB heated gloves are not plain gloves');
ok(variantOf('Dreamland Electric Heated Throw 160x120cm', ['blanket']) === 'electric', 'an electric throw is not a plain blanket');
ok(variantOf('Silentnight Electric Blanket Double', ['electric', 'blanket']) === null, 'searched "electric blanket": electric blankets are the thing');
ok(variantOf('Russell Hobbs Electric Kettle 1.7L', ['kettle']) === null, 'a kettle search is not touched: kettles are not on the plain list');
ok(variantOf('Fashy 2L Hot Water Bottle with Knitted Cover', HWB) === null, 'a real hot water bottle stays');
ok(variantOf('Cosy Wool Slippers, Memory Foam', ['slippers']) === null, 'real slippers stay');
// (b) stand-ins
ok(variantOf('Electric Heat Pad for Back Pain, 6 Settings', HWB) === 'electric', 'an electric heat pad is caught (powered word first)');
ok(variantOf('NUMARK Combogesic - Paracetamol + Ibuprofen 500mg/200mg - Pharmacy Size 48 TABS', ['paracetamol']) === 'with ibuprofen', 'paracetamol with ibuprofen is a combination, not plain paracetamol');
ok(variantOf('Paracetamol and Ibuprofen tablets', ['paracetamol', 'ibuprofen']) === null, 'searched both medicines: the combination is the thing');
ok(variantOf('Paracetamol 500mg Tablets x 16', ['paracetamol']) === null, 'plain paracetamol stays after the second-medicine rule');
ok(variantOf('Lavender Wheat Bag Microwavable Heat Pack', HWB) === 'wheat bag', 'a wheat bag is not a hot water bottle');
ok(variantOf('Heat Pack Hot Water Bottle Alternative', HWB) === null, 'a name that calls itself a hot water bottle is left to rule (a)');
ok(variantOf('Wheat Bag', ['wheat', 'bag']) === null, 'searched wheat bag: a wheat bag is the thing');
// 24 Dec (12:36): microwavable "hot water bottles" hold no water
ok(variantOf('Microwavable Plushie Hot Water Bottle', HWB) === 'microwave heat pack', 'a microwavable plushie is a heat pack, not a hot water bottle');
ok(variantOf('Microwavable Plushie Hot Water Bottle', ['microwavable', 'hot', 'water', 'bottle']) === null, 'searched microwavable: it is the thing');
ok(variantOf('Grey Hot Water Bottle 2 Litre with Plush Cover', HWB) === null, 'a real bottle with a plush cover stays');
// (c) combination medicines
ok(variantOf('Lemsip Cold & Flu Capsules with Paracetamol', ['paracetamol']) === 'cold and flu', 'a cold-and-flu combo is not plain paracetamol');
ok(variantOf('Nurofen Plus Tablets', ['ibuprofen']) === 'plus', 'Nurofen Plus is a combination');
ok(variantOf('Paracetamol Extra Tablets with Caffeine', ['paracetamol']) === 'extra', 'paracetamol extra (with caffeine) is a combination');
// 17 Dec (10:40): the wider combination list
ok(variantOf('Max Strength Cold + Flu Relief Capsules 16s', ['paracetamol']) === 'cold and flu', '"cold + flu" is caught');
ok(variantOf('Cold/Flu Hot Lemon Powders x10', ['paracetamol']) === 'cold and flu', '"cold/flu" is caught');
ok(variantOf('Sinus Pain Relief Tablets', ['paracetamol']) === 'sinus', 'a sinus combo is caught');
ok(variantOf('Night-Time Pain Relief Caplets', ['paracetamol']) === 'night time', 'night-time tablets add a sleep aid');
ok(variantOf('All-in-One Cold Relief Liquid Capsules', ['paracetamol']) === 'all in one', 'an all-in-one remedy is caught');
ok(variantOf('Flu Max Strength Sachets', ['paracetamol']) === 'flu', '"flu" on its own is caught');
ok(variantOf('Paracetamol 500mg Max Strength Tablets 32', ['paracetamol']) === null, 'max strength plain paracetamol stays');
// 18 Dec (08:40): sellers list symptoms in plain tablets' names ("Paracetamol 500mg Caplets, Fever, Pain Relief", 07:17)
ok(variantOf('Paracetamol 500mg Tablets x 32 Headache Fever Cold Flu Pain Relief', ['paracetamol']) === null, 'plain paracetamol listing its symptoms stays');
ok(variantOf('Ibuprofen 200mg Tablets 16 - Cough, Cold & Flu Symptoms', ['ibuprofen']) === null, 'plain ibuprofen listing cold and flu stays');
ok(variantOf('Paracetamol 500mg & Caffeine 65mg Cold Flu Tablets', ['paracetamol']) === 'caffeine', 'two strengths and caffeine: still a combo');
ok(variantOf('Paracetamol 500mg Phenylephrine 6.1mg Cold & Flu Capsules', ['paracetamol']) === 'phenylephrine', 'a decongestant combo naming both strengths is still caught');
ok(variantOf('Max Cold & Flu Capsules Paracetamol 1000mg', ['paracetamol']) === 'cold and flu', '"Max" cold and flu with one strength is still caught');
ok(variantOf('Boots Cold & Flu Relief Tablets 16s', ['paracetamol']) === 'cold and flu', 'a brand combo that never names paracetamol is still caught');
ok(singleStrength('Paracetamol 500mg Caplets, Fever, Pain Relief', ['paracetamol']) === true && singleStrength('Cold & Flu 500mg', ['paracetamol']) === false, 'singleStrength needs the medicine named with one mg amount');
ok(variantOf('Paracetamol Soluble Tablets 24', ['paracetamol']) === null, 'soluble plain paracetamol stays');
ok(variantOf('Influenza Season Paracetamol 500mg', ['paracetamol']) === null, '"flu" is a whole word only');
ok(variantOf('Sinus Relief Tablets', ['sinus', 'paracetamol']) === null, 'searched "sinus paracetamol": sinus tablets are the thing');
ok(variantOf('Night Pain Relief Caplets', ['paracetamol', 'night']) === null, 'searched "paracetamol night": night-time tablets are the thing');
ok(variantOf('Boots Paracetamol 500mg Caplets x16', ['paracetamol']) === null, 'plain paracetamol stays');
ok(variantOf('Lemsip Cold & Flu Capsules', ['cold', 'flu']) === null, 'not a plain-medicine search: untouched');
ok(variantOf('', HWB) === null && variantOf('Electric Heat Pad', []) === null, 'empty name or search: nothing');

// The whole run with a stubbed live search and a small Vefra Direct database for the probe.
const db = new DatabaseSync(':memory:');
for (const s of readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(x => x.trim()).filter(Boolean)) db.exec(s);
const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); } }; } };
const at = d => new Date(Date.now() - d * 864e5).toISOString();
db.prepare("INSERT INTO shop_routes (id, name, site, delivery, cutoff, fee) VALUES ('ws', 'Warm Shop', 'https://ws.test', 'next_day', '14:00', '£3.95')").run();
const add = (id, name, price) => db.prepare('INSERT INTO tracked_products (id, shop, name, price, stock, url, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, 'ws', name, price, 'in', 'https://ws.test/p/' + id, at(3), at(0));
add('ws:1', 'Classic Hot Water Bottle 2L', 9.99); add('ws:2', 'Rechargeable Hot Water Bottle', 19.99);
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'ws', 'shopify', 'ok', 2)").run(at(0));
const env = { DB: D1 };
let asked = [];
const live = async path => { asked.push(path); return { products: [
  { name: 'Electric Heat Pad for Back Pain', price: 24.99, src: 'ebay' },
  { name: 'Fashy Hot Water Bottle 2L', price: 12, src: 'amazon' },
  { name: 'Hot Water Bottle Cover Knitted', price: 6, accessory: true }] }; };
let r = await exp.run({ env, q: 'hot water bottle', live, probe: '', target: '' });
ok(r.ok && asked.length === 1 && /q=hot%20water%20bottle$/.test(asked[0]), 'asks the live search exactly once');
ok(r.summary.results === 3 && r.summary.alreadyMovedDown === 1 && r.summary.checked === 2 && r.summary.flagged === 1 && r.summary.topChanges, 'counts only what the engine did not already move down — ' + JSON.stringify(r.summary));
ok(/Electric Heat Pad/.test(r.verdict) && /including the first one/.test(r.verdict) && /move below/.test(r.verdict), 'the verdict names the look-alike so JP can check it — ' + r.verdict);
r = await exp.run({ env, q: 'kettle', live: async () => ({ products: [{ name: 'Russell Hobbs Electric Kettle', price: 30 }] }), probe: 'hot water bottle' });
ok(r.ok && r.summary.flagged === 0 && r.summary.probeChecked === 2 && r.summary.probeFlagged === 1 && /Rechargeable Hot Water Bottle/.test(r.summary.probeNames), 'the probe checks Vefra Direct and names the look-alike — ' + JSON.stringify(r.summary));
ok(/nothing would change/.test(r.verdict) && /Probe "hot water bottle" \(Vefra Direct\): 1 of 2/.test(r.verdict), 'the verdict says what the probe found — ' + r.verdict);
r = await exp.run({ env, q: 'gloves', live: async () => { throw new Error('down'); } });
ok(!r.ok && /didn’t answer/.test(r.error), 'a live search failure is a failed run, not a made-up result');
// The live target check: one extra live search for a search known to have look-alikes.
asked = [];
const live2 = async path => { asked.push(path); return /paracetamol/.test(path)
  ? { products: [{ name: 'Lemsip Cold & Flu Capsules', price: 4.5 }, { name: 'Boots Paracetamol 500mg x16', price: 0.6 }] }
  : { products: [{ name: 'Russell Hobbs Electric Kettle', price: 30 }] }; };
r = await exp.run({ env, q: 'kettle', live: live2, probe: '', target: 'paracetamol' });
ok(r.ok && asked.length === 2 && r.summary.flagged === 0 && r.summary.target === 'paracetamol' && r.summary.targetChecked === 2 && r.summary.targetFlagged === 1 && r.summary.targetTop, 'the live target check runs once and counts the combo — ' + JSON.stringify(r.summary));
ok(/Live check "paracetamol": 1 of 2/.test(r.verdict) && /including the first one/.test(r.verdict) && /Lemsip/.test(r.verdict), 'the verdict says what the live check found — ' + r.verdict);
asked = [];
r = await exp.run({ env, q: 'paracetamol', live: live2, probe: '', target: 'paracetamol' });
ok(r.ok && asked.length === 1 && r.summary.target === null, 'no second search when the trial search is already the target');
let n = 0;
r = await exp.run({ env, q: 'kettle', live: async () => { if (n++) throw new Error('down'); return { products: [{ name: 'Kettle', price: 20 }] }; }, probe: '', target: 'hot water bottle' });
ok(r.ok && r.summary.target === null, 'a failing live target check never fails the trial');
r = await exp.run({ env, q: 'kettle', live: live2, probe: '', at: new Date('2026-12-17T07:17:00Z') });
ok(TARGETS.includes(r.summary.target), 'without a target given, the hour picks one of the targets — ' + r.summary.target);
// What the shopper sees in the first 8: look-alikes now versus after moving them down.
const many = [{ name: 'Electric Heat Pad' }, { name: 'Fashy Hot Water Bottle' }, { name: 'USB Heated Hot Water Bottle' }, { name: 'Hot Water Bottle Cover', accessory: true },
  ...Array.from({ length: 7 }, (_, i) => ({ name: 'Classic Hot Water Bottle ' + i })), { name: 'Rechargeable Hot Water Bottle' }];
let sh = topShift(many, HWB);
ok(sh.before === 2 && sh.after === 0, 'counts look-alikes in the first 8 now and after moving them down — ' + JSON.stringify(sh));
sh = topShift([{ name: 'Electric Heat Pad' }, { name: 'Wheat Bag Heat Pack' }, { name: 'Fashy Hot Water Bottle' }], HWB);
ok(sh.before === 2 && sh.after === 2, 'with too few real ones, look-alikes still show (moved down, never removed) — ' + JSON.stringify(sh));
ok(topShift([], HWB).before === 0 && topShift(null, HWB).after === 0, 'no results: nothing to count');
r = await exp.run({ env, q: 'kettle', live: async path => /hot/.test(path) ? { products: many } : { products: [{ name: 'Kettle', price: 20 }] }, probe: '', target: 'hot water bottle' });
ok(r.summary.targetTop8Before === 2 && r.summary.targetTop8After === 0 && /first 8 results: 2 look-alikes now, 0 after/.test(r.verdict), 'the trial reports the first-8 change — ' + r.verdict);
// A "found none" target check names the first results, so it can be checked by eye.
const para = [{ name: 'Paracetamol 500mg Tablets 16 pack', price: 0.79 }, { name: 'Panadol Advance', price: 2.5 }, { name: 'Paracetamol caplets', price: 0 }, { name: 'Hedex', price: 3 }, { name: 'Fifth one', price: 1 }];
r = await exp.run({ env, q: 'kettle', live: async path => /paracetamol/.test(path) ? { products: para } : { products: [{ name: 'Kettle', price: 20 }] }, probe: '', target: 'paracetamol' });
ok(r.summary.targetFlagged === 0 && /Paracetamol 500mg Tablets 16 pack \(£0\.79\)/.test(r.summary.targetFirst) && /Hedex/.test(r.summary.targetFirst) && !/Fifth/.test(r.summary.targetFirst), 'names the first 4 target results — ' + r.summary.targetFirst);
ok(/First results: Paracetamol 500mg/.test(r.verdict) && /Paracetamol caplets \(\?\)/.test(r.verdict), 'the verdict shows them, with ? for an unknown price — ' + r.verdict);
ok(firstNames([]) === '' && firstNames(null) === '', 'no results: no names');
// 17 Dec (11:40): positions, so a short list (the 11:17 paracetamol check had 7 results) still shows the change.
const seven = [{ name: 'Paracetamol 500mg 32 Caplets', price: 3.95 }, { name: 'Anadin Paracetamol 500mg', price: 8.89 }, { name: 'Paracetamol 16 Tablets', price: 6.99 },
  { name: 'Numark Paracetamol 500mg', price: 7.69 }, { name: 'Anadin Extra Aspirin Paracetamol 16', price: 3.6 }, { name: 'Boots Paracetamol', price: 1 }, { name: 'Phone stand', price: 2, accessory: true }];
const mv = moves(seven, ['paracetamol']);
ok(mv.length === 1 && mv[0].from === 5 && mv[0].to === 6 && mv[0].of === 7, 'a look-alike moves below the real things, above the accessories — ' + JSON.stringify(mv));
ok(movesText(mv) === 'Anadin Extra Aspirin Paracetamol 16: 5th -> 6th of 7', 'plain position text — ' + movesText(mv));
ok(movesText(moves([{ name: 'Electric Hot Water Bottle' }, ...Array.from({ length: 11 }, (_, i) => ({ name: 'Fashy Hot Water Bottle ' + i }))], HWB)) === 'Electric Hot Water Bottle: 1st -> 12th of 12', 'ordinals: 1st and 12th');
ok(moves([], HWB).length === 0 && movesText(null) === '', 'nothing to move: empty');
r = await exp.run({ env, q: 'kettle', live: async path => /paracetamol/.test(path) ? { products: seven } : { products: [{ name: 'Kettle', price: 20 }] }, probe: '', target: 'paracetamol' });
ok(/Where they would move: Anadin Extra Aspirin Paracetamol 16: 5th -> 6th of 7\./.test(r.verdict) && r.summary.targetMoves === movesText(mv), 'the trial reports where look-alikes would move — ' + r.verdict);
// 17 Dec (12:40): look-alikes the live engine already moved down are named, so "0 found" can be told apart from "already handled".
const handled = [{ name: 'Fashy Hot Water Bottle', price: 12 }, { name: 'Rechargeable Electric Hot Water Bottle', price: 16.95, accessory: true }, { name: 'Knitted Cover', price: 5, accessory: true }];
r = await exp.run({ env, q: 'kettle', live: async path => /hot/.test(path) ? { products: handled } : { products: [{ name: 'Kettle', price: 20 }] }, probe: '', target: 'hot water bottle' });
ok(r.summary.targetFlagged === 0 && r.summary.targetHandled === 1 && /Rechargeable Electric Hot Water Bottle \(rechargeable, £16\.95\)/.test(r.summary.targetHandledNames), 'names look-alikes the live engine already moved down — ' + r.summary.targetHandledNames);
ok(/already moves down 1 look-alike itself: Rechargeable Electric/.test(r.verdict), 'the verdict says so — ' + r.verdict);
r = await exp.run({ env, q: 'kettle', live: async path => /paracetamol/.test(path) ? { products: seven } : { products: [{ name: 'Kettle', price: 20 }] }, probe: '', target: 'paracetamol' });
ok(r.summary.targetHandled === 0 && r.summary.targetHandledNames === '' && !/already moves down/.test(r.verdict), 'an accessory that is not a look-alike is not counted');
// 17 Dec (15:40): (d) a different thing that only shares words with "hot water bottle" (the 14:17 check's thermostat and ink bottle)
ok(variantOf('tado° Wireless Smart Thermostat with Hot Water Control Starter Kit V3+', HWB) === 'other thing', 'a thermostat with hot water control is not a hot water bottle');
ok(variantOf('Epson C13T00R440/106 Ink bottle yellow 70ml', HWB) === 'other thing', 'an ink bottle is not a hot water bottle');
ok(variantOf('Large 2L Leak Proof Hot Water Bottle Rubber', HWB) === null, 'a real hot water bottle stays');
ok(variantOf('Hot-Water Bottles Twin Pack', HWB) === null && variantOf('Hotwater Bottle 2L', HWB) === null, 'hyphen, run-together and plural spellings stay');
ok(variantOf('Lavender Wheat Bag Microwavable', HWB) === 'wheat bag', 'a stand-in is still named as a stand-in');
ok(variantOf('Chilly\'s Water Bottle 500ml', ['water', 'bottle']) === null, 'a "water bottle" search is untouched by this rule');
ok(variantOf('Smart Thermostat Hot Water Control', ['thermostat']) === null, 'other searches are untouched');
// 17 Dec (23:40): with 8 results or fewer the first-8 count can't change, so it is left out; when a look-alike was first,
// the verdict names what a shopper would see first instead (the 17:17 to 23:17 "paracetamol" checks: Anadin Extra 1st -> 6th of 6).
const six = [{ name: 'Anadin Extra Pain Relief Tablets 16s Aspirin Paracetamol 16', price: 3.48 }, { name: 'Anadin Paracetamol 500mg 12 Tablets x2', price: 8.89 },
  { name: 'Paracetamol 500mg 16 Tablets X 2', price: 6.99 }, { name: 'Numark Paracetamol 500mg', price: 7.69 }, { name: 'Paracetamol Caplets 96', price: 7.58 }, { name: 'Boots Paracetamol', price: 1 }];
ok(firstAfter(six, ['paracetamol']) === 'Anadin Paracetamol 500mg 12 Tablets x2 (£8.89)', 'names the first real result after moving down — ' + firstAfter(six, ['paracetamol']));
ok(firstAfter([], ['paracetamol']) === '' && firstAfter(null, HWB) === '' && firstAfter([{ name: 'Electric Heat Pad' }], HWB) === '', 'no real result: empty');
r = await exp.run({ env, q: 'kettle', live: async path => /paracetamol/.test(path) ? { products: six } : { products: [{ name: 'Kettle', price: 20 }] }, probe: '', target: 'paracetamol' });
ok(!/first 8 results/.test(r.verdict), 'a list of 6 gets no first-8 count — ' + r.verdict);
ok(/A shopper would see first instead: Anadin Paracetamol 500mg 12 Tablets x2 \(£8\.89\)\./.test(r.verdict) && /^Anadin Paracetamol/.test(r.summary.targetFirstAfter), 'the verdict names the new first result — ' + r.verdict);
r = await exp.run({ env, q: 'kettle', live: async path => /paracetamol/.test(path) ? { products: seven } : { products: [{ name: 'Kettle', price: 20 }] }, probe: '', target: 'paracetamol' });
ok(!/A shopper would see first instead/.test(r.verdict), 'when the first result was already real, no new-first line — ' + r.verdict);
// 22 Dec (03:40): the 03:17 "trainers" trial's Vefra Direct results included a resistance band called a "Resistance Trainer".
const TR = ['trainers'];
ok(variantOf('Fitness Mad Safety Resistance Trainer Medium - Blue', TR) === 'other thing', 'a resistance trainer is not trainers');
ok(variantOf('Mini Pedal Trainer for Arms and Legs', TR) === 'other thing' && variantOf('Kids Potty Trainer Seat', TR) === 'other thing' && variantOf('Turbo Trainer for Road Bike', TR) === 'other thing', 'pedal, potty and turbo trainers are other things');
ok(variantOf('New Balance 574 Trainers', TR) === null && variantOf('Nike Air Max Cross Trainers', TR) === null && variantOf('Adidas Samba Core Black Trainers', TR) === null, 'real shoes stay, even with balance, cross or core in the name');
ok(variantOf('Mens Running Trainers UK Size 9', TR) === null && variantOf('Kids Light Up Trainers', TR) === null, 'ordinary trainers stay');
ok(variantOf('Resistance Trainer Shoes Weighted', TR) === null, 'a name that says shoes stays');
ok(variantOf('Fitness Mad Safety Resistance Trainer Medium - Blue', ['resistance', 'trainer']) === null, 'someone who searched "resistance trainer" gets it');
ok(variantOf('Mini Pedal Exercise Trainer', ['kettle']) === null, 'other searches are untouched');
ok(PROBES.length >= 6 && PROBES.every(x => typeof x === 'string' && x), 'there is a list of probe searches');
// 29 Dec (10:50 sprint): "monitor" has two meanings. The 08:17 "monitor" probe that day flagged the Gemini studio speakers
// (£67.00) sitting unmoved among displays; the 21:35 R&D check of 23 Dec found all 15 tracked "monitor speaker(s)" names
// are sound gear, none a computer screen.
const MON = ['monitor'];
ok(variantOf('Gemini Sound SMX-3BT 100W Bluetooth Studio Monitor Speakers', MON) === 'studio speaker', 'studio monitor speakers are not a display (08:17 probe, 29 Dec)');
ok(variantOf('JBL 305P MKIII 5" Powered Studio Monitor Speaker', MON) === 'studio speaker' && variantOf('Carlsbro EDA50B Wedge Drum Monitor Speaker', MON) === 'studio speaker', 'powered and wedge monitor speakers are caught too');
ok(variantOf('LG 27" UltraGear Gaming Monitor 144Hz', MON) === null && variantOf('Dell P2422H 24 Inch FHD Monitor', MON) === null, 'real displays stay');
ok(variantOf('Gemini Sound SMX-3BT 100W Bluetooth Studio Monitor Speakers', ['studio', 'monitor']) === null && variantOf('JBL 305P MKIII 5" Powered Studio Monitor Speaker', ['monitor', 'speaker']) === null, 'someone who typed an audio word gets them as the real thing');
ok(variantOf('BT Baby Monitor with Speaker and Night Light', MON) === null, 'a baby monitor "with speaker" never runs the two words together, so it stays');
ok(variantOf('Bluetooth Speaker Portable', ['speaker']) === null, 'a plain speaker search is untouched');
// 24 Dec (00:40): things made for an animal, for a search that names no animal
ok(variantOf('Keratex Hoof Moisturiser', ['moisturiser']) === 'for animals', 'a hoof moisturiser is not a moisturiser for people');
ok(variantOf('Oakwood Gentle Oatmeal & Aloe Vera Dog Shampoo', ['shampoo']) === 'for animals', 'a dog shampoo is moved down for "shampoo"');
ok(variantOf('Smart Grooming Lavender Shampoo for Horses', ['shampoo']) === 'for animals', '"for horses" counts');
ok(variantOf('Global Herbs Canine Luscious Coat Shampoo', ['shampoo']) === 'for animals', 'canine counts');
ok(variantOf('Mackey Buddy Fleece Dog Coat', ['coat']) === 'for animals', 'a dog coat is not a coat');
ok(variantOf('Oakwood Gentle Oatmeal & Aloe Vera Dog Shampoo', ['dog', 'shampoo']) === null, 'searched "dog shampoo": dog shampoo is the thing');
ok(variantOf('Keratex Hoof Moisturiser', ['hoof', 'moisturiser']) === null, 'searched "hoof moisturiser": left alone');
ok(variantOf('Freejump Technical Riding Socks for Horse Riders', ['socks']) === null, 'riding socks are for people');
ok(variantOf('Dog Decorated Mug 340ml', ['mug']) === null, 'a mug with a dog on it is still a mug');
ok(variantOf('Ulster Weavers Christmas Cats Tea Towel', ['towel']) === null, 'a tea towel with cats on it is still a towel');
ok(variantOf('Children\'s Horse Logo Bath Towel', ['towel']) === null, 'a horse logo towel is for people');
ok(variantOf('Aarke PET Water Bottle', ['water', 'bottle']) === null, 'PET in capitals is the plastic, not a pet');
ok(variantOf('Mikasa Tipperleyhill 380ml Fine China Mug, Puppy', ['mug']) === null, 'a puppy pattern name after the product is left alone');
ok(variantOf('Catrice Cosmetics Skin Like Tinted Moisturiser SPF30 28ml', ['moisturiser']) === null, 'Catrice is a brand, not a cat');
ok(variantOf('CAT6 Ethernet Cable 5m', ['ethernet', 'cable']) === null, 'CAT6 cable is not for cats');
ok(PROBES.includes('moisturiser'), 'the hoof-cream fix is re-checked by a probe');
ok(EXPERIMENTS['variant-not-item'] === exp, 'the lab lists the experiment');
console.log(`${pass} passed, ${fail} failed`); if (fail) process.exit(1);
