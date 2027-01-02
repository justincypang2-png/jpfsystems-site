// Vefra Lab: the sandbox's logic (the Cloudflare Worker "nolag-lab" in worker.js uses it), separate from the live search engine "nolag-api".
// Experiments are built and tried here. Nothing here is shown to shoppers, and a broken experiment can't break the live search.
// An experiment reaches the live site only after JP presses "Approve to publish" in Vefra HQ (which needs his control key);
// the background R&D run then builds it into the live engine with tests.
//   GET  /health                      : is the lab running, which keys it has (never the keys themselves)
//   GET  /experiments                 : every experiment, its latest trial results and the activity log
//   GET  /try/<id>?q=…&area=SE1       : run one experiment for one search, right now
//   POST /decide {key,id,decision,note} : JP's decision: approve (publish), not-now (set aside) or reject. Control key only.
//   POST /suggest {key,title,why}     : JP adds an experiment idea. Control key only.
// Once the control key (REPORT_KEY) exists, /experiments and /try need ?key=. Claude web search always needs it, because it costs money.
// Every morning it tries each experiment being tested on five sample searches, one per hour from 06:17 to 10:17 UTC, and saves the results.
import live from '../worker.js';
import { EXPERIMENTS } from './experiments/index.js';
import { cleanText, wordsOf, isAccessory } from './experiments/lib.js';
import { searchWords, variantsOf } from './experiments/own-engine.js';

const ALLOWED_ORIGINS = ['https://www.jpfsystems.co', 'https://jpfsystems.co'];

// Self-check (14 Dec, JP: the engine should find its own problems): when half or more of a trial's results carry an
// accessory or part word the search didn't ask for, the run says so, and the hourly research run reads it and acts.
// A word the search itself brings in (variantsOf: "extension lead" also tries "surge protector") counts as asked for:
// the 19:18 "extension lead" trials on 23 Dec said "3 of 4 results look like accessories" about three real Belkin surge
// protectors, an untrue warning in HQ. Exported so the test can run it on its own.
// It also judges names the way the engine's rank() does when a cable, lead or charger was searched: "Wireless charging
// Fast charging" describes a charger, not an accessory. The 07:17 "phone charger" trial on 31 Dec said "9 of 15 results
// look like accessories" about real Belkin, Ugreen and HYPER mobile device chargers (WIA012HQBK and kin), flagged only
// for the word "charging" — the same untrue-warning shape as 23 Dec, fixed the same way as own-engine.js's rank().
export function selfCheckOf(q, items) {
  if (!Array.isArray(items) || items.length < 4) return undefined;
  const words = [...new Set([...wordsOf(q), ...variantsOf(searchWords(q)).flat()])];
  const strip = words.some(w => /^(cable|lead|charger)s?$/.test(w));
  const nameOf = i => { const n = String(i.name || '').toLowerCase(); return strip ? n.replace(/\bcharging\b/g, '') : n; };
  const odd = items.filter(i => isAccessory(nameOf(i), words)).length;
  return odd * 2 >= items.length ? `${odd} of ${items.length} results look like accessories or parts for this search` : undefined;
}
export const TRIAL_QUERIES = ['air fryer', 'phone charger', 'ps5 controller', 'sunscreen', 'lego'];
// One extra search per experiment every other hour (06:17 to 10:17 are the morning trial), a different everyday item each time, so the hourly research run always has fresh
// results to read (it doesn't have the control key, so it can't press Try itself). Free experiments only; nothing paid runs here.
// 14 Dec (JP, 00:04): the engine should keep testing itself instead of waiting for a human to find problems — his first live
// search, "laptop", wasn't in this rotation and surfaced 8 accessories among 16 results. The rotation is widened to the
// mainstream searches real shoppers start with, so the self-trials meet problems before shoppers do.
export const HOURLY_QUERIES = ['hdmi cable', 'kettle', 'baby wipes', 'umbrella', 'usb c cable', 'desk lamp', 'yoga mat', 'perfume gift set',
  'bluetooth speaker', 'electric toothbrush', 'hair dryer', 'board game', 'water bottle', 'extension lead', 'scented candle', 'headphones',
  'phone case', 'nintendo switch game', 'face moisturiser', 'cordless drill', 'printer ink', 'kids headphones', 'running shoes', 'matcha',
  'laptop', 'tv', 'iphone', 'trainers', 'perfume', 'coffee machine', 'toaster', 'monitor', 'office chair', 'duvet', 'jeans', 'dress',
  'watch', 'backpack', 'suitcase', 'vacuum cleaner', 'fan heater', 'advent calendar', 'bike light', 'dog food', 'cat litter',
  'protein powder', 'foundation', 'nappies', 'pram', 'paint', 'wrapping paper', 'slippers', 'gloves', 'power bank',
  // "photo paper" added 2 Jan 2027 (23:50 sprint run on 1 Jan): the feeds index's first 95,681 barcodes all belong to
  // one shop (IT-Supplies UK), and the only 51 barcodes it shares with tracked Vefra Direct shops are Hahnemühle photo
  // paper (onlinepaper) and Faber-Castell sets (theonlinepencompany) — the first products a search can group across
  // two companies without eBay. No existing query reached them, so trials could never show it working.
  'photo paper'];
