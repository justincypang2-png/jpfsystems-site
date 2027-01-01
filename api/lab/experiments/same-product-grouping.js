// Experiment: one product, every shop. Group identical items by barcode (GTIN/EAN) so a search shows one product once,
// with each shop's all-in total and arrival day, instead of the same thing listed twice at different prices.
// Why: price.com.hk's core mechanic (JP's inspiration request, 14 Dec); JP's foundation sprint (26 Dec) put it first.
// A 26 Dec read of tracked_products found 1,776 in-stock rows with a barcode (1,643 distinct), and real cross-shop pairs:
// the Canon PIXMA PRO-200S printer (GTIN 4549292240047) is £367.99 at onlinepaper and £459.95 at permajet — a £91.96
// difference a shopper today would never see, because the two rows rank as two unrelated results.
// How: it runs Vefra Direct's own search (experiments/own-engine.js, unchanged), looks up each result's saved barcode,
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
// Feed rows (products) join groups the same way: the importer stores each feed's barcode since 26 Dec (sprint item 3), so
// rows sharing a result's barcode are read through the partial index idx_products_barcode and shown as offers too. Since
// 27 Dec (06:50 sprint run) feed rows matching the search itself also SEED groups: every everyday trial through 06:17 that
// day showed withBarcode 0 (groups could only start from a Vefra Direct result, and tracked pages rarely publish barcodes),
// while the feeds index held 24,886 barcode rows (27 Dec read of products) that could never start one. The same FTS index
// the live /search uses (pfts) finds the query's feed rows; only GS1-valid barcodes seed, by barcode only, as everywhere. Their
// delivery charge is the feed's own text, worked out per item by feeOf, and their arrival only a "probably" from the feed's
// speed word — never a promised date, because a feed is the shop's claim, not a checked cut-off.
// eBay rows join by barcode too (26 Dec, item 1's third leg): the Browse API's gtin search — the official API, the same
// keys as the live engine — returns UK listings the seller filed under exactly that GTIN, so eBay's catalogue keys the
// match, never a title. Only new, GB, GBP, fixed-price listings with a stated postage price count (ebayGroupOffer), at
// most 2 barcodes asked for the hour's search and 1 per probe, 3 cheapest listings each: a trial costs at most ~5 of the
// 5,000 daily eBay calls, and a failed call adds nothing rather than failing the trial.
// Beyond those capped official eBay calls, it reads only Vefra's own database.
// Publishing plan (only if JP approves in HQ): live search folds same-barcode results into one card, cheapest-with-delivery
// first, "also at <shop> for £X" underneath — never hiding any shop, never merging without a barcode.
import own, { vatFix } from './own-engine.js';
import { cleanText, r2, ebayGtinSearch, ebayOffer } from './lib.js';
import { feeOf, arrival } from '../../engine/direct.mjs';

