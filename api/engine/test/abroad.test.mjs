// "From abroad": eBay sellers in other countries who post to the UK, shown only when cheaper all-in than the UK, with eBay mocked.
const { default: worker } = await import('../../worker.js');
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const days = n => new Date(Date.now() + n * 864e5).toISOString();
const item = (title, price, o = {}) => ({
  title, price: { value: String(price), currency: o.cur || 'GBP' }, itemWebUrl: 'https://www.ebay.co.uk/itm/' + Math.random().toString(36).slice(2),
  seller: { username: o.seller || 'seller' }, itemLocation: o.from ? { country: o.from } : undefined, epid: o.epid,
  shippingOptions: o.ship === null ? [{ maxEstimatedDeliveryDate: days(o.days || 1) }] : [{ shippingCost: { value: String(o.ship ?? 0), currency: 'GBP' }, maxEstimatedDeliveryDate: days(o.days || 1) }],
});
const UK = {
  'sunscreen spf50': [item('Anessa Perfect UV Sunscreen Milk SPF50+ 60ml', 24.99, { from: 'GB', epid: 'E1', days: 1 }), item('Everyday Sunscreen SPF50 200ml', 9, { from: 'GB', ship: 2.99, days: 1 })],
  'camera lens': [item('Sony 50mm camera lens F1.8', 400, { from: 'GB', days: 1 })],
  'matcha whisk': [],
};
const ABROAD = {
  'sunscreen spf50': [
    item('Anessa Perfect UV Sunscreen Milk SPF50+ 60ml Japan', 13.5, { from: 'JP', ship: 4, days: 10, epid: 'E1', seller: 'tokyo-beauty' }),
    item('Biore UV Aqua Rich Sunscreen SPF50 Essence', 6, { from: 'JP', ship: 3, days: 9 }),
    item('UK warehouse sunscreen SPF50', 4, { from: 'GB', ship: 0, days: 2 }),
    item('Korean sunscreen SPF50 no postage price', 3, { from: 'KR', ship: null, days: 8 }),
    item('Sunscreen SPF50 bundle 40 bottles wholesale', 200, { from: 'CN', ship: 10, days: 12 }),
    item('Sunscreen SPF50 bottle case cover', 1, { from: 'CN', ship: 0.5, days: 14 }),
    item('Sunscreen SPF50 US listing', 2, { from: 'US', ship: 1, days: 7, cur: 'USD' }),
  ],
  'camera lens': [item('Sony 50mm camera lens F1.8 FE', 250, { from: 'JP', ship: 15, days: 8 })],
  'matcha whisk': [item('Bamboo matcha whisk chasen 100 prong', 7.2, { from: 'JP', ship: 2.5, days: 11 }), item('Matcha whisk 80 prong with tea bowl', 11, { from: 'CN', ship: 0, days: 15 })],
};
// Overseas listings that only a one-country search finds (the worldwide search fills up with UK sellers).
const ONLY = { 'phone stand': [item('Aluminium phone stand foldable', 3, { from: 'CN', ship: 1, days: 12 }), item('Phone stand wooden handmade', 5, { from: 'JP', ship: 2, days: 9 })] };
UK['phone stand'] = [item('Phone stand adjustable desk', 9.99, { from: 'GB', days: 1 })];
ABROAD['phone stand'] = [item('Phone stand UK seller', 6, { from: 'GB', days: 2 })];
const FAIL = new Set();
let calls = [], filters = [];
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (u.includes('oauth2/token')) return new Response(JSON.stringify({ access_token: 'T', expires_in: 7200 }));
  const url = new URL(u), q = url.searchParams.get('q'), f = url.searchParams.get('filter');
  const country = (f.match(/itemLocationCountry:([A-Z]{2})/) || [])[1];
  calls.push(q + '|' + (f.includes('WORLDWIDE') ? 'abroad' : country && country !== 'GB' ? 'abroad-' + country : 'uk')); filters.push(f);
  ok(o.headers['X-EBAY-C-MARKETPLACE-ID'] === 'EBAY_GB', 'asks eBay UK (' + q + ')');
  if (country && country !== 'GB') {
    if (FAIL.has(country)) return new Response('{}', { status: 500 });
    // A country search finds that country's sellers, including ones the worldwide search never reached.
    return new Response(JSON.stringify({ itemSummaries: [...(ABROAD[q] || []), ...(ONLY[q] || [])].filter(it => it.itemLocation?.country === country) }));
  }
  return new Response(JSON.stringify({ itemSummaries: (f.includes('WORLDWIDE') ? ABROAD : UK)[q] || [] }));
};
const gaps = [];
const env = { EBAY_CLIENT_ID: 'e', EBAY_CLIENT_SECRET: 's',
  DB: { prepare(sql) { let a = []; return { bind(...x) { a = x; return this; }, async all() { throw new Error('no table'); }, async run() { if (sql.includes('INSERT INTO gaps')) gaps.push(a); } }; } } };
const jobs = [], ctx = { waitUntil: p => jobs.push(p) };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q) + '&area=M1 1AE'), env, ctx)).json()).products;

