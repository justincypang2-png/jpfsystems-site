// HQ and the pitch page must stay cheap to open (1 Jan 2027): opening HQ read the 191,730-row products table three times, it
// refreshed every minute, and Cloudflare's free plan stops every query, search included, after 5 million rows a day.
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
let passed = 0, failed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error('FAIL', m); process.exitCode = 1; } };
const read = f => readFileSync(new URL('../../../' + f, import.meta.url), 'utf8');
const db = new DatabaseSync(':memory:');
read('api/schema.sql').split(';').map(s => s.trim()).filter(Boolean).forEach(s => db.exec(s));
const seen = [];
const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; },
  async all() { seen.push(sql); return { results: st.all(...a) }; }, async run() { seen.push(sql); return st.run(...a); }, _run() { return st.run(...a); } }; },
  async batch(l) { return l.map(x => x._run()); } };
globalThis.fetch = async u => String(u).includes('registry.json') ? new Response(JSON.stringify({ updated: 'x', services: [] })) : new Response('{}', { status: 404 });
const { default: worker } = await import('../../worker.js');
const P = await import('../pulse.mjs');
const get = async (path, env = {}) => (await worker.fetch(new Request('https://api.test' + path), { DB: D1, ...env }, { waitUntil() {} })).json();
const counts = () => seen.filter(s => /FROM (products|tracked_products|tracked_prices)\b/.test(s)).length;

const now = Date.now(), iso = t => new Date(t).toISOString();
const ins = db.prepare('INSERT INTO products (rid, id, shop, name, price, updated) VALUES (?, ?, ?, ?, ?, ?)');
[['aw:1', 'Coes'], ['aw:2', 'Coes'], ['aw:3', 'IT-Supplies (UK)'], ['local:x:1', 'Corner Shop'], ['direct:nolag-test:1', 'Vefra test shop'], ['direct:gadget:1', 'Gadget Hub']]
  .forEach(([id, shop], i) => ins.run(i + 1, id, shop, 'Kettle', 10, iso(now)));
db.prepare('INSERT INTO shops (name, products, updated) VALUES (?, ?, ?)').run('Coes', 2, iso(now - 5 * 3600e3));
db.prepare("INSERT INTO direct_shops (id, name, status, feed_ok) VALUES ('nolag-test', 'Vefra test shop', 'test', ?)").run(iso(now - 2 * 3600e3));

// The first reader counts and saves; nobody counts again
P.forgetCatalogue(); seen.length = 0;
let st = await get('/status');
ok(st.catalogue.products === 4 && st.catalogue.localProducts === 1, 'the count leaves out the hidden test shop and keeps local shops apart (' + JSON.stringify(st.catalogue) + ')');
ok(counts() === 1, 'with nothing saved yet, one reader counts once');
ok(JSON.parse(db.prepare("SELECT v FROM lab_cache WHERE k = 'hq|catalogue'").get().v).products === 4, 'and saves the answer for everyone else');
P.forgetCatalogue(); seen.length = 0;
st = await get('/status'); let m = await get('/modules');
ok(st.catalogue.products === 4 && counts() === 0, 'after that, opening HQ never reads a big table');
const feeds = m.modules.find(x => x.id === 'feeds');
ok(/^4 products live from 3 signed-up shops$/.test(feeds.made), 'What’s running shows the saved count (' + feeds.made + ')');
ok(feeds.status === 'ok' && feeds.ageMin >= 119 && feeds.ageMin <= 121, 'product feeds: the last run is when a shop file was last read, not when a product last changed (' + feeds.status + ', ' + feeds.ageMin + ' min)');

// Over a day old: counted again. Saves refused: the old number still shows.
const row = () => JSON.parse(db.prepare("SELECT v FROM lab_cache WHERE k = 'hq|catalogue'").get().v);
const age = h => db.prepare("UPDATE lab_cache SET v = ? WHERE k = 'hq|catalogue'").run(JSON.stringify({ ...row(), counted: iso(now - h * 3600e3), products: 99 }));
age(25); P.forgetCatalogue(); ok((await P.catalogueNow({ DB: D1 })).products === 99, 'a count from yesterday is still good');
age(27); P.forgetCatalogue(); ok((await P.catalogueNow({ DB: D1 })).products === 4, 'a count over 26 hours old is done again');
age(27); P.forgetCatalogue();
ok((await P.catalogueNow({ DB: { prepare(sql) { if (/FROM products/.test(sql)) throw new Error('D1_ERROR: exceeded daily row read limit'); return D1.prepare(sql); } } })).products === 99, 'if the count is refused, the last saved number is used');
ok((await P.catalogueNow({ DB: { prepare() { throw new Error('down'); } } })) === null, 'no database: no number, never a made-up one');

