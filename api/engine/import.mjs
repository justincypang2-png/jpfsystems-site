// Vefra product engine: importer (nightly for Awin shops, every 2 hours in the day for local shops).
// 1. Reads your Awin feed list, which names every shop that has approved you. Nothing is typed in by hand.
// 2. Downloads each shop's product feed: names, photos, prices, stock and delivery text.
// 3. Works out how fast each product can arrive (today / tomorrow / later).
// 4. Reads the product list of every approved local shop in local-shops.json that gave us one
//    (a Google Sheet, their Shopify or WooCommerce shop, or their Google Shopping file). Only with the shop's permission.
// 5. Writes only what changed into your Cloudflare D1 database, where the website's /search reads it.
//
// Settings come from environment variables (GitHub secrets):
//   FEED_LIST_URL          your Awin feed-list link (Awin: Toolbox > Create-a-Feed > feed list download)
//   CLOUDFLARE_API_TOKEN   a Cloudflare token with "D1 Edit" permission
//   CLOUDFLARE_ACCOUNT_ID  your Cloudflare account ID
//   D1_DATABASE_ID         the nolag database ID
// Optional: MAX_CHANGES (default 25000 a night, keeps inside D1's free daily write allowance)
//           LOCAL_ONLY=1 reads only the local shops (the daytime runs)
//           LIST_ONLY=1 saves only which shops' product files Awin shows us (lab_cache 'awin|feedlist')
// For local testing: LOCAL_DB=/path/file.sqlite writes to a local SQLite file instead of Cloudflare.
// 6. Reads the product file of every live Vefra Direct shop (table direct_shops: online shops that signed up with Vefra themselves),
//    checks it to retail standard, and keeps its products fresh. A file that can't be read for 48 hours takes its products off Vefra.

import { gunzipSync, createGunzip } from 'node:zlib';
import { Readable } from 'node:stream';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as DIRECT from './direct.mjs';
import { CATALOGUE_KEY, COUNT_SQL, catalogueOf } from './pulse.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const env = process.env;
const MAX_CHANGES = parseInt(env.MAX_CHANGES || '25000', 10);
const RULES = JSON.parse(readFileSync(join(HERE, 'shops.json'), 'utf8')).shops;
const SKIP = /\b(adult|sex|sexual|erotic|fetish|tobacco|cigar|cigarette|vape|vaping|e-?liquid|alcohol|wine|beer|lager|cider|spirits|whisky|whiskey|vodka|gin|rum|tequila|champagne|prosecco)\b/i;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---------- CSV ----------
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

// ---------- streaming CSV ----------
// 16 Dec 2026: IT-Supplies' first Awin feed (feed 120004) was too big to hold whole — the 10:44
// and 10:46 runs both died at Node's heap ceiling, even raised to 6GB. Rows are now parsed as the
// bytes arrive, so a feed of any size passes through in small pieces. Same semantics as parseCSV:
// delimiter sniffed from the first line, quotes and doubled quotes, \r\n, BOM, lowercased headers.
export async function* rowsFromChunks(chunks) {
  let pre = '', delim = null, carry = '';
  let header = null, row = [], field = '', q = false, prevCR = false, rowsOut = [];
  const endRow = () => {
    row.push(field); field = '';
    if (row.length > 1 || row[0] !== '') {
      if (!header) header = row.map(h => h.trim().toLowerCase());
      else rowsOut.push(Object.fromEntries(header.map((h, i) => [h, (row[i] ?? '').trim()])));
    }
    row = [];
  };
  const feed = (text) => {
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (prevCR) { prevCR = false; if (c === '\n') continue; }
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"' && field === '') q = true;
      else if (c === delim) { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') { prevCR = c === '\r'; endRow(); }
      else field += c;
    }
  };
  for await (const piece of chunks) {
    let text = carry + piece; carry = '';
    if (delim === null) {
      pre += text;
      const nl = pre.indexOf('\n');
      if (nl === -1 && pre.length < 1e6) continue;
      const firstLine = nl === -1 ? pre : pre.slice(0, nl + 1);
      const counts = { ',': 0, '|': 0, '\t': 0, ';': 0 };
      for (const ch of firstLine) if (ch in counts) counts[ch]++;
      delim = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
      text = pre.charCodeAt(0) === 0xfeff ? pre.slice(1) : pre;
      pre = '';
    }
    // A chunk ending in quotes can't tell closing quotes from doubled ones (a cut can land
    // between or before a pair), so the whole trailing run of quotes waits for the next piece.
    const trail = text.match(/"+$/);
    if (trail) { carry = trail[0]; text = text.slice(0, -trail[0].length); }
    feed(text);
    if (rowsOut.length) { yield* rowsOut; rowsOut = []; }
  }
  if (delim === null && pre) { // a feed smaller than the sniff window
    const counts = { ',': 0, '|': 0, '\t': 0, ';': 0 };
    for (const ch of pre) if (ch in counts) counts[ch]++;
    delim = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    feed(pre.charCodeAt(0) === 0xfeff ? pre.slice(1) : pre);
  }
  if (carry) feed(carry);
  if (field !== '' || row.length) endRow();
  yield* rowsOut;
}

// Streams one product feed as row objects. Gzip unpacks as it arrives; a zip (rare) is read whole.
async function* feedRows(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Vefra feed importer' } });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const reader = res.body.getReader();
  const first = await reader.read();
  if (first.done) return;
  const head = Buffer.from(first.value);
  if (head[0] === 0x50 && head[1] === 0x4b) { // zip
    const parts = [head];
    for (;;) { const r = await reader.read(); if (r.done) break; parts.push(Buffer.from(r.value)); }
    const dir = mkdtempSync(join(tmpdir(), 'feed-')), file = join(dir, 'f.zip');
    writeFileSync(file, Buffer.concat(parts));
    yield* rowsFromChunks([execFileSync('unzip', ['-p', file], { maxBuffer: 2 ** 31 }).toString('utf8')]);
    return;
  }
  async function* raw() { yield head; for (;;) { const r = await reader.read(); if (r.done) break; yield Buffer.from(r.value); } }
  let source = Readable.from(raw());
  if (head[0] === 0x1f && head[1] === 0x8b) { const gz = createGunzip(); source.on('error', e => gz.destroy(e)); source = source.pipe(gz); }
  const dec = new TextDecoder();
  async function* text() {
    for await (const chunk of source) { const t = dec.decode(chunk, { stream: true }); if (t) yield t; }
    const tail = dec.decode(); if (tail) yield tail;
  }
  yield* rowsFromChunks(text());
}

async function download(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Vefra feed importer' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      let buf = Buffer.from(await res.arrayBuffer());
      if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf);
      else if (buf[0] === 0x50 && buf[1] === 0x4b) {
        const dir = mkdtempSync(join(tmpdir(), 'feed-')), file = join(dir, 'f.zip');
        writeFileSync(file, buf);
        buf = execFileSync('unzip', ['-p', file], { maxBuffer: 2 ** 31 });
      }
      return buf.toString('utf8');
    } catch (e) {
      log(`  download failed (${e.message}), try ${attempt} of 3`);
      if (attempt === 3) throw e;
      await new Promise(r => setTimeout(r, 300000 * (env.FAST_RETRY ? 0 : 1))); // Awin asks for a 5-minute wait
    }
  }
}

