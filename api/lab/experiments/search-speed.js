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
  // The runner-up says how much speeding up the slowest source alone could save: in the 15:17 "slippers" trial on
  // 27 Dec eBay took 1.44 s but From abroad 1.10 s and Vefra Direct 0.87 s, so a faster eBay would cut only about a
  // third of a second. Without this a reader of one trial would think fixing eBay halves the wait.
  const second = slowest ? on.filter(s => s !== slowest).sort((a, b) => (Number(b.ms) || 0) - (Number(a.ms) || 0))[0] || null : null;
  // Inside Vefra Direct (added 27 Dec, 22:52 sprint run): the trace's own source carries the engine's own timings when it
  // ran (worker.js OWN_TRACE), because "own 1179ms" (the 22:17 "usb c cable" trial that day) said nothing about WHICH of
  // its reads was the wait. idx/stats/wait are when each parallel read came back; main and rank are durations after them.
  const d = (t.sources.find(s => s.id === 'own') || {}).detail;
  const ownDetail = d ? `index back at ${d.idx || 0}ms, shop count at ${d.stats || 0}ms, waiting count at ${d.wait || 0}ms; then the product read took ${d.main || 0}ms and ranking ${d.rank || 0}ms` : '';
  return {
    ownDetail,
    totalMs: Number(t.ms) || 0,
    slowest: slowest ? slowest.id : '',
    slowestMs: slowest ? Number(slowest.ms) || 0 : 0,
    afterMs: after,
    runnerUp: second ? second.id : '',
    runnerUpMs: second ? Number(second.ms) || 0 : 0,
    products: Array.isArray(j.products) ? j.products.length : 0,
    sourcesOn: on.length,
    feedsMs: ms.feeds || 0, ebayMs: ms.ebay || 0, abroadMs: ms.abroad || 0,
    amazonMs: ms.amazon || 0, cjMs: ms.cj || 0, ownMs: ms.own || 0,
    perSource: t.sources.map(s => `${s.id} ${Number(s.ms) || 0}ms${s.on ? '' : ' (off)'}${s.error ? ' error: ' + s.error : ''}`).join('; '),
    errors: t.sources.filter(s => s.error).map(s => s.id).join(', '),
  };
}

// Plain names for JP: the trace ids mean nothing outside the code.
const NAMES = { feeds: 'the shop feeds', local: 'local shops', ebay: 'live eBay', amazon: 'Amazon', cj: 'CJ shops', abroad: 'From abroad', own: 'Vefra Direct' };
const sec = ms => `${(ms / 1000).toFixed(1)} s`;
export function plainVerdict(q, s) {
  const name = id => NAMES[id] || id;
  let v = `"${q}" took ${sec(s.totalMs)}. The wait was ${name(s.slowest)} (${sec(s.slowestMs)})`;
  // The 00:17 "yoga mat" trial on 28 Dec said "making From abroad instant would save about 0.0 s":
  // From abroad (1070ms) and live eBay (1069ms) finished together, so say that plainly instead.
  if (s.runnerUp && s.slowestMs - s.runnerUpMs < 50) v += `; ${name(s.runnerUp)} finished at the same moment (${sec(s.runnerUpMs)}), so both would need to be faster before the search feels quicker`;
  else if (s.runnerUp) v += `; next was ${name(s.runnerUp)} (${sec(s.runnerUpMs)}), so making ${name(s.slowest)} instant would save about ${sec(Math.max(0, s.slowestMs - s.runnerUpMs))}`;
  v += '.';
  if (s.afterMs >= 100) v += ` A further ${sec(s.afterMs)} was Vefra's own work after the sources answered.`;
  return v;
}

export default {
  id: 'search-speed',
  async run({ q, area, live }) {
    const j = await live(`/search?trace=1&area=${area || 'SE1'}&q=${encodeURIComponent(q)}`);
    const s = speedReport(j);
    if (!s) return { ok: false, error: 'The live search returned no trace, so there is nothing to time.' };
    const verdict = plainVerdict(q, s) + ` ${s.products} products shown. (Each source: ${s.perSource}.)`
      + (s.ownDetail ? ` Inside Vefra Direct: ${s.ownDetail}.` : '')
      + (s.errors ? ` Sources with errors: ${s.errors}.` : '');
    return { ok: true, items: [], summary: { found: s.products, ...s }, verdict };
  },
};
