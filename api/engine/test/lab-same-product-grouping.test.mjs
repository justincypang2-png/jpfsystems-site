// Tests for the Sandbox's "one product, every shop" grouping (same-product-grouping): identical items group by barcode
// only, never by name. Evidence for the rules: the 26 Dec read of tracked_products (1,776 in-stock rows with a barcode;
// the Canon PIXMA PRO-200S at £367.99/onlinepaper and £459.95/permajet; seller codes like "CLE5026" saved as barcodes).
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
import exp, { gtinKey, offerOf, feedOfferOf, ebayGroupOffer, rawForms, buildGroups, PROBES, probeOrder, probeBlock, headlineOf, uncutName, oneBrand, groupNames, sameName, ftsMatch, dropMisfiled, dropOddPrice, sisterNote, groupLine, SISTER_SHOPS, oneListingPerSeller } from '../../lab/experiments/same-product-grouping.js';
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
// 29 Dec 2026: 23,106 of the 86,933 feed barcodes were "012345678912" — GS1's sample number, check digit valid, written by
// IT-Supplies wherever it has no real EAN, shared by a £37 DECT charger and a £113 Mitel phone among thousands. Grouping by
// it would show different products as one, and reading its 23,106 same-barcode rows cut off every trial from 07:17 to 08:17.
ok(gtinKey('012345678912') === null, 'the GS1 sample number a feed writes where it has no EAN (23,106 rows, 29 Dec) is refused');
ok(gtinKey('1234567890128') === null, 'the 13-digit form of the GS1 sample sequence is refused too');
ok(gtinKey('0000000000024') === null, 'the test shop\'s "0000000000024" (under 6 significant digits) is refused');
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

// (b2) an offer from a feeds row, and the raw barcode forms a feed may have saved
ok(rawForms('05055150290073').join(' ') === '5055150290073 05055150290073', 'a key matches its 13- and 14-digit written forms');
ok(rawForms('00036000291452').join(' ') === '036000291452 0036000291452 00036000291452', 'a UPC key matches 12-, 13- and 14-digit forms');
ok(rawForms('04549292240047').length === 2, 'a key with one leading zero never matches an 8- or 12-digit form');
let fo = feedOfferOf({ shop: 'Crafty Feeds', name: 'Canvas Stapling Gun 71 Series', price: 44, url: 'https://cf.test/p/1', dfee: '£3.99 delivery', speed: 'tomorrow' });
ok(fo.total === 47.99 && fo.feeKnown && fo.arrivesLabel === 'probably tomorrow' && fo.shopId === 'feed:Crafty Feeds', 'a feed offer adds its stated delivery charge and only promises "probably" — ' + JSON.stringify(fo));
fo = feedOfferOf({ shop: 'S', name: 'X', price: 10, url: 'u', dfee: 'Free delivery', speed: 'today' });
ok(fo.total === 10 && fo.feeKnown && fo.arrivesLabel === 'probably today', 'free delivery counts as a known £0 charge');
fo = feedOfferOf({ shop: 'S', name: 'X', price: 10, url: 'u', dfee: 'Free over £30', speed: 'later' });
ok(fo.total === 10 && !fo.feeKnown && fo.arrivesLabel === 'Delivery time not known', 'an under-threshold free-over charge is honestly "plus delivery", and a "later" feed promises no day');
ok(feedOfferOf({ shop: 'S', name: 'X', price: 0, url: 'u', dfee: '', speed: 'today' }) === null, 'no price, no feed offer');

// (b3) an offer from an eBay listing found by barcode (the Browse API gtin search): new, GB, GBP, with stated postage only
const ebItem = { conditionId: '1000', title: 'Canvas Stapling Gun 71 Series', itemId: 'v1|123|0', seller: { username: 'artsuppliesuk' },
  itemLocation: { country: 'GB' }, price: { value: '42.50', currency: 'GBP' },
  shippingOptions: [{ shippingCost: { value: '3.49', currency: 'GBP' }, maxEstimatedDeliveryDate: '2026-12-29T12:00:00Z' }],
  itemWebUrl: 'https://www.ebay.co.uk/itm/123' };
let eo = ebayGroupOffer(ebItem);
ok(eo && eo.total === 45.99 && eo.feeKnown && eo.shop === 'eBay (artsuppliesuk)' && eo.shopId === 'ebay:artsuppliesuk'
  && eo.arrives === '2026-12-29' && eo.arrivesLabel === 'eBay estimates Tue 29 Dec', 'a new GB listing becomes an all-in offer with eBay\'s own day estimate — ' + JSON.stringify(eo));
ok(ebayGroupOffer({ ...ebItem, conditionId: '3000' }) === null, 'a used listing is a different offer and never joins a group');
ok(ebayGroupOffer({ ...ebItem, itemLocation: { country: 'DE' } }) === null, 'a listing abroad never joins (its total would need an import guess)');
ok(ebayGroupOffer({ ...ebItem, shippingOptions: [] }) === null, 'no stated postage, no honest total, no offer');
ok(ebayGroupOffer({ ...ebItem, price: { value: '42.50', currency: 'EUR' } }) === null, 'another currency never joins');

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
// 29 Dec: furniture123 puts one barcode on a single stool (£129.97) and its "Set of 4" (£519.88). A shop that reuses a
// barcode across its own pages can't say which product it is, so its offers under that barcode leave the group.
const stoolKey = new Map([['f|s1', { gtin: '5056793140220', variants: 1 }], ['f|s4', { gtin: '5056793140220', variants: 1 }]]);
g = buildGroups([item('f', 's1', 'Curved Sage Green Velvet Bar Stool', 129.97), item('f', 's4', 'Set of 4 Curved Sage Green Velvet Bar Stools', 519.88)], stoolKey, []);
ok(g.shown.length === 0 && g.shopReused === 2, 'a single stool and its set of 4 under one shop barcode are never shown as one product');
g = buildGroups([item('f', 's1', 'Bar Stool', 129.97), item('f', 's4', 'Set of 4 Bar Stools', 519.88)], stoolKey,
  [{ key: '05056793140220', offer: item('h', 'x1', 'Bar Stool', 120) }, { key: '05056793140220', offer: item('k', 'y1', 'Bar Stool', 125) }]);
ok(g.shown.length === 1 && g.shown[0].offers.length === 2 && !g.shown[0].offers.some(o => o.shopId === 'f') && g.shopReused === 2, 'other shops with one page each still group; only the reusing shop leaves');
g = buildGroups([item('a', 'u1', 'Spray', 13.96)], new Map([['a|u1', { gtin: '5055150290073', variants: 1 }]]),
  [{ key: '05055150290073', offer: { ...item('ebay:s1', 'e1', 'Spray', 12), from: 'ebay' }, from: 'ebay' }, { key: '05055150290073', offer: item('ebay:s1', 'e2', 'Spray', 12.5), from: 'ebay' }]);
