// A row of a Sell on Vefra shop's own file (Google Sheet, CSV, Google Shopping XML) becomes a product: fromRow, money,
// yesNo, parseCSV, googleRows, sheetLink, fileType and directProduct in api/engine/direct.mjs. direct.test.mjs runs one
// well-formed file end to end; this file is the awkward rows. A shop types these by hand, so the price column is where a
// wrong price would start. Cases marked "26 Dec" were wrong on 26 Dec 2026 and are fixed in direct.mjs with this file.
import * as D from '../direct.mjs';
import { sheetLink as importSheetLink } from '../import.mjs';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); process.exitCode = 1; } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- prices ----------
const price = (r) => { const x = D.fromRow({ title: 'Lamp', ...r }); return [x.price, x.was, x.currency]; };
ok(eq(price({ price: '32.00 GBP' }), [32, null, 'GBP']) && eq(price({ price: '£32' }), [32, null, 'GBP']) && eq(price({ price: '32' }), [32, null, 'GBP']), 'a price in pounds, written three ways');
ok(eq(price({ price: '32.00 GBP', sale_price: '8.00 GBP' }), [8, 32, 'GBP']), 'a sale price is the price, and the full price becomes "was"');
ok(eq(price({ price: '32.00 GBP', sale_price: '' }), [32, null, 'GBP']), 'an empty sale price column changes nothing');
ok(eq(price({ price: '1,299' }), [1299, null, 'GBP']) && eq(price({ price: '1,299.00' }), [1299, null, 'GBP']), 'thousands commas');
ok(eq(price({ price: 'From £12' }), [12, null, 'GBP']) && eq(price({ price: '12 GBP inc VAT' }), [12, null, 'GBP']), 'words around the number');
ok(price({ price: '32.00 EUR' })[2] === 'EUR' && price({ price: '€32.00' })[2] === 'EUR' && price({ price: '$32' })[2] === 'USD' && price({ price: 'USD 12' })[2] === 'USD', 'euros and dollars are recognised (directProduct then leaves the item out)');
ok(price({ price: '' })[0] === null && price({ price: 'POA' })[0] === null && price({})[0] === null, 'no number: no price, so the item is not shown');
ok(price({ price: '32,50' })[0] === 32.5 && D.money('4,99') === 4.99 && D.money('£1,50') === 1.5, '26 Dec: "32,50" (comma before the pence) is £32.50; it was read as £3,250');
ok(D.money('1,299') === 1299 && D.money('12,345,678') === 12345678 && D.money('1,299.50') === 1299.5, 'a comma before three digits is still thousands');
ok(price({ price: '-3' })[0] === null && D.money('- 3.50') === null, '26 Dec: a negative price is no price; "-3" was shown as £3');
ok(price({ price: '12.00', 'price (£)': '11' })[0] === 12 && price({ 'price (£)': '11' })[0] === 11 && price({ cost: '7' })[0] === 7, 'price columns in order: price, then "price (£)", "£", cost');
// was-prices: shown only when higher (directProduct)
const shop = { id: 's', name: 'Shop', host: 'shop.co.uk', delivery: 'next_day', cutoff: '20:00', fee: '£3', delivery_text: 'DPD' };
const dp = it => D.directProduct({ name: 'Lamp', price: 10, url: 'https://shop.co.uk/p', ...it }, shop);
ok(dp({ was: 15 }).was === 15 && dp({ was: 5 }).was === null && dp({ was: 10 }).was === null, 'a "was" price shows only when it is higher than the price');

