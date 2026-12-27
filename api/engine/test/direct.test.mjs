// NoLag Direct end to end: a shop applies with its product file -> instant check -> JP approves (control key) -> the importer reads the
// whole file -> /search shows the products with arrival worked out from the shop's promise and links through /go -> clicks counted
// once (bots ignored) -> the shop's own stats page (token) -> monthly statement (draft only). The outside world is mocked.
import { DatabaseSync } from 'node:sqlite'; import { readFileSync, rmSync } from 'node:fs';
// The "N passed, M failed" line matches the other suites: until 19 Dec this file printed no summary, so a failure
// only showed in the exit code and was easy to miss when reading the output (noted in CLAUDE.md that day).
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.error('FAIL', m); process.exitCode = 1; } else { pass++; console.log('ok  ', m); } };
process.on('exit', () => console.log(`\n${pass} passed, ${fail} failed`));
const DBFILE = '/tmp/nolag-direct-test.sqlite'; rmSync(DBFILE, { force: true });
process.env.LOCAL_DB = DBFILE; process.env.LOCAL_SHOPS_FILE = '/tmp/nolag-no-local-shops.json'; process.env.FEED_LIST_URL = '';
const db = new DatabaseSync(DBFILE);
readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(s => s.trim()).filter(Boolean).forEach(s => db.exec(s));
const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { const r = st.run(...a); return { meta: { changes: r.changes }, ...r }; }, _run() { return st.run(...a); } }; }, async batch(l) { return l.map(s => s._run()); } };
const D = await import('../direct.mjs');
const { default: worker } = await import('../../worker.js?direct=' + Date.now());
const { importDirect } = await import('../import.mjs');

// ---------- 1. the building blocks ----------
const shopRow = { id: 'gadgets', name: 'Gadget Hub', host: 'gadgethub.test', delivery: 'next_day', cutoff: '20:00', fee: '£4.99', delivery_text: '' };
let it = { id: 'a1', name: 'USB-C charger 20W', price: 12.99, currency: 'GBP', url: 'https://www.gadgethub.test/p/a1', img: 'https://cdn.gadgethub.test/a1.jpg', stock: 'in', brand: 'Anker', barcode: '123' };
let p = D.directProduct(it, shopRow);
ok(p.id === 'direct:gadgets:a1' && p.speed === 'tomorrow' && p.cutoff === 20 && p.dfee === '£4.99', 'a product from a next-day shop, with its cut-off and charge');
ok(!D.directProduct({ ...it, url: 'https://elsewhere.test/p' }, shopRow) && !D.directProduct({ ...it, currency: 'USD' }, shopRow) && !D.directProduct({ ...it, stock: 'out' }, shopRow)
  && !D.directProduct({ ...it, name: 'Red wine gift box' }, shopRow) && !D.directProduct({ ...it, url: 'http://www.gadgethub.test/p' }, shopRow), 'left out: links to other sites, other currencies, sold out, banned items, insecure links');
const wed = { date: '2026-12-09', h: 14 }, wedLate = { date: '2026-12-09', h: 21 }, fri = { date: '2026-12-11', h: 21 }, sat = { date: '2026-12-12', h: 10 };
ok(D.arrival('next_day', '20:00', '1,2,3,4,5,6', wed).date === '2026-12-10' && D.arrival('next_day', '20:00', '1,2,3,4,5,6', wedLate).date === '2026-12-11', 'next day: tomorrow before the cut-off, the day after once it has passed');
ok(D.arrival('next_day', '20:00', '1,2,3,4,5,6', { date: '2026-12-11', h: 10 }).date === '2026-12-12' && D.arrival('next_day', '20:00', '1,2,3,4,5,6', { date: '2026-12-12', h: 10 }).date === '2026-12-15', 'a Monday-to-Saturday shop: Friday morning arrives Saturday; Saturday orders are sent Monday, arriving Tuesday');
ok(D.arrival('next_day', '20:00', '1,2,3,4,5', fri).date === '2026-12-15', 'a Friday-night order from a Monday-to-Friday shop arrives on Tuesday');
{ const H = ['2026-12-25', '2026-12-28', '2027-01-01'];
  ok(D.arrival('next_day', '20:00', '1,2,3,4,5,6', { date: '2026-12-23', h: 10 }, H).date === '2026-12-24'
    && D.arrival('next_day', '20:00', '1,2,3,4,5,6', { date: '2026-12-24', h: 10 }, H).date === '2026-12-29'
    && D.arrival('next_day', '20:00', '1,2,3,4,5,6', { date: '2026-12-24', h: 21 }, H).date === '2026-12-30'
    && D.arrival('same_day', '15:00', '1,2,3,4,5,6', { date: '2026-12-25', h: 9 }, H).date === '2026-12-29', 'Christmas: nothing arrives on 25, 26 or 28 Dec (bank holiday); Christmas Eve orders arrive Tue 29 Dec'); }
