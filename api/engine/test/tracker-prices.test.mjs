// Prices the daily tracker reads for NoLag Direct, from the three places shops publish them: Shopify's product list
// (shopifyItem), schema.org Product data in a page (jsonLdProduct) and Open Graph price tags (ogProduct), all in
// api/engine/tracker.mjs. tracker.test.mjs checks that products are found and saved; this file is about the number itself,
// because these prices go straight into tracked_products and from there to shoppers.
// The cases marked "26 Dec" came back wrong on 26 Dec 2026 and are fixed in tracker.mjs (the price reader, num) with this file.
process.env.TRACKER_PACE_MS = '0';
const T = await import('../tracker.mjs');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); process.exitCode = 1; } };
const page = (offers, extra = {}) => T.jsonLdProduct('<script type="application/ld+json">' + JSON.stringify({ '@type': 'Product', name: 'Desk lamp', ...extra, offers }) + '</script>', 'https://s.test/p/lamp');
const gbp = (price, o = {}) => ({ price, priceCurrency: 'GBP', ...o });
const priceOf = v => { const r = page(gbp(v)); return r ? r.price : null; };

// ---------- schema.org Product data ----------
ok(priceOf('19.99') === 19.99 && priceOf(19.99) === 19.99 && priceOf('19.990') === 19.99 && priceOf('£19.99') === 19.99 && priceOf(' 19.99 ') === 19.99, 'a price as text, as a number, with a pound sign or spaces');
ok(priceOf('1,299.00') === 1299 && priceOf('1,299') === 1299 && priceOf('12,345.50') === 12345.5, 'thousands commas');
ok(priceOf('19,99') === 19.99 && priceOf('1299,00') === 1299, '26 Dec: "19,99" (a comma before the pence, as some WooCommerce shops write it) is £19.99; it was saved as £1,999');
ok(priceOf('-5') === null && priceOf('−5.00') === null, '26 Dec: a negative price is no price; "-5" was saved as £5');
ok(priceOf('10 - 20') === 10 && priceOf('10.00 - 20.00') === 10 && priceOf('10 to 20') === 10, '26 Dec: a range ("10 - 20") counts its lower price; its digits were run together and saved as £1,020');
ok(priceOf('1.299.00') === null && priceOf('1.299,00') === null, '26 Dec: "1.299,00" (continental thousands) can’t be read safely, so the product is skipped; it was saved as £1.30');
ok(priceOf('0') === null && priceOf('0.00') === null && priceOf('') === null && priceOf('POA') === null && priceOf(null) === null, 'no price, zero or "POA": the product is skipped');
ok(page({ price: '19.99', priceCurrency: 'EUR' }) === null && page({ price: '19.99', priceCurrency: 'USD' }) === null, 'a price in euros or dollars is never saved as pounds');
ok(page([{ price: '25', priceCurrency: 'EUR' }, gbp('21')]).price === 21, 'a page with a euro offer and a pound offer: the pound one');
ok(page({ price: '19.99' }).price === 19.99, 'no currency given on a UK shop’s page: taken as pounds');
ok(page({ '@type': 'AggregateOffer', lowPrice: '10', highPrice: '30', priceCurrency: 'GBP' }).price === 10, 'a price range (AggregateOffer): the low price');
ok(page({ priceSpecification: { price: '7.50' }, priceCurrency: 'GBP' }).price === 7.5, 'a price inside priceSpecification');
let r = page([gbp('8', { availability: 'https://schema.org/OutOfStock' }), gbp('12', { availability: 'https://schema.org/InStock' })]);
ok(r.price === 12 && r.stock === 'in', 'one size sold out at £8, another in stock at £12: the price is £12, the one that can be bought');
r = page(gbp('10', { availability: 'https://schema.org/OutOfStock' }));
ok(r.price === 10 && r.stock === 'out', 'everything sold out: saved as out of stock (so it is not shown), with its price kept for history');
ok(page(gbp('10'), { name: '' }) === null && T.jsonLdProduct('<script type="application/ld+json">{broken</script>', 'https://s.test/p') === null && T.jsonLdProduct('', 'https://s.test/p') === null, 'no name, broken data or an empty page: no product, no error');
r = T.jsonLdProduct('<script type="application/ld+json">' + JSON.stringify({ '@graph': [{ '@type': 'WebPage', name: 'Page' }, { '@type': ['Product', 'Thing'], name: 'Lamp &amp; shade', sku: 'L1', gtin13: '5012345678900', brand: { name: 'Lumo' }, offers: gbp('30') }] }) + '</script>', 'https://s.test/p/lamp');
ok(r && r.name === 'Lamp & shade' && r.price === 30 && r.key === 'L1' && r.gtin === '5012345678900' && r.brand === 'Lumo', 'a product inside an @graph list, with two types: name decoded, sku, barcode and brand read');

