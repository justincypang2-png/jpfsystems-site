// Experiment: one product, every shop. Group identical items by barcode (GTIN/EAN) so a search shows one product once,
// with each shop's all-in total and arrival day, instead of the same thing listed twice at different prices.
// Why: price.com.hk's core mechanic (JP's inspiration request, 14 Dec); JP's foundation sprint (26 Dec) put it first.
// A 26 Dec read of tracked_products found 1,776 in-stock rows with a barcode (1,643 distinct), and real cross-shop pairs:
// the Canon PIXMA PRO-200S printer (GTIN 4549292240047) is £367.99 at onlinepaper and £459.95 at permajet — a £91.96
// difference a shopper today would never see, because the two rows rank as two unrelated results.
// How: it runs NoLag Direct's own search (experiments/own-engine.js, unchanged), looks up each result's saved barcode,
// and groups results that share one. It then reads the (few) other in-stock tracked rows with the same barcodes, so a
// shop outside the top results still joins its group. Offers are priced the own engine's way: shop delivery charge and
// arrival day from shop_routes (feeOf and arrival), and the VAT fix for shops whose pages leave VAT out.
// Grouping is BY BARCODE ONLY. Two different products must never be shown as one, so when there is no valid barcode the
// item simply stays ungrouped — no name matching, however similar two names look (sprint rule, 26 Dec). "Valid" is strict:
// the same 26 Dec read found seller codes saved as barcodes ("CLE5026" on PermaJet paper at both shops), which are one
// seller's private names, not global barcodes, so only all-digit GTIN-8/12/13/14 values whose GS1 check digit works count,
// compared as the same barcode whatever their written length (a 13-digit EAN equals its 14-digit form with a leading 0).
// Products sold in several sizes or colours are not grouped: the tracker saves the product's cheapest option, and its
// JSON-LD barcode may belong to a different option than the saved price (same caution as price-history-badges, 14 Dec).
// The feeds' products table has no barcode column yet; once the importer stores one (sprint item 3), feed rows join here.
// It reads only NoLag's own database — nothing outside NoLag is called and it costs nothing.
// Publishing plan (only if JP approves in HQ): live search folds same-barcode results into one card, cheapest-with-delivery
// first, "also at <shop> for £X" underneath — never hiding any shop, never merging without a barcode.
import own, { vatFix } from './own-engine.js';
import { cleanText, r2 } from './lib.js';
import { feeOf, arrival } from '../../engine/direct.mjs';

// A saved barcode as a comparable key, or null. Digits only (a stray space or hyphen is forgiven), GTIN-8/12/13/14 length,
// GS1 check digit must work, and the result is the 14-digit form so "5055150290073" and "05055150290073" are one barcode.
// All-zero or all-same-digit strings (test values some shops publish) are refused.
export function gtinKey(v) {
  const s = String(v || '').replace(/[\s-]/g, '');
  if (!/^\d+$/.test(s) || ![8, 12, 13, 14].includes(s.length)) return null;
  if (/^(\d)\1*$/.test(s)) return null;
  const d = s.padStart(14, '0').split('').map(Number);
  const sum = d.slice(0, 13).reduce((a, n, i) => a + n * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === d[13] ? d.join('') : null;
}

// UK date and decimal hour for arrival(), same shape as the own engine's londonNow. Takes a Date (tests pass a fixed one).
const londonNow = (d = new Date()) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, h: +p.hour + +p.minute / 60 }; };

// One offer from a tracked row joined to its shop, priced the own engine's way. Pure, so it can be tested on its own.
export function offerOf(row, at) {
  const k = vatFix(row.shop, row.price), price = row.price > 0 ? r2(row.price * k) : row.price;
  if (!(price > 0)) return null;
  const fee = feeOf(row.fee, price);
  const now = londonNow(at);
  const a = row.delivery === 'next_day' || row.delivery === 'same_day' ? arrival(row.delivery, row.cutoff || '12:00', '1,2,3,4,5', now) : null;
  const day = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  return { shop: cleanText(row.shop_name, 60), shopId: row.shop, name: cleanText(row.name, 140), price,
    total: r2(price + (fee ?? 0)), feeKnown: fee != null, arrives: a ? a.date : null,
    arrivesLabel: a ? (row.cutoff ? '' : 'probably ') + day(a.date) : 'Delivery time not known', url: row.url, vatAdded: k !== 1 };
}

