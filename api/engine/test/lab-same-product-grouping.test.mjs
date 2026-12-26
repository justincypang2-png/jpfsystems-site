// Tests for the Sandbox's "one product, every shop" grouping (same-product-grouping): identical items group by barcode
// only, never by name. Evidence for the rules: the 26 Dec read of tracked_products (1,776 in-stock rows with a barcode;
// the Canon PIXMA PRO-200S at £367.99/onlinepaper and £459.95/permajet; seller codes like "CLE5026" saved as barcodes).
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
import exp, { gtinKey, offerOf, buildGroups, PROBES, probeOrder } from '../../lab/experiments/same-product-grouping.js';
import { EXPERIMENTS } from '../../lab/experiments/index.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } };

// (a) what counts as a barcode
ok(gtinKey('5055150290073') === '05055150290073', 'a real EAN-13 (PermaAIR spray, 26 Dec read) is valid and comes back 14 digits');
ok(gtinKey('05055150290073') === '05055150290073', 'its 14-digit form is the same barcode');
ok(gtinKey('4549292240047') === '04549292240047', 'the Canon PIXMA PRO-200S barcode is valid');
ok(gtinKey('96385074') === '00000096385074', 'an 8-digit EAN with a good check digit counts');
ok(gtinKey('036000291452') === '00036000291452', 'a 12-digit UPC with a good check digit counts');
ok(gtinKey('5055150290074') === null, 'a wrong check digit is refused');
ok(gtinKey('CLE5026') === null, 'a seller code saved as a barcode ("CLE5026", 26 Dec read) is refused');
ok(gtinKey('00000000000000') === null && gtinKey('1111111111111') === null, 'all-zero and all-same-digit test values are refused');
ok(gtinKey('505515029') === null, 'a 9-digit number is no GTIN length');
ok(gtinKey('') === null && gtinKey(null) === null && gtinKey(undefined) === null, 'empty is no barcode');
ok(gtinKey(' 5055150290073 ') === '05055150290073' && gtinKey('5055150-290073') === '05055150290073', 'stray spaces and hyphens are forgiven');

// (b) an offer from a tracked row
const monday = new Date('2026-12-21T09:00:00Z'); // a Monday morning, so next_day arrives Tuesday
let o = offerOf({ shop: 'ws', shop_name: 'Warm Shop', name: 'Canvas Stapling Gun', price: 46.96, url: 'https://ws.test/p/1', delivery: 'next_day', cutoff: '14:00', fee: '£3.95' }, monday);
ok(o.total === 50.91 && o.feeKnown && o.arrives === '2026-12-22' && o.arrivesLabel === 'Tue 22 Dec', 'price plus delivery and an arrival day — ' + JSON.stringify(o));
o = offerOf({ shop: 'ws', shop_name: 'Warm Shop', name: 'Gun', price: 46.96, url: 'u', delivery: '', cutoff: '', fee: '' }, monday);
ok(o.arrives === null && /not known/.test(o.arrivesLabel), 'a shop with no known delivery says so');
o = offerOf({ shop: 'lakeland', shop_name: 'Lakeland', name: 'Kettle', price: 20.83, url: 'u', delivery: 'next_day', cutoff: '', fee: '£2.99' }, monday);
ok(o.price === 25 && o.vatAdded && /probably/.test(o.arrivesLabel), 'the VAT fix and the "probably" of a guessed cut-off carry over from the own engine');
ok(offerOf({ shop: 'ws', shop_name: 'W', name: 'X', price: 0, url: 'u' }, monday) === null, 'no price, no offer');

// (c) grouping: barcode only, never names
const item = (shopId, url, name, total) => ({ shopId, shop: shopId, url, name, price: total, total, feeKnown: true, arrives: null, arrivesLabel: 'Delivery time not known' });
const keyed = new Map([
  ['a|u1', { gtin: '5055150290073', variants: 1 }],
  ['b|u2', { gtin: '05055150290073', variants: 1 }],
  ['c|u3', { gtin: 'CLE5026', variants: 1 }],
  ['d|u4', { gtin: '5055150290073', variants: 3 }],
]);
let g = buildGroups([item('a', 'u1', 'PermaAIR Spray', 13.96), item('b', 'u2', 'PermaAIR Anti-Dust Spray', 17.91), item('c', 'u3', 'Paper', 9), item('d', 'u4', 'Spray multi', 5)], keyed, []);
ok(g.withBarcode === 2 && g.shown.length === 1 && g.shown[0].offers.length === 2, '13- and 14-digit forms of one barcode group; a seller code and a several-options product never do');
ok(g.shown[0].offers[0].shopId === 'a' && g.shown[0].saving === 3.95, 'offers sort cheapest first and the saving is the spread — ' + JSON.stringify(g.shown[0].offers.map(x => x.total)));
g = buildGroups([item('a', 'u1', 'Spray', 13.96)], new Map([['a|u1', { gtin: '5055150290073', variants: 1 }]]),
  [{ key: '05055150290073', offer: item('e', 'u9', 'PermaAIR™ Anti-Dust Spray', 15.5) }, { key: '05055150290073', offer: item('a', 'u1', 'Spray', 13.96) }]);