// ---------- understanding a feed row ----------
const pick = (r, ...names) => { for (const n of names) if (r[n]) return r[n]; return ''; };
// "12,50" (a comma before two pence digits) is £12.50; until 26 Dec 2026 the comma was dropped and it read as £1,250.
const money = s => { const m = String(s).replace(/^(\D*\d+),(\d{2})(\D*)$/, '$1.$2$3').replace(/,/g, '').match(/\d+(\.\d+)?/); return m ? Math.round(parseFloat(m[0]) * 100) / 100 : null; };
// A rule's name must be a whole word of the shop's name. Until 26 Dec 2026 any shop containing the letters matched, so
// "Largos Tapas Ltd" took Argos's name and "today, by 10pm", and "Betsy & Co" became Etsy (import-rows.test.mjs).
export const ruleFor = shop => RULES.find(r => new RegExp('(^|[^a-z0-9])' + r.match.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9]|$)').test(shop.toLowerCase())) || null;

// How fast? The shop's own delivery text wins; otherwise our checked facts for that shop; otherwise unknown.
// 26 Dec 2026 (import-rows.test.mjs): four kinds of wording gave a promise the shop never made, and are now read properly:
// a speed the shop says it doesn't offer ("No same day delivery", "Next day delivery not available"); when to order
// ("Order today for delivery in 3-5 days"); a long time limit ("within 48 hours" was "today"); and when the parcel is
// sent rather than when it arrives ("Same day dispatch" was "today") — sent fast says nothing sure about arrival, so null.
const FAST = '(?:same[\\s-]?day|next[\\s-]?(?:working |business )?day|tomorrow|today)';
const NOT_OFFERED = [new RegExp('\\b(?:no|not|excludes?|excluding|except)\\b[^.;,]*?' + FAST + '[^.;,)]*', 'g'), new RegExp(FAST + '[^.;,]*?\\b(?:not available|unavailable|not offered)\\b', 'g')];
function speedIn(t) {
  if (/same[\s-]?day|\btoday\b|within \d+\s*(min|mins|minutes)\b|\b\d+\s*(min|mins|minutes)\b|\b1\s*hour/.test(t)) return 'today';
  let m = t.match(/within (\d+)\s*(?:h|hr|hrs|hour|hours)\b/);
  if (m) return +m[1] <= 12 ? 'today' : +m[1] <= 24 ? 'tomorrow' : 'later';
  if (/next[\s-]?(working |business )?day|tomorrow|\b24\s*(h|hr|hrs|hours)\b/.test(t)) return 'tomorrow';
  m = t.match(/(\d+)\s*(?:-|–|to)\s*(\d+)\s*(?:working |business )?(day|days|week|weeks)/);
  if (m) return /week/.test(m[3]) || +m[2] > 1 ? 'later' : 'tomorrow';
  m = t.match(/(\d+)\s*(?:working |business )?(day|days|week|weeks)/);
  if (m) return /week/.test(m[2]) ? 'later' : +m[1] <= 1 ? 'tomorrow' : 'later';
  return null;
}
export function speedOf(text) {
  let t = String(text || '').toLowerCase().slice(0, 300);
  if (!t) return null;
  if (!/\(not /.test(t)) for (const re of NOT_OFFERED) t = t.replace(re, ' '); // "(not Sundays)" is an exception, not a refusal
  t = t.replace(/\border(?:ed)?\b[^.;,]*?\btoday\b/g, ' ');
  // Clauses about sending ("dispatched same day") are set aside when another clause says when it arrives.
  const SENT = /\b(?:dispatch|despatch|ship|sent out|leaves? (?:our|the) warehouse)/;
  const parts = t.split(/[.;,]/), arriving = parts.filter(x => !SENT.test(x));
  const a = speedIn(arriving.join(' . '));
  if (a) return a;
  const s = speedIn(parts.filter(x => SENT.test(x)).join(' . '));
  return s === 'later' ? 'later' : null;
}

export function stockOf(r) {
  const s = pick(r, 'stock_status', 'availability', 'in_stock', 'is_for_sale').toLowerCase();
  const n = parseInt(pick(r, 'stock_quantity', 'number_available'), 10);
  // 26 Dec 2026: "Not available", "Not in stock" and in_stock "N" came back as in stock (any wording not on the out list
  // counted as in), and "Allow" (a feed's back-order setting) as low stock because it contains "low". Words now match whole.
  if (/\bout\b|^0$|^no?$|^false$|unavailable|not available|not in stock|discontinued|out_of_stock|outofstock/.test(s) || n === 0) return 'out';
  if (/pre-?order|back-?order/.test(s)) return 'out';
  if (/\b(limited|low)\b/.test(s) || (n > 0 && n < 5)) return 'low';
  if (s || n > 0) return 'in';
  return null; // the shop didn't say
}

// 26 Dec 2026: IT-Supplies' product_name arrives cut at ~55 characters ("Tucano IDEA Notebook 13"/14" and MacBook Pro
// 14" Messen"), hiding the words the ranking needs. When the name looks cut and a longer column (product_short_description,
// description) begins with the same words, that fuller text is the real name: its first 200 characters, cut at a word.
// A column that starts differently is prose about the product, not its name, and never replaces it.
// 27 Dec 2026 (11:50 sprint run): a read of the 50,000 rows the 10:14 import wrote found only 79 rescued, while 15,296
// names still end mid-word at 69-71 characters — so in this feed the description almost never starts with the name.
// fullerNameWhy says which case each row hit, and the import logs the counts plus one example pair, so the next run can
// choose a better source on evidence instead of a guess. The name shoppers see is unchanged by the diagnosis.
// 28 Dec 2026: the question is answered. The 15:58 full import on 27 Dec printed the feed's real columns — data_feed_id,
// merchant_id, merchant_name, aw_product_id, aw_deep_link, aw_image_url, aw_thumb_url, category_id, category_name,
// brand_id, brand_name, merchant_product_id, merchant_category, ean, mpn, product_name, description, language,
// merchant_deep_link, merchant_image_url, delivery_time, currency, search_price, rrp_price, delivery_cost, in_stock,
// stock_quantity, warranty, condition, product_type, keywords — so there is NO fuller name column to prefer: the only
// longer text is description, and of the first 500 rows 247 names looked full, 0 were rescued (description never began
// with the name), 99 were cut with no longer text, and 154 were cut with a description that starts differently
// ("Canon QY6-0068 Printhead for Pixma IP 100/ 100 Portable/ V" vs "For Canon PIXMA IP100Compatible Printers: ...").
// Cut names stay cut at the source; the trim below keeps the half-word from reaching shoppers, and ean is stored.
// A fuller name needs a better feed from the shop, which is JP's call, not an importer change.
export function fullerNameWhy(r, name) {
  if (name.length < 55) return { name, why: 'full' };
  const base = name.replace(/\s+\S*$/, '').toLowerCase(); // without the last word, which may itself be cut mid-word
  if (base.length < 20) return { name, why: 'full' };
  let differs = '';
  for (const c of ['product_short_description', 'description']) {
    const t = decode(String(r[c] || '')).replace(/\s+/g, ' ').trim();
    if (t.length > name.length) {
      if (t.toLowerCase().startsWith(base)) {
        return { name: t.length > 200 ? t.slice(0, 200).replace(/\s+\S*$/, '') : t, why: 'rescued' };
      }
      differs = differs || t;
    }
  }
  // 27 Dec 2026 (21:50 sprint run): a read of products that evening found 54,419 of 182,953 IT-Supplies names ending at a
  // 69-71 character plateau, mid-word ("...accessory Screen protec", "...1 TB Wi-Fi Blac", "...multi pack black / co") and
  // only 114 names longer — the feed cuts product_name, and its description rarely starts with the name, so the rescue
  // above almost never fires (79 of 50,000 on the 10:14 import). A half-word reads as broken and its FTS token matches
  // nothing a shopper types. So when the row's OWN description says the last word continues — it contains a longer word
  // starting with it and never uses the word itself whole — that word is a cut fragment: it is dropped and an ellipsis
  // marks the name as continuing. Only the row's own text decides; a name whose last word the description repeats whole,
  // or a row with no description, is left exactly as it is, so a naturally short last word ("pack", "set") never goes.
  const tail = /([a-z0-9]+)[^a-z0-9]*$/i.exec(name);
  const tailWord = tail ? tail[1].toLowerCase() : '';
  if (tailWord) {
    for (const c of ['product_short_description', 'description']) {
      const t = decode(String(r[c] || '')).toLowerCase();
      if (!t) continue;
      if (new RegExp(`(^|[^a-z0-9])${tailWord}([^a-z0-9]|$)`).test(t)) break; // used whole: the name is complete
      if (new RegExp(`(^|[^a-z0-9])${tailWord}[a-z0-9]`).test(t)) {
        return { name: name.replace(/\s*\S+$/, '').replace(/[\s/,.&+-]+$/, '') + '…', why: 'trimmed' };
      }
    }
  }
  return { name, why: differs ? 'differs' : 'no-longer-text', differs };
}
export function fullerName(r, name) { return fullerNameWhy(r, name).name; }

// 31 Dec 2026: the Coes feed (116078, first imported 10:49 that day) writes one row per size or colour variant —
// its 25,000 rows held only 7,366 distinct name+price pairs, and "21oz Standard Flex Straw Cap Water Bottle"
// (Hydro Flask, £35) sat there 4 times with the same picture and price, differing only in aw_product_id.
// The worker already shows at most one row per shop+name (worker.js, its seen set), so the copies never reached
// a shopper; they only spent the daily write allowance (the tracker ran out of it at 12:52 that day), filled the
// index's LIMIT 120 with repeats, and padded the shop's product count. The import keeps one row per
// shop+name+price per feed: a same-named variant at a DIFFERENT price is kept, so the cheapest offer — the one
// the worker ranks first among same-scored rows — is never the one dropped.
export const variantKey = p => `${p.shop}|${p.name}|${p.price}`.toLowerCase();

export function productFrom(r, shopName, feedId) {
  // Decoded since 17 Dec 2026: the overnight sweep found names like "StarTech.com 13-inch MacBook Pro &amp; MacBook Air…"
  // reaching shoppers with the entities still in them.
  const name = fullerName(r, decode(pick(r, 'product_name', 'title')).replace(/\s+/g, ' ').slice(0, 200));
  const url = pick(r, 'aw_deep_link', 'deep_link', 'link', 'merchant_deep_link');
  const rawPrice = pick(r, 'search_price', 'price', 'store_price', 'display_price', 'sale_price'), price = money(rawPrice);
  if (!name || !url || price == null || price <= 0) return null;
  // 26 Dec 2026 (import-rows.test.mjs): "-5" was shown as £5, "1.299,00" as £1.30 and a row marked EUR or USD as pounds.
  // A price Vefra can't be sure of is left out rather than shown wrong.
  if (/^\s*-/.test(rawPrice) || /\d\.\d{3},\d/.test(rawPrice)) return null;
  // 1 Jan 2027 (18:5x sprint D1 sweep): the Awin feed (120004) held 119 rows priced £1m or more, 102 of them sharing
  // the exact "was" £1,473,162.51 across unrelated products — "JustCable.it Euro Plug" at £1,281,010.88, an Akasa SSD
  // adapter at £1,300,226.04 — a placeholder the merchant writes where it has no price. The rest were enterprise
  // licence SKUs ("Juniper SW CRPD 10K", £6.7m) nobody buys from a shopping search. Nothing a shopper orders for
  // delivery costs a million pounds, so a row priced that high is wrong or useless either way and is left out;
  // the next full import then takes the stored ones off like any item a shop no longer lists.
  if (price >= 1e6) return null;
  const currency = pick(r, 'currency').trim().toUpperCase();
  if (currency && currency !== 'GBP') return null;
  const cat = pick(r, 'category_name', 'merchant_category', 'merchant_product_category_path', 'google_product_category', 'product_type').slice(0, 120);
  if (SKIP.test(name) || SKIP.test(cat)) return null;
  const stock = stockOf(r);
  if (stock === 'out') return null; // no use to someone who needs it today
  const shop = pick(r, 'merchant_name') || shopName;
  const rule = ruleFor(shop);
  const dtext = pick(r, 'delivery_time', 'shipping_label').slice(0, 80);
  const was = money(pick(r, 'rrp_price', 'product_price_old', 'base_price'));
  const p = {
    id: `${feedId}:${pick(r, 'aw_product_id', 'product_id', 'id', 'merchant_product_id') || createHash('sha1').update(url).digest('hex').slice(0, 16)}`.slice(0, 80),
    shop: rule?.name || shop.replace(/\s+(UK|GB)$/i, '').slice(0, 60),
    name,
    brand: decode(pick(r, 'brand_name', 'brand')).slice(0, 60),
    cat,
    price,
    was: was && was > price && was < 1e6 ? was : null, // a million-pound "was" is the same placeholder as the price cap above
    img: pick(r, 'merchant_image_url', 'large_image', 'aw_image_url', 'image_url', 'image_link'),
    url,
    stock,
    speed: speedOf(dtext) || rule?.speed || 'unknown',
    cutoff: rule?.cutoff ?? null,
    arrive: (speedOf(dtext) ? dtext : rule?.arrive || dtext || '').slice(0, 80),
    // A cell with words about a free-delivery level ("Free over £30") is kept as the shop wrote it, for feeOf to work out per
    // item; until 26 Dec 2026 its first number was taken as the charge, so that one was stored as "£30.00 delivery".
    dfee: (() => { const c = pick(r, 'delivery_cost', 'shipping'); const v = /free|over|above|spend|orders?\b/i.test(c) ? null : money(c); return c === '' ? (rule?.fee || '') : v === 0 ? 'Free delivery' : v != null ? `£${v.toFixed(2)} delivery` : c.slice(0, 40); })(),
  };
  // 26 Dec 2026: the barcode a feed publishes (ean / product_GTIN / upc) is stored, so the Sandbox's same-product-grouping
  // can group one product across shops once feed rows join it. Digits of GTIN length only; anything else a feed writes
  // there (a seller code, "N/A") is not a barcode and is left out. Set only when present, so rows without one keep the
  // hash they had and are not all rewritten against the daily write allowance.
  // 31 Dec 2026: Coes' 25,000 rows hold 0 barcodes because its feed publishes none — the 10:49 import that day logged its
  // columns (data_feed_id … search_price, stock_quantity, parent_product_id) with no ean, mpn or any barcode column at
  // all, unlike IT-Supplies' feed (95,679 of 182,953 rows with one). Nothing for the importer to read; a feed with EANs
  // is Coes' (and JP's) side. IT-Supplies stays the only feed seeding cross-shop groups for now.
  const bc = DIRECT.gtinOf(pick(r, 'ean', 'product_gtin', 'gtin', 'upc', 'barcode'));
  if (bc) p.barcode = bc;
  p.h = createHash('sha1').update(JSON.stringify(p)).digest('hex').slice(0, 12);
  return p;
}

// ---------- database ----------
const lit = v => v == null || v === '' ? 'NULL' : typeof v === 'number' ? (Number.isFinite(v) ? String(v) : 'NULL') : "'" + String(v).replace(/\u0000/g, '').replace(/'/g, "''") + "'";
let local = null;
async function d1(sql) {
  if (env.LOCAL_DB) {
    if (!local) { const { DatabaseSync } = await import('node:sqlite'); local = new DatabaseSync(env.LOCAL_DB); }
    if (/^\s*select/i.test(sql)) return local.prepare(sql).all();
    local.exec(sql); return [];
  }
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/d1/database/${env.D1_DATABASE_ID}/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ sql }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.success) throw new Error('D1: ' + JSON.stringify(j.errors || res.status).slice(0, 300));
  return (j.result || []).at(-1)?.results || [];
}
async function run(statements) { // send in chunks under D1's statement-size limit
  let chunk = '';
  for (const s of statements) {
    if (chunk.length + s.length > 90000) { await d1(chunk); chunk = ''; }
    chunk += s + ';\n';
  }
  if (chunk) await d1(chunk);
}

