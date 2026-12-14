// Delivery charges read from a shop's own words (feeOf, api/engine/direct.mjs) and the shopper's page's copy of the same
// function (index.html). A wrong answer here is a wrong price: the total under a product, "Free delivery on this item",
// and the UK total that overseas listings are compared with (ukTotal, api/worker.js) all come from it.
// Before 14 Dec the only checks were six wordings in direct.test.mjs. The overnight run on 14 Dec 2026 tried 30 wordings a
// shop could type into the 60-character "delivery charge" box on the Sell on NoLag form, and seven of them came back as
// "free" when delivery was not free; those are the cases marked "14 Dec" below.
import { readFileSync } from 'node:fs';
import { feeOf, money, cutoffHour } from '../direct.mjs';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); process.exitCode = 1; } };

// [the shop's words, item price, delivery charge NoLag should count (null = "plus delivery", not known), why]
const CASES = [
  // --- plain charges ---
  ['Free delivery', 5, 0, 'free is free'],
  ['FREE DELIVERY', 1, 0, 'capitals make no difference'],
  ['Free to collect', 12, 0, 'a local shop’s collect-only items (import.mjs writes "Free to collect")'],
  ['£3.95 delivery', 10, 3.95, 'a flat charge'],
  ['£5.99 next-day', 5, 5.99, 'a flat charge with the speed named (shops.json, Dec 2026)'],
  ['£ 4', 10, 4, 'a space after the pound sign'],
  ['from £3.99 delivery', 10, 3.99, 'the own engine’s "from £3.99 delivery" label reads back as £3.99'],
  ['£5.95 to £7.95', 10, 5.95, 'a range counts its lowest charge (shops.json, Dec 2026); the page says "from"'],
  ['£2.50 - £6.00', 10, 2.5, 'a range written with a dash'],
  // --- wording NoLag can't read: never guess ---
  ['Delivery charge shown at checkout', 9, null, 'no amount: plus delivery'],
  ['Delivery charge set by the shop', 9, null, 'the local shops’ default wording'],
  ['3.99', 10, null, 'a bare number without a pound sign is not trusted as a charge'],
  ['', 10, null, 'nothing written'],
  [null, 10, null, 'no fee at all'],
  [undefined, 10, null, 'no fee at all'],
  // --- free over a spend level ---
  ['£3.99, free over £40', 19, 3.99, 'under the level: the charge'],
  ['£3.99, free over £40', 39.99, 3.99, 'a penny under the level still pays'],
  ['£3.99, free over £40', 40, 0, 'exactly at the level counts as free (shops write "over £40" for "£40 or more")'],
  ['£3.99, free over £40', 45, 0, 'over the level: free'],
  ['Free over £40, otherwise £3.99', 19, 3.99, 'the same promise the other way round'],
  ['£5 delivery, free from £50', 50, 0, '"free from"'],
  ['£5 delivery, free above £50', 49, 5, '"free above"'],
  ['Free when you spend £25', 30, 0, '"when you spend"'],
  ['Free on orders of £30 or more, else £2.95', 10, 2.95, '"on orders of"'],
  ['Free next-day delivery over £40.00, £4.50 under', 39, 4.5, 'pence written on the level'],
  ['Free on orders over £50', 20, null, 'under the level and the shop doesn’t say what it charges: plus delivery'],
  ['free delivery over £30', 20, null, 'the same, lower case'],
  ['£3.99, free over £3.99', 2, null, 'the level and the charge are the same number: can’t tell them apart, so not known'],
  // --- 14 Dec: "free" next to a pound amount is not always free delivery of this item ---
  // Each of these answered 0 on 14 Dec, so a £10 item showed "Free delivery on this item" and a total with no delivery in it.
  ['Free collection, £3.50 delivery', 10, null, '14 Dec: collection is free, delivery is £3.50; was counted as free'],
  ['£3.99 or free collection', 10, null, '14 Dec: the same, charge first; was counted as free'],
  ['Delivery £4.99 (free returns)', 10, null, '14 Dec: returns are free, delivery is £4.99; was counted as free'],
  ['Free delivery on orders £50+', 10, null, '14 Dec: a spend level written without "over"; a £10 item was counted as free'],
  ['Spend £40 for free delivery, otherwise £3.99', 19, null, '14 Dec: the level comes before the word free; a £19 item was counted as free'],
  ['Free delivery with £30 minimum spend', 12, null, '14 Dec: a minimum spend; a £12 item was counted as free'],
  // --- 14 Dec: a level of £1,000 was read as £1 ---
  ['Free over £1,000', 500, null, '14 Dec: "£1,000" was read as £1, so a £500 item got free delivery'],
  ['£25 delivery, free over £1,000', 500, 25, 'thousands with a comma: under the level pays the charge'],
  ['£25 delivery, free over £1,000', 1200, 0, 'thousands with a comma: over the level is free'],
  ['£40, free over £1,500.50', 1500.5, 0, 'thousands with a comma and pence'],
  ['£3.99, £5.99 next day', 10, 3.99, 'a comma between two charges is not a thousands comma'],
];
for (const [fee, price, want, why] of CASES) {
  const got = feeOf(fee, price);
  ok(got === want, `${JSON.stringify(fee)} on a £${price} item → ${want === null ? 'not known' : want === 0 ? 'free' : '£' + want}: ${why}${got === want ? '' : ' (got ' + got + ')'}`);
}