const ORDER = ['ready', 'testing', 'building', 'idea', 'approved', 'published', 'parked', 'rejected'];
const DECISIONS = { approve: 'approved', 'not-now': 'parked', reject: 'rejected' };
const nowIso = () => new Date().toISOString();
const area = v => { const m = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').match(/^([A-Z]{1,2}\d[A-Z\d]?)(\d[A-Z]{2})?$/); return m ? m[1] : 'SE1'; };
// Midnight UK time today, as an ISO time in UTC (for the daily limit on paid searches).
function ukMidnight() {
  const d = new Date(), date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d);
  const offset = Date.parse(d.toLocaleString('sv-SE', { timeZone: 'Europe/London' }).replace(' ', 'T') + 'Z') - d.getTime();
  return new Date(Date.parse(date + 'T00:00:00Z') - Math.round(offset / 6e4) * 6e4).toISOString();
}
const parse = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

export async function logLine(env, experiment, who, text) {
  try { await env.DB.prepare('INSERT INTO lab_log (ts, experiment, who, text) VALUES (?, ?, ?, ?)').bind(nowIso(), experiment || null, who, cleanText(text, 600)).run(); } catch { /* tables not set up */ }
}

// Runs one experiment for one search and records the run. source: 'hq' (JP pressed Try), 'auto' (morning trial).
export const RUN_LIMIT_MS = 20000; // the slowest saved run in the 24 hours to 13:17 on 27 Dec took 3.6 s
export async function runExperiment(env, id, q, pc, source) {
  const exp = EXPERIMENTS[id];
  if (!exp) return { ok: false, error: 'No experiment called ' + id };
  const ctx = {
    env, q, area: area(pc), source,
    live: async path => { const r = await live.fetch(new Request('https://nolag-api.lab' + path), env, { waitUntil() {} }); return r.json(); },
    cacheGet: async (k, maxAgeMs) => {
      try { const row = ((await env.DB.prepare('SELECT ts, v FROM lab_cache WHERE k = ?').bind(k).all()).results || [])[0];
        return row && Date.now() - Date.parse(row.ts) < maxAgeMs ? parse(row.v) : null; } catch { return null; }
    },
    cachePut: async (k, v) => { try { await env.DB.prepare('INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES (?, ?, ?)').bind(k, nowIso(), JSON.stringify(v)).run(); } catch {} },
    paidToday: async () => { try { return Number(((await env.DB.prepare('SELECT SUM(paid) AS n FROM lab_runs WHERE experiment = ? AND ts >= ?').bind(id, ukMidnight()).all()).results || [])[0]?.n) || 0; } catch { return 0; } },
  };
  const t0 = Date.now();
  let res, timer;
  // Added 27 Dec: the 13:17 hourly search ("paint") saved runs for only the first 3 of 6 experiments and nothing at all for
  // same-product-grouping, theme-not-item or search-speed; every other hour that day saved all 6, each in under 4 seconds.
  // One stuck experiment must not silently swallow the rest: after RUN_LIMIT_MS it is recorded as a failed run with that
  // reason, and the next experiment starts.
  const limitMs = Number(env.LAB_RUN_LIMIT_MS) || RUN_LIMIT_MS; // the tests set a short one
  const limit = new Promise(resolve => { timer = setTimeout(() => resolve({ ok: false, error: `Stopped after ${Math.round(limitMs / 100) / 10} seconds without an answer, so the other experiments still run.` }), limitMs); });
  try { res = await Promise.race([exp.run(ctx), limit]); } catch (e) { res = { ok: false, error: cleanText(e.message, 200) }; }
  finally { clearTimeout(timer); }
  const ms = Date.now() - t0, found = res.summary && Number.isFinite(res.summary.found) ? res.summary.found : null;
  const selfCheck = selfCheckOf(q, res.items);
  try {
    await env.DB.prepare('INSERT INTO lab_runs (ts, experiment, q, ok, ms, found, paid, summary, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(nowIso(), id, q, res.ok ? 1 : 0, ms, found, Number(res.paid) || 0, fitSummary({ ...(res.summary || {}), ...(selfCheck ? { selfCheck } : {}), verdict: res.verdict || res.error || '' }), source).run();
  } catch { /* tables not set up */ }
  return { id, q, area: ctx.area, ms, ...res };
}

// The saved summary must stay valid JSON and keep its verdict. Until 17 Dec it was cut at 1,500 characters mid-text, so 3 of the
// first 11 "variant-not-item" runs (e.g. 16:17 "perfume", which listed 9 hot water bottle look-alikes) were saved ending in
// "verdict":"Of — unreadable, so HQ showed no verdict and the morning summary dropped them. Now the longest name lists are
// shortened first (with "…"), and the verdict is shortened only if nothing else is left to cut.
// Short labels (40 characters or fewer) are never emptied: the 18:17 "toaster" run on 17 Dec saved "target":"" and "probe":""
// because the long verdict forced every other text down to nothing, so the row no longer said it had checked "hot water bottle".
export function fitSummary(obj, max = 1500) {
  const o = { ...obj }, size = () => JSON.stringify(o).length, cut = (k, n) => { o[k] = n > 1 ? o[k].slice(0, n - 1) + '…' : ''; };
  while (size() > max) {
    const longest = Object.keys(o).filter(k => k !== 'verdict' && typeof o[k] === 'string' && o[k].length > 40).sort((a, b) => o[b].length - o[a].length)[0];
    const over = size() - max;
    if (longest) cut(longest, Math.max(40, Math.min(o[longest].length - over - 1, Math.floor(o[longest].length / 2))));
    else if (typeof o.verdict === 'string' && o.verdict.length) cut('verdict', Math.max(0, o.verdict.length - over - 1));
    else { for (const k of Object.keys(o)) if (k !== 'verdict' && k !== 'found' && k !== 'ok') { delete o[k]; if (size() <= max) break; } break; }
  }
  return JSON.stringify(o);
}

// Morning trial: every experiment being built, tested or waiting for JP is tried on the same five searches.
// A connector waits for its key: needs is one setting name, or a list where any one being set is enough.
export const waitingFor = (exp, env) => { if (!exp.needs) return null; const n = [].concat(exp.needs); return n.some(k => env[k]) ? null : n.join(' or '); };

// Changed 11 Dec: the whole trial used to run in one go at 06:17, but the free Cloudflare plan allows only 50 outside calls per run,
// so the experiments tried last (no-match-rescue, own engine) ran out every morning ("Too many subrequests"). Now the morning
// trial is spread over five runs, 06:17 to 10:17 UTC: one of the five sample searches per experiment each hour, the same load
// as the hourly search that has always worked. The 10:17 run saves the summary from the five results.
const trialStart = at => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate(), 6)).toISOString();