// The import: a full load counts again, a daytime run only notes the time
const c1 = P.catalogueOf([{ name: 'A', n: 5, local: 0 }], null, now - 3600e3, true), c2 = { ...c1, runs: P.catalogueOf([], c1, now, true).runs };
ok(c1.products === 5 && c1.runs.length === 1 && c2.runs.length === 2 && c2.counted === c1.counted, 'each import run is noted, and only a full load changes the count');
ok(P.catalogueOf([], { runs: [iso(now - 30 * 3600e3)] }, now, true).runs.length === 1, 'runs older than 26 hours are forgotten');
const imp = read('api/engine/import.mjs');
ok(/await saveCatalogue\(full\)/.test(imp), 'the import saves the count at the end of every run');

// HQ itself
const hq = read('hq.html');
const every = [...hq.matchAll(/setInterval\([^;]*;?\s*\},\s*(\d+)\)/g)].map(x => Number(x[1]));
ok(every.length && every.every(ms => ms >= 300000) && /document\.hidden/.test(hq), 'HQ refreshes at most every 5 minutes, and only while it is on screen');
const wf = read('.github/workflows/deploy-api.yml');
ok(wf.includes("'api/engine/pulse.mjs'"), 'a change to this file deploys the engine');


// ---------- /pulse: the charts' numbers ----------
const H = 3600e3, top = Math.floor(now / H) * H; // the hour now running
const run = (sql, ...a) => db.prepare(sql).run(...a);
// visitors: the log's column is "type"; the midnight row had asked for "kind" since it was written and so always saved 0
run("INSERT INTO daily_stats (day, vendors, green, engine_products, engine_shops, price_rows, searches, shop_clicks, overseas) VALUES ('2026-12-08', 507, 164, 73406, 22, 73859, 0, 0, 56)");
run("INSERT INTO daily_stats (day, vendors, green, engine_products, engine_shops, price_rows, searches, shop_clicks, overseas, in_stock, feed_products) VALUES ('2027-01-01', 2179, 722, 216220, 84, 301733, 0, 0, 142, 154334, 191726)");
for (const [ts, type, typed] of [['2026-11-24T13:42:36Z', 'search', 'secret gift for mum'], ['2026-12-08T10:00:00Z', 'search', 'kettle'], ['2026-12-08T10:01:00Z', 'search', 'kettle'], ['2026-12-08T10:02:00Z', 'click', null], ['2026-12-08T10:03:00Z', 'sort', null]])
  run('INSERT INTO events (ts, type, typed, area, session) VALUES (?, ?, ?, ?, ?)', ts, type, typed, 'DH1', 'sess-123');
const stats = (await get('/stats')).rows;
ok(stats[0].day === '2027-01-01' && stats[1].searches === 2 && stats[1].shop_clicks === 1, 'Progress: each day shows the searches and clicks the visitor log holds (' + JSON.stringify([stats[1].searches, stats[1].shop_clicks]) + ')');
const csv = await (await worker.fetch(new Request('https://api.test/stats.csv'), { DB: D1 }, { waitUntil() {} })).text();
ok(/2026-12-08,.*,2,1,56/.test(csv), 'and so does the spreadsheet');

