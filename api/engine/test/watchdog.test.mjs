// Watchdog: checks every part, fixes what it safely can, logs problems and closes them when they recover; ideas need the control key.
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
const { default: worker } = await import('../../worker.js');
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const db = new DatabaseSync(':memory:');
readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(s => s.trim()).filter(Boolean).forEach(s => db.exec(s));
const D1 = {
  prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); }, _run() { return st.run(...a); } }; },
  async batch(list) { return list.map(s => s._run()); },
};
const REG = JSON.parse(readFileSync(new URL('../../../data/registry.json', import.meta.url), 'utf8'));
REG.services.forEach(s => { s.nextCheck = '2099-01-01'; s.checked = new Date().toISOString().slice(0, 10); }); // fresh, so run 1 stays "ok" whatever today's date
const days = n => new Date(Date.now() + n * 864e5).toISOString();
const S = { tokenBroken: false, siteDown: false, tokens: 0 };
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (u.includes('oauth2/token')) { S.tokens++; return new Response(JSON.stringify({ access_token: 'T' + S.tokens, expires_in: 7200 })); }
  if (u.includes('api.ebay.com/buy/browse')) {
    if (S.tokenBroken && o.headers.Authorization === 'Bearer T1') return new Response('{"errors":[{"message":"Invalid access token"}]}', { status: 401 });
    const abroad = new URL(u).searchParams.get('filter').includes('WORLDWIDE'), q = new URL(u).searchParams.get('q');
    return new Response(JSON.stringify({ itemSummaries: abroad
      ? [{ title: q + ' imported', price: { value: '3.00', currency: 'GBP' }, itemWebUrl: 'https://www.ebay.co.uk/itm/a', itemLocation: { country: 'JP' }, shippingOptions: [{ shippingCost: { value: '1.00' }, maxEstimatedDeliveryDate: days(9) }] }]
      : [1, 2, 3].map(i => ({ title: q + ' model ' + i, price: { value: String(20 + i) }, itemWebUrl: 'https://www.ebay.co.uk/itm/' + i, itemLocation: { country: 'GB' }, shippingOptions: [{ shippingCost: { value: '0.00' }, maxEstimatedDeliveryDate: days(1) }] })) }));
  }
  if (u.includes('/data/registry.json')) return new Response(JSON.stringify(REG));
  if (u.includes('jpfsystems.co/?watchdog')) return S.siteDown ? new Response('down', { status: 503 }) : new Response('<html>NoLag ... https://nolag-api.example ...</html>');
  if (u.includes('/i18n/')) return new Response(JSON.stringify({ x: Object.fromEntries([...Array(520)].map((_, i) => ['k' + i, 'v' + i])), t: [] }));
  if (u.endsWith('/engine.html') || u.endsWith('/hq.html')) return new Response('<html></html>');
  return new Response('not found', { status: 404 });
};
const env = { DB: D1, EBAY_CLIENT_ID: 'e', EBAY_CLIENT_SECRET: 's', REPORT_KEY: 'k3y',
  AI: { run: async () => ({ response: { done: true, question: '', options: [], search: 'phone charger' } }) } };
const tick = async () => { const jobs = []; await worker.scheduled({}, env, { waitUntil: p => jobs.push(p) }); await Promise.all(jobs); };
const health = async (q = '') => (await worker.fetch(new Request('https://api.test/health' + q), env, { waitUntil() {} })).json();
const byName = h => Object.fromEntries(h.checks.map(c => [c.name, c]));

