// The nightly-import rescue: GitHub skipped the 03:17 nightly (the only Awin run) on 24, 25 and 26 Dec 2026,
// leaving the Awin catalogue three days stale. needsFullRun (api/engine/import.mjs) decides when a daytime
// LOCAL_ONLY run should run the full import itself; main() then records the attempt in lab_cache 'awin-full-run'.
import { needsFullRun } from '../import.mjs';
let passed = 0, failed = 0;
const ok = (c, m) => { if (!c) { failed++; console.error('FAIL', m); process.exitCode = 1; } else { passed++; console.log('ok  ', m); } };
const at = iso => new Date(iso);

// Before 3am UTC the nightly may still be coming (the workflow's scan/tracker rescue waits the same way).
ok(!needsFullRun(undefined, at('2026-12-27T01:49:00Z')), '01:49, never ran: still waits for the nightly');
ok(!needsFullRun('2026-12-24T03:20:00Z', at('2026-12-27T02:59:00Z')), '02:59, three days stale: still waits');

// After 3am a missing or stale marker means the nightly was skipped: run it.
ok(needsFullRun(undefined, at('2026-12-27T03:47:00Z')), '03:47, no marker (first day with the marker code): runs');
ok(needsFullRun('2026-12-26T03:20:00Z', at('2026-12-27T07:47:00Z')), '07:47, last full run yesterday 03:20 (28h ago): runs');
ok(needsFullRun('garbage', at('2026-12-27T09:47:00Z')), 'an unreadable marker reads as "run it", never as "fresh"');

// A fresh marker means the nightly (or an earlier rescue) already ran today: every later hourly run stays local-only.
ok(!needsFullRun('2026-12-27T03:20:00Z', at('2026-12-27T09:47:00Z')), '09:47, full run at 03:20 today (6h ago): stays local-only');
ok(!needsFullRun('2026-12-27T04:30:00Z', at('2026-12-28T01:47:00Z')), 'next day 01:47, 21h old: before 3am, waits');
ok(needsFullRun('2026-12-27T04:30:00Z', at('2026-12-28T03:47:00Z')), 'next day 03:47, 23h old: runs again');

console.log(`${passed} passed, ${failed} failed`);
