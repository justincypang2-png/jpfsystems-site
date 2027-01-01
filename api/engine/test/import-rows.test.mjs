// One row of a shop's product feed becomes one product (productFrom, speedOf, stockOf, ruleFor in api/engine/import.mjs).
// This is where a feed's own words turn into the price, the delivery charge and the arrival group a shopper sees, and
// until 26 Dec 2026 it had four checks of speedOf (engine.test.mjs) and one of product names (import-entities.test.mjs).
// The run on 26 Dec tried the delivery wordings, price formats and shop names below; the ones marked "26 Dec" gave a
// wrong price, a wrong arrival group or another shop's delivery facts, and are fixed in import.mjs with this file.
import { speedOf, stockOf, productFrom, ruleFor, yesNo, fullerNameWhy } from '../import.mjs';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); process.exitCode = 1; } };

// ---------- how fast: the feed's delivery text -> today / tomorrow / later / null (not said) ----------
const SPEED = [
  // arrives today
  ['Same day delivery', 'today'], ['Same-day delivery in London', 'today'], ['Delivered today', 'today'], ['Delivered within 30 mins', 'today'],
  ['in 60 minutes', 'today'], ['within 2 hours', 'today'], ['Collect in 1 hour', 'today'], ['Click & collect today', 'today'],
  // arrives tomorrow
  ['Next day', 'tomorrow'], ['next-day', 'tomorrow'], ['NEXT DAY DELIVERY AVAILABLE', 'tomorrow'], ['Next working day', 'tomorrow'], ['Tomorrow', 'tomorrow'],
  ['24hr', 'tomorrow'], ['1 day', 'tomorrow'], ['Free next day delivery on orders over £50', 'tomorrow'], ['Next day delivery if ordered before 2pm', 'tomorrow'],
  ['Order before 2pm today for next day delivery', 'tomorrow'],
  // slower
  ['1-2 working days', 'later'], ['Delivery in 1-2 days', 'later'], ['2 to 3 working days', 'later'], ['3-5 days', 'later'], ['2 day delivery', 'later'],
  ['5 working day delivery', 'later'], ['up to 5 days', 'later'], ['7 days', 'later'], ['1 week', 'later'], ['1 - 2 weeks', 'later'], ['10-14 days', 'later'],
  // not said
  ['Standard delivery', null], ['Express', null], ['Sunday delivery', null], ['', null], [null, null], [undefined, null],
  // 26 Dec: a time limit in hours is only "today" when it is short. "within 48 hours" was shown under "arrives today".
  ['Delivered within 24 hours', 'tomorrow', '26 Dec: was "today"; ordered at 3pm it comes tomorrow'],
  ['within 48 hours', 'later', '26 Dec: was "today"'], ['Delivery within 72 hours', 'later', '26 Dec: was "today"'], ['within 12 hours', 'today'],
  // 26 Dec: when a parcel is sent is not when it arrives. "Same day dispatch" was shown under "arrives today".
  ['Same day dispatch', null, '26 Dec: was "today"; sent today, arrival not said'],
  ['Same day despatch if ordered before 3pm', null, '26 Dec: was "today"'],
  ['Dispatched today', null, '26 Dec: was "today"'],
  ['Dispatched within 24 hours', null, '26 Dec: was "today"'],
  ['Usually ships in 1 business day', null, '26 Dec: was "tomorrow"; sent tomorrow at best'],
  ['Usually dispatched within 1 working day', null, '26 Dec: was "tomorrow"'],
  ['Dispatched in 3-5 days', 'later', 'slow to send is certainly slow to arrive'],
  ['Same day dispatch, next day delivery', 'tomorrow', 'the delivery promise is what counts when both are given'],
  ['Dispatched same day. Delivered in 2-3 days', 'later', '26 Dec: was "today"'],
  // 26 Dec: "order today" is when to buy, not when it comes.
  ['Order today for delivery in 3-5 days', 'later', '26 Dec: was "today"'],
  ['Order by 4pm today, delivered in 2 days', 'later', '26 Dec: was "today"'],
  // 26 Dec: a speed the shop says it does NOT offer was taken as offered.
  ['Not available for next day delivery', null, '26 Dec: was "tomorrow"'],
  ['No same day delivery', null, '26 Dec: was "today"'],
  ['Delivery: 2-4 working days. Next day delivery not available', 'later', '26 Dec: was "tomorrow"'],
  ['3-5 days (no next day service)', 'later', '26 Dec: was "tomorrow"'],
  ['Next day delivery, no minimum spend', 'tomorrow', '"no minimum spend" is not a "no" about the speed'],
  ['Next day delivery (not Sundays)', 'tomorrow', 'an exception for one day leaves the promise standing'],
];
for (const [text, want, why] of SPEED) { const got = speedOf(text); ok(got === want, `delivery text ${JSON.stringify(text)} → ${want || 'not said'}${why ? ': ' + why : ''}${got === want ? '' : ' (got ' + got + ')'}`); }
// Whatever a feed writes, the answer is one of the four, never an error.
for (const odd of ['££££', '0', '-1 days', 'within hours', 'within 0 hours', 'day day day', 'next', '   ', 'no', 'not', 'today?', '1e9 days', '🚚 2️⃣ days', 'a'.repeat(5000)]) {
  let v; try { v = speedOf(odd); } catch (e) { v = 'threw ' + e.message; }
  ok([null, 'today', 'tomorrow', 'later'].includes(v), `odd delivery text ${JSON.stringify(odd.slice(0, 20))} gives a group or "not said" (got ${v})`);
}

