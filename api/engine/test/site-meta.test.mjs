// Guards the site's search-engine metadata (added 14 Dec 2026):
// - private pages stay out of search indexes (noindex tag, not in the sitemap, not blocked in
//   robots.txt, because a blocked crawler cannot read the noindex tag);
// - public pages keep a title, description, canonical address and share tags, and no tracking scripts.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = new URL('../../../', import.meta.url);
const read = f => readFileSync(fileURLToPath(new URL(f, root)), 'utf8');
const head = f => read(f).split(/<\/head>/i)[0];

let passed = 0, failed = 0;
const t = (name, fn) => { try { fn(); passed++; } catch (e) { failed++; console.error('FAIL', name, '\n  ', e.message); } };

const PRIVATE = ['hq.html', 'pitch.html', 'engine.html', 'shop-stats.html', 'control.html', 'direct-test.html'];
const PUBLIC = { 'index.html': 'https://www.jpfsystems.co/', 'jpf/index.html': 'https://www.jpfsystems.co/jpf/' };
const sitemap = read('sitemap.xml'), robots = read('robots.txt');

for (const f of PRIVATE) {
  t(`${f} carries noindex`, () => assert.match(head(f), /<meta name="robots" content="noindex, nofollow">/));
  t(`${f} is not in the sitemap`, () => assert.ok(!(sitemap.match(/<loc>[^<]*<\/loc>/g) || []).some(l => l.includes(f))));
  t(`${f} is not blocked in robots.txt`, () => assert.ok(!robots.split('\n').some(l => /^\s*Disallow:/i.test(l) && l.includes(f.replace('.html', '')))));
}
for (const [f, url] of Object.entries(PUBLIC)) {
  const h = head(f);
  const get = re => (h.match(re) || [])[1] || '';
  const title = get(/<title>([^<]+)<\/title>/), desc = get(/<meta name="description" content="([^"]+)">/);
  t(`${f} has a title of sensible length`, () => assert.ok(title.length >= 20 && title.length <= 65, title));
  t(`${f} has a description of sensible length`, () => assert.ok(desc.length >= 70 && desc.length <= 165, String(desc.length)));
  t(`${f} canonical and og:url`, () => { assert.ok(h.includes(`<link rel="canonical" href="${url}">`)); assert.ok(h.includes(`<meta property="og:url" content="${url}">`)); });
  t(`${f} share tags repeat the title and description`, () => {
    for (const k of ['property="og:title"', 'name="twitter:title"']) assert.ok(h.includes(`<meta ${k} content="${title}">`), k);
    for (const k of ['property="og:description"', 'name="twitter:description"']) assert.ok(h.includes(`<meta ${k} content="${desc}">`), k);
  });
  t(`${f} is indexable and listed in the sitemap`, () => { assert.ok(!/name="robots"[^>]*noindex/.test(h)); assert.ok(sitemap.includes(`<loc>${url}</loc>`)); });
  t(`${f} has no tracking scripts`, () => assert.ok(!/googletagmanager|google-analytics|gtag\(|fbq\(|connect\.facebook|hotjar|clarity\.ms|plausible|segment\.com/i.test(read(f))));
}
for (const f of ['index.html', 'pitch.html']) t(`${f} has a share picture that exists`, () => { assert.ok(head(f).includes('<meta property="og:image" content="https://www.jpfsystems.co/share.png">'));
  const b = readFileSync(fileURLToPath(new URL('share.png', root))); assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [1200, 630]); assert.ok(b.length < 200e3, 'over 200 KB'); });
t('index.html metadata makes no "every shop" claim', () => assert.ok(!/every/i.test(head('index.html').split('<style')[0])));

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