ok(D.arrival('same_day', '15:00', '1,2,3,4,5,6', sat).days === 0 && D.arrival('same_day', '15:00', '1,2,3,4,5', sat).date === '2026-12-14', 'same day: today if it delivers today, otherwise the next delivery day');
const chk = D.checkFeed([it, { ...it, id: 'a1' }, { ...it, id: 'a2', price: null }, { ...it, id: 'a3', url: 'https://other.test/x' }, { ...it, id: 'a4', img: '' }], shopRow);
ok(chk.items === 5 && chk.usable === 3 && chk.dupes === 1 && chk.noPrice === 1 && chk.offSite === 1 && chk.verdict === 'fix' && chk.problems.length >= 3, 'the file check counts usable items and explains problems plainly');
ok(D.checkFeed([], shopRow, { error: 'the link answered 404' }).verdict === 'bad', 'an unreadable file is "bad" with the reason');
ok(D.publicLink('https://www.shop.co.uk/feed.xml') && !D.publicLink('http://www.shop.co.uk/feed.xml') && !D.publicLink('https://127.0.0.1/f') && !D.publicLink('https://localhost/f')
  && !D.publicLink('https://router.local/f') && !D.publicLink('https://[::1]/f') && !D.publicLink('https://nolag-api.justincypang2.workers.dev/x') && !D.publicLink('https://u:p@shop.co.uk/f') && D.publicLink('https://www.jpfsystems.co/data/direct-test-feed.xml'), 'only public https links are read');
ok(D.feeOf('£3.99, free over £40', 19) === 3.99 && D.feeOf('£3.99, free over £40', 45) === 0 && D.feeOf('Free delivery', 5) === 0 && D.feeOf('£5.99 next-day', 5) === 5.99
  && D.feeOf('Free on orders over £50', 20) === null && D.feeOf('Delivery charge shown at checkout', 9) === null, 'delivery charge read from the shop’s words: "free over £40" isn’t free on a £19 item');

// ---------- 2. the outside world ----------
const days = new Date().getDay();
const feedXml = n => `<?xml version="1.0"?><rss xmlns:g="http://base.google.com/ns/1.0" version="2.0"><channel>` + Array.from({ length: n }, (_, i) =>
  `<item><g:id>sku${i}</g:id><g:title>Gadget Hub air fryer ${i}L</g:title><g:link>https://www.gadgethub.test/p/sku${i}</g:link><g:price>${(30 + i).toFixed(2)} GBP</g:price><g:availability>in_stock</g:availability><g:image_link>https://cdn.gadgethub.test/${i}.jpg</g:image_link><g:brand>Tower</g:brand><g:gtin>50000${i}</g:gtin></item>`).join('') + `</channel></rss>`;