// ---------- barcodes (gtinOf, directProduct) ----------
// 27 Dec 2026: fromRow read the shop's barcode column but directProduct dropped it, so a Direct shop could never join a
// same-product group (that morning every barcode in the products table came from the single Awin shop).
ok(D.gtinOf('5012345678900') === '5012345678900' && D.gtinOf('50123456') === '50123456' && D.gtinOf(' 501-2345 678900 ') === '5012345678900', 'EAN-13, EAN-8 and a spaced/hyphenated barcode are kept, cleaned');
ok(D.gtinOf('CLE5026') === '' && D.gtinOf('N/A') === '' && D.gtinOf('') === '' && D.gtinOf(null) === '' && D.gtinOf('12345') === '', 'seller codes, "N/A", blanks and wrong-length digits are not barcodes');
// 29 Dec 2026: 23,106 of the 86,933 feed barcodes were "012345678912" — GS1's sample number, which IT-Supplies writes
// where it has no real EAN — shared by thousands of different products, and the test shop's "0000000000024". A number
// thousands of products share identifies none of them, and those rows cut off every grouping trial that morning.
ok(D.gtinOf('012345678912') === '' && D.gtinOf('1234567890128') === '', 'the GS1 sample sequence a feed writes where it has no EAN (23,106 rows, 29 Dec) is not stored');
ok(D.gtinOf('0000000000024') === '' && D.gtinOf('11111111') === '', 'under 6 significant digits, or all one digit, is a placeholder, not a barcode');
ok(D.fromRow({ title: 'Lamp', price: '10', gtin: '5012345678900' }).barcode === '5012345678900', 'fromRow reads the barcode column (barcode, gtin, ean, upc)');
ok(dp({ barcode: '5012345678900' }).barcode === '5012345678900' && !('barcode' in dp({})) && !('barcode' in dp({ barcode: 'CLE5026' })), 'directProduct keeps a real barcode and sets nothing otherwise, so unchanged rows keep their hash');

// ---------- what can be shown (directProduct) ----------
ok(dp({}) && dp({}).speed === 'tomorrow' && dp({}).cutoff === 20 && dp({}).dfee === '£3' && dp({}).arrive === 'DPD', 'a good row carries the shop’s promise: next day, order by 20:00, £3, "DPD"');
ok(dp({ url: 'https://www.shop.co.uk/p' }) && dp({ url: 'https://sub.shop.co.uk/p' }), 'links on www. or another part of the shop’s own site are fine');
ok(dp({ url: 'https://evilshop.co.uk/p' }) === null && dp({ url: 'https://shop.co.uk.evil.com/p' }) === null && dp({ url: 'https://shop.co.uk@evil.com/p' }) === null && dp({ url: 'https://evil.com/?shop.co.uk' }) === null, 'links that only look like the shop’s site (evilshop.co.uk, shop.co.uk.evil.com, shop.co.uk@evil.com) are refused');
ok(dp({ url: 'http://shop.co.uk/p' }) === null && dp({ url: '' }) === null && dp({ url: 'javascript:alert(1)' }) === null, 'links must be https');
ok(dp({ currency: 'EUR' }) === null && dp({ price: 0 }) === null && dp({ price: null }) === null && dp({ price: -1 }) === null && dp({ stock: 'out' }) === null && dp({ name: '  ' }) === null, 'left out: not pounds, no price, sold out, no name');
ok(dp({ name: 'Gin glass' }) === null && dp({ cat: 'Vaping' }) === null && dp({ name: 'Original lamp' }) !== null, 'left out: alcohol, vapes ("Original" is not "gin")');
ok(dp({ img: 'http://x/y.jpg' }).img === '' && dp({ img: 'https://x/y.jpg' }).img === 'https://x/y.jpg', 'photos must be https too, or none is shown');
ok(dp({ id: 'a b/c' }).id === 'direct:s:a-b-c' && dp({}).id === dp({}).id && dp({}).id !== dp({ url: 'https://shop.co.uk/q' }).id && dp({ id: 'x'.repeat(300) }).id.length <= 120, 'ids: tidied, steady for the same row, different for a different link, never over 120 characters');
ok(D.directProduct({ name: 'Lamp', price: 10, url: 'https://shop.co.uk/p' }, { ...shop, delivery: 'same_day' }).speed === 'today' && D.directProduct({ name: 'Lamp', price: 10, url: 'https://shop.co.uk/p' }, { ...shop, delivery: 'standard', fee: '' }).speed === 'later', 'same-day shops are "today", standard delivery is "later"');
ok(D.directProduct({ name: 'Lamp', price: 10, url: 'https://shop.co.uk/p' }, { ...shop, fee: '' }).dfee === 'Delivery charge shown at checkout', 'a shop that gave no charge: "Delivery charge shown at checkout", never a made-up figure');