ok(g.shopReused === 0 && g.shown.length === 1, 'an eBay seller with two listings is not judged by the shop rule — ' + JSON.stringify(g.shown.map(x => x.offers.length)));

// (c2) the headline name comes from a shop, never an eBay seller title, and name clashes are reported (06:17 trial,
// 27 Dec: GTIN 619659155414 headlined "Genuine SanDisk Ultra 32GB…" from its cheapest offer, an eBay listing, while
// Online Paper and the IT-Supplies feed both sell that barcode as the EXTREME PRO 32GB).
const clashGroup = { gtin: '00619659155414', saving: 21.06, offers: [
  { shopId: 'ebay:crocus48', shop: 'eBay (crocus48)', name: 'Genuine SanDisk Ultra 32GB microSDHC', total: 20.15, from: 'ebay' },
  { shopId: 'onlinepaper', shop: 'Online Paper', name: 'SanDisk EXTREME PRO MicroSDXC SD Card 100MB/s 32GB', total: 34.39, from: 'result' },
] };
ok(headlineOf(clashGroup) === 'SanDisk EXTREME PRO MicroSDXC SD Card 100MB/s 32GB', 'the shop\'s own name headlines, not the cheaper eBay seller\'s title');
ok(groupNames(clashGroup).length === 2 && groupNames(clashGroup)[0] === headlineOf(clashGroup), 'a group whose sources disagree reports both names, the shop\'s first');

// (c2b) a headline cut off mid-word is finished by the group's own evidence (07:18 "phone charger" trial, 31 Dec:
// the IT-Supplies feed's "Belkin WCA008MY1MWH-B5 mobile device charger Mobile phone. Tablet Whit" headlined the best
// group while its eBay offers named the colour "White" in full).
const belkinCut = 'Belkin WCA008MY1MWH-B5 mobile device charger Mobile phone. Tablet Whit';
const belkinGroup = { gtin: 'x', offers: [
  { shopId: 'ebay:youritdelivered', name: 'Belkin BoostCharge 25W USB-C Wall Charger White WCA008MY1MWH-B5', total: 42.55, from: 'ebay' },
  { shopId: 'feed:IT-Supplies (UK)', name: belkinCut, total: 45.18, from: 'feed' },
] };
ok(headlineOf(belkinGroup) === 'Belkin WCA008MY1MWH-B5 mobile device charger Mobile phone. Tablet…', 'a cut last word another offer continues is dropped and an ellipsis says the name goes on — ' + headlineOf(belkinGroup));
ok(groupNames(belkinGroup)[0] === headlineOf(belkinGroup), 'groupNames leads with the finished headline');
ok(uncutName('Twin Pack of AA Batteries Long Life Alkaline for Remotes and Clocks Pack', ['AA Batteries Twin Pack Long Life Packaging Free']) === 'Twin Pack of AA Batteries Long Life Alkaline for Remotes and Clocks Pack', 'a last word some offer uses whole is a real word, left exactly as it is');
ok(uncutName(belkinCut, []) === belkinCut, 'with no other offer there is no evidence, so nothing changes');
ok(uncutName(belkinCut, ['Belkin charger, boxed']) === belkinCut, 'no offer continuing the word is no evidence either');
ok(uncutName('Short Name Whit', ['White Thing']) === 'Short Name Whit', 'short names are never in the cut zone, so they are left alone');
ok(uncutName('SanDisk Extreme Pro MicroSDXC UHS-I Memory Card for 4K Video Cameras XL', ['SanDisk Extreme Pro XLR adapter']) === 'SanDisk Extreme Pro MicroSDXC UHS-I Memory Card for 4K Video Cameras XL', 'a model word (XL) at the end is a real word, never a fragment');
ok(groupNames({ gtin: 'x', offers: [{ shopId: 'a', name: 'Same Gun', from: 'result' }, { shopId: 'b', name: 'Same Gun', from: 'tracked' }] }).length === 1, 'identical names are no clash');
ok(groupNames({ gtin: 'x', offers: [{ shopId: 'a', name: 'PermaAIR™ Anti-Dust Spray (400ml)', from: 'result' }, { shopId: 'b', name: 'PermaAIR™ Anti-Dust Spray', from: 'tracked' }] }).length === 1, 'a name that only adds a size to the other is no clash (09:17 trial, 27 Dec)');
ok(groupNames({ gtin: 'x', offers: [{ shopId: 'a', name: 'SanDisk Ultra 64GB', from: 'result' }, { shopId: 'b', name: 'SanDisk', from: 'tracked' }] }).length === 2, 'a one-word name never hides a clash');
ok(!sameName('SanDisk Ultra 32GB microSD', 'SanDisk Extreme Pro 32GB microSD'), 'different models still clash');
ok(!sameName('Canvas Stapling Gun 71 Series', 'Canvas Stapling Gun'), 'extra words that may name a model ("71 Series") still clash');
ok(sameName('Kettle Descaler Tablets 6 Pack', 'Kettle Descaler Tablets'), 'a pack count alone is no clash');
ok(sameName('Roller, Foam and Tray Kit', 'Roller (6"), Foams & Tray Print Varnishing Kit'), 'a fuller description of the same kit is no clash (11:17 trial, 27 Dec)');
ok(!sameName('Canvas Stapling Gun', 'Canvas Stapling Gun Pro Series'), 'model words added in a reworded name still clash');
ok(!sameName('Air Fryer Basket Large', 'Air Fryer Basket Large Dual Zone Digital Window Black'), 'more than 4 added words still clash');
ok(!sameName('Roller Foam Tray Kit', 'Roller Foam Tray Kit X200'), 'an added code with digits still clashes');
ok(!sameName('Roller Foam Tray', 'Roller Sponge Tray Print Kit'), 'a missing word still clashes');
ok(sameName('SanDisk EXTREME PRO MicroSDXC SD Card 100MB/s 32GB', 'SanDisk Extreme Pro 32 GB MicroSDHC UHS-I Class 10'), 'the same card in two shops\' spec wording is no clash (18:17 trial, 27 Dec)');
ok(!sameName('SanDisk Extreme Pro 32GB microSDHC', 'SanDisk Extreme Pro 64GB microSDXC'), 'same model, different size still clashes');
ok(!sameName('SanDisk Extreme Pro 32GB microSDHC Card', 'SanDisk Extreme Pro 32GB SDHC Card'), 'micro vs full-size SD card still clashes');
ok(!sameName('SanDisk Ultra 32GB microSDHC Class 10', 'SanDisk Extreme 32GB microSDHC UHS-I'), 'different model words still clash');
ok(!sameName('Samsung EVO 32GB microSD A1', 'Samsung EVO 32GB microSD A2 Card'), 'a code one name lacks (A1 vs A2) still clashes');
// 27 Dec (19:51 sprint run): the 10:17 "phone charger" trial flagged the PRO-1100's two shop names as a misfiling on
// every imageprograf probe, but A2 is the printer's paper size — an extra paper-size word alone is no clash.
ok(sameName('Canon imagePROGRAF PRO-1100 A2 Printer', 'Canon imagePROGRAF PRO-1100 Printer'), 'an extra paper size (A2) alone is no clash (10:17 trial, 27 Dec)');
ok(!sameName('Canon imagePROGRAF PRO-1100 A2 Printer', 'Canon imagePROGRAF PRO-1100 A3 Printer'), 'A2 vs A3 written in both names still clashes');
ok(sameName('Canon imagePROGRAF PRO-1100 A2 Printer', 'Canon imagePROGRAF PRO-1100 A2 photo printer Inkjet 2400 x 1200 DPI Wi'), 'a print resolution and a cut-off last word are no clash (13:17 trial, 28 Dec)');
ok(!sameName('Canon imagePROGRAF PRO-1000 A2 Printer', 'Canon imagePROGRAF PRO-1100 A2 photo printer Inkjet 2400 x 1200 DPI Wi'), 'a different model number still clashes after the resolution is ignored');
ok(!sameName('Canon PIXMA Printer Inkjet', 'Canon PIXMA Printer Inkjet 4800 x 1200 DPI with extra long wording here XL'), 'a model word at the end of a long name is not treated as cut off');
ok(!sameName('Epson EcoTank Printer', 'Epson EcoTank Printer Pro'), 'a short name ending in a model word still clashes');
ok(sameName('SanDisk Ultra USB flash drive 64 GB USB Type-A 3.2 Gen 1 (3.1 Gen 1) B', 'SanDisk Ultra USB 3.0 Pen Drive 130MB/s 64GB'), 'USB 3.0 and 3.2 Gen 1 wording of the same drive is no clash (20:17 trial, 27 Dec)');
ok(!sameName('SanDisk Ultra USB 2.0 Flash Drive 64GB', 'SanDisk Ultra USB 3.0 Flash Drive 64GB'), 'USB 2.0 vs 3.0 still clashes');
ok(!sameName('SanDisk Ultra USB 3.2 Gen 1 Flash Drive 64GB', 'SanDisk Ultra USB 3.2 Gen 2 Flash Drive 64GB'), 'Gen 1 vs Gen 2 still clashes');
ok(!sameName('SanDisk Ultra USB 3.0 Flash Drive 64GB', 'SanDisk Ultra USB 3.0 Flash Drive 128GB'), 'different USB drive sizes still clash');
ok(!sameName('SanDisk Ultra USB 3.0 Flash Drive 64GB', 'SanDisk Extreme Pro USB 3.0 Flash Drive 64GB'), 'different USB drive models still clash');
ok(!sameName('Kingston Canvas 32GB microSD', 'Lexar Canvas 32GB microSD Card'), 'a different brand still clashes');
ok(!sameName('Apple iPhone 14 128GB Black', 'Apple iPhone 15 128GB Black Phone'), 'different plain numbers in both names still clash');
// (c3) eBay seller wording alone is no clash; a different model word or size still is (14:17 trial, 27 Dec, probe "sandisk ultra").
const usbGroup = ebayName => ({ gtin: 'x', offers: [
  { shopId: 'feed:IT-Supplies (UK)', name: 'SanDisk Ultra USB flash drive 64 GB USB Type-A 3.2 Gen 1 (3.1 Gen 1) B', from: 'feed' },
  { shopId: 'ebay:a', name: ebayName, from: 'ebay' }] });
