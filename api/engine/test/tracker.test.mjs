// Tests for NoLag's own product tracker: reading Shopify lists and structured data, politeness (robots.txt, refusals),
// saving with price history, items no longer listed, and which shops it may read.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.TRACKER_PACE_MS = '0';
const DBFILE = join(tmpdir(), 'nolag-tracker-test.sqlite'); try { rmSync(DBFILE); } catch {}
process.env.LOCAL_DB = DBFILE;
const db = new DatabaseSync(DBFILE);
for (const s of readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(x => x.trim()).filter(Boolean)) db.exec(s);
const T = await import('../tracker.mjs');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } };

// ---------- reading ----------
const base = 'https://shop.test';
const it = T.shopifyItem({ id: 7, title: 'Brass <b>kettle</b>', handle: 'brass-kettle', vendor: 'Kettle Co', product_type: 'Kitchen',
  variants: [{ price: '45.00', available: false, compare_at_price: null }, { price: '39.50', available: true, compare_at_price: '49.00', sku: 'K-1' }] }, base);
ok(it.price === 39.5 && it.was === 49 && it.stock === 'in' && it.name === 'Brass kettle' && it.url === 'https://shop.test/products/brass-kettle' && it.sku === 'K-1', 'Shopify: cheapest variant you can buy, was-price, link, no HTML');
ok(T.shopifyItem({ id: 8, title: 'Sold out mug', handle: 'mug', variants: [{ price: '9', available: false }] }, base).stock === 'out', 'Shopify: nothing to buy means out of stock');
ok(!('img' in it) && !('image' in it) && !('description' in it), 'facts only: no photo or description is kept');

// Barcodes from Shopify lists (27 Dec 2026): gtin was hard-coded null, so the grouping trials that day (08:17 to 12:17)
// all logged withBarcode: 0 from tracked rows. The picked variant's barcode is kept when it is a plausible GTIN.
const bc = T.shopifyItem({ id: 9, title: 'SD card', handle: 'sd', variants: [
  { price: '12.00', available: true, barcode: '5055150290073' }, { price: '19.00', available: true, barcode: '0619659147693' }] }, base);
ok(bc.gtin === '5055150290073' && bc.price === 12, 'Shopify: the picked (cheapest buyable) variant\'s barcode is stored as gtin');
ok(T.shopifyItem({ id: 10, title: 'Mug', handle: 'mug2', variants: [{ price: '9', available: true, barcode: 'N/A' }] }, base).gtin === null, 'Shopify: "N/A" in the barcode field is not a barcode');
ok(T.shopifyItem({ id: 11, title: 'Pen', handle: 'pen', variants: [{ price: '2', available: true, barcode: 'CLE5026' }] }, base).gtin === null, 'Shopify: a seller code in the barcode field is not a barcode');
ok(T.shopifyItem({ id: 12, title: 'Cap', handle: 'cap', variants: [{ price: '8', available: true }] }, base).gtin === null, 'Shopify: no barcode field means gtin stays null');

// Entity decoding: real tracked_products rows found in the 15 Dec overnight check (01:30) still carried entities shoppers would
// see verbatim — biketart "Shimano&#174;", buykingston "11&#039;&#039;", lakeland "Pur&eacute;e", tuffspot "&amp;" (encoded twice).
ok(T.clean('HR-15 wrench for Shimano&#174; rear thru-ax') === 'HR-15 wrench for Shimano® rear thru-ax', 'names: numeric entity &#174; becomes ®');
ok(T.clean('iPad Pro 11&#039;&#039; 2018-2022') === 'iPad Pro 11’’ 2018-2022', 'names: &#039; becomes a curly apostrophe, as &#39; did before');
ok(T.clean('Magimix 5200 Mash & Pur&eacute;e Kit') === 'Magimix 5200 Mash & Purée Kit', 'names: named accent &eacute; becomes é');
ok(T.clean('Glitter Glue &amp;amp; 50PC Felt Tip Pen Set') === 'Glitter Glue & 50PC Felt Tip Pen Set', 'names: a name encoded twice at the source still comes out with a plain &');
ok(T.clean('A &#x2122; mark') === 'A ™ mark', 'names: hex entities decode too');
ok(T.clean('Safe &amp;lt;b&amp;gt;name&amp;lt;/b&amp;gt;') === 'Safe name', 'names: tags revealed by decoding are stripped, never kept');
ok(T.clean('Fish &chips; and &unknownent;') === 'Fish &chips; and &unknownent;', 'names: an unknown entity is left alone, not eaten');