ok(g.shown.length === 1 && g.shown[0].offers.length === 2 && g.shown[0].offers.some(x => x.shopId === 'e'), 'another tracked shop joins the group; the result itself is not doubled');
g = buildGroups([item('a', 'u1', 'Hot Water Bottle 2L', 9.99), item('b', 'u2', 'Hot Water Bottle 2L', 11.99)], new Map(), []);
ok(g.withBarcode === 0 && g.shown.length === 0, 'two identical NAMES without barcodes never group (barcode only, sprint rule 26 Dec)');
ok(buildGroups([], new Map(), []).shown.length === 0, 'no results: no groups');

// (d) the whole run against a small database
const db = new DatabaseSync(':memory:');
for (const s of readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(x => x.trim()).filter(Boolean)) db.exec(s);
const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); } }; } };
const at = d => new Date(Date.now() - d * 864e5).toISOString();
db.prepare("INSERT INTO shop_routes (id, name, site, delivery, cutoff, fee) VALUES ('pj', 'PermaJet', 'https://pj.test', 'next_day', '14:00', '£4.95')").run();
db.prepare("INSERT INTO shop_routes (id, name, site, delivery, cutoff, fee) VALUES ('op', 'On Line Paper', 'https://op.test', 'next_day', '15:00', '£5.94')").run();
const add = (id, shop, name, price, gtin, variants = 1) => db.prepare('INSERT INTO tracked_products (id, shop, name, price, stock, url, gtin, variants, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .run(id, shop, name, price, 'in', `https://${shop}.test/p/${id}`, gtin, variants, at(5), at(0));
add('pj:1', 'pj', 'Canvas Stapling Gun', 46.96, '5055150292008');
add('op:1', 'op', 'Canvas Stapling Gun', 46.96, '5055150292008');
add('pj:2', 'pj', 'Canvas Staples Pack', 13.96, 'CLE5026');
add('op:2', 'op', 'Canvas Staples Pack', 13.96, 'CLE5026');
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'pj', 'shopify', 'ok', 2)").run(at(0));
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'op', 'shopify', 'ok', 2)").run(at(0));
const env = { DB: D1 };
let r = await exp.run({ env, q: 'stapling gun', probe: '', now: monday });
ok(r.ok && r.summary.groups === 1 && r.summary.withBarcode >= 1, 'the two shops\' identical staplers group by barcode — ' + JSON.stringify(r.summary));
ok(r.items.length === 2 && r.items[0].total <= r.items[1].total && r.items[0].gtin === '05055150292008', 'the group lists both shops\' offers, cheapest first');
ok(/same product at several shops/.test(r.verdict) && /PermaJet £51\.91/.test(r.verdict) && /On Line Paper £52\.90/.test(r.verdict), 'the verdict shows each shop\'s all-in total — ' + r.verdict);
r = await exp.run({ env, q: 'staples pack', probe: '', now: monday });
ok(r.ok && r.summary.groups === 0 && r.summary.withBarcode === 0 && /seller codes like "CLE5026"/.test(r.verdict), 'seller codes never group, and the verdict says why — ' + r.verdict);
r = await exp.run({ env, q: 'stapling gun', probe: 'staples pack', now: monday });
ok(r.summary.probe === 'staples pack' && r.summary.probeGroups === 0, 'a probe runs and reports, and its finding nothing never fails the trial');
r = await exp.run({ env, q: '', probe: '' });
ok(!r.ok, 'an empty search fails cleanly like the own engine');
ok(PROBES.length >= 4 && probeOrder(7).length === 3 && probeOrder(7).every(p => PROBES.includes(p)), 'there are probe searches, three tried per hour');
ok(EXPERIMENTS['same-product-grouping'] === exp, 'the lab lists the experiment');
console.log(`${pass} passed, ${fail} failed`); if (fail) process.exit(1);