const SCHEMA = readFileSync(join(HERE, '..', 'schema.sql'), 'utf8');
const COLS = ['shop', 'name', 'brand', 'cat', 'price', 'was', 'img', 'url', 'stock', 'speed', 'cutoff', 'arrive', 'dfee', 'h', 'barcode'];

// GitHub skipped the 03:17 nightly — the only run that reads the Awin feeds — on 24, 25 and 26 Dec 2026
// (the runs around 01:50 each night were delayed daytime runs: the 26 Dec 01:49 log shows LOCAL_ONLY=1),
// so the Awin catalogue went stale for three days with nobody noticing. The workflow already restarts the
// skipped permission scan and tracker; this is the same rescue for the nightly import itself: a daytime run
// after 3am UTC runs the full import when none has run in the last 22 hours. lab_cache 'awin-full-run'
// remembers the last attempt (written even when D1 write limits stopped it early), so at most one a day.
export function needsFullRun(lastTs, now) {
  if (now.getUTCHours() < 3) return false; // before 3am the nightly may still be coming, as the workflow's own rescue assumes
  if (!lastTs) return true;
  return !(now - new Date(lastTs) < 22 * 3600 * 1000); // a bad ts compares as NaN, which also means "run it"
}

export async function main() {
  if (!env.LOCAL_DB && !(env.CLOUDFLARE_API_TOKEN && env.CLOUDFLARE_ACCOUNT_ID && env.D1_DATABASE_ID)) { log('No Cloudflare keys saved yet, so there is nowhere to save products. Nothing to do.'); return { changes: 0, removed: 0 }; }
  if (env.LIST_ONLY) { // only the list of files, no products: one row saved
    const list = await readFeedList(); await saveFeedList(list);
    log(`${list.length} product files listed and saved by name`); return { changes: 0, removed: 0 };
  }
  await run(SCHEMA.split(';').map(s => s.trim()).filter(Boolean));
  let full = !env.LOCAL_ONLY;
  if (!full && env.FEED_LIST_URL) {
    const last = (await d1("SELECT ts FROM lab_cache WHERE k = 'awin-full-run'").catch(() => []))[0]?.ts;
    if (needsFullRun(last, new Date())) { log(`The nightly full run was skipped (last full run: ${last || 'none recorded'}). Running the full import now.`); full = true; }
  }
  const a = full && env.FEED_LIST_URL ? await (async () => {
    await d1(`INSERT INTO lab_cache (k, ts, v) VALUES ('awin-full-run', '${new Date().toISOString()}', 'import.mjs') ON CONFLICT(k) DO UPDATE SET ts = excluded.ts, v = excluded.v`).catch(e => log('could not record the full run: ' + e.message));
    return importAwin();
  })() : full ? await importAwin() : { changes: 0, removed: 0 };
  const l = await importLocal();
  const dr = await importDirect();
  await recheckApplications().catch(e => log('Vefra Direct: could not re-check waiting applications (' + e.message + ')'));
  await saveCatalogue(full).catch(e => log('Could not save the product count for HQ (' + e.message + ')'));
  return { changes: a.changes + l.changes + dr.changes, removed: a.removed + l.removed + dr.removed, stoppedEarly: a.stoppedEarly, local: l, direct: dr };
}