ok(groupNames(usbGroup('SanDisk Ultra 64GB USB 3.0 Flash Drive Memory Stick 130MB/s USB-A New Sealed')).length === 1, 'a padded eBay title for the same drive is no clash');
ok(groupNames(usbGroup('SanDisk Ultra 64GB USB 3.0 Flash Drive 130MB/s Black Password Protection')).length === 1, 'eBay extras like colour and features are no clash');
ok(groupNames(usbGroup('SanDisk Ultra 128GB USB 3.0 Flash Drive')).length === 2, 'an eBay title with a different size still clashes');
ok(groupNames(usbGroup('SanDisk Extreme 64GB USB 3.0 Flash Drive')).length === 2, 'an eBay title with a model word the shop lacks still clashes');
ok(groupNames({ gtin: 'x', offers: [{ shopId: 'ebay:a', name: 'SanDisk Ultra 64GB Stick', from: 'ebay' }, { shopId: 'ebay:b', name: 'Genuine SanDisk Flash Drive Black', from: 'ebay' }] }).length === 2, 'with no shop name, eBay titles are still compared word by word');
// (c3) an eBay title naming a different model line leaves the group (12:17 trial, 27 Dec: the "Ultra" listing at £20.15
// alone made the Extreme Pro group "£21.06 apart").
const kept = dropMisfiled([
  { shopId: 'ebay:crocus48', name: 'Genuine SanDisk Ultra 32GB microSDHC UHS-I with adapter, 120MB/s Speed', total: 20.15, from: 'ebay' },
  { shopId: 'ebay:r', name: 'SanDisk Extreme Pro 32 GB microSDHC Memory Card + SD Adapter', total: 33.27, from: 'ebay' },
  { shopId: 'ebay:z', name: 'SanDisk 32GB microSDHC card', total: 30, from: 'ebay' },
  { shopId: 'onlinepaper', name: 'SanDisk EXTREME PRO MicroSDXC SD Card 100MB/s 32GB', total: 34.39, from: 'result' },
  { shopId: 'feed:IT', name: 'SanDisk MicroSDHC Extreme Pro 32 GB - UHS-I Class 10', total: 41.21, from: 'feed' }]);
ok(kept.length === 4 && !kept.some(o => o.shopId === 'ebay:crocus48'), 'the eBay "Ultra" listing leaves an Extreme Pro group; matching and shortened eBay titles stay — ' + kept.map(o => o.shopId).join(','));
ok(dropMisfiled([{ shopId: 'a', name: 'SanDisk Ultra 64GB', from: 'result' }, { shopId: 'b', name: 'SanDisk Extreme 64GB', from: 'feed' }]).length === 2, 'shop-vs-shop clashes are never dropped, only flagged');
ok(dropMisfiled([{ shopId: 'ebay:a', name: 'X Pro', from: 'ebay' }, { shopId: 'ebay:b', name: 'X Ultra', from: 'ebay' }]).length === 2, 'with no shop name to trust, nothing is dropped');
g = buildGroups([item('a', 'u1', 'SanDisk EXTREME PRO 32GB', 34.39)], new Map([['a|u1', { gtin: '5055150290073', variants: 1 }]]),
  [{ key: '05055150290073', offer: { ...item('ebay:c', 'u7', 'Genuine SanDisk Ultra 32GB', 20.15) }, from: 'ebay' }]);