// ---------- stock words ----------
const STOCK = [['yes', 'in'], ['Y', 'in'], ['TRUE', 'in'], ['in stock', 'in'], ['in_stock', 'in'], ['available', 'in'], ['12', 'in'], ['5', 'in'],
  ['3', 'low'], ['Low stock', 'low'], ['limited', 'low'], ['few left', 'low'],
  ['no', 'out'], ['False', 'out'], ['0', 'out'], ['-2', 'out'], ['out of stock', 'out'], ['sold out', 'out'], ['unavailable', 'out'], ['discontinued', 'out'], ['preorder', 'out'], ['pre-order', 'out'], ['backorder', 'out'],
  // 26 Dec: "Not available" read as "not said", and "allow" as low stock because it contains "low".
  ['Not available', 'out'], ['not in stock', 'out'], ['back-order', 'out'], ['allow', null], ['Allowed', null], ['follow up', null],
  ['', null], [' ', null], ['made to order', null], ['ask in store', null]];
ok(STOCK.every(([v, want]) => D.yesNo(v) === want), 'stock column: yes/no, numbers (under 5 is "low", 0 is out), Google’s words, pre-order counts as out, unknown wording is "not said"' + (STOCK.every(([v, want]) => D.yesNo(v) === want) ? '' : ' — wrong: ' + STOCK.filter(([v, want]) => D.yesNo(v) !== want).map(x => x[0]).join(', ')));

// ---------- reading the file ----------
ok(eq(D.parseCSV('Name,Price\n"Lamp, brass","1,299.00"\n"He said ""hi""",5\n'), [{ name: 'Lamp, brass', price: '1,299.00' }, { name: 'He said "hi"', price: '5' }]), 'CSV: commas and doubled quotes inside quotes');
ok(eq(D.parseCSV('a;b\n1;2\n'), [{ a: '1', b: '2' }]) && eq(D.parseCSV('Name\tPrice\r\nLamp\t5\r\n\r\n'), [{ name: 'Lamp', price: '5' }]) && eq(D.parseCSV('Name|Price\nLamp|5'), [{ name: 'Lamp', price: '5' }]), 'CSV: semicolons, tabs, bars, Windows line ends, blank lines, no final line end');
ok(eq(D.parseCSV('\ufeffName,Price\nA,1'), [{ name: 'A', price: '1' }]) && eq(D.parseCSV(' NAME , Price (£) \nA,1'), [{ name: 'A', 'price (£)': '1' }]), 'CSV: Excel’s invisible first character and untidy headings');
ok(eq(D.parseCSV(''), []) && eq(D.parseCSV('Name,Price'), []) && eq(D.parseCSV('Name,Price\n"multi\nline",2\n'), [{ name: 'multi\nline', price: '2' }]) && eq(D.parseCSV('Name,Price\nA,1,extra\nB\n'), [{ name: 'A', price: '1' }, { name: 'B', price: '' }]), 'CSV: empty file, headings only, a line break inside quotes, too many or too few cells');
const xml = '<rss><channel><title>Shop feed</title><item><g:id>1</g:id><title>T &amp; U</title><g:title>G title</g:title><g:price>9.99 GBP</g:price><link>https://s/1</link><g:availability>out_of_stock</g:availability></item><item><title><![CDATA[A <b>]]></title><g:price>5 GBP</g:price><g:sale_price>4 GBP</g:sale_price></item></channel></rss>';
const g = D.googleRows(xml).map(D.fromRow);
ok(g.length === 2 && g[0].name === 'G title' && g[0].price === 9.99 && g[0].stock === 'out' && g[1].name === 'A <b>' && g[1].price === 4 && g[1].was === 5, 'Google Shopping XML: g: fields win over plain ones, CDATA and &amp; are decoded, sale price and availability are read; the channel’s own title is not a product');
ok(D.googleRows(xml, 1).length === 1 && D.googleRows('<rss></rss>').length === 0, 'Google Shopping XML: a limit on rows is kept; no items, no rows');
ok(eq(D.googleRows('<feed><entry><title>Atom</title><link href="https://s/a?x=1&amp;y=2"/><g:price>3.00 GBP</g:price></entry></feed>'), [{ title: 'Atom', price: '3.00 GBP', link: 'https://s/a?x=1&y=2' }]) && eq(D.googleRows('g:title\tg:price\nX\t1 GBP\n'), [{ title: 'X', price: '1 GBP' }]), 'Google Shopping as Atom (link in href) and as a tab-separated text file');
ok(D.fromRow({ name: 'A', title: 'B', description: 'C' }).name === 'A' && D.fromRow({ description: 'C' }).name === 'C' && D.fromRow({ 'product name': 'P', sku: 'S1', ean: '50123', make: 'M' }).id === 'S1', 'columns by many names: name before title before description; sku as id; ean as barcode; make as brand');

