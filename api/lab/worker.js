// NoLag Lab: the sandbox, a Cloudflare Worker ("nolag-lab") separate from the live search engine ("nolag-api").
// All the logic is in lab.js; this file only connects it to Cloudflare: web requests, the full morning trial at 06:17 UTC,
// and, at 17 minutes past each of the other 23 hours, one extra search per free experiment.
import { app, trials, hourlyTry } from './lab.js';

export default {
  fetch: (req, env, ctx) => app.fetch(req, env, ctx),
  scheduled: (event, env, ctx) => {
    const at = new Date(event.scheduledTime || Date.now());
    ctx.waitUntil(at.getUTCHours() === 6 ? trials(env) : hourlyTry(env, at));
  },
};
