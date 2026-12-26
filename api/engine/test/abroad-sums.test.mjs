// "From abroad": the sums that decide whether an overseas eBay listing is shown as cheaper than buying in the UK
// (importCost, ukTotal and pickAbroad in api/worker.js). abroad.test.mjs checks one sunscreen search end to end; this file
// is the edges: the £135 import-VAT line, a UK shop that doesn't say its delivery charge, equal totals, the same-product
// saving, the limit of six, and accessories. A wrong answer here is a wrong price claim ("cheaper from Japan").
// eBay is mocked; there is no product database (as in abroad.test.mjs), so every UK price here is an eBay UK listing.
const { default: worker } = await import('../../worker.js?abroadsums=' + Date.now());
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); process.exitCode = 1; } };
const inDays = n => new Date(Date.now() + n * 864e5).toISOString();
let n = 0;
// ship: a number (postage in pounds), or null for a listing with no postage price
const item = (title, price, o = {}) => ({ title, price: { value: String(price), currency: 'GBP' }, itemWebUrl: 'https://www.ebay.co.uk/itm/' + (++n), seller: { username: 's' + n }, epid: o.epid,
  itemLocation: { country: o.from || 'GB' }, shippingOptions: [o.ship === null ? { maxEstimatedDeliveryDate: inDays(o.days || 1) } : { shippingCost: { value: String(o.ship ?? 0), currency: 'GBP' }, ...(o.days === null ? {} : { maxEstimatedDeliveryDate: inDays(o.days || (o.from ? 9 : 1)) }) }] });
const UK = {}, ABROAD = {};
globalThis.fetch = async u => { u = String(u);
  if (u.includes('oauth2/token')) return new Response(JSON.stringify({ access_token: 'T', expires_in: 7200 }));
  const url = new URL(u), q = url.searchParams.get('q'), f = url.searchParams.get('filter');
  return new Response(JSON.stringify({ itemSummaries: (f.includes('WORLDWIDE') ? ABROAD[q] : /itemLocationCountry:GB/.test(f) ? UK[q] : []) || [] })); };
const env = { EBAY_CLIENT_ID: 'e', EBAY_CLIENT_SECRET: 's', DB: { prepare() { return { bind() { return this; }, async all() { throw new Error('no table'); }, async run() {} }; } } };
const search = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q) + '&area=SE15'), env, { waitUntil() {} })).json()).products;
const abroad = async q => (await search(q)).filter(p => p.abroad);
const names = list => list.map(p => p.name).join(' | ') || 'none';

// ---------- the £135 line (gov.uk: VAT is charged at the point of sale on consignments of £135 or less) ----------
ABROAD['telescope'] = [item('Telescope 70mm refractor', 135, { from: 'JP', ship: 10 }), item('Telescope 80mm refractor', 135.01, { from: 'JP', ship: 10 }), item('Telescope 90mm refractor', 300, { from: 'CN', ship: 0 })];
let a = await abroad('telescope');
const t70 = a.find(p => /70mm/.test(p.name)), t80 = a.find(p => /80mm/.test(p.name)), t90 = a.find(p => /90mm/.test(p.name));
ok(t70 && t70.importNote === 'vat-in' && t70.importEst === undefined, 'an item at exactly £135 (postage not counted towards the line): VAT is already in the price, nothing more to pay');
ok(t80 && t80.importNote === 'vat-door' && t80.importEst === 41, 'one penny over, £135.01 + £10 postage: 20% VAT on £145.01 plus the £12 clearance fee, £41.00 at the door (got ' + (t80 && t80.importEst) + ')');
ok(t90 && t90.importEst === 72 && t90.fee === 'Free delivery', '£300 with free postage: £60 VAT + £12 = £72 at the door');
ok(a.length === 3 && a.every(p => p.onlyAbroad === true) && a[0] === t70, 'no UK shop has a telescope: all three show, marked as only available from abroad, cheapest all-in first');

// ---------- cheaper only once everything is counted ----------
UK['microscope'] = [item('Microscope 1000x student', 200, { ship: 0 })];
ABROAD['microscope'] = [item('Microscope 1000x lab', 150, { from: 'JP', ship: 10 }), item('Microscope 1000x field', 140, { from: 'JP', ship: 5 })];
a = await abroad('microscope');
ok(a.length === 1 && /field/.test(a[0].name) && a[0].importEst === 41, 'UK £200. Abroad £140 + £5 + £41 at the door = £186: shown. Abroad £150 + £10 looks cheaper but is £204 with VAT and fees: not shown (got ' + names(a) + ')');
ok(a[0].onlyAbroad === undefined && a[0].save === undefined, 'no "only from abroad" mark and no saving claimed for a merely similar item');

// ---------- a UK listing that doesn't say its postage counts as a typical £3.99 ----------
UK['kite'] = [item('Kite diamond rainbow', 10, { ship: null })];
ABROAD['kite'] = [item('Kite diamond blue', 9, { from: 'CN', ship: 4.5 }), item('Kite diamond green', 9, { from: 'CN', ship: 5 })];
a = await abroad('kite');
ok(a.length === 1 && /blue/.test(a[0].name), 'UK £10 with postage not stated counts as £13.99, so £13.50 from abroad shows and £14.00 does not (got ' + names(a) + ')');
UK['yoyo'] = [item('Yoyo pro metal', 10, { ship: 0 })];
ABROAD['yoyo'] = [item('Yoyo pro steel', 9, { from: 'CN', ship: 4.5 })];
ok((await abroad('yoyo')).length === 0, 'the same £13.50 against a UK £10 with free postage: not shown');