// ---------- a row -> a product ----------
const row = (r = {}) => productFrom({ product_name: 'Desk lamp brass', aw_deep_link: 'https://www.awin1.com/pclick.php?p=1', search_price: '19.99', ...r }, 'Lamp Shop', '7001');
let p = row();
ok(p && p.price === 19.99 && p.shop === 'Lamp Shop' && p.speed === 'unknown' && p.dfee === '' && p.was === null && p.stock === null && /^7001:[0-9a-f]{16}$/.test(p.id), 'a plain row: price, shop, no delivery facts invented (speed unknown, charge blank, stock not said)');
ok(row({ aw_product_id: '555' }).id === '7001:555' && row({ merchant_product_id: 'SKU 9' }).id === '7001:SKU 9', 'the product id is the feed number and the shop’s own id');
ok(row().h === row().h && row().h !== row({ search_price: '18.99' }).h, 'the change-mark (h) is the same for the same row and differs when the price moves, so unchanged products cost no database writes');
// prices
ok(row({ search_price: '1,299.00' }).price === 1299 && row({ search_price: '£12.50' }).price === 12.5 && row({ search_price: '', store_price: '12' }).price === 12, 'prices: thousands comma, a pound sign, and the next price column when the first is blank');
ok(row({ search_price: '0' }) === null && row({ search_price: '' }) === null && row({ search_price: 'POA' }) === null, 'no price, £0 or "POA": the product is left out');
ok(row({ search_price: '-5' }) === null, '26 Dec: a negative price ("-5") is left out; it was shown as £5');
ok(row({ search_price: '12,50' }).price === 12.5 && row({ search_price: '1.299,00' }) === null, '26 Dec: "12,50" (a comma for the pence) is £12.50; it was shown as £1,250. "1.299,00" can’t be read safely, so it is left out (it was £1.30)');
ok(row({ currency: 'GBP' }).price === 19.99 && row({ currency: 'gbp' }).price === 19.99 && row({ currency: '' }).price === 19.99, 'a row priced in pounds (or with no currency column) is kept');
ok(row({ currency: 'EUR' }) === null && row({ currency: 'USD' }) === null, '26 Dec: a row priced in euros or dollars is left out; "19.99 EUR" was shown as £19.99');
ok(row({ rrp_price: '25' }).was === 25 && row({ rrp_price: '15' }).was === null && row({ rrp_price: '19.99' }).was === null, 'a "was" price shows only when it is higher than the price');
// 1 Jan 2027 (18:5x sprint D1 sweep): the Awin feed held 119 rows priced £1m or more, 102 sharing the exact "was"
// £1,473,162.51 across unrelated products ("JustCable.it Euro Plug" £1,281,010.88) — a placeholder, not a price.
ok(row({ search_price: '1281010.88' }) === null && row({ search_price: '1,000,000.00' }) === null, 'a million-pound price is a placeholder or an enterprise licence, never a shopping price: left out');
ok(row({ search_price: '999999.99' }) !== null, 'the cap starts at £1m exactly; below it the row is kept');
ok(row({ rrp_price: '1473162.51' }).was === null && row({ rrp_price: '1473162.51' }).price === 19.99, 'the same placeholder in the "was" column is dropped, the real price kept');
// delivery charge
ok(row({ delivery_cost: '0' }).dfee === 'Free delivery' && row({ delivery_cost: '0.00' }).dfee === 'Free delivery' && row({ delivery_cost: '3.5' }).dfee === '£3.50 delivery' && row({ delivery_cost: '£4.99' }).dfee === '£4.99 delivery', 'delivery charge from a number: 0 is "Free delivery", 3.5 is "£3.50 delivery"');
ok(row({ shipping: 'GB::Standard:3.99 GBP' }).dfee === '£3.99 delivery', 'delivery charge from a Google-style shipping cell ("GB::Standard:3.99 GBP")');
ok(row({ delivery_cost: 'Free over £30' }).dfee === 'Free over £30', '26 Dec: "Free over £30" is kept as the shop’s words (free on a £30 basket); it was stored as "£30.00 delivery"');
ok(row({ delivery_cost: '£3.99, free on orders over £50' }).dfee === '£3.99, free on orders over £50' && row({ delivery_cost: 'FREE' }).dfee === 'FREE', 'a charge with a free-delivery level, or the word FREE, is kept as written for the page to work out');
ok(row({ delivery_cost: 'See website for delivery charges and options' }).dfee.length === 40, 'long delivery wording is cut to 40 characters');
// stock
ok(row({ in_stock: '0' }) === null && row({ stock_status: 'Out of stock' }) === null && row({ availability: 'preorder' }) === null && row({ stock_quantity: '0' }) === null, 'sold out, pre-order or none left: the product is left out');
ok(row({ stock_quantity: '3' }).stock === 'low' && row({ stock_quantity: '50' }).stock === 'in' && row({ in_stock: '1' }).stock === 'in', 'stock: 3 left is "low", 50 is "in"');
ok(stockOf({ availability: 'in stock', stock_quantity: '0' }) === 'out', 'a row that says "in stock" with 0 available counts as out (the number is the fresher fact)');
// 26 Dec: stock wording that read wrongly. "Not available" and in_stock "N" were listed as in stock; "Allow" as low stock.
const SW = [['Not available', 'out'], ['not in stock', 'out'], ['N', 'out'], ['n', 'out'], ['No', 'out'], ['OutOfStock', 'out'], ['out_of_stock', 'out'], ['Sold out', 'out'],
  ['Unavailable', 'out'], ['Discontinued', 'out'], ['back-order', 'out'], ['Allow', 'in'], ['Low stock', 'low'], ['Limited availability', 'low'], ['Available', 'in'], ['In stock', 'in'],
  ['Y', 'in'], ['1', 'in'], ['', null]];
