// Tests for the "is the database still saving?" alert in the nightly deep test (approved idea #12).
import { dbAlert, newestFrom } from '../dbalert.mjs';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } };
const now = Date.parse('2026-12-16T04:30:00Z');

ok(newestFrom('[{"results":[{"t":"2026-12-16T04:00:43.960Z"}],"success":true}]') === '2026-12-16T04:00:43.960Z', 'reads the newest time from wrangler’s JSON');
ok(newestFrom('✘ [ERROR] something') === '' && newestFrom('') === '', 'unreadable output gives nothing');
ok(dbAlert({ saveOutcome: 'success', newest: '2026-12-16T04:00:43.960Z', now }) === '', 'all well: no alert');
ok(/could not save/.test(dbAlert({ saveOutcome: 'failure', newest: '2026-12-16T04:00:43.960Z', now })), 'the nightly save failing raises an alert');
ok(/23 hours ago/.test(dbAlert({ saveOutcome: 'success', newest: '2026-12-15T05:30:00Z', now })), 'a watchdog silent for 23 hours (as on 7 Dec) raises an alert');
ok(dbAlert({ saveOutcome: 'success', newest: '2026-12-16T02:45:00Z', now }) === '', 'a check under 2 hours old is fine');
ok(/could not be read/.test(dbAlert({ saveOutcome: 'success', newest: '', now })), 'a database that can’t even be read raises an alert');

console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
