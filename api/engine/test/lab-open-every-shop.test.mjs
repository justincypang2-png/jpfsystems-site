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