// 1) A healthy run
db.prepare("INSERT INTO checks (ts, run, name, status) VALUES (?, 'old', 'database', 'ok')").run(new Date(Date.now() - 20 * 864e5).toISOString());
await tick();
let h = await health(), C = byName(h);
console.log(h.checks.map(c => `${c.status.padEnd(4)} ${c.label}: ${c.detail}${c.fixed ? ' [fixed: ' + c.fixed + ']' : ''} (${c.ms} ms)`).join('\n'));
ok(h.checks.length === 14 && h.checks.find(c => c.name === 'suppliers').detail === 'No suppliers yet' && /0 live shops/.test(h.checks.find(c => c.name === 'direct').detail), 'fourteen checks recorded per run, including the supplier research, NoLag Direct and next-day gaps');
ok(h.overall === 'ok', 'everything working: overall "ok"');
ok(C.nextday.status === 'info' && /^(No searches checked|0 of \d+ searches \(0%\))/.test(C.nextday.detail), 'next-day gaps: information only, and the canary search (UK items by tomorrow) never counts as missing');
ok(db.prepare('SELECT COUNT(*) AS n FROM gaps').get().n === 0, 'the watchdog’s own canary search is not written to the gaps log (it is not a shopper)');
{ const t = new Date().toISOString(), ins = db.prepare('INSERT INTO gaps (ts, q, uk_min, uk_fast_min, abroad_min, origin, n_abroad) VALUES (?, ?, ?, ?, ?, ?, ?)');
  ins.run(t, 'kettle', 20, null, 6, 'CN', 9); ins.run(t, 'kettle', 20, null, 6, 'CN', 9); ins.run(t, 'umbrella', 10, null, 7, 'CN', 9);
  ins.run(new Date(Date.now() - 2 * 864e5).toISOString(), 'lamp', 5, null, 3, 'CN', 9);
  const { default: w3 } = await import('../../worker.js?nd=' + Date.now()); const j = []; await w3.scheduled({}, env, { waitUntil: p => j.push(p) }); await Promise.all(j);
  const d = byName(await health()).nextday.detail, m = d.match(/^(\d+) of (\d+) searches/);
  ok(m && Number(m[1]) === 3 && /most often: "kettle" \(2\), "umbrella" \(1\)$/.test(d) && !/lamp/.test(d), 'next-day gaps: counts only the last 24 hours and names the searches most often missing (' + d + ')'); }

ok(C.ebay.status === 'ok' && /3 live listings/.test(C.ebay.detail) && C.abroad.status === 'ok' && C.search.status === 'ok', 'eBay UK, eBay abroad and the full search all work');
ok(C.ai.status === 'ok' && /phone charger/.test(C.ai.detail), 'the assistant turns Cantonese 充電器 into English shop words');
ok(C.feeds.status === 'info' && C.activity.status === 'info', 'feeds (not connected yet) and visitors are information, not problems');
ok(h.uptime24h === 100 && h.controlKeySet === true, 'uptime 100% and the control key is set');
ok(db.prepare("SELECT COUNT(*) AS n FROM checks WHERE run = 'old'").get().n === 0, 'checks older than 14 days are tidied away');

// 2) eBay sign-in goes bad: the watchdog gets a fresh one and logs an automatic fix
S.tokenBroken = true; S.tokens = 0;
const { default: w2 } = await import('../../worker.js?fresh=' + Date.now()); // fresh memory, so the first token is the broken one
const jobs = []; await w2.scheduled({}, env, { waitUntil: p => jobs.push(p) }); await Promise.all(jobs);
h = await health(); C = byName(h);
ok(C.ebay.status === 'ok' && /fresh eBay sign-in/.test(C.ebay.fixed || ''), 'broken eBay sign-in: fixed automatically with a fresh one');
ok(h.incidents.some(i => i.name === 'ebay' && i.status === 'auto-fixed'), 'the automatic fix is logged in problems and fixes');
S.tokenBroken = false;

// 3) Website down: a problem is opened, then closed when it works again
S.siteDown = true; await tick(); h = await health(); C = byName(h);
ok(C.website.status === 'fail' && h.overall === 'fail', 'website down: check fails and overall shows a problem');
ok(h.incidents.some(i => i.name === 'website' && i.status === 'open'), 'an open problem is logged for the website');
await tick();
ok(db.prepare("SELECT COUNT(*) AS n FROM incidents WHERE name = 'website'").get().n === 1, 'a second failing run updates the same problem, no duplicates');
S.siteDown = false; await tick(); h = await health();
const web = h.incidents.find(i => i.name === 'website');
ok(web.status === 'resolved' && web.closed && /Working again/.test(web.fixes), 'website back: the problem is closed as resolved');
ok(byName(h).website.history.slice(-3).join(',') === 'fail,fail,ok', '24-hour history shows fail, fail, ok for the website');

// 4) "Run checks now" is limited to once every 5 minutes
const before = db.prepare('SELECT COUNT(*) AS n FROM checks').get().n;
await health('?run=1');
ok(db.prepare('SELECT COUNT(*) AS n FROM checks').get().n === before, 'run now within 5 minutes of the last run does nothing extra');