let FEED = feedXml(5), feedStatus = 200;
globalThis.fetch = async (u) => {
  u = String(u);
  if (u === 'https://feeds.gadgethub.test/google.xml') return new Response(feedStatus === 200 ? FEED : 'nope', { status: feedStatus });
  if (u.startsWith('https://www.lampshop.test/products.json')) return new Response(JSON.stringify({ products: [{ id: 7, title: 'Brass desk lamp', handle: 'brass-lamp', vendor: 'LampCo', images: [{ src: 'https://cdn.lampshop.test/l.jpg' }], variants: [{ price: '45.00', available: true, barcode: '999' }] }] }));
  if (u.startsWith('https://api.ebay.com') || u.includes('registry.json')) return new Response('{}', { status: 404 });
  throw new Error('unexpected fetch ' + u);
};
const env = { DB: D1, REPORT_KEY: 'k3y' };
const call = async (path, init = {}, e = env) => { const r = await worker.fetch(new Request('https://nolag-api.test' + path, init), e, { waitUntil() {} }); return { status: r.status, headers: r.headers, j: r.status === 302 ? null : await r.json().catch(() => null) }; };
const SITE = 'https://www.jpfsystems.co';
const apply = (body, origin = SITE) => call('/direct/apply', { method: 'POST', body: JSON.stringify(body), headers: { Origin: origin, 'CF-Connecting-IP': '1.2.3.' + Math.floor(Math.random() * 200) } });
const good = { name: 'Gadget Hub', site: 'https://www.gadgethub.test', contact: 'Sam Lee', email: 'sam@gadgethub.test', feed: 'https://feeds.gadgethub.test/google.xml',
  delivery: 'next_day', cutoff: '20:00', days: [1, 2, 3, 4, 5, 6], fee: '£4.99, free over £50', deliveryText: 'Order by 8pm for next-day delivery', sells: ['electronics', 'home'], terms: true };

// ---------- 3. applying ----------
let r = await apply(good, 'https://evil.test');
ok(r.status === 403, 'applications only from the NoLag site');
r = await apply({ ...good, email: 'nope', feed: 'http://x', delivery: 'soon', days: [], sells: [], terms: false, cutoff: '' });
ok(r.status === 400 && ['email', 'feed', 'delivery', 'days', 'sells', 'terms'].every(k => r.j.errors[k]), 'every wrong answer gets its own plain message');
r = await apply({ ...good, website2: 'spam' });
ok(r.j.ok && !db.prepare('SELECT COUNT(*) AS n FROM direct_shops').get().n, 'the spam trap quietly drops bots');
r = await apply(good);
const app1 = r.j;
ok(r.status === 200 && app1.ok && app1.check.verdict === 'good' && app1.check.usable === 5 && /shop-stats\.html\?shop=gadget-hub&t=\w{32}/.test(app1.statsLink), 'a good application: instant file check (5 of 5 usable) and a private stats link for the shop');
const row = db.prepare("SELECT * FROM direct_shops WHERE id = 'gadget-hub'").get();
ok(row.status === 'applied' && row.host === 'gadgethub.test' && row.feed_type === 'google' && row.days === '1,2,3,4,5,6', 'saved as an application, waiting for JP');
r = await apply(good);
ok(r.status === 409, 'the same shop can’t apply twice');
r = await apply({ ...good, name: 'Lamp Shop', site: 'https://www.lampshop.test', feed: 'https://www.lampshop.test/', delivery: 'same_day', cutoff: '14:00', sells: ['home'], days: [0, 1, 2, 3, 4, 5, 6] });
ok(r.j.ok && db.prepare("SELECT feed_type FROM direct_shops WHERE id = 'lamp-shop'").get().feed_type === 'shopify', 'a Shopify shop can apply with just its web address');

// ---------- 4. JP's decisions (control key) ----------
r = await call('/direct/admin');
ok(r.status === 401, 'the NoLag Direct admin needs the control key');
r = await call('/direct/admin?key=k3y');
ok(r.j.waiting === 2 && r.j.shops.find(s => s.id === 'gadget-hub').email === 'sam@gadgethub.test', 'JP sees both applications with contact details and checks');
const post = body => call('/direct/admin', { method: 'POST', body: JSON.stringify({ key: 'k3y', ...body }) });
ok((await call('/direct/admin', { method: 'POST', body: JSON.stringify({ key: 'bad', id: 'gadget-hub', action: 'approve' }) })).status === 403, 'wrong key: nothing changes');
ok((await post({ id: 'lamp-shop', action: 'reject' })).status === 400, 'turning a shop down needs a reason it will be told');
ok((await post({ id: 'gadget-hub', action: 'plan', plan: 'cpc', rate: 9 })).status === 400, 'an unrealistic price per click is refused');
r = await post({ id: 'gadget-hub', action: 'approve' });
ok(r.j.ok && db.prepare("SELECT status FROM direct_shops WHERE id = 'gadget-hub'").get().status === 'live', 'JP approves: the shop is live');
ok((await post({ id: 'gadget-hub', action: 'plan', plan: 'cpc', rate: 0.1 })).j.ok, 'JP sets a plan: 10p a click');

