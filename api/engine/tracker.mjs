// Vefra's own daily product tracker (Sandbox stage). It reads products only from shops whose published rules allow it: the shops the
// permission scan (permscan.mjs) marked green, that suit Vefra Direct, are not hidden by JP and are not on the opt-out list.
// For each shop, every run:
//   1. re-reads robots.txt and checks every path it is about to use; stops if the site turns it away (401/403/429/503 or a bot check)
//   2. Shopify shops: reads the shop's public product list (/products.json, 250 at a time)
//      other shops: reads the product sitemap and each product page's structured data (schema.org Product), at most 200 pages a run
//   3. keeps facts only: name, brand, price, was-price, stock, link, SKU, barcode and category. Never photos or descriptions.
//   4. saves to tracked_products, adds a row to tracked_prices whenever a price or stock changes, marks items no longer listed as
//      gone, and writes one tracker_runs row per shop. Nothing here reaches shoppers: the Sandbox's "own-engine" search reads it.
// It is polite: it says who it is, waits 1.5 seconds between requests to a shop, and gives up on a shop at the first refusal.
// It writes little: new products, changes and items gone; an unchanged product is rewritten at most every 5 days.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rulesFor, allowed } from '../lab/experiments/shop-permissions.js';
import { blockedBy, originOf } from './permscan.mjs';
import { gtinOf } from './direct.mjs';

const env = process.env;
const HERE = dirname(fileURLToPath(import.meta.url));
export const UA = 'NoLagBot/0.1 (+https://www.jpfsystems.co/; reads products only where the shop\'s rules allow it)';
export const MAX_SHOPIFY_PAGES = 120, MAX_PAGES = 400, PACE = Number(env.TRACKER_PACE_MS ?? 1500), SCAN_MAX_AGE = 9 * 864e5;
// Barcode look-ups per Shopify shop per run (one extra /products/<handle>.js page each, read politely at PACE).
// Raised 40 -> 120 on 29 Dec 2026 (03:50 sprint run): same-product grouping (the sprint's first item) is barcode-starved —
// a 29 Dec read found 2,356 tracked rows with a barcode against 100,795 in-stock single-variant rows without one, and
// directcomputers alone (a Shopify shop whose computer gear is exactly what the IT-Supplies feed's 74,420 barcodes and
// eBay's catalogue can match) had 13,189 waiting: at 40 a day that shop takes ~330 days to cover, at 120 about 110.
// The cost is bounded on both sides: reads add at most 80 pages x 1.5 s = 2 minutes per shop to a daily batch run, and
// every barcode found still reaches the database only through save()'s per-day write allowance (changes first), so a
// barcode-rich day can never spend rows the allowance doesn't have — at worst some barcodes wait for a later slice.
export const MAX_ENRICH = 120;

// ---------- reading what shops publish (pure, tested in api/engine/test/tracker.test.mjs) ----------
// A price as a shop publishes it. Until 26 Dec 2026 every character but digits and dots was simply dropped, so "19,99" was
// saved as £1,999, "-5" as £5, "10 - 20" as £1,020 and "1.299,00" as £1.30 (tracker-prices.test.mjs). Now: a comma before
// two final digits is the pence, other commas are thousands, the first number of a range counts, and a negative price or
// one in continental thousands ("1.299,00") is no price, so that product is skipped rather than saved wrong.
const num = v => {
  const s = String(v ?? '').trim();
  if (/^[-\u2212]/.test(s) || /\d\.\d{3}[.,]\d/.test(s)) return null;
  const m = s.replace(/^(\D*\d+),(\d{2})(\D*)$/, '$1.$2$3').replace(/,/g, '').match(/\d+(?:\.\d+)?/);
  const n = m ? parseFloat(m[0]) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};
// Shops publish names with HTML entities the old one-off replaces missed. Real tracked_products rows on 15 Dec (overnight check,
// 01:30): biketart "Shimano&#174; rear thru-ax" (numeric), buykingston "iPad Pro 11&#039;&#039;", lakeland "Mash & Pur&eacute;e Kit"
// (named accent), and tuffspot "Glitter Glue &amp; 50PC Felt Tip Pen Set" — encoded twice at the source, so one decoding pass still
// left "&amp;". So: decode numeric entities (decimal and hex) and the common named ones, run the decode twice for double-encoded
// names, and strip tags again afterwards in case decoding revealed any (so no markup ever reaches the name).
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '’', nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  ndash: '–', mdash: '—', hellip: '…', deg: '°', trade: '™', reg: '®', copy: '©', pound: '£', euro: '€', times: '×',
  middot: '·', bull: '•', frac12: '½', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ouml: 'ö', uuml: 'ü', auml: 'ä',
  ntilde: 'ñ', oslash: 'ø', aring: 'å', aacute: 'á', iacute: 'í', oacute: 'ó', uacute: 'ú' };