ok(g.shown.length === 0 && g.ebayDropped === 1, 'a group held together only by a misfiled eBay listing is not shown, and the drop is counted');
// 28 Dec: the 00:17 "yoga mat" trial reported one drop as "named a different model ... or cost over 3 times ... the
// shop price" — two reasons for one listing. Each rule now keeps its own count, so the verdict can say which fired.
ok(g.ebayMisfiled === 1 && g.ebayOddPriced === 0, 'a model-word drop is counted as misfiled, not as odd-priced');
// 29 Dec: the 06:17 "air fryer" trial dropped all 3 of its eBay offers as misfiled, and the verdict could only say how
// many — nobody could judge whether real offers were lost. Each drop is now named with its reason.
ok(g.dropped.length === 1 && g.dropped[0].includes('Genuine SanDisk Ultra 32GB') && g.dropped[0].includes('"ultra"') && g.dropped[0].includes('SanDisk EXTREME PRO 32GB'),
  'a misfiled drop names the listing, its clashing model word and the shop name it contradicts — ' + g.dropped[0]);
// (c4) an eBay listing priced far from the shops leaves the group (22:17 trial, 27 Dec: a £6.95 cable at IT-Supplies vs
// £52.70 from eBay made "saves up to £45.75").
const cable = [{ shopId: 'feed:IT', name: 'Cables Direct USB2-102 USB cable 2 m', total: 6.95, from: 'feed' },
  { shopId: 'ebay:2014.milo', name: 'Cables Direct USB2-102 USB cable 2 m', total: 52.7, from: 'ebay' }];
ok(dropOddPrice(cable).length === 1 && dropOddPrice(cable)[0].shopId === 'feed:IT', 'an eBay listing over 3 times the shop price leaves the group');
ok(dropOddPrice([cable[0], { ...cable[1], total: 1.5 }]).length === 1, 'an eBay listing under a third of the shop price leaves too');
ok(dropOddPrice([cable[0], { ...cable[1], total: 9.99 }]).length === 2, 'an ordinary eBay price gap stays');
ok(dropOddPrice([{ ...cable[0], total: 6.95 }, { shopId: 'x', name: 'n', total: 60, from: 'result' }]).length === 2, 'shop offers are never dropped, however far apart');
ok(dropOddPrice([cable[1], { ...cable[1], shopId: 'ebay:b', total: 5 }]).length === 2, 'with no shop price to trust, nothing is dropped');
g = buildGroups([], new Map(), [{ key: '05055150290073', offer: cable[0], from: 'feed' }, { key: '05055150290073', offer: cable[1], from: 'ebay' }]);
ok(g.shown.length === 0 && g.ebayDropped === 1, 'a group held together only by an odd-priced eBay listing is not shown, and the drop is counted');
ok(g.ebayOddPriced === 1 && g.ebayMisfiled === 0, 'an odd-price drop is counted as odd-priced, not as misfiled');
ok(g.dropped.length === 1 && g.dropped[0].includes('£52.70') && g.dropped[0].includes('£6.95'),
  'an odd-price drop names the listing and both prices — ' + g.dropped[0]);
