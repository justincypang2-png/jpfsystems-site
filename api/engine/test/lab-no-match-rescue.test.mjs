// NoLag Lab: "When nothing matches, offer shop search links". Links only (nothing is read from the shops), the right kind of shop first,
// hidden or overseas shops never offered, at most 5 links, and it says whether the live search really found nothing.
const { default: exp, kindsOf, pickShops, RETRY } = await import('../../lab/experiments/no-match-rescue.js?t=' + Date.now());
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
RETRY.ms = 0;
let fetched = 0;
globalThis.fetch = async u => { fetched++; throw new Error('unexpected fetch ' + u); };

ok(kindsOf('laptop GTX1050 graphics card').includes('electronics') && kindsOf('GTX1050').includes('electronics'), 'a laptop or a GTX1050 is electronics');
ok(kindsOf('Paracetamol').includes('health') && kindsOf('perfume gift set').includes('beauty') && kindsOf('baby wipes').includes('baby'), 'medicine, perfume and baby wipes are recognised');
ok(kindsOf('qwerty zorb').length === 0, 'something it can’t place gets no kind');
ok(kindsOf('matcha').includes('food') && kindsOf('beef regular hamburger').includes('food'), 'matcha and hamburgers are food');
ok(kindsOf('dog lead').includes('pets') && kindsOf('cordless drill').includes('diy') && kindsOf('christmas gift').includes('gifts'), 'pet, DIY and gift searches are recognised');
ok(!kindsOf('graphics card').includes('gifts'), 'a graphics card is not a gift card');
ok(!kindsOf('water bottle').includes('baby') && kindsOf('water bottle').includes('home') && !kindsOf('hot water bottle').includes('baby'), 'a water bottle is homeware, not a baby item');
ok(kindsOf('extension lead').includes('electronics') && kindsOf('extension lead').includes('diy') && kindsOf('AA batteries').includes('electronics'), 'extension leads and batteries are recognised');
ok(!kindsOf('dog lead').includes('electronics'), 'a dog lead is not electrical');
ok(kindsOf('baby bottle').includes('baby') && kindsOf('tommee tippee bottle').includes('baby') && kindsOf('bottle steriliser').includes('baby'), 'baby bottles are still baby items');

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