const unent = s => s.replace(/&(#x?[0-9a-f]+|[a-z]+[0-9]{0,2});/gi, (m, c) => {
  if (c[0] === '#') {
    const n = /^#x/i.test(c) ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10);
    if (n === 39 || n === 8217) return '’'; // match the old rule: apostrophes come out curly
    return n >= 32 && n !== 127 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
  }
  return ENT[c.toLowerCase()] ?? m;
});
// Some shops' own stored text is mojibake: UTF-8 once decoded as Windows-1252 or Latin-1 at the shop's end, before Vefra ever
// read it (Shopify served the JSON as clean UTF-8). Real tracked_products rows on 16 Dec (overnight check, 01:35): productiongear
// "Tenba Transport Air Case AttachÃ© 2520", "REDÂ® DSMC2â¢", "36Â° Lens" and "NiSi Cinema 4Ã5.65â³"; biketart "61001 LLU/LLB
// â€“ ABEC 5". A Latin-1 decode drops bytes 0x80–0x9F as control characters, which is why "â„¢" (™) arrives shortened to "â¢",
// "â€³" (″) to "â³" and "Ã—" (×) to a bare "Ã" between digits. So: repair the pairs seen plus the common cp1252 ones. Longer
// sequences come first ("â€¢" before the shortened "â¢"). "â¢" could also be a dropped bullet, but in the rows seen it follows a
// product code (DSMC2™), so it reads as the trademark sign; a wrong ™ beats showing shoppers "â¢" either way.
const MOJI = [
  [/â€“/g, '–'], [/â€”/g, '—'], [/â€˜/g, '‘'], [/â€™/g, '’'], [/â€œ/g, '“'], [/â€¦/g, '…'], [/â€¢/g, '•'], [/â€³/g, '″'], [/â€²/g, '′'],
  [/â„¢/g, '™'], [/â¢/g, '™'], [/â³/g, '″'], [/Ã©/g, 'é'], [/Ã¨/g, 'è'], [/Ã§/g, 'ç'], [/Ã¶/g, 'ö'], [/Ã¼/g, 'ü'], [/Ã¤/g, 'ä'],
  [/Ã±/g, 'ñ'], [/Ã¸/g, 'ø'], [/Ã¥/g, 'å'], [/Ã¡/g, 'á'], [/Ã³/g, 'ó'], [/Ãº/g, 'ú'], [/Ã—/g, '×'], [/Ã /g, 'à'], [/(\d)Ã(\d)/g, '$1×$2'],
  [/Â®/g, '®'], [/Â°/g, '°'], [/Â£/g, '£'], [/Â·/g, '·'], [/Â½/g, '½'], [/Â /g, ' '],
];
const unmoji = s => (/[ÃÂâ]/.test(s) ? MOJI.reduce((x, [re, to]) => x.replace(re, to), s) : s);
export const clean = (v, max = 200) => unmoji(unent(unent(String(v ?? '').replace(/<[^>]*>/g, ' ')))).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// One product from Shopify's public product list: the cheapest variant that can be bought, or the cheapest overall if none can.
export function shopifyItem(p, base) {
  const vs = Array.isArray(p.variants) ? p.variants : []; if (!p.handle || !vs.length) return null;
  const priced = vs.map(v => ({ ...v, p: num(v.price) })).filter(v => v.p);
  if (!priced.length) return null;
  const buyable = priced.filter(v => v.available !== false);
  const pick = (buyable.length ? buyable : priced).reduce((a, b) => (b.p < a.p ? b : a));
  const was = num(pick.compare_at_price);
  // 28 Dec 2026: the public product list does NOT send the variants' barcode field — the 27 Dec fix here assumed it did,
  // yet every row written since (11,915 inserts from sailingchandlery, houseofslippers and others by 28 Dec 12:00, all with
  // sku filled in) still had gtin NULL, and Shopify's Ajax reference documents barcode only on /products/<handle>.js.
  // The read below is kept in case a shop's list ever carries it; the real fill is enrichGtins, which reads a few
  // /products/<handle>.js pages a run. A barcode counts only when it is a plausible GTIN (8 or 12-14 digits, same gate as
  // the feeds importer); "N/A" and seller codes are not. The grouping experiment re-checks the GS1 check digit and only
  // groups single-variant rows, so a multi-variant row's barcode is inert.
  return { key: String(p.id || p.handle), name: clean(p.title), brand: clean(p.vendor, 80), category: clean(p.product_type, 80),
    price: pick.p, was: was && was > pick.p ? was : null, stock: buyable.length ? 'in' : 'out', sku: clean(pick.sku, 60) || null, gtin: gtinOf(pick.barcode) || null,
    url: new URL('/products/' + encodeURIComponent(p.handle), base).toString(), variants: vs.length };
}

