// Live smoke test, run every night by .github/workflows/watchdog.yml in a real browser (Playwright, Chromium).
// Opens the live site like a visitor would and checks the parts people rely on. Prints a JSON summary; exits 1 if anything is broken.
// Shared search links (?q=) are not counted as searches, so this test doesn't add to the visitor numbers.
// Local try-out: SITE=http://localhost:8765 MOCK_API=1 node smoke.mjs
import { chromium } from 'playwright';
const SITE = (process.env.SITE || 'https://www.jpfsystems.co').replace(/\/$/, '');
const out = { site: SITE, when: new Date().toISOString(), steps: [], ok: true };
const step = (name, pass, detail) => { out.steps.push({ name, pass, detail }); if (!pass) out.ok = false; };
const browser = await chromium.launch();
const page = async () => {
  const p = await (await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB', timezoneId: 'Europe/London' })).newPage();
  p.errors = []; p.on('pageerror', e => p.errors.push(String(e).slice(0, 200)));
  if (process.env.MOCK_API) await p.route('**/nolag-api.**/**', r => {
    const u = r.request().url();
    if (u.includes('/search')) return r.fulfill({ json: { products: [{ shop: 'eBay', name: 'Air fryer 4L', price: 39.99, fee: 'Free delivery', speed: 'tomorrow', live: true, url: 'https://www.ebay.co.uk/itm/1', img: '' }] }, headers: { 'Access-Control-Allow-Origin': '*' } });
    if (u.includes('/status')) return r.fulfill({ json: { sources: [], extras: [], catalogue: {}, week: {} }, headers: { 'Access-Control-Allow-Origin': '*' } });
    if (u.includes('/health')) return r.fulfill({ json: { overall: 'ok', checks: [], incidents: [], ideas: [] }, headers: { 'Access-Control-Allow-Origin': '*' } });
    if (u.includes('/direct/stats')) return r.fulfill({ status: 404, json: { ok: false, error: 'This link isn’t right.' }, headers: { 'Access-Control-Allow-Origin': '*' } });
    return r.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  return p;
};
try {
  // 1) A real search shows real products
  let p = await page();
  await p.goto(SITE + '/?q=air%20fryer', { waitUntil: 'domcontentloaded' });
  const cards = await p.waitForSelector('#pgroups .pcard', { timeout: 20000 }).then(() => p.locator('#pgroups .pcard').count()).catch(() => 0);
  const pick = await p.locator('#picks').innerText().catch(() => '');
  step('Search "air fryer" shows products', cards > 0, `${cards} product cards; pick: ${pick.replace(/\s+/g, ' ').slice(0, 80)}`);
  step('No script errors on the results page', p.errors.length === 0, p.errors.join(' | ') || 'none');
  const enH1 = await p.locator('h1').first().innerText().catch(() => '');
  // 2) Three languages load their translations (left-to-right, right-to-left, and Japanese)
  for (const lang of ['fr', 'ar', 'ja']) {
    p = await page();
    await p.goto(`${SITE}/?lang=${lang}`, { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(2500);
    const h1 = await p.locator('h1').first().innerText().catch(() => ''), htmlLang = await p.evaluate(() => document.documentElement.lang);
    const width = await p.evaluate(() => document.documentElement.scrollWidth);
    step(`Language ${lang}`, htmlLang.startsWith(lang) && h1 && h1 !== enH1 && width <= 390 && !p.errors.length, `lang=${htmlLang}, heading "${h1.slice(0, 40)}", width ${width}px${p.errors.length ? ', errors: ' + p.errors.join(' | ') : ''}`);
  }
  // 3) Engine view and control room load and talk to the engine
  p = await page();
  await p.goto(SITE + '/engine.html', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => !/Checking the engine/.test(document.querySelector('#finding')?.textContent || 'Checking the engine'), null, { timeout: 15000 }).catch(() => {});
  const finding = await p.locator('#finding').innerText().catch(() => '');
  step('Engine view answers', !!finding && !/Checking|didn’t answer/.test(finding) && !p.errors.length, finding.slice(0, 90));
  p = await page();
  await p.goto(SITE + '/hq.html', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => !/Checking/.test(document.querySelector('#ov-head')?.textContent || 'Checking'), null, { timeout: 15000 }).catch(() => {});
  const overall = await p.locator('#ov-head').innerText().catch(() => '');
  step('Vefra HQ answers', !!overall && !/Checking|didn’t answer/.test(overall) && !p.errors.length, overall.slice(0, 90));
  // The pitch page shows live numbers and draws its charts (1 Jan 2027): it is the page JP sends to people, so it must never be the broken one
  p = await page();
  await p.goto(SITE + '/pitch.html', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => /comes from the live system/.test(document.querySelector('#asof')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
  const asof = await p.locator('#asof').innerText().catch(() => ''), rows = await p.locator('#board .bo').count(), pw = await p.evaluate(() => document.documentElement.scrollWidth);
  step('Pitch page shows live numbers', /live system/.test(asof) && rows === 9 && pw <= 390 && !p.errors.length, `${asof.slice(0, 120)}, ${Math.max(0, rows - 1)} jobs on the board, width ${pw}px${p.errors.length ? ', errors: ' + p.errors.join(' | ') : ''}`);
  // 4) Vefra Direct: the Sell on Vefra page and its form work (an empty form is stopped in the browser, so nothing is sent)
  p = await page();
  await p.goto(SITE + '/#sell', { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#df', { state: 'visible', timeout: 10000 }).catch(() => {});
  await p.locator('#df button.go').click().catch(() => {});
  await p.waitForTimeout(400);
  const marked = await p.locator('#df .invalid').count(), sellW = await p.evaluate(() => document.documentElement.scrollWidth);
  step('Sell on Vefra page and form', marked >= 5 && sellW <= 390 && !p.errors.length, `${marked} questions marked when sent empty, width ${sellW}px${p.errors.length ? ', errors: ' + p.errors.join(' | ') : ''}`);
  // 5) Vefra's hidden test shop still shows with ?test=1, linked through /go (this proves the product run and Direct search work)
  if (!process.env.MOCK_API) {
    p = await page();
    await p.goto(SITE + '/?q=air%20fryer&test=1', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#pgroups .pcard', { timeout: 20000 }).catch(() => {});
    const t = await p.evaluate(() => { const li = [...document.querySelectorAll('#pgroups .pcard')].find(x => /Vefra test item/.test(x.textContent)); return li ? { text: li.textContent.replace(/\s+/g, ' ').slice(0, 120), href: li.querySelector('a.pbuy')?.href || '' } : null; });
    step('Vefra Direct test shop shows in search', !!t && /\/go\/nolag-test\?/.test(t.href) && /Arrives|Today|Tomorrow|\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/.test(t.text), t ? t.text : 'not found (the product run may have stopped reading shop files)');
  }
  // 6) A shop's private page answers (with a wrong link it must say so, not hang)
  p = await page();
  await p.goto(SITE + '/shop-stats.html?shop=nolag-test&t=wrong', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => !/Loading/.test(document.querySelector('#body')?.textContent || 'Loading'), null, { timeout: 15000 }).catch(() => {});
  const sh = await p.locator('#title').innerText().catch(() => '');
  step('Shop’s private page answers', /isn’t right/.test(sh) && !p.errors.length, sh.slice(0, 90));
} catch (e) { step('Smoke test ran', false, String(e).slice(0, 200)); }
await browser.close();
console.log(JSON.stringify(out, null, 2));
process.exit(out.ok ? 0 : 1);
