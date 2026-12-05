// NoLag Lab: the sandbox, a Cloudflare Worker ("nolag-lab") separate from the live search engine ("nolag-api").
// All the logic is in lab.js; this file only connects it to Cloudflare (web requests, and the morning trial at 06:17 UTC).
import { app, trials } from './lab.js';

export default {
  fetch: (req, env, ctx) => app.fetch(req, env, ctx),
  scheduled: (event, env, ctx) => ctx.waitUntil(trials(env)),
};