// HQ and the pitch page read this one saved row instead of counting every product on each visit (see pulse.mjs). A full load
// counts again; the smaller daytime runs keep the last count and only note that they ran.
export async function saveCatalogue(recount, now = Date.now()) {
  const old = await d1(`SELECT v FROM lab_cache WHERE k = '${CATALOGUE_KEY}'`).then(r => JSON.parse(r[0].v)).catch(() => null);
  const v = recount || !old ? catalogueOf(await d1(COUNT_SQL), old, now, true) : { ...old, runs: catalogueOf([], old, now, true).runs };
  await run([`INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES ('${CATALOGUE_KEY}', ${lit(new Date(now).toISOString())}, ${lit(JSON.stringify(v))})`]);
  log(`HQ's product count: ${v.products} from ${v.shops.length} shop${v.shops.length === 1 ? '' : 's'}`);
}

// Which shops' product files this Awin account can see, saved for JP's supplier list. Names and numbers only: each file's link
// carries the Awin key, so links are never saved or printed. Why: on 1 Jan 2027 the list held 559 files and only the 2 from
// shops that had approved Vefra were read, and nobody knew whose the other 557 were. Awin shows a file before you join when the
// shop approves every publisher by itself (help.awin.com/developers/docs/faqs-for-publishers, "soft membership").
export const FEEDLIST_KEY = 'awin|feedlist';
export function feedListRow(list, max = 90000) { // one database statement holds about 100 KB
  const rows = list.map(f => [f['advertiser id'] || '', f['advertiser name'] || '', f['membership status'] || '', f['primary region'] || '', f['vertical'] || '', f['language'] || '',
    Number(f['no of products']) || 0, String(f['last imported'] || '').slice(0, 10)]);
  const whole = JSON.stringify(rows); if (whole.length <= max) return whole;
  const fit = [], uk = r => /GB|UK/i.test(r[3]) ? 0 : 1; let size = 2; // too long: UK shops first, without dates, as many as fit
  for (const r of rows.map(r => r.slice(0, 7)).sort((x, y) => uk(x) - uk(y))) { const n = JSON.stringify(r).length + 1; if (size + n > max) break; fit.push(r); size += n; }
  return JSON.stringify(fit);
}
async function saveFeedList(list) {
  await run([`INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES (${lit(FEEDLIST_KEY)}, ${lit(new Date().toISOString())}, ${lit(feedListRow(list))})`]);
}

