// Searches nobody clicked: a weekly list for JP in HQ (Engine page). Published from the Sandbox experiment "no-click-list"
// after JP approved it in HQ on 7 Dec 2026. Reads only NoLag's own anonymous search log (events table); calls nothing outside.
const clean = (v, max) => String(v ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const MAX_ROWS = 10;

// Plain likely reason for a search nobody clicked, based only on how many results it showed.
export function hintFor(r) {
  if (!r.withResults) return 'Found nothing, so there was nothing to click.';
  const some = r.withResults < r.times ? ` and ${r.times - r.withResults} of ${r.times} times it found nothing` : '';
  if (r.maxResults <= 1) return `Never showed more than 1 result${some}: too little choice is the likeliest reason.`;
  if (r.maxResults <= 3) return `Showed at most ${r.maxResults} results${some}: probably too few, or the price or delivery didn’t suit.`;
  return `Showed up to ${r.maxResults} results${some}: the results may not have been what was wanted.`;
}

// searches: { typed, understood, results }; clicks: { understood }. Pure, so it can be tested on its own.
export function buildNoClick(searches, clicks) {
  const clicked = new Map();
  for (const c of clicks) { const k = norm(c.understood); if (k) clicked.set(k, (clicked.get(k) || 0) + 1); }
  const by = new Map();
  for (const s of searches) {
    const k = norm(s.understood || s.typed);
    if (!k) continue;
    const row = by.get(k) || { search: clean(s.understood || s.typed, 80), times: 0, withResults: 0, maxResults: 0, clicks: clicked.get(k) || 0 };
    row.times++;
    const n = Number(s.results) || 0;
    if (n > 0) row.withResults++;
    row.maxResults = Math.max(row.maxResults, n);
    by.set(k, row);
  }
  const all = [...by.values()].map(r => ({ ...r, hint: hintFor(r) }));
  const sort = (a, b) => b.times - a.times || a.search.localeCompare(b.search);
  const noClick = all.filter(r => r.clicks === 0 && r.withResults > 0).sort(sort);
  const nothingFound = all.filter(r => r.clicks === 0 && r.withResults === 0).sort(sort);
  return { searches: searches.length, clicks: clicks.length, noClick: noClick.slice(0, MAX_ROWS), nothingFound: nothingFound.slice(0, MAX_ROWS), noClickTotal: noClick.length, nothingFoundTotal: nothingFound.length };
}

export async function noClickReport(env, days = 7) {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const searches = (await env.DB.prepare("SELECT typed, understood, results FROM events WHERE type = 'search' AND ts >= ?").bind(since).all()).results || [];
  const clicks = (await env.DB.prepare("SELECT understood FROM events WHERE type = 'click' AND ts >= ?").bind(since).all()).results || [];
  return { days, ...buildNoClick(searches, clicks) };
}
