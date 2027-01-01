// Sandbox experiment "amazon-site-reader" (api/lab/experiments/amazon-site-reader.js), with Amazon mocked: it names itself,
// obeys robots.txt, reads one page, keeps facts only, and treats every refusal as final for 6 hours.
import exp, { readSearchPage, turnedAway, UA } from '../../lab/experiments/amazon-site-reader.js';
let passed = 0, failed = 0;
const ok = (c, m) => { if (c) { passed++; console.log('ok  ', m); } else { failed++; process.exitCode = 1; console.error('FAIL', m); } };
const block = (asin, title, price, extra = '') => `<div data-asin="${asin}" data-index="1" data-component-type="s-search-result" class="s-result-item">
  <img src="https://m.media-amazon.com/images/I/${asin}.jpg"><h2 aria-label="${title}" class="a-size-base"><span>${title}</span></h2>
  ${price ? `<span class="a-price"><span class="a-offscreen">£${price}</span></span>` : ''}${extra}</div>`;
const PAGE = '<html><body>' + block('B0KETTLE01', 'Russell Hobbs Kettle 1.7L &amp; Filter', '24.99', '<i class="a-icon a-icon-prime" aria-label="Amazon Prime"></i>')
  + block('B0KETTLE02', 'Glass Kettle 1.5L', '1,019.50') + block('B0KETTLE03', 'Advert Kettle', '9.99', '<span>Sponsored</span>')
  + block('B0KETTLE04', 'No Price Kettle', '') + block('B0KETTLE01', 'Russell Hobbs Kettle 1.7L again', '24.99') + '<div data-asin="B0NOTRESULT" class="other">x</div></body></html>';

const items = readSearchPage(PAGE, 'nolag-21');
ok(items.length === 2 && items[0].asin === 'B0KETTLE01' && items[1].price === 1019.5, 'reads real results once each; skips adverts, repeats and ones with no price (' + items.length + ')');
ok(items[0].name === 'Russell Hobbs Kettle 1.7L & Filter' && items[0].prime && !items[1].prime, 'name, price and the Prime mark are read');
ok(items[0].url === 'https://www.amazon.co.uk/dp/B0KETTLE01?tag=nolag-21' && !JSON.stringify(items).includes('media-amazon'), 'links go to the product with Vefra’s tag; no photo is kept');
ok(turnedAway(503, '') === 'answer 503' && /robot check/.test(turnedAway(200, '<title>Robot Check</title>')) && /automated access/.test(turnedAway(200, 'To discuss automated access to Amazon data please contact api-services-support@amazon.com')) && turnedAway(200, PAGE) === null,
  'a 503, a robot check and Amazon’s automated-access notice all count as being turned away; a normal page does not');

const mk = () => { const c = new Map(); return { cacheGet: async (k, ms) => { const h = c.get(k); return h && Date.now() - h.t < ms ? h.v : null; }, cachePut: async (k, v) => { c.set(k, { t: Date.now(), v }); }, c }; };
let calls = [], robots = 'User-agent: *\nDisallow: /gp/cart\n', page = { status: 200, text: PAGE };
globalThis.fetch = async (u, o = {}) => { calls.push({ u: String(u), ua: o.headers['User-Agent'] });
  return String(u).endsWith('/robots.txt') ? new Response(robots) : new Response(page.text, { status: page.status }); };
const run = (q, c, source = 'auto-hourly') => exp.run({ env: { AMAZON_PARTNER_TAG: 'nolag-21' }, q, source, cacheGet: c.cacheGet, cachePut: c.cachePut });

let c = mk(), r = await run('kettle', c);
ok(r.ok && r.summary.found === 2 && r.summary.prime === 1 && r.summary.cheapest === 24.99 && /Read 2 products/.test(r.verdict), 'a trial reads the page and says what it found (' + r.verdict + ')');
ok(calls.length === 2 && calls[0].u.endsWith('/robots.txt') && calls[1].u === 'https://www.amazon.co.uk/s?k=kettle', 'it opens robots.txt first, then exactly one search page');
ok(calls.every(x => x.ua === UA && /^NoLagBot\//.test(x.ua) && !/Mozilla|Chrome|Safari/.test(x.ua)), 'it always names itself NoLagBot, never a browser');
calls = []; r = await run('Kettle', c);
ok(r.cached && !calls.length, 'the same search within 6 hours asks Amazon nothing');
calls = []; await run('toaster', c);
ok(calls.length === 1, 'robots.txt is kept for the day, so the next search is one request');

// robots.txt says no: the page is never opened
c = mk(); calls = []; robots = 'User-agent: *\nDisallow: /s?\n'; r = await run('kettle', c);
ok(!r.ok && /robots\.txt does not allow/.test(r.verdict) && calls.length === 1, 'when robots.txt disallows the search page it is not opened');
c = mk(); calls = []; robots = 'User-agent: *\nAllow: /\n\nUser-agent: NoLagBot\nDisallow: /\n'; r = await run('kettle', c);
ok(!r.ok && calls.length === 1, 'a rule naming NoLagBot is obeyed over the general one');

// Turned away: say so, and stay away
c = mk(); calls = []; robots = 'User-agent: *\nDisallow:\n'; page = { status: 503, text: 'Sorry' }; r = await run('kettle', c);
ok(!r.ok && /turned the reader away \(answer 503\)/.test(r.verdict) && calls.length === 2, 'a 503 is reported as Amazon turning the reader away, with no retry');
calls = []; page = { status: 200, text: PAGE }; r = await run('toaster', c);
ok(!r.ok && r.skipped === 'refused' && !calls.length && /waits 6 hours/.test(r.error), 'after a refusal the hourly trials ask Amazon nothing for 6 hours');
calls = []; r = await run('toaster', c, 'hq');
ok(r.ok && calls.length === 1, 'JP’s own Try in HQ may ask once more');
c = mk(); page = { status: 200, text: '<html><title>Robot Check</title>Enter the characters you see below</html>' }; r = await run('kettle', c);
ok(!r.ok && /robot check/.test(r.verdict), 'a robot-check page is a refusal, not an empty result');
c = mk(); page = { status: 200, text: '<html><body>new layout</body></html>' }; r = await run('kettle', c);
ok(!r.ok && /layout/.test(r.verdict) && !c.c.has('amzsite|kettle'), 'a page it cannot read is reported as such and not kept');
console.log(`${passed} passed, ${failed} failed`);
