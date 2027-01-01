// Vefra Direct: shops that sign up with Vefra themselves and share their own product file (the one they make for Google Shopping,
// or their Shopify / WooCommerce shop, or a Google Sheet). Shared by the engine (api/worker.js: sign-up, quick check, search, clicks)
// and the importer (api/engine/import.mjs: reads every live shop's file every 2 hours in the day and every night).
// Pure JavaScript only (no Node or Cloudflare-specific code), so both can use it.

// ---------- reading a product file ----------
export function parseCSV(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const first = text.slice(0, text.indexOf('\n') + 1 || text.length);
  const counts = { ',': 0, '|': 0, '\t': 0, ';': 0 };
  for (const ch of first) if (ch in counts) counts[ch]++;
  const d = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"' && f === '') q = true;
    else if (c === d) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); f = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  const head = (rows.shift() || []).map(h => h.trim().toLowerCase());
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}
export const decode = s => String(s || '').replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').trim();
export function googleRows(text, max = Infinity) { // Google Shopping file: XML (RSS or Atom) or a CSV/TSV with the same column names
  if (!/^\s*</.test(text)) return parseCSV(text).slice(0, max).map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/^g:/, ''), v])));
  const out = [], re = /<(item|entry)\b[\s\S]*?<\/\1>/g;
  let m;
  while ((m = re.exec(text)) && out.length < max) {
    const r = {}, it = m[0].replace(/^<(item|entry)\b[^>]*>/, '').replace(/<\/(item|entry)>$/, '');
    for (const x of it.matchAll(/<(g:)?([\w]+)(?:\s[^>]*)?>([\s\S]*?)<\/\1?\2>/g)) { const k = x[2].toLowerCase(); if (!(k in r) || x[1]) r[k] = decode(x[3]); }
    const href = it.match(/<link[^>]*href="([^"]+)"/); if (!r.link && href) r.link = decode(href[1]);
    out.push(r);
  }
  return out;
}
export const pick = (r, ...names) => { for (const n of names) if (r[n]) return r[n]; return ''; };
// 26 Dec 2026 (direct-rows.test.mjs): "32,50" (a comma before two pence digits) was read as £3,250 and "-3" as £3.
// The first is now £32.50; a negative number is no price at all.
export const money = s => { const t = String(s); if (/^\s*[-−]/.test(t)) return null;
  const m = t.replace(/^(\D*\d+),(\d{2})(\D*)$/, '$1.$2$3').replace(/,/g, '').match(/\d+(\.\d+)?/); return m ? Math.round(parseFloat(m[0]) * 100) / 100 : null; };
const currencyOf = s => { const m = String(s || '').toUpperCase().match(/\b([A-Z]{3})\b/); return m ? m[1] : /€/.test(s) ? 'EUR' : /\$/.test(s) ? 'USD' : 'GBP'; };
export const yesNo = v => { const t = String(v || '').trim().toLowerCase(); if (!t) return null; const n = Number(t);
  if (Number.isFinite(n)) return n <= 0 ? 'out' : n < 5 ? 'low' : 'in';
  // 26 Dec 2026: "Not available" read as "not said" and "allow" as low stock (it contains "low"). Words now match whole.
  if (/^(n|no|false|out|out of stock|sold out|out_of_stock|none|unavailable|not available|not in stock|discontinued)$/.test(t)) return 'out';
  if (/pre-?order|back-?order/.test(t)) return 'out';
  if (/\b(low|limited|few)\b/.test(t)) return 'low';
  return /^(y|yes|true|in|in stock|in_stock|available|instock)$/.test(t) ? 'in' : null; };