async function saveTrial(env, id, since) {
  let rows = [];
  try { rows = (await env.DB.prepare("SELECT q, ok, ms, found, summary FROM lab_runs WHERE experiment = ? AND source = 'auto' AND ts >= ? ORDER BY ts, id").bind(id, since).all()).results || []; } catch { return; }
  if (!rows.length) return;
  const per = rows.map(r => { const s = parse(r.summary) || {}; const { verdict, ...summary } = s; return { q: r.q, ok: !!r.ok, found: r.found, ms: r.ms, verdict: verdict || '', summary }; });
  const worked = per.filter(p => p.ok), avg = k => worked.length ? Math.round(10 * worked.reduce((s, p) => s + (Number(p.summary?.[k]) || 0), 0) / worked.length) / 10 : null;
  const keys = [...new Set(worked.flatMap(p => Object.keys(p.summary || {})))];
  const results = { at: nowIso(), searches: per.length, worked: worked.length, avgMs: worked.length ? Math.round(worked.reduce((s, p) => s + p.ms, 0) / worked.length) : null,
    averages: Object.fromEntries(keys.map(k => [k, avg(k)])), perQuery: per.map(({ summary, ...p }) => p) };
  try { await env.DB.prepare('UPDATE experiments SET results = ?, updated = ? WHERE id = ?').bind(JSON.stringify(results), nowIso(), id).run(); } catch {}
  await logLine(env, id, 'Lab', `Morning trial on ${per.length} searches: ${worked.length} worked, on average ${results.averages.found ?? 0} found, ${results.avgMs ?? '–'} ms.`);
}