const chk = (ago, name, status, detail = '') => { const t = iso(now - ago); run('INSERT INTO checks (ts, run, name, status, detail) VALUES (?, ?, ?, ?, ?)', t, t.slice(0, 16), name, status, detail); };
db.exec('DELETE FROM checks');
chk(0, 'search', 'ok', '"kettle": 16 products in 1200 ms'); chk(0, 'activity', 'info');
chk(2 * H, 'search', 'warn', '"hdmi cable": 16 products in 12249 ms (slow)'); chk(2 * H, 'database', 'ok');
chk(3 * H, 'search', 'ok', '"phone case": 14 products in 1400 ms'); chk(3 * H, 'website', 'fail', 'down');
chk(5 * H, 'deep', 'ok', '2553 engine checks passed, 0 test files failing; live site steps passed: 10 of 10');
chk(30 * H, 'search', 'ok', '"kettle": 16 products in 900 ms');
for (const [k, v] of [['a', 'green'], ['b', 'green'], ['c', 'amber'], ['d', 'red']]) run('INSERT INTO lab_cache (k, ts, v) VALUES (?, ?, ?)', 'permscan|' + k, iso(now - 4 * H), JSON.stringify({ overall: v }));
run('INSERT INTO lab_cache (k, ts, v) VALUES (?, ?, ?)', 'permscan|summary', iso(now), '{}');
for (const [id, st2, d, c] of [['s1', 'checked', 'next_day', 1], ['s2', 'checked', 'same_day', 1], ['s3', 'checked', 'standard', 1], ['s4', 'candidate', 'next_day', 40]]) run('INSERT INTO shop_routes (id, name, status, delivery, checked) VALUES (?, ?, ?, ?, ?)', id, 'Secret Shop ' + id, st2, d, iso(now - c * H));
for (const [who, t] of [['Claude', iso(now)], ['Overnight', iso(now - H).replace('T', ' ')], ['JP', iso(now)], ['Source finder', iso(now)]]) run('INSERT INTO lab_log (ts, who, text) VALUES (?, ?, ?)', t, who, 'x');
run("INSERT INTO tracker_runs (ts, shop, found) VALUES (?, 's1', 10)", iso(now - 23 * H)); run("INSERT INTO tracker_runs (ts, shop, found) VALUES (?, 's1', 10)", iso(now - 24.5 * H));
run("INSERT INTO experiments (id, title, status) VALUES ('e1', 'x', 'published')"); run("INSERT INTO experiments (id, title, status) VALUES ('e2', 'x', 'ready')");

run("DELETE FROM lab_cache WHERE k = 'hq|catalogue'"); P.forgetCatalogue(); await get('/status'); // a fresh saved count, as after an import
P.forgetPulse(); seen.length = 0;
const p = await get('/pulse'), R = Object.fromEntries(p.hours.rows.map(r => [r.id, r.n]));
ok(counts() === 0, 'the charts never read a big table');
ok(p.now.products === 216220 + 4 && p.now.inStock === 154334 + 4 && p.now.day === '2027-01-01', 'products: the own engine’s last midnight count plus the partner files (' + p.now.products + ', ' + p.now.inStock + ' in stock)');
ok(p.now.allowed === 2 && p.now.partly === 1 && p.now.refused === 1, 'shops’ rules: the summary row is not a shop');
ok(p.now.fast === 2 && p.now.shops === 4, 'fast shops: only those whose own delivery page was checked');
ok(p.days.length === 2 && p.days[0].day === '2026-12-08' && p.days[0].products === 73406 && p.visits.reduce((a, v) => a + v.searches, 0) === 3, 'growth is oldest first, and every visitor search is counted');
ok(p.hours.rows.every(r => r.n.length === 24) && Date.parse(p.hours.from) === top - 23 * H, 'the last 24 hours, by the hour, ending now');
ok(R.checks[23] === 1 && R.checks[21] === 1 && R.checks[20] === 1 && R.checks.reduce((a, b) => a + b) === 3, 'self-checks land in the hour they ran (' + R.checks.join('') + ')');
ok(R.build[23] === 1 && R.build[22] === 1 && R.build.reduce((a, b) => a + b) === 2, 'building: the helpers’ steps only, whichever way the time was written down');
ok(R.prices[0] === 1 && R.prices.reduce((a, b) => a + b) === 1, 'work from before the window is left out');
ok(R.shops[22] === 3 && R.rules[19] === 4, 'shops checked and rules re-read');
ok(p.speed.runs.length === 3 && p.speed.typical === 1400 && p.speed.runs.some(x => x.ms === 12249), 'search speed: the typical answer, with the slow ones still in the list');
ok(p.health.runs.map(r => r[1]).join() === 'fail,warn,ok' && p.health.uptime === 80, 'health: each half hour shows its worst part (' + p.health.uptime + '%)');
ok(p.tests.checks === 2553 && p.tests.steps === '10 of 10' && p.tests.ok === true, 'the nightly test’s own numbers');
ok(p.ideas.live === 1 && p.ideas.waiting === 1, 'ideas by stage');
ok(!/Secret Shop|secret gift|sess-123|DH1/.test(JSON.stringify(p)), 'no shop is named and nothing about a visitor is in it');

