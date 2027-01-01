// The numbers behind HQ and the pitch page, kept cheap.
//
// Why (1 Jan 2027): counting the products table means reading every row of it (191,730 that day), and HQ did it three times
// on every refresh, once a minute while it was open. Cloudflare's free plan stops EVERY query for the rest of the day, search
// included, after 5 million row reads (developers.cloudflare.com/d1/platform/pricing, enforced since 1 Sep 2026), so about
// nine minutes of HQ could have taken search down until midnight. Nothing in this file reads a big table on a page view.

// ---------- what the product files hold, counted once and saved ----------
// One row in lab_cache. The product import rewrites it after every full load; a page view only reads it. If it is missing or
// over 26 hours old (the import hasn't run for a day), one reader counts again and saves it for everyone else.
export const CATALOGUE_KEY = 'hq|catalogue';
export const CATALOGUE_MAX_AGE = 26 * 3600e3;
// The hidden test shop's made-up items are left out: this number is shown to people.
export const COUNT_SQL = "SELECT shop AS name, COUNT(*) AS n, SUM(id LIKE 'local:%') AS local FROM products WHERE id NOT LIKE 'direct:nolag-test%' GROUP BY shop ORDER BY n DESC";
export const SAVE_SQL = "INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES ('hq|catalogue', ?, ?)";
// rows: what COUNT_SQL returned. old: the last saved value, whose list of recent import times is carried on.
export function catalogueOf(rows, old, now = Date.now(), ranNow = false) {
  const shops = (rows || []).map(r => ({ name: r.name, n: Number(r.n) || 0, local: Number(r.local) || 0 }));
  const runs = [...((old && old.runs) || []), ...(ranNow ? [new Date(now).toISOString()] : [])].filter(t => now - Date.parse(t) < CATALOGUE_MAX_AGE).slice(-60);
  const local = shops.reduce((a, s) => a + s.local, 0);
  return { counted: new Date(now).toISOString(), products: shops.reduce((a, s) => a + s.n, 0) - local, local,
    shops: shops.filter(s => s.n > s.local).map(({ name, n }) => ({ name, n })), runs };
}
let MEM = null, MEM_T = 0; // this copy of the engine's memory, in case the day's saves are used up and the row can't be kept
export function forgetCatalogue() { MEM = null; MEM_T = 0; } // for tests
export async function catalogueNow(env, now = Date.now()) {
  if (MEM && now - MEM_T < 10 * 60e3) return MEM;
  const all = async (sql, ...a) => { const st = env.DB.prepare(sql); return ((await (a.length ? st.bind(...a) : st).all()).results) || []; };
  let old = null;
  try { const r = (await all('SELECT v FROM lab_cache WHERE k = ?', CATALOGUE_KEY))[0]; old = r ? JSON.parse(r.v) : null; } catch {}
  const keep = v => { MEM = v; MEM_T = now; return v; };
  if (old && now - Date.parse(old.counted) < CATALOGUE_MAX_AGE) return keep(old);
  try {
    const v = catalogueOf(await all(COUNT_SQL), old, now);
    try { await env.DB.prepare(SAVE_SQL).bind(new Date(now).toISOString(), JSON.stringify(v)).run(); } catch { /* saves refused today: memory still holds it */ }
    return keep(v);
  } catch { return old; }
}

// ---------- the Progress rows, with real visitor counts ----------
// One row a day is written just after midnight, when that day has had no visitors yet. Until 1 Jan 2027 the code also asked the
// visitor log for a column it doesn't have ("kind"; it is "type"), so searches and clicks always read 0. They are now counted
// from the log itself whenever the rows are read, which also puts the days already past right.
const list = env => async (sql, ...a) => { try { const st = env.DB.prepare(sql); return ((await (a.length ? st.bind(...a) : st).all()).results) || []; } catch { return []; } };
export async function visitDays(env) {
  return (await list(env)("SELECT substr(ts, 1, 10) AS day, SUM(type = 'search') AS searches, SUM(type = 'click') AS clicks FROM events WHERE type IN ('search', 'click') GROUP BY substr(ts, 1, 10) ORDER BY day"))
    .map(r => ({ day: r.day, searches: Number(r.searches) || 0, clicks: Number(r.clicks) || 0 }));
}
export async function statRows(env, limit = 400) {
  const [rows, visits] = await Promise.all([list(env)('SELECT * FROM daily_stats ORDER BY day DESC LIMIT ?', limit), visitDays(env)]);
  const by = new Map(visits.map(v => [v.day, v]));
  return rows.map(r => ({ ...r, searches: (by.get(r.day) || {}).searches || 0, shop_clicks: (by.get(r.day) || {}).clicks || 0 }));
}