// ---------- 5. the importer reads the whole file ----------
FEED = feedXml(8);
let imp = await importDirect();
ok(imp.shops === 1 && imp.changes === 8 && db.prepare("SELECT COUNT(*) AS n FROM products WHERE id LIKE 'direct:gadget-hub:%'").get().n === 8, 'the importer loads all 8 products of the live shop (the application isn’t live yet)');
const st = db.prepare("SELECT feed_ok, feed_count, check_json FROM direct_shops WHERE id = 'gadget-hub'").get();
ok(st.feed_ok && st.feed_count === 8 && JSON.parse(st.check_json).verdict === 'good', 'its file check and last read are saved');
FEED = feedXml(6);
imp = await importDirect();
ok(db.prepare("SELECT COUNT(*) AS n FROM products WHERE id LIKE 'direct:gadget-hub:%'").get().n === 6 && imp.changes === 0, 'items the shop no longer lists drop off; unchanged items aren’t rewritten');

// ---------- 6. shoppers search ----------
r = await call('/search?q=air%20fryer&area=SE15');
let dp = r.j.products.filter(x => x.direct);
ok(dp.length >= 5 && dp.every(x => x.shop === 'Gadget Hub' && x.arriveDate && ['tomorrow', 'later'].includes(x.speed)), 'the shop’s products appear in search with an arrival date from its own promise');
ok(dp[0].url.startsWith('https://nolag-api.test/go/gadget-hub?u=https%3A%2F%2Fwww.gadgethub.test%2Fp%2Fsku') && dp[0].url.includes('&a=SE15'), 'each product links through /go so the click is counted');
db.prepare("UPDATE direct_shops SET feed_ok = ? WHERE id = 'gadget-hub'").run(new Date(Date.now() - 50 * 3600e3).toISOString());
await call('/direct/admin?key=k3y'); // (any admin call is fine; the shop list cache is cleared by decisions)
await post({ id: 'gadget-hub', action: 'note', notes: 'stale test' });
// stale prices: hidden at search time even before the importer removes them
let mod; // the latest fresh import, so its 5-minute search memory can be emptied when the database changes under it
const fresh = async () => { mod = await import('../../worker.js?fresh=' + Math.random()); return mod.default; };
let w2 = await fresh();
r = { j: await (await w2.fetch(new Request('https://nolag-api.test/search?q=air%20fryer&area=SE15'), env, { waitUntil() {} })).json() };
ok(!r.j.products.some(x => x.direct), 'prices over 48 hours old are never shown');
db.prepare("UPDATE direct_shops SET feed_ok = ? WHERE id = 'gadget-hub'").run(new Date().toISOString());

// ---------- 7. clicks ----------
w2 = await fresh();
const go = async (u, ua = 'Mozilla/5.0 (iPhone)', ip = '9.9.9.9') => { const pend = []; const res = await w2.fetch(new Request(u, { headers: { 'User-Agent': ua, 'CF-Connecting-IP': ip } }), env, { waitUntil(p) { pend.push(p); } }); await Promise.all(pend); return res; };
const gourl = 'https://nolag-api.test/go/gadget-hub?u=' + encodeURIComponent('https://www.gadgethub.test/p/sku1') + '&p=sku1&a=SE15';
let res = await go(gourl);
ok(res.status === 302 && res.headers.get('Location') === 'https://www.gadgethub.test/p/sku1?utm_source=nolag&utm_medium=referral&utm_campaign=nolag-direct', 'the shopper goes straight to the shop’s page, tagged as coming from NoLag');
await go(gourl); await go(gourl, 'Googlebot/2.1'); await go(gourl, 'Mozilla/5.0', '8.8.8.8');
await go(gourl, 'Claude-User (claude-code/1.0; +https://support.anthropic.com/)', '7.7.7.7'); await go(gourl, 'node-fetch/1.0', '6.6.6.6');
ok(db.prepare("SELECT COUNT(*) AS n FROM direct_clicks WHERE shop = 'gadget-hub'").get().n === 2, 'clicks counted once per person per item (repeat and bot clicks ignored)');
ok(!db.prepare('SELECT * FROM direct_clicks').all().some(c => /9\.9\.9\.9|8\.8\.8\.8/.test(JSON.stringify(c))), 'no IP address is stored');
res = await go('https://nolag-api.test/go/gadget-hub?u=' + encodeURIComponent('https://evil.test/phish'));
ok(res.status === 302 && res.headers.get('Location').startsWith('https://www.gadgethub.test'), 'a link to another website never redirects there (no open redirect)');