// Groups from the search's results plus the extra same-barcode rows. keyed: Map of "shop|url" -> { gtin, variants } for the
// search's results; extras: offers (offerOf) each with its gtin key. Only barcodes group; one-offer groups are counted, not shown.
export function buildGroups(items, keyed, extras) {
  const groups = new Map();
  const put = (key, offer, from) => { let g = groups.get(key); if (!g) groups.set(key, g = { gtin: key, offers: [] });
    if (!g.offers.some(o => o.shopId === offer.shopId && o.url === offer.url)) g.offers.push({ ...offer, from }); };
  let withBarcode = 0;
  for (const i of items) {
    const t = keyed.get(i.shopId + '|' + i.url); if (!t) continue;
    const key = (Number(t.variants) || 1) <= 1 ? gtinKey(t.gtin) : null;
    if (key) { withBarcode++; put(key, i, 'result'); }
  }
  for (const e of extras) if (e && e.key) put(e.key, e.offer, 'tracked');
  const all = [...groups.values()].map(g => ({ ...g, offers: g.offers.sort((a, b) => a.total - b.total) }));
  const shown = all.filter(g => g.offers.length > 1)
    .map(g => ({ ...g, saving: r2(g.offers[g.offers.length - 1].total - g.offers[0].total) }))
    .sort((a, b) => b.saving - a.saving);
  return { withBarcode, groups: all.length, shown };
}

// Probe searches where same-barcode pairs are known to exist (26 Dec read: every current cross-shop pair is a photo-printing
// product at permajet and onlinepaper, e.g. the PIXMA PRO-200S above, the £46.96 Canvas Stapling Gun, the PermaAIR anti-dust
// spray), so trials show the grouping working even while everyday searches rarely share barcodes yet. Picked by the hour,
// the next tried when one finds nothing, same shape as price-history-badges' probes (17 Dec).
export const PROBES = ['inkjet printer', 'canvas stapling gun', 'anti-dust spray', 'swatchbook', 'varnishing kit', 'scanner cover'];
export const probeOrder = hour => [0, 1, 2].map(i => PROBES[(hour + i) % PROBES.length]);

const groupLine = g => { const b = g.offers[0], w = g.offers[g.offers.length - 1];
  return `${b.name} — ${g.offers.length} shops: ${g.offers.map(o => `${o.shop} £${o.total.toFixed(2)}${o.feeKnown ? '' : ' plus delivery'}${o.arrives ? ', ' + o.arrivesLabel : ''}`).join('; ')}${g.saving >= 0.01 ? ` (£${g.saving.toFixed(2)} apart${w.feeKnown && b.feeKnown ? ', delivery counted' : ''})` : ''}`; };