// ---------- the same total is not "cheaper" ----------
UK['abacus'] = [item('Abacus wooden', 10, { ship: 0 })];
ABROAD['abacus'] = [item('Abacus wooden 13 rod', 7, { from: 'CN', ship: 3 }), item('Abacus wooden 17 rod', 7, { from: 'CN', ship: 2.99 })];
a = await abroad('abacus');
ok(a.length === 1 && /17 rod/.test(a[0].name), 'UK £10.00: £7 + £3 from abroad is the same money and is not shown; £9.99 is (got ' + names(a) + ')');
// 26 Dec 2026: £32.99 + £3.99 is 36.980000000000004 in the worker's arithmetic, so an overseas £36.98 counted as "less".
UK['sextant'] = [item('Sextant brass', 32.99, { ship: 3.99 })];
ABROAD['sextant'] = [item('Sextant brass replica', 30, { from: 'CN', ship: 6.98 })];
a = await abroad('sextant');
ok(a.length === 0, '26 Dec: UK £32.99 + £3.99 = £36.98 and abroad £30 + £6.98 = £36.98: the same to the penny, so not shown as cheaper (got ' + names(a) + ')');

// ---------- the very same product (eBay's catalogue id): say how much less, but only from £1 ----------
UK['compass'] = [item('Compass Silva Ranger', 30, { ship: 0, epid: 'C1' }), item('Compass basic', 12, { ship: 0 })];
ABROAD['compass'] = [item('Compass Silva Ranger import', 25, { from: 'JP', ship: 2, epid: 'C1' }), item('Compass Silva Ranger boxed', 28.5, { from: 'JP', ship: 1, epid: 'C1' }), item('Compass brass pocket', 20, { from: 'CN', ship: 0 })];
a = await abroad('compass');
ok(a.length === 1 && /import/.test(a[0].name) && a[0].save === 3, 'the same Silva compass is £30 in the UK and £27 all-in from Japan: shown with "£3 less", even though a different, basic compass is £12 in the UK (got ' + names(a) + ')');
ok(!a.some(p => /boxed/.test(p.name)), 'the same compass at £29.50 all-in is under £1 less: no saving is claimed, and it is dearer than the cheapest UK compass, so not shown');
ok(!a.some(p => /brass pocket/.test(p.name)), 'a different compass at £20 is not shown when the UK has one for £12');

// ---------- at most six, cheapest all-in first ----------
UK['sundial'] = [item('Sundial garden', 50, { ship: 0 })];
ABROAD['sundial'] = [...Array(9)].map((_, i) => item('Sundial brass no ' + (i + 1), 40 - i, { from: 'CN', ship: i % 2 ? 5 : 0 }));
a = await abroad('sundial');
const totals = a.map(p => p.price + (p.fee === 'Free delivery' ? 0 : parseFloat(p.fee.slice(1))));
ok(a.length === 6 && totals.every((t, i) => !i || totals[i - 1] <= t) && totals[0] === 32, 'nine cheaper overseas sundials: the six cheapest all-in, in order (' + totals.join(', ') + ')');
ok(a.every(p => !('total' in p) && p.live === true && p.speed === 'later' && p.shop === 'eBay' && p.fromName === 'China'), 'each says it is an eBay listing from China arriving later; the internal total is not sent');

// ---------- accessories ----------
// 26 Dec 2026: with a UK barometer at £60 and only barometer cases abroad, the £5 case was shown as the cheaper way to buy "barometer".
UK['barometer'] = [item('Barometer weather station', 60, { ship: 0 })];
ABROAD['barometer'] = [item('Barometer case leather', 4, { from: 'CN', ship: 1 }), item('Barometer cover', 3, { from: 'CN', ship: 1 })];
a = await abroad('barometer');
ok(a.length === 0, '26 Dec: the UK has a barometer for £60 and abroad there are only cases and covers: a £5 case is not a cheaper barometer, so nothing shows (got ' + names(a) + ')');
ABROAD['thermometer'] = [item('Thermometer case', 4, { from: 'CN', ship: 1 })];
a = await abroad('thermometer');
ok(a.length === 1 && a[0].onlyAbroad === true && a[0].accessory === true, 'with nothing at all in the UK, an overseas accessory still shows, marked as an accessory');
UK['barometer case'] = [item('Barometer case hard', 9, { ship: 0 })];
ABROAD['barometer case'] = [item('Barometer case leather', 4, { from: 'CN', ship: 1 })];
a = await abroad('barometer case');
ok(a.length === 1 && a[0].accessory === false, 'someone searching "barometer case" wants the case: £5 from abroad against £9 in the UK shows');

// ---------- when the seller gives no delivery date ----------
ABROAD['astrolabe'] = [item('Astrolabe brass', 20, { from: 'IN', ship: 3, days: null })];
a = await abroad('astrolabe');
ok(a.length === 1 && a[0].speed === 'later' && !a[0].arriveDate && a[0].arrive === 'Delivery date not given by the seller' && a[0].fromName === 'India', 'no date from the seller: listed as later, saying the seller gave no date, never a guessed one');
console.log(`\n${pass} passed, ${fail} failed`);
