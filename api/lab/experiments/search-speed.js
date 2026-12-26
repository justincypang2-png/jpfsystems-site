// Experiment: where does the wait go? Times the live /search source by source, every hour.
// Why: the foundation sprint (JP, 26 Dec 2026) wants /search profiled with trace=1, but the sprint's unattended cloud
// runs cannot fetch the live URL over the network (the 15:03 and 15:50 sprint runs on 26 Dec both hit a fetch-approval
// wall with nobody there to answer it). The lab already runs the live engine in-process against the same D1 database
// (ctx.live, api/lab/lab.js), so this experiment records the per-source milliseconds every hour and the sprint reads
// them from lab_runs instead of fetching live. Timings carry the lab worker's own location and load, so they say where
// the wait goes (which source, how much is work after the sources answered), not the exact milliseconds a shopper sees.
// It changes nothing a shopper sees, and reads only: the one write is the lab_runs row every trial saves anyway.

// Reads a /search?trace=1 answer into plain numbers. Pure, so the arithmetic can be tested on its own.
export function speedReport(j) {
  const t = j && j.trace;
  if (!t || !Array.isArray(t.sources)) return null;
  const on = t.sources.filter(s => s.on);
  const ms = Object.fromEntries(t.sources.map(s => [s.id, Number(s.ms) || 0]));
  const slowest = on.slice().sort((a, b) => (Number(b.ms) || 0) - (Number(a.ms) || 0))[0] || null;
  // The live sources run side by side (api/worker.js starts their promises before the database search), so a shopper
  // waits for the slowest one, not the sum. What is left of the total is work not hidden behind that source: matching,
  // delivery dates, local shops, grouping — the part only a code change here can cut.
  const after = Math.max(0, (Number(t.ms) || 0) - (slowest ? Number(slowest.ms) || 0 : 0));
  return {
    totalMs: Number(t.ms) || 0,
    slowest: slowest ? slowest.id : '',
    slowestMs: slowest ? Number(slowest.ms) || 0 : 0,
    afterMs: after,
    products: Array.isArray(j.products) ? j.products.length : 0,
    sourcesOn: on.length,
    feedsMs: ms.feeds || 0, ebayMs: ms.ebay || 0, abroadMs: ms.abroad || 0,
    amazonMs: ms.amazon || 0, cjMs: ms.cj || 0, ownMs: ms.own || 0,
    perSource: t.sources.map(s => `${s.id} ${Number(s.ms) || 0}ms${s.on ? '' : ' (off)'}${s.error ? ' error: ' + s.error : ''}`).join('; '),
    errors: t.sources.filter(s => s.error).map(s => s.id).join(', '),
  };
}

export default {
  id: 'search-speed',
  async run({ q, area, live }) {
    const j = await live(`/search?trace=1&area=${area || 'SE1'}&q=${encodeURIComponent(q)}`);
    const s = speedReport(j);
    if (!s) return { ok: false, error: 'The live search returned no trace, so there is nothing to time.' };
    const verdict = `"${q}" took ${s.totalMs}ms end to end: slowest source ${s.slowest} at ${s.slowestMs}ms (${s.perSource}); `
      + `${s.afterMs}ms was work not hidden behind it. ${s.products} products shown.`
      + (s.errors ? ` Sources with errors: ${s.errors}.` : '');
    return { ok: true, items: [], summary: { found: s.products, ...s }, verdict };
  },
};
