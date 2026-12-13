// Experiment (connector): Webgains product feeds for the UK shops whose Webgains listing says they have one: Box.co.uk, Appliances Direct
// and Chemist4U (all next-day). Started as Box only; widened on 8 Dec because shop_routes lists 6 shops on Webgains and these 3 have a feed.
// Box (laptops, PCs, phones, TVs; about 18,000 products): https://www.webgains.com/public/en/directory/box-affiliate-programme/
// Appliances Direct (datafeed yes): https://www.webgains.com/public/en/directory/appliances-direct-affiliate-programme/
// Chemist 4 U (datafeed yes, about 3,284 products): https://webgains.com/public/en/directory/chemist-4-u-affiliate-programme
// ValueLights (lighting, next day; added 8 Dec after the source finder found its listing says "daily datafeed", about 1,800 products,
// comparison shopping only if the brand permits): https://www.webgains.com/public/en/directory/value-lights-affiliate-programme
// Anglia Tool Centre (tools, next working day before 5pm; added 13 Dec): its own affiliate page says the scheme runs on Webgains
// (programid 2128) with a regularly updated product feed: https://www.angliatoolcentre.co.uk/affiliate-scheme-pgid6.html
// Lyco (lighting and electrical, next day; added 13 Dec): Webgains directory lists a datafeed of about 3,900 products:
// https://webgains.com/public/en/directory/lyco-affiliate-programme (both as recorded by the source finder in shop_routes).
// How Webgains feeds work (https://knowledgehub.webgains.com/home/product-feeds-for-publishers and
// https://knowledgehub.webgains.com/home/what-are-the-product-feed-specifications): once a publisher has JOINED a programme, it opens
// "Product Feeds" in its account, picks the programme, chooses CSV and copies the feed's download address. Feeds use the Google
// Shopping columns (id, title, link, image_link, availability, price, shipping, brand, gtin). The copied address holds the account's
// login, so it is a secret JP saves himself, one per shop (FEEDS below). Shops without a saved address are skipped; with none at all
// this returns nothing and says what it needs. It reads only the files the shops chose to share through Webgains, never their websites.
import { cleanText, httpsUrl, isAccessory, r2, wordsOf } from './lib.js';

export const FEEDS = [
  { shop: 'box', name: 'Box', key: 'WEBGAINS_BOX_FEED_URL' },
  { shop: 'appliancesdirect', name: 'Appliances Direct', key: 'WEBGAINS_APPLIANCESDIRECT_FEED_URL' },
  { shop: 'chemist4u', name: 'Chemist4U', key: 'WEBGAINS_CHEMIST4U_FEED_URL' },
  { shop: 'valuelights', name: 'ValueLights', key: 'WEBGAINS_VALUELIGHTS_FEED_URL' },
  { shop: 'angliatoolcentre', name: 'Anglia Tool Centre', key: 'WEBGAINS_ANGLIATOOLCENTRE_FEED_URL' },
  { shop: 'lyco', name: 'Lyco', key: 'WEBGAINS_LYCO_FEED_URL' },
];
export const SHOP_NAMES = FEEDS.map(f => f.name).join(', ').replace(/, ([^,]*)$/, ' or $1');
export const NEEDS = FEEDS.map(f => f.key);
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

// Reads one shop's feed; never throws, so one broken feed doesn't stop the others.
async function readShop(feed, url, q) {
  try {
    const r = await fetch(url);
    if (!r.ok || !r.body) return { ...feed, ok: false, error: `Webgains answered ${r.status} for the ${feed.name} feed.` };
    const f = await searchFeed(r.body, q);
    if (!f.columnsOk) return { ...feed, ok: false, error: `The ${feed.name} feed didn’t have the expected columns (title, price, link), so nothing was read.` };
    return { ...feed, ok: true, ...f, products: f.products.map(p => ({ ...p, shop: feed.name })) };
  } catch (e) { return { ...feed, ok: false, error: `The ${feed.name} feed couldn’t be read (${cleanText(String(e?.message || e), 80)}).` }; }
}

export default {
  id: 'webgains-box-feed',
  needs: NEEDS,
  async run({ env, q }) {
    const ready = FEEDS.map(f => ({ f, url: httpsUrl(env[f.key]) })).filter(x => x.url);
    if (!ready.length) return { ok: false, needs: NEEDS.join(' or '), products: [], error: 'Waiting for a Webgains feed: JP joins the ' + SHOP_NAMES + ' programme on Webgains, copies its CSV feed address from Product Feeds and saves it as ' + NEEDS.join(', ') + '.' };
    const shops = await Promise.all(ready.map(x => readShop(x.f, x.url, q)));
    const good = shops.filter(s => s.ok);
    if (!good.length) return { ok: false, products: [], error: shops.map(s => s.error).join(' ') };
    const products = good.flatMap(s => s.products).sort((a, b) => (a.total ?? a.price) - (b.total ?? b.price)).slice(0, 10);
    const best = products[0], matched = good.reduce((n, s) => n + s.matched, 0), rows = good.reduce((n, s) => n + s.rows, 0);
    const each = good.map(s => `${s.name} ${s.matched}`).join(', ');
    return {
      ok: true, products,
      summary: { found: products.length, matched, feeds: good.length, feedsFailed: shops.length - good.length, feedRows: rows,
        feedMB: r2(good.reduce((n, s) => n + s.bytes, 0) / 1e6), cut: good.some(s => s.cut) ? 1 : 0, noPrice: good.reduce((n, s) => n + s.skippedNoPrice, 0) },
      verdict: (matched
        ? `${good.length} Webgains feed${good.length > 1 ? 's' : ''} (${rows.toLocaleString('en-GB')} products) had ${matched} in stock matching “${q}” (${each}); cheapest £${best.price} at ${best.shop}` + (best.ship != null ? ` plus £${best.ship} delivery.` : ' (delivery cost not in the feed).')
        : `${good.length} Webgains feed${good.length > 1 ? 's' : ''} (${rows.toLocaleString('en-GB')} products) had nothing in stock matching “${q}”.`)
        + (shops.length > good.length ? ' ' + shops.filter(s => !s.ok).map(s => s.error).join(' ') : ''),
    };
  },
};
