// Experiment: fix the empty "From abroad" row.
// Today the live engine asks eBay UK once for sellers WORLDWIDE, and eBay fills that answer with UK sellers, so overseas offers rarely
// make it through. eBay UK doesn't accept an "Asia" region filter (only eBay Hong Kong and Singapore do), but it does accept one
// search per seller country. This compares the two side by side for the same search, against the cheapest UK eBay offer all-in.
import { ebaySearch, ebayOffer, wordsOf, hasWords, isAccessory } from './lib.js';

export const COUNTRIES = { JP: 'Japan', CN: 'China', HK: 'Hong Kong', KR: 'South Korea', TW: 'Taiwan' };
const BASE = 'buyingOptions:{FIXED_PRICE},conditions:{NEW},deliveryCountry:GB';

// Like for like (added 5 Dec after the first trials): the cheapest UK offer is usually a smaller size or a cheaper version, so
// "cheaper than the cheapest UK offer" almost never happens. Here an overseas offer is also compared with UK offers of the SAME size
// or pack (4L with 4L, 50ml with 50ml, pack of 3 with pack of 3), read from the listing titles. Titles without a size aren't paired.
const UNITS = { ml: 'ml', l: 'l', ltr: 'l', litre: 'l', litres: 'l', liter: 'l', liters: 'l', g: 'g', kg: 'kg', mm: 'mm', cm: 'cm', m: 'm', inch: 'in', in: 'in',
  gb: 'gb', tb: 'tb', w: 'w', mah: 'mah', pcs: 'pcs', pc: 'pcs', pieces: 'pcs', pack: 'pack', pk: 'pack', sheets: 'sheets', tablets: 'tablets', capsules: 'capsules' };
export function sizeKey(name) {
  const n = String(name || '').toLowerCase().replace(/(\d),(\d)/g, '$1.$2'), out = new Set();
  for (const m of n.matchAll(/(\d+(?:\.\d+)?)\s?(ml|ltr|litres?|liters?|l|kg|g|mm|cm|m|inch|in|gb|tb|mah|w|pcs|pc|pieces|pack|pk|sheets|tablets|capsules)(?![a-z])/g)) out.add(Number(m[1]) + UNITS[m[2]]);
  for (const m of n.matchAll(/\b(?:pack|set|box) of (\d+)\b/g)) out.add(Number(m[1]) + 'pack');
  for (const m of n.matchAll(/\b(\d+)\s?x\b(?!\s?\d)/g)) out.add(Number(m[1]) + 'pack');
  return [...out].sort().join(' ');
}
export function sameSizePairs(abroad, uk) {
  const ukBySize = new Map();
  for (const o of uk) { const k = sizeKey(o.name); if (k && (!ukBySize.has(k) || o.total < ukBySize.get(k).total)) ukBySize.set(k, o); }
  return abroad.map(o => ({ o, k: sizeKey(o.name) })).filter(x => x.k && ukBySize.has(x.k))
    .map(({ o, k }) => { const u = ukBySize.get(k); return { size: k, abroad: o, uk: u, save: Math.round((u.total - o.total) * 100) / 100 }; })
    .sort((a, b) => b.save - a.save);
}

// Worth the wait (added 6 Dec after hourly trials): savings of 38p (desk lamp) and 61p (USB-C cable) were counted as "cheaper",
// but an overseas parcel takes a week or more and can be harder to return. A like-for-like saving only counts as worth it when it
// is at least £3 AND at least 10% of the same-size UK price.
export const WORTH_IT = { pounds: 3, share: 0.1 };
export const worthIt = p => p.save >= WORTH_IT.pounds && p.save >= p.uk.total * WORTH_IT.share;

