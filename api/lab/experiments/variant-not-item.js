// Experiment: a look-alike is not the thing. An electric heat pad is not a hot water bottle, and a cold-and-flu combo is not
// plain paracetamol.
// Why: approved idea #11 ("Keep look-alike products below the real thing", JP, control room). The care check of 6 Dec found 5 of
// the top 8 "hot water bottle" results were electric heat pads and "paracetamol" led with a cold-and-flu combo. Someone who
// searched the plain thing may still want the other kind, so the plan is to move them down, never to remove them.
// Rules tried here (word lists, so each trial shows exactly what they catch):
//   (a) powered version: the search names a thing whose plain kind has no plug or battery (hot water bottle, blanket, slippers,
//       gloves, socks...), and the name says electric, rechargeable, heated, USB, cordless or battery powered, which the shopper
//       did not search. "Electric blanket" searched keeps electric blankets.
//   (b) stand-in: for a hot water bottle search, a heat pad, heat pack or wheat bag that is not itself called a hot water bottle.
//   (c) combination medicine: the search is one plain medicine (paracetamol, ibuprofen, aspirin, cetirizine, loratadine) and the
//       name adds cold and flu, codeine, caffeine, a decongestant, "plus" or "day and night", which the shopper did not search.
// How: one live search per trial (like parts-not-products) and it reports which results the live engine did NOT already move
// down that these rules would. Each trial also checks one look-alike-prone "probe" search against NoLag Direct only (NoLag's own
// database, no outside calls). Costs nothing.
// Publishing plan (only if JP approves in HQ): the same rules join the live accessory check (isAcc in api/worker.js), so these
// results move below the real things, like cases and cables do now. Nothing is removed.
import own from './own-engine.js';
import { wordsOf } from './parts-not-products.js';

const B = '(?<![\\p{L}\\p{N}])', E = '(?![\\p{L}\\p{N}])';
const has = (s, re) => new RegExp(B + re + E, 'u').test(s);
// Things whose ordinary kind has no plug or battery. Phrases are matched against the whole search.
const PLAIN = ['hot water bottles?', 'blankets?', 'throws?', 'slippers', 'gloves', 'socks', 'scarf', 'scarves', 'hats?', 'mugs?', 'pillows?',
  'duvets?', 'sleeping bags?', 'lunch box(?:es)?', 'water bottles?', 'candles?'];
const POWER = '(electric(?:al)?|rechargeable|heated|usb|cordless|battery[\\s-]+(?:powered|operated)|plug[\\s-]?in)';
const STAND_IN = '(heat(?:ing)? pads?|heat packs?|wheat bags?|heat wraps?)';
const MEDS = /^(paracetamol|ibuprofen|aspirin|cetirizine|loratadine)$/;
const COMBO = '(cold (?:and|&) flu|cold & flu|codeine|caffeine|decongestant|phenylephrine|pseudoephedrine|plus|day (?:and|&) night|day & night)';

// Pure, so the rules can be tested on their own. Returns a short reason ("electric", "heat pad", "cold and flu") or null.
export function variantOf(name, words) {
  const n = String(name || '').toLowerCase().replace(/\s+/g, ' ');
  const key = (words || []).map(w => String(w).toLowerCase()).filter(w => w.length > 1);
  if (!n || !key.length) return null;
  const q = key.join(' ');
  const searched = re => has(q, re);
  // (a) powered version of a plain thing
  if (PLAIN.some(p => has(q, p)) && !searched(POWER)) {
    const m = n.match(new RegExp(B + POWER + E, 'u'));
    if (m) return m[1].replace(/[\s-]+/g, ' ');
  }
  // (b) a stand-in for a hot water bottle that does not call itself one
  if (has(q, 'hot water bottles?') && !has(n, 'hot water bottles?') && !searched(STAND_IN)) {
    const m = n.match(new RegExp(B + STAND_IN + E, 'u'));
    if (m) return m[1];
  }
  // (c) a combination medicine for a plain-medicine search
  if (key.some(k => MEDS.test(k)) && !searched(COMBO)) {
    const m = n.match(new RegExp(B + COMBO + E, 'u'));
    if (m) return m[1].replace('&', 'and');
  }
  return null;
}

export const PROBES = ['hot water bottle', 'blanket', 'slippers', 'gloves', 'paracetamol', 'socks', 'ibuprofen', 'mug'];

const money = v => (v > 0 ? '£' + Number(v).toFixed(2) : '?');
const names = list => list.slice(0, 5).map(f => `${f.name} (${f.kind}, ${money(f.price)})`).join('; ');

export default {
  id: 'variant-not-item',
  async run({ env, q, live, probe, at = new Date() }) {
    const words = wordsOf(q);
    let res = null;
    try { res = live ? await live('/search?q=' + encodeURIComponent(q)) : null; } catch { res = null; }
    if (!res || !Array.isArray(res.products)) return { ok: false, error: `The live search didn’t answer for “${q}”, so the lab couldn’t check it for look-alikes.` };
    const all = res.products.filter(p => p && p.name);
    const notMoved = all.filter(p => !p.accessory);
    const flagged = notMoved.map(p => ({ name: String(p.name).slice(0, 120), shop: p.shop, price: Number(p.price) || 0, src: p.src, kind: variantOf(p.name, words) })).filter(p => p.kind);
    const topChanges = !!(notMoved[0] && variantOf(notMoved[0].name, words));
    const qq = String(q || '').toLowerCase().trim();
    const tryProbe = async pq => {
      if (!pq || pq === qq) return null;
      try {
        const r = await own.run({ env, q: pq });
        if (!r.ok) return null;
        const items = r.items || [], pw = wordsOf(pq);
        const pf = items.map(i => ({ name: String(i.name).slice(0, 120), price: Number(i.total) || 0, kind: variantOf(i.name, pw) })).filter(i => i.kind);
        return { q: pq, checked: items.length, flagged: pf.length, names: names(pf) };
      } catch { return null; } // a probe failing must never fail the trial itself
    };
    let p;
    if (probe !== undefined) p = await tryProbe(probe);
    else {
      const h = at.getUTCHours() % PROBES.length;
      p = await tryProbe(PROBES[h]);
      if (!p || !p.checked) p = (await tryProbe(PROBES[(h + 1) % PROBES.length])) || p;
    }
    const probeLine = !p ? '' : !p.checked ? ` Probe "${p.q}": no NoLag Direct results.`
      : ` Probe "${p.q}" (NoLag Direct): ${p.flagged} of ${p.checked} read as look-alikes${p.flagged ? `: ${p.names}` : ''}.`;
    return {
      ok: true, flagged,
      summary: { found: flagged.length, results: all.length, alreadyMovedDown: all.length - notMoved.length, checked: notMoved.length,
        flagged: flagged.length, topChanges, flaggedNames: names(flagged),
        probe: p ? p.q : null, probeChecked: p ? p.checked : 0, probeFlagged: p ? p.flagged : 0, probeNames: p ? p.names : '' },
      verdict: (!all.length ? 'The live search found nothing for this search, so there was nothing to check.'
        : !flagged.length ? `Of ${all.length} live results (${all.length - notMoved.length} already moved down as accessories), none read as a look-alike of the thing; nothing would change.`
        : `${flagged.length} of ${notMoved.length} live results read as a different kind of the thing${topChanges ? ', including the first one' : ''}: ${flagged.slice(0, 3).map(f => `"${f.name}" (${f.kind})`).join(', ')}. They would move below the real things. Check these names: if any is what a shopper searching this wants, the rule is too strict.`) + probeLine,
    };
  },
};
