// Approved idea #17: HQ shows a failed permission scan the same morning (16 Dec: two scans crashed unflagged; 19 Dec 10:52: killed at 30 min).
const { permscanRunProblem } = await import('../../worker.js');
let passed = 0, failed = 0;
const ok = (c, m) => { if (!c) { failed++; console.error('FAIL', m); process.exitCode = 1; } else { passed++; console.log('ok  ', m); } };

const summary = '2026-12-19T09:34:06.497Z';
ok(permscanRunProblem(undefined, summary) === null, 'no run listed: nothing to warn about');
ok(permscanRunProblem({ status: 'completed', conclusion: 'success', run_started_at: '2026-12-20T05:30:00Z' }, summary) === null, 'last run succeeded: fine');
ok(permscanRunProblem({ status: 'in_progress', conclusion: null, run_started_at: '2026-12-20T05:30:00Z' }, summary) === null, 'still running: fine');
const k = permscanRunProblem({ status: 'completed', conclusion: 'cancelled', run_started_at: '2026-12-19T10:52:29Z' }, summary);
ok(k && /2026-12-19 10:52/.test(k) && /stopped/.test(k), 'the 19 Dec 10:52 run killed after the 09:34 summary: Failed, with the time');
ok(/crashed/.test(permscanRunProblem({ status: 'completed', conclusion: 'failure', created_at: '2026-12-16T01:22:00Z' }, '2026-12-15T05:30:00Z')), 'a crash (16 Dec 01:22) says it crashed');
ok(permscanRunProblem({ status: 'completed', conclusion: 'failure', run_started_at: '2026-12-19T08:00:00Z' }, summary) === null, 'a failure before the last good summary is already fixed: fine');
ok(permscanRunProblem({ status: 'completed', conclusion: 'failure', run_started_at: '2026-12-19T08:00:00Z' }, null) !== null, 'a failure and no summary at all: Failed');
console.log(`${passed} passed, ${failed} failed`);