// A threshold promise with no price to compare (a caller that forgets the price) must never come back as free.
ok(feeOf('£3.99, free over £40', undefined) === 3.99 && feeOf('Free over £40', undefined) === null, 'no item price: the charge (or not known), never free');
ok(feeOf('£3.99, free over £40', '45') === 0, 'a price that arrives as text ("45") still compares as a number');
// Never negative, never NaN: whatever a shop types, the answer is null or a charge of £0 or more.
for (const odd of ['£', '££', 'free £', '£0', '£0.00 delivery', '-£3', '£3.999', 'Free! £', 'over £', 'free over £', '£1,', ',£1', 0, 1, true, {}, []]) {
  const v = feeOf(odd, 10);
  ok(v === null || (typeof v === 'number' && v >= 0 && Number.isFinite(v)), `odd wording ${JSON.stringify(odd)} gives a charge or "not known" (got ${v})`);
}
ok(feeOf('£0 delivery', 10) === 0 && feeOf('£0.00', 10) === 0, '"£0 delivery" is free');

// The shopper's page carries its own copy of feeOf (index.html has no imports). The two must give the same answer for every
// wording above: on 14 Dec they were letter-for-letter the same, so both had the same seven wrong answers. If one is ever
// changed without the other, the total on the page and the total the engine compares with would disagree.
const html = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
const src = (html.match(/function feeOf\(fee,price\)\{[\s\S]*?\n  \}/) || [])[0];
ok(!!src, 'index.html still has its own feeOf');
if (src) {
  const pageFee = new Function(src + '; return feeOf;')();
  const differ = CASES.filter(([fee, price]) => pageFee(fee, price) !== feeOf(fee, price)).map(c => JSON.stringify(c[0]));
  ok(differ.length === 0, 'the page’s feeOf and the engine’s feeOf agree on all ' + CASES.length + ' wordings' + (differ.length ? ' (differ on ' + differ.join(', ') + ')' : ''));
  // The page says "Free delivery on this item" when feeOf is 0 and the shop's words don't start with "free" (index.html, product card).
  const label = (fee, price) => (pageFee(fee, price) === 0 && !/^\s*free/i.test(fee) ? 'Free delivery on this item' : fee);
  ok(label('£3.99, free over £40', 45) === 'Free delivery on this item' && label('£3.99, free over £40', 19) === '£3.99, free over £40', 'the page says "Free delivery on this item" only when this item is over the shop’s level');
  ok(label('£3.99 or free collection', 10) === '£3.99 or free collection' && label('Delivery £4.99 (free returns)', 10) === 'Delivery £4.99 (free returns)', '14 Dec: free collection or free returns no longer turn into "Free delivery on this item"');
}

// Prices read from a shop's file (money): pounds and pence, thousands commas, never NaN.
ok(money('£1,299.00') === 1299 && money('12.50 GBP') === 12.5 && money('10') === 10 && money('£.99') === 99, 'money: "£1,299.00" is 1299, "12.50 GBP" is 12.5 (and "£.99" reads as 99: a price must start with a digit)');
ok(money('free') === null && money('') === null && money('POA') === null, 'money: words with no number give no price, so the item is not shown');
ok(money('1.999') === 2 && money('0.004') === 0, 'money: rounds to the penny');
// Last order times: "20:00" and "17:30" only. Anything else is refused on the sign-up form ("Write the time like 20:00").
ok(cutoffHour('20:00') === 20 && cutoffHour('17:30') === 17.5 && cutoffHour('9') === 9 && cutoffHour('0:00') === 0 && cutoffHour(20) === 20, 'cut-off: "20:00" is 20, "17:30" is 17.5, "0:00" is midnight (0, not "no cut-off")');
ok([cutoffHour('24:00'), cutoffHour('8pm'), cutoffHour('17.30'), cutoffHour(' 17:30'), cutoffHour(''), cutoffHour(null), cutoffHour('25')].every(v => v === null), 'cut-off: "24:00", "8pm", "17.30" and blanks are not times');
console.log(`\n${pass} passed, ${fail} failed`);
