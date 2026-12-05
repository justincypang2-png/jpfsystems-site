// Experiment (connector): Box.co.uk's products through its Webgains product feed.
// Why: Box (laptops, PCs, monitors, phones, TVs; next day if ordered by 4pm) lists a constantly updated feed of about 18,000 products on
// Webgains (https://www.webgains.com/public/en/directory/box-affiliate-programme/), and laptop searches found nothing on NoLag on 5 Dec.
// How Webgains feeds work (https://knowledgehub.webgains.com/home/product-feeds-for-publishers and
// https://knowledgehub.webgains.com/home/what-are-the-product-feed-specifications): once a publisher has JOINED a programme, it opens
// "Product Feeds" in its account, picks the programme, chooses CSV and copies the feed's download address. Feeds use the Google
// Shopping columns (id, title, link, image_link, availability, price, shipping, brand, gtin). The copied address holds the account's
// login, so it is a secret: JP saves it as WEBGAINS_BOX_FEED_URL. Until then this returns nothing and says what it needs.
// It reads only the file Box chose to share through Webgains; it never opens Box's website.
import { cleanText, httpsUrl, isAccessory, r2, wordsOf } from './lib.js';

export const NEEDS = 'WEBGAINS_BOX_FEED_URL';
const MAX_BYTES = 40e6; // a feed bigger than this is cut short (18,000 products is usually well under 20 MB)

// A small CSV reader that copes with quoted fields, commas and line breaks inside quotes, and pieces arriving in chunks.
export function csvReader(onRow, sep = ',') {
  let field = '', row = [], quoted = false, pendingQuote = false;
  const endField = () => { row.push(field); field = ''; };
  const endRow = () => { endField(); if (row.length > 1 || row[0] !== '') onRow(row); row = []; };
  return {
    push(text) {
      for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (pendingQuote) { pendingQuote = false; if (c === '"') { field += '"'; continue; } quoted = false; }
        if (quoted) { if (c === '"') pendingQuote = true; else field += c; continue; }
        if (c === '"' && field === '') quoted = true;
        else if (c === sep) endField();
        else if (c === '\n') endRow();
        else if (c !== '\r') field += c;
      }
    },
    end() { if (pendingQuote) { pendingQuote = false; quoted = false; } if (field !== '' || row.length) endRow(); },
  };
}

// Column names vary a little between feeds ("g:price", "Price", "product_name"), so each thing we need has a few accepted names.
const COLS = {
  id: ['id', 'product_id', 'productid', 'sku'],
  title: ['title', 'product_name', 'name'],
  link: ['link', 'deeplink', 'deep_link', 'product_url', 'url'],
  image: ['image_link', 'image_url', 'image'],
  availability: ['availability', 'in_stock', 'stock'],
  price: ['sale_price', 'price', 'search_price'],
  fullPrice: ['price'],
  shipping: ['shipping', 'shipping(country:service:price)', 'shipping(service:price)', 'delivery_cost', 'shipping_cost'],
  brand: ['brand', 'manufacturer'],
  gtin: ['gtin', 'ean'],
};
export function columns(header) {
  const h = header.map(x => String(x).toLowerCase().replace(/^\ufeff/, '').replace(/^g:/, '').trim());
  return Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, names.map(n => h.indexOf(n)).find(i => i >= 0) ?? -1]));
}
// "1,299.00 GBP" -> 1299; anything not in pounds is left out (we can't say what it costs).
export function money(v) {
  const s = String(v || '').trim();
  if (!s) return null;
  if (/[A-Z]{3}/.test(s) && !/GBP/.test(s)) return null;
  const n = Number((s.match(/\d[\d,]*(?:\.\d+)?/) || [''])[0].replace(/,/g, ''));
  return n > 0 ? r2(n) : null;
}
// Google Shopping shipping is "GB::Standard:6.95 GBP" or "standard:6.95 GBP"; take the cheapest price in it. Empty means not stated.
export function shippingCost(v) {
  const parts = String(v || '').split(/[,|]/).map(p => p.trim()).filter(Boolean);
  const prices = parts.map(p => { const m = p.match(/(\d+(?:\.\d+)?)\s*(GBP)?\s*$/); return m ? Number(m[1]) : null; }).filter(n => n != null);
  return prices.length ? r2(Math.min(...prices)) : null;
}
const inStock = v => !/^\s*(out|no|false|0)\b|out[ _]of[ _]stock|discontinued/i.test(String(v || 'in stock'));

// Reads the feed and keeps the cheapest in-stock products whose name has every word of the search.
export async function searchFeed(body, q, limit = 10) {
  const words = wordsOf(q);
  const hits = [];
  let cols = null, rows = 0, bytes = 0, cut = false, skippedNoPrice = 0;
  const reader = csvReader(row => {
    if (!cols) { cols = columns(row); return; }
    rows++;
    const get = k => (cols[k] >= 0 ? row[cols[k]] : '');
    const title = cleanText(get('title'), 160);
    if (!words.length || !words.every(w => title.toLowerCase().includes(w)) || isAccessory(title, words)) return;
    if (!inStock(get('availability'))) return;
    const price = money(get('price')) ?? money(get('fullPrice')), url = httpsUrl(get('link'));
    if (!price || !url) { skippedNoPrice++; return; }
    const ship = shippingCost(get('shipping'));
    hits.push({ name: title, brand: cleanText(get('brand'), 60), gtin: cleanText(get('gtin'), 20), price, ship, total: ship == null ? null : r2(price + ship),
      url, image: httpsUrl(get('image')) });
  });
  const dec = new TextDecoder();
  for await (const chunk of body) {
    bytes += chunk.byteLength;
    reader.push(dec.decode(chunk, { stream: true }));
    if (bytes > MAX_BYTES) { cut = true; break; }
  }
  if (!cut) { reader.push(dec.decode()); reader.end(); }
  hits.sort((a, b) => (a.total ?? a.price) - (b.total ?? b.price));
  return { products: hits.slice(0, limit), matched: hits.length, rows, bytes, cut, skippedNoPrice, columnsOk: !!cols && cols.title >= 0 && cols.price >= 0 && cols.link >= 0 };
}

export default {
  id: 'webgains-box-feed',
  needs: NEEDS,
  async run({ env, q }) {
    const feed = httpsUrl(env[NEEDS]);
    if (!feed) return { ok: false, needs: NEEDS, products: [], error: 'Waiting for the Box feed: JP joins the Box programme on Webgains, copies the CSV feed address from Product Feeds and saves it as WEBGAINS_BOX_FEED_URL.' };
    const r = await fetch(feed);
    if (!r.ok || !r.body) return { ok: false, products: [], error: 'Webgains answered ' + r.status + ' for the Box feed.' };
    const f = await searchFeed(r.body, q);
    if (!f.columnsOk) return { ok: false, products: [], error: 'The Box feed didn’t have the expected columns (title, price, link), so nothing was read.' };
    const best = f.products[0];
    return {
      ok: true, products: f.products,
      summary: { found: f.products.length, matched: f.matched, feedRows: f.rows, feedMB: r2(f.bytes / 1e6), cut: f.cut ? 1 : 0, noPrice: f.skippedNoPrice },
      verdict: f.matched
        ? `Box’s feed (${f.rows.toLocaleString('en-GB')} products) had ${f.matched} in stock matching “${q}”; cheapest £${best.price}` + (best.ship != null ? ` plus £${best.ship} delivery.` : ' (delivery cost not in the feed).')
        : `Box’s feed (${f.rows.toLocaleString('en-GB')} products) had nothing in stock matching “${q}”.`,
    };
  },
};