// One step of the morning trial: sample search number `step` (0 to 4) for every experiment being built, tested or waiting for JP.
// Changed 28 Dec (07:35 R&D run): the 07:17 morning-trial step ("phone charger") saved trials for only 3 of the 7 experiments
// (shop-permissions, parts-not-products, price-history-badges) and nothing at all for same-product-grouping, theme-not-item,
// search-speed and abroad-too-cheap, with no failed row and no log line: the same silent cut-off of the whole cron run that the
// hourly search hit on 27 Dec, which HOURLY_MAX fixed there. The morning trial can't simply be capped (every experiment needs
// all five searches), so now (1) an experiment that already has today's trial for this step's search is skipped, (2) the ones
// with the fewest trials so far today go first, so a cut-off never hits the same experiments twice, and (3) a second run at
// :47 (catchUp, wrangler.toml) tries up to HOURLY_MAX of the ones the :17 run missed, and says so in the log.
export async function trialStep(env, step, at = new Date(), since = trialStart(at), { catchUp = false } = {}) {
  await noteCutOff(env, at);
  let rows = [];
  try { rows = (await env.DB.prepare("SELECT id, title FROM experiments WHERE status IN ('building', 'testing', 'ready') ORDER BY id").all()).results || []; } catch { return; }
  const q = TRIAL_QUERIES[step], todo = [];
  for (const row of rows) {
    const exp = EXPERIMENTS[row.id];
    if (!exp) continue;
    // Changed 11 Dec: experiments that cost money per search never run on their own, not even in the morning trial
    // (only JP's Try in HQ, with his control key, runs them), so adding credit can never start spending by itself.
    if (exp.paid) { if (step === 0 && !catchUp) await logLine(env, row.id, 'Lab', 'Morning trial skipped: it costs money per search, so only your Try in HQ runs it.'); continue; }
    if (waitingFor(exp, env)) { if (step === 0 && !catchUp) await logLine(env, row.id, 'Lab', 'Morning trial skipped: waiting for ' + waitingFor(exp, env) + '.'); continue; }
    todo.push(row);
  }
  let runs = [];
  try { runs = (await env.DB.prepare("SELECT experiment, q FROM lab_runs WHERE source = 'auto' AND ts >= ?").bind(since).all()).results || []; } catch {}
  const count = id => runs.filter(r => r.experiment === id).length, done = id => runs.some(r => r.experiment === id && r.q === q);
  let list = todo.filter(r => !done(r.id)).map((r, i) => ({ r, i, n: count(r.id) })).sort((a, b) => a.n - b.n || a.i - b.i).map(x => x.r);
  if (catchUp) {
    if (!list.length) return;
    const max = Number(env.LAB_HOURLY_MAX) || HOURLY_MAX;
    await logLine(env, null, 'Lab', `The ${String(6 + step).padStart(2, '0')}:17 morning-trial search ("${q}") stopped before ${list.map(r => r.id).join(', ')} got a trial, so ` +
      (list.length > max ? `the first ${max} try it now (the rest miss this search today).` : 'they try it now.'));
    list = list.slice(0, max);
  }
  list = heavyLast(list);
  for (const row of list) {
    await markRunning(env, row.id, q, at, 'auto');
    await runExperiment(env, row.id, q, 'SE1', 'auto');
    if (step === TRIAL_QUERIES.length - 1) await saveTrial(env, row.id, since);
  }
  await clearRunning(env);
}