// ---------- which kind of file, and Google Sheets links ----------
const kinds = { 'https://s.co.uk/feed.xml': 'google', 'https://s.co.uk/a.txt': 'google', 'https://s.co.uk/feeds/google': 'google', 'https://s.co.uk/x?format=xml': 'google', 'https://s.co.uk/products.csv?x=1': 'sheet', 'https://docs.google.com/spreadsheets/d/x': 'sheet', 'https://s.co.uk/': 'shop', 'https://s.co.uk/collections/all': 'shop', 'https://s.co.uk/feedback': 'shop' };
ok(Object.entries(kinds).every(([u, k]) => D.fileType(u) === k), 'file kinds: .xml/.txt/feed links are Google Shopping files, .csv and Google Sheets are sheets, a plain shop address is read as Shopify/WooCommerce ("/feedback" is not a feed)');
for (const [who, link] of [['sign-up shops', D.sheetLink], ['local shops', importSheetLink]]) {
  ok(link('https://docs.google.com/spreadsheets/d/ABC_123/edit#gid=42') === 'https://docs.google.com/spreadsheets/d/ABC_123/export?format=csv&gid=42' && link('https://docs.google.com/spreadsheets/d/ABC/edit?usp=sharing') === 'https://docs.google.com/spreadsheets/d/ABC/export?format=csv', who + ': an ordinary Google Sheets link becomes its CSV download, keeping the tab (gid)');
  ok(link('https://docs.google.com/spreadsheets/d/e/2PACX/pubhtml') === 'https://docs.google.com/spreadsheets/d/e/2PACX/pub?output=csv' && link('https://docs.google.com/spreadsheets/d/e/2PACX/pub?gid=0&single=true&output=csv') === 'https://docs.google.com/spreadsheets/d/e/2PACX/pub?gid=0&single=true&output=csv', who + ': a "publish to web" link becomes CSV; one that already is CSV is left alone');
  // 26 Dec: the tab was dropped from published links, so a shop that published its second tab ("Prices") had its first tab read instead.
  ok(link('https://docs.google.com/spreadsheets/d/e/2PACX/pub?gid=5&single=true') === 'https://docs.google.com/spreadsheets/d/e/2PACX/pub?gid=5&single=true&output=csv' && link('https://docs.google.com/spreadsheets/d/e/2PACX/pubhtml?gid=5&single=true') === 'https://docs.google.com/spreadsheets/d/e/2PACX/pub?gid=5&single=true&output=csv', who + ': 26 Dec: a published link to one tab (gid=5) keeps that tab; the first tab was read instead');
  ok(link('https://shop.co.uk/feed.csv') === 'https://shop.co.uk/feed.csv' && link('  https://shop.co.uk/feed.csv ') === 'https://shop.co.uk/feed.csv', who + ': any other link is left as it is');
}
console.log(`\n${pass} passed, ${fail} failed`);