async function readFeedList() {
  log('Reading your Awin feed list');
  // 16 Dec 2026: Awin's Create-a-Feed page now hands out a ui.awin.com "darwin" link, which
  // redirect-loops for scripts (the 10:16 run failed all 3 tries, "redirect count exceeded").
  // Awin's documented script address carries the same key, so try that form first.
  const urls = [];
  const darwin = env.FEED_LIST_URL.match(/productdata-darwin-download\/publisher\/\d+\/([0-9a-f]+)/i);
  if (darwin) urls.push(`https://productdata.awin.com/datafeed/list/apikey/${darwin[1]}`);
  urls.push(env.FEED_LIST_URL);
  let listText;
  for (const [i, u] of urls.entries()) {
    try { listText = await download(u); break; }
    catch (e) { if (i === urls.length - 1) throw e; log('  that address form failed; trying the saved link as given'); }
  }
  return parseCSV(listText);
}

async function importAwin() {
  if (!env.FEED_LIST_URL) { log('No Awin feed list link saved yet (secret AWIN_FEED_LIST_URL). Skipping Awin shops.'); return { changes: 0, removed: 0 }; }
  const list = await readFeedList();
  await saveFeedList(list).catch(e => log('Could not save the list of files (' + e.message + ')'));
  const feeds = list.filter(f => {
    const status = (f['membership status'] || '').toLowerCase();
    const region = (f['primary region'] || 'GB').toUpperCase();
    const vertical = (f['vertical'] || 'retail').toLowerCase();
    return f.url && /active|joined/.test(status) && !/not|pending|reject|suspend/.test(status) && /GB|UK/.test(region) && /retail/.test(vertical);
  });
  log(`${list.length} feeds listed, ${feeds.length} from shops that have approved you`);
  const order = { today: 0, tomorrow: 1, unknown: 2, later: 3 };
  feeds.sort((a, b) => (order[ruleFor(a['advertiser name'] || '')?.speed || 'unknown'] - order[ruleFor(b['advertiser name'] || '')?.speed || 'unknown']));

  const existing = new Map((await d1("SELECT rid, id, h, shop FROM products WHERE id NOT LIKE 'local:%'")).map(r => [r.id, r]));
  let nextRid = (await d1('SELECT COALESCE(MAX(rid), 0) AS m FROM products'))[0].m + 1;
  let changes = 0, stoppedEarly = false;
  const seen = new Set(), finishedShops = new Set(), shopRows = [];

  for (const f of feeds) {
    const shopName = f['advertiser name'] || 'Shop';
    if (changes >= MAX_CHANGES) { stoppedEarly = true; log(`Daily write allowance reached; ${shopName} continues tomorrow`); break; }
    log(`${shopName}: downloading feed ${f['feed id']}`);
    // Rows stream in one at a time (big feeds don't fit in memory whole). A failure mid-stream
    // rolls the counters back and tries again, so a retry can't double-count or skip products.
    let done = null;
    for (let attempt = 1; attempt <= 3 && !done; attempt++) {
      const mark = { changes, nextRid };
      const feedSeen = new Set(), variantSeen = new Set(), stmts = []; let kept = 0, shop = null, complete = true;
      // 26 Dec 2026: IT-Supplies' product_name arrives cut at ~55 chars ("...MacBook Pro 14" Messen"),
      // hiding the words the ranking needs. Log each feed's real columns and how often the name looks
      // cut, so the sprint can pick a fuller name column and the barcode column from the run's log.
      // 27 Dec 2026 (11:50 sprint run): only 79 of the 50,000 rows the 10:14 import wrote were rescued by a longer
      // column, so the diagnosis now also says WHY cut names stay cut (no longer text at all, or text that starts
      // differently) and shows one differing pair, so the next run can see what this feed's description really holds.
      let cols = null, nameSeen = 0, why = { full: 0, rescued: 0, trimmed: 0, differs: 0, 'no-longer-text': 0 }, example = '';
      try {
        for await (const r of feedRows(f.url)) {
          if (!cols) { cols = Object.keys(r); log(`  feed columns: ${cols.join(', ')}`); }
          if (nameSeen < 500) { nameSeen++;
            const raw = decode(pick(r, 'product_name', 'title')).replace(/\s+/g, ' ').slice(0, 200);
            const d = fullerNameWhy(r, raw); why[d.why]++;
            if (d.why === 'differs' && !example) example = `"${raw.slice(0, 90)}" vs "${d.differs.slice(0, 90)}"`;
          }
          const p = productFrom(r, shopName, f['feed id']);
          if (!p || seen.has(p.id) || feedSeen.has(p.id)) continue;
          if (variantSeen.has(variantKey(p))) continue; // a size/colour copy of a row this feed already gave (see variantKey)
          variantSeen.add(variantKey(p));
          feedSeen.add(p.id); kept++; shop = shop || p.shop;
          const old = existing.get(p.id);
          if (old && old.h === p.h) continue;
          if (changes >= MAX_CHANGES) { complete = false; continue; }
          const rid = old ? old.rid : nextRid++;
          if (old) stmts.push(`UPDATE products SET ${COLS.map(c => `${c}=${lit(p[c])}`).join(',')}, updated=${lit(new Date().toISOString())} WHERE rid=${rid}`, `DELETE FROM pfts WHERE rowid=${rid}`);
          else stmts.push(`INSERT INTO products (rid,id,${COLS.join(',')},updated) VALUES (${rid},${lit(p.id)},${COLS.map(c => lit(p[c])).join(',')},${lit(new Date().toISOString())})`);
          stmts.push(`INSERT INTO pfts (rowid,name,brand,cat) VALUES (${rid},${lit(p.name)},${lit(p.brand)},${lit(p.cat)})`);
          changes++;
        }
        if (nameSeen) log(`  names, first ${nameSeen} rows: ${why.full} look full, ${why.rescued} rescued from a longer column, ${why.trimmed} cut fragments trimmed on the description's evidence, ${why['no-longer-text']} cut with no longer text, ${why.differs} cut with text that starts differently${example ? ` — e.g. ${example}` : ''}`);
        done = { feedSeen, stmts, kept, shop, complete };
      } catch (e) {
        changes = mark.changes; nextRid = mark.nextRid;
        log(`  download failed (${e.message}), try ${attempt} of 3`);
        if (attempt === 3) { done = 'skipped'; log('  skipped'); }
        else await new Promise(r => setTimeout(r, 300000 * (env.FAST_RETRY ? 0 : 1))); // Awin asks for a 5-minute wait
      }
    }
    if (done === 'skipped') continue;
    const { feedSeen, stmts, kept, shop, complete } = done;
    for (const id of feedSeen) seen.add(id);
    await run(stmts);
    if (complete) finishedShops.add(shop || shopName); else stoppedEarly = true;
    shopRows.push(`INSERT OR REPLACE INTO shops (name, feed_id, products, speed, updated) VALUES (${lit(shop || shopName)},${lit(f['feed id'])},${kept},${lit(ruleFor(shopName)?.speed || 'from feed')},${lit(new Date().toISOString())})`);
    log(`  ${kept} products in stock, ${stmts.length ? 'changes saved' : 'no changes'}`);
  }

  // Remove products that have gone (sold out, delisted, or the shop left) — only for shops fully read this run.
  const activeShops = new Set(feeds.map(f => ruleFor(f['advertiser name'] || '')?.name || (f['advertiser name'] || '').replace(/\s+(UK|GB)$/i, '')));
  const gone = [...existing.values()].filter(r => !seen.has(r.id) && (finishedShops.has(r.shop) || (!stoppedEarly && !activeShops.has(r.shop))));
  await run(gone.flatMap(r => [`DELETE FROM products WHERE rid=${r.rid}`, `DELETE FROM pfts WHERE rowid=${r.rid}`]));
  await run(shopRows);
  log(`Done: ${changes} products added or updated, ${gone.length} removed${stoppedEarly ? ', more to load tomorrow' : ''}`);
  return { changes, removed: gone.length, stoppedEarly };
}