export const fromRow = r => ({ // a sheet row or a Google Shopping row, in whatever column names the shop used
  id: pick(r, 'id', 'sku', 'product id', 'item id', 'code'), name: pick(r, 'name', 'product', 'product name', 'item', 'title', 'description'),
  price: money(pick(r, 'sale_price', 'sale price', 'price', 'price (£)', '£', 'cost')), currency: currencyOf(pick(r, 'sale_price', 'sale price', 'price')),
  was: money(pick(r, 'was', 'was price', 'rrp')) || (pick(r, 'sale_price', 'sale price') ? money(pick(r, 'price')) : null),
  url: pick(r, 'link', 'url', 'product link', 'web link', 'website'), img: pick(r, 'image', 'image_link', 'image link', 'image url', 'photo', 'picture'),
  stock: yesNo(pick(r, 'in stock', 'in_stock', 'stock', 'availability', 'available', 'quantity', 'qty')), brand: pick(r, 'brand', 'make'),
  cat: pick(r, 'category', 'product_type', 'product type', 'google_product_category', 'type'), barcode: pick(r, 'barcode', 'gtin', 'ean', 'upc'),
});
export function sheetLink(url) { // a normal Google Sheets link becomes its CSV download link
  const u = String(url).trim();
  // A "publish to web" link. Its tab (gid) is kept: until 26 Dec 2026 it was dropped, so a shop that published its second
  // tab had its first tab read instead (direct-rows.test.mjs).
  if (/docs\.google\.com\/spreadsheets\/d\/e\//.test(u)) {
    if (/[?&]output=csv/.test(u)) return u;
    const tab = (u.match(/[#&?]gid=(\d+)/) || [])[1];
    return u.replace(/\/pub(html)?([?#].*)?$/, '/pub') + (tab ? `?gid=${tab}&single=true&output=csv` : '?output=csv');
  }
  const m = u.match(/docs\.google\.com\/spreadsheets\/d\/([\w-]+)/);
  if (m) { const gid = (u.match(/[#&?]gid=(\d+)/) || [])[1]; return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv${gid ? '&gid=' + gid : ''}`; }
  return u;
}
// What kind of file a link is: sheet (Google Sheet or CSV), google (Google Shopping XML or text file), or shop (Shopify or WooCommerce).
export const fileType = url => /docs\.google\.com\/spreadsheets/.test(url) || /\.csv(\?|$)/i.test(url) ? 'sheet' : /\.(xml|txt|tsv)(\?|$)|\/feeds?\b|[?&](format|feed)=/i.test(url) ? 'google' : 'shop';

// ---------- what Vefra will not list ----------
export const SKIP = /\b(adult|sex|sexual|erotic|fetish|tobacco|cigar|cigarette|vape|vaping|e-?liquid|alcohol|wine|beer|lager|cider|spirits|whisky|whiskey|vodka|gin|rum|tequila|champagne|prosecco|knife|knives|weapon|firearm|ammunition|medicine|prescription|paracetamol|ibuprofen)\b/i;
export const hostOf = u => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
export const onSite = (u, host) => { const h = hostOf(u); return !!h && !!host && (h === host || h.endsWith('.' + host)); };

// ---------- a shop's delivery promise ----------
// cutoff "20:00" -> 20, "17:30" -> 17.5. days: delivery days as numbers, 0 = Sunday ... 6 = Saturday.
export const cutoffHour = c => { const m = String(c || '').match(/^(\d{1,2})(?::(\d{2}))?$/); return m && +m[1] < 24 ? +m[1] + (m[2] ? +m[2] / 60 : 0) : null; };
export const dayList = d => String(d ?? '1,2,3,4,5,6').split(',').map(x => parseInt(x, 10)).filter(x => x >= 0 && x <= 6);
const ymd = d => d.toISOString().slice(0, 10);
// When an order placed now arrives. now: { date: 'YYYY-MM-DD' (UK), h: decimal hour (UK) }. days: the days the shop delivers.
// same_day: today if before the cut-off and today is a delivery day, otherwise the next delivery day.
// next_day: the order is sent on the next working day it can be (today if before the cut-off; weekends count only if the shop
// delivers only at weekends), and arrives on the next delivery day after that. Cautious on purpose: never promise too early.
// Days couriers don't move parcels, on top of the official bank holidays passed in: Christmas Day, Boxing Day and New Year's Day.
export const CLOSED_MD = ['12-25', '12-26', '01-01']; // worker.js also uses it for local shops' open days
export function arrival(kind, cutoff, days, now, holidays = []) {
  const dd = dayList(days); if (!dd.length || (kind !== 'same_day' && kind !== 'next_day')) return null;
  const base = new Date(now.date + 'T12:00:00Z'), h = cutoffHour(cutoff), late = h != null && now.h >= h;
  const at = i => new Date(base.getTime() + i * 864e5);
  const open = (d, list) => list.includes(d.getUTCDay()) && !holidays.includes(ymd(d)) && !CLOSED_MD.includes(ymd(d).slice(5));
  if (kind === 'same_day') {
    for (let i = late ? 1 : 0; i < 14; i++) if (open(at(i), dd)) return { date: ymd(at(i)), days: i };
    return null;
  }
  const weekdays = dd.filter(d => d >= 1 && d <= 5), send = weekdays.length ? weekdays : dd;
  let s = late ? 1 : 0; while (s < 14 && !open(at(s), send)) s++;
  for (let i = s + 1; i < s + 14; i++) if (open(at(i), dd)) return { date: ymd(at(i)), days: i };
  return null;
}

// A link Vefra may read for a shop: https, a real web name (not a bare computer name, an IP address or a private network name).
export function publicLink(u) {
  let x; try { x = new URL(String(u || '').trim()); } catch { return false; }
  const h = x.hostname.toLowerCase();
  if (x.protocol !== 'https:' || x.username || x.password || (x.port && x.port !== '443')) return false;
  if (!h.includes('.') || h.startsWith('[') || /^\d+(\.\d+){3}$/.test(h)) return false;
  return !/(^|\.)(localhost|local|internal|intranet|lan|home|corp|justincypang2\.workers\.dev)$/.test(h); // never Vefra's own engine (it would read itself)
}

// What delivery costs for an item, from the shop's own words: "Free delivery" = 0; "£3.99, free over £40" = £3.99 on a £19 item and
// free on a £45 one; "£5.99 next-day" = £5.99. Wording Vefra can't read gives null, so totals say "plus delivery" rather than guess.
// 14 Dec 2026 (fees.test.mjs): "free" beside a pound amount with no spend level Vefra can read ("£3.99 or free collection",
// "Delivery £4.99 (free returns)", "Free delivery on orders £50+") was counted as free delivery, and "free over £1,000" was
// read as free over £1. Now those say "not known", and amounts may have thousands commas. index.html has a copy: keep both the same.
export function feeOf(fee, price) {
  const f = String(fee || ''); if (!f) return null;
  const num = s => parseFloat(s.replace(/,/g, ''));
  const over = f.match(/free[^£]*?(?:over|above|from|when you spend|on orders (?:of|over)|orders over)\s*£\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)/i);
  const amounts = [...f.matchAll(/£\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)/g)].map(x => num(x[1]));
  if (over) { const t = num(over[1]); if (price >= t) return 0; const other = amounts.filter(a => a !== t); return other.length ? other[0] : null; }
  if (/free/i.test(f)) return amounts.length ? null : 0;
  return amounts.length ? amounts[0] : null;
}

// ---------- the product, as Vefra shows it ----------
// shop: a direct_shops row. Returns null when the item can't be shown (no price, not in pounds, sold out, not on the shop's own site...).
// A barcode as GS1 writes them (EAN-8, UPC/EAN-13, GTIN-14): digits only, once spaces and hyphens go. Anything else a
// shop types in that column (a seller code, "N/A") is not a barcode and is left out, so same-product grouping never
// joins two different products on a made-up key. One definition for every import route (27 Dec 2026: productFrom,
// localProduct and directProduct each needed it; until then only the Awin path kept barcodes, so the whole products
// table's 24,886 barcodes came from one shop and nothing could ever group across feeds).
// Placeholder values are refused too (29 Dec 2026): a read that morning found 23,106 of the 86,933 feed barcodes were
// "012345678912" — GS1's own sample number, which IT-Supplies writes where it has no real EAN, shared by thousands of
// different products (a £37 DECT charger and a £113 Mitel phone among them) — and the test shop's "0000000000024".
// A number thousands of different products share identifies none of them, so: all one digit, the GS1 sample sequence
// (leading zeros stripped, it starts "123456789"), or fewer than 6 significant digits (no real GS1 company prefix is
// that short) are not barcodes. A wrongly refused real code only misses a group; an accepted placeholder would show
// different products as one, and its 23,106 rows killed every same-product-grouping trial from 07:17 on 29 Dec.
export const gtinOf = raw => { const bc = String(raw || '').replace(/[\s-]/g, '');
  if (!/^(\d{8}|\d{12,14})$/.test(bc)) return '';
  const sig = bc.replace(/^0+/, '');
  return /^(\d)\1*$/.test(bc) || sig.length < 6 || sig.startsWith('123456789') ? '' : bc; };

export function directProduct(it, shop) {
  const name = String(it.name || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!name || !(it.price > 0) || (it.currency && it.currency !== 'GBP') || it.stock === 'out' || SKIP.test(name) || SKIP.test(it.cat || '')) return null;
  if (!/^https:\/\//.test(it.url || '') || !onSite(it.url, shop.host)) return null;
  const speed = shop.delivery === 'same_day' ? 'today' : shop.delivery === 'next_day' ? 'tomorrow' : 'later';
  const rawId = String(it.id || '').replace(/[^\w.-]+/g, '-').slice(0, 60) || hash(name + it.url);
  const p = {
    id: `direct:${shop.id}:${rawId}`.slice(0, 120), shop: String(shop.name).slice(0, 60), name,
    brand: String(it.brand || '').slice(0, 60), cat: String(it.cat || '').slice(0, 120), price: it.price, was: it.was > it.price ? it.was : null,
    img: /^https:\/\//.test(it.img || '') ? it.img : '', url: it.url, stock: it.stock || null, speed,
    cutoff: cutoffHour(shop.cutoff), arrive: String(shop.delivery_text || '').slice(0, 80), dfee: String(shop.fee || 'Delivery charge shown at checkout').slice(0, 40),
  };
  // 27 Dec 2026: fromRow and shopifyItems were already reading the shop's barcode column, but it was dropped here, so a
  // Direct shop's products could never join a same-product group. Set only when present, so rows without one keep the
  // hash they had and are not all rewritten against the daily write allowance.
  const bc = gtinOf(it.barcode);
  if (bc) p.barcode = bc;
  return p;
}
export function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

// ---------- checking a product file to retail standard ----------
// items: rows from the file (after fromRow). Returns counts, a few examples and plain problems, plus a verdict:
// good (ready to go live), fix (usable but the shop should fix something), bad (can't be shown).
export function checkFeed(items, shop, opts = {}) {
  const n = items.length, ids = new Set(), r = { items: n, usable: 0, noName: 0, noPrice: 0, notGBP: 0, offSite: 0, notHttps: 0, outOfStock: 0, blocked: 0, noImage: 0, noBrand: 0, noBarcode: 0, dupes: 0, stockUnknown: 0 };
  const sample = [];
  for (const it of items) {
    const name = String(it.name || '').trim();
    if (it.id) { if (ids.has(it.id)) r.dupes++; ids.add(it.id); }
    if (!name) { r.noName++; continue; }
    if (!(it.price > 0)) { r.noPrice++; continue; }
    if (it.currency && it.currency !== 'GBP') { r.notGBP++; continue; }
    if (!/^https:\/\//.test(it.url || '')) { r.notHttps++; continue; }
    if (!onSite(it.url, shop.host)) { r.offSite++; continue; }
    if (SKIP.test(name) || SKIP.test(it.cat || '')) { r.blocked++; continue; }
    if (it.stock === 'out') { r.outOfStock++; continue; }
    r.usable++;
    if (!/^https:\/\//.test(it.img || '')) r.noImage++;
    if (!it.brand) r.noBrand++;
    if (!it.barcode) r.noBarcode++;
    if (it.stock == null) r.stockUnknown++;
    if (sample.length < 6) sample.push({ name: name.slice(0, 120), price: it.price, img: /^https:\/\//.test(it.img || '') ? it.img : '', url: it.url });
  }
  const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
  const problems = [];
  if (!n) problems.push(opts.error ? 'Vefra couldn’t read the file: ' + opts.error : 'The file has no products in it.');
  if (r.noPrice) problems.push(`${r.noPrice} item${r.noPrice === 1 ? ' has' : 's have'} no price.`);
  if (r.notGBP) problems.push(`${r.notGBP} item${r.notGBP === 1 ? ' is' : 's are'} not priced in pounds.`);
  if (r.offSite) problems.push(`${r.offSite} link${r.offSite === 1 ? ' goes' : 's go'} to a different website than the shop’s.`);
  if (r.notHttps) problems.push(`${r.notHttps} link${r.notHttps === 1 ? ' isn’t' : 's aren’t'} secure (https).`);
  if (r.blocked) problems.push(`${r.blocked} item${r.blocked === 1 ? ' is' : 's are'} in a category Vefra doesn’t list (alcohol, tobacco, vapes, medicines, weapons, adult) and will be left out.`);
  if (r.dupes) problems.push(`${r.dupes} product id${r.dupes === 1 ? ' is' : 's are'} used twice.`);
  if (r.usable && pct(r.noImage, r.usable) > 10) problems.push(`${pct(r.noImage, r.usable)}% of items have no photo; items with photos get far more clicks.`);
  if (r.usable && pct(r.stockUnknown, r.usable) > 10) problems.push(`${pct(r.stockUnknown, r.usable)}% of items don’t say whether they’re in stock.`);
  if (r.usable && pct(r.noBarcode, r.usable) > 50) problems.push('Most items have no barcode (GTIN), so Vefra can’t match them with the same product at other shops.');
  const verdict = !r.usable ? 'bad' : pct(r.usable, n) >= 90 && pct(r.noImage, r.usable) <= 10 ? 'good' : 'fix';
  return { ...r, usablePct: pct(r.usable, n), verdict, problems, sample, partial: !!opts.partial, at: new Date().toISOString() };
}

// ---------- applications that are probably not a shop ----------
// Why: the only application waiting on 21 Dec ("Tourist", applied 18 Dec) gave its home page as the "product file" (it answered 404),
// ticked all 13 categories, and its notes were an offer to list Vefra's business in a travel catalogue ("reply yes ... I will add
// you"), not a shop applying (idea 19, approved by JP). HQ labels such rows so JP can turn them down quickly. This only adds a label:
// nothing is rejected automatically and the shop is never contacted.
// s: { site, feedUrl, notes, sells: [] , check } (the HQ shop view). Returns { likely, signs: [plain sentences] }.
const PITCH = /\b(?:add|list|feature|include)\s+(?:your|you)\b|\bour\s+(?:catalogue|catalog|directory|platform|marketplace|agency|services|network|listing)\b|\b(?:seo|backlinks?|guest\s+posts?|link\s+building|marketing\s+services|web\s+design|advertis\w*|sponsored)\b|\bpromot\w*\s+your\b|\breply\b[^.]{0,40}\byes\b|\bfree\s+listing\b|\bno\s+commission\b/i;
export function notAShopSigns(s) {
  const signs = [], site = hostOf(s.site), c = s.check || {};
  let homePage = false;
  try { const u = new URL(s.feedUrl); homePage = (u.pathname === '/' || u.pathname === '') && !u.search && (!site || onSite(s.feedUrl, site)); } catch {}
  if (homePage) signs.push('The “product file” link is just the website’s home page, not a file of products.');
  const noFile = c.items === 0;
  if (noFile && !homePage) signs.push('Vefra couldn’t read any products from the file link.');
  const pitch = PITCH.exec(String(s.notes || ''));
  if (pitch) signs.push(`The notes read like an offer to Vefra (“${pitch[0].trim()}”) rather than a shop asking to be listed.`);
  const cats = (s.sells || []).length;
  if (cats >= 10) signs.push(`It ticked ${cats} categories, almost everything.`);
  return { likely: !!pitch && (homePage || noFile) || signs.length >= 3, signs };
}