// Mojibake: real tracked_products rows found in the 16 Dec overnight check (01:35). The shops' own stored text was UTF-8 decoded
// once as Windows-1252/Latin-1 at the shop's end — Shopify served it as-is — so shoppers would have seen "AttachÃ©" and "â€“".
ok(T.clean('Tenba Transport Air Case AttachÃ© 2520') === 'Tenba Transport Air Case Attaché 2520', 'names: Ã© (productiongear, 16 Dec) becomes é');
ok(T.clean('61001 LLU/LLB â€“ ABEC 5') === '61001 LLU/LLB – ABEC 5', 'names: â€“ (biketart, 16 Dec) becomes an en dash');
ok(T.clean('SmallHD Camera Control Kit for REDÂ® DSMC2â¢ (Cine 7)') === 'SmallHD Camera Control Kit for RED® DSMC2™ (Cine 7)', 'names: Â® becomes ® and the Latin-1-shortened â¢ becomes ™ (productiongear, 16 Dec)');
ok(T.clean('NiSi Cinema 4Ã5.65â³ Rotating True Color PL Polariser') === 'NiSi Cinema 4×5.65″ Rotating True Color PL Polariser', 'names: a bare Ã between digits is a dropped × and â³ a dropped ″ (productiongear, 16 Dec)');
ok(T.clean('Nanlite Projection with Attach Bowens - 36Â° Lens') === 'Nanlite Projection with Attach Bowens - 36° Lens', 'names: Â° becomes ° (productiongear, 16 Dec)');
ok(T.clean('Naïve café crème — 2m') === 'Naïve café crème — 2m', 'names: real accents and dashes pass through untouched');

const page = `<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"BreadcrumbList"},{"@type":"Product","name":"Golf umbrella","sku":"U-9","gtin13":"5012345678900","brand":{"@type":"Brand","name":"Fulton"},
  "offers":[{"@type":"Offer","price":"29.99","priceCurrency":"GBP","availability":"https://schema.org/InStock","url":"https://shop.test/p/golf"},{"@type":"Offer","price":"20","priceCurrency":"EUR"}]}]}</script>`;
const j = T.jsonLdProduct(page, 'https://shop.test/p/golf');
ok(j && j.name === 'Golf umbrella' && j.price === 29.99 && j.brand === 'Fulton' && j.gtin === '5012345678900' && j.stock === 'in', 'structured data: name, GBP price, brand, barcode, stock');
ok(T.jsonLdProduct('<script type="application/ld+json">{"@type":"Product","name":"X","offers":{"@type":"AggregateOffer","lowPrice":"12.5","priceCurrency":"GBP","availability":"OutOfStock"}}</script>', 'u').price === 12.5, 'structured data: price ranges use the lowest price');
ok(T.jsonLdProduct('<script type="application/ld+json">{"@type":"Product","name":"Y","offers":{"price":"10","priceCurrency":"USD"}}</script>', 'u') === null, 'prices not in pounds are left out');
// 1 Jan 2027: the JSON-LD gtin fields go through gtinOf like every other route — a 1 Jan read found 500 of the 6,944
// stored gtins were seller codes ("CLE5026" on PermaJet paper) or 9-10 digit internal IDs stored by this path alone.
ok(T.jsonLdProduct('<script type="application/ld+json">{"@type":"Product","name":"Paper","gtin13":"CLE5026","offers":{"price":"20","priceCurrency":"GBP"}}</script>', 'u').gtin === null, 'structured data: a seller code in a gtin field is not a barcode');
ok(T.jsonLdProduct('<script type="application/ld+json">{"@type":"Product","name":"Lamp","gtin":"1000002600","offers":{"price":"15","priceCurrency":"GBP"}}</script>', 'u').gtin === null, 'structured data: a 10-digit internal ID in a gtin field is not a barcode');
ok(T.jsonLdProduct('<script type="application/ld+json">{"@type":"Product","name":"Umbrella","gtin13":"5012345678900","offers":{"price":"29.99","priceCurrency":"GBP"}}</script>', 'u').gtin === '5012345678900', 'structured data: a real EAN-13 in a gtin field is kept');
ok(T.sitemapLocs('<urlset><url><loc>https://shop.test/product/a</loc></url><url><loc> https://shop.test/about </loc></url></urlset>').length === 2 && T.isIndex('<sitemapindex>') && T.looksLikeProduct('https://shop.test/product/a') && !T.looksLikeProduct('https://shop.test/category/a/'), 'sitemaps: pages, indexes and product-looking addresses');

