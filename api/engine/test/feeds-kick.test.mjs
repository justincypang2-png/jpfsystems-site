// Approved idea #14: when GitHub skips the Product feeds run, the watchdog starts it itself (only with GH_DISPATCH_TOKEN set),
// never twice in a row, and never while a run is queued or running.
const { feedsRunOverdue, startFeedsRun } = await import('../../worker.js');
let passed = 0, failed = 0;
const ok = (c, m) => { if (!c) { failed++; console.error('FAIL', m); process.exitCode = 1; } else { passed++; console.log('ok  ', m); } };

// When is a run overdue? (18 Dec 2026: GitHub ran 5 of the 16 runs asked for, with day gaps of up to 5 hours.)
ok(!feedsRunOverdue(2, 14), 'daytime, read 2 hours ago: not overdue');
ok(feedsRunOverdue(4.5, 14), 'daytime, read 4.5 hours ago: overdue');
ok(!feedsRunOverdue(6.7, 5.9), 'night (05:51), read 6.7 hours ago: not overdue (the 23:08 read on 18 Dec, nightly run still to come)');
ok(feedsRunOverdue(11, 5), 'any hour, read 11 hours ago: overdue');
ok(!feedsRunOverdue(0, 14) && !feedsRunOverdue(NaN, 14), 'no reading: never starts anything');

// Starting the run
const now = Date.parse('2026-12-19T14:00:00Z');
let calls = [], runs = [];
globalThis.fetch = async (u, o = {}) => {
  calls.push({ u: String(u), method: o.method || 'GET', auth: o.headers && o.headers.Authorization, body: o.body });
  if (String(u).endsWith('/runs?per_page=1')) return new Response(JSON.stringify({ workflow_runs: runs }));
  if (String(u).endsWith('/dispatches')) return new Response(null, { status: 204 });
  return new Response('not found', { status: 404 });
};
ok(await startFeedsRun({}, now) === null && calls.length === 0, 'without GH_DISPATCH_TOKEN: does nothing and calls nobody');

const env = { GH_DISPATCH_TOKEN: 'tok' };
runs = [{ status: 'completed', created_at: '2026-12-19T09:31:00Z' }];
let r = await startFeedsRun(env, now);
const post = calls.find(c => c.method === 'POST');
ok(r && r.started && post && /actions\/workflows\/product-feeds\.yml\/dispatches$/.test(post.u) && JSON.parse(post.body).ref === 'main' && post.auth === 'Bearer tok',
  'last run 4.5 hours ago and finished: starts product-feeds.yml on main');

calls = []; runs = [{ status: 'in_progress', created_at: '2026-12-19T13:50:00Z' }];
r = await startFeedsRun(env, now);
ok(r && r.skipped && !calls.some(c => c.method === 'POST'), 'a run already in progress: does not start another');

calls = []; runs = [{ status: 'completed', created_at: '2026-12-19T13:00:00Z' }];
r = await startFeedsRun(env, now);
ok(r && r.skipped && !calls.some(c => c.method === 'POST'), 'last run started an hour ago: does not start another (a fresh run that missed the test shop means the reader is broken)');

globalThis.fetch = async () => new Response('Bad credentials', { status: 401 });
r = await startFeedsRun(env, now);
ok(r && /401/.test(r.error), 'GitHub refuses the token: reports the error instead of throwing');

console.log(`${passed} passed, ${failed} failed`);
