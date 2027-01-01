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


// 1 Jan care check: the scan was killed at 90 min with no output three runs in a row (31 Dec 10:49, 13:16, 1 Jan 01:34).
// A robots.txt rule with a run of stars made the old regex matcher backtrack for minutes-to-hours and freeze Node.
{
  const { allowed, ruleMatches } = await import('../../lab/experiments/shop-permissions.js');
  const t0 = Date.now();
  for (const n of [12, 20, 40]) allowed([{ allow: false, path: '/' + '*'.repeat(n) + 'zz' }, { allow: false, path: '/*' + 'e*'.repeat(n) + 'q$' }], '/products/example-item');
  ok(Date.now() - t0 < 200, `robots rules with 12-40 stars are matched at once (${Date.now() - t0} ms; 12 stars took 3,400 ms before)`);
  // Same answers as the old regex matcher on thousands of random rules and paths (old one only on short rules, where it's quick).
  const oldMatch = (rule, path) => new RegExp('^' + rule.split('*').map(x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*').replace(/\\\$$/, '$')).test(path);
  let seed = 7; const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const alpha = ['/', 'p', 'e', '-', '*', '*', '$', '?', 'x'];
  const paths = ['/products/example-item', '/product/example-item', '/p/example-item', '/', '/pe$x', '/p?e', '/search?q=x'];
  let diff = 0, tried = 0;
  for (let k = 0; k < 4000; k++) {
    let r = '/'; const len = 1 + rnd(7); for (let j = 0; j < len; j++) r += alpha[rnd(alpha.length)];
    for (const path of paths) { tried++; if (oldMatch(r, path) !== ruleMatches(r, path)) { diff++; if (diff < 4) console.log('  differs:', JSON.stringify(r), path); } }
  }
  ok(diff === 0, `new robots matcher agrees with the old one on ${tried} random rule/path pairs (${diff} differ)`);
  ok(ruleMatches('/products/', '/products/x') && !ruleMatches('/products/$', '/products/x') && ruleMatches('/*.pdf$', '/a/b.pdf') && !ruleMatches('/*.pdf$', '/a/b.pdf?x') && ruleMatches('/*?', '/p?e'), 'prefix, $ end and * still work as robots.txt says');
}
{
  const { scanAll, saveBatches, withPrevious } = await import('../permscan.mjs');
  const shops = Array.from({ length: 50 }, (_, i) => ({ id: 's' + i, name: 'Shop ' + i }));
  let clock = 0; const logs = [];
  const r = await scanAll(shops, { scan: async s => { clock += 60e3; return { id: s.id, name: s.name, overall: 'green' }; }, workers: 2, budgetMs: 10 * 60e3, now: () => clock, log: m => logs.push(m) });
  ok(r.stopped && r.out.length > 0 && r.out.length < 50, `a scan that runs out of time stops starting shops and keeps what it has (${r.out.length} of 50)`);
  const full = await scanAll(shops, { scan: async s => ({ id: s.id, name: s.name, overall: 'amber' }), workers: 3, log: m => logs.push(m) });
  ok(!full.stopped && full.out.length === 50, 'a scan inside its time budget covers every shop');
  const many = Array.from({ length: 401 }, (_, i) => ({ id: 'm' + i, name: 'M' + i }));
  const lg = []; await scanAll(many, { scan: async s => ({ id: s.id, name: s.name, overall: 'red' }), workers: 4, log: m => lg.push(m) });
  ok(lg.length === 2 && /200 of 401 shops scanned/.test(lg[0]), 'the log shows progress every 200 shops, so a slow scan is visible in Actions: ' + lg[0]);
  const rows = Array.from({ length: 2200 }, (_, i) => ({ k: 'permscan|shop' + i, ts: '2027-01-01T05:00:00Z', v: JSON.stringify({ id: 'shop' + i, name: "O'Neill & Co " + i, quote: 'x'.repeat(300) }) }));
  const st = saveBatches(rows);
  ok(st.length < 60 && st.every(x => x.length < 100000), `2,200 shops save in ${st.length} statements, each under D1's ~100 KB limit (largest ${Math.max(...st.map(x => x.length))} bytes)`);
  ok(st.join('').split("O''Neill").length - 1 === 2200, 'every row is saved once, quotes escaped');
  const merged = withPrevious([{ id: 'a', name: 'A', overall: 'red' }], [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }, { id: 'd', name: 'D' }], { shops: [{ id: 'b', name: 'B', overall: 'green' }], amberIds: ['c'], redIds: ['a'] });
  ok(merged.length === 3 && merged.find(x => x.id === 'b').overall === 'green' && merged.find(x => x.id === 'a').overall === 'red', 'a cut-short summary keeps the last colour for shops it didn\u2019t reach (and today\u2019s for those it did)');
}

// 1 Jan 2027: three faults found while listing the shops for JP. (a) 320 shops saved without "https://" were never asked, and
// counted as unclear. (b) About 40 green shops had been judged on a page that isn't their terms: a blog, a category, a product.
// (c) When several pages were read, the last one won, not the strictest.
{
  const { originOf, namesTerms, readsLikeTerms, termsAnswer, wantsRecheck, sameAnswer, recheck } = await import('../permscan.mjs');
  ok(originOf('asos.com') === 'https://asos.com' && originOf('https://www.apple.com/uk/') === 'https://www.apple.com' && originOf(' uk.tommy.com ') === 'https://uk.tommy.com',
    'a shop saved as "asos.com" is asked at https://asos.com');
  let threw = false; try { originOf(''); } catch { threw = true; } ok(threw, 'a shop with no address at all is still an error, not a guess');

  const yes = [['/policies/terms-of-service', 'Terms of service'], ['/acatalog/T---Cs.html', 'T &amp; Cs'], ['/shop/t-c-39-s/info_3.html', ''], ['/info', 'Terms &amp; Conditions'], ['/content/8-termsconditions', ''],
    ['/conditions', ''], ['/terms_and_conditions.aspx', ''], ['/tandc', ''], ['/help', 'Ts &amp; Cs'], ['/trading-terms', 'Trading Terms'], ['/x', 'Conditions of Trade'], ['/pages/legal', 'Legal'], ['/terms-of-business', ''], ['/legal', 'Website terms, privacy and cookies']];
  const no = [['/collections/blanket-and-cushions-crochet-kits', 'Blanket and cushion kits'], ['/blogs/little-lifters-blog/7-fun-parent-and-child-workouts-you-can-do-together', 'Workouts'],
    ['/health/skin-conditions/rashes', 'Rashes'], ['/collections/shop-by-foot-conditions-for-women', 'Foot conditions'], ['/condition/heart-conditions', 'Heart conditions'], ['/gift-aid-terms', 'Gift Aid terms'],
    ['/pages/klarna', 'Klarna terms'], ['/family-card-terms-and-conditions/', 'Family Card'], ['/sim-terms-and-conditions/', 'SIM terms'], ['/uk/en/UGC-terms', 'UGC terms'], ['/products/reverse-osmosis-hot-and-cold-water-dispenser', 'Dispenser'],
    ['/en/c/legal/blt6011b3365551842b/payment-methods', 'Payment methods'], ['/pages/delivery', 'Delivery terms'],
    ['/pages/our-gift-card-terms-of-use', 'Gift card terms of use'], ['/pages/black-friday-terms-conditions', 'Black Friday T&amp;Cs'], ['/pages/christmas-terms-and-conditions', ''], ['/campaign/terms-and-conditions/NOTHSWelcome', 'Terms &amp; conditions'],
    ['/mobile-terms-of-service', ''], ['/pages/accessibility-legal', 'Accessibility'], ['/business-tcs/', 'Business T&amp;Cs']];
  ok(yes.every(([p, l]) => namesTerms(p, l)), 'real terms pages are recognised: ' + (yes.filter(([p, l]) => !namesTerms(p, l)).join(' ') || 'all ' + yes.length));
  ok(no.every(([p, l]) => !namesTerms(p, l)), 'pages that only look alike are not (green shops of 1 Jan 2027): ' + (no.filter(([p, l]) => namesTerms(p, l)).join(' ') || 'all ' + no.length));

  const terms = 'These terms and conditions apply to every order placed with Example Shop Ltd. We reserve the right to change prices. Our liability is limited to the price paid. These terms are governed by the law of England. '.repeat(10);
  const blog = 'Seven fun workouts you can do with your child at home. Roll out a mat, warm up gently and take turns. By subscribing you agree to our terms and conditions. '.repeat(15);
  ok(readsLikeTerms(terms) && !readsLikeTerms(blog), 'a contract reads like terms; a blog with "you agree to our terms" in its footer does not');
  ok(termsAnswer([{ url: 'blog', text: blog }]).verdict === 'unknown' && termsAnswer([{ url: 't', text: terms }]).verdict === 'silent', 'a page that isn’t terms gives no answer, so the shop is unclear, not green');
  const personal = terms + 'The content of this site is for your personal, non-commercial use only.';
  const a1 = termsAnswer([{ url: 'use', text: personal }, { url: 'sale', text: terms }]);
  ok(a1.verdict === 'limits' && a1.url === 'use', 'the strictest page wins, whichever was read last, and it is the page recorded');
  ok(termsAnswer([{ url: 'a', text: blog + ' You must not use any robot or scraper to access this site.' }]).verdict === 'forbids', 'a ban counts wherever it is written');
  const L2 = termsLinks('<a href="/collections/blanket-and-cushions-crochet-kits">Blanket and cushion kits</a><a href="https://www.shop.test/info">Terms &amp; Conditions</a><a href="/skin-conditions">Skin conditions</a>', 'https://www.shop.test/');
  ok(L2.length === 1 && L2[0] === 'https://www.shop.test/info', 'only the real terms link is followed from the home page');

  ok(wantsRecheck(null) && wantsRecheck({ id: 'asos', overall: 'amber', error: 'Invalid URL' }) && wantsRecheck({ overall: 'green', checked: 'x' }) && wantsRecheck({ overall: 'amber', checked: 'x' }) && !wantsRecheck({ overall: 'red', checked: 'x' }),
    'a re-check asks every shop that isn’t red: a no stays a no');
  const { PAGE_BYTES } = await import('../permscan.mjs'); const { readFileSync } = await import('node:fs');
  const code = readFileSync(new URL('../permscan.mjs', import.meta.url), 'utf8');
  ok(PAGE_BYTES >= 5e6 && /buf\.slice\(0, PAGE_BYTES\)/.test(code), 'a long page is read to its end: Shopify menus alone fill 600,000 bytes, and the terms come after them');
  ok(!/console\.log\([^\n]*(x\.name|x\.id|s\.name|\$\{x\.termsUrl)/.test(code), 'no shop names in the public Actions log');
  ok(sameAnswer({ id: 'a', overall: 'green', checked: '1' }, { id: 'a', overall: 'green', checked: '2' }) && !sameAnswer({ id: 'a', overall: 'green' }, { id: 'a', overall: 'red' }), 'only a changed answer is saved, not a newer date');

  // The whole re-check on a small database: one never asked, one wrongly green, one still green, one red, one that doesn't answer.
  const { DatabaseSync } = await import('node:sqlite'); const { mkdtempSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const file = join(mkdtempSync(join(tmpdir(), 'permscan-')), 'x.db'), db = new DatabaseSync(file);
  db.exec('CREATE TABLE lab_cache (k TEXT PRIMARY KEY, ts TEXT, v TEXT); CREATE TABLE lab_log (ts TEXT, experiment TEXT, who TEXT, text TEXT)');
  const row = (id, o) => db.prepare('INSERT INTO lab_cache VALUES (?, ?, ?)').run('permscan|' + id, 't0', JSON.stringify({ id, name: id, checked: 't0', homeStatus: 200, ...o }));
  row('asos', { overall: 'amber', error: 'Invalid URL', checked: undefined, homeStatus: undefined }); row('wool', { overall: 'green', terms: 'silent' }); row('good', { overall: 'green', terms: 'silent' });
  row('bad', { overall: 'red', terms: 'forbids' }); row('down', { overall: 'green', terms: 'silent' });
  const asked = [], was = process.env.LOCAL_DB; process.env.LOCAL_DB = file;
  const say = console.log; console.log = () => {};
  const answers = { asos: { overall: 'red', terms: 'forbids' }, wool: { overall: 'amber', terms: 'unknown' }, good: { overall: 'green', terms: 'silent' }, down: { overall: 'amber', terms: 'unknown', homeStatus: 0 } };
  await recheck(['asos', 'wool', 'good', 'bad', 'down'].map(id => ({ id, name: id })), { scan: async s => { asked.push(s.id); return { id: s.id, name: s.name, homeStatus: 200, ...answers[s.id], checked: 't1' }; }, workers: 1 });
  console.log = say; if (was === undefined) delete process.env.LOCAL_DB; else process.env.LOCAL_DB = was;
  const got = id => db.prepare('SELECT ts, v FROM lab_cache WHERE k = ?').get('permscan|' + id), sum = JSON.parse(got('summary').v);
  ok(asked.sort().join() === 'asos,down,good,wool', 'the red shop is not asked again');
  ok(got('asos').ts === 't1' && got('wool').ts === 't1' && got('good').ts === 't0' && got('down').ts === 't0', 'two changed answers are saved; the same answer and a shop that didn’t answer stay as they were');
  ok(sum.checked === 5 && sum.green === 2 && sum.amber === 1 && sum.red === 2, `the summary still covers every shop (${sum.green} green, ${sum.amber} amber, ${sum.red} red)`);
  ok(/Permission re-check of 4 shops, 2 answers changed: 2 allow automated reading \(was 3\)/.test(db.prepare('SELECT text FROM lab_log').get().text), 'the log line says what changed');
}

// 2 Jan 2027: the clauses most UK shops copy from a template say "no commercial use" in words the scan didn't look for.
{
  const { keepsContent } = await import('../permscan.mjs');
  const keep = ['You must not use any part of the content on our site for commercial purposes without obtaining a licence to do so from us or our licensors.',
    'You may not use any part of the materials on this website for commercial purposes without first obtaining a licence from us.',
    'This website is for private use only and must not be used for any commercial purpose.',
    'We only provide our site for domestic and private use.', 'You agree not to use our site for any commercial or business purposes.',
    'You may download or print pages of this website for your own personal and non-commercial use.',
    'No part of this site may be reproduced or stored in any other website or included in any public or private electronic retrieval system or service without our prior written permission.',
    'You must not systematically extract or re-utilise parts of the contents of the site without our consent.',
    'The content of this site is for your personal, non-commercial use only.'];
  const free = ['We only supply the products for domestic and private use.', 'You agree not to use the product for any commercial, business or re-sale purposes, and we have no liability to you for any loss of profit.',
    'If you use the goods for any commercial purpose we will have no liability to you.', 'Commercial customers should contact our trade team.', 'When you use our site we process your personal data for the purposes set out in our privacy policy.',
    'We deliver to business addresses but not to hotels.', 'Our website uses cookies to improve your visit.', 'Warranties do not cover items used in a commercial setting.'];
  ok(keep.every(keepsContent), 'the usual UK "no commercial use" clauses mean ask first: ' + (keep.filter(x => !keepsContent(x)).join(' | ') || 'all ' + keep.length));
  ok(!free.some(keepsContent), 'limits on using the goods, and ordinary sentences, do not: ' + (free.filter(keepsContent).join(' | ') || 'all ' + free.length));
  ok(termsVerdict(pad + keep[0]).verdict === 'limits' && termsVerdict(pad + free[1]).verdict === 'silent', 'the verdict follows');
}

console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