// ---------- a fake web ----------
let web = {}, asked = [];
globalThis.fetch = async (u) => { const url = String(u); asked.push(url); const r = web[url] ?? web[url.split('?')[0]];
  if (!r) return new Response('not here', { status: 404 }); const [status, body, type] = typeof r === 'function' ? r(url) : r;
  return new Response(body, { status, headers: { 'content-type': type || 'text/plain' } }); };
const prod = (n, price, available = true) => ({ id: n, title: 'Item ' + n, handle: 'item-' + n, vendor: 'V', variants: [{ price: String(price), available }] });
const pageOf = list => [200, JSON.stringify({ products: list }), 'application/json'];

web['https://shop.test/robots.txt'] = [200, 'User-agent: *\nDisallow: /cart\nDisallow: /checkout'];
web['https://shop.test/products.json'] = url => url.includes('page=1') ? pageOf(Array.from({ length: 250 }, (_, i) => prod(i + 1, 10 + i))) : url.includes('page=2') ? pageOf([prod(251, 5), prod(252, 6), prod(253, 7)]) : pageOf([]);
const shop = { id: 'shoptest', name: 'Shop Test', site: 'https://shop.test/' };
let res = await T.trackShop(shop);
ok(res.status === 'ok' && res.method === 'shopify' && res.items.length === 253, 'Shopify shop: reads every page of its public list (253 products over 2 pages)');
// 28 Dec 2026: the list never sends barcodes, so a bounded daily slice of /products/<handle>.js pages (which do) is read too.
ok(asked.filter(u => /\/products\/item-\d+\.js$/.test(u)).length <= T.MAX_ENRICH, `Shopify shop: at most ${T.MAX_ENRICH} barcode pages are read on top of the list`);
ok(!asked.some(u => /\/products\/item-\d+$/.test(u)), 'never opens individual product HTML pages on a Shopify shop');
const now1 = '2026-12-07T01:00:00.000Z';
let n = await T.save(shop, res, now1);
ok(n.added === 253 && db.prepare("SELECT COUNT(*) AS c FROM tracked_prices").get().c === 253, 'first run: 253 new products, each with its first price');

web['https://shop.test/products.json'] = url => url.includes('page=1') ? pageOf([prod(1, 8.5), prod(2, 11, false), ...Array.from({ length: 200 }, (_, i) => prod(i + 3, 12 + i))]) : pageOf([]);
res = await T.trackShop(shop); const now2 = '2026-12-08T01:00:00.000Z'; n = await T.save(shop, res, now2);
const p1 = db.prepare("SELECT price, stock, last_changed FROM tracked_products WHERE id = 'shoptest:1'").get();
ok(n.changed === 2 && p1.price === 8.5 && p1.last_changed === now2, 'next run: a price cut and a sell-out are saved as changes');
ok(db.prepare("SELECT COUNT(*) AS c FROM tracked_prices WHERE pid = 'shoptest:1'").get().c === 2, 'and the price history keeps both prices');
ok(n.removed === 51 && db.prepare("SELECT COUNT(*) AS c FROM tracked_products WHERE shop = 'shoptest' AND stock = 'gone'").get().c === 51, 'items the shop no longer lists are marked gone, not deleted');

// a third run with nothing changed writes almost nothing (just the run's own row)
res = await T.trackShop(shop); n = await T.save(shop, res, '2026-12-08T13:00:00.000Z');
ok(n.added === 0 && n.changed === 0 && n.writes === 1, 'a run where nothing changed writes only its own run row');

web['https://shop.test/products.json'] = [429, 'slow down'];
res = await T.trackShop(shop); n = await T.save(shop, res, '2026-12-09T01:00:00.000Z');
ok(res.status === 'refused' && n.removed === 0 && db.prepare("SELECT COUNT(*) AS c FROM tracked_products WHERE shop = 'shoptest' AND stock = 'gone'").get().c === 51, 'a shop that says slow down: NoLag stops and changes nothing');
ok(db.prepare("SELECT status FROM tracker_runs ORDER BY id DESC").get().status === 'refused', 'and the refusal is recorded');

// robots.txt says no to the product list, and no to product pages: nothing is read
asked = [];
web['https://shop2.test/robots.txt'] = [200, 'User-agent: *\nDisallow: /products\nDisallow: /p/\nSitemap: https://shop2.test/sitemap.xml'];
web['https://shop2.test/sitemap.xml'] = [200, '<urlset><url><loc>https://shop2.test/p/one</loc></url></urlset>'];
web['https://shop2.test/p/one'] = [200, page];
res = await T.trackShop({ id: 'shop2', name: 'Shop 2', site: 'https://shop2.test' });
ok(res.items.length === 0 && !asked.some(u => /products\.json|\/p\/one/.test(u)), 'robots.txt rules are obeyed: forbidden paths are never opened');