// 5) Ideas: proposals wait; decisions and new ideas need the control key
db.prepare("INSERT INTO ideas (created, title, why, effort, source, status) VALUES (?, 'Fix the From abroad row', 'Shows nothing today', 'small', 'claude', 'proposed')").run(new Date().toISOString());
const post = async b => (await worker.fetch(new Request('https://api.test/ideas', { method: 'POST', body: JSON.stringify(b) }), env, {})).status;
ok(await post({ action: 'decide', id: 1, decision: 'approved', key: 'wrong' }) === 403, 'approving without the right control key is refused');
ok(db.prepare('SELECT status FROM ideas WHERE id = 1').get().status === 'proposed', 'and the idea stays proposed');
ok(await post({ action: 'decide', id: 1, decision: 'approved', key: 'k3y' }) === 200 && db.prepare('SELECT status FROM ideas WHERE id = 1').get().status === 'approved', 'with the control key, the idea is approved');
ok(await post({ action: 'add', title: 'Add a Christmas cut-off page', why: 'People ask', key: 'k3y' }) === 200, 'the founder can add an idea');
h = await health();
ok(h.ideas.find(i => i.title.startsWith('Add a Christmas')).status === 'approved' && h.ideas.find(i => i.source === 'you'), 'the founder’s own idea counts as approved');
ok(await post({ action: 'add', title: '<script>x</script>', key: 'k3y' }) === 200 && !JSON.stringify((await health()).ideas).includes('<script>'), 'angle brackets are stripped from ideas');

// 6) The nightly deep test's row shows alongside the 30-minute checks, not instead of them
db.prepare("INSERT INTO checks (ts, run, name, status, detail) VALUES (?, 'deep-x', 'deep', 'ok', '163 engine checks passed')").run(new Date(Date.now() + 1000).toISOString());
h = await health();
ok(h.checks.length === 15 && h.checks.find(c => c.name === 'deep').label === 'Nightly deep test', 'nightly deep test appears alongside the 14 regular checks');
ok(h.lastRun && h.lastRun < new Date(Date.now() + 1000).toISOString(), 'last run time is the 30-minute watchdog, not the nightly test');

// 7) Shop rules: a service whose next-check date has come, or whose facts are over 30 days old, is flagged for re-checking
{ const [a, b] = REG.services, keepA = { ...a }, keepB = { ...b };
  a.nextCheck = '2000-01-01';
  b.checked = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10);
  const { default: w4 } = await import('../../worker.js?reg=' + Date.now()); const j = []; await w4.scheduled({}, env, { waitUntil: p => j.push(p) }); await Promise.all(j);
  const r = byName(await health()).registry;
  ok(r.status === 'warn' && /^2 shop rule\(s\) due for re-checking/.test(r.detail) && r.detail.includes(a.retailer + ' ' + a.service) && r.detail.includes(b.retailer + ' ' + b.service),
    'shop rules: a passed next-check date and a check over 30 days old are both flagged (' + r.detail + ')');
  b.checked = new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10); a.nextCheck = '2099-01-01';
  const { default: w5 } = await import('../../worker.js?reg2=' + Date.now()); const j2 = []; await w5.scheduled({}, env, { waitUntil: p => j2.push(p) }); await Promise.all(j2);
  ok(byName(await health()).registry.status === 'ok', 'shop rules checked 20 days ago are not flagged');
  Object.assign(a, keepA); Object.assign(b, keepB); }

// The :17 timer (26 Dec, "Why did nobody click?" published): it re-runs one no-click search and writes no watchdog checks.
{ const before = db.prepare('SELECT count(*) n FROM checks').get().n;
  db.prepare("INSERT INTO events (ts, type, typed, understood, results) VALUES (?, 'search', 'cordless drill', 'cordless drill', 2)").run(new Date().toISOString());
  const jobs = []; await worker.scheduled({ cron: '17 * * * *' }, env, { waitUntil: p => jobs.push(p) }); const [r] = await Promise.all(jobs);
  ok(db.prepare('SELECT count(*) n FROM checks').get().n === before, 'the :17 timer does not run the watchdog');
  const row = db.prepare('SELECT * FROM noclick_checks').get();
  ok(row && row.search === 'cordless drill' && /real result|finds nothing|accessories/.test(row.reason), 'the :17 timer saves one checked reason (' + JSON.stringify(r) + ')'); }
