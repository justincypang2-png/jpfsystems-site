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

const page = `<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"BreadcrumbList"},{"@type":"Product","name":"Golf umbrella","sku":"U-9","gtin13":"5012345678900","brand":{"@type":"Brand","name":"Fulton"},
  "offers":[{"@type":"Offer","price":"29.99","priceCurrency":"GBP","availability":"https://schema.org/InStock","url":"https://shop.test/p/golf"},{"@type":"Offer","price":"20","priceCurrency":"EUR"}]}]}</script>`;
const j = T.jsonLdProduct(page, 'https://shop.test/p/golf');
ok(j && j.name === 'Golf umbrella' && j.price === 29.99 && j.brand === 'Fulton' && j.gtin === '5012345678900' && j.stock === 'in', 'structured data: name, GBP price, brand, barcode, stock');
ok(T.jsonLdProduct('<script type="application/ld+json">{"@type":"Product","name":"X","offers":{"@type":"AggregateOffer","lowPrice":"12.5","priceCurrency":"GBP","availability":"OutOfStock"}}</script>', 'u').price === 12.5, 'structured data: price ranges use the lowest price');
ok(T.jsonLdProduct('<script type="application/ld+json">{"@type":"Product","name":"Y","offers":{"price":"10","priceCurrency":"USD"}}</script>', 'u') === null, 'prices not in pounds are left out');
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
ok(!asked.some(u => /\/products\/item-/.test(u)), 'never opens individual product pages on a Shopify shop');
const now1 = '2026-12-07T01:00:00.000Z';
let n = await T.save(shop, res, now1);
ok(n.added === 253 && db.prepare("SELECT COUNT(*) AS c FROM tracked_prices").get().c === 253, 'first run: 253 new products, each with its first price');

web['https://shop.test/products.json'] = url => url.includes('page=1') ? pageOf([prod(1, 8.5), prod(2, 11, false), ...Array.from({ length: 200 }, (_, i) => prod(i + 3, 12 + i))]) : pageOf([]);
res = await T.trackShop(shop); const now2 = '2026-12-08T01:00:00.000Z'; n = await T.save(shop, res, now2);
const p1 = db.prepare("SELECT price, stock, last_changed FROM tracked_products WHERE id = 'shoptest:1'").get();
ok(n.changed === 2 && p1.price === 8.5 && p1.last_changed === now2, 'next run: a price cut and a sell-out are saved as changes');
ok(db.prepare("SELECT COUNT(*) AS c FROM tracked_prices WHERE pid = 'shoptest:1'").get().c === 2, 'and the price history keeps both prices');
ok(n.removed === 51 && db.prepare("SELECT COUNT(*) AS c FROM tracked_products WHERE shop = 'shoptest' AND stock = 'gone'").get().c === 51, 'items the shop no longer lists are marked gone, not deleted');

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

console.log(`\n${pass} passed, ${fail} failed`); try { rmSync(DBFILE); } catch {} if (fail) process.exit(1);
