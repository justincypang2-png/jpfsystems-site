// Experiment: a weekly list of searches nobody clicked, for JP in HQ.
// Why: in the week to 6 Dec there were 18 searches but only 2 clicks to shops; "PS5 DualSense controller" (4 times) and "PS5 console"
// (3 times) showed results but got no click, and nothing in HQ pointed that out.
// How: reads only NoLag's own anonymous search log (the events table) for the last 7 days. A search counts as clicked when a click
// in the same week was on that same search (clicks record what was searched, not who searched). Nothing outside NoLag is called,
// it costs nothing, and the search typed in Try only changes the last line (was that search in the list?).
// Publishing plan: a "Searches nobody clicked" box in HQ with this list. Nothing changes on the public site.
import { cleanText } from './lib.js';

const WEEK_MS = 7 * 864e5, MAX_ROWS = 10;
const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

// Plain reason for a search that showed results but got no click, based only on how many results it showed.
export function hintFor(r) {
  if (!r.withResults) return 'Found nothing, so there was nothing to click.';
  const some = r.withResults < r.times ? ` and ${r.times - r.withResults} of ${r.times} times it found nothing` : '';
  if (r.maxResults <= 1) return `Never showed more than 1 result${some}: too little choice is the likeliest reason.`;
  if (r.maxResults <= 3) return `Showed at most ${r.maxResults} results${some}: probably too few, or the price or delivery didn’t suit.`;
  return `Showed up to ${r.maxResults} results${some}: the results may not have been what was wanted.`;
}

// rows: search events { understood|typed, results, area }; clicks: click events { understood }. Pure, so it can be tested on its own.
export function buildList(searches, clicks) {
  const clicked = new Map();
  for (const c of clicks) { const k = norm(c.understood); if (k) clicked.set(k, (clicked.get(k) || 0) + 1); }
  const by = new Map();
  for (const s of searches) {
    const k = norm(s.understood || s.typed);
    if (!k) continue;
    const row = by.get(k) || { search: cleanText(s.understood || s.typed, 80), times: 0, withResults: 0, maxResults: 0, areas: new Set(), clicks: clicked.get(k) || 0 };
    row.times++;
    const n = Number(s.results) || 0;
    if (n > 0) row.withResults++;
    row.maxResults = Math.max(row.maxResults, n);
    if (s.area) row.areas.add(String(s.area).slice(0, 8));
    by.set(k, row);
  }
  // Added 6 Dec: a plain likely reason, from what the log already holds. "PS5 console" was searched 5 times this week and showed
  // just 1 result each time (once none), so too little choice is the likeliest reason nobody clicked.
  const all = [...by.values()].map(r => ({ ...r, areas: [...r.areas].slice(0, 5), hint: hintFor(r) }));
  const sort = (a, b) => b.times - a.times || a.search.localeCompare(b.search);
  // Showed something, nobody clicked: the shopper saw results and still left.
  const noClick = all.filter(r => r.clicks === 0 && r.withResults > 0).sort(sort);
  // Found nothing at all: a different problem (no source sells it), listed separately.
  const nothingFound = all.filter(r => r.clicks === 0 && r.withResults === 0).sort(sort);
  return { noClick, nothingFound, clickedSearches: all.filter(r => r.clicks > 0).length, distinct: all.length };
}

export default {
  id: 'no-click-list',
  async run({ env, q }) {
    const since = new Date(Date.now() - WEEK_MS).toISOString();
    let searches, clicks;
    try {
      searches = (await env.DB.prepare("SELECT typed, understood, results, area FROM events WHERE type = 'search' AND ts >= ?").bind(since).all()).results || [];
      clicks = (await env.DB.prepare("SELECT understood FROM events WHERE type = 'click' AND ts >= ?").bind(since).all()).results || [];
    } catch { return { ok: false, error: 'The lab couldn’t read the search log.' }; }
    const list = buildList(searches, clicks);
    const total = searches.length, lost = list.noClick.reduce((s, r) => s + r.times, 0), empty = list.nothingFound.reduce((s, r) => s + r.times, 0);
    const mine = norm(q) && [...list.noClick, ...list.nothingFound].find(r => norm(r.search) === norm(q));
    const thin = list.noClick.filter(r => r.maxResults <= 1);
    const top = list.noClick.slice(0, 3).map(r => `“${r.search}” (${r.times}×)`).join(', ');
    return {
      ok: true,
      noClick: list.noClick.slice(0, MAX_ROWS), nothingFound: list.nothingFound.slice(0, MAX_ROWS),
      summary: { found: list.noClick.length, searches: total, clicks: clicks.length, distinct: list.distinct, searchesNoClick: lost, searchesNothingFound: empty, oneResultOnly: thin.length },
      verdict: !total ? 'No searches in the last 7 days, so the list is empty.'
        : `Last 7 days: ${total} search${total === 1 ? '' : 'es'}, ${clicks.length} click${clicks.length === 1 ? '' : 's'} to shops. ` +
          `${list.noClick.length} different search${list.noClick.length === 1 ? '' : 'es'} showed results but got no click` + (top ? ` (top: ${top})` : '') +
          `; ${list.nothingFound.length} found nothing at all.` +
          (thin.length ? ` ${thin.length} of the no-click searches never showed more than 1 result (${thin.slice(0, 3).map(r => `“${r.search}”`).join(', ')}), so too little choice is the likeliest reason.` : '') +
          (q ? (mine ? ` “${cleanText(q, 60)}” is on the list.` : ` “${cleanText(q, 60)}” isn’t on the list.`) : ''),
    };
  },
};