// Added 6 Dec: checked UK next-day shops with no confirmed search page are offered on their home page, after search pages.
const finder = [
  { id: 'screwfix', name: 'Screwfix', market: 'GB', sells: 'diy', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://www.screwfix.com/', cutoff: '21:00', fee: '£5, free over £50' },
  { id: 'harringtons', name: 'Harringtons', market: 'GB', sells: 'pets', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://www.harringtonspetfood.com/', cutoff: '', fee: '£4.99' },
  { id: 'unsure', name: 'Unsure', market: 'GB', sells: 'diy', search_url: '', hidden: 0, status: 'candidate', delivery: 'next_day', site: 'https://unsure.example/' },
  { id: 'slow', name: 'Slow', market: 'GB', sells: 'diy', search_url: '', hidden: 0, status: 'checked', delivery: 'unknown', site: 'https://slow.example/' },
  { id: 'badsite', name: 'Bad site', market: 'GB', sells: 'diy', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'http://insecure.example/' },
  { id: 'amazon', name: 'Amazon', market: 'GB', sells: 'everything', search_url: null, hidden: 0, status: 'checked', delivery: 'same_day' },
];
links = pickShops('screwdriver', kindsOf('screwdriver'), finder);
const sf = links.find(l => l.id === 'screwfix');
ok(sf && sf.homeOnly && sf.url === 'https://www.screwfix.com/' && /home page/.test(sf.why), 'a checked next-day DIY shop is offered on its home page, marked as such');
ok(sf && sf.delivery === 'Next-day delivery if ordered by 21:00, £5, free over £50', 'the link carries the order-by time and fee');
ok(links.findIndex(l => l.id === 'amazon') < links.findIndex(l => l.id === 'screwfix'), 'search pages come before home pages');
ok(links.find(l => l.id === 'amazon').delivery === 'Same-day delivery', 'built-in shops get their delivery note too');
ok(!links.some(l => ['unsure', 'slow', 'badsite', 'harringtons'].includes(l.id)), 'unchecked, slow, non-https and non-fitting shops are left out');
links = pickShops('qwerty zorb', [], finder);
ok(!links.some(l => l.homeOnly), 'an unclear search never gets home-page links');
links = pickShops('laptop', ['electronics'], [...finder, { id: 'box', name: 'Box', market: 'GB', sells: 'electronics', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://box.co.uk/' }]);
ok(!links.some(l => l.homeOnly), 'when 5 search pages fit, no home pages are added');
links = pickShops('cordless drill', kindsOf('cordless drill'), finder);
ok(links.find(l => l.id === 'argos').why === 'Sells electronics', 'the reason names only what that shop sells (Argos: electronics, not DIY)');
const DB2 = { prepare: () => ({ all: async () => ({ results: finder }) }) };
r = await exp.run({ env: { DB: DB2 }, q: 'dog lead', area: 'SE1', live: async () => ({ products: [] }) });
ok(r.ok && r.summary.homePages === 1 && /home page/.test(r.verdict) && r.links.some(l => l.id === 'harringtons'), 'a pet search with nothing found offers the pet shop’s home page');
ok(fetched === 0, 'still nothing is fetched from any shop');

// Added 6 Dec: cookware and heater shops only count for "home" when the search names something they sell (14:17 "scented candle" offered ProCook).
const homeShops = [
  { id: 'procook', name: 'ProCook', market: 'GB', sells: 'home', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://www.procook.co.uk/' },
  { id: 'heatershop', name: 'Heater Shop', market: 'GB', sells: 'home', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://www.heatershop.co.uk/' },
  { id: 'cosy', name: 'Cosy', market: 'GB', sells: 'home', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://cosy.example/' },
];
links = pickShops('scented candle', kindsOf('scented candle'), homeShops);
ok(!links.some(l => ['procook', 'heatershop'].includes(l.id)) && links.some(l => l.id === 'cosy'), 'a candle gets neither the cookware shop nor the heater shop, but a general home shop still fits');
links = pickShops('frying pan', kindsOf('frying pan'), homeShops);
ok(links.some(l => l.id === 'procook') && !links.some(l => l.id === 'heatershop'), 'a frying pan gets the cookware shop, not the heater shop');
links = pickShops('oil filled radiator', kindsOf('oil filled radiator'), homeShops);
ok(!links.some(l => l.id === 'procook'), 'a radiator never gets the cookware shop');
const { specialistFits } = await import('../../lab/experiments/no-match-rescue.js?t2=' + Date.now());
ok(specialistFits('heatershop', 'oil filled radiator') && !specialistFits('heatershop', 'scented candle') && specialistFits('cosy', 'scented candle'), 'heater shops fit heater searches only; other shops are not limited');

// Added 6 Dec (15:40): home-page shops whose own notes name the searched item come first and push out broad home/gift shops.
const specialists = [
  { id: 'umbrellaheaven', name: 'Umbrella Heaven', market: 'GB', sells: 'fashion,gifts', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://www.umbrellaheaven.com', notes: 'Independent umbrella and parasol shop in Shildon. Next day' },
  { id: 'candles', name: 'Candle Co', market: 'GB', sells: 'home,gifts', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://candles.example/', notes: 'UK home fragrance brand for the scented candle searches. Delivery page' },
  { id: 'mobilefun', name: 'Mobile Fun', market: 'GB', sells: 'electronics', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://www.mobilefun.co.uk/', notes: 'Phone cases, chargers and accessories. Next-day' },
  { id: 'cases', name: 'Case Shop', market: 'GB', sells: 'electronics', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://cases.example/', notes: 'Phone cases and screen protectors. Next day' },
  { id: 'hairtools', name: 'Hair Tools', market: 'GB', sells: 'beauty', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://hair.example/', notes: 'Hair-tool brand (straighteners, dryers). Contact: phone 01423 223327, charger questions by email' },
  { id: 'toyshop', name: 'Toy Shop', market: 'GB', sells: 'toys,baby,gifts', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://toys.example/', notes: 'Independent toy shop in Bath, on Shopify. Orders' },
  ...homeShops,
];
links = pickShops('umbrella', kindsOf('umbrella'), specialists);
ok(links.some(l => l.id === 'umbrellaheaven' && l.homeOnly && /Specialises/.test(l.why)) && !links.some(l => l.id === 'candles' || l.id === 'cosy'), 'an umbrella search offers the umbrella shop, not the candle shop or a general home shop');
ok(links.findIndex(l => l.id === 'umbrellaheaven') < links.findIndex(l => l.id === 'amazon'), 'a named specialist comes before the shops that sell almost everything');
links = pickShops('scented candle', kindsOf('scented candle'), specialists);
ok(links.some(l => l.id === 'candles') && !links.some(l => l.id === 'umbrellaheaven'), 'a candle search offers the candle shop, not the umbrella shop');
links = pickShops('phone charger', kindsOf('phone charger'), specialists);
ok(links.filter(l => l.homeOnly)[0]?.id === 'mobilefun', 'the shop naming both "phone" and "charger" beats one naming only "phone"');
ok(!links.some(l => l.id === 'hairtools'), 'words after the first sentence of the notes (a phone number, an email note) do not count');
ok(links.filter(l => l.homeOnly).length <= 2, 'at most 2 home pages');
links = pickShops('bath towel', kindsOf('bath towel'), specialists);
ok(!links.some(l => l.id === 'toyshop' || l.id === 'heatershop'), 'a town name (Bath) or a heater shop\'s towel rails do not make a shop a specialist for a bath towel');
links = pickShops('qwerty umbrella zorb', [], specialists);
ok(!links.some(l => l.homeOnly), 'with no kind guessed, still no home pages');

// Added 6 Dec (17:35): a console game is a video game, not a board game or a toy.
const games = [...specialists, { id: 'leisuregames', name: 'Leisure Games', market: 'GB', sells: 'toys,gifts', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://www.leisuregames.com/', notes: 'Board games and card games shop in London. Next day' }];
ok(JSON.stringify(kindsOf('nintendo switch game')) === '["electronics"]', 'a Nintendo Switch game is electronics, not toys');
links = pickShops('nintendo switch game', kindsOf('nintendo switch game'), games);
ok(!links.some(l => l.id === 'leisuregames') && links.length > 0, 'a Switch game search does not offer the board-game shop');
links = pickShops('board game', kindsOf('board game'), games);
ok(links.some(l => l.id === 'leisuregames'), 'a board game search still offers the board-game shop');

// Added 6 Dec (18:35): sports searches reach the bike shop and the riding shop, and only when they fit.
const sporty = [...games,
  { id: 'biketart', name: 'Biketart', market: 'GB', sells: 'sports', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://www.biketart.com/', notes: 'Bike shop. Its help centre says next-working-day delivery' },
  { id: 'justhorseriders', name: 'Just Horse Riders', market: 'GB', sells: 'sports,pets', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://www.justhorseriders.co.uk/', notes: 'Equestrian shop (riding wear and boots, rugs, tack, grooming, supplements, plus a pets section). Delivery page' }];
ok(kindsOf('bike pump').includes('sports'), 'a bike pump is a sports search');
links = pickShops('bike pump', kindsOf('bike pump'), sporty);
ok(links[0]?.id === 'biketart' && !links.some(l => l.id === 'justhorseriders'), 'a bike pump search offers the bike shop first, not the riding shop');
links = pickShops('riding boots', kindsOf('riding boots'), sporty);
ok(links.some(l => l.id === 'justhorseriders') && !links.some(l => l.id === 'biketart'), 'riding boots get the riding shop, not the bike shop');
links = pickShops('yoga mat', kindsOf('yoga mat'), sporty);
ok(!links.some(l => l.id === 'biketart' || l.id === 'justhorseriders'), 'a yoga mat gets neither the bike shop nor the riding shop');
links = pickShops('living room rug', kindsOf('living room rug'), sporty);
ok(!links.some(l => l.id === 'justhorseriders'), 'a living-room rug does not get the riding shop because its notes mention horse rugs');

// Added 6 Dec (21:35): "kids" says who an item is for, not what it is, so it doesn't make a kids shop a headphone specialist.
const audience = [...sporty,
  { id: 'scandiborn', name: 'Scandiborn', market: 'GB', sells: 'baby,toys', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://www.scandiborn.co.uk/', notes: 'Scandinavian-style baby and kids shop (The Kid Collective Ltd). DPD' },
  { id: 'hifigear', name: 'Hifi Gear', market: 'GB', sells: 'electronics', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://hifigear.co.uk/', notes: 'Hereford hi-fi shop for headphones and speaker searches. Delivery' }];
links = pickShops('kids headphones', kindsOf('kids headphones'), audience);
ok(!links.some(l => l.id === 'scandiborn') && links.some(l => l.id === 'hifigear'), 'kids headphones get the headphone shop, not the kids shop');
links = pickShops('kids toy', kindsOf('kids toy'), audience.slice(-2));
ok(links.some(l => l.id === 'scandiborn'), 'a kids toy search still offers the kids shop');

// Added 8 Dec: when nothing was found and a source failed, it asks once more, and keeps the failure's reason.
let calls = 0;
r = await exp.run({ env: { DB }, q: 'kettle', area: 'SE1', live: async () => (++calls === 1
  ? { products: [], trace: { sources: [{ id: 'ebay', name: 'eBay', on: true, found: 0, error: 'HTTP 429 too many requests' }, { id: 'amazon', name: 'Amazon', on: true, found: 0 }] } }
  : { products: [{}, {}, {}], trace: { sources: [{ id: 'ebay', name: 'eBay', on: true, found: 3 }, { id: 'amazon', name: 'Amazon', on: true, found: 0 }] } }) });
ok(calls === 2 && r.summary.retried === 1 && r.summary.liveResults === 3 && r.summary.wouldShow === 0 && r.summary.liveFailed === 0, 'a failed first try is asked again, and the second answer counts');
calls = 0;
r = await exp.run({ env: { DB }, q: 'kettle', area: 'SE1', live: async () => { calls++; return { products: [], trace: { sources: [{ id: 'ebay', name: 'eBay', on: true, found: 0, error: 'HTTP 429 too many requests' }, { id: 'amazon', name: 'Amazon', on: true, found: 0 }] } }; } });
ok(calls === 2 && r.summary.retried === 1 && r.summary.failReason === 'HTTP 429 too many requests' && r.summary.wouldShow === 1, 'if it fails twice, the links still show and the reason is kept');
calls = 0;
r = await exp.run({ env: { DB }, q: 'kettle', area: 'SE1', live: async () => { calls++; return { products: [], trace: { sources: [{ id: 'ebay', name: 'eBay', on: true, found: 0 }] } }; } });
ok(calls === 1 && r.summary.retried === 0, 'a plain “nothing matched” is not asked again');
calls = 0;
r = await exp.run({ env: { DB }, q: 'kettle', area: 'SE1', live: async () => { calls++; return { products: [{}], trace: { sources: [{ id: 'ebay', name: 'eBay', on: true, found: 0, error: 'timeout' }, { id: 'amazon', name: 'Amazon', on: true, found: 1 }] } }; } });
ok(calls === 1, 'when something was found, it is not asked again even if a source failed');

// Added 10 Dec: a checked next-day shop the tracker reads through Shopify opens on its own search page, not its home page.
const { shopifySearch } = await import('../../lab/experiments/no-match-rescue.js?t=' + Date.now());
ok(shopifySearch('https://baby-nest.co.uk/', 'baby wipes') === 'https://baby-nest.co.uk/search?q=baby%20wipes', 'a Shopify shop’s search page is its site plus /search?q=');
ok(shopifySearch('https://www.lakeland.co.uk/some/page', 'kettle') === 'https://www.lakeland.co.uk/search?q=kettle', 'only the site’s own address is kept');
ok(shopifySearch('javascript:alert(1)', 'x') === null && shopifySearch('', 'x') === null, 'unsafe or missing addresses give no link');
const babies = [
  { id: 'babynest', name: 'Baby Nest', market: 'GB', sells: 'baby', search_url: null, hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://baby-nest.co.uk/', notes: 'Baby shop. DPD' },
  { id: 'babygo', name: 'BABYGO', market: 'GB', sells: 'baby', search_url: null, hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://babygo.example/', notes: 'Baby shop. DPD' },
  { id: 'slowbaby', name: 'Slow Baby', market: 'GB', sells: 'baby', search_url: null, hidden: 0, status: 'checked', delivery: 'standard', site: 'https://slow.example/', notes: 'Baby shop.' },
];
links = pickShops('baby wipes', kindsOf('baby wipes'), babies, new Set(['babynest', 'slowbaby']));
const nest = links.find(l => l.id === 'babynest');
ok(nest && nest.url === 'https://baby-nest.co.uk/search?q=baby%20wipes' && nest.shopifySearch && !nest.homeOnly && !/home page/.test(nest.why), 'a Shopify shop opens its search page and isn’t called a home page');
ok(links.find(l => l.id === 'babygo')?.homeOnly, 'a shop not known to be Shopify still opens its home page');
ok(!links.some(l => l.id === 'slowbaby'), 'a Shopify shop without next-day delivery is still left out');
ok(links.findIndex(l => l.id === 'babynest') < links.findIndex(l => l.id === 'babygo'), 'the search page comes before the home page');
links = pickShops('baby wipes', kindsOf('baby wipes'), babies);
ok(links.find(l => l.id === 'babynest')?.homeOnly, 'without the tracker’s word, nothing is assumed to be Shopify');
const DB3 = { prepare: sql => ({ bind: () => ({ all: async () => ({ results: /tracker_runs/.test(sql) ? [{ shop: 'babynest' }] : babies }) }), all: async () => ({ results: babies }) }) };
r = await exp.run({ env: { DB: DB3 }, q: 'baby wipes', area: 'SE1', live: async () => ({ products: [] }) });
ok(r.summary.shopifyPages === 1 && r.summary.homePages === 1 && r.links.some(l => l.id === 'babynest' && l.shopifySearch), 'the trial counts Shopify search pages separately from home pages');
// 10 Dec: a furniture shop with a confirmed search page no longer pushes the umbrella specialists aside.
{
  const um = [
    { id: 'atlanticshopping', name: 'Atlantic Shopping', market: 'GB', sells: 'home', search_url: 'https://www.atlanticshopping.co.uk/search?q={q}', hidden: 0, status: 'checked', delivery: 'standard', notes: 'Birmingham furniture shop (stools, chairs, tables, beds), Shopify.' },
    { id: 'umbrellaheaven', name: 'Umbrella Heaven', market: 'GB', sells: 'fashion,gifts', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://www.umbrellaheaven.com', notes: 'Independent umbrella and parasol shop in Shildon.' },
    { id: 'londonundercover', name: 'London Undercover', market: 'GB', sells: 'fashion,gifts', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://londonundercover.co.uk', notes: 'London umbrella maker.' },
    { id: 'candleshop', name: 'Wax Co', market: 'GB', sells: 'home', search_url: 'https://wax.example/s?q={q}', hidden: 0, status: 'checked', delivery: 'next_day', notes: 'Candles and umbrella stands.' },
  ];
  const ul = pickShops('umbrella', kindsOf('umbrella'), um);
  ok(!ul.some(l => l.id === 'atlanticshopping'), 'an umbrella search no longer offers the furniture shop just because it is a home shop');
  ok(ul.some(l => l.id === 'umbrellaheaven') && ul.some(l => l.id === 'londonundercover'), 'both umbrella specialists are offered');
  ok(ul.some(l => l.id === 'candleshop'), 'a home shop with a search page that mentions umbrellas is still offered');
  ok(ul.some(l => l.id === 'argos') || ul.some(l => l.id === 'johnlewis'), 'the big built-in shops are not affected');
  ok(pickShops('saucepan', kindsOf('saucepan'), um).some(l => l.id === 'atlanticshopping'), 'with no specialist, the furniture shop is still offered for a home search');
}
// 10 Dec: a desk lamp no longer goes to a refurbished-phone shop or a video-game shop just because both count as electronics.
{
  const tech = [
    { id: 'reboxed', name: 'Reboxed', market: 'GB', sells: 'electronics', search_url: 'https://reboxed.co/search?q={q}', hidden: 0, status: 'checked', delivery: 'next_day', notes: 'Refurbished phones (iPhone, Samsung, Pixel), tablets, Macs, watches and accessories; Shopify.' },
    { id: 'simplygames', name: 'Simply Games', market: 'GB', sells: 'electronics,toys', search_url: 'https://www.simplygames.com/search?q={q}', hidden: 0, status: 'checked', delivery: 'next_day', notes: 'Video games and consoles retailer in St Ives.' },
    { id: 'techmarket', name: 'Tech Market', market: 'GB', sells: 'electronics', search_url: 'https://techmarket.example/search?q={q}', hidden: 0, status: 'checked', delivery: 'next_day', notes: 'Refurbished phones, tablets, laptops.' },
  ];
  const lamp = pickShops('desk lamp', kindsOf('desk lamp'), tech);
  ok(!lamp.some(l => ['reboxed', 'simplygames', 'techmarket'].includes(l.id)), 'a desk lamp search no longer offers phone or video-game shops');
  ok(lamp.some(l => l.id === 'amazon') && lamp.some(l => l.id === 'argos'), 'a desk lamp search still offers Argos and Amazon');
  ok(pickShops('iphone 13', kindsOf('iphone 13'), tech).some(l => l.id === 'reboxed'), 'an iphone search still offers the refurbished-phone shop');
  ok(pickShops('ps5 controller', kindsOf('ps5 controller'), tech).some(l => l.id === 'simplygames'), 'a PS5 controller search still offers the video-game shop');
  ok(!pickShops('lego', kindsOf('lego'), tech).some(l => l.id === 'simplygames'), 'a lego search no longer offers the video-game shop');
  ok(!pickShops('hdmi cable', kindsOf('hdmi cable'), tech).some(l => l.id === 'reboxed'), 'an hdmi cable search no longer offers the refurbished-phone shop');
}
ok(fetched === 0, 'nothing was fetched from any shop');

// Added 11 Dec: when the Sandbox itself runs out of outside calls ("Too many subrequests"), the run says so and doesn't count as working.
{
  const lim = 'Too many subrequests by single Worker invocation. To configure this limit, refer';
  const r2 = await exp.run({ env: { DB }, q: 'lego', area: 'SE1', live: async () => ({ products: [], trace: { sources: [{ id: 'ebay', name: 'eBay UK', on: true, found: 0, error: lim }, { id: 'amazon', name: 'Amazon', on: true, found: 0 }] } }) });
  ok(r2.ok === false && r2.summary.labLimit === 1 && /lab limit/.test(r2.error) && !/eBay UK failed/.test(r2.error), 'a Sandbox call-allowance failure is named as a lab limit, not counted as a working trial');
}

// Added 11 Dec: a kettle or desk lamp search no longer offers hi-fi or computer shops just because kettles count as electronics.
{
  const { applianceOnly } = await import('../../lab/experiments/no-match-rescue.js?t=' + Date.now());
  const tech = [
    { id: 'dougbradyhifi', name: 'Doug Brady HiFi', market: 'GB', sells: 'electronics', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://dougbradyhifi.example/', notes: 'Independent hi-fi and home cinema shop, Warrington (Shopify). Shipping policy.' },
    { id: 'directcomputers', name: 'Direct Computers', market: 'GB', sells: 'electronics', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://directcomputers.example/', notes: 'Independent UK computer shop, Shopify. Next working day.' },
    { id: 'geepas', name: 'Geepas UK', market: 'GB', sells: 'home,electronics', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://geepas.example/', notes: 'Small kitchen and home appliance brand shop (kettles, air fryers etc.), Shopify. Wolverhampton.' },
    { id: 'kettleco', name: 'Kettle Co', market: 'GB', sells: 'electronics', search_url: '', hidden: 0, status: 'checked', delivery: 'next_day', site: 'https://kettleco.example/', notes: 'Kettles and toasters. Shopify.' },
  ];
  const shopify = new Set(['dougbradyhifi', 'directcomputers', 'geepas', 'kettleco']);
  ok(applianceOnly('kettle') && applianceOnly('desk lamp') && !applianceOnly('usb fan') && !applianceOnly('hdmi cable'), 'kettles and lamps count as appliance searches, a usb fan does not');
  const k = pickShops('kettle', kindsOf('kettle'), tech, shopify);
  ok(!k.some(l => ['dougbradyhifi', 'directcomputers'].includes(l.id)), 'a kettle search no longer offers a hi-fi or computer shop');
  ok(k.some(l => l.id === 'geepas') && k.some(l => l.id === 'kettleco') && k.some(l => l.id === 'argos'), 'a kettle search still offers appliance shops, a shop naming kettles, and Argos');
  ok(!pickShops('desk lamp', kindsOf('desk lamp'), tech, shopify).some(l => ['dougbradyhifi', 'directcomputers'].includes(l.id)), 'a desk lamp search no longer offers a hi-fi or computer shop');
  ok(pickShops('hdmi cable', kindsOf('hdmi cable'), tech, shopify).some(l => l.id === 'dougbradyhifi'), 'an hdmi cable search still offers the hi-fi shop');
}

// Added 11 Dec (12:35): food and sports shops only count when they name the item; hi-fi, computer and pond shops only for their own things.
{
  const r = (id, name, sells, notes, extra = {}) => ({ id, name, market: 'GB', sells, status: 'checked', delivery: 'next_day', site: 'https://' + id + '.example.co.uk', notes, ...extra });
  const rows = [r('biscuiteers', 'Biscuiteers', 'gifts,food', 'Iced biscuit gifts. Next day.'), r('theteamakers', 'The Tea Makers', 'food,gifts', 'London tea company, loose tea and matcha.'),
    r('wrightbrothers', 'Wright Brothers', 'food,gifts', 'Founder-led fishmonger.'), r('doubletopdarts', 'Double Top Dart Shop', 'sports,gifts', 'Darts shop.'),
    r('biketart', 'Biketart', 'sports', 'Bike shop.'), r('dougbradyhifi', 'Doug Brady HiFi', 'electronics', 'Independent hi-fi and home cinema shop.'),
    r('directcomputers', 'Direct Computers', 'electronics', 'Independent UK computer shop.'), r('allpondsolutions', 'All Pond Solutions', 'pets,diy', 'Aquarium, pond and pet supplies shop.'),
    r('screwfix', 'Screwfix', 'diy', 'Trade DIY, tools, electrical and plumbing.')];
  const shopify = new Set(['biscuiteers', 'theteamakers', 'doubletopdarts', 'biketart', 'dougbradyhifi', 'directcomputers', 'allpondsolutions']);
  const ids = q => pickShops(q, kindsOf(q), rows, shopify).map(l => l.id);
  const beef = ids('beef regular hamburger');
  ok(!beef.some(i => ['biscuiteers', 'theteamakers', 'wrightbrothers'].includes(i)) && beef.includes('amazon'), 'a hamburger search no longer offers a biscuit, tea or fish shop, only the everything shops');
  ok(ids('matcha').includes('theteamakers') && !ids('matcha').includes('biscuiteers'), 'a matcha search still offers the tea shop that names matcha, not the biscuit shop');
  ok(!ids('football boots').includes('doubletopdarts'), 'football boots no longer offer a darts shop');
  ok(ids('bike helmet').includes('biketart'), 'a bike helmet still offers the bike shop');
  const drill = ids('drill');
  ok(!drill.some(i => ['dougbradyhifi', 'allpondsolutions'].includes(i)) && drill.includes('argos'), 'a drill search no longer offers a hi-fi or pond shop, and still offers Argos');
  ok(!ids('batteries').includes('dougbradyhifi') && !ids('printer ink').includes('dougbradyhifi'), 'batteries and printer ink no longer offer the hi-fi shop');
  ok(ids('gtx1050').includes('directcomputers') && !ids('gtx1050').includes('dougbradyhifi'), 'a graphics card offers the computer shop, not the hi-fi shop');
  ok(ids('bluetooth speaker').includes('dougbradyhifi') && ids('pond pump').length >= 2, 'a speaker still offers the hi-fi shop');
}

// Added 11 Dec (17:35): maker, CNC and drone shops only for their own things.
{
  const r = (id, name, sells, notes) => ({ id, name, market: 'GB', sells, status: 'checked', delivery: 'next_day', site: 'https://' + id + '.example.co.uk', notes });
  const rows = [r('pimoroni', 'Pimoroni', 'electronics', 'Independent Sheffield maker shop (Raspberry Pi, electronics, cables and accessories) on Shopify.'),
    r('thepihut', 'The Pi Hut', 'electronics', 'Maker electronics shop (Raspberry Pi, micro:bit, Arduino).'), r('ooznest', 'Ooznest', 'diy,electronics', 'Maker shop (aluminium extrusion, CNC).'),
    r('unmannedtech', 'Unmanned Tech', 'electronics,toys', 'FPV drone parts, R/C and maker electronics shop.'), r('simplygames', 'Simply Games', 'electronics,toys', 'Video games and consoles retailer.')];
  const shopify = new Set(rows.map(x => x.id));
  const ids = q => pickShops(q, kindsOf(q), rows, shopify).map(l => l.id);
  for (const q of ['nintendo switch game', 'printer ink', 'tv', 'monitor', 'batteries', 'extension lead'])
    ok(!ids(q).some(i => ['pimoroni', 'thepihut', 'ooznest', 'unmannedtech'].includes(i)), q + ' no longer offers a maker, CNC or drone shop');
  ok(ids('nintendo switch game').includes('simplygames'), 'a Switch game still offers the games shop');
  ok(specialistFits('smarthomesounds', 'nintendo switch game') && !specialistFits('audiovolt', 'printer ink') && specialistFits('audiovolt', 'bluetooth speaker'), 'Smart Home Sounds still fits games; Audio Volt only audio');
  ok(!specialistFits('gardenersdream', 'extension lead') && specialistFits('gardenersdream', 'bird feeder'), 'the garden shop fits garden things only');
  ok(specialistFits('pimoroni', 'raspberry pi 5') && specialistFits('thepihut', 'arduino sensor kit') && specialistFits('unmannedtech', 'fpv drone') && specialistFits('ooznest', 'cnc stepper motor'), 'maker, CNC and drone shops still fit their own things');
}

// Added 11 Dec (18:35): hair-tool, perfume and hamper shops only for beauty searches they fit.
{
  const r = (id, name, sells, notes) => ({ id, name, market: 'GB', sells, status: 'checked', delivery: 'next_day', site: 'https://' + id + '.example.co.uk', notes });
  const rows = [r('cloudnine', 'Cloud Nine', 'beauty', 'Harrogate hair-tool brand (straighteners, dryers) selling direct.'),
    r('izzybee', 'Izzy Bee', 'gifts,food,beauty', 'Small independent UK gift hamper shop.'), r('theperfumeshop', 'The Perfume Shop', 'beauty,gifts', 'National fragrance chain.'),
    r('justmylook', 'Justmylook', 'beauty,health,home', 'UK beauty, haircare, fragrance and wellbeing shop (fits perfume, face moisturiser and scented candle searches).'),
    r('escentual', 'Escentual', 'beauty', 'UK beauty and fragrance retailer on Shopify.')];
  const shopify = new Set(rows.map(x => x.id));
  const ids = q => pickShops(q, kindsOf(q), rows, shopify).map(l => l.id);
  const face = ids('face moisturiser');
  ok(!face.some(i => ['cloudnine', 'izzybee', 'theperfumeshop'].includes(i)) && face.includes('justmylook') && face.includes('escentual'), 'a face moisturiser search no longer offers a hair-tool, hamper or perfume shop, and still offers the beauty shops');
  ok(ids('hair dryer').includes('cloudnine') && ids('hair straighteners').includes('cloudnine'), 'hair dryers and straighteners still offer Cloud Nine');
  ok(ids('perfume gift set').includes('theperfumeshop') && ids('aftershave').includes('theperfumeshop'), 'perfume and aftershave still offer the perfume shop');
  ok(ids('gift hamper').includes('izzybee') && !ids('sunscreen').includes('izzybee'), 'a gift hamper still offers Izzy Bee; sunscreen does not');
}

// Added 12 Dec (17:35): when five shops of the right kind fill the links, Amazon still takes the last place.
{
  const r = (id, name) => ({ id, name, market: 'GB', sells: 'electronics', status: 'checked', delivery: 'next_day', site: 'https://' + id + '.example.co.uk', search_url: 'https://' + id + '.example.co.uk/s?q={q}', hidden: 0, notes: 'Video games and consoles shop.' });
  const rows = [r('simplygames', 'Simply Games'), r('smarthomesounds', 'Smart Home Sounds'), r('game', 'GAME')];
  const ids = pickShops('nintendo switch game', kindsOf('nintendo switch game'), rows).map(l => l.id);
  ok(ids.length === 5 && ids[4] === 'amazon' && ids.filter(i => i === 'amazon').length === 1, 'a Switch game search keeps Amazon as the 5th link');
  ok(ids.includes('argos') && ids.includes('currys'), 'the right kind of shop still comes first');
  const none = pickShops('qwerty zorb', [], rows).map(l => l.id);
  ok(none.filter(i => i === 'amazon').length === 1, 'with no kind guessed, Amazon appears once as before');
  const few = pickShops('running shoes', kindsOf('running shoes'), []).map(l => l.id);
  ok(few.filter(i => i === 'amazon').length <= 1, 'Amazon is never listed twice');
}