ok(headlineOf({ gtin: 'x', offers: [{ shopId: 'ebay:a', name: 'Only eBay Knows It', from: 'ebay' }] }) === 'Only eBay Knows It', 'with no shop offer the eBay title still names the group rather than nothing');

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
// Feed rows (products): one sharing the staplers' barcode in its 13-digit written form joins the group; an out-of-stock
// row and a seller-code row never do (importer stores feed barcodes since 26 Dec; read via idx_products_barcode).
db.prepare("INSERT INTO products (id, shop, name, price, url, stock, speed, dfee, barcode) VALUES ('f:1', 'Crafty Feeds', 'Canvas Stapling Gun 71 Series', 44.00, 'https://cf.test/p/1', 'in', 'tomorrow', '£3.99 delivery', '5055150292008')").run();
db.prepare("INSERT INTO products (id, shop, name, price, url, stock, speed, dfee, barcode) VALUES ('f:2', 'Gone Shop', 'Canvas Stapling Gun', 9.00, 'https://gs.test/p/1', 'out', 'today', '', '5055150292008')").run();
db.prepare("INSERT INTO products (id, shop, name, price, url, stock, speed, dfee, barcode) VALUES ('f:3', 'Code Shop', 'Canvas Staples Pack', 9.00, 'https://cs.test/p/1', 'in', 'today', '', 'CLE5026')").run();
const env = { DB: D1 };
let r = await exp.run({ env, q: 'stapling gun', probe: '', now: monday });
ok(r.ok && r.summary.groups === 1 && r.summary.withBarcode >= 1, 'the two shops\' identical staplers group by barcode — ' + JSON.stringify(r.summary));
ok(r.items.length === 3 && r.items[0].total <= r.items[1].total && r.items[1].total <= r.items[2].total && r.items[0].gtin === '05055150292008', 'the group lists all three shops\' offers, cheapest first');
ok(r.items[0].shop === 'Crafty Feeds' && r.items[0].total === 47.99, 'the feed row sharing the barcode (13-digit written form) joins the group; the out-of-stock one never does');
ok(/same product at several shops/.test(r.verdict) && /PermaJet £51\.91/.test(r.verdict) && /On Line Paper £52\.90/.test(r.verdict) && /Crafty Feeds £47\.99, probably tomorrow/.test(r.verdict), 'the verdict shows each shop\'s all-in total — ' + r.verdict);
// 31 Dec 2026 (16:50 sprint run): the 16:17 "fan heater" trial that day said "1 of the results are the same product"
// while the hour's own search found 0 results (the group was a feed seed plus eBay offers), so the verdict now counts
// groups, the way the probe line always has, and reads grammatically at one group.
ok(/^1 group of the same product at several shops;/.test(r.verdict), 'one shown group is counted as "1 group", never "1 of the results are" — ' + r.verdict.slice(0, 80));
ok(/^Canvas Stapling Gun 71 Series —/.test(r.verdict.split('Best: ')[1] || ''), 'the group headline is a shop\'s own name for the product (a feed is the shop\'s own data; the cheapest shop source leads)');
ok(/Caution: the sources name this barcode differently/.test(r.verdict) && r.summary.nameClash.includes('71 Series'), 'the feed\'s different name for the same barcode is flagged for a human, never auto-resolved — ' + r.summary.nameClash);
r = await exp.run({ env, q: 'staples pack', probe: '', now: monday });
ok(r.ok && r.summary.groups === 0 && r.summary.withBarcode === 0 && /seller codes like "CLE5026"/.test(r.verdict), 'seller codes never group, and the verdict says why — ' + r.verdict);
r = await exp.run({ env, q: 'stapling gun', probe: 'staples pack', now: monday });
ok(r.summary.probe === 'staples pack' && r.summary.probeGroups === 0, 'a probe runs and reports, and its finding nothing never fails the trial');
// 26 Dec (13:35 R&D run): the extra read asks only for the results' barcodes, so a third shop's matching row still joins
// when thousands of other barcode rows exist (the old read took the first 2,000 barcode rows and filtered in code).
db.prepare("INSERT INTO shop_routes (id, name, site, delivery, cutoff, fee) VALUES ('zz', 'Zed Art', 'https://zz.test', 'next_day', '13:00', '£3.00')").run();
db.exec('BEGIN');
for (let i = 0; i < 2100; i++) add('pj:n' + i, 'pj', 'Unrelated paper ' + i, 5, String(400000000000 + i));
db.exec('COMMIT');
add('zz:1', 'zz', 'Heavy Duty Canvas Stapler', 40.00, '5055150292008');
r = await exp.run({ env, q: 'stapling gun', probe: '', now: monday });
ok(r.items.some(o => o.shop === 'Zed Art' && o.total === 43), 'a matching row past the first 2,000 barcode rows still joins the group — ' + r.items.map(o => o.shop).join(', '));
// With eBay keys saved, the run asks eBay by barcode (the gtin parameter, 13-digit written form) and the listings join
// the group; without keys (every test above), no eBay call is ever made.
const realFetch = globalThis.fetch; const asked = []; const askedHeaders = [];
globalThis.fetch = async (u, opts) => {
  const s = String(u);
  if (s.includes('/identity/v1/oauth2/token')) return { ok: true, status: 200, json: async () => ({ access_token: 't', expires_in: 7200 }) };
  asked.push(s); askedHeaders.push(opts?.headers || {});
  return { ok: true, status: 200, json: async () => ({ itemSummaries: [ebItem, { ...ebItem, conditionId: '3000' }] }) };
};
try {
  r = await exp.run({ env: { DB: D1, EBAY_CLIENT_ID: 'id', EBAY_CLIENT_SECRET: 'secret' }, q: 'stapling gun', probe: '', now: monday });
} finally { globalThis.fetch = realFetch; }
ok(asked.length === 1 && asked[0].includes('gtin=5055150292008'), 'one eBay call, by the barcode\'s 13-digit written form — ' + asked.join(' '));
// The contextual location header must be sent, as every live eBay call does (worker.js): without it the Browse API often
// returns shippingOptions with no shippingCost, so every listing was dropped for lacking a stated postage price — the
// hourly trials through 26 Dec 20:17 all counted ebayOffers: 0 for exactly that reason.
ok(String(askedHeaders[0]['X-EBAY-C-ENDUSERCTX'] || '').includes('country%3DGB'), 'the eBay gtin search names the buyer\'s country, so postage prices come back');
ok(r.summary.ebayFound === 2, 'the trial counts the raw listings eBay returned, so "0 offers" can be told apart from "0 found" — ' + JSON.stringify(r.summary));
ok(r.summary.ebayCalls === 1 && r.summary.ebayOffers === 1 && r.items.some(o => o.shop === 'eBay (artsuppliesuk)' && o.total === 45.99),
  'the new GB listing joins the group all-in; the used one never does — ' + JSON.stringify(r.summary));
// 31 Dec 2026 (17:50 sprint run): the 13:18 "backpack" trial counted ebayCalls 5, ebayFound 6, ebayOffers 3 — the
// search's asks and the probe's merged — so nobody could tell whether eBay had listed nothing under the backpacks' own
// barcodes or the probe's SanDisk accounted for everything. The search's own leg is now counted apart.
ok(r.summary.ebaySearchAsked === 1 && r.summary.ebaySearchFound === 2 && r.summary.ebaySearchOffers === 1,
  'the search\'s own eBay leg is counted apart from the probe\'s — ' + JSON.stringify(r.summary));
// (d2) the time budget (28 Dec): the 02:17 "bluetooth speaker" trial hit the lab's 20 s limit and saved nothing. A stuck
// eBay barcode ask must now give up by itself and the trial still answer, saying eBay was slow.
let hung = 0;
globalThis.fetch = async (u, opts) => {
  if (String(u).includes('/identity/v1/oauth2/token')) return { ok: true, status: 200, json: async () => ({ access_token: 't', expires_in: 7200 }) };
  hung++; // never answers unless the caller gives up
  return new Promise((_, reject) => { opts?.signal?.addEventListener('abort', () => reject(new Error('aborted'))); });
};
let t1 = Date.now();
try {
  r = await exp.run({ env: { DB: D1, EBAY_CLIENT_ID: 'id', EBAY_CLIENT_SECRET: 'secret' }, q: 'stapling gun', probe: 'staples pack', now: monday, budgetMs: 1700 });
} finally { globalThis.fetch = realFetch; }
ok(r.ok && Date.now() - t1 < 4000, 'a stuck eBay ask no longer holds the trial: it answered in ' + (Date.now() - t1) + ' ms');
ok(hung === 1 && r.summary.ebaySlow === 1 && r.summary.groups === 1, 'the stuck ask is counted as slow and the shop group still shows — ' + JSON.stringify(r.summary));
ok(/eBay was slow this time: 1 barcode ask got no answer within 4 s/.test(r.verdict) && /may be missing/.test(r.verdict), 'the verdict says eBay was slow — ' + r.verdict);
ok(r.summary.probesSkipped === 1 || r.summary.ebaySkipped >= 1, 'past the budget the probe (or its eBay ask) is skipped, not waited for — ' + JSON.stringify(r.summary));
hung = 0; globalThis.fetch = async () => { hung++; throw new Error('should not be called'); };
try {
  r = await exp.run({ env: { DB: D1, EBAY_CLIENT_ID: 'id', EBAY_CLIENT_SECRET: 'secret' }, q: 'stapling gun', probe: 'staples pack', now: monday, budgetMs: 0 });
} finally { globalThis.fetch = realFetch; }
ok(r.ok && hung === 0 && r.summary.ebayCalls === 0 && r.summary.ebaySkipped === 1 && r.summary.probesSkipped === 1,
  'with no time left no eBay ask or probe starts, and the skips are counted — ' + JSON.stringify(r.summary));
