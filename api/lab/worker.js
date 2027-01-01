// Vefra Lab: the sandbox, a Cloudflare Worker ("nolag-lab") separate from the live search engine ("nolag-api").
// All the logic is in lab.js; this file only connects it to Cloudflare: web requests, the morning trial (one of its five sample
// searches each hour from 06:17 to 10:17 UTC, so no run goes over the free plan's 50 outside calls), and, at 17 minutes past
// each of the other 19 hours, one extra search per free experiment.
import { app, trialStep, hourlyTry, TRIAL_QUERIES } from './lab.js';

// A failed save (for example Cloudflare's free daily write limit) must answer politely, with CORS headers:
// without them the browser can only say "Failed to fetch" and HQ can't show the real reason.
const friendlyError = e => /limit/i.test(String(e && e.message)) ?
  'The database is refusing saves right now: Cloudflare\u2019s free daily limit, which resets at midnight UK time. Nothing was saved \u2014 try this again after midnight, or sooner if the Cloudflare plan is upgraded.' :
  'Something went wrong in the engine: ' + String((e && e.message) || e).slice(0, 140);
const errorReply = (e, origin) => new Response(JSON.stringify({ ok: false, error: friendlyError(e) }),
  { status: 500, headers: { 'Access-Control-Allow-Origin': origin, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const LAB_ORIGINS = ['https://www.jpfsystems.co', 'https://jpfsystems.co'];

export default {
  fetch: async (req, env, ctx) => {
    try { return await app.fetch(req, env, ctx); }
    catch (e) { const o = req.headers.get('Origin') || ''; return errorReply(e, LAB_ORIGINS.includes(o) ? o : LAB_ORIGINS[0]); }
  },
  scheduled: (event, env, ctx) => {
    const at = new Date(event.scheduledTime || Date.now());
    const step = at.getUTCHours() - 6, inTrial = step >= 0 && step < TRIAL_QUERIES.length;
    // Added 28 Dec: the :47 run (06:47 to 10:47) only catches up morning-trial searches the :17 run was cut off before.
    // The :57 run is a second pass of the same catch-up (the 07:47 one on 28 Dec was itself cut off after 1 of 3): any
    // minute from :40 catches up, and an experiment that already has the search is skipped, so a repeat costs nothing.
    if (at.getUTCMinutes() >= 40) { if (inTrial) ctx.waitUntil(trialStep(env, step, at, undefined, { catchUp: true })); return; }
    ctx.waitUntil(inTrial ? trialStep(env, step, at) : hourlyTry(env, at));
  },
};