// ---------- local shops: their own product lists ----------
// Each approved shop in local-shops.json can have  "list": { "url": "...", "type": "auto" }.
// type: auto (default, worked out from the link), sheet (Google Sheet or CSV), shopify, woocommerce, google (Google Shopping file).
const LOCAL_FILE = env.LOCAL_SHOPS_FILE || join(HERE, '..', '..', 'local-shops.json');
const MAX_FILE = 300e6; // a product file bigger than this (unpacked) is refused rather than read into memory
async function getText(url, ms = 20000) { // one quick try: a shop's list that fails is kept from last time and tried again in 2 hours
  const res = await fetch(url, { headers: { 'User-Agent': 'Vefra product list reader (with the shop\'s permission)', Accept: '*/*' }, signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  if (Number(res.headers.get('content-length') || 0) > MAX_FILE) throw new Error('file too big to read');
  let buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_FILE) throw new Error('file too big to read');
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf, { maxOutputLength: MAX_FILE });
  return buf.toString('utf8');
}
const getJSON = async url => JSON.parse(await getText(url));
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
export const yesNo = v => { const t = String(v || '').trim().toLowerCase(); if (!t) return null; const n = Number(t);
  if (Number.isFinite(n)) return n <= 0 ? 'out' : n < 5 ? 'low' : 'in';
  // 26 Dec 2026: "Not available" read as "not said" and "allow" as low stock; pre-order and discontinued now count as out,
  // the same as in a Sell on Vefra file (direct.mjs).
  if (/^(n|no|false|out|out of stock|sold out|out_of_stock|none|unavailable|not available|not in stock|discontinued)$/.test(t)) return 'out';
  if (/pre-?order|back-?order/.test(t)) return 'out';
  if (/\b(low|limited|few)\b/.test(t)) return 'low';
  return /^(y|yes|true|in|in stock|in_stock|available|instock)$/.test(t) ? 'in' : null; };