ok(/1 eBay ask and 1 probe search were skipped to stay inside the time limit/.test(r.verdict), 'the skips are named plainly — ' + r.verdict);
r = await exp.run({ env, q: 'stapling gun', probe: '', now: monday });
ok(!/eBay was slow/.test(r.verdict) && r.summary.ebaySlow === 0 && r.summary.probesSkipped === 0, 'a normal trial says nothing about slowness');
// (d3) a refused ask is named apart from a slow one (29 Dec, 04:50 sprint run): every trial from 28 Dec 07:17 to
// 29 Dec 04:17 counted ebayFound 0 across 1-5 asks, and the summary could not say whether those barcodes had no GB
// listings or every call was quietly refused — ebayGtinSearch returns ok/status/warning, but the trial threw them away.
globalThis.fetch = async (u) => String(u).includes('/identity/v1/oauth2/token')
  ? { ok: true, status: 200, json: async () => ({ access_token: 't', expires_in: 7200 }) }
  : { ok: false, status: 429, json: async () => ({ errors: [{ message: 'Request limit exceeded' }] }) };
try {
  r = await exp.run({ env: { DB: D1, EBAY_CLIENT_ID: 'id', EBAY_CLIENT_SECRET: 'secret' }, q: 'stapling gun', probe: '', now: monday });
} finally { globalThis.fetch = realFetch; }
ok(r.ok && r.summary.ebayFailed === 1 && r.summary.ebayFound === 0 && r.summary.ebayError.includes('Request limit exceeded'),
  'an ask eBay refused is counted as failed and the first error message kept — ' + JSON.stringify(r.summary));
ok(/eBay answered 1 barcode ask with an error \("Request limit exceeded"\), so eBay offers may be missing/.test(r.verdict),
  'the verdict names the refusal, so "found 0" is never mistaken for "no listings" — ' + r.verdict);
ok(r.summary.groups === 1 && r.summary.ebaySlow === 0, 'the refusal never fails the trial and is not called slow');
// (e) feed rows matching the search seed groups themselves (27 Dec, 06:50 sprint run): every everyday trial through
// 06:17 that day showed withBarcode 0, because groups could only start from a tracked result while the feeds index held
// 24,886 barcode rows. Two feed shops sharing an EAN must now group on a search no tracked shop answers.
ok(ftsMatch('Air  Fryer, 5L!') === '"air"* AND "fryer"* AND "5l"*', 'the search becomes a prefix FTS match, cleaned the live engine\'s way — ' + ftsMatch('Air  Fryer, 5L!'));
ok(ftsMatch('a') === null && ftsMatch('') === null, 'one-letter or empty searches never query the index');
db.prepare("INSERT INTO products (id, shop, name, price, url, stock, speed, dfee, barcode) VALUES ('f:4', 'Feed Shop A', 'Mega Air Fryer 5L', 49.00, 'https://fa.test/p/1', 'in', 'tomorrow', 'Free delivery', '5055150290073')").run();
db.prepare("INSERT INTO products (id, shop, name, price, url, stock, speed, dfee, barcode) VALUES ('f:5', 'Feed Shop B', 'Mega Air Fryer 5 Litre', 49.00, 'https://fb.test/p/1', 'in', 'today', '£2.99 delivery', '05055150290073')").run();
db.prepare("INSERT INTO products (id, shop, name, price, url, stock, speed, dfee, barcode) VALUES ('f:6', 'Feed Shop A', 'Lonely Pizza Oven', 120.00, 'https://fa.test/p/2', 'in', 'tomorrow', 'Free delivery', '4549292240047')").run();
db.exec("INSERT INTO pfts (rowid, name, brand, cat) SELECT rid, name, '', '' FROM products");
r = await exp.run({ env, q: 'air fryer', probe: '', now: monday });
ok(r.ok && r.summary.groups === 1 && r.summary.withBarcode === 0 && r.summary.feedSeeds === 2,
  'two feed shops sharing an EAN (13- and 14-digit written forms) group on a search no tracked shop answers — ' + JSON.stringify(r.summary));
ok(r.items.length === 2 && r.items[0].shop === 'Feed Shop A' && r.items[0].total === 49 && r.items[1].total === 51.99,
  'the group lists both feed shops all-in, cheapest first — ' + JSON.stringify(r.items.map(o => [o.shop, o.total])));
ok(/same product at several shops/.test(r.verdict), 'the verdict reads the same as a tracked group\'s');
r = await exp.run({ env, q: 'pizza oven', probe: '', now: monday });
// "carries" at one (31 Dec 2026, 19:50 sprint run): the 19:17 "cordless drill" trial on 30 Dec read "1 of the search's
// products carry a valid barcode" — the same broken grammar at one that the group count had at 16:17 the next day.
ok(r.ok && r.summary.groups === 0 && r.summary.feedSeeds === 1 && /1 of the search's products carries a valid barcode \(0 tracked, 1 from feeds\)/.test(r.verdict),
  'a lone feed seed shows nothing but the verdict counts it honestly, in whole sentences — ' + r.verdict);
ok(!/eBay was asked/.test(r.verdict) && !/eBay listed/.test(r.verdict), 'with no eBay keys the verdict claims nothing about eBay');
// An empty search is said as empty (1 Jan 2027, 06:36 R&D run; the 10:17 "lego" trial on 31 Dec had 0 results and 0 seeds
// but read "None of the results carries a valid barcode yet").
r = await exp.run({ env, q: 'zzqx nothing sells this', probe: '', now: monday });
ok(r.ok && r.summary.found === 0 && r.summary.feedSeeds === 0 && /Vefra Direct found nothing for "zzqx nothing sells this" this time/.test(r.verdict) && !/None of the results/.test(r.verdict),
  'a search with no results and no barcoded feed rows says so, not that its results lack barcodes — ' + r.verdict);
// 31 Dec 2026 (17:50 sprint run, the "backpack" case): when nothing groups, the verdict now says what eBay answered for
// the search's own barcodes — "listed nothing" and "listed items that failed the all-in filters" are different findings.
globalThis.fetch = async (u) => String(u).includes('/identity/v1/oauth2/token')
  ? { ok: true, status: 200, json: async () => ({ access_token: 't', expires_in: 7200 }) }
  : { ok: true, status: 200, json: async () => ({ itemSummaries: [{ ...ebItem, conditionId: '3000' }] }) };
try {
  r = await exp.run({ env: { DB: D1, EBAY_CLIENT_ID: 'id', EBAY_CLIENT_SECRET: 'secret' }, q: 'pizza oven', probe: '', now: monday });
} finally { globalThis.fetch = realFetch; }
ok(r.ok && r.summary.groups === 0 && r.summary.ebaySearchAsked === 1 && r.summary.ebaySearchFound === 1 && r.summary.ebaySearchOffers === 0
  && /eBay listed 1 item under one of those barcodes, but none was new, in the UK and priced with postage/.test(r.verdict),
  'listings that all fail the all-in filters are named as such, never passed off as "nothing listed" — ' + r.verdict);