const swWrong = SW.filter(([v, want]) => stockOf({ availability: v }) !== want).map(x => x[0]);
ok(!swWrong.length, '26 Dec: "Not available", "not in stock" and "N" are out; "Allow" is not low stock' + (swWrong.length ? ' — wrong: ' + swWrong.join(', ') : ''));
const lsWrong = [['Not available', 'out'], ['not in stock', 'out'], ['allow', null], ['pre-order', 'out'], ['discontinued', 'out'], ['Low stock', 'low'], ['few left', 'low'], ['yes', 'in'], ['made to order', null]]
  .filter(([v, want]) => yesNo(v) !== want).map(x => x[0]);
ok(!lsWrong.length, '26 Dec: a local shop’s list reads the same words the same way (pre-order and discontinued are out)' + (lsWrong.length ? ' — wrong: ' + lsWrong.join(', ') : ''));
// what Vefra doesn't list
ok(row({ product_name: 'Red wine glasses set' }) === null && row({ category_name: 'Vaping' }) === null && row({ product_name: 'Virgin wool scarf' }) !== null && row({ product_name: 'Essex map print' }) !== null, 'alcohol and vape rows are left out; "Virgin wool" and "Essex" are not caught by "gin" and "sex"');
ok(row({ product_name: '' }) === null && productFrom({ product_name: 'Lamp', search_price: '5' }, 'S', '1') === null, 'no name or no link: left out');
ok(row({ product_name: 'x'.repeat(500) }).name.length === 200 && row({ product_name: '  Desk   lamp\n brass ' }).name === 'Desk lamp brass', 'names are cut to 200 characters and runs of spaces become one');

