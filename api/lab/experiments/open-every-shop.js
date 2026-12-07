// Experiment: an "Open every shop" button.
// One tap opens each shop's OWN search page for the item, so the shopper compares everywhere themselves. NoLag copies nothing:
// no prices or stock are read from the shops, it only builds links. UK shops come first (with whether they can still deliver to
// the postcode today, from the shop rules file); overseas shops come from the private supplier list, already translated.
// Publishing plan: UK shops on the live site first; overseas links only once JP puts the supplier database live.
import { httpsUrl, withTimeout } from './lib.js';
import { kindsOf, pickShops } from './no-match-rescue.js';

const AMAZON_TAG = 'jpfsystems-21';
// Each shop's own search page, the same links the live site uses (food-delivery apps are parked for now).
export const UK_SHOPS = [
  { id: 'argos', name: 'Argos', url: q => `https://www.argos.co.uk/search/${encodeURIComponent(q.trim().toLowerCase().replace(/\s+/g, '-'))}/` },
  { id: 'amazon', name: 'Amazon', url: q => `https://www.amazon.co.uk/s?k=${encodeURIComponent(q)}&tag=${AMAZON_TAG}` },
  { id: 'currys', name: 'Currys', url: q => `https://www.currys.co.uk/search?q=${encodeURIComponent(q)}` },
  { id: 'johnlewis', name: 'John Lewis', url: q => `https://www.johnlewis.com/search?search-term=${encodeURIComponent(q)}` },
  { id: 'boots', name: 'Boots', url: q => `https://www.boots.com/sitesearch?searchTerm=${encodeURIComponent(q)}` },
  { id: 'ebay', name: 'eBay UK', url: q => `https://www.ebay.co.uk/sch/i.html?_nkw=${encodeURIComponent(q)}`, note: 'Sellers across the UK' },
];
// Honest counts (added 6 Dec): findings showed 6 of 12 overseas links only open a home page and 11 of 12 UK routes aren't checked,
// yet the verdict said "each on its own search page". A link counts as a search page only when it carries the searched words.
// Overseas shops are now ordered so checked UK routes and real search pages come first, before the list is cut to 12.
export function isHomePage(url) {
  try { const u = new URL(url); return (u.pathname === '/' || u.pathname === '') && !u.search; } catch { return true; }
}
const ROUTE_RANK = { direct: 0, proxy: 1, forwarder: 1 };
export function rankAbroad(list) {
  return list.map((m, i) => ({ m, i, r: (ROUTE_RANK[m.route] ?? 2) * 2 + (isHomePage(m.url) ? 1 : 0) })).sort((a, b) => a.r - b.r || a.i - b.i).map(x => x.m);
}

// Added 6 Dec (20:35): what each UK shop sells, so a search only opens the shops that sell that kind of thing. Wider than the
// no-match list on purpose (Argos also sells baby, sports, beauty, gift and DIY items), because dropping a shop that does sell the
// item is worse than opening one extra tab. Currys only counts for home searches that are also electronics (kettles, heaters).
const SELLS = { argos: 'electronics,home,toys,baby,sports,beauty,gifts,diy', amazon: 'everything', currys: 'electronics', ebay: 'everything',
  // Changed 6 Dec (22:35): John Lewis also sells sportswear, trainers and fitness kit; the 22:17 "running shoes" trial left it out.
  johnlewis: 'home,electronics,toys,beauty,baby,gifts,sports', boots: 'health,beauty,baby,gifts' };
export function shopFits(id, kinds) {
  if (!kinds.length) return true;
  const sells = (SELLS[id] || 'everything').split(',');
  return sells.includes('everything') || sells.some(x => kinds.includes(x));
}

// Added 6 Dec (23:35): the 23:17 "matcha" trial opened only Amazon and eBay in the UK, because none of the 6 big shops sells food,
// while the no-match links already knew two checked next-day tea and cookware shops (Sous Chef, Brew Tea Company). When the kind of
// item is clear, up to 2 checked UK specialist shops from the source finder's list are added after the big shops. Most open only on
// their home page (their search page isn't confirmed yet), so they are marked that way, with their order-by time and fee.
const MAX_SPECIALISTS = 2;
export function ukSpecialists(q, kinds, routes) {
  if (!kinds.length) return [];
  const builtIn = new Set(UK_SHOPS.map(s => s.id));
  return pickShops(q, kinds, routes).filter(l => !builtIn.has(l.id)).slice(0, MAX_SPECIALISTS)
    .map(l => ({ id: l.id, name: l.name, url: l.url, note: l.delivery || '', specialist: true, ...(l.homeOnly ? { homeOnly: true } : {}) }));
}

const STATE = { open: 'Can still deliver today', maybe: 'Maybe today in some areas', after_cutoff: 'Today’s orders have closed', not_open_yet: 'Not open yet',
  closed: 'Closed today', not_here: 'Doesn’t deliver here' };

