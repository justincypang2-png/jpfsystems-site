// Tests for the permission scan's pure helpers: reading terms, finding the terms link, spotting bot blocks, the verdict.
import { termsVerdict, termsLinks, blocked, blockedBy, overall, textOf, summaryOf } from '../permscan.mjs';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } };
const pad = 'This website is operated by Example Shop Ltd. '.repeat(40);

ok(termsVerdict(pad + 'You must not use any robot, spider, scraper or other automated means to access the site.').verdict === 'forbids', 'a clause banning robots and scrapers is read as forbids');
ok(termsVerdict(pad + 'SECTION 12 - PROHIBITED USES In addition to other prohibitions as set forth in the Terms of Service, you are prohibited from using the site or its content: (a) for any unlawful purpose; (b) to solicit others to perform or participate in any unlawful acts; (c) to violate any regulations; (j) to spam, phish, pharm, pretext, spider, crawl, or scrape; (k) for any obscene or immoral purpose.').verdict === 'forbids', 'Shopify’s standard prohibited-uses list (scrape in item j, the ban in the heading) is read as forbids');
ok(termsVerdict(pad + 'Our warehouse uses a robot to pack orders quickly. ' + pad).verdict === 'silent', 'a robot in the warehouse, with no ban nearby, isn’t a ban');
ok(termsVerdict(pad + 'You may not use data mining, robots or similar data gathering and extraction tools without our prior written consent.').verdict === 'forbids', 'data mining without consent is read as forbids');
ok(termsVerdict(pad + 'The content of this site is for your personal, non-commercial use only.').verdict === 'limits', 'personal, non-commercial use only is read as limits');
ok(termsVerdict(pad + 'We deliver next day across the UK. Our robot vacuum cleaners are the best.').verdict === 'silent', 'a product called a robot isn’t a ban');
ok(termsVerdict('Too short to judge.').verdict === 'unknown', 'a page too short to be terms is unknown');

const home = `<footer><a href="/pages/delivery">Delivery</a><a href="/policies/terms-of-service">Terms of Service</a><a href="https://other.example/terms">Partner terms</a>
  <a href="/terms-and-conditions">Terms &amp; Conditions</a><a href="/privacy">Privacy</a><a href="/gift-card-terms">Gift card terms</a></footer><script src="https://cdn.shopify.com/x.js"></script>`;
const L = termsLinks(home, 'https://www.example.co.uk/');
ok(L[0] === 'https://www.example.co.uk/policies/terms-of-service' && L.includes('https://www.example.co.uk/terms-and-conditions') && !L.some(u => /other\.example|gift-card|privacy|delivery/.test(u)), 'terms links: same site only, terms of service first, not gift cards, privacy or delivery');
ok(termsLinks('<a href="/info/help/giveaway-terms-and-conditions">Giveaway T&Cs</a><a href="/club/trade-club-credit-terms-and-conditions">Credit terms</a>', 'https://www.shop.test/').length === 0, 'giveaway and credit-account terms aren’t the website’s terms of use');
ok(blocked(403, '') && blocked(200, '<title>Just a moment...</title><div id="challenge-platform">') && !blocked(200, '<html>Shop</html>'), 'a 403 or a bot-check page counts as turned away');
ok(blockedBy(403, '') === 'answer 403' && blockedBy(200, '<title>Just a moment...</title>') === 'a bot-check page, answer 200' && blockedBy(200, '<html>Shop</html>') === null,
  'blockedBy names how: travellingwithpets on 28 Dec served a bot-check page with status 200, and its tracker note read "(answer 200)", a contradiction; now it says "a bot-check page, answer 200"');
ok(overall({ robots: 'allows', block: false, terms: 'silent' }) === 'green' && overall({ robots: 'allows', block: false, terms: 'forbids' }) === 'red'
  && overall({ robots: 'blocks', block: false, terms: 'silent' }) === 'red' && overall({ robots: 'allows', block: true, terms: 'silent' }) === 'red'
  && overall({ robots: 'allows', block: false, terms: 'unknown' }) === 'amber' && overall({ robots: 'allows', block: false, terms: 'limits' }) === 'amber', 'verdict: green only when all three allow it');
ok(textOf('<p>Hi&nbsp;there</p><script>var x=1</script>') === 'Hi there', 'page text without scripts');

// The summary row must fit in one D1 statement (~100 KB). The 16 Dec 03:14 scan of 1,346 shops failed with SQLITE_TOOBIG.
{
  const kinds = ['green', 'amber', 'red', 'amber'];
  const fake = len => Array.from({ length: len }, (_, i) => ({ id: 'shop-number-' + i, name: 'A Fairly Long Shop Name Ltd ' + i, overall: kinds[i % 4], terms: 'silent', robots: 'allows' }));
  const lit = v => "'" + String(v).replace(/'/g, "''") + "'";
  const sqlOf = s => `INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES ('permscan|summary', ${lit(s.ts)}, ${lit(JSON.stringify(s))})`;
  const s = summaryOf(fake(2000), '2026-12-16T03:39:00Z');
  ok(sqlOf(s).length < 95000, `a summary of 2,000 shops (a quarter green, as on 15 Dec) fits in one statement (${sqlOf(s).length} bytes)`);
  ok(s.checked === 2000 && s.green === 500 && s.shops.length === 500 && s.shops.every(x => x.overall === 'green' && x.name)
    && s.amberIds.length === 1000 && s.redIds.length === 500, 'the summary names green shops and lists amber and red by id');
  const big = summaryOf(fake(5000), 'x');
  ok(sqlOf(big).length < 95000 && !big.shops && big.greenIds.length === 1250, `5,000 shops still fit: green shops drop to ids rather than the scan failing (${sqlOf(big).length} bytes)`);
  const { mergeScan } = await import('../../lab/experiments/shop-permissions.js');
  const m = mergeScan(summaryOf([{ id: 'amazon', name: 'Amazon UK', overall: 'amber' }, { id: 'lakeland', name: 'Lakeland', overall: 'green' }, { id: 'ao', name: 'AO', overall: 'red' }], 'x'),
    [{ id: 'amazon', name: 'Amazon UK', overall: 'red' }]);
  ok(m.checked === 3 && m.green.join() === 'Lakeland' && m.red === 2 && m.amber === 0 && m.corrected.join() === 'Amazon UK', 'the Sandbox reads the compact summary, naming a corrected shop from its own list');
}

// The scan must finish inside the workflow's 90-minute limit, or the day's scan is lost whole: the 13:16 scheduled scan
// on 31 Dec (2,179 shops, 3 workers) was cancelled at 90 minutes with nothing saved, and HQ showed 30 Dec data all day.
// Worst measured pace that day: 90 min × 3 workers ÷ 2,179 shops ≈ 7.4 s per shop. At that pace the worker count must
// cover the list with room to grow (3,000 shops) inside 90 minutes.
{
  const { WORKERS } = await import('../permscan.mjs');
  const worstSecPerShop = (90 * 60 * 3) / 2179;
  const minutesFor = shops => (shops * worstSecPerShop) / WORKERS / 60;
  ok(minutesFor(3000) < 90, `at the 31 Dec worst pace, ${WORKERS} workers scan 3,000 shops in ${minutesFor(3000).toFixed(0)} min, inside the 90-minute limit`);
  ok(WORKERS >= 3, 'no fewer workers than the 3 that finished every scan before 31 Dec');
}

console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
