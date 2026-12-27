// Live engine view: /search?trace=1 says what each source did, /status says which sources are on. Real SQLite stands in for D1; eBay is mocked.
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
const { default: worker, SEARCH_CACHE } = await import('../../worker.js');
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const db = new DatabaseSync(':memory:');
readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(s => s.trim()).filter(Boolean).forEach(s => db.exec(s));
const add = (rid, id, shop, name, price, speed, dfee) => {
  db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, img, url, stock, speed, arrive, dfee, updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(rid, id, shop, name, '', 'Phones', price, 'https://img.test/' + rid, 'https://t.test/' + rid, 'in', speed, '', dfee, '2026-12-02');
  db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?,?,?,?)').run(rid, name, '', 'Phones');
};
add(1, 'aw:1', 'Argos', 'USB C phone charger 20W', 15, 'today', '£3.95 delivery');
add(2, 'aw:2', 'Currys', 'Phone charger USB C fast', 12, 'tomorrow', 'Free delivery');
db.prepare("INSERT INTO shops (name, products, updated) VALUES ('Argos', 1, '2026-12-02T03:17:00Z'), ('Currys', 1, '2026-12-02T03:17:00Z')").run();
db.prepare("INSERT INTO events (ts, type, typed) VALUES (?, 'search', 'phone charger'), (?, 'click', NULL)").run(new Date().toISOString(), new Date().toISOString());
const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); } }; } };
const days = n => new Date(Date.now() + n * 864e5).toISOString();
globalThis.fetch = async u => {
  u = String(u);
  if (u.includes('oauth2/token')) return new Response(JSON.stringify({ access_token: 'T', expires_in: 7200 }));
  const abroad = new URL(u).searchParams.get('filter').includes('WORLDWIDE');
  return new Response(JSON.stringify({ itemSummaries: abroad
    ? [{ title: 'Phone charger USB C 20W PD', price: { value: '4.50', currency: 'GBP' }, itemWebUrl: 'https://www.ebay.co.uk/itm/jp', itemLocation: { country: 'JP' }, shippingOptions: [{ shippingCost: { value: '2.00' }, maxEstimatedDeliveryDate: days(9) }] }]
    : [{ title: 'Phone charger USB C 25W', price: { value: '8.99' }, itemWebUrl: 'https://www.ebay.co.uk/itm/uk', itemLocation: { country: 'GB' }, shippingOptions: [{ shippingCost: { value: '0.00' }, maxEstimatedDeliveryDate: days(1) }] }] }));
};
const call = async (path, env) => (await worker.fetch(new Request('https://api.test' + path), env, { waitUntil() {} }));

// Without any keys: only the database answers, and the trace says the live sources are off.
let r = await call('/search?q=phone%20charger&area=SE15&trace=1', { DB: D1 });
let j = await r.json(), S = Object.fromEntries(j.trace.sources.map(s => [s.id, s]));
console.log(j.trace.sources.map(s => `${s.id}: on=${s.on} found=${s.found} matched=${s.matched ?? '-'} kept=${s.kept} ${s.ms}ms`).join('\n'));
ok(r.headers.get('Cache-Control') === 'no-store', 'a traced search is never cached');
ok(S.feeds.on && S.feeds.found === 2 && S.feeds.kept === 2, 'shop feeds: searched, 2 found, 2 kept');
ok(!S.ebay.on && !S.amazon.on && !S.cj.on && !S.abroad.on && S.ebay.found === 0, 'eBay, Amazon, CJ and abroad show as switched off');
ok(j.trace.groups.today === 1 && j.trace.groups.tomorrow === 1, 'trace counts the arrival groups');
ok(j.trace.ukCheapest === 12, 'trace gives the cheapest UK total (Currys £12, free delivery)');
ok(j.products.every(p => p.src), 'traced products say which source each came from');
const plain = await (await call('/search?q=phone%20charger', { DB: D1 })).json();
ok(!('trace' in plain) && plain.products.every(p => !('src' in p)), 'a normal search carries no trace and no source tags');

// With eBay keys: eBay UK and abroad switch on and report what they found and kept.
j = await (await call('/search?q=phone%20charger&area=SE15&trace=1', { DB: D1, EBAY_CLIENT_ID: 'e', EBAY_CLIENT_SECRET: 's' })).json();
S = Object.fromEntries(j.trace.sources.map(s => [s.id, s]));
ok(S.ebay.on && S.ebay.found === 1 && S.ebay.matched === 1 && S.ebay.kept === 1, 'eBay UK: on, found 1, matched 1, kept 1');
ok(S.abroad.on && S.abroad.found === 1 && S.abroad.kept === 1 && j.trace.groups.abroad === 1, 'eBay abroad: £6.50 all-in from Japan beats the UK’s £8.99, so it is kept');
ok(j.trace.sources.every(s => typeof s.ms === 'number'), 'every source reports how long it took');

// Status: which sources are on, what the database holds, this week's activity. Never a key.
const st = await (await call('/status', { DB: D1, EBAY_CLIENT_ID: 'secret-id', EBAY_CLIENT_SECRET: 'secret-value', AI: {} })).json();
const T = Object.fromEntries(st.sources.map(s => [s.id, s]));
ok(T.feeds.on && st.catalogue.products === 2 && st.catalogue.feedShops === 2, 'status: 2 products from 2 feed shops');
ok(!T.local.on && T.ebay.on && T.abroad.on && !T.amazon.on && !T.cj.on, 'status: local off (no lists), eBay on, Amazon and CJ off');
ok(st.sources.every(s => s.needs && s.name), 'status: every source says what it needs to switch on');
ok(st.week.searches === 1 && st.week.clicks === 1, 'status: searches and clicks this week');
ok(st.extras.find(x => x.id === 'ai').on && !st.extras.find(x => x.id === 'report').on, 'status: assistant on, private report off');
ok(!/secret-id|secret-value/.test(JSON.stringify(st)), 'status never shows a key');

// Accessories depend on what was typed: for "phone charger" a charger cable goes below; for "hdmi cable" the cables stay up.
add(3, 'aw:3', 'Argos', 'Phone charger cable 2m USB C', 6.99, 'today', '£3.95 delivery');
add(4, 'aw:4', 'Argos', 'HDMI cable 2m 4K', 5.99, 'today', '£3.95 delivery');
SEARCH_CACHE.clear(); // the plain "phone charger" search above was saved for 5 minutes; the database just changed under it
const pc = (await (await call('/search?q=phone%20charger', { DB: D1 })).json()).products;
ok(pc.find(p => p.name.startsWith('Phone charger cable')).accessory === true && pc.find(p => p.name.startsWith('USB C phone charger')).accessory === false, '"phone charger": the charger cable is an accessory, the chargers are not');
const td = pc.filter(p => p.speed === 'today').map(p => p.name);
ok(td.indexOf('Phone charger cable 2m USB C') > td.indexOf('USB C phone charger 20W'), '"phone charger": in the arrives-today group the cable goes below the charger');
const hd = (await (await call('/search?q=hdmi%20cable', { DB: D1 })).json()).products;
ok(hd.length === 1 && hd[0].accessory === false, '"hdmi cable": the cable is what was asked for, not an accessory');
