// NoLag Lab: "When nothing matches, offer shop search links". Links only (nothing is read from the shops), the right kind of shop first,
// hidden or overseas shops never offered, at most 5 links, and it says whether the live search really found nothing.
const { default: exp, kindsOf, pickShops } = await import('../../lab/experiments/no-match-rescue.js?t=' + Date.now());
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
let fetched = 0;
globalThis.fetch = async u => { fetched++; throw new Error('unexpected fetch ' + u); };

ok(kindsOf('laptop GTX1050 graphics card').includes('electronics') && kindsOf('GTX1050').includes('electronics'), 'a laptop or a GTX1050 is electronics');
ok(kindsOf('Paracetamol').includes('health') && kindsOf('perfume gift set').includes('beauty') && kindsOf('baby wipes').includes('baby'), 'medicine, perfume and baby wipes are recognised');
ok(kindsOf('qwerty zorb').length === 0, 'something it can’t place gets no kind');
ok(kindsOf('matcha').includes('food') && kindsOf('beef regular hamburger').includes('food'), 'matcha and hamburgers are food');
ok(kindsOf('dog lead').includes('pets') && kindsOf('cordless drill').includes('diy') && kindsOf('christmas gift').includes('gifts'), 'pet, DIY and gift searches are recognised');
ok(!kindsOf('graphics card').includes('gifts'), 'a graphics card is not a gift card');

const routes = [
  { id: 'boots', name: 'Boots', market: 'GB', sells: 'health,beauty,baby', search_url: null, hidden: 0 },
  { id: 'scan', name: 'Scan Computers', market: 'GB', sells: 'electronics', search_url: 'https://www.scan.co.uk/search?q={q}', hidden: 0 },
  { id: 'hiddenshop', name: 'Hidden', market: 'GB', sells: 'electronics', search_url: 'https://hidden.example/s?q={q}', hidden: 1 },
  { id: 'abroad', name: 'Abroad', market: 'JP', sells: 'electronics', search_url: 'https://abroad.example/s?q={q}', hidden: 0 },
  { id: 'nosearch', name: 'No search page', market: 'GB', sells: 'electronics', search_url: null, hidden: 0 },
  { id: 'bad', name: 'Bad', market: 'GB', sells: 'electronics', search_url: 'javascript:alert(1)//{q}', hidden: 0 },
];
let links = pickShops('laptop', ['electronics'], routes);
ok(links.length === 5 && links.every(l => l.url.startsWith('https://')), 'at most 5 links, all to https shop pages');
ok(links[0].id === 'argos' || links[0].id === 'amazon', 'shops that sell electronics come first');
ok(!links.some(l => l.id === 'boots'), 'a health and beauty shop isn’t offered for a laptop');
ok(links.some(l => l.id === 'scan' && l.url === 'https://www.scan.co.uk/search?q=laptop'), 'a shop the source finder found with a confirmed search page is included');
ok(!links.some(l => ['hiddenshop', 'abroad', 'nosearch', 'bad'].includes(l.id)), 'hidden, overseas, no-search-page and unsafe shops are never offered');
links = pickShops('paracetamol', ['health'], routes);
ok(links[0].id === 'boots', 'Boots first for paracetamol');
links = pickShops('qwerty zorb', [], routes);
ok(links.length === 2 && links.every(l => ['amazon', 'ebay'].includes(l.id)), 'unknown kind: only the shops that sell almost everything');
ok(links.find(l => l.id === 'amazon').url.includes('tag=jpfsystems-21'), 'the Amazon link keeps the NoLag tag');

const DB = { prepare: () => ({ all: async () => ({ results: routes }) }) };
let r = await exp.run({ env: { DB }, q: 'laptop GTX1050 graphics card', area: 'DH1', live: async () => ({ products: [] }) });
ok(r.ok && r.summary.wouldShow === 1 && r.summary.found === 5 && /found nothing/.test(r.verdict), 'when the live search finds nothing, the links would show');
r = await exp.run({ env: { DB }, q: 'kettle', area: 'SE1', live: async () => ({ products: [{}, {}] }) });
ok(r.ok && r.summary.wouldShow === 0 && r.summary.liveResults === 2 && /nothing extra would show/.test(r.verdict), 'when the live search finds something, nothing extra shows');
r = await exp.run({ env: { DB }, q: 'kettle', area: 'SE1', live: async () => { throw new Error('down'); } });
ok(r.ok === false && /didn’t answer/.test(r.error), 'if the live search is down it says so instead of guessing');
links = pickShops('cordless drill', kindsOf('cordless drill'), routes);
ok(links.length >= 2 && links.every(l => l.url.startsWith('https://')), 'a DIY search still gets shop links');
r = await exp.run({ env: { DB }, q: 'cordless drill', area: 'SE1', live: async () => ({ products: [] }) });
ok(/DIY/.test(r.verdict) && !/diy/.test(r.verdict), 'the verdict says DIY in plain words');
links = pickShops('umbrella', kindsOf('umbrella'), [...routes, { id: 'currys', name: 'Currys', market: 'GB', sells: 'electronics,home', search_url: null, hidden: 0 }]);
ok(!links.some(l => l.id === 'currys') && links.some(l => l.id === 'johnlewis'), 'an umbrella goes to homeware shops, not Currys');
links = pickShops('kettle', kindsOf('kettle'), [...routes, { id: 'currys', name: 'Currys', market: 'GB', sells: 'electronics,home', search_url: null, hidden: 0 }]);
ok(links.some(l => l.id === 'currys'), 'a kettle still goes to Currys');
ok(fetched === 0, 'nothing is fetched from any shop');
let asked = '';
r = await exp.run({ env: { DB }, q: 'kettle', area: 'SE1', live: async p => { asked = p; return { products: [], trace: { sources: [
  { id: 'ebay', name: 'eBay', on: true, found: 0, error: 'rate limited' }, { id: 'amazon', name: 'Amazon', on: true, found: 0, error: 'timeout' }, { id: 'cj', name: 'CJ', on: false } ] } }; } });
ok(/trace=1/.test(asked), 'it asks the live search what each source did');
ok(r.ok === false && /every source failed/.test(r.error) && /eBay/.test(r.error), 'if every source failed, it says it couldn’t tell instead of claiming nothing matched');
r = await exp.run({ env: { DB }, q: 'kettle', area: 'SE1', live: async () => ({ products: [], trace: { sources: [
  { id: 'ebay', name: 'eBay', on: true, found: 0, error: 'rate limited' }, { id: 'amazon', name: 'Amazon', on: true, found: 0 } ] } }) });
ok(r.ok && r.summary.wouldShow === 1 && r.summary.liveFailed === 1 && /eBay failed/.test(r.verdict), 'if one source failed, the links still show and the failure is named');
ok(fetched === 0, 'nothing is fetched from any shop');
