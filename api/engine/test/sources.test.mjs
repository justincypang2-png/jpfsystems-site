// Source finder: the stage before the sources. Which shops NoLag could connect, the permitted route for each, how many shops one
// network approval would unlock, and whether NoLag already has the code. Private behind the control key, like the supplier list.
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
const { default: worker } = await import('../../worker.js?sources=' + Date.now());
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const db = new DatabaseSync(':memory:');
readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(s => s.trim()).filter(Boolean).forEach(s => db.exec(s));
const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); }, _run() { return st.run(...a); } }; }, async batch(l) { return l.map(s => s._run()); } };
const env = { DB: D1, EBAY_CLIENT_ID: 'x', EBAY_CLIENT_SECRET: 'y' };
const get = async (path, e = env) => { const r = await worker.fetch(new Request('https://api.test' + path), e, { waitUntil() {} }); return { status: r.status, j: await r.json() }; };
const now = new Date().toISOString();
const add = (id, name, delivery, routes, extra = {}) => db.prepare('INSERT INTO shop_routes (id, name, site, market, sells, delivery, routes, needs, notes, sources, status, checked, added, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .run(id, name, extra.site || 'https://' + id + '.example', 'GB', 'home', delivery, JSON.stringify(routes), extra.needs || '', '', extra.sources || '[]', 'checked', now, now, now);

let r = await get('/sources');
ok(r.status === 200 && r.j.ready && r.j.total === 0 && r.j.pipeline.found === 0, 'empty: a ready report with nothing found yet');

add('ebay', 'eBay UK', 'next_day', [{ via: 'ebay', status: 'connected', url: 'https://developer.ebay.com/api-docs/buy/browse/overview.html' }, { via: 'link' }]);
add('boots', 'Boots', 'same_day', [{ via: 'awin', status: 'found', detail: 'Boots.com programme', url: 'https://ui.awin.com/merchant-profile-terms/2041' }, { via: 'link' }], { sources: '["https://ui.awin.com/merchant-profile-terms/2041","javascript:alert(1)"]' });
add('shopa', 'Shop A', 'next_day', [{ via: 'awin', status: 'found', url: 'javascript:alert(1)' }]);
add('shopb', 'Shop B', 'standard', [{ via: 'rakuten', status: 'found' }, { via: 'awin' }]);
add('shopc', 'Shop C', 'unknown', [{ via: 'kelkoo' }, { via: 'made-up-network' }]);
add('shopd', 'Shop D <b>', 'unknown', []);

r = await get('/sources');
const S = Object.fromEntries(r.j.shops.map(s => [s.id, s]));
ok(S.ebay.stage === 'live' && S.boots.stage === 'ready' && S.shopc.stage === 'route' && S.shopd.stage === 'found', 'each shop has a stage: live, connector ready, route found, or just found');
ok(r.j.pipeline.found === 6 && r.j.pipeline.route === 5 && r.j.pipeline.ready === 4 && r.j.pipeline.live === 1, 'pipeline counts add up');
const aw = r.j.networks.find(n => n.via === 'awin');
ok(aw.shops.length === 3 && aw.nextDay === 2 && aw.built === true && !aw.live, 'Awin: one approval would unlock 3 shops (2 with next-day or faster); the code is already built');
ok(r.j.networks[0].via === 'awin' && r.j.networks[r.j.networks.length - 1].via === 'ebay', 'networks not live yet come first, the ones unlocking most next-day shops on top');
ok(r.j.networks.find(n => n.via === 'kelkoo').built === false && /still to build/.test(r.j.networks.find(n => n.via === 'kelkoo').needs), 'routes without a connector say so');
ok(!S.shopc.routes.some(x => x.via === 'made-up-network'), 'unknown route types are ignored');
ok(S.shopa.routes[0].url === '' && S.boots.sources.length === 1, 'only https sources are passed on');
ok(S.shopb.routes.find(x => x.via === 'awin').status === 'found', 'a route without a status counts as found');

r = await get('/sources', { ...env, REPORT_KEY: 'k3y' });
ok(r.status === 401 && r.j.locked, 'private: needs the control key once it exists');
r = await get('/sources?key=k3y', { ...env, REPORT_KEY: 'k3y' });
ok(r.status === 200 && r.j.total === 6, 'opens with the key');
r = await get('/sources', { DB: D1 });
ok(r.j.shops.find(s => s.id === 'ebay').stage !== 'live', 'eBay counts as live only while its keys are saved');

// More shops for a shopper's search: only checked shops with same-day or next-day delivery that sell that kind of thing,
// linking to the shop's own search; shops the site already lists, hidden shops and unchecked facts never appear.
const add2 = (id, name, o) => db.prepare('INSERT INTO shop_routes (id, name, site, market, sells, delivery, routes, status, checked, search_url, cutoff, fee, delivery_url, hidden, added, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .run(id, name, 'https://' + id + '.example', 'GB', o.sells, o.delivery, '[]', o.status || 'checked', now, o.search_url || null, o.cutoff || null, o.fee || null, o.delivery_url || null, o.hidden || 0, now, now);
add2('screwfix', 'Screwfix', { sells: 'diy,home', delivery: 'next_day', search_url: 'https://screwfix.example/search?search={q}', cutoff: '20:00', fee: 'Free over £50', delivery_url: 'https://screwfix.example/help/delivery' });
add2('lakeland', 'Lakeland', { sells: 'home', delivery: 'next_day', search_url: 'javascript:{q}' });
add2('slowshop', 'Slow Shop', { sells: 'home,diy', delivery: 'standard', search_url: 'https://slow.example/s?q={q}' });
add2('unchecked', 'Unchecked Shop', { sells: 'diy', delivery: 'next_day', status: 'candidate', search_url: 'https://u.example/s?q={q}' });
add2('hiddenshop', 'Hidden Shop', { sells: 'diy', delivery: 'same_day', hidden: 1 });
add2('bigstore', 'Big Store', { sells: 'everything', delivery: 'same_day', search_url: 'https://big.example/find?text={q}' });
add2('currys', 'Currys', { sells: 'electronics,home', delivery: 'next_day', search_url: 'https://www.currys.co.uk/search?q={q}' });
const shopsFor = async q => (await get('/shops?q=' + encodeURIComponent(q), { DB: D1 })).j;
let m = await shopsFor('cordless drill');
ok(m.categories.includes('diy') && m.shops[0].id === 'bigstore' && m.shops[1].id === 'screwfix', 'a DIY search: same-day first, then next-day specialists');
ok(m.shops[1].url === 'https://screwfix.example/search?search=cordless%20drill' && m.shops[1].cutoff === '20:00' && m.shops[1].source === 'https://screwfix.example/help/delivery', 'each links to the shop’s own search, with its cut-off and the page that says so');
ok(!m.shops.some(s => ['slowshop', 'unchecked', 'hiddenshop'].includes(s.id)), 'slow, unchecked and hidden shops never appear');
m = await shopsFor('air fryer kitchen');
const lk = m.shops.find(s => s.id === 'lakeland');
ok(lk && lk.url === 'https://lakeland.example' && lk.searchLink === false, 'an unsafe search link falls back to the shop’s home page');
ok(!m.shops.some(s => s.id === 'currys'), 'shops the site already lists are left out (no doubles)');
ok((await shopsFor('vodka')).shops.length === 0 && (await shopsFor('')).shops.length === 0, 'blocked and empty searches get nothing');
ok((await shopsFor('zzzz qqq')).shops.length === 0, 'a search with no known kind of thing gets nothing, not every shop');
r = await get('/sources', { DB: D1 });
ok(r.j.shops.find(s => s.id === 'screwfix').shown === true && r.j.shops.find(s => s.id === 'hiddenshop').shown === false, 'HQ sees which shops shoppers are shown');
const post = async (body, e) => { const res = await worker.fetch(new Request('https://api.test/admin/sources', { method: 'POST', body: JSON.stringify(body) }), e, { waitUntil() {} }); return { status: res.status, j: await res.json() }; };
let p = await post({ id: 'screwfix', hidden: true }, { DB: D1 });
ok(p.status === 403, 'hiding a shop is switched off without a control key');
p = await post({ id: 'screwfix', hidden: true, key: 'k3y' }, { DB: D1, REPORT_KEY: 'k3y' });
ok(p.j.ok && !(await shopsFor('cordless drill')).shops.some(s => s.id === 'screwfix'), 'JP can hide a shop from shoppers in HQ');
p = await post({ id: 'nope', hidden: true, key: 'k3y' }, { DB: D1, REPORT_KEY: 'k3y' });
ok(p.status === 404, 'unknown shop: 404');
m = await shopsFor('air fryer');
ok(m.categories.includes('home') && m.shops.some(s => s.id === 'lakeland'), 'everyday appliances (air fryer) count as home');