// One search, grouped. Returns { res, grouped } ; grouped is null when the search itself failed.
async function groupedSearch(env, q, now) {
  const res = await own.run({ env, q });
  if (!res.ok || !Array.isArray(res.items)) return { res, grouped: null };
  const items = res.items.slice(0, 15);
  if (!items.length) return { res, grouped: { withBarcode: 0, groups: 0, shown: [] } };
  // The results' saved barcodes: one read by shop (indexed) and link, as price-history-badges does.
  const shops = [...new Set(items.map(i => i.shopId))], urls = items.map(i => i.url);
  const rows = (await env.DB.prepare('SELECT shop, url, gtin, variants FROM tracked_products WHERE shop IN (SELECT value FROM json_each(?)) AND url IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(shops), JSON.stringify(urls)).all()).results || [];
  const keyed = new Map(rows.map(r => [r.shop + '|' + r.url, r]));
  // Other in-stock rows sharing those barcodes, from any shop the tracker read in the last 14 days. The "gtin != ''" term
  // lets the partial index idx_tracked_gtin (schema.sql, 26 Dec) answer this from its ~2,000 barcode rows instead of a scan
  // of all ~190,000 (measured 26 Dec: the unindexed read cost ~195,000 rows, too many for an hourly trial).
  const keys = [...new Set(items.map(i => { const t = keyed.get(i.shopId + '|' + i.url);
    return t && (Number(t.variants) || 1) <= 1 ? gtinKey(t.gtin) : null; }).filter(Boolean))];
  let extras = [];
  if (keys.length) {
    const seen = new Date(Date.now() - 14 * 864e5).toISOString();
    const cand = (await env.DB.prepare(`SELECT t.shop, t.name, t.price, t.url, t.gtin, t.variants, s.name AS shop_name, s.delivery, s.cutoff, s.fee
        FROM tracked_products t JOIN shop_routes s ON s.id = t.shop
        WHERE t.gtin != '' AND t.stock = 'in' AND t.last_seen >= ? AND COALESCE(s.hidden, 0) = 0 LIMIT 2000`).bind(seen).all()).results || [];
    const want = new Set(keys);
    extras = cand.filter(r => (Number(r.variants) || 1) <= 1).map(r => ({ key: gtinKey(r.gtin), offer: offerOf(r, now) }))
      .filter(e => e.key && want.has(e.key) && e.offer);
  }
  return { res, grouped: buildGroups(items, keyed, extras) };
}

export default {
  id: 'same-product-grouping',
  async run({ env, q, probe, now }) {
    const m = await groupedSearch(env, q, now);
    if (!m.grouped) return { ...m.res, verdict: m.res.error || m.res.verdict };
    const g = m.grouped;
    // The probe: a search where same-barcode pairs are known, so the trial shows grouping even when the hour's everyday
    // search has none. A probe failing must never fail the trial.
    const self = String(q || '').toLowerCase().trim();
    const list = (probe !== undefined ? (Array.isArray(probe) ? probe : [probe]) : probeOrder(new Date().getUTCHours())).filter(x => x && x !== self);
    let p = null; const skipped = [];
    for (const pq of list) {
      try { const c = await groupedSearch(env, pq, now);
        if (c.grouped) p = { q: pq, ...c.grouped };
      } catch { p = null; }
      if (p && p.shown.length) break;
      if (p) skipped.push(pq);
    }
    const probeLine = !p ? '' : p.shown.length
      ? ` Probe "${p.q}": ${p.shown.length} group${p.shown.length === 1 ? '' : 's'} of the same product at several shops. Best: ${groupLine(p.shown[0])}.`
      : ` Probe "${p.q}": no same-barcode group right now.`;
    const items = g.shown.flatMap(x => x.offers.map(o => ({ ...o, gtin: x.gtin })));
    const main = g.shown.length
      ? `${g.shown.length} of the results are the same product at several shops; a shopper comparing them saves up to £${g.shown[0].saving.toFixed(2)}. Best: ${groupLine(g.shown[0])}.`
      : g.withBarcode
        ? `${g.withBarcode} of ${m.res.items?.length || 0} results carry a valid barcode, but no other tracked shop sells those exact products right now, so nothing groups.`
        : `None of the results carries a valid barcode yet (most shops' pages don't publish one, and seller codes like "CLE5026" don't count), so nothing can be grouped honestly.`;
    return { ok: true, items,
      summary: { found: m.res.items?.length || 0, withBarcode: g.withBarcode, groups: g.shown.length,
        biggestSaving: g.shown.length ? g.shown[0].saving : null,
        probe: p ? p.q : null, probeGroups: p ? p.shown.length : 0, probeBest: p && p.shown.length ? cleanText(groupLine(p.shown[0]), 300) : '', probeSkipped: skipped.join(', ') },
      verdict: main + probeLine };
  },
};