// A saved barcode as a comparable key, or null. Digits only (a stray space or hyphen is forgiven), GTIN-8/12/13/14 length,
// GS1 check digit must work, and the result is the 14-digit form so "5055150290073" and "05055150290073" are one barcode.
// All-zero or all-same-digit strings (test values some shops publish) are refused. So are placeholders a feed writes
// where it has no real EAN (29 Dec 2026): 23,106 of the 86,933 feed barcodes that morning were "012345678912" — GS1's
// own sample number, whose check digit works — shared by thousands of different products (a £37 DECT charger and a £113
// Mitel phone among them), and the test shop's "0000000000024". A number thousands of products share identifies none of
// them, so grouping by it would show different products as one; it also made the same-barcode feed read below fetch all
// 23,106 rows at once, which cut off every trial from 07:17 to 08:17 that day. Leading zeros stripped, a barcode that
// starts "123456789" (the GS1 sample) or keeps under 6 significant digits (no real GS1 prefix is that short) is refused,
// the same rule as the importer's gtinOf (engine/direct.mjs), which stops storing them from the next full import.
export function gtinKey(v) {
  const s = String(v || '').replace(/[\s-]/g, '');
  if (!/^\d+$/.test(s) || ![8, 12, 13, 14].includes(s.length)) return null;
  if (/^(\d)\1*$/.test(s)) return null;
  const sig = s.replace(/^0+/, '');
  if (sig.length < 6 || sig.startsWith('123456789')) return null;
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

// The arrival day as shoppers read it ("Tue 29 Dec"), shared by the eBay offer below (offerOf keeps its own copy).
const dayOf = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

// One offer from an eBay listing found by barcode (the Browse API gtin search, 26 Dec: item 1's third leg). eBay's own
// catalogue says which GTIN a listing is filed under, so only that keys the group — never the title. Only new (conditionId
// 1000, checked again here although the API filter already asks), GB-located, GBP listings with a stated postage price
// count, because the group claims "the same product, all-in": a used or imported listing is a different offer, and one
// without postage has no honest total. The day is eBay's own delivery estimate, labelled as such.
export function ebayGroupOffer(it) {
  if (String(it?.conditionId || '') !== '1000') return null;
  const o = ebayOffer(it);
  if (!o || o.from !== 'GB') return null;
  const seller = cleanText(it.seller?.username || '', 40);
  return { shop: 'eBay' + (seller ? ' (' + seller + ')' : ''), shopId: 'ebay:' + (seller || cleanText(it.itemId, 40)),
    name: cleanText(o.name, 140), price: o.price, total: r2(o.price + o.ship), feeKnown: true,
    arrives: o.arrive, arrivesLabel: o.arrive ? 'eBay estimates ' + dayOf(o.arrive) : 'Delivery time not known',
    url: o.url, vatAdded: false };
}

// The search as an FTS5 match over the feeds index (pfts): the live engine's word-cleaning, without its synonym list —
// feed rows only seed groups, so a missed synonym costs nothing shown, while a copy of the live list here would drift.
export const ftsMatch = q => {
  const words = String(q || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(w => w.length > 1).slice(0, 6);
  return words.length ? words.map(w => `"${w}"*`).join(' AND ') : null;
};

// The raw forms a feed may have saved for a 14-digit key: barcodes are stored as the feed wrote them (8/12/13/14 digits),
// so "05055150290073" must also match rows saved as "5055150290073". Only lengths whose missing lead is all zeros qualify.
export const rawForms = key => [8, 12, 13, 14].filter(L => /^0*$/.test(key.slice(0, 14 - L))).map(L => key.slice(14 - L));

// One offer from a feeds row (products). The delivery charge is the feed's text ("£2.99 delivery", "Free delivery", "Free
// over £30"), worked out per item by feeOf exactly as the live engine does; when it can't be, the total is the item price
// and the line says "plus delivery". Arrival is only the feed's speed word, so the label says "probably" — a feed is the
// shop's claim, not a checked cut-off, and promising a date from it would be invented certainty.
export function feedOfferOf(r) {
  const price = r.price > 0 ? r2(r.price) : 0;
  if (!(price > 0)) return null;
  const fee = feeOf(r.dfee, price);
  return { shop: cleanText(r.shop, 60), shopId: 'feed:' + cleanText(r.shop, 60), name: cleanText(r.name, 140), price,
    total: r2(price + (fee ?? 0)), feeKnown: fee != null, arrives: null,
    arrivesLabel: r.speed === 'today' ? 'probably today' : r.speed === 'tomorrow' ? 'probably tomorrow' : 'Delivery time not known',
    url: r.url, vatAdded: false };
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
  for (const e of extras) if (e && e.key) put(e.key, e.offer, e.from || 'tracked');
  // A shop that puts one barcode on two or more of its own pages has told us nothing about which product it is (29 Dec,
  // 10:35 R&D run). That morning's read of tracked_products found 52 barcodes that furniture123 uses on 2 to 4 pages
  // each: "Curved Sage Green Velvet Adjustable Swivel Bar Stool" at £129.97 and "Set of 4 ..." at £519.88 share
  // 5056793140220, and one barcode (5056793167081) sits on both a wall-mounted TV stand and a bedside table. The feeds
  // held 32 such pairs, all IT-Supplies (UK): some are true duplicates, others plainly not ("Digitus Flat telephone
  // installation cable" £37.46 and a Mercodan cable £58.48 share 4016032329879; ATEN KE8900SR-AX-E £669.10 and KE8900SR
  // £898.06 share 4719264647550). Grouping them would show a single stool and a set of four as one product with a
  // "£389.91 saving". We can't tell the true duplicates from the mistakes, so that shop's offers under that barcode are
  // left out (counted as shopReused) — one product shown once is the point, two shown as one is the harm. eBay sellers
  // are not judged this way: each seller is its own shopId and eBay's catalogue keys the barcode, with its own two rules below.
  let shopReused = 0;
  for (const g of groups.values()) {
    const urls = new Map();
    for (const o of g.offers) if (o.from !== 'ebay') urls.set(o.shopId, (urls.get(o.shopId) || new Set()).add(o.url));
    const reused = new Set([...urls].filter(([, u]) => u.size > 1).map(([id]) => id));
    if (reused.size) { const before = g.offers.length; g.offers = g.offers.filter(o => o.from === 'ebay' || !reused.has(o.shopId)); shopReused += before - g.offers.length; }
  }
  // The two drop rules are counted apart (28 Dec: the 00:17 "yoga mat" trial said it left a listing out because it
  // "named a different model ... or cost over 3 times ... the shop price" — one listing, two possible reasons, and the
  // verdict couldn't say which rule fired, so a human reading it couldn't judge whether the right rule did the work).
  let ebayMisfiled = 0, ebayOddPriced = 0;
  // Each dropped listing is named with its reason (added 29 Dec: the 06:17 "air fryer" trial dropped all 3 of its eBay
  // offers as misfiled, and the verdict could only say how many — nobody reading it could judge whether the rule had
  // caught real misfilings or thrown away genuine offers, which is the one question that decides if the rule is right).
  const dropped = [];
  const all = [...groups.values()].map(g => { const named = dropMisfiled(g.offers); ebayMisfiled += g.offers.length - named.length;
    const kept = dropOddPrice(named); ebayOddPriced += named.length - kept.length;
    if (named.length < g.offers.length) {
      const shopNames = g.offers.filter(o => o.from !== 'ebay').map(o => o.name).filter(Boolean);
      const allowed = new Set(shopNames.flatMap(n => [...modelWordsOf(n)]));
      for (const o of g.offers) if (!named.includes(o)) {
        const extra = [...[...modelWordsOf(o.name)].filter(w => !allowed.has(w)), ...extraSizes(o.name, shopNames)];
        dropped.push(`"${o.name}" says "${extra.join('", "')}" but the shop says "${shopNames[0] || ''}"`);
      }
    }
    if (kept.length < named.length) {
      const totals = g.offers.filter(o => o.from !== 'ebay' && o.total > 0).map(o => o.total);
      const lo = Math.min(...totals), hi = Math.max(...totals);
      for (const o of named) if (!kept.includes(o)) dropped.push(`"${o.name}" at £${o.total.toFixed(2)} against the shops' £${lo.toFixed(2)}${hi > lo ? `–£${hi.toFixed(2)}` : ''}`);
    }
    const one = oneListingPerSeller(kept.sort((a, b) => a.total - b.total));
    return { ...g, offers: [...one], repeats: one.repeats }; });
  const shown = all.filter(g => g.offers.length > 1)
    .map(g => ({ ...g, saving: r2(g.offers[g.offers.length - 1].total - g.offers[0].total) }))
    .sort((a, b) => b.saving - a.saving);
  const sellerRepeats = all.reduce((n, g) => n + (g.repeats || 0), 0);
  return { withBarcode, groups: all.length, shown, shopReused, ebayDropped: ebayMisfiled + ebayOddPriced, ebayMisfiled, ebayOddPriced, dropped, sellerRepeats };
}

// One eBay seller's repeat listings count once (added 29 Dec, 19:36 R&D run). The 19:17 "paint" trial headlined
// "BLACK+DECKER HVLP200-GB ... — 4 shops: eBay (friends20041) £46.01; eBay (akshatc15) £46.01; eBay (friends20041)
// £48.09; IT-Supplies (UK) £56.99": friends20041 appears twice, so the shopper really has 3 sellers, and the dearer
// listing of the same seller is no choice at all. Only the cheapest listing per eBay seller stays (offers arrive sorted
// cheapest first); a group left with one seller is then not shown. Shops are untouched here: a shop with two pages under
// one barcode is already left out above (shopReused). Returns the kept offers with .repeats = how many were folded.
export function oneListingPerSeller(offers) {
  const seen = new Set(), out = [];
  for (const o of offers) { const k = o.from === 'ebay' ? o.shopId : null;
    if (k && seen.has(k)) continue; if (k) seen.add(k); out.push(o); }
  return Object.assign(out, { repeats: offers.length - out.length });
}

// eBay listings that name a different model line are left out of the group (added 27 Dec, 12:35 R&D run). The 12:17
// trial on 27 Dec (probe "sandisk extreme pro") grouped barcode 619659155414 as the EXTREME PRO 32GB at Online Paper and
// the IT-Supplies feed, but its cheapest offer was an eBay listing titled "Genuine SanDisk Ultra 32GB microSDHC…" at
// £20.15, and that one listing made the group's whole "£21.06 apart". Ultra is a cheaper, slower card than Extreme Pro,
// so a shopper shown that gap would be comparing two different products. eBay titles are seller-written, while shop
// pages and shop feeds are the shop's own word, so when a shop names the product and an eBay title adds a model word
// (Ultra, Pro, Max, Series...) the shop name lacks, that eBay offer goes; the shop offers stay and a shop-vs-shop clash
// is still only flagged for a human. A title missing a model word is not a contradiction (sellers shorten titles), so it stays.
const modelWordsOf = n => new Set(wordsOf(nameKey(n)).filter(w => MODEL_WORD.has(w)));
// Wrong or several sizes (added 29 Dec, 13:35 R&D run). The 13:17 trial on 29 Dec (probe "sandisk ultra") kept an eBay
// listing titled "SanDisk Ultra USB 32GB 64GB 128GB 256GB 3.0 Flash Pen Drive Memory Stick Backup" in the group for the
// 64 GB drive (IT-Supplies, Online Paper): one listing selling four sizes, where the price eBay hands back is for
// whichever size the seller set as the default, so it may be the 32 GB price set against a 64 GB drive. The trial only
// flagged it ("one of them filed it wrong") because the size rule judged names, not membership. So when the shops name
// a size, an eBay title naming any size they don't (a different one, or several at once) leaves the group too; a title
// naming no size stays (sellers shorten titles), as with model words.
const extraSizes = (title, shopNames) => { const sizes = new Set(shopNames.flatMap(n => [...sizesOf(n)]));
  return sizes.size ? [...sizesOf(title)].filter(t => !sizes.has(t)) : []; };
export function dropMisfiled(offers) {
  const shopNames = offers.filter(o => o.from !== 'ebay').map(o => o.name).filter(Boolean);
  if (!shopNames.length) return offers;
  const allowed = new Set(shopNames.flatMap(n => [...modelWordsOf(n)]));
  return offers.filter(o => o.from !== 'ebay' || ([...modelWordsOf(o.name)].every(w => allowed.has(w)) && !extraSizes(o.name, shopNames).length));
}

// eBay listings priced far from every shop's price for the same barcode are left out too (added 27 Dec, 22:35 R&D run).
// The 22:17 "usb c cable" trial that day grouped a Cables Direct USB2-102 2 m cable as £6.95 at IT-Supplies (UK) and
// £52.70 from an eBay seller, and headlined "a shopper comparing them saves up to £45.75". Nobody pays £52.70 for a £7
// cable: a listing 7 times the shop price is a pack, a bundle or a mistake filed under the barcode, so the "saving" was
// invented by one odd listing. An eBay total more than 3 times the dearest shop's, or under a third of the cheapest
// shop's, goes; shop offers are never dropped (they are the shop's own word), and with no shop offer nothing is judged.
export const ODD_PRICE = 3;
export function dropOddPrice(offers) {
  const shop = offers.filter(o => o.from !== 'ebay' && o.total > 0).map(o => o.total);
  if (!shop.length) return offers;
  const lo = Math.min(...shop) / ODD_PRICE, hi = Math.max(...shop) * ODD_PRICE;
  return offers.filter(o => o.from !== 'ebay' || !(o.total > 0) || (o.total >= lo && o.total <= hi));
}

// Probe searches where same-barcode pairs are known to exist (26 Dec read: every current cross-shop pair is a photo-printing
// product at permajet and onlinepaper, e.g. the PIXMA PRO-200S above, the £46.96 Canvas Stapling Gun, the PermaAIR anti-dust
// spray), so trials show the grouping working even while everyday searches rarely share barcodes yet. Three are tried
// a trial, the next when one finds nothing, same shape as price-history-badges' probes (17 Dec). The starting probe
// rotates by 3-hour block, not by the hour of day (changed 29 Dec, 04:50 sprint run): the lab's grouping trials had
// settled on hours that are 1 or 4 mod 6 (01:17, 04:17, 10:17, 13:17, 16:17, 19:17, 22:17 on 28-29 Dec), so the
// hour-keyed window always began at "imageprograf" or "swatchbook", both always group, and the two SanDisk probes —
// the only tracked+feed pairs, and the probes that exercise the eBay leg — never ran after 07:00 on 28 Dec. A block
// counter steps the window one probe forward every 3 hours whatever hours the trials land on, so every probe leads
// within 18 hours.
// "inkjet printer" replaced by "imageprograf" (13:35 R&D run, 26 Dec): at the 12:17 trial "inkjet printer" found no group
// (its top 15 Vefra Direct results missed the paired Canons), while the biggest real gaps are two imagePROGRAF printers, the
// PRO-1100 (£1,083.95 at Online Paper, £879.98 at PermaJet) and the PRO-310 (£694.99 / £559.99), the only 4 in-stock rows
// with that word. The other probes only ever showed £1.00 gaps (same price, different delivery), which undersold the idea.
// "sandisk extreme pro" and "sandisk ultra" added 27 Dec (04:50 sprint run): the first full Awin import that stored barcodes
// (03:54 that morning) created the first real tracked+feed pairs — a 27 Dec read found 10 SanDisk cards and drives at
// Online Paper (tracked, with GS1-valid UPCs) also in the IT-Supplies (UK) feed under the same barcode, e.g. the Extreme Pro
// 32GB MicroSDHC at £26.40 tracked vs £41.21 in the feed (£14.81 apart) and the Ultra 64GB drive £14.69 vs £19.97. The old
// probes could only ever show tracked+tracked groups (both shops PermaJet/Online Paper, mostly £1.00 apart), so trials never
// exercised the feed leg; these two do, with honest gaps. They replace "canvas stapling gun" and "scanner cover", the two
// that had shown the least (same-price £1.00-delivery gaps only).
export const PROBES = ['sandisk extreme pro', 'imageprograf', 'sandisk ultra', 'anti-dust spray', 'swatchbook', 'varnishing kit'];
export const probeOrder = n => [0, 1, 2].map(i => PROBES[(n + i) % PROBES.length]);
export const probeBlock = (t = Date.now()) => Math.floor(t / 108e5); // steps once every 3 hours, whatever the hour of day

// The group's headline name comes from a shop Vefra reads (a tracked page or the shop's own feed), never from an eBay
// listing while a shop offer exists: eBay titles are seller-written. The first full three-leg group (06:17 trial, 27 Dec,
// probe "sandisk extreme pro") was headlined "Genuine SanDisk Ultra 32GB microSDHC…" by its cheapest offer, an eBay
// listing filed under GTIN 619659155414 — the barcode Online Paper (tracked) and the IT-Supplies feed both sell as the
// EXTREME PRO 32GB. Every shown group starts from a tracked result or a feed seed — both shop sources — so a shop name
// exists unless eBay alone remains after dedup, and then the fallback below still names the group rather than nothing.
// A headline cut off mid-word is finished by the group's own evidence (31 Dec 2026, 18:50 sprint run). The 07:18 "phone
// charger" trial that day headlined its best group "Belkin WCA008MY1MWH-B5 mobile device charger Mobile phone. Tablet
// Whit — 3 shops": the IT-Supplies feed cuts names at ~69-71 characters (26 Dec import note), the importer's trim only
// acts when the row's OWN description continues the fragment, and this row's didn't — yet the group's eBay titles name
// the colour "White" in full. Same rule as the importer's, with the group's other offers as the evidence: when the
// headline is 60+ characters and its last word is letters that another offer's name continues (a longer word starting
// with it) while NO offer uses that word whole, the fragment is dropped and an ellipsis says the name goes on. A name
// whose last word any offer repeats whole ("pack", "set", a real colour) is left exactly as it is, and nothing but the
// shown name changes — grouping, clash checks and drops all still read the stored names.
export function uncutName(name, others) {
  const n = String(name || '').trim();
  if (n.length < 60) return name;
  const last = (n.match(/([A-Za-z]+)$/) || [])[1];
  if (!last || MODEL_WORD.has(last.toLowerCase()) || PAPER_SIZE.test(last.toLowerCase())) return name;
  const words = others.flatMap(o => String(o || '').split(/[^A-Za-z0-9]+/)).filter(Boolean).map(w => w.toLowerCase());
  const frag = last.toLowerCase();
  if (words.includes(frag)) return name; // some offer uses the word whole, so it is a real word, not a fragment
  if (!words.some(w => w.length > frag.length && w.startsWith(frag))) return name; // no evidence it continues
  return n.slice(0, n.length - last.length).trim() + '…';
}
// A brand said twice is said once (1 Jan 2027, 01:35 R&D run). The 01:17 "paint" trial on 1 Jan headlined its best group
// "Black & Decker BLACK+DECKER HVLP200-GB 400W HANDHELD PAINT SPRAYER — 3 shops": the IT-Supplies feed puts its brand
// column in front of a name that already starts with the brand, written another way. When the first one to three words
// and the words straight after them are the same letters once case, spaces and symbols are dropped (at least 4 letters,
// and something must follow), the first spelling goes and the name's own stays. Only the shown name changes.
const letters = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
export function oneBrand(name) {
  const words = String(name || '').trim().split(/\s+/);
  if (!/^[A-Za-z]/.test(words[0] || '')) return name;
  for (let k = 1; k <= 3; k++) for (let m = 1; m <= 3; m++) {
    if (words.length <= k + m) continue;
    const a = letters(words.slice(0, k).join('')), b = letters(words.slice(k, k + m).join(''));
    if (a.length >= 4 && a === b) return words.slice(k).join(' ');
  }
  return name;
}
const headBase = g => g.offers.find(o => o.from !== 'ebay') || g.offers[0];
export const headlineOf = g => { const base = headBase(g);
  return oneBrand(uncutName(base.name, g.offers.filter(o => o !== base).map(o => o.name))); };
// Every distinct name the group's offers use, headline first. More than one means the sources disagree about what this
// barcode is (that same 06:17 group: "EXTREME PRO" at the shops, "Ultra" on eBay — one of them filed it wrong), which a
// human must see in the trial before grouping ever ships. Reported, never auto-resolved: the barcode still rules.
// Two names only clash when they say different things. The 09:17 trial on 27 Dec flagged "PermaAIR™ Anti-Dust Spray
// (400ml)" vs "PermaAIR™ Anti-Dust Spray" as a possible misfiling, but one name simply holds the other plus a size, so
// that is the same product with its size added. A name that contains another whole (ignoring case, symbols and
// spacing; the shorter has at least 3 words, so "SanDisk" alone never swallows a clash) is not a clash ONLY when the
// extra words are just a size, weight or pack count. Extra words like "71 Series" may name a different model, so those
// stay flagged for a human, as the stapling-gun test has required since 27 Dec.
const nameKey = n => String(n || '').toLowerCase().replace(/[^a-z0-9.]+/g, ' ').replace(/(^| )\.+|\.+( |$)/g, ' ').trim();
const SIZE_WORD = /^(\d+(\.\d+)?(ml|cl|l|ltr|litre|g|kg|mg|oz|lb|cm|mm|m|pk|pack|x|pcs|w)?|ml|cl|l|g|kg|oz|pack|pk|pcs|x)$/;
// Reworded names (added 27 Dec, 11:35 R&D run). The 11:17 trial on 27 Dec ("nappies", probe "varnishing kit") flagged
// "Roller, Foam and Tray Kit" (PermaJet) vs "Roller (6"), Foams & Tray Print Varnishing Kit" (Online Paper) as a misfiling,
// yet every word of the first is in the second (Foam/Foams, and "and" is filler); the extras only say what the kit is
// for and its size. So: when every word of the shorter name (at least 3 real words) appears in the longer one, ignoring
// plurals and filler words, and the longer adds at most 4 words that are each a size or a plain word that isn't a
// model marker (Pro, Ultra, Series, Max...), it is the same product described more fully. Any extra word with digits
// that isn't a size, or any model marker, keeps the flag: "71 Series" and "Extreme Pro" still go to a human.
const FILLER = new Set(['and', 'with', 'the', 'for', 'of', 'a', 'an', 'in', 'to', 'by']);
// Paper sizes (A0-A7) added 27 Dec (19:51 sprint run): the 10:17 "phone charger" trial that day flagged "Canon
// imagePROGRAF PRO-1100 A2 Printer" vs "Canon imagePROGRAF PRO-1100 Printer" as a misfiling on every imageprograf probe,
// but A2 is the printer's paper size — the same machine, one shop naming the size. An EXTRA paper-size word is forgiven
// here only (sameWords); sameSpec's code check is untouched, so "A1" vs "A2" written in BOTH names (SD-card speed
// classes, different products) still clashes, as the Samsung EVO test has required since 26 Dec.
const PAPER_SIZE = /^a[0-7]$/;
const MODEL_WORD = new Set(['pro', 'plus', 'max', 'mini', 'lite', 'ultra', 'extreme', 'series', 'gen', 'generation', 'edition',
  'xl', 'xxl', 'se', 'air', 'deluxe', 'premium', 'elite', 'mk', 'mark', 'version', 'v', 'model', 'type', 'evo', 'turbo', 'neo', 'prime']);
const stem = w => (w.length > 3 && w.endsWith('s') && !/(ss|ies|us)$/.test(w) ? w.slice(0, -1) : w); // "series" stays itself so it still reads as a model word
const wordsOf = k => k.split(' ').filter(w => w && !FILLER.has(w)).map(stem);
const sameWords = (x, y) => { const wx = wordsOf(x), wy = wordsOf(y);
  const [s, l] = wx.length <= wy.length ? [wx, wy] : [wy, wx];
  if (s.length < 3) return false;
  const ls = new Set(l), ss = new Set(s);
  if (!s.every(w => ls.has(w))) return false;
  const extra = l.filter(w => !ss.has(w));
  return extra.length <= 4 && extra.every(w => SIZE_WORD.test(w) || PAPER_SIZE.test(w) || (/^[a-z]{3,}$/.test(w) && !MODEL_WORD.has(w))); };
// Same spec, different wording (added 27 Dec, 18:35 R&D run). The 18:17 trial on 27 Dec (probe "sandisk extreme pro")
// flagged Online Paper's "SanDisk EXTREME PRO MicroSDXC SD Card 100MB/s 32GB" against the IT-Supplies feed's "SanDisk
// Extreme Pro 32 GB MicroSDHC UHS-I Class 10" as a misfiling, yet both say the same brand, the same model (Extreme Pro),
// the same size (32GB) and the same kind of card (micro SD); the rest is each shop's spec wording (a 32GB card is in fact
// SDHC, so one shop's "SDXC" is loose wording, not a different product). So two shop names agree when: the first word
// (the brand) matches, both name at least one size and the sizes are identical, the model words (Pro, Ultra...) are
// identical, a micro/full-size SD card marker doesn't differ, neither has a letters-and-digits code the other lacks
// (X200, A2, RX580; a speed like 100MB/s is not a code), and plain numbers, when both names have some, are the same.
// Any of those differing keeps the flag for a human: "Ultra" vs "Extreme Pro", 32GB vs 64GB, microSD vs SD all clash.
const cardForm = k => /\bmicro ?sd/.test(k) ? 'micro' : /\bsd(hc|xc)?\b/.test(k) ? 'sd' : '';
const codesOf = k => new Set(k.split(' ').filter(w => /\d/.test(w) && /[a-z]/.test(w) && !SIZE_WORD.test(w) && !/^\d+(gb|tb|mb|kb)$/.test(w)));
const numsOf = k => new Set(k.split(' ').filter(w => /^\d+$/.test(w)));
const eqSet = (p, q) => p.size === q.size && [...p].every(v => q.has(v));
// USB wording (added 27 Dec, 20:35 R&D run). The 20:17 trial on 27 Dec (probe "sandisk ultra") flagged the IT-Supplies
// feed's "SanDisk Ultra USB flash drive 64 GB USB Type-A 3.2 Gen 1 (3.1 Gen 1) B" against Online Paper's "SanDisk Ultra
// USB 3.0 Pen Drive 130MB/s 64GB" as a misfiling, only because "Type" and "Gen" read as model words. They are the USB
// standard's own labels: USB 3.0, 3.1 Gen 1 and 3.2 Gen 1 are one speed (5Gbit/s) under three names, and Type-A is the
// plug. So in names that mention USB, those labels become one speed tag before the model words are compared, and two
// names that both state a speed must state the same one: USB 2.0 vs 3.0, or Gen 1 vs Gen 2, still clashes for a human.
const usbSpeeds = k => { const out = new Set(); if (!/\busb\b/.test(k)) return { k, speeds: out };
  k = k.replace(/\b3\.2 gen ?2 ?x ?2\b/g, () => (out.add('20g'), ' '))
    .replace(/\b3\.[12] gen ?2\b/g, () => (out.add('10g'), ' '))
    .replace(/\b3\.[12] gen ?1\b/g, () => (out.add('5g'), ' '))
    .replace(/\busb ?3\.0\b/g, () => (out.add('5g'), ' usb '))
    .replace(/\busb ?2(\.0)?\b/g, () => (out.add('2'), ' usb '))
    .replace(/\btype ([ac])\b/g, 'usb$1').replace(/\s+/g, ' ').trim();
  return { k, speeds: out }; };
const sameSpec = (a, b) => { const ux = usbSpeeds(nameKey(a)), uy = usbSpeeds(nameKey(b)), x = ux.k, y = uy.k;
  if (!x || x.split(' ')[0] !== y.split(' ')[0]) return false;
  if (ux.speeds.size && uy.speeds.size && !eqSet(ux.speeds, uy.speeds)) return false;
  const sx = sizesOf(a), sy = sizesOf(b);
  if (!sx.size || !eqSet(sx, sy)) return false;
  if (!eqSet(modelWordsOf(x), modelWordsOf(y)) || cardForm(x) !== cardForm(y)) return false;
  // Sizes written with a space ("32 GB") are joined first, so their digits never count as plain numbers or codes.
  const j = k => k.replace(/(\d+(?:\.\d+)?) (gb|tb|ml|cl|ltr|litre|kg|g|l|oz|lb)\b/g, '$1$2');
  if (!eqSet(codesOf(j(x)), codesOf(j(y)))) return false;
  const nx = numsOf(j(x)), ny = numsOf(j(y));
  return !(nx.size && ny.size && !eqSet(nx, ny)); };
// Cut-off feed names and printer resolutions (added 28 Dec, 13:35 R&D run). The 13:17 trial on 28 Dec (probe
// "imageprograf") flagged PermaJet's "Canon imagePROGRAF PRO-1100 A2 Printer" against the IT-Supplies feed's "Canon
// imagePROGRAF PRO-1100 A2 photo printer Inkjet 2400 x 1200 DPI Wi" as a misfiling. Every word of the first is in the
// second; the extras are a print resolution ("2400 x 1200 DPI") and "Wi", the start of "WiFi" where the feed cuts its
// names off at about 70 characters. So, for the word-by-word comparison only: an "N x N dpi" resolution is spec wording,
// not a different product, and a 1-2 letter last word of a name 60+ characters long is a cut-off fragment (unless it is
// a model word such as XL or SE). sameSpec and every other check are untouched, so different models, sizes and codes
// still clash.
const cutKey = n => { let k = nameKey(n).replace(/\b\d+ x \d+ dpi\b/g, ' ').replace(/\s+/g, ' ').trim();
  const last = k.split(' ').pop();
  if (String(n || '').trim().length >= 60 && /^[a-z]{1,2}$/.test(last) && !MODEL_WORD.has(last) && !PAPER_SIZE.test(last)) k = k.slice(0, -last.length).trim();
  return k; };
export const sameName = (a, b) => { const x = nameKey(a), y = nameKey(b); if (x === y) return true;
  if (sameWords(x, y) || sameWords(cutKey(a), cutKey(b))) return true;
  if (sameSpec(a, b)) return true;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  if (s.split(' ').length < 3) return false;
  const i = (' ' + l + ' ').indexOf(' ' + s + ' '); if (i < 0) return false;
  const extra = (l.slice(0, i) + ' ' + l.slice(i + s.length)).trim().split(/\s+/).filter(Boolean);
  return extra.length > 0 && extra.every(w => SIZE_WORD.test(w)); };
// eBay titles are judged by what they contradict, not by wording (added 27 Dec, 14:35 R&D run). The 14:17 trial on 27 Dec
// (probe "sandisk ultra") flagged the IT-Supplies feed's "SanDisk Ultra USB flash drive 64 GB USB Type-A 3.2 Gen 1 (3.1 Gen 1) B"
// against eBay titles like "SanDisk Ultra 64GB USB 3.0 Flash Drive Memory Stick 130MB/s USB-A New Sealed": the same drive
// (USB 3.0 and 3.2 Gen 1 are one standard), just a seller's padded wording, so the "one of them filed it wrong" caution was
// a false alarm. Sellers pad and shorten titles freely, so when a shop names the barcode, an eBay title only counts as a
// clash if it names a model word (Ultra, Pro, Max...) or a size (64GB, 500ml, 2kg...) that no shop name has. Shop-vs-shop
// names are still compared word by word as before, and a group with no shop name falls back to that comparison too.
const sizesOf = n => new Set((nameKey(n).replace(/(\d+(?:\.\d+)?) (gb|tb|ml|cl|ltr|litre|kg|g|l|oz|lb)\b/g, '$1$2')
  .match(/\b\d+(?:\.\d+)?(?:gb|tb|ml|cl|ltr|litre|kg|g|l|oz|lb)\b/g) || []).map(t => t.replace(/litre|ltr/, 'l')));
const ebayContradicts = (title, shopNames) => {
  const models = new Set(shopNames.flatMap(n => [...modelWordsOf(n)])), sizes = new Set(shopNames.flatMap(n => [...sizesOf(n)]));
  return [...modelWordsOf(title)].some(w => !models.has(w)) || [...sizesOf(title)].some(t => !sizes.has(t)); };
export const groupNames = g => { const h = headlineOf(g), out = [h], base = headBase(g);
  const shopNames = g.offers.filter(o => o.from !== 'ebay').map(o => o.name).filter(Boolean);
  // the headline's own offer is already named by the headline, however it was tidied (cut word, doubled brand)
  for (const o of g.offers) { const n = o.name; if (o === base || !n || out.some(k => sameName(k, n))) continue;
    if (o.from === 'ebay' && shopNames.length && !ebayContradicts(n, shopNames)) continue;
    out.push(n); }
  return out; };
// Shops that are one company under two names (added 29 Dec, 11:35 R&D run). The probes' best group for days has been
// "Canon imagePROGRAF PRO-1100 — 3 shops: PermaJet £886.97; Online Paper £1091.94; IT-Supplies (UK) £1238.81", and the
// source finder's notes (shop_routes, checked 10 Dec, from each shop's own contact and delivery pages) say PermaJet and
// Online Paper are both The Imaging Warehouse Group in Stratford-upon-Avon. Counting them as two shops oversells the
// choice a shopper has; their prices still differ, so both stay in the group, and the line says plainly they are one
// company. Only pairs with a written source go here — never a guess from similar names.
export const SISTER_SHOPS = [
  { company: 'The Imaging Warehouse Group', shops: ['permajet', 'onlinepaper'] },
];
const companyOf = id => SISTER_SHOPS.find(c => c.shops.includes(id))?.company || null;
// How many different sellers a group really has, and a plain note naming any shops that are one company.
export function sisterNote(g) {
  const seen = new Map();
  for (const o of g.offers) { const c = companyOf(o.shopId); if (!c) continue; const s = seen.get(c) || new Set(); s.add(o.shop); seen.set(c, s); }
  const pairs = [...seen.values()].filter(s => s.size > 1);
  const sellers = new Set(g.offers.map(o => companyOf(o.shopId) || o.shopId)).size;
  const and = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0];
  return { sellers, note: pairs.map(s => `${and([...s])} are one company`).join('; ') };
}
// eBay sellers are not called shops (1 Jan 2027, 13:50 sprint run). The 13:17 "perfume gift set" trial that day
// headlined its probe group "SanDisk Ultra USB flash drive 64 GB … — 5 shops: eBay (wowzer-uk) £11.11; eBay
// (shk-retail) £12.49 …": three of the five were individual eBay sellers, so "5 shops" oversold the choice the same
// way counting two sister shops as two did (29 Dec). The line now counts them apart — "2 shops and 3 eBay sellers" —
// and a group of eBay sellers alone says just that. Groups with no eBay offer read exactly as before.
const whoCount = g => { const e = g.offers.filter(o => o.from === 'ebay').length, s = g.offers.length - e;
  const shops = s ? `${s} shop${s === 1 ? '' : 's'}` : '', sellers = e ? `${e} eBay seller${e === 1 ? '' : 's'}` : '';
  return shops && sellers ? `${shops} and ${sellers}` : shops || sellers; };
export const groupLine = g => { const b = g.offers[0], w = g.offers[g.offers.length - 1], sis = sisterNote(g);
  return `${headlineOf(g)} — ${whoCount(g)}${sis.note ? ` (${sis.note}, so ${sis.sellers} seller${sis.sellers === 1 ? '' : 's'})` : ''}: ${g.offers.map(o => `${o.shop} £${o.total.toFixed(2)}${o.feeKnown ? '' : ' plus delivery'}${o.arrivesLabel && o.arrivesLabel !== 'Delivery time not known' ? ', ' + o.arrivesLabel : ''}`).join('; ')}${g.saving >= 0.01 ? ` (£${g.saving.toFixed(2)} apart${w.feeKnown && b.feeKnown ? ', delivery counted' : ''})` : ''}`; };

// One search, grouped. Returns { res, grouped, ebay } ; grouped is null when the search itself failed. ebayCap says for
// how many of the search's barcodes eBay is asked (0 = not at all).
async function groupedSearch(env, q, now, ebayCap = 0, stopAt = Infinity) {
  const ebay = { asked: 0, found: 0, added: 0, timedOut: 0, skipped: 0, failed: 0, error: '' }; // found counts raw listings eBay returned, so a trial
  // shows whether "0 offers" means eBay found nothing or the all-in filters dropped everything (the 20:17 trial on 26 Dec couldn't tell).
  // failed counts asks eBay answered with an error, and error keeps the first message (added 29 Dec, 04:50 sprint run): every
  // trial from 28 Dec 07:17 to 29 Dec 04:17 counted ebayFound 0 across 1-5 asks, and nothing in the summary could say whether
  // those barcodes truly had no GB listings or every call was quietly refused (an expired token, a 429) — ebayGtinSearch
  // already returns ok/status/warning, but the trial threw them away.
  const res = await own.run({ env, q });
  if (!res.ok || !Array.isArray(res.items)) return { res, grouped: null, ebay };
  const items = res.items.slice(0, 15); // may be empty: feed seeds below can still group without a tracked result
  // The results' saved barcodes: one read by shop (indexed) and link, as price-history-badges does.
  let keyed = new Map();
  if (items.length) {
    const shops = [...new Set(items.map(i => i.shopId))], urls = items.map(i => i.url);
    const rows = (await env.DB.prepare('SELECT shop, url, gtin, variants FROM tracked_products WHERE shop IN (SELECT value FROM json_each(?)) AND url IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(shops), JSON.stringify(urls)).all()).results || [];
    keyed = new Map(rows.map(r => [r.shop + '|' + r.url, r]));
  }
  // Other in-stock rows sharing those barcodes, from any shop the tracker read in the last 14 days. The "gtin != ''" term
  // lets the partial index idx_tracked_gtin (schema.sql, 26 Dec) answer this from its ~2,000 barcode rows instead of a scan
  // of all ~190,000 (measured 26 Dec: the unindexed read cost ~195,000 rows, too many for an hourly trial).
  // Changed 26 Dec (13:35 R&D run): the read now asks only for the results' own barcodes (each key's raw forms, as the feed
  // read below does). Before, it fetched every barcode row with LIMIT 2000 and filtered in code; there were already 1,776
  // in-stock barcode rows that morning, so once the tracker saved a few hundred more, real matches past row 2,000 would have
  // been dropped silently and the trial would have said "no other shop sells this" when one did.
  const trackedKeys = [...new Set(items.map(i => { const t = keyed.get(i.shopId + '|' + i.url);
    return t && (Number(t.variants) || 1) <= 1 ? gtinKey(t.gtin) : null; }).filter(Boolean))];
  // Feed rows matching the search seed groups too (27 Dec, see the header): the pfts FTS index finds the query's feed
  // rows the way the live /search does, and those with a GS1-valid barcode become offers AND group keys, so an everyday
  // search can group even when no tracked page published a barcode. Only barcodes ever group; a seed alone shows nothing
  // (buildGroups hides one-offer groups), so a wrongly-matched feed row costs nothing a shopper sees.
  let extras = [], feedSeeds = 0;
  const feedKeys = [];
  const match = ftsMatch(q);
  if (match) {
    const fseeds = (await env.DB.prepare(`SELECT p.shop, p.name, p.price, p.url, p.barcode, p.dfee, p.speed
        FROM pfts JOIN products p ON p.rid = pfts.rowid
        WHERE pfts MATCH ? AND p.barcode != '' AND COALESCE(p.stock, '') != 'out'
        ORDER BY bm25(pfts, 10.0, 4.0, 1.0) LIMIT 12`).bind(match).all()).results || [];
    for (const r of fseeds) {
      const key = gtinKey(r.barcode), offer = key ? feedOfferOf(r) : null;
      if (offer) { extras.push({ key, offer, from: 'feed' }); if (!feedKeys.includes(key)) feedKeys.push(key); feedSeeds++; }
    }
  }
  // Tracked results' barcodes first, then the feed seeds': the eBay cap below asks for the first few keys, and a barcode
  // a tracked shop published is the surer centre of a group than a feed row's.
  const keys = [...new Set([...trackedKeys, ...feedKeys])];
  if (keys.length) {
    const seen = new Date(Date.now() - 14 * 864e5).toISOString();
    const cand = (await env.DB.prepare(`SELECT t.shop, t.name, t.price, t.url, t.gtin, t.variants, s.name AS shop_name, s.delivery, s.cutoff, s.fee
        FROM tracked_products t JOIN shop_routes s ON s.id = t.shop
        WHERE t.gtin != '' AND t.gtin IN (SELECT value FROM json_each(?)) AND t.stock = 'in' AND t.last_seen >= ? AND COALESCE(s.hidden, 0) = 0 LIMIT 500`)
      .bind(JSON.stringify(keys.flatMap(rawForms)), seen).all()).results || [];
    const want = new Set(keys);
    extras.push(...cand.filter(r => (Number(r.variants) || 1) <= 1).map(r => ({ key: gtinKey(r.gtin), offer: offerOf(r, now) }))
      .filter(e => e.key && want.has(e.key) && e.offer));
    // Feed rows sharing those barcodes join too (importer stores them since 26 Dec). The IN list holds each key's possible
    // raw forms, so the partial index idx_products_barcode answers this from barcode rows alone, never a 180,000-row scan.
    // LIMIT 200 (29 Dec): gtinKey now refuses the placeholder barcodes that let one key match 23,106 rows (see its note),
    // but no single read here may ever be able to kill the trial again — a real barcode is at a handful of shops, so 200
    // covers every honest group with room to spare.
    const frows = (await env.DB.prepare(`SELECT shop, name, price, url, barcode, dfee, speed FROM products
        WHERE barcode != '' AND barcode IN (SELECT value FROM json_each(?)) AND COALESCE(stock, '') != 'out' LIMIT 200`)
      .bind(JSON.stringify(keys.flatMap(rawForms))).all()).results || [];
    for (const r of frows) { const key = gtinKey(r.barcode), offer = key && want.has(key) ? feedOfferOf(r) : null;
      if (offer) extras.push({ key, offer }); }
    // eBay joins by barcode too (item 1's third leg, 26 Dec sprint): the Browse API's gtin search finds UK listings the
    // seller filed under exactly this barcode — an official route, the same keys as the live engine. Capped at ebayCap
    // barcodes a search and the 3 cheapest listings a barcode, so a trial costs at most a handful of the 5,000 daily
    // eBay calls; a failed call (ebayGtinSearch never throws) simply adds nothing and never fails the trial.
    if (ebayCap > 0 && env.EBAY_CLIENT_ID && env.EBAY_CLIENT_SECRET) {
      for (const key of keys.slice(0, ebayCap)) {
        // The time budget (28 Dec, see run): past it, the remaining asks are skipped and counted, not waited for.
        const left = stopAt - Date.now();
        if (left < EBAY_MIN_LEFT_MS) { ebay.skipped++; continue; }
        ebay.asked++;
        const raw = rawForms(key).filter(f => f.length <= 13).pop() || key; // eBay files EANs/UPCs as written, not 14-digit
        const r = await ebayGtinSearch(env, raw, 10, { timeoutMs: Math.min(EBAY_CALL_MS, left) });
        if (r.timedOut) ebay.timedOut++;
        else if (!r.ok) { ebay.failed++; if (!ebay.error) ebay.error = r.warning || ('eBay answered ' + (r.status || 'with no status')); }
        ebay.found += (r.items || []).length;
        const got = (r.items || []).map(ebayGroupOffer).filter(Boolean).sort((a, b) => a.total - b.total).slice(0, 3);
        for (const offer of got) { extras.push({ key, offer, from: 'ebay' }); ebay.added++; }
      }
    }
  }
  return { res, grouped: { ...buildGroups(items, keyed, extras), feedSeeds }, ebay };
}

// Time budget, added 28 Dec: the 02:17 "bluetooth speaker" trial ran into the lab's 20 s limit (26 s, nothing saved) after
// 31 trials that all finished in 1 to 6 s. Every step here is a D1 read except the eBay barcode asks, which had no time
// limit and run one after another (up to 4 for the search plus 1 per probe), so one slow eBay answer could hold the whole
// trial. Now each ask gives up after EBAY_CALL_MS, no ask starts with under EBAY_MIN_LEFT_MS of the budget left, and no
// new probe starts past the budget, so a slow eBay costs a few groups, never the whole trial.
export const BUDGET_MS = 12000, EBAY_CALL_MS = 4000, EBAY_MIN_LEFT_MS = 1500;

export default {
  id: 'same-product-grouping',
  heavy: true, // runs after the other experiments in each lab run (lab.js heavyLast, 28 Dec)
  async run({ env, q, probe, now, budgetMs = BUDGET_MS }) {
    const t0 = Date.now(), stopAt = t0 + budgetMs;
    // Raised 2 -> 4 on 27 Dec (19:51 sprint run): the feeds hold only one barcode-bearing shop (a 27 Dec read found all
    // 74,420 feed barcodes at IT-Supplies (UK)), so an everyday group can only form feed+tracked or feed+eBay — and the
    // 18:17 "hdmi cable" trial that day had 12 valid feed barcodes but asked eBay about just 2.
    // Raised 4 -> 8 on 31 Dec (19:50 sprint run): seed-rich everyday searches still left most barcodes unasked — the
    // 13:18 "backpack" trial that day had 13 valid barcodes (1 tracked, 12 from feeds) and asked eBay about 4, and the
    // 01:18 "kettle" trial on 30 Dec had 9 and asked 4 — while the only everyday groups that formed all came through
    // eBay (the 16:17 "fan heater" and 08:17 "ps5 controller" trials, 31 Dec), so unasked barcodes are unformed groups.
    // Eight asks a search is ~11 calls a trial with the probe, ~750 a day of the 5,000 eBay allows, and the time budget
    // below already skips asks (counted, named in the verdict) rather than overrun, so a slow hour costs groups, not trials.
    const m = await groupedSearch(env, q, now, 8, stopAt); // the hour's search may ask eBay for up to 8 barcodes
    if (!m.grouped) return { ...m.res, verdict: m.res.error || m.res.verdict };
    const g = m.grouped;
    // The search's own eBay leg, kept apart from the probe's (31 Dec 2026, 17:50 sprint run): the 13:18 "backpack" trial
    // that day said "13 of the search's products carry a valid barcode ... but no other shop sells those exact products
    // right now" while counting ebayCalls 5, ebayFound 6, ebayOffers 3 — all merged with the probe's, so nobody reading
    // it could tell whether eBay had in fact listed nothing under the backpacks' own barcodes or the probe's SanDisk
    // card accounted for every number. se is never touched by the probe merges below.
    const se = m.ebay;
    let ebayCalls = m.ebay.asked, ebayFound = m.ebay.found, ebayOffers = m.ebay.added, ebaySlow = m.ebay.timedOut, ebaySkipped = m.ebay.skipped;
    let ebayFailed = m.ebay.failed, ebayError = m.ebay.error;
    const searchMs = Date.now() - t0; let probesSkipped = 0;
    // The probe: a search where same-barcode pairs are known, so the trial shows grouping even when the hour's everyday
    // search has none. A probe failing must never fail the trial.
    const self = String(q || '').toLowerCase().trim();
    const list = (probe !== undefined ? (Array.isArray(probe) ? probe : [probe]) : probeOrder(probeBlock())).filter(x => x && x !== self);
    let p = null; const skipped = [];
    for (const pq of list) {
      if (Date.now() >= stopAt) { probesSkipped = list.length - list.indexOf(pq); break; } // out of time: say so, don't wait
      try { const c = await groupedSearch(env, pq, now, 1, stopAt); // a probe asks eBay for at most 1 barcode
        if (c.grouped) { p = { q: pq, ...c.grouped }; ebayCalls += c.ebay.asked; ebayFound += c.ebay.found; ebayOffers += c.ebay.added;
          ebaySlow += c.ebay.timedOut; ebaySkipped += c.ebay.skipped; ebayFailed += c.ebay.failed; if (!ebayError) ebayError = c.ebay.error; }
      } catch { p = null; }
      if (p && p.shown.length) break;
      if (p) skipped.push(pq);
    }
    const probeLine = !p ? '' : p.shown.length
      ? ` Probe "${p.q}": ${p.shown.length} group${p.shown.length === 1 ? '' : 's'} of the same product at several shops. Best: ${groupLine(p.shown[0])}.`
      : ` Probe "${p.q}": no same-barcode group right now.`;
    // When the best shown group's sources name its barcode differently, the trial says so plainly (the 06:17 case above):
    // a shopper shown "also at eBay for £20.15" must be sure it is the same product, so a clash is a human-judgment flag.
    const best = g.shown[0] || (p && p.shown[0]) || null, names = best ? groupNames(best) : [];
    const clashLine = names.length > 1 ? ` Caution: the sources name this barcode differently (${names.slice(0, 2).map(n => `"${cleanText(n, 80)}"`).join(' vs ')}) — one of them filed it wrong, so a human should look before this ships.` : '';
    // Each drop rule gets its own sentence, so the verdict says which rule fired (see the buildGroups comment, 28 Dec).
    const misfiled = (g.ebayMisfiled || 0) + (p ? p.ebayMisfiled || 0 : 0);
    const oddPriced = (g.ebayOddPriced || 0) + (p ? p.ebayOddPriced || 0 : 0);
    // The dropped listings by name (29 Dec, see buildGroups): the verdict shows the first so a reader can judge the
    // drop at a glance, and the summary keeps them all for the R&D runs that weigh whether the rules over-drop.
    const droppedNames = [...(g.dropped || []), ...(p ? p.dropped || [] : [])];
    const listings = n => `${n} eBay listing${n === 1 ? '' : 's'}`;
    const droppedLine = (misfiled ? ` Left out ${listings(misfiled)} whose title names a different model or size than the shop does.` : '')
      + (oddPriced ? ` Left out ${listings(oddPriced)} priced over 3 times (or under a third of) the shop price, so probably a pack or a mistake.` : '')
      + (droppedNames.length ? ` First left out: ${cleanText(droppedNames[0], 180)}.` : '');
    const reusedN = (g.shopReused || 0) + (p ? p.shopReused || 0 : 0);
    const reusedLine = reusedN ? ` Left out ${reusedN} shop offer${reusedN === 1 ? '' : 's'} because the shop puts the same barcode on several different pages, so it can't say which product it is.` : '';
    const repeatsN = (g.sellerRepeats || 0) + (p ? p.sellerRepeats || 0 : 0);
    const repeatsLine = repeatsN ? ` Counted ${repeatsN} repeat eBay listing${repeatsN === 1 ? '' : 's'} from a seller already in the group once (only that seller's cheapest stays).` : '';
    const plural = (n, w) => `${n} ${w}${n === 1 ? '' : (w.endsWith('h') ? 'es' : 's')}`;
    const skippedParts = [ebaySkipped ? plural(ebaySkipped, 'eBay ask') : '', probesSkipped ? plural(probesSkipped, 'probe search') : ''].filter(Boolean);
    const slowParts = [ebaySlow ? `${plural(ebaySlow, 'barcode ask')} got no answer within ${EBAY_CALL_MS / 1000} s` : '',
      skippedParts.length ? `${skippedParts.join(' and ')} ${ebaySkipped + probesSkipped === 1 ? 'was' : 'were'} skipped to stay inside the time limit` : ''].filter(Boolean);
    const slowLine = slowParts.length ? ` eBay was slow this time: ${slowParts.join(', and ')}, so some groups may be missing.` : '';
    // A refused ask is named apart from a slow one: "found 0" after an error is not "no listings" (see the ebay.failed note above).
    const failedLine = ebayFailed ? ` eBay answered ${plural(ebayFailed, 'barcode ask')} with an error ("${cleanText(ebayError, 120)}"), so eBay offers may be missing.` : '';
    const items = g.shown.flatMap(x => x.offers.map(o => ({ ...o, gtin: x.gtin })));
    // Groups are counted as groups, not "results" (changed 31 Dec 2026, 16:50 sprint run): the 16:17 "fan heater" trial
    // that day said "1 of the results are the same product" while the hour's own search found 0 results — the group was
    // built entirely from a feed seed and eBay offers, so the sentence miscounted (a group spans several offers, none of
    // them necessarily a search result) and broke its grammar at one group. The probe line already says "N groups of the
    // same product at several shops"; the main line now counts the same way.
    // When nothing groups, the verdict says what eBay answered for the SEARCH's own barcodes (31 Dec 2026, 17:50 sprint
    // run — the "backpack" case above): "no other shop sells those exact products" alone left eBay's answer unknowable.
    // Silent when an ask failed or timed out (failedLine and slowLine already say so) and when offers were added but
    // dropped (droppedLine names them).
    const ebayAskLine = !g.shown.length && se.asked && !se.failed && !se.timedOut
      ? se.found === 0
        ? ` eBay was asked about ${se.asked === 1 ? 'one of those barcodes' : se.asked + ' of those barcodes'} and listed nothing either.`
        : se.added === 0
          ? ` eBay listed ${se.found} item${se.found === 1 ? '' : 's'} under ${se.asked === 1 ? 'one of those barcodes' : se.asked + ' of those barcodes'}, but none was new, in the UK and priced with postage, so none counts as an all-in offer.`
          : ''
      : '';
    const main = g.shown.length
      ? `${g.shown.length} group${g.shown.length === 1 ? '' : 's'} of the same product at several shops; a shopper comparing them saves up to £${g.shown[0].saving.toFixed(2)}. Best: ${groupLine(g.shown[0])}.`
      : g.withBarcode || g.feedSeeds
        // "carries" at one (31 Dec 2026, 19:50 sprint run): the 19:17 "cordless drill" trial on 30 Dec read
        // "1 of the search's products carry a valid barcode", which breaks its grammar exactly as the group count once did.
        ? `${g.withBarcode + (g.feedSeeds || 0)} of the search's products ${g.withBarcode + (g.feedSeeds || 0) === 1 ? 'carries' : 'carry'} a valid barcode (${g.withBarcode} tracked, ${g.feedSeeds || 0} from feeds), but no other shop sells those exact products right now, so nothing groups.${ebayAskLine}`
        // An empty search is said as empty (1 Jan 2027, 06:36 R&D run): the 10:17 "lego" trial on 31 Dec read "None of
        // the results carries a valid barcode yet" while Vefra Direct had found 0 results and no feed row for it had a
        // barcode — a reader would think there were results and the barcodes were the gap, when there was nothing to group.
        : (m.res.items?.length || 0) === 0
          ? `Vefra Direct found nothing for "${cleanText(q, 60)}" this time and no feed product for it carries a valid barcode, so there was nothing to group.`
          : `None of the results carries a valid barcode yet (most shops' pages don't publish one, and seller codes like "CLE5026" don't count), so nothing can be grouped honestly.`;
    return { ok: true, items,
      summary: { found: m.res.items?.length || 0, withBarcode: g.withBarcode, feedSeeds: g.feedSeeds || 0, groups: g.shown.length,
        biggestSaving: g.shown.length ? g.shown[0].saving : null, ebayCalls, ebayFound, ebayOffers,
        ebaySearchAsked: se.asked, ebaySearchFound: se.found, ebaySearchOffers: se.added, // the search's own leg, apart from the probe's (31 Dec, see above)
        ebaySlow, ebaySkipped, ebayFailed, ebayError: cleanText(ebayError, 160), probesSkipped, searchMs, totalMs: Date.now() - t0,
        shopReused: reusedN, sellerRepeats: repeatsN, ebayDropped: misfiled + oddPriced, ebayMisfiled: misfiled, ebayOddPriced: oddPriced,
        ebayDroppedNames: cleanText(droppedNames.join(' | '), 500),
        probe: p ? p.q : null, probeGroups: p ? p.shown.length : 0, probeBest: p && p.shown.length ? cleanText(groupLine(p.shown[0]), 300) : '', probeSkipped: skipped.join(', '),
        nameClash: names.length > 1 ? cleanText(names.join(' / '), 240) : '' },
      verdict: main + probeLine + clashLine + droppedLine + reusedLine + repeatsLine + slowLine + failedLine };
  },
};