seen.length = 0; P.forgetPulse(); await get('/pulse');
ok(seen.length === 1, 'for the next half hour each visit reads one saved row (' + seen.length + ')');
run("UPDATE lab_cache SET v = json_set(v, '$.ts', ?) WHERE k = 'hq|pulse'", iso(now - 31 * 60e3)); seen.length = 0; P.forgetPulse(); await get('/pulse');
ok(seen.length > 5, 'and after 30 minutes it is worked out again');
P.forgetPulse(); P.forgetCatalogue();
const empty = await P.pulse({ DB: { prepare() { throw new Error('down'); } } });
ok(empty.now.products === null && empty.now.inStock === null && empty.days.length === 0 && empty.speed.typical === null, 'no database: empty charts, never made-up numbers');

// What's running: "last half hour" is half an hour, "last 24h" is 24 hours, and information is not a warning
db.exec('DELETE FROM checks'); db.exec('DELETE FROM lab_runs'); db.exec('DELETE FROM tracker_runs');
chk(5 * 60e3, 'website', 'ok'); chk(5 * 60e3, 'activity', 'info'); chk(5 * 60e3, 'search', 'warn'); chk(3 * H, 'database', 'fail', 'x');
for (const h of [1, 23, 25, 40]) { run('INSERT INTO lab_runs (ts, experiment, q) VALUES (?, ?, ?)', iso(now - h * H), 'e1', 'x'); run('INSERT INTO tracker_runs (ts, shop, found) VALUES (?, ?, 5)', iso(now - h * H), 's' + h); }
m = Object.fromEntries((await get('/modules')).modules.map(x => [x.id, x]));
ok(m.watchdog.made === 'last half hour: 2 of 3 checks fine, 1 with warnings', 'the last half hour only, and only real warnings (' + m.watchdog.made + ')');
ok(/^last 24h: 2 trial searches/.test(m.trials.made) && /^last 24h: read 2 shops, saw 10 products/.test(m.tracker.made), 'the last 24 hours only (' + m.trials.made + '; ' + m.tracker.made + ')');
// Today's point agrees with the number beside it
P.forgetPulse(); db.exec("DELETE FROM lab_cache WHERE k = 'hq|pulse'");
const q = await P.pulse({ DB: D1 }, Date.parse('2027-01-01T18:00:00Z'));
ok(q.days[1].day === '2027-01-01' && q.days[1].shops === q.now.shops && q.days[1].allowed === q.now.allowed && q.days[0].shops === 507, 'today’s shops are the live count; past days stay as they were written');

// The midnight row reads the tracked products once, and the price count reads one row
db.exec('DELETE FROM daily_stats');
run("INSERT INTO tracked_products (id, shop, name, stock) VALUES ('t1', 's1', 'A', 'in')"); run("INSERT INTO tracked_products (id, shop, name, stock) VALUES ('t2', 's2', 'B', 'out')"); run("INSERT INTO tracked_products (id, shop, name, stock) VALUES ('t3', 's3', 'C', 'gone')");
run("INSERT INTO tracked_products (id, shop, name, stock) VALUES ('t4', 's1', 'D', 'in')"); run("INSERT INTO tracked_products (id, shop, name, stock) VALUES ('t5', 's2', 'E', 'in')"); // s2's last good read is 5 days old: search leaves it out
run("INSERT INTO tracker_runs (ts, shop, status, found) VALUES (?, 's1', 'ok', 2)", iso(Date.now() - 2 * 864e5)); run("INSERT INTO tracker_runs (ts, shop, status, found) VALUES (?, 's2', 'ok', 2)", iso(Date.now() - 5 * 864e5));
run("INSERT INTO tracked_prices (pid, ts, price) VALUES ('t1', ?, 1)", iso(now)); run("INSERT INTO tracked_prices (pid, ts, price) VALUES ('t1', ?, 2)", iso(now));
P.forgetCatalogue(); seen.length = 0;
const jobs = []; worker.scheduled({}, { DB: D1 }, { waitUntil: x => jobs.push(x) }); await Promise.all(jobs);
const day = db.prepare('SELECT * FROM daily_stats').get();
ok(day && day.engine_products === 5 && day.engine_shops === 2 && day.in_stock === 2 && day.price_rows === 2 && day.feed_products === 4, 'the midnight row, with only what a search can show as in stock: ' + JSON.stringify(day));
ok(seen.filter(x => /FROM tracked_products/.test(x)).length === 1 && !seen.some(x => /COUNT\(\*\) AS n FROM tracked_prices/.test(x)), 'and writing it reads the big table once, not twice');

console.log(`${passed} passed, ${failed} failed`);