export default {
  id: 'ebay-asia',
  async run({ env, q, area }) {
    if (!env.EBAY_CLIENT_ID || !env.EBAY_CLIENT_SECRET) return { ok: false, error: 'The eBay keys aren’t saved for the lab yet (they come from the same GitHub secrets).' };
    const words = wordsOf(q), codes = Object.keys(COUNTRIES);
    const [uk, world, ...per] = await Promise.all([
      ebaySearch(env, q, BASE + ',itemLocationCountry:GB,priceCurrency:GBP', area, 50),
      ebaySearch(env, q, BASE + ',itemLocationRegion:WORLDWIDE', area, 50),
      ...codes.map(c => ebaySearch(env, q, BASE + ',itemLocationCountry:' + c, area, 50)),
    ]);
    // Matching offers, cheapest first; accessories dropped when the real thing is there too (as the live engine does).
    const offers = (res, keep) => {
      const list = res.items.map(ebayOffer).filter(o => o && keep(o) && hasWords(o.name, words)).sort((a, b) => a.total - b.total);
      const real = list.filter(o => !isAccessory(o.name, words));
      return real.length ? real : list;
    };
    const ukOffers = offers(uk, o => o.from === 'GB');
    const ukCheapest = ukOffers.length ? ukOffers[0].total : null;
    // Like with like: an overseas offer under a third of the typical (median) UK price is almost always a part, not the product.
    const ukMedian = ukOffers.length ? ukOffers[Math.floor(ukOffers.length / 2)].total : null;
    const comparable = o => ukMedian == null || o.total >= ukMedian / 3;
    const beatsUK = o => comparable(o) && (ukCheapest == null || o.total < ukCheapest);

    const today = offers(world, o => o.from !== 'GB'), todayShown = today.filter(beatsUK);
    const byCountry = codes.map((c, i) => {
      const list = offers(per[i], o => o.from === c);
      return { code: c, name: COUNTRIES[c], ok: per[i].ok, warning: per[i].warning || undefined, found: list.length, cheaperThanUK: list.filter(beatsUK).length, cheapest: list[0] || null };
    });
    const all = codes.flatMap((c, i) => offers(per[i], o => o.from === c)).sort((a, b) => a.total - b.total), allShown = all.filter(beatsUK);
    const from = [...new Set(allShown.map(o => COUNTRIES[o.from]))];
    const pairs = sameSizePairs(all.filter(comparable), ukOffers), cheaperPairs = pairs.filter(p => p.save > 0), worthPairs = cheaperPairs.filter(worthIt);
    const failed = byCountry.filter(c => !c.ok).map(c => c.name);
    // What the lab counts as "found" (changed 6 Dec): overseas offers worth a shopper's look, either cheaper than the cheapest UK
    // offer or a same-size saving worth the wait. Before, only the first counted, so 22 trials in a row read "0 found" even when
    // sunscreen and matcha had real like-for-like savings.
    const worthLook = new Set([...allShown, ...worthPairs.map(p => p.abroad)]);
    return {
      ok: uk.ok || world.ok || per.some(p => p.ok),
      ukCheapest, ukMedian, ukFound: ukOffers.length,
      methods: {
        today: { label: 'Today: one worldwide search', calls: 1, found: today.length, shown: todayShown.length, sample: todayShown.slice(0, 3), warning: world.warning || undefined },
        perCountry: { label: 'New: one search per country', calls: codes.length, found: all.length, shown: allShown.length, sample: allShown.slice(0, 4), byCountry },
      },
      sameSize: { label: 'Same size or pack as a UK offer', paired: pairs.length, cheaper: cheaperPairs.length, worthIt: worthPairs.length, sample: pairs.slice(0, 4) },
      summary: { found: worthLook.size, cheaperThanCheapestUK: allShown.length, todayShown: todayShown.length, newFound: all.length, todayFound: today.length, tooCheapToBeTheProduct: all.filter(o => !comparable(o)).length, ebayCalls: 2 + codes.length, sameSizePaired: pairs.length, sameSizeCheaper: cheaperPairs.length,
        bestSameSizeSave: cheaperPairs.length ? cheaperPairs[0].save : 0, sameSizeWorthIt: worthPairs.length },
      verdict: `One search per country found ${allShown.length} overseas offer${allShown.length === 1 ? '' : 's'} cheaper than the cheapest UK eBay offer` +
        (from.length ? ` (from ${from.join(', ')})` : '') + `; today's worldwide search found ${todayShown.length}.` +
        (ukCheapest == null ? ' No UK eBay offer matched, so every overseas offer counts.' : '') +
        (all.some(o => !comparable(o)) ? ` ${all.filter(o => !comparable(o)).length} left out as far too cheap to be the product (under a third of the typical UK price).` : '') +
        (pairs.length ? ` Like for like, ${pairs.length} overseas offer${pairs.length === 1 ? '' : 's'} had a UK offer of the same size or pack, and ${cheaperPairs.length} ${cheaperPairs.length === 1 ? 'was' : 'were'} cheaper` +
          (cheaperPairs.length ? ` (best: £${cheaperPairs[0].save.toFixed(2)} less for ${cheaperPairs[0].size}).` : '.') +
          (cheaperPairs.length ? ` ${worthPairs.length} of those saved enough to be worth the overseas wait (at least £3 and 10%).` : '') : ' No overseas offer had a UK offer of the same size or pack to compare with.') +
        (failed.length ? ` eBay didn't answer for ${failed.join(', ')}.` : ''),
    };
  },
};
