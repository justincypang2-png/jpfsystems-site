// Experiment: an "Open every shop" button.
// One tap opens each shop's OWN search page for the item, so the shopper compares everywhere themselves. NoLag copies nothing:
// no prices or stock are read from the shops, it only builds links. UK shops come first (with whether they can still deliver to
// the postcode today, from the shop rules file); overseas shops come from the private supplier list, already translated.
// Publishing plan: UK shops on the live site first; overseas links only once JP puts the supplier database live.
import { httpsUrl } from './lib.js';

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

const STATE = { open: 'Can still deliver today', maybe: 'Maybe today in some areas', after_cutoff: 'Today’s orders have closed', not_open_yet: 'Not open yet',
  closed: 'Closed today', not_here: 'Doesn’t deliver here' };

export default {
  id: 'open-every-shop',
  async run({ env, q, area, live }) {
    const [svc, sup] = await Promise.all([
      live('/services?area=' + encodeURIComponent(area || '')).catch(() => null),
      live('/suppliers?q=' + encodeURIComponent(q) + (env.REPORT_KEY ? '&key=' + encodeURIComponent(env.REPORT_KEY) : '')).catch(() => null),
    ]);
    const states = new Map(((svc && svc.services) || []).map(s => [s.id, s]));
    const uk = UK_SHOPS.map(s => {
      const st = states.get(s.id);
      const note = !st ? '' : st.kind === 'next_day' && st.state === 'open' ? 'Order now for tomorrow' : STATE[st.state] || st.why || '';
      return { id: s.id, name: s.name, url: s.url(q), note: s.note || note, here: !st || st.state !== 'not_here' };
    }).filter(s => s.here).map(({ here, ...s }) => s);
    const abroad = ((sup && sup.matches) || []).map(m => ({ id: m.id, name: m.name, market: m.marketName, url: httpsUrl(m.searchLink), searchedFor: m.searchedFor,
      route: m.route, routeNote: m.route === 'direct' ? 'Ships to the UK' : m.route === 'proxy' || m.route === 'forwarder' ? 'Through ' + ((m.via || []).join(', ') || 'a buying service') : m.route === 'none' ? 'Doesn’t reach the UK' : 'Route not checked yet' }))
      .filter(m => m.url && m.route !== 'none');
    const shown = rankAbroad(abroad).slice(0, 12).map(m => ({ ...m, homeOnly: isHomePage(m.url) }));
    const home = shown.filter(m => m.homeOnly).length, checked = shown.filter(m => m.route in ROUTE_RANK).length;
    return {
      ok: true, uk, abroad: shown,
      summary: { found: uk.length + shown.length, uk: uk.length, abroad: shown.length, abroadHomeOnly: home, abroadRouteChecked: checked, abroadAvailable: abroad.length },
      verdict: `${uk.length} UK shop${uk.length === 1 ? '' : 's'} would open on ${uk.length === 1 ? 'its' : 'their'} own search page` +
        (shown.length ? `, plus ${shown.length} overseas shop${shown.length === 1 ? '' : 's'}: ${shown.length - home} on a search page and ${home} only on a home page; ${checked} of ${shown.length} ha${checked === 1 ? 's' : 've'} a checked way to reach the UK.` : '; no overseas shop fits.') +
        (sup && sup.locked ? ' Overseas shops are hidden: the lab couldn’t unlock the private supplier list.' : ''),
    };
  },
};