globalThis.fetch = async (u) => String(u).includes('/identity/v1/oauth2/token')
  ? { ok: true, status: 200, json: async () => ({ access_token: 't', expires_in: 7200 }) }
  : { ok: true, status: 200, json: async () => ({ itemSummaries: [] }) };
try {
  r = await exp.run({ env: { DB: D1, EBAY_CLIENT_ID: 'id', EBAY_CLIENT_SECRET: 'secret' }, q: 'pizza oven', probe: '', now: monday });
} finally { globalThis.fetch = realFetch; }
ok(r.ok && r.summary.ebaySearchFound === 0 && /eBay was asked about one of those barcodes and listed nothing either\./.test(r.verdict),
  'an empty eBay answer is said plainly — ' + r.verdict);
r = await exp.run({ env, q: 'stapling gun', probe: '', now: monday });
ok(r.summary.groups === 1 && r.items.filter(o => o.shop === 'Crafty Feeds').length === 1,
  'a feed row that is both a seed and a barcode match appears once, never doubled — ' + r.items.map(o => o.shop).join(', '));
// (e2) the search asks eBay about up to 8 of its barcodes (raised 4 -> 8, 31 Dec 2026, 19:50 sprint run): the 13:18
// "backpack" trial that day had 13 valid barcodes and asked about 4, while the day's only everyday groups ("fan heater"
// 16:17, "ps5 controller" 08:17) both formed through eBay — an unasked barcode is an unformed group.
const ean13 = p => [...Array(10)].map((_, d) => String(p) + d).find(c => gtinKey(c));
db.exec('BEGIN');
for (let i = 0; i < 9; i++) { const bc = ean13(500123450600 + i);
  db.prepare("INSERT INTO products (id, shop, name, price, url, stock, speed, dfee, barcode) VALUES (?, 'Feed Shop A', ?, 15.00, ?, 'in', 'tomorrow', 'Free delivery', ?)")
    .run('w:' + i, 'Willow Watering Can ' + i, 'https://fa.test/w/' + i, bc); }
db.exec('COMMIT');
db.exec("INSERT INTO pfts (rowid, name, brand, cat) SELECT rid, name, '', '' FROM products WHERE id LIKE 'w:%'");
globalThis.fetch = async (u) => String(u).includes('/identity/v1/oauth2/token')
  ? { ok: true, status: 200, json: async () => ({ access_token: 't', expires_in: 7200 }) }
  : (asked.push(String(u)), { ok: true, status: 200, json: async () => ({ itemSummaries: [] }) });
asked.length = 0;
try {
  r = await exp.run({ env: { DB: D1, EBAY_CLIENT_ID: 'id', EBAY_CLIENT_SECRET: 'secret' }, q: 'willow watering can', probe: '', now: monday });
} finally { globalThis.fetch = realFetch; }
ok(r.ok && r.summary.feedSeeds === 9 && r.summary.ebaySearchAsked === 8 && asked.length === 8,
  'a search with 9 valid barcodes asks eBay about 8, never fewer (the backpack case) and never all — ' + JSON.stringify(r.summary));
r = await exp.run({ env, q: '', probe: '' });
ok(!r.ok, 'an empty search fails cleanly like the own engine');
ok(PROBES.length >= 4 && probeOrder(7).length === 3 && probeOrder(7).every(p => PROBES.includes(p)), 'there are probe searches, three tried per trial');
// The starting probe rotates by 3-hour block, not the hour of day (29 Dec, 04:50 sprint run): the lab's grouping trials
// had settled on hours that are 1 or 4 mod 6, so the hour-keyed window always began at a probe that groups and the two
// SanDisk probes (the tracked+feed pairs, the eBay leg's exercisers) never ran after 07:00 on 28 Dec.
ok(probeBlock(108e5 * 41) === 41 && probeBlock(108e5 * 41 + 107e5) === 41 && probeBlock(108e5 * 42) === 42,
  'the probe block steps once every 3 hours');
ok(new Set([0, 1, 2, 3, 4, 5].map(n => probeOrder(n)[0])).size === PROBES.length,
  'across 6 successive blocks every probe leads once, so each is exercised whatever hours the trials land on');