// Numeric entities added 17 Dec 2026: IT-Supplies' Awin CSV writes "&#039;" and "&quot;" inside product names, and 2,348
// live rows showed them to shoppers ("Techair ... Chromebook case – it&#039;s"). Decimal and hex forms both appear in feeds.
export const decode = s => String(s || '').replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (m, n) => (n = +n) > 8 && n <= 0x10FFFF ? String.fromCodePoint(n) : m)
  .replace(/&#x([0-9a-f]+);/gi, (m, n) => (n = parseInt(n, 16)) > 8 && n <= 0x10FFFF ? String.fromCodePoint(n) : m)
  .replace(/&amp;/g, '&').trim();
export function googleRows(text) { // Google Shopping file: XML (RSS or Atom) or a CSV/TSV with the same column names
  if (!/^\s*</.test(text)) return parseCSV(text).map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/^g:/, ''), v])));
  const items = text.match(/<(item|entry)\b[\s\S]*?<\/\1>/g) || [];
  return items.map(item => { const r = {}, it = item.replace(/^<(item|entry)\b[^>]*>/, '').replace(/<\/(item|entry)>$/, ''); for (const m of it.matchAll(/<(g:)?([\w]+)(?:\s[^>]*)?>([\s\S]*?)<\/\1?\2>/g)) { const k = m[2].toLowerCase(); if (!(k in r) || m[1]) r[k] = decode(m[3]); }
    const href = it.match(/<link[^>]*href="([^"]+)"/); if (!r.link && href) r.link = decode(href[1]); return r; });
}
const fromRow = r => ({ // a sheet row or a Google Shopping row, in whatever column names the shop used
  id: pick(r, 'id', 'sku', 'product id', 'item id', 'code'), name: pick(r, 'name', 'product', 'product name', 'item', 'title', 'description'),
  price: money(pick(r, 'sale_price', 'sale price', 'price', 'price (£)', '£', 'cost')), was: money(pick(r, 'was', 'was price', 'rrp')) || (pick(r, 'sale_price', 'sale price') ? money(pick(r, 'price')) : null),
  url: pick(r, 'link', 'url', 'product link', 'web link', 'website'), img: pick(r, 'image', 'image_link', 'image link', 'image url', 'photo', 'picture'),
  stock: yesNo(pick(r, 'in stock', 'in_stock', 'stock', 'availability', 'available', 'quantity', 'qty')), brand: pick(r, 'brand', 'make'),
  cat: pick(r, 'category', 'product_type', 'product type', 'google_product_category', 'type'), barcode: pick(r, 'barcode', 'gtin', 'ean', 'upc'),
});
async function shopifyItems(base) {
  const out = [];
  for (let page = 1; page <= 40; page++) {
    const j = await getJSON(`${base}/products.json?limit=250&page=${page}`);
    const ps = j.products || []; if (!ps.length) break;
    for (const p of ps) {
      const vs = p.variants || [], avail = vs.filter(v => v.available !== false), use = avail.length ? avail : vs;
      const v = [...use].sort((a, b) => Number(a.price) - Number(b.price))[0] || {};
      const cmp = Number(v.compare_at_price);
      out.push({ id: String(p.id), name: p.title, price: money(v.price), was: cmp > Number(v.price) ? cmp : null, url: `${base}/products/${p.handle}`,
        img: p.images?.[0]?.src || '', stock: vs.some(x => 'available' in x) ? (avail.length ? 'in' : 'out') : null, brand: p.vendor || '', cat: p.product_type || '', barcode: v.barcode || '' });
    }
    if (ps.length < 250) break;
  }
  return out;
}
async function wooItems(base) {
  const out = [];
  for (let page = 1; page <= 50; page++) {
    let ps; try { ps = await getJSON(`${base}/wp-json/wc/store/v1/products?per_page=100&page=${page}`); } catch (e) { if (page > 1) break; throw e; }
    if (!Array.isArray(ps) || !ps.length) break;
    for (const p of ps) {
      const d = 10 ** (p.prices?.currency_minor_unit ?? 2), price = Number(p.prices?.price) / d, reg = Number(p.prices?.regular_price) / d;
      out.push({ id: String(p.id), name: decode(p.name), price: Math.round(price * 100) / 100, was: reg > price ? reg : null, url: p.permalink, img: p.images?.[0]?.src || '',
        stock: p.is_in_stock === false ? 'out' : p.is_in_stock ? (p.low_stock_remaining ? 'low' : 'in') : null, brand: '', cat: p.categories?.[0]?.name || '', barcode: '' });
    }
    if (ps.length < 100) break;
  }
  return out;
}
export async function readList(list) {
  const url = String(list.url || '').trim(); let type = list.type || 'auto';
  if (!/^https?:\/\//.test(url)) throw new Error('not a web link');
  const base = new URL(url).origin;
  if (type === 'auto') type = /docs\.google\.com\/spreadsheets/.test(url) || /\.csv(\?|$)/i.test(url) ? 'sheet' : /\.(xml|txt|tsv)(\?|$)/i.test(url) ? 'google' : 'shop';
  if (type === 'sheet') return parseCSV(await getText(sheetLink(url))).map(fromRow);
  if (type === 'google') return googleRows(await getText(url)).map(fromRow);
  if (type === 'shopify') return shopifyItems(base);
  if (type === 'woocommerce') return wooItems(base);
  try { return await shopifyItems(base); } catch { return wooItems(base); } // an online shop: Shopify first, then WooCommerce
}
const DELIVERS = { own: 'Delivered by the shop', courier: 'By courier', apps: 'Through a delivery app' };
export function localProduct(it, s) {
  const name = String(it.name || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!name || !(it.price > 0) || it.stock === 'out' || SKIP.test(name) || SKIP.test(it.cat || '')) return null;
  const how = s.how || [], d = how.find(h => DELIVERS[h]);
  const url = /^https?:\/\//.test(it.url || '') ? it.url : s.url || (s.phone ? 'tel:' + String(s.phone).replace(/[^\d+]/g, '') : '');
  if (!url) return null;
  const p = {
    id: `local:${s.id}:${it.id || createHash('sha1').update(name + url).digest('hex').slice(0, 12)}`.slice(0, 120), shop: String(s.name).slice(0, 60), name,
    brand: String(it.brand || '').slice(0, 60), cat: String(it.cat || '').slice(0, 120), price: it.price, was: it.was > it.price ? it.was : null,
    img: /^https?:\/\//.test(it.img || '') ? it.img : '', url, stock: it.stock || null, speed: 'today', cutoff: s.cutoff ?? null,
    arrive: d ? DELIVERS[d] : 'Collect today', dfee: d ? (s.fee || 'Delivery charge set by the shop') : 'Free to collect',
  };
  // 27 Dec 2026: fromRow, shopifyItems and googleRows were already reading the shop's barcode column, but it was dropped
  // here, so a local shop's products could never join a same-product group (that morning every one of the products
  // table's 24,886 barcodes came from the single Awin shop). Set only when present, as productFrom does.
  const bc = DIRECT.gtinOf(it.barcode);
  if (bc) p.barcode = bc;
  p.h = createHash('sha1').update(JSON.stringify(p)).digest('hex').slice(0, 12);
  return p;
}
export async function importLocal() {
  let shops = [];
  try { shops = JSON.parse(readFileSync(LOCAL_FILE, 'utf8')).shops || []; } catch (e) { log('Could not read local-shops.json: ' + e.message); return { changes: 0, removed: 0 }; }
  const prev = new Map((await d1('SELECT id, list_ok FROM local_shops').catch(() => [])).map(r => [r.id, r.list_ok]));
  const existing = new Map((await d1("SELECT rid, id, h FROM products WHERE id LIKE 'local:%'")).map(r => [r.id, r]));
  let nextRid = (await d1('SELECT COALESCE(MAX(rid), 0) AS m FROM products'))[0].m + 1;
  const seen = new Set(), readOk = new Set(), stmts = [], info = []; let changes = 0;
  for (const s of shops) {
    if (!s.id || !s.name) continue;
    let count = null, ok = prev.get(s.id) || null;
    if (s.list?.url) {
      try {
        const items = (await readList(s.list)).slice(0, 5000); readOk.add(s.id); ok = new Date().toISOString(); count = 0;
        for (const it of items) {
          const p = localProduct(it, s);
          if (!p || seen.has(p.id)) continue;
          seen.add(p.id); count++;
          const old = existing.get(p.id);
          if (old && old.h === p.h) continue;
          const rid = old ? old.rid : nextRid++;
          if (old) stmts.push(`UPDATE products SET ${COLS.map(c => `${c}=${lit(p[c])}`).join(',')}, updated=${lit(ok)} WHERE rid=${rid}`, `DELETE FROM pfts WHERE rowid=${rid}`);
          else stmts.push(`INSERT INTO products (rid,id,${COLS.join(',')},updated) VALUES (${rid},${lit(p.id)},${COLS.map(c => lit(p[c])).join(',')},${lit(ok)})`);
          stmts.push(`INSERT INTO pfts (rowid,name,brand,cat) VALUES (${rid},${lit(p.name)},${lit(p.brand)},${lit(p.cat)})`);
          changes++;
        }
        log(`${s.name}: ${count} products from its product list`);
      } catch (e) { log(`${s.name}: couldn't read its product list (${e.message}); keeping what we had`); }
    }
    info.push(`INSERT INTO local_shops (id,name,areas,how,opens,cutoff,days,fee,phone,url,products,list_ok,updated) VALUES (${[s.id, s.name, (s.areas || []).join(' ').toUpperCase(), (s.how || []).join(' '),
      s.opens ?? null, s.cutoff ?? null, Array.isArray(s.days) ? s.days.join(',') : null, s.fee || null, s.phone || null, s.url || null, count, ok, new Date().toISOString()].map(lit).join(',')})`);
  }
  // Remove products a shop no longer lists; everything from shops that left or stopped sharing a list. A list that failed to load is kept.
  const byId = new Map(shops.map(x => [x.id, x]));
  const gone = [...existing.values()].filter(r => { const sid = r.id.split(':')[1], sh = byId.get(sid); return !seen.has(r.id) && (readOk.has(sid) || !sh || !sh.list?.url); });
  gone.forEach(r => stmts.push(`DELETE FROM products WHERE rid=${r.rid}`, `DELETE FROM pfts WHERE rowid=${r.rid}`));
  await run(stmts);
  await run(['DELETE FROM local_shops', ...info]);
  if (shops.length) log(`Local shops: ${changes} products added or updated, ${gone.length} removed`);
  return { changes, removed: gone.length };
}

// ---------- Vefra Direct: online shops that signed up with Vefra and shared their own product file ----------
export async function readDirect(shop) {
  const url = String(shop.feed_url || '').trim();
  if (!DIRECT.publicLink(url)) throw new Error('not a public, secure web link');
  const type = shop.feed_type && shop.feed_type !== 'auto' ? shop.feed_type : DIRECT.fileType(url);
  if (type === 'sheet') return DIRECT.parseCSV(await getText(DIRECT.sheetLink(url), 60000)).map(DIRECT.fromRow);
  if (type === 'google') return DIRECT.googleRows(await getText(url, 120000)).map(DIRECT.fromRow);
  const base = new URL(url).origin;
  if (type === 'shopify') return shopifyItems(base);
  if (type === 'woocommerce') return wooItems(base);
  try { return await shopifyItems(base); } catch { return wooItems(base); }
}
const STALE_MS = 48 * 3600e3; // prices older than this are taken off Vefra
export async function importDirect() {
  let shops;
  try { shops = await d1("SELECT * FROM direct_shops WHERE status IN ('live', 'test')"); } catch (e) { log('Vefra Direct: table not ready (' + e.message + ')'); return { changes: 0, removed: 0, shops: 0 }; }
  const existing = new Map((await d1("SELECT rid, id, h FROM products WHERE id LIKE 'direct:%'")).map(r => [r.id, r]));
  let nextRid = (await d1('SELECT COALESCE(MAX(rid), 0) AS m FROM products'))[0].m + 1;
  const seen = new Set(), readOk = new Set(), stmts = [], updates = []; let changes = 0;
  for (const s of shops) {
    const now = new Date().toISOString();
    try {
      const items = (await readDirect(s)).slice(0, 20000);
      const check = DIRECT.checkFeed(items, s);
      let count = 0;
      for (const it of items) {
        const p = DIRECT.directProduct(it, s);
        if (!p || seen.has(p.id)) continue;
        p.h = createHash('sha1').update(JSON.stringify(p)).digest('hex').slice(0, 12);
        seen.add(p.id); count++;
        const old = existing.get(p.id);
        if (old && old.h === p.h) continue;
        if (changes >= MAX_CHANGES) continue;
        const rid = old ? old.rid : nextRid++;
        if (old) stmts.push(`UPDATE products SET ${COLS.map(c => `${c}=${lit(p[c])}`).join(',')}, updated=${lit(now)} WHERE rid=${rid}`, `DELETE FROM pfts WHERE rowid=${rid}`);
        else stmts.push(`INSERT INTO products (rid,id,${COLS.join(',')},updated) VALUES (${rid},${lit(p.id)},${COLS.map(c => lit(p[c])).join(',')},${lit(now)})`);
        stmts.push(`INSERT INTO pfts (rowid,name,brand,cat) VALUES (${rid},${lit(p.name)},${lit(p.brand)},${lit(p.cat)})`);
        changes++;
      }
      readOk.add(s.id);
      updates.push(`UPDATE direct_shops SET feed_ok=${lit(now)}, feed_count=${count}, feed_error=NULL, feed_fails=0, check_json=${lit(JSON.stringify(check))}, checked=${lit(now)} WHERE id=${lit(s.id)}`);
      log(`Vefra Direct, ${s.name}: ${count} products live from ${items.length} in its file (${check.verdict})`);
    } catch (e) {
      updates.push(`UPDATE direct_shops SET feed_error=${lit(String(e.message).slice(0, 200))}, feed_fails=COALESCE(feed_fails, 0) + 1 WHERE id=${lit(s.id)}`);
      log(`Vefra Direct, ${s.name}: couldn't read its product file (${e.message}); keeping what we had for up to 48 hours`);
    }
  }
  // Take off: items a shop no longer lists, every item of a shop that isn't live any more, and items whose prices are over 48 hours old.
  const liveIds = new Set(shops.map(s => s.id));
  const stale = new Set(shops.filter(s => !readOk.has(s.id) && (!s.feed_ok || Date.now() - Date.parse(s.feed_ok) > STALE_MS)).map(s => s.id));
  const gone = [...existing.values()].filter(r => { const sid = r.id.split(':')[1]; return (readOk.has(sid) && !seen.has(r.id)) || !liveIds.has(sid) || stale.has(sid); });
  gone.forEach(r => stmts.push(`DELETE FROM products WHERE rid=${r.rid}`, `DELETE FROM pfts WHERE rowid=${r.rid}`));
  await run(stmts);
  await run(updates);
  if (shops.length) log(`Vefra Direct: ${changes} products added or updated, ${gone.length} removed, ${shops.length} shops`);
  return { changes, removed: gone.length, shops: shops.length, read: readOk.size };
}

// Waiting applications: re-read the product file about once a day so HQ's verdict stays current.
// Tourist applied on 18 Dec 2026 and its check still said "the link answered 404" on 30 Dec, because the file was
// only checked at apply time or when JP pressed Re-check, so HQ couldn't show whether the shop had fixed its link
// since then (idea 20, approved by JP). This writes only check_json and checked (one row per waiting shop per day). It never
// touches status or products: approving is JP's job, and an application's items never show in search.
const RECHECK_MS = 20 * 3600e3; // the feeds workflow runs hourly in the day, so about once a day
export async function recheckApplications(now = Date.now()) {
  let shops;
  try { shops = await d1("SELECT * FROM direct_shops WHERE status = 'applied'"); } catch { return { checked: 0 }; }
  const due = shops.filter(s => !s.checked || !(now - Date.parse(s.checked) < RECHECK_MS)); // a bad date counts as due
  const updates = [];
  for (const s of due) {
    let check;
    try { check = DIRECT.checkFeed((await readDirect(s)).slice(0, 20000), s); }
    catch (e) { check = DIRECT.checkFeed([], s, { error: String(e.message).slice(0, 160) }); }
    const ts = new Date(now).toISOString();
    check.at = ts;
    updates.push(`UPDATE direct_shops SET check_json=${lit(JSON.stringify(check))}, checked=${lit(ts)} WHERE id=${lit(s.id)} AND status='applied'`);
    log(`Vefra Direct, waiting application ${s.name}: file re-checked (${check.verdict})`);
  }
  if (updates.length) await run(updates);
  return { checked: updates.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e); process.exit(1); });
