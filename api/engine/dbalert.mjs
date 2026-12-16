// Is the database still saving? (approved idea #12, "Alert JP when the database stops saving".)
// Why: on 7 Dec Cloudflare's free daily write limit refused every write from about 01:00 to midnight UTC; the 30-minute
// watchdog saved nothing for 23 hours and no incident or GitHub issue was opened, because the watchdog records problems
// in the very database that had stopped saving. The nightly deep test runs in GitHub, so it can open an issue instead.
// Usage in the workflow: node api/engine/dbalert.mjs <save step outcome> <wrangler --json output file>
// Prints a plain-English problem (and exits 0) or nothing.
import { readFileSync } from 'node:fs';

// The newest watchdog time from `wrangler d1 execute --json` output ([{ results: [{ t }] }]), or '' if unreadable.
export function newestFrom(text) {
  try { const j = JSON.parse(text); return String((Array.isArray(j) ? j[0] : j)?.results?.[0]?.t || ''); } catch { return ''; }
}

export function dbAlert({ saveOutcome, newest, now = Date.now(), maxHours = 2 }) {
  const out = [];
  if (saveOutcome === 'failure') out.push('The nightly test could not save its result to the database.');
  const t = Date.parse(newest || '');
  if (!newest || Number.isNaN(t)) out.push('The database could not be read to find the watchdog’s latest check.');
  else if (now - t > maxHours * 3600e3) out.push(`The 30-minute watchdog last saved a check ${Math.round((now - t) / 3600e3)} hours ago (${newest}). It has stopped, or the database is refusing writes (often Cloudflare’s free 100,000 writes a day running out).`);
  return out.join(' ');
}

if (process.argv[1] && process.argv[1].endsWith('dbalert.mjs')) {
  let text = ''; try { text = readFileSync(process.argv[3] || '/dev/null', 'utf8'); } catch {}
  const msg = dbAlert({ saveOutcome: process.argv[2], newest: newestFrom(text) });
  if (msg) console.log(msg);
}