// Added 28 Dec (09:35 R&D run): three runs in a row that morning (08:17, 08:47 and 08:57) saved nothing at all, not even a
// failed row, though the :47 and :57 ones each logged which experiments they were about to try; the 07:47 catch-up stopped
// after 1 of 3 and the 07:17 step after 3 of 7. Each time the next experiment in line was same-product-grouping, the only
// one that runs up to four full searches plus eBay barcode asks per trial (and the only one over the time limit, 26 s at
// 02:17). When it ran last at 09:17 every one of the 7 saved. Two changes: (1) experiments marked heavy run after all the
// others, so if one ends the whole run the rest are already saved; (2) before each experiment the lab notes which one is
// running (one lab_cache row, removed when the run ends). If the next run finds that note still there, the run before was
// cut off during that experiment, and the log names it, so a silent cut-off points at its cause instead of being guessed.
export const heavyLast = rows => [...rows.filter(r => !EXPERIMENTS[r.id]?.heavy), ...rows.filter(r => EXPERIMENTS[r.id]?.heavy)];
const RUNNING_KEY = 'lab|running';
async function markRunning(env, id, q, at, source) {
  try { await env.DB.prepare('INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES (?, ?, ?)').bind(RUNNING_KEY, nowIso(), JSON.stringify({ id, q, source, run: new Date(at).toISOString() })).run(); } catch {}
}
async function clearRunning(env) { try { await env.DB.prepare('DELETE FROM lab_cache WHERE k = ?').bind(RUNNING_KEY).run(); } catch {} }
export async function noteCutOff(env, at = new Date()) {
  let row;
  try { row = ((await env.DB.prepare('SELECT ts, v FROM lab_cache WHERE k = ?').bind(RUNNING_KEY).all()).results || [])[0]; } catch { return null; }
  // A note under 5 minutes old may belong to a run still going (runs take under a minute; the closest start 10 minutes apart).
  if (!row || new Date(at).getTime() - Date.parse(row.ts) < 5 * 60e3) return null;
  const v = parse(row.v) || {};
  const hhmm = String(v.run || row.ts).slice(11, 16);
  // Added 29 Dec (08:35 R&D run): a cut-off is now also saved as a failed trial. That morning same-product-grouping was
  // cut off five times in a row (07:17 and the 07:47 and 07:57 catch-ups, all on "phone charger", then 08:17 on "ps5
  // controller"), but with no lab_runs row the catch-up saw the search as still untried and ran it again into the same
  // wall twice, and the findings and the "4 of the latest 5 worked" rule could not count the failures at all. With the row,
  // a search that ended a run is not retried the same morning, and every cut-off counts against the experiment honestly.
  if (v.id && v.q) {
    try { await env.DB.prepare('INSERT INTO lab_runs (ts, experiment, q, ok, ms, found, paid, summary, source) VALUES (?, ?, ?, 0, 0, NULL, 0, ?, ?)')
      .bind(row.ts, v.id, v.q, fitSummary({ cutOff: true, verdict: `The whole ${hhmm} lab run was cut off during this trial (most likely the free plan's per-run limit), so it gave no answer.` }), v.source || 'auto-hourly').run(); } catch {}
  }
  await logLine(env, v.id || null, 'Lab', `The ${hhmm} run was cut off while ${v.id || 'an experiment'} was trying "${v.q || '?'}": no answer was saved for it (now counted as a failed trial), nor for any experiment still waiting after it.`);
  await clearRunning(env);
  return v.id || null;
}

// The whole morning trial at once (used by the tests; the Worker runs it one step per hour).
export async function trials(env) {
  const since = nowIso();
  for (let i = 0; i < TRIAL_QUERIES.length; i++) await trialStep(env, i, new Date(), since);
}