// a shop with a product sitemap and structured data
web['https://shop3.test/robots.txt'] = [200, 'User-agent: *\nDisallow: /basket\nSitemap: https://shop3.test/sitemap_index.xml'];
web['https://shop3.test/sitemap_index.xml'] = [200, '<sitemapindex><sitemap><loc>https://shop3.test/product-sitemap.xml</loc></sitemap><sitemap><loc>https://shop3.test/page-sitemap.xml</loc></sitemap></sitemapindex>'];
web['https://shop3.test/product-sitemap.xml'] = [200, '<urlset><url><loc>https://shop3.test/p/golf</loc></url><url><loc>https://shop3.test/p/mini</loc></url></urlset>'];
web['https://shop3.test/p/golf'] = [200, page];
web['https://shop3.test/p/mini'] = [200, '<script type="application/ld+json">{"@type":"Product","name":"Mini umbrella","offers":{"price":"12.00","priceCurrency":"GBP","availability":"InStock"}}</script>'];
res = await T.trackShop({ id: 'shop3', name: 'Shop 3', site: 'https://shop3.test' });
ok(res.method === 'sitemap' && res.items.length === 2 && res.items.some(x => x.name === 'Mini umbrella' && x.price === 12), 'other shops: product sitemap, then each page’s structured data');

web['https://shop4.test/robots.txt'] = [200, ''];
web['https://shop4.test/products.json'] = [403, '<title>Just a moment...</title>'];
res = await T.trackShop({ id: 'shop4', name: 'Shop 4', site: 'https://shop4.test' });
ok(res.status === 'refused' && res.items.length === 0, 'a bot check or 403: NoLag leaves the shop alone');

// a WordPress shop with no structured data, but Open Graph price tags (like Umbrella Heaven)
const ogPage = '<meta property="og:title" content="Clear dome umbrella | Umbrella Shop" /><meta property="og:url" content="https://shop10.test/product/dome/" /><meta property="product:price:amount" content="24.99" /><meta property="product:price:currency" content="GBP" />';
const og = T.ogProduct(ogPage, 'https://shop10.test/product/dome/');
ok(og && og.price === 24.99 && og.name === 'Clear dome umbrella' && og.stock === 'in', 'Open Graph fallback: price, name without the shop suffix, in stock');
ok(T.ogProduct('<meta property="product:price:amount" content="10" /><meta property="product:price:currency" content="EUR" /><meta property="og:title" content="X" />', 'u') === null, 'Open Graph fallback: prices not in pounds are left out');
web['https://shop10.test/robots.txt'] = [200, 'User-agent: *\nDisallow: /wp-admin/'];
web['https://shop10.test/sitemap.xml'] = [200, '<sitemapindex><sitemap><loc>https://shop10.test/wp-sitemap-products-1.xml</loc></sitemap></sitemapindex>'];
web['https://shop10.test/wp-sitemap-products-1.xml'] = [200, '<urlset><url><loc>https://shop10.test/product/dome/</loc></url></urlset>'];
web['https://shop10.test/product/dome/'] = [200, ogPage];
res = await T.trackShop({ id: 'shop10', name: 'Shop 10', site: 'https://shop10.test' });
ok(res.items.length === 1 && res.items[0].price === 24.99, 'a shop with only Open Graph tags is still read');

// a WordPress shop whose robots.txt names no sitemap: NoLag tries the usual address
web['https://shop5.test/robots.txt'] = [200, 'User-agent: *\nDisallow: /wp-admin/'];
web['https://shop5.test/sitemap.xml'] = [200, '<sitemapindex><sitemap><loc>https://shop5.test/post-sitemap.xml</loc></sitemap><sitemap><loc>https://shop5.test/product-sitemap.xml</loc></sitemap></sitemapindex>'];
web['https://shop5.test/product-sitemap.xml'] = [200, '<urlset><url><loc>https://shop5.test/product/mini/</loc></url></urlset>'];
web['https://shop5.test/product/mini/'] = web['https://shop3.test/p/mini'];
asked = []; res = await T.trackShop({ id: 'shop5', name: 'Shop 5', site: 'https://shop5.test' });
ok(res.items.length === 1 && res.complete && !asked.includes('https://shop5.test/post-sitemap.xml'), 'no sitemap named: finds /sitemap.xml, reads only the product sitemap, skips blog posts');

