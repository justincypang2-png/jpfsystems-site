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