export const WAIT_MS = 3000;

export default {
  id: 'open-every-shop',
  async run({ env, q, area, live }) {
    // Added 7 Dec (00:35): the 00:17 "hdmi cable" trial took 10 seconds (others under 3), waiting on the live engine. A button that
    // opens shops must feel instant, so each look-up gets at most WAIT_MS; if it's late the shops still open, just without that part.
    const late = [];
    const [svc, sup] = await Promise.all([
      withTimeout(live('/services?area=' + encodeURIComponent(area || '')), WAIT_MS, () => late.push('delivery times')),
      withTimeout(live('/suppliers?q=' + encodeURIComponent(q) + (env.REPORT_KEY ? '&key=' + encodeURIComponent(env.REPORT_KEY) : '')), WAIT_MS, () => late.push('overseas shops')),
    ]);
    const states = new Map(((svc && svc.services) || []).map(s => [s.id, s]));
    // Added 6 Dec (20:35): every trial so far opened the same 6 UK shops whatever was searched, so "printer ink" opened Boots and
    // "scented candle" opened Currys. When the kind of item is clear, shops that don't sell it are left out (Amazon and eBay always stay).
    // If the kind isn’t clear, all 6 still open.
    const kinds = kindsOf(q);
    const fitting = UK_SHOPS.filter(s => shopFits(s.id, kinds));
    const ukShops = fitting.length ? fitting : UK_SHOPS, leftOut = UK_SHOPS.filter(s => !ukShops.includes(s)).map(s => s.name);
    const uk = ukShops.map(s => {
      const st = states.get(s.id);
      const note = !st ? '' : st.kind === 'next_day' && st.state === 'open' ? 'Order now for tomorrow' : STATE[st.state] || st.why || '';
      return { id: s.id, name: s.name, url: s.url(q), note: s.note || note, here: !st || st.state !== 'not_here' };
    }).filter(s => s.here).map(({ here, ...s }) => s);
    let routes = [];
    if (kinds.length && env.DB) {
      try { routes = (await env.DB.prepare('SELECT id, name, market, sells, search_url, hidden, status, delivery, site, cutoff, fee, notes FROM shop_routes').all()).results || []; } catch { /* table not there */ }
    }
    const extra = ukSpecialists(q, kinds, routes);
    uk.push(...extra);
    const abroad = ((sup && sup.matches) || []).map(m => ({ id: m.id, name: m.name, market: m.marketName, url: httpsUrl(m.searchLink), searchedFor: m.searchedFor,
      route: m.route, routeNote: m.route === 'direct' ? 'Ships to the UK' : m.route === 'proxy' || m.route === 'forwarder' ? 'Through ' + ((m.via || []).join(', ') || 'a buying service') : m.route === 'none' ? 'Doesn’t reach the UK' : 'Route not checked yet' }))
      .filter(m => m.url && m.route !== 'none');
    const shown = rankAbroad(abroad).slice(0, 12).map(m => ({ ...m, homeOnly: isHomePage(m.url) }));
    const home = shown.filter(m => m.homeOnly).length, checked = shown.filter(m => m.route in ROUTE_RANK).length;
    return {
      ok: true, uk, abroad: shown,
      summary: { found: uk.length + shown.length, uk: uk.length, ukSpecialists: extra.length, ukLeftOut: leftOut.length, guessedKind: kinds.length ? 1 : 0, abroad: shown.length, abroadHomeOnly: home, abroadRouteChecked: checked, abroadAvailable: abroad.length, lateParts: late.length },
      verdict: `${uk.length} UK shop${uk.length === 1 ? '' : 's'} would open on ${uk.length === 1 ? 'its' : 'their'} own search page` +
        (shown.length ? `, plus ${shown.length} overseas shop${shown.length === 1 ? '' : 's'}: ${shown.length - home} on a search page and ${home} only on a home page; ${checked} of ${shown.length} ha${checked === 1 ? 's' : 've'} a checked way to reach the UK.` : '; no overseas shop fits.') +
        (extra.length ? ` That includes ${extra.length} specialist UK shop${extra.length === 1 ? '' : 's'} (${extra.map(e => e.name).join(', ')})${extra.some(e => e.homeOnly) ? ', opening on the home page where the search page isn’t confirmed' : ''}.` : '') +
        (leftOut.length ? ` Left out ${leftOut.join(', ')}, which ${leftOut.length === 1 ? 'doesn’t' : 'don’t'} sell ${kinds.join(' or ')} items.` : '') +
        (sup && sup.locked ? ' Overseas shops are hidden: the lab couldn’t unlock the private supplier list.' : '') +
        (late.length ? ` Didn’t wait for ${late.join(' and ')}: the look-up took over ${WAIT_MS / 1000} seconds, so those are left out this time.` : ''),
    };
  },
};