// a shop whose one sitemap mixes products and category pages (product addresses don't say "product"): pages with pictures first
web['https://shop6.test/robots.txt'] = [200, 'User-agent: *\nDisallow: /checkout\nSitemap: https://shop6.test/media/sitemap-all.xml'];
web['https://shop6.test/media/sitemap-all.xml'] = [200, '<urlset><url><loc>https://shop6.test/bird-feeders</loc></url><url><loc>https://shop6.test/blog/winter</loc></url><url><loc>https://shop6.test/robin-nest-box</loc><image:image><image:loc>https://shop6.test/i.jpg</image:loc></image:image></url></urlset>'];
web['https://shop6.test/robin-nest-box'] = [200, '<script type="application/ld+json">{"@type":"Product","name":"Robin nest box","offers":{"price":"18.99","priceCurrency":"GBP"}}</script>'];
web['https://shop6.test/bird-feeders'] = [200, '<h1>Bird feeders</h1>'];
asked = []; res = await T.trackShop({ id: 'shop6', name: 'Shop 6', site: 'https://shop6.test' });
ok(res.items.length === 1 && res.items[0].name === 'Robin nest box' && asked.indexOf('https://shop6.test/robin-nest-box') < asked.indexOf('https://shop6.test/bird-feeders') && !asked.includes('https://shop6.test/blog/winter'), 'mixed sitemap: reads pages with pictures first, never blog pages');

// a shop that moves visitors from www. to no www.: its sitemap addresses still count
web['https://www.shop7.test/robots.txt'] = [200, 'User-agent: *\nDisallow: /wp-admin/'];
web['https://www.shop7.test/sitemap.xml'] = [200, '<urlset><url><loc>https://shop7.test/product/mini/</loc></url></urlset>'];
web['https://shop7.test/product/mini/'] = web['https://shop3.test/p/mini'];
res = await T.trackShop({ id: 'shop7', name: 'Shop 7', site: 'https://www.shop7.test' });
ok(res.items.length === 1 && T.sameSite('https://www.a.test/x', 'https://a.test') && !T.sameSite('https://b.test', 'https://a.test'), 'www. and no www. count as the same shop');
web['https://shop8.test/robots.txt'] = [200, 'Sitemap: https://shop8.test/s.xml'];
web['https://shop8.test/s.xml'] = [200, '<urlset>' + Array.from({ length: 40 }, (_, i) => `<url><loc>https://shop8.test/thing-${i}</loc></url>`).join('') + '</urlset>'];
for (let i = 0; i < 40; i++) web[`https://shop8.test/thing-${i}`] = [i % 2 ? 404 : 200, '<p>hello</p>'];
res = await T.trackShop({ id: 'shop8', name: 'Shop 8', site: 'https://shop8.test' });
ok(res.status === 'empty' && /200×15, 404×15; 0 had structured data/.test(res.note), 'a shop that gives nothing says what it sent back: ' + res.note);

// a sitemap with a block of 40 category pages before the products: the reader still reaches the products
web['https://shop9.test/robots.txt'] = [200, 'Sitemap: https://shop9.test/s.xml'];
web['https://shop9.test/s.xml'] = [200, '<urlset>' + Array.from({ length: 40 }, (_, i) => `<url><loc>https://shop9.test/feeders/type-${i}.html</loc></url>`).join('') + Array.from({ length: 20 }, (_, i) => `<url><loc>https://shop9.test/feeder-${i}.html</loc></url>`).join('') + '</urlset>'];
for (let i = 0; i < 40; i++) web[`https://shop9.test/feeders/type-${i}.html`] = [200, '<script type="application/ld+json">{"@type":"BreadcrumbList"}</script>'];
for (let i = 0; i < 20; i++) web[`https://shop9.test/feeder-${i}.html`] = [200, `<script type="application/ld+json">{"@type":"Product","name":"Feeder ${i}","offers":[{"@type":"Offer","price":${10 + i},"priceCurrency":"GBP","availability":"https://schema.org/InStock"}]}</script>`];
res = await T.trackShop({ id: 'shop9', name: 'Shop 9', site: 'https://shop9.test' });
ok(res.items.length === 20, 'a block of category pages at the start of a sitemap doesn’t stop the reader (' + res.items.length + ' of 20 products)');