// Structured data (schema.org Product, as shops publish it for search engines) from one product page. GBP offers only.
export function jsonLdProduct(html, pageUrl) {
  const blocks = [...String(html || '').matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
  const all = [];
  const walk = x => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) return x.forEach(walk); if (x['@graph']) walk(x['@graph']);
    const t = x['@type']; if (t === 'Product' || (Array.isArray(t) && t.includes('Product'))) all.push(x); };
  for (const b of blocks) { try { walk(JSON.parse(b.trim())); } catch { /* a shop's broken JSON: skip that block */ } }
  for (const p of all) {
    const offers = [].concat(p.offers || []).flatMap(o => (o && o['@type'] === 'AggregateOffer' ? [{ ...o, price: o.lowPrice ?? o.price }] : o && o.offers ? [].concat(o.offers) : [o])).filter(Boolean);
    const gbp = offers.filter(o => !o.priceCurrency || /^GBP$/i.test(o.priceCurrency)).map(o => ({ ...o, p: num(o.price ?? o.priceSpecification?.price) })).filter(o => o.p);
    if (!gbp.length || !p.name) continue;
    // 26 Dec 2026: PreOrder no longer counts as in stock. A pre-order can't arrive today or tomorrow, and feeds and
    // Sell on Vefra files already treat it as out.
    const inStock = gbp.filter(o => /InStock|LimitedAvailability/i.test(String(o.availability || 'InStock')));
    const pick = (inStock.length ? inStock : gbp).reduce((a, b) => (b.p < a.p ? b : a));
    const brand = typeof p.brand === 'string' ? p.brand : p.brand?.name;
    return { key: clean(p.sku || p.productID || p.mpn || pageUrl, 120), name: clean(p.name), brand: clean(brand, 80), category: clean(p.category, 80),
      // 1 Jan 2027 (14:50 sprint run): the gtin fields go through gtinOf, the same gate as every other route (feeds
      // importer, shopifyItem, directProduct). This path alone stored whatever text the shop wrote there, and a read
      // that day found 500 of the 6,944 stored gtins were not GTIN-shaped — seller codes ("CLE5026" on PermaJet paper,
      // saved at two shops) and 9-10 digit internal IDs ("1000002600") — junk the grouping experiment must re-refuse
      // on every trial. A non-GTIN value in a gtin field now stays NULL, as it already did on the Shopify path.
      price: pick.p, was: null, stock: inStock.length ? 'in' : 'out', sku: clean(p.sku, 60) || null, gtin: gtinOf(p.gtin13 || p.gtin || p.gtin12 || p.gtin14 || p.gtin8) || null,
      url: clean(pick.url || p.url || pageUrl, 500), variants: gbp.length };
  }
  return null;
}

// Some shops (WordPress ones especially) publish no schema.org Product block, but do publish the price as Open Graph tags
// (product:price:amount), the way Facebook reads it. Used only when a page has no structured data.
export function ogProduct(html, pageUrl) {
  const h = String(html || '');
  const meta = n => (h.match(new RegExp('<meta[^>]+(?:property|name)=["\']' + n + '["\'][^>]*>', 'i')) || [''])[0].match(/content=["']([^"']*)["']/i)?.[1];
  const price = num(meta('product:price:amount') || meta('og:price:amount'));
  const cur = meta('product:price:currency') || meta('og:price:currency');
  const name = clean(meta('og:title') || '', 200).replace(/\s*[|\u2013-]\s*[^|\u2013-]{0,60}$/, '');
  if (!price || !name || (cur && !/^GBP$/i.test(cur))) return null;
  const avail = (meta('product:availability') || meta('og:availability') || 'instock').toLowerCase();
  // 26 Dec 2026: "unavailable" and "not available" were saved as in stock, because both contain "available".
  const out = /oos|out|unavailable|not available|discontinued/.test(avail);
  if (!out && !/instock|in stock|available/.test(avail)) return null;
  return { key: clean(pageUrl, 120), name, brand: '', category: '', price, was: null,
    stock: out ? 'out' : 'in', sku: null, gtin: null, url: clean(meta('og:url') || pageUrl, 500), variants: 1 };
}