// ---------- the shop's checked delivery facts (shops.json) ----------
p = row({ merchant_name: 'Currys UK' });
ok(p.shop === 'Currys' && p.speed === 'tomorrow' && p.dfee === '£5.99 next-day' && p.arrive === 'next day', 'Currys with no delivery text in its feed: Vefra’s checked facts (next day, £5.99)');
p = row({ merchant_name: 'Argos', delivery_time: '3-5 days', delivery_cost: '3.95' });
ok(p.speed === 'later' && p.arrive === '3-5 days' && p.dfee === '£3.95 delivery' && p.cutoff === 17, 'the row’s own delivery text and charge win over the shop’s usual facts (a 3-5 day Argos item is not "today")');
p = row({ merchant_name: 'Argos', delivery_time: 'Same day dispatch' });
ok(p.speed === 'today' && p.arrive === 'by 10pm', 'a row that only says when it is sent falls back to the shop’s checked facts');
p = row({ delivery_time: 'Same day dispatch', delivery_cost: '2.99' });
ok(p.speed === 'unknown' && p.arrive === 'Same day dispatch', '26 Dec: an unknown shop’s "Same day dispatch" goes in the no-estimate group with the shop’s words shown; it was under "arrives today"');
ok(row({ merchant_name: 'Some Shop GB' }).shop === 'Some Shop' && row({ merchant_name: 'Lamp World UK' }).shop === 'Lamp World', '"UK" and "GB" are dropped from the end of a shop’s name');
// 26 Dec: a rule matched any shop whose name merely contained its letters, so "Largos Tapas Ltd" became Argos (today, by 10pm)
// and "Betsy & Co" became Etsy. A rule now needs its name as a whole word.
ok(ruleFor('Argos') && ruleFor('Argos UK').name === 'Argos' && ruleFor('ARGOS LIMITED').name === 'Argos' && ruleFor('Currys PC World').name === 'Currys', 'shop rules: "Argos UK", "ARGOS LIMITED" and "Currys PC World" find their rule');
ok(ruleFor('Largos Tapas Ltd') === null && ruleFor('Betsy & Co') === null && ruleFor('Sheinside') === null && ruleFor('Letsy') === null, '26 Dec: "Largos Tapas Ltd" is not Argos and "Betsy & Co" is not Etsy');
p = row({ merchant_name: 'Largos Tapas Ltd' });
ok(p.shop === 'Largos Tapas Ltd' && p.speed === 'unknown' && p.dfee === '', '26 Dec: so its products keep their own shop name and get no borrowed delivery promise');

// ---------- a cut name takes the fuller column that starts the same (26 Dec: IT-Supplies product_name cut at ~55) ----------
const CUT = 'Tucano IDEA Notebook 13"/14" and MacBook Pro 14" Messen'; // 55 characters, as the feed sent it on 26 Dec
const FULL = 'Tucano IDEA Notebook 13"/14" and MacBook Pro 14" Messenger Bag with Shoulder Strap, Black';
p = row({ product_name: CUT, description: FULL });
ok(p.name === FULL, 'a 55-character name takes the description that starts with the same words — ' + p.name);
p = row({ product_name: CUT, product_short_description: FULL, description: 'Carry your laptop in style with this bag.' });
ok(p.name === FULL, 'product_short_description is preferred, and prose that starts differently is never taken');
p = row({ product_name: CUT, description: 'A roomy bag for 13 to 14 inch laptops.' });
ok(p.name === CUT, 'with only prose on offer that says nothing about the last word, the cut name is kept rather than replaced with the wrong text');
p = row({ product_name: 'Desk lamp brass', description: 'Desk lamp brass with a longer tail that is not needed' });
ok(p.name === 'Desk lamp brass', 'a short name is never touched');
p = row({ product_name: CUT, description: FULL + ' ' + 'extra '.repeat(40) });
ok(p.name.length <= 200 && !/\s$/.test(p.name) && p.name.startsWith('Tucano IDEA'), 'a very long fuller name is cut at a word inside 200 characters');

