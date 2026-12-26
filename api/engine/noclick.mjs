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

// ---------- Why did nobody click? (published from the Sandbox experiment "no-click-why", approved by JP in HQ on 26 Dec 2026) ----------
// Once an hour (the live engine's :17 timer, wrangler.toml) ONE search from this week's no-click list is run again through the
// live search, exactly as the Sandbox did 14-26 Dec (about 115 trial runs, all under 7 seconds, costing nothing): how many
// results are the real thing, how many arrive by tomorrow, the cheapest, one plain likely reason, and next-day shops from the
// source finder's list that could fill the gap. The answer is saved (one row per search, so one row write an hour) and HQ's
// "Searches nobody clicked" box shows it next to each search. Nothing changes on the public site; the internal searches are not
// logged as shopper searches (only the website's /e beacon writes events).
import { look, reasonFor, shorterSearch, nextDayLeads, pickNext } from '../lab/experiments/no-click-why.js';
import { buildList } from '../lab/experiments/no-click-list.js';

export const checkKey = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 60);
const KEEP_MS = 14 * 864e5;

// live(path) -> the live search's JSON. Returns what was saved, or { skipped } with a plain reason.
export async function checkOneNoClick(env, live, at = new Date()) {
  const db = env.DB, since = new Date(at.getTime() - 7 * 864e5).toISOString();
  const searches = (await db.prepare("SELECT typed, understood, results, area FROM events WHERE type = 'search' AND ts >= ?").bind(since).all()).results || [];
  const clicks = (await db.prepare("SELECT understood FROM events WHERE type = 'click' AND ts >= ?").bind(since).all()).results || [];
  const list = buildList(searches, clicks), todo = [...list.noClick, ...list.nothingFound];
  if (!todo.length) return { skipped: 'No search in the last 7 days went without a click.' };
  let recent = [];
  try { recent = ((await db.prepare('SELECT ts, search FROM noclick_checks WHERE ts >= ?').bind(new Date(at.getTime() - 864e5).toISOString()).all()).results || []).map(r => ({ ts: r.ts, summary: JSON.stringify({ search: r.search }) })); } catch { recent = []; }
  const pick = pickNext(todo, recent, at);
  const res = await live('/search?q=' + encodeURIComponent(pick.search)).catch(() => null);
  if (!res || !Array.isArray(res.products)) return { skipped: `The live search didn’t answer for “${pick.search}”.` };
  const seen = look(pick.search, res.products);
  let shorter = null;
  const sq = !seen.results ? shorterSearch(pick.search) : null;
  if (sq) {
    const r2 = await live('/search?q=' + encodeURIComponent(sq)).catch(() => null);
    if (r2 && Array.isArray(r2.products)) { const l = look(sq, r2.products); shorter = { q: sq.slice(0, 40), real: l.real, fast: l.fast }; }
  }
  let leads = [];
  if (!seen.fast) {
    try { leads = nextDayLeads(pick.search, (await db.prepare('SELECT id, name, market, delivery, status, direct_fit, hidden, notes FROM shop_routes').all()).results || []); } catch { leads = []; }
  }
  const reason = reasonFor(seen, pick.maxResults, shorter, leads);
  const nums = { real: seen.real, parts: seen.parts, fast: seen.fast, slow: seen.slow, noDate: seen.noDate, cheapest: seen.cheapest, cheapestFast: seen.cheapestFast, from: seen.from, leads: leads.length };
  const ts = at.toISOString();
  await db.prepare('INSERT OR REPLACE INTO noclick_checks (k, search, ts, reason, nums) VALUES (?, ?, ?, ?, ?)').bind(checkKey(pick.search), String(pick.search).slice(0, 80), ts, reason, JSON.stringify(nums)).run();
  // Old answers are only cleared when there are some, so a quiet week costs no extra writes.
  try { await db.prepare('DELETE FROM noclick_checks WHERE ts < ?').bind(new Date(at.getTime() - KEEP_MS).toISOString()).run(); } catch { /* keep going */ }
  return { search: pick.search, ts, reason, ...nums };
}

// The report HQ reads, with the latest check (from the last 7 days) next to each search.
export async function noClickReportChecked(env, days = 7) {
  const rep = await noClickReport(env, days);
  let rows = [];
  try { rows = (await env.DB.prepare('SELECT k, ts, reason, nums FROM noclick_checks WHERE ts >= ?').bind(new Date(Date.now() - days * 864e5).toISOString()).all()).results || []; } catch { rows = []; }
  const by = new Map(rows.map(r => { let n = {}; try { n = JSON.parse(r.nums || '{}'); } catch { n = {}; } return [r.k, { ts: r.ts, reason: String(r.reason || '').replace(/[<>]/g, ''), ...n }]; }));
  const add = r => ({ ...r, checked: by.get(checkKey(r.search)) || null });
  return { ...rep, noClick: rep.noClick.map(add), nothingFound: rep.nothingFound.map(add) };
}