// 27 Dec: the first import with barcodes (03:54) made tracked+feed pairs real (SanDisk cards at Online Paper, tracked,
// and IT-Supplies (UK), feed — e.g. Extreme Pro 32GB £26.40 vs £41.21). The probes must exercise that feed leg.
ok(PROBES.filter(p => p.startsWith('sandisk')).length === 2, 'two probes cover the tracked+feed SanDisk pairs — ' + PROBES.join(', '));
// Sister shops (29 Dec, 11:35 R&D run): PermaJet and Online Paper are one company (The Imaging Warehouse Group, per the
// source finder's notes from their own pages), so a group with both says so and counts them as one seller.
{
  const pg = { offers: [{ ...item('permajet', 'p', 'Canon PRO-1100', 886.97), shop: 'PermaJet' }, { ...item('onlinepaper', 'o', 'Canon PRO-1100', 1091.94), shop: 'Online Paper' }, { ...item('feed:IT-Supplies (UK)', 'i', 'Canon PRO-1100', 1238.81), shop: 'IT-Supplies (UK)' }], saving: 351.84 };
  const sn = sisterNote(pg);
  ok(sn.sellers === 2 && sn.note === 'PermaJet and Online Paper are one company', 'two sister shops plus one other are 2 sellers — ' + JSON.stringify(sn));
  ok(groupLine(pg).includes('3 shops (PermaJet and Online Paper are one company, so 2 sellers)'), 'the group line names the sister shops — ' + groupLine(pg));
  const two = { offers: pg.offers.slice(0, 2), saving: 204.97 };
  ok(groupLine(two).includes('so 1 seller)'), 'a group of only the two sisters says it is one seller');
  const plain = { offers: [item('a', 'u', 'X', 1), item('b', 'v', 'X', 2)], saving: 1 };
  ok(sisterNote(plain).note === '' && sisterNote(plain).sellers === 2 && !groupLine(plain).includes('one company'), 'unrelated shops get no note');
  ok(SISTER_SHOPS.every(c => c.company && c.shops.length > 1), 'every sister entry names its company and at least two shops');
}
// 29 Dec, 13:17 trial (probe "sandisk ultra"): a four-size eBay listing stayed in the 64 GB drive's group. An eBay title
// naming a size the shops don't — a different one or several at once — now leaves the group; a title with no size stays.
{
  const shop = [{ shopId: 'feed:IT-Supplies (UK)', name: 'SanDisk Ultra USB flash drive 64 GB USB Type-A 3.2 Gen 1 (3.1 Gen 1) B', total: 19.97, from: 'feed' },
    { shopId: 'onlinepaper', name: 'SanDisk Ultra USB 3.0 Pen Drive 130MB/s 64GB', total: 22.68, from: 'result' }];
  const k = dropMisfiled([...shop,
    { shopId: 'ebay:multi', name: 'SanDisk Ultra USB 32GB 64GB 128GB 256GB 3.0 Flash Pen Drive Memory Stick Backup', total: 12.49, from: 'ebay' },
    { shopId: 'ebay:big', name: 'SanDisk Ultra 128GB USB 3.0 Flash Drive', total: 18, from: 'ebay' },
    { shopId: 'ebay:same', name: 'SanDisk Ultra 64 GB USB 3.0 Flash Drive', total: 12.9, from: 'ebay' },
    { shopId: 'ebay:nosize', name: 'Genuine SanDisk Ultra USB Flash Drive', total: 14.92, from: 'ebay' }]);
  ok(k.map(o => o.shopId).join(',') === 'feed:IT-Supplies (UK),onlinepaper,ebay:same,ebay:nosize', 'multi-size and wrong-size eBay listings leave the group; same-size and no-size stay — ' + k.map(o => o.shopId).join(','));
  ok(dropMisfiled([{ shopId: 's', name: 'Canon Paper Pack', total: 10, from: 'result' }, { shopId: 'ebay:a', name: 'Canon Paper Pack 500ml', total: 10, from: 'ebay' }]).length === 2, 'with no size in any shop name, an eBay size is not judged');
  const gg = buildGroups([item('a', 'u1', 'SanDisk Ultra USB 3.0 Pen Drive 130MB/s 64GB', 22.68)], new Map([['a|u1', { gtin: '0619659136734', variants: 1 }]]),
    [{ key: '00619659136734', offer: { ...item('ebay:m', 'u9', 'SanDisk Ultra USB 32GB 64GB 128GB 256GB 3.0 Flash Pen Drive', 12.49) }, from: 'ebay' }]);
  ok(gg.shown.length === 0 && gg.ebayMisfiled === 1 && gg.dropped[0].includes('"32gb", "128gb", "256gb"'), 'the drop is counted as misfiled and names the extra sizes — ' + gg.dropped[0]);
}
// 29 Dec, 19:17 "paint": eBay seller friends20041 appeared twice in one group (£46.01 and £48.09), headlined as "4 shops".
// One seller's repeat listings now count once, cheapest kept.
{
  const e = (seller, url, total) => ({ key: '05055150290073', offer: item('ebay:' + seller, url, 'Paint Sprayer', total), from: 'ebay' });
  const sk = new Map([['it|p1', { gtin: '5055150290073', variants: 1 }]]);
  const pg = buildGroups([item('it', 'p1', 'Paint Sprayer', 56.99)], sk, [e('friends', 'e1', 46.01), e('akshat', 'e2', 46.01), e('friends', 'e3', 48.09)]);
  ok(pg.shown.length === 1 && pg.shown[0].offers.length === 3 && pg.sellerRepeats === 1, 'one seller\'s two listings count once — ' + JSON.stringify(pg.shown[0]?.offers.map(o => o.shopId)));
  ok(pg.shown[0].offers.filter(o => o.shopId === 'ebay:friends').length === 1 && pg.shown[0].offers.find(o => o.shopId === 'ebay:friends').total === 46.01, 'the cheapest listing of that seller is the one kept');
  ok(pg.shown[0].saving === 10.98, 'the saving still runs from the cheapest to the dearest seller');
  const solo = buildGroups([], new Map(), [e('friends', 'e1', 46.01), e('friends', 'e3', 48.09)]);
  ok(solo.shown.length === 0 && solo.sellerRepeats === 1, 'one seller listing twice is not a comparison, so nothing is shown');
  ok(oneListingPerSeller([item('a', 'u1', 'X', 5), item('a', 'u2', 'X', 6)]).length === 2, 'shops are left to the shop rule, not folded here');
  // 1 Jan 2027, 13:17 "perfume gift set" trial: the probe group read "— 5 shops: eBay (wowzer-uk) £11.11; eBay
  // (shk-retail) £12.49 …" with three of the five being individual eBay sellers. eBay sellers are not shops, so the
  // line now counts them apart; a group with no eBay offer reads exactly as before (the stapler test above).
  ok(groupLine(pg.shown[0]).includes('— 1 shop and 2 eBay sellers:'), 'eBay sellers are counted apart from shops — ' + groupLine(pg.shown[0]));
  const eOnly = buildGroups([], new Map(), [e('friends', 'e1', 46.01), e('akshat', 'e2', 49.99)]);
  ok(groupLine(eOnly.shown[0]).includes('— 2 eBay sellers:'), 'a group of eBay sellers alone says just that — ' + groupLine(eOnly.shown[0]));
}
// (c2c) a brand said twice is said once (01:17 "paint" trial, 1 Jan 2027: "Black & Decker BLACK+DECKER HVLP200-GB ...")
{
  const bd = 'Black & Decker BLACK+DECKER HVLP200-GB 400W HANDHELD PAINT SPRAYER';
  ok(oneBrand(bd) === 'BLACK+DECKER HVLP200-GB 400W HANDHELD PAINT SPRAYER', 'the brand column in front of the same brand goes — ' + oneBrand(bd));
  ok(oneBrand('Bosch Bosch GSR 12V drill') === 'Bosch GSR 12V drill', 'a plain repeated brand goes');
  ok(oneBrand('SanDisk EXTREME PRO MicroSDXC SD Card 100MB/s 32GB') === 'SanDisk EXTREME PRO MicroSDXC SD Card 100MB/s 32GB', 'a name without a repeat is left alone');
  ok(oneBrand('Canon Canon') === 'Canon Canon' && oneBrand('Pro Pro stand') === 'Pro Pro stand', 'nothing following, or under 4 letters, is left alone');
  ok(oneBrand('12 12 pack') === '12 12 pack', 'numbers at the start are never taken for a brand');
  const g = { gtin: 'x', offers: [
    { shopId: 'ebay:friends20041', name: 'BLACK+DECKER HVLP200 Paint Sprayer 400W', total: 46.01, from: 'ebay' },
    { shopId: 'feed:IT-Supplies (UK)', name: bd, total: 56.99, from: 'feed' }] };
  ok(headlineOf(g) === 'BLACK+DECKER HVLP200-GB 400W HANDHELD PAINT SPRAYER', 'the headline says the brand once');
  ok(groupNames(g).length === 1, 'the tidied headline is not reported as a clash with its own offer — ' + JSON.stringify(groupNames(g)));
}
ok(EXPERIMENTS['same-product-grouping'] === exp, 'the lab lists the experiment');
console.log(`${pass} passed, ${fail} failed`); if (fail) process.exit(1);