// ---------- 8. the shop's own stats page, and the monthly statement ----------
r = await call('/direct/stats?shop=gadget-hub&t=wrong');
ok(r.status === 404, 'stats need the shop’s private link');
const token = db.prepare("SELECT token FROM direct_shops WHERE id = 'gadget-hub'").get().token;
r = await call('/direct/stats?shop=gadget-hub&t=' + token);
ok(r.j.ok && r.j.clicks.last30 === 2 && r.j.clicks.top[0].product === 'sku1' && /air fryer 1L/.test(r.j.clicks.top[0].name) && r.j.shop.products === 6 && !('email' in r.j.shop), 'the shop sees its clicks, most-clicked items and file health, without private details');
r = await call('/direct/admin?key=k3y');
const sm = r.j.shops.find(s => s.id === 'gadget-hub').statement;
ok(sm.clicks === 2 && sm.amount === 0.2 && /Draft: not sent, nothing charged/.test(sm.draft), 'statement: 2 clicks at 10p = £0.20, a draft only');

// ---------- 8b. the shop's own controls (from its private page) ----------
const me = (body, t = token, shop = 'gadget-hub') => call('/direct/shop', { method: 'POST', body: JSON.stringify({ shop, t, ...body }) });
ok((await me({ action: 'pause' }, 'wrong')).status === 404, 'a shop’s controls need its private link');
r = await me({ action: 'update', fields: { cutoff: '7pm', days: [] } });
ok(r.status === 400 && r.j.errors.cutoff && r.j.errors.days && db.prepare("SELECT cutoff FROM direct_shops WHERE id = 'gadget-hub'").get().cutoff === '20:00', 'wrong answers get plain messages and nothing is saved');
r = await me({ action: 'update', fields: { cutoff: '21:30', fee: '£3.99', deliveryText: 'Order by 9.30pm', days: [5, 1, 2, 3, 4, 4] } });
const upd = db.prepare("SELECT cutoff, days, fee FROM direct_shops WHERE id = 'gadget-hub'").get();
ok(r.j.ok && r.j.changed.length === 4 && upd.cutoff === '21:30' && upd.days === '1,2,3,4,5' && upd.fee === '£3.99', 'the shop updates its own delivery promise');
ok(db.prepare("SELECT COUNT(*) AS n FROM direct_changes WHERE shop = 'gadget-hub' AND who = 'shop'").get().n === 4, 'every change is kept for JP, with the old and new value');
r = await me({ action: 'update', fields: { feed: 'https://feeds.gadgethub.test/missing.xml' } });
ok(r.status === 400 && /current file stays in use/.test(r.j.errors.feed) && db.prepare("SELECT feed_url FROM direct_shops WHERE id = 'gadget-hub'").get().feed_url === 'https://feeds.gadgethub.test/google.xml', 'a new product file link that can’t be read is refused; the old one stays in use');
ok((await me({ action: 'update', fields: { feed: 'https://127.0.0.1/feed.xml' } })).status === 400, 'only public https links are accepted');
r = await call('/direct/admin?key=k3y');
ok(r.j.shops.find(s => s.id === 'gadget-hub').changes.some(c => c.who === 'shop' && c.field === 'last order time' && c.old === '20:00' && c.new === '21:30'), 'JP sees the shop’s changes in HQ');
r = await me({ action: 'pause' });
w2 = await fresh();
const hidden = !(await (await w2.fetch(new Request('https://nolag-api.test/search?q=air%20fryer&area=SE15'), env, { waitUntil() {} })).json()).products.some(x => x.direct);
ok(r.j.ok && hidden && db.prepare("SELECT paused_by FROM direct_shops WHERE id = 'gadget-hub'").get().paused_by === 'shop', 'the shop pauses its listing: its products disappear from search');
ok((await me({ action: 'resume' })).j.status === 'live', 'and puts it back itself');
await post({ id: 'gadget-hub', action: 'pause' });
ok((await me({ action: 'resume' })).status === 409, 'a listing NoLag paused can’t be put back by the shop');
await post({ id: 'gadget-hub', action: 'approve' });
db.prepare("INSERT INTO direct_clicks (ts, shop, product, area) VALUES (?, 'gadget-hub', '=cmd|x', 'SE15')").run(new Date().toISOString());
const csv = async q => { const res = await worker.fetch(new Request('https://nolag-api.test/direct/clicks.csv?' + q), env, { waitUntil() {} }); return { status: res.status, type: res.headers.get('Content-Type'), text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await res.arrayBuffer()) }; };
let c1 = await csv('shop=gadget-hub&t=' + token);
const lines = c1.text.trim().split('\r\n');
ok(c1.status === 200 && /text\/csv/.test(c1.type) && c1.text.startsWith('\ufeff') && /^Date \(UK\),Time \(UK\),Product ID,Product,Postcode area$/.test(lines[0]) && lines.length === 4 && lines.some(l => /,sku1,Gadget Hub air fryer 1L,SE15$/.test(l)), 'the shop downloads its clicks as a spreadsheet file');
ok(lines.some(l => l.includes(",'=cmd|x,")), 'a product ID that a spreadsheet could run as a formula is made plain text');
ok((await csv('shop=gadget-hub&t=wrong')).status === 404 && (await csv('shop=gadget-hub&key=k3y')).status === 200, 'the clicks file needs the shop’s link or JP’s key');
db.prepare("DELETE FROM direct_clicks WHERE product = '=cmd|x'").run();
const lampToken = db.prepare("SELECT token FROM direct_shops WHERE id = 'lamp-shop'").get().token;
r = await me({ action: 'leave' }, lampToken, 'lamp-shop');
ok(r.j.ok && db.prepare("SELECT status, left_at FROM direct_shops WHERE id = 'lamp-shop'").get().status === 'left', 'a shop can leave NoLag (or withdraw its application) whenever it likes');
ok((await me({ action: 'update', fields: { fee: '£1' } }, lampToken, 'lamp-shop')).status === 409, 'a listing that has ended can’t be changed');
r = await apply({ ...good, name: 'Lamp Shop', site: 'https://www.lampshop.test', feed: 'https://www.lampshop.test/', delivery: 'same_day', cutoff: '14:00', sells: ['home'] });
ok(r.j.ok && r.j.id !== 'lamp-shop', 'a shop that left can apply again later');

