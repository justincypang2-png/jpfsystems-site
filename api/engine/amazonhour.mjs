// Hourly Amazon prices (asked for by JP, 1 Jan 2027): once an hour, at a minute that changes from hour to hour, ask
// Amazon's official Creators API for a fixed set of searches and keep the answers (name, price, Prime, link) in the
// database, one row per search.
//
// Only the official API is used, never Amazon's website (hard rule 1), so nothing runs until the Creators API keys are
// saved (Amazon gives them after 10 sales in 30 days). Nothing here reaches shoppers: the rows are kept for JP, and
// showing them in search would be a Sandbox experiment first.
//
// Why a changing minute: JP asked for it to spread the load. The Worker timer fires at :11, :26, :41 and :56 (one timer
// entry, the account's fifth and last on the free plan) and each hour exactly one of those four does the work. They
// stay clear of the other machines: watchdog :00/:30, Sandbox trials and the no-click check :17, source finder :05,
// R&D :35, product feeds :47.
//
// Why one row per search and not one per product: Cloudflare's free plan counts every row written (100,000 a day for
// everything). 40 searches an hour is at most 960 row writes a day this way; a row per product would be ten times that.
//
// Amazon's rule the worker already follows (see "live products from Amazon" in worker.js): what the API returns may be
// kept at most 24 hours. So there is no price history here; rows older than 24 hours are deleted.

export const AMAZON_CRON = '11,26,41,56 * * * *';
export const SLOT_MINUTES = [11, 26, 41, 56];
const KEEP_MS = 24 * 3600e3;
const MAX_PER_RUN = 40;  // one sign-in + 40 searches stays under the free plan's 50 outside calls per run
const GAP_MS = 1100;     // Amazon allows a new Creators API account one request a second
const REAL_MAX = 10;     // shoppers' own recent searches go first

// Mainstream searches that fill the list up; shoppers' own searches of the last 7 days are added in front of them.
export const STAPLES = ['kettle', 'toaster', 'air fryer', 'hdmi cable', 'usb c cable', 'phone charger', 'power bank', 'headphones',
  'bluetooth speaker', 'laptop', 'monitor', 'printer ink', 'tv', 'phone case', 'electric toothbrush', 'hair dryer', 'desk lamp',
  'extension lead', 'vacuum cleaner', 'fan heater', 'coffee machine', 'water bottle', 'backpack', 'umbrella', 'board game',
  'baby wipes', 'nappies', 'dog food', 'scented candle', 'cordless drill'];

const norm = s => String(s || '').toLowerCase().replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);

// Which of the four timer minutes does the work in this hour. Scrambled so neighbouring hours differ without a pattern,
// but fixed for any one hour, so the four firings agree without having to talk to each other.
export function slotMinute(at) {
  const hour = Math.floor(at.getTime() / 3600e3);
  return SLOT_MINUTES[Math.imul(hour, 2654435761) >>> 30];
}

// The searches to keep fresh: shoppers' most-made searches of the last 7 days, then the staples, no repeats.
export async function queryList(env, at, allowed = () => true) {
  let real = [];
  try {
    real = ((await env.DB.prepare("SELECT lower(understood) AS q, COUNT(*) AS n FROM events WHERE type = 'search' AND ts >= ? AND results > 0 GROUP BY lower(understood) ORDER BY n DESC, q LIMIT 30")
      .bind(new Date(at.getTime() - 7 * 864e5).toISOString()).all()).results || []).map(r => norm(r.q));
  } catch { real = []; }
  real = real.filter(q => q.length >= 3 && allowed(q)).slice(0, REAL_MAX);
  return [...new Set([...real, ...STAPLES])];
}

const TABLE = 'CREATE TABLE IF NOT EXISTS amazon_searches (q TEXT PRIMARY KEY, ts TEXT, n INTEGER, items TEXT)';

// search(q) -> { ok, items } from Amazon's API. Returns what happened in plain words; never throws.
export async function amazonHour(env, search, at = new Date(), { on = true, allowed, gapMs = GAP_MS, force = false } = {}) {
  const due = slotMinute(at);
  if (!force && at.getUTCMinutes() !== due) return { skipped: `This hour's turn is at :${due}.` };
  if (!on) return { skipped: 'Waiting for the Amazon Creators API keys.' };
  const db = env.DB, max = Math.min(Number(env.AMAZON_HOURLY_MAX) || MAX_PER_RUN, MAX_PER_RUN);
  try {
    await db.prepare(TABLE).run(); // costs no row write once the table exists
    const have = new Map(((await db.prepare('SELECT q, ts FROM amazon_searches').all()).results || []).map(r => [r.q, r.ts]));
    // Never-fetched and oldest first, so a run that is cut short (as the Sandbox's :17 runs were on 27-28 Dec) picks up
    // next hour where this one stopped instead of always starving the same searches.
    const todo = (await queryList(env, at, allowed)).sort((a, b) => (have.get(a) || '').localeCompare(have.get(b) || '')).slice(0, max);
    let saved = 0, products = 0, failed = 0;
    for (const q of todo) {
      if (saved + failed && gapMs) await new Promise(r => setTimeout(r, gapMs));
      const res = await search(q).catch(() => null);
      // A refused or failed call must not wipe the last good answer, and three in a row means Amazon is saying stop.
      if (!res || !res.ok) { if (++failed >= 3) break; continue; }
      const items = res.items.map(p => ({ name: p.name, brand: p.brand || '', price: p.price, was: p.was || null, stock: p.stock || null,
        prime: !!p.prime, seller: p.seller || '', deal: p.deal || '', url: p.url, img: p.img || '' }));
      await db.prepare('INSERT OR REPLACE INTO amazon_searches (q, ts, n, items) VALUES (?, ?, ?, ?)').bind(q, new Date().toISOString(), items.length, JSON.stringify(items)).run();
      saved++; products += items.length; failed = 0;
    }
    // Amazon's 24-hour rule. Also drops searches that left the list. Deleting nothing writes nothing.
    await db.prepare('DELETE FROM amazon_searches WHERE ts < ?').bind(new Date(at.getTime() - KEEP_MS).toISOString()).run();
    return { ts: at.toISOString(), asked: todo.length, saved, products, ...(failed ? { failed } : {}) };
  } catch (e) {
    const msg = String(e && e.message || e);
    // The free plan's daily write allowance is spent: stop cleanly, tomorrow's first run carries on.
    return { skipped: /limit/i.test(msg) ? 'The database’s daily save allowance is used up; trying again next hour.' : 'Failed: ' + msg.slice(0, 120) };
  }
}