const r = await s('sunscreen spf50');
console.log(r.map(p => `${p.abroad ? 'ABROAD ' + p.from : 'UK'} | ${p.name} | £${p.price} | ${p.fee} | import ${p.importNote || '-'} ${p.importEst || ''} | save ${p.save || '-'}`).join('\n'));
const ab = r.filter(p => p.abroad);
const wf = filters.find(f => f.includes('WORLDWIDE'));
ok(wf.includes('deliveryCountry:GB') && !wf.includes('itemLocationCountry'), 'overseas search asks for sellers anywhere who post to the UK');
ok(ab.length === 2 && ab[0].name.startsWith('Biore') && ab[1].name.startsWith('Anessa'), 'keeps the 2 Japanese sunscreens, cheapest all-in first (got ' + ab.map(p => p.name).join(', ') + ')');
ok(!r.some(p => p.abroad && /warehouse|no postage|US listing|bundle|case cover/.test(p.name)), 'drops UK-based sellers, no postage price, non-£ prices, dearer-than-UK and accessories');
ok(ab[1].save === 7.49, 'same product as a UK listing (eBay epid): says exactly £7.49 less all-in (24.99 vs 13.50 + 4.00)');
ok(ab[0].save === undefined, 'no "less than" claim when it is only a similar item');
ok(ab.every(p => p.from === 'JP' && p.fromName === 'Japan' && p.importNote === 'vat-in' && !p.importEst), 'says where it ships from; under £135 the UK VAT is already in the price');
ok(ab.every(p => p.speed === 'later' && /^\d{4}-\d\d-\d\d$/.test(p.arriveDate)), 'overseas items carry the seller’s arrival date');
ok(r.slice(0, 2).every(p => !p.abroad), 'UK results come first, overseas after');
ok(!('total' in ab[0]), 'internal totals are not sent to the browser');

const lens = await s('camera lens');
const jl = lens.find(p => p.abroad);
ok(jl && jl.importNote === 'vat-door' && jl.importEst === 65, 'over £135: adds about 20% import VAT on item + postage and a £12 clearance fee (0.2 × 265 + 12 = £65)');

const whisk = await s('matcha whisk');
ok(whisk.length === 2 && whisk.every(p => p.abroad && p.onlyAbroad), 'when no UK shop has it, shows the overseas options and says so');

await Promise.all(jobs);
const g = gaps.find(a => a[1] === 'sunscreen spf50');
ok(gaps.length === 3, 'logs one anonymous price-gap row per search that found overseas items (got ' + gaps.length + ')');
ok(g && g[2] === 11.99 && g[3] === 11.99 && g[4] === 9 && g[5] === 'JP' && g[6] === 7.49 && g[7] === 4, 'gap row: cheapest UK £11.99, cheapest abroad £9 all-in from JP, best same-item saving £7.49, 4 usable overseas items');
ok(gaps.every(a => a.length === 8 && !a.some(v => /M1|1AE/.test(String(v)))), 'gap rows hold search words and prices only, no postcode');
// 23 Dec: Sandbox trials call search as nolag-api.lab; they are not shoppers, so they must not fill the gaps log.
{ const n = gaps.length, lj = [];
  const lr = await (await worker.fetch(new Request('https://nolag-api.lab/search?q=matcha%20whisk&area=SE1'), env, { waitUntil: p => lj.push(p) })).json();
  await Promise.all(lj);
  ok(lr.products.some(p => p.abroad) && gaps.length === n, 'a Sandbox trial search (nolag-api.lab) still finds overseas items but writes no gap row (got ' + (gaps.length - n) + ')'); }

const before = calls.length;
await s('sunscreen spf50');
ok(calls.length === before, 'repeat search within 15 minutes uses the saved answer (no new eBay calls)');

const off = await (await worker.fetch(new Request('https://api.test/search?q=sunscreen'), { DB: env.DB }, ctx)).json();
ok(Array.isArray(off.products) && off.products.length === 0, 'without eBay keys nothing changes');

// Idea 2: also one search per seller country (Japan, China, Hong Kong), so the row isn't empty when the worldwide answer is all UK sellers.
const cf = filters.filter(f => /itemLocationCountry:(JP|CN|HK|KR|TW)/.test(f));
ok(['JP', 'CN', 'HK'].every(c => cf.some(f => f.includes('itemLocationCountry:' + c) && f.includes('deliveryCountry:GB'))), 'asks Japan, China and Hong Kong separately, each posting to the UK');
// 26 Dec: ebay-asia approved in HQ, so South Korea and Taiwan are asked too: 6 eBay calls per search (worldwide + 5 countries).
ok(['KR', 'TW'].every(c => cf.some(f => f.includes('itemLocationCountry:' + c) && f.includes('deliveryCountry:GB'))), 'also asks South Korea and Taiwan separately, each posting to the UK');
{ const first = filters.length; await s('ebay asia call count ' + Date.now());
  const n = filters.slice(first).filter(f => /itemLocationRegion:WORLDWIDE|itemLocationCountry:(JP|CN|HK|KR|TW)/.test(f)).length;
  ok(n === 6, 'one new search makes exactly 6 overseas eBay calls (got ' + n + ')'); }
FAIL.add('HK');
const st = await s('phone stand'), sa = st.filter(p => p.abroad);
ok(sa.length === 2 && sa.map(p => p.from).sort().join() === 'CN,JP', 'finds overseas sellers the worldwide search missed (got ' + sa.map(p => p.name).join(', ') + ')');
ok(!st.some(p => p.abroad && p.from === 'GB'), 'UK sellers still never show as "from abroad"');
ok(r.filter(p => p.abroad && /Anessa/.test(p.name)).length === 1, 'the same listing found by two searches shows once');