// ---------- 9. pausing, the test shop, broken files ----------
await post({ id: 'gadget-hub', action: 'pause' });
w2 = await fresh();
r = { j: await (await w2.fetch(new Request('https://nolag-api.test/search?q=air%20fryer&area=SE15'), env, { waitUntil() {} })).json() };
ok(!r.j.products.some(x => x.direct), 'a paused shop disappears from search straight away');
await importDirect();
ok(db.prepare("SELECT COUNT(*) AS n FROM products WHERE id LIKE 'direct:gadget-hub:%'").get().n === 0, 'and the importer removes its products');
db.prepare("UPDATE direct_shops SET status = 'test', id = 'nolag-test' WHERE id = 'gadget-hub'").run();
await importDirect();
w2 = await fresh();
const s1 = await (await w2.fetch(new Request('https://nolag-api.test/search?q=air%20fryer&area=SE15'), env, { waitUntil() {} })).json();
const s2 = await (await w2.fetch(new Request('https://nolag-api.test/search?q=air%20fryer&area=SE15&test=1'), env, { waitUntil() {} })).json();
ok(!s1.products.some(x => x.direct) && s2.products.some(x => x.direct && x.shopId === 'nolag-test'), 'the test shop is hidden from shoppers, visible only with ?test=1');
feedStatus = 500; await importDirect();
const bad = db.prepare("SELECT feed_fails, feed_error FROM direct_shops WHERE id = 'nolag-test'").get();
ok(bad.feed_fails === 1 && /500/.test(bad.feed_error) && db.prepare("SELECT COUNT(*) AS n FROM products WHERE id LIKE 'direct:nolag-test:%'").get().n === 6, 'a file that fails once keeps its products (for up to 48 hours) and the failure is recorded');
const h = await (await w2.fetch(new Request('https://nolag-api.test/health?run=1'), env, { waitUntil() {} })).json();
ok(/Sell on NoLag/.test(JSON.stringify(h.checks.find(c => c.name === 'direct'))), 'the watchdog reports on the Sell on NoLag shops');
db.prepare("UPDATE direct_shops SET feed_ok = ? WHERE id = 'nolag-test'").run(new Date(Date.now() - 12 * 3600e3).toISOString());
db.prepare('DELETE FROM checks').run(); // the watchdog runs at most once every 5 minutes on request
const h2 = await (await w2.fetch(new Request('https://nolag-api.test/health?run=1'), env, { waitUntil() {} })).json();
const dc = h2.checks.find(c => c.name === 'direct');
ok(dc.status === 'warn' && /test shop for 12 hours/.test(dc.detail), 'the watchdog warns when the product run stops reading the test shop');

