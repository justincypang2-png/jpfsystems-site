// Variant copies in a feed (variantKey in api/engine/import.mjs). The Coes feed (116078, first imported
// 10:49 on 31 Dec 2026) writes one row per size or colour variant: its 25,000 rows held only 7,366 distinct
// name+price pairs, and "21oz Standard Flex Straw Cap Water Bottle" (Hydro Flask, £35) sat there 4 times with
// the same picture, differing only in aw_product_id. The worker shows at most one row per shop+name, so the
// copies never reached a shopper — they only spent the daily D1 write allowance (the tracker ran out of it at
// 12:52 that day) and filled the index's LIMIT 120 with repeats. The import now keeps one row per
// shop+name+price per feed; this file pins what counts as a copy and what must never be dropped.
import { productFrom, variantKey } from '../import.mjs';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); process.exitCode = 1; } };

// Two Coes rows as the feed held them on 31 Dec: same name, price and picture, different variant id.
const row = (id, extra = {}) => ({
  aw_product_id: id, merchant_name: 'Coes', product_name: '21oz Standard Flex Straw Cap Water Bottle',
  brand_name: 'Hydro Flask', category_name: 'Fitness', search_price: '35.00', currency: 'GBP',
  aw_deep_link: 'https://www.awin1.com/pclick.php?p=' + id + '&a=3181267&m=30645',
  merchant_image_url: 'https://cdn.shopify.com/s/files/1/0247/7952/2097/files/public_65dbfc13.png', ...extra,
});
const a = productFrom(row('45690320352'), 'Coes', '116078');
const b = productFrom(row('46000127872'), 'Coes', '116078');
ok(a && b && a.id !== b.id, 'the two variant rows are different products by id (so the id checks alone never caught them)');
ok(variantKey(a) === variantKey(b), 'same shop, name and price: the second variant row is a copy and is skipped');

// A same-named variant at a DIFFERENT price is a real offer (sizes often price differently) and must stay,
// so the cheapest row — the one the worker ranks first among same-scored rows — is never the one dropped.
const dearer = productFrom(row('45690320353', { search_price: '40.00' }), 'Coes', '116078');
ok(variantKey(a) !== variantKey(dearer), 'same name at a different price (£35 vs £40) is kept');

// Another shop selling the identically named product at the same price is a different offer, not a copy.
const elsewhere = productFrom(row('99', { merchant_name: 'IT-Supplies (UK)' }), 'IT-Supplies (UK)', '115000');
ok(variantKey(a) !== variantKey(elsewhere), 'the same name and price at another shop is kept');

// Case is no difference: feeds re-case names between runs, and SHOP|NAME|35 is the same offer as shop|name|35.
ok(variantKey({ shop: 'Coes', name: 'WALK SOCKS', price: 17 }) === variantKey({ shop: 'coes', name: 'Walk Socks', price: 17 }),
  'the key ignores case, as the worker\u2019s shop|name dedupe does');

console.log(`${pass} passed, ${fail} failed`);
