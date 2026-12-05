// Experiment: fix the empty "From abroad" row.
// Today the live engine asks eBay UK once for sellers WORLDWIDE, and eBay fills that answer with UK sellers, so overseas offers rarely
// make it through. eBay UK doesn't accept an "Asia" region filter (only eBay Hong Kong and Singapore do), but it does accept one
// search per seller country. This compares the two side by side for the same search, against the cheapest UK eBay offer all-in.
import { ebaySearch, ebayOffer, wordsOf, hasWords, isAccessory } from './lib.js';

export const COUNTRIES = { JP: 'Japan', CN: 'China', HK: 'Hong Kong', KR: 'South Korea', TW: 'Taiwan' };
const BASE = 'buyingOptions:{FIXED_PRICE},conditions:{NEW},deliveryCountry:GB';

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
    const failed = byCountry.filter(c => !c.ok).map(c => c.name);
    return {
      ok: uk.ok || world.ok || per.some(p => p.ok),
      ukCheapest, ukMedian, ukFound: ukOffers.length,
      methods: {
        today: { label: 'Today: one worldwide search', calls: 1, found: today.length, shown: todayShown.length, sample: todayShown.slice(0, 3), warning: world.warning || undefined },
        perCountry: { label: 'New: one search per country', calls: codes.length, found: all.length, shown: allShown.length, sample: allShown.slice(0, 4), byCountry },
      },
      summary: { found: allShown.length, todayShown: todayShown.length, newFound: all.length, todayFound: today.length, tooCheapToBeTheProduct: all.filter(o => !comparable(o)).length, ebayCalls: 2 + codes.length },
      verdict: `One search per country found ${allShown.length} overseas offer${allShown.length === 1 ? '' : 's'} cheaper than the cheapest UK eBay offer` +
        (from.length ? ` (from ${from.join(', ')})` : '') + `; today's worldwide search found ${todayShown.length}.` +
        (ukCheapest == null ? ' No UK eBay offer matched, so every overseas offer counts.' : '') +
        (all.some(o => !comparable(o)) ? ` ${all.filter(o => !comparable(o)).length} left out as far too cheap to be the product (under a third of the typical UK price).` : '') +
        (failed.length ? ` eBay didn't answer for ${failed.join(', ')}.` : ''),
    };
  },
};