// ---------- /pulse: everything the charts need, in one small answer ----------
// Saved for 30 minutes (the same beat as the watchdog), so a page that many people open costs the database one row each.
// Counts only: no shop names a shop hasn't agreed to, nothing about a visitor, nothing that is waiting for JP.
export const PULSE_KEY = 'hq|pulse';
const PULSE_AGE = 30 * 60e3, HOUR = 3600e3;
// Each background job, in plain words, and what one unit of its work is.
const JOBS = [
  ['checks', 'Checks every part of itself', 'full check', 'full checks'],
  ['trials', 'Tests new ideas on real searches', 'test search', 'test searches'],
  ['shops', 'Finds and checks UK shops', 'shop checked', 'shops checked'],
  ['build', 'Improves its own code', 'step logged', 'steps logged'],
  ['prices', 'Reads prices at shops that allow it', 'shop read', 'shops read'],
  ['rules', 'Re-reads each shop’s rules', 'shop’s rules read', 'shops’ rules read'],
  ['files', 'Loads partner shops’ product files', 'load', 'loads'],
  ['overseas', 'Researches overseas suppliers', 'fact updated', 'facts updated'],
];
let PMEM = null;
export function forgetPulse() { PMEM = null; } // for tests
export async function pulse(env, now = Date.now()) {
  const fresh = p => p && now - Date.parse(p.ts) < PULSE_AGE && now >= Date.parse(p.ts) - 60e3;
  if (fresh(PMEM)) return PMEM;
  const all = list(env);
  try { const r = (await all('SELECT v FROM lab_cache WHERE k = ?', PULSE_KEY))[0], p = r && JSON.parse(r.v); if (fresh(p)) return (PMEM = p); } catch {}

  const from = Math.floor(now / HOUR) * HOUR - 23 * HOUR, since = new Date(from).toISOString(), day0 = since.slice(0, 10);
  const byHour = (table, col, count, where = '') => all(`SELECT substr(replace(${col}, ' ', 'T'), 1, 13) AS h, ${count} AS n FROM ${table} WHERE ${col} >= ?${where} GROUP BY substr(replace(${col}, ' ', 'T'), 1, 13)`, day0);
  const [cat, days, visits, checks, deep, rules, shops, overseas, tests, trials, found, build, prices, scanned, facts] = await Promise.all([
    catalogueNow(env, now), statRows(env), visitDays(env),
    all("SELECT ts, run, name, status, detail FROM checks WHERE ts >= ? AND name != 'deep' ORDER BY ts", since),
    all("SELECT ts, status, detail FROM checks WHERE ts >= ? AND name = 'deep' ORDER BY ts DESC LIMIT 1", new Date(now - 4 * 864e5).toISOString()),
    all("SELECT json_extract(v, '$.overall') AS o, COUNT(*) AS n FROM lab_cache WHERE k LIKE 'permscan|%' AND k != 'permscan|summary' GROUP BY json_extract(v, '$.overall')"),
    all("SELECT COUNT(*) AS n, SUM(status = 'checked' AND delivery IN ('same_day', 'next_day')) AS fast FROM shop_routes"),
    all('SELECT COUNT(*) AS n FROM suppliers'),
    all('SELECT status, COUNT(*) AS n FROM experiments GROUP BY status'),
    byHour('lab_runs', 'ts', 'COUNT(*)'), byHour('shop_routes', 'checked', 'COUNT(*)'),
    byHour('lab_log', 'ts', 'COUNT(*)', " AND who IN ('Claude', 'Sprint', 'Overnight')"),
    byHour('tracker_runs', 'ts', 'COUNT(DISTINCT shop)'),
    byHour('lab_cache', 'ts', 'COUNT(*)', " AND k LIKE 'permscan|%' AND k != 'permscan|summary'"),
    byHour('supplier_changes', 'ts', 'COUNT(*)'),
  ]);
  const n = v => Number(v) || 0;
  const slot = t => Math.floor((Date.parse(t) - from) / HOUR);
  const hours = rows => { const a = Array(24).fill(0); rows.forEach(r => { const i = slot(r.h + ':00:00Z'); if (i >= 0 && i < 24) a[i] += n(r.n); }); return a; };
  const runs = new Map(); // one entry per half-hourly check: the worst result of its parts
  for (const c of checks) { const r = runs.get(c.run) || { ts: c.ts, s: 'ok' };
    if (c.status === 'fail' || (c.status === 'warn' && r.s === 'ok')) r.s = c.status; runs.set(c.run, r); }
  const real = checks.filter(c => c.status !== 'info');
  const work = { checks: hours([...runs.values()].map(r => ({ h: r.ts.slice(0, 13), n: 1 }))), trials: hours(trials), shops: hours(found), build: hours(build), prices: hours(prices),
    rules: hours(scanned), files: hours(((cat && cat.runs) || []).map(t => ({ h: t.slice(0, 13), n: 1 }))), overseas: hours(facts) };
  const speed = checks.filter(c => c.name === 'search').map(c => { const m = String(c.detail || '').match(/^"(.+)": \d+ products in (\d+) ms/); return m && { ts: c.ts, ms: Number(m[2]), q: m[1] }; }).filter(Boolean);
  const sorted = speed.map(s => s.ms).sort((a, b) => a - b);
  const last = days[0] || null, feed = cat ? cat.products : null, rule = Object.fromEntries(rules.map(r => [r.o, n(r.n)])), test = Object.fromEntries(tests.map(r => [r.status, n(r.n)]));
  const d = deep[0] ? { ts: deep[0].ts, ok: deep[0].status === 'ok', checks: n((String(deep[0].detail).match(/^(\d+) engine checks passed/) || [])[1]), steps: (String(deep[0].detail).match(/(\d+ of \d+)\s*$/) || [])[1] || null } : null;
  const p = {
    ts: new Date(now).toISOString(),
    now: {
      day: last ? last.day : null, // the day the own-engine numbers were counted, just after midnight
      own: last ? n(last.engine_products) : null, ownInStock: last && last.in_stock != null ? n(last.in_stock) : null, ownShops: last ? n(last.engine_shops) : null,
      feed, feedShops: cat ? cat.shops.length : null, // every product in a partner's file is in stock: the import leaves the rest out
      products: last && feed != null ? n(last.engine_products) + feed : null, inStock: last && last.in_stock != null && feed != null ? n(last.in_stock) + feed : null,
      prices: last ? n(last.price_rows) : null, shops: n((shops[0] || {}).n), fast: n((shops[0] || {}).fast), overseas: n((overseas[0] || {}).n),
      allowed: rule.green || 0, partly: rule.amber || 0, refused: rule.red || 0, live: last ? n(last.direct_shops) : 0 },
    // Today's row was written just after midnight; the two shop counts are cheap, so today shows them as they are now and agrees with "now" above
    days: days.slice().reverse().map(r => { const today = r.day === new Date(now).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
      return { day: r.day, products: n(r.engine_products), shops: today && shops[0] ? n(shops[0].n) : n(r.vendors), allowed: today && rules.length ? rule.green || 0 : n(r.green), prices: n(r.price_rows) }; }),
    visits,
    hours: { from: since, rows: JOBS.map(([id, name, one, many]) => ({ id, name, one, many, n: work[id] })) },
    health: { uptime: real.length ? Math.round((1000 * real.filter(c => c.status !== 'fail').length) / real.length) / 10 : null, checks: real.length, runs: [...runs.values()].map(r => [r.ts, r.s]) },
    speed: { typical: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null, runs: speed },
    tests: d, ideas: { waiting: test.ready || 0, testing: (test.testing || 0) + (test.building || 0), queued: test.idea || 0, live: test.published || 0 },
  };
  try { await env.DB.prepare("INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES ('hq|pulse', ?, ?)").bind(p.ts, JSON.stringify(p)).run(); } catch { /* saves refused today: memory still holds it */ }
  return (PMEM = p);
}