// ---------- the diagnosis says WHY a cut name stayed cut (27 Dec: only 79 of 50,000 rows were rescued, so the
// feeds-run log now reports each case, with one example pair, before any new name source is trusted) ----------
let d = fullerNameWhy({ description: FULL }, CUT);
ok(d.why === 'rescued' && d.name === FULL, 'a description starting with the cut name reports "rescued"');
d = fullerNameWhy({}, CUT);
ok(d.why === 'no-longer-text' && d.name === CUT, 'a cut name with no longer column reports "no-longer-text"');
d = fullerNameWhy({ description: 'A roomy shoulder bag for 13 to 14 inch laptops, with a strap.' }, CUT);
ok(d.why === 'differs' && d.name === CUT && d.differs.startsWith('A roomy'), 'prose that starts differently reports "differs" and keeps the text for the log example');
d = fullerNameWhy({ description: FULL }, 'Desk lamp brass');
ok(d.why === 'full' && d.name === 'Desk lamp brass', 'a short name reports "full" and is never touched');

// ---------- a cut last word is trimmed on the row's own evidence (27 Dec, 21:50 sprint: 54,419 of 182,953 IT-Supplies
// names ended mid-word at a 69-71 character plateau, e.g. "...accessory Screen protec", "...1 TB Wi-Fi Blac") ----------
const PROTEC = 'Honeywell CT45-SP-1PK handheld mobile computer accessory Screen protec'; // 70 chars, 27 Dec row
d = fullerNameWhy({ description: 'A tough screen protector for the CT45 handheld, fitted in seconds.' }, PROTEC);
ok(d.why === 'trimmed' && d.name === 'Honeywell CT45-SP-1PK handheld mobile computer accessory Screen…',
  'a last word the description only continues ("protec" -> "protector") is a fragment: dropped, ellipsis added — ' + d.name);
d = fullerNameWhy({ description: 'Includes a screen protec guard.' }, PROTEC);
ok(d.why === 'no-longer-text' && d.name === PROTEC, 'the same word used whole in the description means the name is complete, so it stays');
d = fullerNameWhy({}, PROTEC);
ok(d.why === 'no-longer-text' && d.name === PROTEC, 'with no description there is no evidence, so nothing is trimmed');
const BLACKCO = 'Canon 5225B019/PG-540+CL-541 Printhead cartridge multi pack black / co'; // 70 chars, 27 Dec row
d = fullerNameWhy({ description: 'Multi pack with one black and one colour cartridge.' }, BLACKCO);
ok(d.name === 'Canon 5225B019/PG-540+CL-541 Printhead cartridge multi pack black…' && d.why === 'trimmed',
  'the dangling "/" left behind goes with the fragment — ' + d.name);
d = fullerNameWhy({ description: 'A roomy messenger bag for 13 to 14 inch laptops, with a strap.' }, CUT);
ok(d.why === 'trimmed' && d.name === 'Tucano IDEA Notebook 13"/14" and MacBook Pro 14"…',
  'a differing description still evidences the fragment ("Messen" -> "messenger"), and trimming wins over the differs flag');
p = row({ product_name: PROTEC, description: 'A tough screen protector for the CT45 handheld.' });
ok(p.name.endsWith('Screen…'), 'the trimmed name is what gets stored for shoppers');

// ---------- the feed's barcode is stored for same-product grouping (26 Dec) ----------
ok(row({ ean: '5055150290073' }).barcode === '5055150290073', 'an EAN-13 is stored');
ok(row({ product_gtin: '04549292240047' }).barcode === '04549292240047', 'a product_GTIN column counts too (feed headers arrive lowercased by rowsFromChunks)');
ok(row({ ean: '5055150-290073' }).barcode === '5055150290073', 'stray hyphens are dropped');
ok(row({ ean: 'CLE5026' }).barcode === undefined && row({ ean: 'N/A' }).barcode === undefined && row({}).barcode === undefined, 'a seller code or "N/A" is not a barcode, and no column means none');
ok(row({ ean: '123456789' }).barcode === undefined, 'nine digits is no GTIN length');
console.log(`\n${pass} passed, ${fail} failed`);