export async function hourlyTry(env, at = new Date()) {
  await noteCutOff(env, at);
  let rows = [];
  try { rows = (await env.DB.prepare("SELECT id FROM experiments WHERE status IN ('building', 'testing', 'ready') ORDER BY id").all()).results || []; } catch { return; }
  const hour = Math.floor(at.getTime() / 3600e3), q = HOURLY_QUERIES[hour % HOURLY_QUERIES.length];
  // Added 27 Dec: start with a different experiment each hour, so if a run is ever cut short (13:17 on 27 Dec lost the
  // last 3 of 6) it is not always the same experiments that go without a trial, and the gap shows which one was running.
  rows = rows.map((r, i, a) => a[(i + hour) % a.length]);
  // Added 27 Dec: rotating was not enough. The 16:17 hourly search ("cashmere shawl") again stopped silently after 4 of 6,
  // right after price-history-badges, as at 13:17; even the time limit above wrote no failed row, so the whole run was cut
  // off (most likely the free plan's per-run limits), not one experiment hanging. Experiments that got no trial last hour now
  // go first, and the log says which experiment was the last one saved, so the gap is visible and points at the cause.
  rows = await missedFirst(env, rows, at);
  // connectors waiting for their key don't fill the log with failed runs
  rows = rows.filter(row => { const exp = EXPERIMENTS[row.id]; return exp && !exp.paid && !waitingFor(exp, env); });
  rows = heavyLast(await fewestFirst(env, rows, Number(env.LAB_HOURLY_MAX) || HOURLY_MAX));
  for (const row of rows) { await markRunning(env, row.id, q, at, 'auto-hourly'); await runExperiment(env, row.id, q, 'SE1', 'auto-hourly'); }
  await clearRunning(env);
}

// Added 27 Dec (17:35 R&D run): even with missed experiments going first, the 17:17 hourly search saved nothing at all — not
// one of the 6 runs, not even a failed one, though the line saying which go first was logged at 17:17:52. That is three
// cut-offs in five hours (13:17, 16:17, 17:17), against none in the 8 hours before, and they began after the daily tracker
// grew Vefra Direct's open index layer to 8,500 products at 11:30, so every search now parses more index. Each of the 6
// experiments runs at least one full search (same-product-grouping up to four), all inside one cron run, so the run as a
// whole most likely outgrew the free plan's per-run allowance, which ends it without any error the code can catch.
// The hourly search now tries at most HOURLY_MAX experiments, the ones whose latest trial is oldest, so each run does about
// half the work and every experiment still gets a trial at least every other hour (12 a day, plenty for the 5 trials
// "ready" needs). When there are no more than HOURLY_MAX, nothing changes.
export const HOURLY_MAX = 3;
export async function fewestFirst(env, rows, max) {
  if (rows.length <= max) return rows;
  let runs = [];
  try { runs = (await env.DB.prepare("SELECT experiment, MAX(ts) AS last FROM lab_runs WHERE source IN ('auto', 'auto-hourly') AND ts >= ? GROUP BY experiment")
    .bind(new Date(Date.now() - 2 * 864e5).toISOString()).all()).results || []; } catch { return rows.slice(0, max); }
  const last = Object.fromEntries(runs.map(r => [r.experiment, r.last]));
  // Oldest latest trial first (never tried counts as oldest); ties keep the order above, so missed and rotated ones lead.
  const pick = new Set(rows.map((r, i) => ({ r, i, t: last[r.id] || '' })).sort((a, b) => a.t.localeCompare(b.t) || a.i - b.i).slice(0, max).map(x => x.r));
  return rows.filter(r => pick.has(r));
}