// more products than one run reads: it reads a different slice each day and doesn't mark the unread ones gone
const big = Array.from({ length: 10 }, (_, i) => i);
ok(T.sliceForToday(big, 4, 0).join() === '0,1,2,3' && T.sliceForToday(big, 4, 1).join() === '4,5,6,7' && T.sliceForToday(big, 4, 2).join() === '8,9,0,1', 'long lists are read in daily slices that cover everything');
const capShop = { id: 'capshop', name: 'Cap', site: 'https://cap.test' };
web['https://cap.test/robots.txt'] = [404, ''];
web['https://cap.test/products.json'] = pageOf([prod(1, 5), prod(2, 6)]);
await T.save(capShop, await T.trackShop(capShop), '2026-12-07T02:00:00.000Z');
n = await T.save(capShop, { shop: 'capshop', method: 'shopify', status: 'ok', complete: false, note: 'capped', items: [T.shopifyItem(prod(1, 5), 'https://cap.test')] }, '2026-12-08T02:00:00.000Z');
ok(n.removed === 0 && db.prepare("SELECT stock FROM tracked_products WHERE id = 'capshop:2'").get().stock === 'in', 'a partial read never marks unread products as gone');

// the daily database allowance: a big new shop is loaded over several runs, and changes come before new products
const bigShop = { id: 'bigshop', name: 'Big', site: 'https://big.test' };
const bigList = Array.from({ length: 30 }, (_, i) => T.shopifyItem(prod(1000 + i, 10 + i), 'https://big.test'));
n = await T.save(bigShop, { shop: 'bigshop', method: 'shopify', status: 'ok', complete: true, items: bigList }, '2026-12-07T03:00:00.000Z', 50);
ok(n.added === 10 && n.skipped === 20 && /held back/.test(db.prepare("SELECT note FROM tracker_runs ORDER BY id DESC").get().note), 'over the allowance: 10 of 30 new products saved, the rest held back and noted');
bigList[0].price = 1; n = await T.save(bigShop, { shop: 'bigshop', method: 'shopify', status: 'ok', complete: true, items: bigList }, '2026-12-08T03:00:00.000Z', 50);
ok(n.changed === 1 && n.added === 9 && n.removed === 0, 'next run: the price change first, then the next new products, and nothing marked gone while some are held back');
// Cloudflare counts each index entry as a row written: the costs must match the real indexes, or the allowance is overspent
// (on 8 and 9 Dec 2026 a "40,000 row" run really wrote about 100,000 and used up the whole day's database allowance)
// A partial index (idx_tracked_gtin, 26 Dec) is left out of the per-row cost: it holds only rows with a barcode (about
// 1,800 of 190,000 on 26 Dec), so it costs an extra write only on those rows, which the allowance's slack covers.
const idx = t => db.prepare(`PRAGMA index_list(${t})`).all().filter(i => !i.partial).length;
ok(T.COST.fresh === (1 + idx('tracked_products')) + (1 + idx('tracked_prices')) && T.COST.change === 2 + (1 + idx('tracked_prices')) && T.COST.refresh === 2,
  'write costs count index entries the way Cloudflare does (new product 5, change 4, refresh 2)');
const tiny = Array.from({ length: 5 }, (_, i) => T.shopifyItem(prod(2000 + i, 10 + i), 'https://tiny.test'));
n = await T.save({ id: 'tinyshop', name: 'Tiny', site: 'https://tiny.test' }, { shop: 'tinyshop', method: 'shopify', status: 'ok', complete: true, items: tiny }, '2026-12-09T03:00:00.000Z', 12);
ok(n.added === 2 && n.used <= 12 + T.COST.run, 'a small allowance is never overspent');
tiny.forEach(t => t.price += 1); n = await T.save({ id: 'tinyshop', name: 'Tiny', site: 'https://tiny.test' }, { shop: 'tinyshop', method: 'shopify', status: 'ok', complete: true, items: tiny }, '2026-12-10T03:00:00.000Z', 4);
ok(n.changed === 1 && n.skipped >= 1, 'changes are limited by the allowance too (they used to be saved without limit)');