// ---------- Shopify's product list ----------
const shopify = variants => T.shopifyItem({ id: 1, handle: 'lamp', title: 'Lamp', variants }, 'https://s.test');
r = shopify([{ price: '14.99', compare_at_price: '19.99', available: true }, { price: '12.99', available: false }]);
ok(r.price === 14.99 && r.was === 19.99 && r.stock === 'in', 'the cheapest variant that can be bought (£14.99, was £19.99), not the sold-out £12.99 one');
r = shopify([{ price: '14.99', available: false }, { price: '12.99', available: false }]);
ok(r.price === 12.99 && r.stock === 'out', 'all variants sold out: out of stock');
ok(shopify([{ price: '0.00', available: true }, { price: '5.00', available: true }]).price === 5, 'a £0.00 variant (a free sample option) is not the price');
ok(shopify([{ price: '10', compare_at_price: '8', available: true }]).was === null && shopify([{ price: '10', compare_at_price: '10', available: true }]).was === null, 'a "compare at" price that isn’t higher is not shown as "was"');
ok(shopify([{ price: '1,299.00', available: true }]).price === 1299 && shopify([{ price: '-3.00', available: true }]) === null && shopify([]) === null && shopify([{ price: '', available: true }]) === null, 'thousands comma read; negative (26 Dec: was £3), blank or missing prices give no product');
ok(shopify([{ price: '9.99', available: true }]).url === 'https://s.test/products/lamp', 'the link is the product’s page on the shop’s own site');

// ---------- Open Graph price tags ----------
const og = meta => T.ogProduct('<html><head>' + Object.entries(meta).map(([k, v]) => `<meta property="${k}" content="${v}">`).join('') + '</head></html>', 'https://s.test/p/lamp');
ok(og({ 'og:title': 'Lamp', 'product:price:amount': '19.99', 'product:price:currency': 'GBP' }).price === 19.99 && og({ 'og:title': 'Lamp', 'product:price:amount': '19.99' }).price === 19.99, 'Open Graph: a pound price, with or without the currency tag');
ok(og({ 'og:title': 'Lamp', 'product:price:amount': '19.99', 'product:price:currency': 'EUR' }) === null, 'Open Graph: euros are skipped');
ok(og({ 'og:title': 'Lamp', 'product:price:amount': '19,99', 'product:price:currency': 'GBP' }).price === 19.99, '26 Dec: Open Graph "19,99" is £19.99; it was saved as £1,999');
ok(og({ 'og:title': 'Lamp', 'product:price:amount': '19.99', 'product:availability': 'oos' }).stock === 'out' && og({ 'og:title': 'Lamp', 'product:price:amount': '19.99', 'product:availability': 'instock' }).stock === 'in', 'Open Graph: "oos" is out of stock');
const ogStock = a => { const r = og({ 'og:title': 'Lamp', 'product:price:amount': '19.99', 'product:availability': a }); return r ? r.stock : null; };
ok(ogStock('unavailable') === 'out' && ogStock('not available') === 'out' && ogStock('out of stock') === 'out' && ogStock('available for order') === 'in' && ogStock('in stock') === 'in' && ogStock('preorder') === null,
  '26 Dec: Open Graph "unavailable" and "not available" are out of stock (they were saved as in stock: both contain "available"); a pre-order is skipped');
const avail = a => page(gbp('19.99', { availability: a })).stock;
ok(avail('https://schema.org/PreOrder') === 'out' && avail('PreOrder') === 'out' && avail('https://schema.org/BackOrder') === 'out' && avail('https://schema.org/OutOfStock') === 'out' && avail('https://schema.org/SoldOut') === 'out' && avail('https://schema.org/Discontinued') === 'out',
  '26 Dec: a schema.org PreOrder is not in stock (it was): it can’t arrive today or tomorrow. Back-order, sold out and discontinued are out too');
ok(avail('https://schema.org/InStock') === 'in' && avail('http://schema.org/LimitedAvailability') === 'in' && avail(undefined) === 'in', 'InStock, LimitedAvailability or no availability given: in stock');
ok(page([gbp('8', { availability: 'https://schema.org/PreOrder' }), gbp('12', { availability: 'https://schema.org/InStock' })]).price === 12, '26 Dec: a £8 pre-order beside a £12 in-stock offer: the price is £12, the one that can be bought now');
ok(og({ 'og:title': 'Lamp | Lumo Lighting', 'product:price:amount': '5' }).name === 'Lamp' && og({ 'product:price:amount': '5' }) === null, 'Open Graph: the shop’s name is cut from the end of the title; no title, no product');
console.log(`\n${pass} passed, ${fail} failed`);
