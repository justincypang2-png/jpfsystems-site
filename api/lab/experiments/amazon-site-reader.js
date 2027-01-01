// Experiment: read Amazon.co.uk's own search page.
// Asked for by JP on 1 Jan 2027, after he took hard rule 1 out of CLAUDE.md himself that day (commit 61d3673, 13:54 UTC)
// and said Amazon had agreed to Vefra reading its site. Amazon's request limits and the way it wants the reader to
// identify itself had not arrived when this was written, so until they do the reader keeps to what any site publishes:
//   1. It says who it is: the same NoLagBot name the tracker uses, never a browser's name.
//   2. It re-reads Amazon's robots.txt (kept a day) and opens the search page only if those rules allow NoLagBot to.
//   3. One page per search, nothing else: no product pages, no second page, no retry. An answer is kept 6 hours.
//   4. If Amazon turns it away (401/403/429/503, a robot check, or its "automated access" notice) it says so and leaves
//      Amazon alone for 6 hours. It is never to be changed to get round a refusal: a refusal is Amazon's answer.
// Facts only (name, price, Prime mark, link). No photos are read or kept (hard rule 6).
// Not tried on a real Amazon page yet: the session that wrote it could not reach Amazon, so the page-reading below comes
// from the general shape of Amazon's search page and the first trials will show whether it fits.
import { cleanText, r2 } from './lib.js';
import { rulesFor, allowed } from './shop-permissions.js';

export const UA = 'NoLagBot/0.1 (+https://www.jpfsystems.co/; Sandbox test: one Amazon search page per search)';
const BASE = 'https://www.amazon.co.uk';
const KEEP_MS = 6 * 3600e3, ROBOTS_MS = 24 * 3600e3;
const unent = s => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&pound;/g, '£');

// Amazon's ways of saying no. Its robot-check page answers 200, so the words matter as much as the number.
export function turnedAway(status, html) {
  if ([401, 403, 429, 503].includes(status)) return `answer ${status}`;
  const h = String(html || '').slice(0, 40000);
  if (/api-services-support@amazon|automated access to Amazon data/i.test(h)) return 'Amazon’s “automated access” notice';
  if (/Robot Check|Enter the characters you see below|Type the characters you see in this image|validateCaptcha|captcha/i.test(h)) return 'a robot check';
  return status === 200 ? null : `answer ${status}`;
}

// One search-result block per product. Sponsored places are adverts, not results, so they are left out.
export function readSearchPage(html, tag = '') {
  const out = [], seen = new Set();
  const parts = String(html || '').split(/(?=<div[^>]*\bdata-asin="[A-Z0-9]{10}")/);
  for (const part of parts) {
    const head = part.slice(0, part.indexOf('>') + 1);
    const asin = (head.match(/\bdata-asin="([A-Z0-9]{10})"/) || [])[1];
    if (!asin || seen.has(asin) || !/s-search-result/.test(head)) continue;
    if (/>\s*Sponsored\s*<|sp-sponsored-result|AdHolder/.test(part)) continue;
    const h2 = (part.match(/<h2[^>]*>([\s\S]*?)<\/h2>/) || [])[0] || '';
    const name = cleanText(unent((h2.match(/aria-label="([^"]+)"/) || [])[1] || h2.replace(/<[^>]+>/g, ' ')), 200);
    const pm = part.match(/class="a-offscreen">\s*(?:£|&pound;)\s*([\d,]+\.\d{2})/);
    const price = pm ? Number(pm[1].replace(/,/g, '')) : null;
    if (!name || !(price > 0)) continue;
    seen.add(asin);
    out.push({ shop: 'Amazon', asin, name, price: r2(price), prime: /a-icon-prime|aria-label="Amazon Prime"/.test(part),
      url: `${BASE}/dp/${asin}` + (tag ? '?tag=' + encodeURIComponent(tag) : '') });
  }
  return out;
}

export default {
  id: 'amazon-site-reader',
  async run({ env, q, cacheGet, cachePut, source }) {
    const ck = 'amzsite|' + q.toLowerCase();
    const hit = await cacheGet(ck, KEEP_MS);
    if (hit) return { ...hit, cached: true };
    // After a refusal, the hourly trials stay away for 6 hours. JP's own Try in HQ may ask once more.
    const no = source !== 'hq' && await cacheGet('amzsite|refused', KEEP_MS);
    if (no?.at) return { ok: false, skipped: 'refused', error: `Not tried: at ${no.at.slice(11, 16)} UTC on ${no.at.slice(0, 10)} Amazon turned the reader away (${no.how}). It waits 6 hours before asking again.` };
    const get = async path => {
      const r = await fetch(BASE + path, { headers: { 'User-Agent': UA, Accept: 'text/html,text/plain;q=0.9', 'Accept-Language': 'en-GB' }, redirect: 'follow' });
      return { status: r.status, text: await r.text() };
    };
    const refused = async how => { await cachePut('amzsite|refused', { at: new Date().toISOString(), how });
      return { ok: false, summary: { found: 0, refused: how }, verdict: `Amazon turned the reader away (${how}). Nothing was read, and it will not ask again for 6 hours.` }; };

    let robots = await cacheGet('amzsite|robots', ROBOTS_MS);
    if (!robots) {
      const rb = await get('/robots.txt');
      if (rb.status !== 200) return refused('robots.txt: ' + (turnedAway(rb.status, rb.text) || 'answer ' + rb.status));
      robots = { rules: rulesFor(rb.text, 'NoLagBot') };
      await cachePut('amzsite|robots', robots);
    }
    const path = '/s?k=' + encodeURIComponent(q);
    if (!allowed(robots.rules, path))
      return { ok: false, summary: { found: 0, robots: 'no' }, verdict: 'Amazon’s robots.txt does not allow NoLagBot to open its search page, so nothing was read.' };

    const page = await get(path);
    const how = turnedAway(page.status, page.text);
    if (how) return refused(how);
    const items = readSearchPage(page.text, env.AMAZON_PARTNER_TAG || '');
    const prime = items.filter(i => i.prime).length;
    const out = { ok: items.length > 0, items, summary: { found: items.length, prime, cheapest: items.length ? Math.min(...items.map(i => i.price)) : null },
      verdict: items.length ? `Read ${items.length} products from Amazon’s search page for “${cleanText(q, 60)}”, ${prime} marked Prime, from £${Math.min(...items.map(i => i.price)).toFixed(2)}.`
        : 'Amazon answered, but no product could be read from the page: its layout is probably not what the reader expects.' };
    if (out.ok) await cachePut(ck, out);
    return out;
  },
};