// Experiments with a trial in the hour before last but none last hour were cut off; they move to the front (order kept).
export async function missedFirst(env, rows, at) {
  const hourStart = Math.floor(at.getTime() / 3600e3) * 3600e3, prev = new Date(hourStart - 3600e3).toISOString(), from = new Date(hourStart - 2 * 3600e3).toISOString();
  let runs = [];
  try { runs = (await env.DB.prepare("SELECT experiment, MAX(ts) AS last FROM lab_runs WHERE source IN ('auto', 'auto-hourly') AND ts >= ? AND ts < ? GROUP BY experiment")
    .bind(from, new Date(hourStart).toISOString()).all()).results || []; } catch { return rows; }
  const last = Object.fromEntries(runs.map(r => [r.experiment, r.last]));
  const missed = rows.filter(r => last[r.id] && last[r.id] < prev && EXPERIMENTS[r.id] && !EXPERIMENTS[r.id].paid && !waitingFor(EXPERIMENTS[r.id], env));
  // Added 27 Dec (21:35 R&D run): since the hourly search runs only HOURLY_MAX of the 6 experiments, half of them skip each
  // hour on purpose, so this logged a false "stopped before" every hour (20:17 saved all 3 of its trials, yet the 21:17 line
  // said it stopped before theme-not-item, parts-not-products and price-history-badges). An hour that saved its full share
  // was not cut off.
  const savedLastHour = runs.filter(r => r.last >= prev).length;
  if (!missed.length || savedLastHour >= (Number(env.LAB_HOURLY_MAX) || HOURLY_MAX)) return rows;
  const lastSaved = runs.filter(r => r.last >= prev).sort((a, b) => b.last.localeCompare(a.last))[0];
  const hh = new Date(hourStart - 3600e3).toISOString().slice(11, 13) + ':17';
  await logLine(env, null, 'Lab', `The ${hh} hourly search stopped before ${missed.map(r => r.id).join(', ')} got a trial` +
    (lastSaved ? ` (the last one saved was ${lastSaved.experiment})` : ' (nothing was saved that hour)') + ', so they go first this hour.');
  return [...missed, ...rows.filter(r => !missed.includes(r))];
}

async function report(env) {
  let rows = [], log = [], runs = [];
  try { rows = (await env.DB.prepare('SELECT * FROM experiments').all()).results || []; }
  catch { return { ready: false, error: 'The lab tables are not set up yet.', experiments: [], log: [] }; }
  // Order on replace(ts,' ','T'): some writers (the Sprint task) store "2026-12-28 01:02:50" while the lab stores ISO with a T,
  // and a space sorts before "T", so on 28 Dec the 01:03 Sprint lines sorted below every ISO line of the day and fell out of the latest 40.
  try { log = (await env.DB.prepare("SELECT ts, experiment, who, text FROM lab_log ORDER BY replace(ts, ' ', 'T') DESC, id DESC LIMIT 40").all()).results || []; } catch {}
  try { runs = (await env.DB.prepare('SELECT ts, experiment, q, ok, ms, found, source FROM lab_runs ORDER BY ts DESC, id DESC LIMIT 200').all()).results || []; } catch {}
  let paid = 0;
  try { paid = Number(((await env.DB.prepare("SELECT SUM(paid) AS n FROM lab_runs WHERE experiment = 'claude-web-search' AND ts >= ?").bind(ukMidnight()).all()).results || [])[0]?.n) || 0; } catch {}
  const experiments = rows.map(e => ({ ...e, results: parse(e.results), runnable: !!EXPERIMENTS[e.id], paid: !!EXPERIMENTS[e.id]?.paid,
    trials: runs.filter(r => r.experiment === e.id).slice(0, 6) }))
    .sort((a, b) => (ORDER.indexOf(a.status) + 1 || 99) - (ORDER.indexOf(b.status) + 1 || 99) || String(b.updated || '').localeCompare(String(a.updated || '')));
  return { ready: true, note: 'Private sandbox: nothing here is shown to shoppers until you approve it.', controlKeySet: !!env.REPORT_KEY,
    keys: { ebay: !!(env.EBAY_CLIENT_ID && env.EBAY_CLIENT_SECRET), claude: !!env.ANTHROPIC_API_KEY },
    claude: { searchesToday: paid, dailyLimit: Number(env.LAB_CLAUDE_DAILY_CAP) || 30 }, trialSearches: TRIAL_QUERIES, experiments, log };
}

