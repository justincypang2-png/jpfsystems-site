// Experiment: why did nobody click? For one search on the weekly no-click list, run it again through the live search and say
// what a shopper would see now: how many results are the real thing (not a case or a part), how many arrive today or tomorrow,
// and the cheapest of each, with one plain likely reason.
// Why: in the 7 days to 14 Dec only one search led to a click; "ps5 dualsense controller" was searched 3 times, showed at most
// 2 results and got no click, and "hair dryer" and "calpol" showed 1 and 2 (events table, read in the 10:35 R&D run, 14 Dec).
// The published no-click list says that nobody clicked, and guesses why only from how many results were shown.
// How: reads NoLag's own anonymous search log (no shopper is identified), picks ONE no-click search per run (taking turns by the
// hour, so every search on the list gets looked at over a day), and asks the live search once — the same single call the
// no-match rescue already makes, so it stays well inside the Sandbox's allowance of outside calls. It costs nothing.
// Publishing plan: HQ's "Searches nobody clicked" box gets the reason next to each search. Nothing changes on the public site.
import { cleanText, isAccessory, wordsOf, r2 } from './lib.js';
import { buildList } from './no-click-list.js';

const WEEK_MS = 7 * 864e5;
const money = n => '£' + Number(n).toFixed(2);

// What a shopper sees for this search now. products: the live search's products ({ name, price, speed, shop, accessory }).
export function look(q, products) {
  const words = wordsOf(q);
  const all = (products || []).filter(p => p && p.name);
  const real = all.filter(p => !p.accessory && !isAccessory(String(p.name).toLowerCase(), words));
  const fast = real.filter(p => p.speed === 'today' || p.speed === 'tomorrow');
  const cheapest = list => { const ps = list.map(p => Number(p.price)).filter(n => n > 0); return ps.length ? r2(Math.min(...ps)) : null; };
  const shops = new Set(real.map(p => String(p.shop || '').toLowerCase()).filter(Boolean));
  return { results: all.length, real: real.length, parts: all.length - real.length, fast: fast.length, shops: shops.size,
    cheapest: cheapest(real), cheapestFast: cheapest(fast) };
}

// One plain likely reason, most serious first. shown = the most results the shopper actually saw that week.
export function reasonFor(s, shown) {
  if (!s.results) return 'The live search still finds nothing for it, so no shop NoLag reads sells it yet.';
  if (!s.real) return `All ${s.results} results are accessories or parts, not the thing itself.`;
  if (!s.fast) return `${s.real} real result${s.real === 1 ? '' : 's'}, but none arrives today or tomorrow, which is what NoLag promises.`;
  if (s.real <= 2) return `Only ${s.real} real result${s.real === 1 ? '' : 's'} (cheapest ${money(s.cheapest)}): too little choice to compare.`;
  if (shown != null && shown < s.real) return `Now ${s.real} real results (${s.fast} by tomorrow, from ${money(s.cheapestFast)}), more than the ${shown} shown that week, so it may already be better.`;
  return `${s.real} real results, ${s.fast} by tomorrow from ${money(s.cheapestFast)}: the results look fine, so price or the shops may not have suited.`;
}

export default {
  id: 'no-click-why',
  async run({ env, live, at = new Date() }) {
    const since = new Date(at.getTime() - WEEK_MS).toISOString();
    let searches, clicks;
    try {
      searches = (await env.DB.prepare("SELECT typed, understood, results, area FROM events WHERE type = 'search' AND ts >= ?").bind(since).all()).results || [];
      clicks = (await env.DB.prepare("SELECT understood FROM events WHERE type = 'click' AND ts >= ?").bind(since).all()).results || [];
    } catch { return { ok: false, error: 'The lab couldn’t read the search log.' }; }
    const list = buildList(searches, clicks);
    // Searches that found nothing are on the list too: "why" is then whether anything matches now.
    const todo = [...list.noClick, ...list.nothingFound];
    if (!todo.length) return { ok: true, summary: { found: 0, onList: 0 }, verdict: 'Every search in the last 7 days led to a click, or there were none, so there was nothing to check.' };
    const pick = todo[Math.floor(at.getTime() / 3600e3) % todo.length];
    let res = null;
    try { res = live ? await live('/search?q=' + encodeURIComponent(pick.search)) : null; } catch { res = null; }
    if (!res || !Array.isArray(res.products)) return { ok: false, error: `The live search didn’t answer for “${pick.search}”, so the lab couldn’t say why nobody clicked.`, summary: { onList: todo.length } };
    const seen = look(pick.search, res.products), reason = reasonFor(seen, pick.maxResults);
    return {
      ok: true,
      checked: { search: pick.search, times: pick.times, shownThen: pick.maxResults, ...seen, reason },
      summary: { found: seen.real, onList: todo.length, search: cleanText(pick.search, 60), times: pick.times, shownThen: pick.maxResults, ...seen },
      verdict: `Checked “${cleanText(pick.search, 60)}” (searched ${pick.times}× in 7 days, no click; at most ${pick.maxResults} shown then). ${reason}` +
        ` ${todo.length} search${todo.length === 1 ? '' : 'es'} on the list; one is checked each hour.`,
    };
  },
};