// Page addresses listed in a sitemap (or the child sitemaps listed in a sitemap index).
export const sitemapLocs = xml => [...String(xml || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(m => m[1].replace(/&amp;/g, '&'));
export const isIndex = xml => /<sitemapindex/i.test(String(xml || ''));
// The same shop with or without "www." (many shops move visitors from one to the other).
export const sameSite = (u, base) => { try { const h = x => new URL(x).host.replace(/^www\./i, '').toLowerCase(); return h(u) === h(base); } catch { return false; } };
export const looksLikeProduct = u => /\/(products?|p|item|shop)\/[^/?#]+\/?$/i.test(new URL(u).pathname) && !/\/(category|categories|collections?|tag|brand|page)\//i.test(u);
// Each page in a sitemap, noting whether it lists a picture (shops' sitemaps usually list pictures for product pages only).
export const sitemapEntries = xml => [...String(xml || '').matchAll(/<url>([\s\S]*?)<\/url>/gi)].map(m => ({ loc: (m[1].match(/<loc>\s*([^<\s]+)\s*<\/loc>/i) || [])[1]?.replace(/&amp;/g, '&'), img: /<image:(image|loc)/i.test(m[1]) })).filter(e => e.loc);
// Pages that are clearly not products.
export const notProduct = u => { const p = new URL(u).pathname.replace(/\/+$/, ''); return !p || /\/(blog|news|articles?|pages?|about|contact|help|faq|delivery|returns|terms|privacy|cookies?|category|categories|collections?|brands?|tag|author|stores?|account|basket|cart|checkout|search|wishlist|sitemap)(\/|$)/i.test(p) || /\.(xml|pdf|jpe?g|png|webp)$/i.test(p); };
export const spread = u => { let h = 2166136261; for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u.charCodeAt(i), 16777619); return h >>> 0; };
// Which slice of a long list to read today, so a shop with more pages than one run allows is covered over several days.
export const sliceForToday = (list, max, day = Math.floor(Date.now() / 864e5)) => { if (list.length <= max) return list; const start = (day * max) % list.length; return [...list.slice(start), ...list.slice(0, start)].slice(0, max); };

// ---------- database ----------
const lit = v => v == null || v === '' ? 'NULL' : typeof v === 'number' ? (Number.isFinite(v) ? String(v) : 'NULL') : "'" + String(v).replace(/\u0000/g, '').replace(/'/g, "''") + "'";
let local = null, written = 0;
export const rowsWritten = () => written;
async function d1(sql) {
  if (env.LOCAL_DB) {
    if (!local) { const { DatabaseSync } = await import('node:sqlite'); local = new DatabaseSync(env.LOCAL_DB); }
    if (/^\s*select/i.test(sql)) return local.prepare(sql).all();
    local.exec(sql); return [];
  }
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/d1/database/${env.D1_DATABASE_ID}/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ sql }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.success) throw new Error('D1: ' + JSON.stringify(j.errors || res.status).slice(0, 300));
  for (const r of j.result || []) written += Number(r?.meta?.rows_written) || 0; // what Cloudflare itself counts (index entries included)
  return (j.result || []).at(-1)?.results || [];
}
async function run(statements) { let chunk = ''; for (const s of statements) { if (chunk.length + s.length > 90000) { await d1(chunk); chunk = ''; } chunk += s + ';\n'; } if (chunk) await d1(chunk); }

// ---------- fetching, politely ----------
const pause = ms => new Promise(r => setTimeout(r, ms));
class Refused extends Error {}
function politeGetter() {
  let last = 0;
  return async (url, { json = false, ms = 20000 } = {}) => {
    const wait = last + PACE - Date.now(); if (wait > 0) await pause(wait); last = Date.now();
    let r; try { r = await fetch(url, { headers: { 'User-Agent': UA, Accept: json ? 'application/json' : 'text/html,application/xml;q=0.9,*/*;q=0.5', 'Accept-Language': 'en-GB' }, redirect: 'follow', signal: AbortSignal.timeout(ms) }); }
    catch (e) { return { status: 0, text: '', error: String(e.message || e).slice(0, 100) }; }
    const text = Buffer.from((await r.arrayBuffer()).slice(0, 8e6)).toString('utf8');
    const why = blockedBy(r.status, json ? '' : text);
    if (why) throw new Refused(`the shop turned Vefra away (${why})`);
    return { status: r.status, text, type: r.headers.get('content-type') || '', url: r.url || url };
  };
}

// Barcodes for Shopify shops, read from the one public page that sends them. The paginated list (/products.json) never
// carries the variants' barcode field (see shopifyItem above), but /products/<handle>.js — Shopify's documented Ajax
// product endpoint, same public storefront, same robots rules — does. Reading it for every product would multiply a
// 3,000-product shop's reads by ~250, so each run reads MAX_ENRICH single-variant products that lack a barcode, rotating
// daily the way sitemap slices do; a shop is covered over weeks, and save() keeps a gtin once stored. Single-variant only,
// because the grouping experiment ignores a multi-variant row's barcode (the name names the product, not the variant).
export async function enrichGtins(items, base, get, may, day = Math.floor(Date.now() / 864e5)) {
  const todo = sliceForToday(items.filter(it => !it.gtin && it.variants === 1), MAX_ENRICH, day);
  let got = 0;
  for (const it of todo) {
    let handle; try { handle = decodeURIComponent(new URL(it.url).pathname.split('/').pop() || ''); } catch { continue; }
    if (!handle) continue;
    const path = '/products/' + encodeURIComponent(handle) + '.js';
    if (!may(path)) continue;
    let r; try { r = await get(base + path, { json: true }); } catch { break; } // a refusal here never costs the list already read
    if (r.status !== 200) continue;
    let v; try { v = JSON.parse(r.text).variants; } catch { continue; }
    const bc = gtinOf(Array.isArray(v) && v[0] ? v[0].barcode : '');
    if (bc) { it.gtin = bc; got++; }
  }
  return got;
}

// ---------- one shop ----------
export async function trackShop(shop, { now = new Date().toISOString() } = {}) {
  let base = originOf(shop.site); const get = politeGetter(), items = new Map();
  let method = '', note = '', complete = false;
  try {
    const rb = await get(base + '/robots.txt');
    const rules = rb.status === 200 ? rulesFor(rb.text) : [];
    const may = p => (rb.status === 200 || rb.status === 404) && allowed(rules, p);
    if (!(rb.status === 200 || rb.status === 404)) throw new Refused(`robots.txt couldn’t be read (answer ${rb.status})`);
    if (rb.url && sameSite(rb.url, base)) base = new URL(rb.url).origin; // follow the shop's own move between www. and no www.
    // Shopify's public product list
    if (may('/products.json')) {
      const first = await get(base + '/products.json?limit=250&page=1', { json: true });
      let list = null; try { list = JSON.parse(first.text).products; } catch { list = null; }
      if (first.status === 200 && Array.isArray(list)) {
        method = 'shopify'; complete = true;
        for (let page = 1; list && list.length; page++) {
          for (const p of list) { const it = shopifyItem(p, base); if (it && it.name) items.set(it.key, it); }
          if (list.length < 250) break;
          if (page >= MAX_SHOPIFY_PAGES) { complete = false; note = `read the first ${items.size} products (the most one run reads)`; break; }
          const nx = await get(`${base}/products.json?limit=250&page=${page + 1}`, { json: true });
          try { list = JSON.parse(nx.text).products; } catch { list = null; complete = false; note = 'its product list stopped part-way'; }
        }
        if (items.size) await enrichGtins([...items.values()], base, get, may); // the list never carries barcodes; these pages do
      }
    }
    // Everyone else: the product sitemap, then each product page's structured data
    if (!method) {
      method = 'sitemap';
      const named = (rb.text.match(/^\s*sitemap:\s*(\S+)/gim) || []).map(l => l.replace(/^\s*sitemap:\s*/i, '').trim()).filter(u => sameSite(u, base));
      const queue = named.length ? [...named] : [];
      if (!queue.length) for (const guess of ['/sitemap.xml', '/sitemap_index.xml', '/wp-sitemap.xml']) { // the usual addresses, when robots.txt names none
        if (!may(guess)) continue; const r = await get(base + guess); if (r.status === 200 && /<(urlset|sitemapindex)/i.test(r.text)) { queue.push(base + guess); break; } }
      const sure = new Map(), maybe = new Map(), seenMaps = []; let reads = 0, productMaps = false; const done = new Set();
      while (queue.length && reads < 15) {
        const sm = queue.shift(); if (done.has(sm)) continue; done.add(sm); if (!may(new URL(sm).pathname)) { seenMaps.push('robots says no: ' + new URL(sm).pathname); continue; }
        const r = await get(sm); reads++; seenMaps.push(`${new URL(sm).pathname} ${r.status}`); if (r.status !== 200) continue;
        if (isIndex(r.text)) { const kids = sitemapLocs(r.text).filter(u => sameSite(u, base));
          const prod = kids.filter(u => /product/i.test(u)); if (prod.length) productMaps = true;
          queue.push(...prod, ...(prod.length ? [] : kids.filter(u => !/post|page|categor|tag|author|blog|news|image|video/i.test(u)).slice(0, 4))); continue; }
        const isProdMap = /product/i.test(sm);
        for (const e of sitemapEntries(r.text)) { try { new URL(e.loc); } catch { continue; } if (!sameSite(e.loc, base)) continue;
          if (isProdMap || looksLikeProduct(e.loc)) sure.set(e.loc, 1); else if (!productMaps && !notProduct(e.loc)) maybe.set(e.loc, e.img ? 1 : 0); }
      }
      // Product sitemaps or product-looking addresses first; otherwise pages with pictures, then the rest, stopping early if they turn out not to be products.
      // An unsure list is mixed up (the same way every day) so a block of category pages can't fill the first pages read.
      const list = sure.size ? [...sure.keys()] : [...maybe.entries()].sort((a, b) => b[1] - a[1] || spread(a[0]) - spread(b[0])).map(x => x[0]);
      const today = sliceForToday(list, MAX_PAGES); complete = list.length <= MAX_PAGES;
      let read = 0, hits = 0, withData = 0; const answers = {};
      for (const u of today) {
        if (!sure.size && read >= 30 && !hits) { complete = false; break; }
        const url = new URL(u); if (!may(url.pathname + url.search)) continue;
        const r = await get(u); read++; answers[r.status] = (answers[r.status] || 0) + 1; if (r.status !== 200) continue;
        if (/ld\+json/i.test(r.text)) withData++;
        const it = jsonLdProduct(r.text, u) || ogProduct(r.text, u); if (it) { items.set(it.key, it); hits++; }
        if (read >= 40 && !hits) { complete = false; break; } // 40 pages with nothing readable: this shop publishes no product details
      }
      // What the shop sent back, so a shop that gives nothing can be looked into
      if (read && !hits) note = `read ${read} pages (answers: ${Object.entries(answers).map(([k, v]) => `${k}×${v}`).join(', ')}; ${withData} had structured data) but found no product details Vefra can read`;
      if (!list.length) note = `no product pages found in its sitemap (${seenMaps.slice(0, 4).join('; ') || 'no sitemap found'})`;
      else if (!complete && !note) note = `read ${today.length} of its ${list.length} product pages today; the rest over the next days`;
    }
  } catch (e) {
    if (e instanceof Refused) return { shop: shop.id, method: method || 'none', status: 'refused', note: e.message, items: [] };
    return { shop: shop.id, method: method || 'none', status: 'error', note: String(e.message || e).slice(0, 160), items: [] };
  }
  return { shop: shop.id, method, status: items.size ? 'ok' : 'empty', note, complete, items: [...items.values()] };
}

// ---------- saving: new items, changes (with price history) and items no longer listed ----------
// Database writes are kept low (Cloudflare's free plan allows 100,000 row writes a day for all of Vefra): an unchanged product is
// never rewritten (Shopify shops are read in full, so a missing product is reliably gone), except sitemap shops' products,
// whose last_seen is refreshed when read (at most 400 a day per shop), because those shops are read in daily slices.
// Each run has an allowance (TRACKER_WRITE_BUDGET rows, default 6,000): changes come first, then new products; a big new shop
// is loaded over several days.
// Cloudflare counts every index entry it touches as another row written, so each kind of save is counted at its real cost:
// a new product is its row + 2 index entries (id, shop/last_seen) + a price row + 1 index entry = 5; a change is 2 + 2 = 4;
// a refresh (last_seen moves, so its index entry moves) is 2; marking an item gone is 1; the run row is 1.
// The partial barcode index (idx_tracked_gtin, 26 Dec) is not counted: it holds only rows with a barcode (about 1,800 of
// 190,000 that day), so it adds a write only on those rows — the allowance's slack covers it.
export const COST = { fresh: 5, change: 4, refresh: 2, gone: 1, run: 1 };
export const WRITE_BUDGET = Number(env.TRACKER_WRITE_BUDGET || 6000);
// The allowance is for the whole UTC day (Cloudflare's limit resets at midnight UTC), not for each run: on 12 Dec the tracker
// ran twice (18:07 and 20:02), each spent up to 40,000 rows, and by 21:07 the database refused all writes, so the nightly
// Product feeds run and the permission scan failed. A run now first adds up what today's earlier runs wrote (from tracker_runs,
// at the costs above; sitemap products not added or changed were refreshed) and only uses what is left.
export function spentToday(rows) {
  return (rows || []).reduce((t, r) => t + COST.run + (Number(r.added) || 0) * COST.fresh + (Number(r.changed) || 0) * COST.change
    + (Number(r.removed) || 0) * COST.gone
    + (r.method === 'sitemap' ? Math.max(0, (Number(r.found) || 0) - (Number(r.added) || 0) - (Number(r.changed) || 0)) * COST.refresh : 0), 0);
}
export async function save(shop, res, now, budget = WRITE_BUDGET) {
  const have = new Map((await d1(`SELECT id, name, url, price, stock, gtin FROM tracked_products WHERE shop = ${lit(shop.id)}`)).map(r => [r.id, r]));
  const changes = [], refresh = [], fresh = [], seen = new Set();
  for (const it of res.items) {
    const id = shop.id + ':' + it.key; if (seen.has(id)) continue; seen.add(id); const old = have.get(id);
    // 28 Dec 2026: a stored barcode outlives a read without one. Shopify lists never carry barcodes (only the daily
    // enrichGtins slice does), so before this, the first price change after an enrichment wiped the row's gtin back to NULL.
    const gtin = it.gtin || (old && old.gtin) || null;
    const cols = `name = ${lit(it.name)}, brand = ${lit(it.brand)}, category = ${lit(it.category)}, price = ${lit(it.price)}, was = ${lit(it.was)}, stock = ${lit(it.stock)}, url = ${lit(it.url)}, sku = ${lit(it.sku)}, gtin = ${lit(gtin)}, variants = ${lit(it.variants)}`;
    if (!old) fresh.push([
      `INSERT INTO tracked_products (id, shop, name, brand, category, price, was, stock, url, sku, gtin, variants, first_seen, last_seen, last_changed) VALUES (${[id, shop.id, it.name, it.brand, it.category, it.price, it.was, it.stock, it.url, it.sku, it.gtin, it.variants, now, now, now].map(lit).join(', ')})`,
      `INSERT INTO tracked_prices (pid, ts, price, stock) VALUES (${lit(id)}, ${lit(now)}, ${lit(it.price)}, ${lit(it.stock)})`]);
    else if (old.price !== it.price || old.stock !== it.stock) changes.push([
      `UPDATE tracked_products SET ${cols}, last_seen = ${lit(now)}, last_changed = ${lit(now)} WHERE id = ${lit(id)}`,
      `INSERT INTO tracked_prices (pid, ts, price, stock) VALUES (${lit(id)}, ${lit(now)}, ${lit(it.price)}, ${lit(it.stock)})`]);
    // 27 Dec 2026: a newly read barcode also refreshes the row. Before this, a Shopify row whose price and stock never
    // moved kept gtin NULL for weeks after the barcode fix above, so the grouping experiment stayed at withBarcode: 0 from
    // tracked rows. Only a read that HAS a barcode the row lacks triggers it (a shop dropping its barcode causes no churn),
    // and the backfill wave stays inside the daily write budget: changes are queued first, held-back rows follow next runs.
    else if (old.name !== it.name || old.url !== it.url || (it.gtin && it.gtin !== old.gtin) || res.method === 'sitemap') refresh.push(`UPDATE tracked_products SET ${cols}, last_seen = ${lit(now)} WHERE id = ${lit(id)}`);
  }
  const st = []; let used = 0, skipped = 0;
  let changed = 0;
  for (const c of changes) { if (used + COST.change > budget) { skipped++; continue; } st.push(...c); used += COST.change; changed++; }
  for (const r of refresh) { if (used + COST.refresh > budget) { skipped++; continue; } st.push(r); used += COST.refresh; }
  let added = 0;
  for (const f of fresh) { if (used + COST.fresh > budget) { skipped++; continue; } st.push(...f); used += COST.fresh; added++; }
  // Only a full, good read (with nothing held back for the allowance) marks missing items as gone. A shop that refused, failed or
  // was read in part keeps its last list (its prices go stale and the search leaves them out).
  let removed = 0;
  if (res.status === 'ok' && res.complete && !skipped) {
    const gone = [...have.keys()].filter(id => !seen.has(id) && have.get(id).stock !== 'gone');
    if (used + gone.length * COST.gone <= budget) { removed = gone.length; used += gone.length * COST.gone;
      for (let i = 0; i < gone.length; i += 400) st.push(`UPDATE tracked_products SET stock = 'gone', last_changed = ${lit(now)} WHERE id IN (${gone.slice(i, i + 400).map(lit).join(', ')})`); }
    else skipped += gone.length;
  }
  const note = [res.note, skipped ? `${skipped} updates held back to keep within the daily database allowance; they follow on the next runs` : ''].filter(Boolean).join('; ');
  st.push(`INSERT INTO tracker_runs (ts, shop, method, status, found, added, changed, removed, note) VALUES (${[now, shop.id, res.method, res.status, res.items.length, added, changed, removed, note || null].map(lit).join(', ')})`);
  await run(st);
  return { found: res.items.length, added, changed, removed, writes: st.length, used: used + COST.run, skipped };
}

// ---------- which shops ----------
export async function shopsToTrack() {
  let optout = []; try { optout = JSON.parse(readFileSync(join(HERE, '..', '..', 'data', 'tracker-optout.json'), 'utf8')).shops || []; } catch {}
  const routes = new Map((await d1('SELECT id, name, site, hidden, direct_fit FROM shop_routes')).map(r => [r.id, r]));
  const scans = await d1("SELECT k, ts, v FROM lab_cache WHERE k LIKE 'permscan|%' AND k != 'permscan|summary'");
  const out = [];
  for (const s of scans) {
    let v; try { v = JSON.parse(s.v); } catch { continue; }
    const r = routes.get(v.id);
    if (!r || !r.site || r.hidden || !r.direct_fit || v.overall !== 'green' || optout.includes(v.id)) continue;
    if (Date.now() - Date.parse(v.checked || s.ts) > SCAN_MAX_AGE) continue; // the weekly scan must be recent
    out.push({ id: r.id, name: r.name, site: r.site });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

// Which shops go first. Each run stops when the daily database allowance is used up (about 25-35 shops a day), and until
// 12 Dec the order was a pure daily shuffle, so 20 shops already tracked (Little Price Tags with its LEGO sets, Maplin,
// Cloud Nine...) went unread for over 3 days and dropped out of search: the 12 Dec 10:17 "lego" trial found nothing.
// Now: (1) shops read before whose last good read is over 2 days old, oldest first; (2) shops never read, in the daily
// shuffle; (3) the rest, oldest read first. Ties keep the daily shuffle, so a run that stops early still varies.
export function trackOrder(shops, lastRead = {}, now = Date.now()) {
  const day = Math.floor(now / 864e5), STALE = 2 * 864e5;
  const key = s => {
    const t = Date.parse(lastRead[s.id] || '');
    const group = !Number.isFinite(t) ? 1 : now - t > STALE ? 0 : 2;
    return [group, Number.isFinite(t) ? t : 0, spread(s.id + day)];
  };
  return shops.map(s => [key(s), s]).sort((a, b) => a[0][0] - b[0][0] || a[0][1] - b[0][1] || a[0][2] - b[0][2]).map(x => x[1]);
}

export async function main() {
  let shops = env.TRACK_ONLY ? (await shopsToTrack()).filter(s => env.TRACK_ONLY.split(',').includes(s.id)) : await shopsToTrack();
  // Shops already tracked whose last good read is getting old go first, so they don't drop out of search (see trackOrder).
  let lastRead = {};
  try { lastRead = Object.fromEntries((await d1("SELECT shop, MAX(ts) AS last FROM tracker_runs WHERE status = 'ok' GROUP BY shop")).map(r => [r.shop, r.last])); } catch {}
  shops = trackOrder(shops, lastRead);
  const now = new Date().toISOString(), lines = []; let total = 0, refused = 0, read = 0, used = 0, stop = false, spent = false;
  let earlier = 0;
  try { earlier = spentToday(await d1(`SELECT method, found, added, changed, removed FROM tracker_runs WHERE ts >= ${lit(now.slice(0, 10) + 'T00:00:00')}`)); } catch {}
  const budget = Math.max(0, WRITE_BUDGET - earlier);
  const start = written, left = () => budget - Math.max(used, written - start);
  console.log(`Tracking ${shops.length} shops whose rules allow it (database allowance today: ${WRITE_BUDGET} rows; earlier runs today used about ${earlier}, so this run may use ${budget})`);
  if (budget <= 0) { console.log('Today\'s allowance is already used; the shops follow after midnight UTC.'); return; }
  // Four shops are read at a time. Each shop still gets one request every 1.5 seconds, from its own reader.
  let i = 0;
  const worker = async () => {
    while (i < shops.length && !stop) {
      // The allowance is spent (by our own count or by Cloudflare's, whichever is higher): stop, so the rest of Vefra keeps its writes
      if (left() <= 0) { if (!spent) { spent = true; console.log(`This run's database allowance (${WRITE_BUDGET} rows) is used up; ${shops.length - i} shops follow on the next run.`); } return; }
      const shop = shops[i++]; read++; const t0 = Date.now();
      try {
        const res = await trackShop(shop, { now });
        const n = await save(shop, res, now, Math.max(left(), 1));
        used += n.used; total += n.found; if (res.status === 'refused') refused++;
        const line = `${shop.name}: ${res.status} via ${res.method}, ${n.found} products (${n.added} new, ${n.changed} changed, ${n.removed} gone) in ${Math.round((Date.now() - t0) / 1000)} s${res.note ? ' — ' + res.note : ''}`;
        lines.push(line); console.log(line.slice(shop.name.length + 2)); // no shop names: a public repository's Actions logs are public, and the shop list is JP's (names are in tracker_runs)
      } catch (e) {
        if (/limit/i.test(String(e.message))) { stop = true; console.error('The database has stopped accepting writes for today (Cloudflare’s daily limit). Stopping; the rest follows tomorrow.'); return; }
        console.error(`One shop failed: ${String(e.message).slice(0, 160)}`);
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  // Stopping because Cloudflare's daily write limit is reached is expected behaviour, not a failure:
  // the run ends cleanly (green in Actions) and the remaining shops follow after midnight UTC.
  if (stop) { console.log('Stopped cleanly at the daily database limit; the remaining shops follow after midnight UTC.'); return; }
  console.log(`Rows written this run: about ${Math.max(used, written - start)} (left for this run: ${budget}; daily allowance ${WRITE_BUDGET})`);
  await run([`INSERT INTO lab_log (ts, experiment, who, text) VALUES (${lit(new Date().toISOString())}, 'own-engine', 'Tracker', ${lit(runSummary(read, shops.length, total, refused))})`]);
}

// The lab_log line a run leaves for JP (and the morning report). 28 Dec 2026: the 13:46 line that day said "read 352
// shops ... 9838 products tracked" when the run had saved 7 shops before the daily allowance stopped it (tracker_runs,
// 13:38:55.900Z, 7 rows) — the line used the shop LIST's size, not the shops actually read. A run the allowance ends
// early now says how far it got, so the morning report never overstates.
export function runSummary(read, listed, products, refused) {
  const shops = read >= listed ? `${listed} shops` : `${read} of the ${listed} shops`;
  return `Daily tracker read ${shops} whose rules allow it: ${products} products tracked${refused ? `, ${refused} shop${refused === 1 ? ' turned Vefra away and was' : 's turned Vefra away and were'} left alone` : ''}`
    + (read < listed ? `; the daily database allowance ended the run early, so the rest follow after midnight UTC.` : '.');
}

if (process.argv[1] && process.argv[1].endsWith('tracker.mjs')) main().catch(e => { console.error(e); process.exit(1); });
