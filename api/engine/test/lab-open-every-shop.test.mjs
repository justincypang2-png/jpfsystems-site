// Lab: "Open every shop" counts home-page-only links honestly and puts checked UK routes and real search pages first.
const { isHomePage, rankAbroad } = await import('../../lab/experiments/open-every-shop.js?t=' + Date.now());
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
ok(isHomePage('https://www.example.jp/') && isHomePage('https://www.example.jp') && isHomePage('not a url'), 'bare home pages (and broken links) count as home pages');
ok(!isHomePage('https://search.rakuten.co.jp/search/mall/%E3%82%A8/') && !isHomePage('https://shop.example/?q=fryer'), 'links with a search path or query count as search pages');
const r = rankAbroad([
  { id: 'a', route: 'unknown', url: 'https://a.example/' },
  { id: 'b', route: 'unknown', url: 'https://b.example/s?q=x' },
  { id: 'c', route: 'direct', url: 'https://c.example/' },
  { id: 'd', route: 'proxy', url: 'https://d.example/s?q=x' },
  { id: 'e', route: 'direct', url: 'https://e.example/s?q=x' },
]).map(m => m.id).join('');
ok(r === 'ecdba', 'checked routes first (ships direct, then through a buying service), search pages before home pages, otherwise kept in order: ' + r);

// Specialist UK shops from the source finder's list (added 6 Dec, 23:35): "matcha" opened only Amazon and eBay.
const { ukSpecialists } = await import('../../lab/experiments/open-every-shop.js?t=' + Date.now());
const routes = [
  { id: 'brewtea', name: 'Brew Tea Company', market: 'GB', sells: 'food', status: 'checked', delivery: 'next_day', site: 'https://www.brewteacompany.co.uk/', cutoff: '14:00', fee: '£4.95', notes: 'Loose leaf tea and matcha. Next day.' },
  { id: 'souschef', name: 'Sous Chef', market: 'GB', sells: 'food,home', status: 'checked', delivery: 'next_day', site: 'https://www.souschef.co.uk/', notes: 'Specialist cooking ingredients and cookware.' },
  { id: 'teapal', name: 'Tea Pal', market: 'GB', sells: 'food', status: 'checked', delivery: 'next_day', site: 'https://teapal.example/', notes: 'Matcha and green tea.' },
  { id: 'slowtea', name: 'Slow Tea', market: 'GB', sells: 'food', status: 'checked', delivery: 'standard', site: 'https://slowtea.example/', notes: 'Matcha.' },
  { id: 'argos', name: 'Argos', market: 'GB', sells: 'electronics,home', status: 'checked', delivery: 'next_day', site: 'https://www.argos.co.uk/' },
];
let sp = ukSpecialists('matcha', ['food'], routes);
ok(sp.length === 2 && sp[0].id === 'brewtea' && sp[1].id === 'teapal', 'matcha adds at most 2 checked UK specialists, shops naming matcha before a general food shop: ' + sp.map(s => s.id).join(','));
ok(!sp.some(s => s.id === 'slowtea' || s.id === 'argos'), 'shops without next-day delivery, and the big shops already listed, are not added again');
ok(sp[0].homeOnly && sp[0].note.includes('14:00') && sp[0].url.startsWith('https://'), 'a home-page link is marked as such and shows its order-by time');
ok(ukSpecialists('zxqv thing', [], routes).length === 0, 'no specialists when the kind of item isn’t clear');
ok(ukSpecialists('matcha', ['food'], []).length === 0, 'no specialists when the source finder has none');