const slug = t => String(t || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'idea';

export const app = {
  async fetch(req, env) {
    const url = new URL(req.url), origin = req.headers.get('Origin') || '';
    const allow = ALLOWED_ORIGINS.includes(origin) || (env.LAB_DEV && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
    const cors = { 'Access-Control-Allow-Origin': allow ? origin : ALLOWED_ORIGINS[0], 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' };
    const reply = (b, status = 200) => new Response(JSON.stringify(b, null, 1), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const key = url.searchParams.get('key') || '';
    const locked = () => env.REPORT_KEY && key !== env.REPORT_KEY;
    const LOCKED = { locked: true, error: 'Needs your control key (type it once in HQ, Settings, on this device).' };

    if (url.pathname === '/health') return reply({ ok: true, lab: true, experiments: Object.keys(EXPERIMENTS), keys: { ebay: !!(env.EBAY_CLIENT_ID && env.EBAY_CLIENT_SECRET), claude: !!env.ANTHROPIC_API_KEY }, controlKeySet: !!env.REPORT_KEY });

    if (url.pathname === '/experiments' && req.method === 'GET') {
      if (locked()) return reply(LOCKED, 401);
      return reply(await report(env));
    }

    const t = url.pathname.match(/^\/try\/([a-z0-9-]{2,40})$/);
    if (t && req.method === 'GET') {
      if (locked()) return reply(LOCKED, 401);
      const exp = EXPERIMENTS[t[1]];
      if (!exp) return reply({ ok: false, error: 'No experiment called ' + t[1] + ' in the lab yet.' }, 404);
      if (exp.paid && (!env.REPORT_KEY || key !== env.REPORT_KEY)) return reply({ ok: false, locked: true, error: 'This experiment costs money per search, so it only runs with your control key (REPORT_KEY saved in GitHub and typed in HQ Settings).' }, 401);
      const q = cleanText(url.searchParams.get('q'), 100);
      if (!q) return reply({ ok: false, error: 'Type what to search for.' }, 400);
      return reply(await runExperiment(env, t[1], q, url.searchParams.get('area'), 'hq'));
    }

    if ((url.pathname === '/decide' || url.pathname === '/suggest') && req.method === 'POST') {
      const text = await req.text();
      if (text.length > 4000) return reply({ ok: false, error: 'Too long.' }, 413);
      const b = parse(text) || {};
      if (!env.REPORT_KEY) return reply({ ok: false, error: 'Decisions are switched off until you save a control key (REPORT_KEY) in GitHub.' }, 403);
      if (b.key !== env.REPORT_KEY) return reply({ ok: false, error: 'That control key doesn’t match the REPORT_KEY saved in GitHub.' }, 403);
      if (url.pathname === '/decide') {
        const status = DECISIONS[b.decision];
        if (!status) return reply({ ok: false, error: 'Unknown decision.' }, 400);
        const row = ((await env.DB.prepare('SELECT id, title, status FROM experiments WHERE id = ?').bind(String(b.id || '')).all()).results || [])[0];
        if (!row) return reply({ ok: false, error: 'No such experiment.' }, 404);
        if (status === 'approved' && !['ready', 'testing'].includes(row.status)) return reply({ ok: false, error: 'Only an experiment that has been tested can be approved to publish.' }, 409);
        const note = cleanText(b.note, 400), ts = nowIso();
        await env.DB.prepare('UPDATE experiments SET status = ?, decision = ?, decision_note = ?, decided_at = ?, decided_by = ?, updated = ? WHERE id = ?')
          .bind(status, b.decision, note, ts, 'JP in HQ', ts, row.id).run();
        await logLine(env, row.id, 'JP', (status === 'approved' ? 'Approved to publish: ' : status === 'parked' ? 'Set aside for now: ' : 'Rejected: ') + row.title + (note ? ' (' + note + ')' : ''));
        return reply({ ok: true, id: row.id, status });
      }
      const title = cleanText(b.title, 80), why = cleanText(b.why, 400);
      if (!title) return reply({ ok: false, error: 'Write the idea first.' }, 400);
      const id = slug(title) + '-' + Date.now().toString(36).slice(-4), ts = nowIso();
      await env.DB.prepare('INSERT INTO experiments (id, title, kind, what, why, status, by, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, title, 'idea', '', why, 'idea', 'JP', ts, ts).run();
      await logLine(env, id, 'JP', 'New experiment idea: ' + title);
      return reply({ ok: true, id });
    }

    return new Response('Vefra Lab is running. Private sandbox; nothing here is shown to shoppers.', { headers: { ...cors, 'Content-Type': 'text/plain' } });
  },
};