// ---------- NoLag Direct, the own engine, behind JP's Approve button ----------
env.OWN_GATE_MS = '0';
db.prepare("INSERT OR REPLACE INTO shop_routes (id, name, site, delivery, cutoff, fee, direct_fit) VALUES ('enginetest', 'Engine Test Shop', 'https://enginetest.example', 'next_day', '14:00', '£3.95', 1)").run();
db.prepare("INSERT OR REPLACE INTO tracked_products (id, shop, name, price, stock, url, last_seen) VALUES ('enginetest:1', 'enginetest', 'Copper watering can', 24.5, 'in', 'https://enginetest.example/p/can', ?)").run(new Date().toISOString());
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'enginetest', 'shopify', 'ok', 1)").run(new Date().toISOString());
db.prepare("INSERT OR REPLACE INTO experiments (id, title, status) VALUES ('own-engine', 'NoLag Direct', 'testing')").run();
let sr = await (await w2.fetch(new Request('https://nolag-api.test/search?q=watering+can&area=SE1'), env, { waitUntil() {} })).json();
ok(!(sr.products || []).some(p => p.name === 'Copper watering can'), 'before JP approves: the engine’s products stay out of live search');
db.prepare("UPDATE experiments SET status = 'approved' WHERE id = 'own-engine'").run();
mod.SEARCH_CACHE.clear(); // the search above was saved for 5 minutes; the approval just changed what it should show
sr = await (await w2.fetch(new Request('https://nolag-api.test/search?q=watering+can&area=SE1'), env, { waitUntil() {} })).json();
const ep = (sr.products || []).find(p => p.name === 'Copper watering can');
ok(!!ep && ep.shop === 'Engine Test Shop' && ep.price === 24.5 && /£3\.95/.test(ep.fee || '') && (ep.speed === 'tomorrow' || ep.speed === 'later'), 'after Approve: the engine’s products join live search with the shop’s delivery charge — ' + JSON.stringify(ep || null).slice(0, 140));
db.prepare("UPDATE experiments SET status = 'published' WHERE id = 'own-engine'").run();
mod.SEARCH_CACHE.clear();
sr = await (await w2.fetch(new Request('https://nolag-api.test/search?q=watering+can&area=SE1'), env, { waitUntil() {} })).json();
ok((sr.products || []).some(p => p.name === 'Copper watering can'), 'once marked published: the engine stays in live search');
db.prepare("UPDATE experiments SET status = 'testing' WHERE id = 'own-engine'").run();
mod.SEARCH_CACHE.clear();
sr = await (await w2.fetch(new Request('https://nolag-api.test/search?q=watering+can&area=SE1'), env, { waitUntil() {} })).json();
ok(!(sr.products || []).some(p => p.name === 'Copper watering can'), 'set back to testing: the engine leaves live search again');