// Barcode backfill (27 Dec 2026): a Shopify row saved before the barcode fix has gtin NULL; when the same unchanged item is
// re-read now carrying a barcode, the row must be refreshed rather than wait weeks for a price move (the grouping trials on
// 27 Dec, 08:17 to 12:17, all logged withBarcode: 0 from tracked rows). A later read with the same barcode changes nothing.
const bcShop = { id: 'bcshop', name: 'BC', site: 'https://bc.test' };
const bcItem = () => T.shopifyItem(prod(3000, 15), 'https://bc.test');
await T.save(bcShop, { shop: 'bcshop', method: 'shopify', status: 'ok', complete: true, items: [bcItem()] }, '2026-12-26T03:00:00.000Z');
const withBc = { ...bcItem(), gtin: '5055150290073' };
await T.save(bcShop, { shop: 'bcshop', method: 'shopify', status: 'ok', complete: true, items: [withBc] }, '2026-12-27T03:00:00.000Z');
ok(db.prepare("SELECT gtin FROM tracked_products WHERE id = 'bcshop:3000'").get().gtin === '5055150290073', 'a newly read barcode lands on an otherwise unchanged row');
n = await T.save(bcShop, { shop: 'bcshop', method: 'shopify', status: 'ok', complete: true, items: [{ ...bcItem(), gtin: '5055150290073' }] }, '2026-12-28T03:00:00.000Z');
ok(n.used === T.COST.run, 'the same barcode again writes nothing');

// A stored barcode outlives a read without one (28 Dec 2026): Shopify lists never send barcodes (only the daily enrichment
// slice does), so before this, the first price change after an enrichment wiped the row's gtin back to NULL.
n = await T.save(bcShop, { shop: 'bcshop', method: 'shopify', status: 'ok', complete: true, items: [{ ...bcItem(), price: 12 }] }, '2026-12-29T03:00:00.000Z');
const kept = db.prepare("SELECT gtin, price FROM tracked_products WHERE id = 'bcshop:3000'").get();
ok(n.changed === 1 && kept.price === 12 && kept.gtin === '5055150290073', 'a price change read without a barcode keeps the stored one');

// ---------- barcode pages (28 Dec 2026) ----------
// The public list's rows never carry the variants' barcode field (11,915 rows inserted 27-28 Dec from sailingchandlery,
// houseofslippers and others all had sku but no gtin); Shopify documents barcode on /products/<handle>.js, so a bounded,
// rotating slice of those pages fills gtin for single-variant products.
{
  const mk = (n, extra = {}) => ({ ...T.shopifyItem(prod(n, 10), 'https://e.test'), ...extra });
  const items = [mk(1), mk(2), mk(3, { variants: 2 }), mk(4, { gtin: '5055150290073' })];
  const calls = [];
  const fakeGet = async url => { calls.push(url);
    return url.endsWith('/products/item-1.js') ? { status: 200, text: JSON.stringify({ variants: [{ barcode: '5012345678900' }] }) }
      : url.endsWith('/products/item-2.js') ? { status: 200, text: JSON.stringify({ variants: [{ barcode: 'N/A' }] }) }
      : { status: 404, text: '' }; };
  const got = await T.enrichGtins(items, 'https://e.test', fakeGet, () => true, 0);
  ok(got === 1 && items[0].gtin === '5012345678900', 'barcode pages: a single-variant product without one gets its barcode from /products/<handle>.js');
  ok(items[1].gtin === null && items[2].gtin === null && items[3].gtin === '5055150290073', 'barcode pages: "N/A" stays out, multi-variant rows and known barcodes are left alone');
  ok(!calls.some(u => /item-3\.js|item-4\.js/.test(u)), 'barcode pages: only products that need one are asked about');
  ok(await T.enrichGtins([mk(5)], 'https://e.test', fakeGet, () => false, 0) === 0, 'barcode pages: robots rules are checked for each page');
  let threw = 0; const refusing = async () => { threw++; throw new Error('the shop turned NoLag away'); };
  const left = [mk(6), mk(7)];
  ok(await T.enrichGtins(left, 'https://e.test', refusing, () => true, 0) === 0 && threw === 1 && left[0].gtin === null, 'barcode pages: a refusal stops the extra reads at once, keeping the list already read');
  const many = Array.from({ length: T.MAX_ENRICH + 20 }, (_, i) => mk(100 + i)); // always bigger than the cap, so the cap is what's tested (29 Dec 2026: the cap rose 40 -> 120 and a fixed 60 stopped exercising it)
  const countGet = async url => ({ status: 404, text: '', u: url });
  const callsBefore = calls.length; await T.enrichGtins(many, 'https://e.test', async u => (calls.push(u), countGet(u)), () => true, 0);
  ok(calls.length - callsBefore === T.MAX_ENRICH, `barcode pages: a big shop is asked about at most ${T.MAX_ENRICH} products a run, the rest on later days`);
}

// ---------- which shops ----------
const scan = (id, overall, daysOld = 1) => db.prepare('INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES (?, ?, ?)').run('permscan|' + id, new Date().toISOString(), JSON.stringify({ id, overall, checked: new Date(Date.now() - daysOld * 864e5).toISOString() }));
const route = (id, fit = 1, hidden = 0) => db.prepare('INSERT OR REPLACE INTO shop_routes (id, name, site, direct_fit, hidden) VALUES (?, ?, ?, ?, ?)').run(id, id.toUpperCase(), 'https://' + id + '.test', fit, hidden);
route('green1'); scan('green1', 'green');
route('red1'); scan('red1', 'red');
route('amber1'); scan('amber1', 'amber');
route('old1'); scan('old1', 'green', 20);
route('big1', 0); scan('big1', 'green');
route('hid1', 1, 1); scan('hid1', 'green');
db.prepare("INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES ('permscan|summary', ?, '{}')").run(new Date().toISOString());
const list = await T.shopsToTrack();
ok(list.length === 1 && list[0].id === 'green1', 'only green, recently checked, small shops JP hasn’t hidden are read (not red, amber, stale, big or hidden ones)');


// ---------- reading order ----------
{
  const now = Date.parse('2026-12-12T10:00:00Z'), h = 36e5;
  const shops = ['fresh', 'never1', 'stale4d', 'stale3d', 'never2', 'day1'].map(id => ({ id }));
  const last = { fresh: new Date(now - 5 * h).toISOString(), stale4d: new Date(now - 96 * h).toISOString(), stale3d: new Date(now - 72 * h).toISOString(), day1: new Date(now - 24 * h).toISOString() };
  const o = T.trackOrder(shops, last, now).map(s => s.id);
  ok(o[0] === 'stale4d' && o[1] === 'stale3d', 'order: tracked shops not read for over 2 days go first, oldest first');
  ok(new Set(o.slice(2, 4)).size === 2 && o.slice(2, 4).every(x => x.startsWith('never')), 'order: then shops never read');
  ok(o[4] === 'day1' && o[5] === 'fresh', 'order: shops read recently go last, oldest first');
  ok(T.trackOrder(shops, {}, now).length === 6, 'order: works with no history and keeps every shop');
}

// ---------- the allowance is per day, not per run (12 Dec: two runs spent ~80,000 rows and the database refused writes) ----------
ok(T.spentToday([]) === 0, 'daily allowance: nothing spent before the first run');
ok(T.spentToday([{ method: 'shopify', found: 900, added: 100, changed: 10, removed: 5 }]) === T.COST.run + 100 * T.COST.fresh + 10 * T.COST.change + 5 * T.COST.gone, 'daily allowance: an earlier Shopify run counts its new, changed and gone items');
ok(T.spentToday([{ method: 'sitemap', found: 200, added: 20, changed: 0, removed: 0 }]) === T.COST.run + 20 * T.COST.fresh + 180 * T.COST.refresh, 'daily allowance: an earlier sitemap run also counts its refreshed items');
ok(T.spentToday([{ method: 'shopify', found: 34389, added: 7176, changed: 613 }, { method: 'shopify', found: 39879, added: 9694, changed: 1275 }]) > 40000, 'daily allowance: 12 Dec\'s two runs together are over a 40,000 allowance, so a third run would not start');

// ---------- the run's lab_log line says how far it got (28 Dec: the 13:46 line claimed 352 shops read when the
// allowance had stopped the run after 7 — tracker_runs 13:38:55.900Z holds exactly 7 rows) ----------
ok(T.runSummary(352, 352, 9838, 2) === 'Daily tracker read 352 shops whose rules allow it: 9838 products tracked, 2 shops turned NoLag away and were left alone.',
  'run summary: a full run reads as before');
ok(T.runSummary(7, 352, 9838, 0) === 'Daily tracker read 7 of the 352 shops whose rules allow it: 9838 products tracked; the daily database allowance ended the run early, so the rest follow after midnight UTC.',
  'run summary: a run the allowance ended early says 7 of the 352, never 352');
ok(T.runSummary(11, 352, 32711, 1).includes('11 of the 352') && T.runSummary(11, 352, 32711, 1).includes('1 shop turned NoLag away and was left alone'),
  'run summary: an early-ended run still names the shop that turned NoLag away, in the singular');
ok(!T.runSummary(352, 352, 9838, 0).includes('ended the run early'), 'run summary: a full run never claims it was cut short');

console.log(`\n${pass} passed, ${fail} failed`); try { rmSync(DBFILE); } catch {} if (fail) process.exit(1);
