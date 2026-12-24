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
// 17 Dec (07:40): the first two trials ("air fryer", "phone charger") and their NoLag Direct probes ("ibuprofen" had no Direct
// results so it fell back to "mug") could never show the problem this was built for, which lives in the LIVE results for
// "hot water bottle" and "paracetamol". So each trial now also runs one live search for one of those two TARGETS (they take
// turns by hour) and reports what the rules would move there. One extra live search an hour, about 24 a day: well inside the
// lab's eBay allowance.
// 17 Dec (08:40): the first target check (08:17, "hot water bottle") found 3 of 19 live results were rechargeable electric
// bottles, none of them first. To show what that means for a shopper, the target check now also counts look-alikes in the first
// 8 results before and after moving them down (topShift), the same measure the 6 Dec care check used.
// 17 Dec (09:40): the 09:17 "paracetamol" target check found 0 of 7 look-alikes, but nobody could tell whether that was because
// there were none or because a combo the word lists don't know slipped through. So the target check now also names the first
// 4 results the shopper sees (targetFirst), so each trial can be checked by eye.
// 17 Dec (12:40): the 12:17 "hot water bottle" check found 0 look-alikes of 18, after 3 of 19 at 08:17 and 2 of 19 at 10:17, and
// 1 result had already been moved down by the live engine. Nobody could tell whether eBay's answer had changed or the live engine
// already moves some look-alikes down itself (which would make publishing worth less). So the target check now also names the
// results the live engine already moved down that these rules would catch too (targetHandled).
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
// 17 Dec (15:40): (d) a different thing that only shares words. The 14:17 "hot water bottle" check showed a tado thermostat "with
// Hot Water Control" (£156.17) 3rd and an Epson ink bottle (£15.83) 4th of the first results: neither is a look-alike, they just
// share "hot water" or "bottle". For a search that names one of these multi-word things, a result whose name never says the
// whole thing (hyphen, run-together and plural spellings allowed) is reported as "other thing". Only phrases a trial has shown
// the problem for are listed, so ordinary searches are untouched; like the rest, it would only move a result down.
const COMPOUNDS = ['hot[\\s-]?water[\\s-]+bottles?'];
// Kept narrow on purpose: "balance" (New Balance), "cross", "fitness", "core" (Core Black), "hand" (second hand) and "grip" all
// appear in the names of real shoes, so they are not on the list.
const TRAINER_DEVICE = '(resistance|pedal|finger|arm|wrist|potty|toilet|abs?|turbo|bike|elliptical)';
const SHOE = '(shoes?|footwear|sneakers?|running|uk size|size \\d+)';
const ANIMAL = '(?:dogs?|cats?|pupp(?:y|ies)|kittens?|pets?|horses?|pon(?:y|ies)|equine|canine|feline|hoof|hooves)';
const FOR_PEOPLE = '(?:riding|riders?|decorated|motif|logo|prints?|design|pattern|love|hobby|rocking)';
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const MEDS = /^(paracetamol|ibuprofen|aspirin|cetirizine|loratadine)$/;
const OTHER_MEDS = ['paracetamol', 'ibuprofen', 'aspirin', 'cetirizine', 'loratadine'];
// 17 Dec (10:40): widened. The first list only knew "cold and flu", so combos sold under other plain words would pass for paracetamol:
// "cold + flu" / "cold/flu", "flu" or "cold relief" on its own, "sinus", "congestion", "cough", "all in one", "night" (night-time
// tablets add a sleep aid) and "extra" (UK "Paracetamol Extra" tablets add caffeine). "Max strength" is NOT on the list: plain
// paracetamol is sold that way too. Each is a word the shopper did not search, and the result only moves down, never out.
const COMBO = '(cold\\s*(?:and|&|\\+|/)\\s*flu|cold relief|flu|sinus|congestion|cough|all[\\s-]+in[\\s-]+one|codeine|caffeine|decongestant|phenylephrine|pseudoephedrine|plus|extra|day\\s*(?:and|&)\\s*night|night(?:[\\s-]*time)?)';

// 18 Dec (08:40): eBay sellers list what plain tablets treat in the name: the 07:17 "paracetamol" check's first results included
// "Paracetamol 500mg Caplets, Fever, Pain Relief", and a seller adding "Cold Flu" to that list would have had plain paracetamol
// moved down as a combo. So a symptom word (flu, cold relief, sinus, congestion, cough) only counts when the name does not
// read as the searched medicine alone: the medicine named with exactly one strength in mg and no word for a second
// ingredient (codeine, caffeine, decongestant, phenylephrine, pseudoephedrine, plus, extra, day and night, night, all in one, max: "Max" cold and flu
// tablets carry 1000mg paracetamol with a decongestant).
// Brand combos that don't name the medicine ("Lemsip Max Cold & Flu", "Boots Cold & Flu Relief") are still caught.
const SYMPTOM = '(cold\\s*(?:and|&|\\+|/)\\s*flu|cold relief|flu|sinus|congestion|cough)';
const SECOND = '(codeine|caffeine|decongestant|phenylephrine|pseudoephedrine|guaifenesin|plus|extra|day\\s*(?:and|&)\\s*night|night(?:[\\s-]*time)?|all[\\s-]+in[\\s-]+one|max(?:imum)?)';
export function singleStrength(name, key) {
  const n = String(name || '').toLowerCase();
  const med = (key || []).find(k => MEDS.test(k));
  if (!med || !has(n, med) || has(n, SECOND)) return false;
  return (n.match(/\d+(?:\.\d+)?\s*mg(?![\p{L}])/gu) || []).length === 1;
}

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
  // (b2) 24 Dec (12:36): the 12:17 "hot water bottle" check led with "Microwavable Plushie Hot Water Bottle" (£4.91), ahead of
  // three real rubber bottles. A "microwavable hot water bottle" holds no water: it is a wheat or bead heat pack warmed in the
  // microwave that borrows the name, so (b) missed it. When the shopper did not type microwave, a name that says microwavable
  // is reported as a stand-in. "Plush" alone is not enough: real rubber bottles are sold with plush covers. Moves down, never out.
  if (has(q, 'hot water bottles?') && !searched('microwav\\p{L}*') && has(n, 'microwav(?:e|able|eable|ed)')) return 'microwave heat pack';
  // (d) a different thing sharing some of the words of a multi-word thing (after (a) and (b), which name the kind more exactly)
  const cp = COMPOUNDS.find(p => has(q, p));
  if (cp && !has(n, cp)) return 'other thing';
  // (e) 22 Dec (03:40): a word with two meanings. The 03:17 "trainers" trial's NoLag Direct results included "Fitness Mad Safety
  // Resistance Trainer Medium - Blue" (an exercise band, £1.00 off at Central Sports), which the price-history check then badged as
  // a price drop: someone searching "trainers" wants shoes. So for a "trainers" search, a name that calls itself a resistance,
  // pedal, grip, potty or similar trainer, and never says shoe, footwear or sneaker, is reported as "other thing". Only when the
  // shopper did not type that kind themselves ("resistance trainer" is left alone). Moves down, never out.
  if (has(q, 'trainers?') && !searched(TRAINER_DEVICE) && !has(n, SHOE)) {
    if (new RegExp(B + TRAINER_DEVICE + '[\\s-]+trainers?' + E, 'u').test(n)) return 'other thing';
  }
  // (f) 24 Dec (00:40): made for an animal. The 00:17 trial searched "face moisturiser"; NoLag Direct also holds "Keratex Hoof
  // Moisturiser", "Lincoln Intensive Hoof Moisturiser" and 2 more hoof creams, which a plain "moisturiser" search would show
  // beside face creams. Run over the 7,200 NoLag Direct names that mention an animal: 81 of 127 "shampoo" names are dog or horse
  // shampoos, 93 of 122 "coat" names dog coats or horse coat sprays, 33 of 46 "bed" names dog beds. So when the shopper named no
  // animal, a name that says hoof, canine or feline, says "for dogs/horses/pets...", or puts the animal right before the searched
  // word ("Dog Shampoo", "Horse Towel") is reported as "for animals". Left alone, because the same run showed them to be things for
  // people: riding socks ("Socks for Horse Riders"), and anything printed, decorated or with a motif ("Dog Decorated Mug",
  // "Christmas Cats Tea Towel", "Horse Logo Bath Towel"); "PET" in capitals is the plastic ("Aarke PET Water Bottle"). Moves down, never out.
  if (!searched(ANIMAL)) {
    const a = String(name || '').replace(/(?<![\p{L}\p{N}])PET(?![\p{L}\p{N}])/gu, 'plastic').toLowerCase().replace(/\s+/g, ' ');
    if (!has(a, FOR_PEOPLE) && (has(a, '(?:hoof|hooves|canine|feline)') || has(a, 'for (?:your |the |a )?' + ANIMAL)
      || key.some(w => has(a, ANIMAL + '[\\s-]+' + esc(w.replace(/([^s])s$/, '$1')) + '(?:e?s)?')))) return 'for animals';
  }
  // (c) a combination medicine for a plain-medicine search
  if (key.some(k => MEDS.test(k)) && !searched(COMBO)) {
    const m = n.match(new RegExp(B + COMBO + E, 'u'));
    if (m && !(has(m[1], SYMPTOM) && singleStrength(n, key))) return m[1].replace(/\s*(?:&|\+|\/)\s*/, ' and ').replace(/[\s-]+/g, ' ');
    // 19 Dec (19:40): the 19:17 "paracetamol" check moved Paracetamol Plus Extra down, but the result that would then lead was
    // "NUMARK Combogesic - Paracetamol + Ibuprofen 500mg/200mg" (£8.95): two medicines, neither word on the combo list. So a
    // name that also names a second plain medicine the shopper did not search is a combination too. Moves down, never out.
    const other = OTHER_MEDS.find(o => !key.includes(o) && has(n, o));
    if (other) return 'with ' + other;
  }
  return null;
}

// What a shopper would see: how many look-alikes sit in the first n results now, and after the rules move them down with the
// accessories (real things first, everything moved down after, each group in the engine's own order). The care check of 6 Dec
// counted the first 8 ("5 of the top 8 were heat pads"), so n is 8 to compare like for like.
export function topShift(products, words, n = 8) {
  const list = (products || []).filter(x => x && x.name);
  const isV = x => !x.accessory && !!variantOf(x.name, words);
  const after = [...list.filter(x => !x.accessory && !isV(x)), ...list.filter(x => x.accessory || isV(x))];
  return { before: list.slice(0, n).filter(isV).length, after: after.slice(0, n).filter(isV).length };
}

// 17 Dec (11:40): the 11:17 "paracetamol" check rightly caught Anadin Extra (aspirin + paracetamol) but reported "1 look-alike in
// the first 8 now, 1 after" because there were only 7 results, so the top-8 count could not show any change at all. So each
// look-alike now also reports where it sits now and where it would sit after moving down ("5th -> 7th of 7"), which shows the
// real difference to a shopper however short the list is.
const ord = k => k + ((k % 100 >= 11 && k % 100 <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[k % 10] || 'th'));
export function moves(products, words) {
  const list = (products || []).filter(x => x && x.name);
  const isV = x => !x.accessory && !!variantOf(x.name, words);
  const after = [...list.filter(x => !x.accessory && !isV(x)), ...list.filter(x => x.accessory || isV(x))];
  return list.map((x, i) => (isV(x) ? { name: String(x.name).slice(0, 60), from: i + 1, to: after.indexOf(x) + 1, of: list.length } : null)).filter(Boolean);
}
export const movesText = ms => (ms || []).slice(0, 3).map(m => `${m.name}: ${ord(m.from)} -> ${ord(m.to)} of ${m.of}`).join('; ');

// 17 Dec (23:40): every "paracetamol" check from 17:17 to 23:17 still said "In the first 8 results: 1 look-alike now, 1 after"
// although Anadin Extra went from 1st to 6th of 6: with 8 results or fewer the count can never change, so it read as "no
// effect". So that count is only given when there are more than 8 results, and when a look-alike was first the verdict names
// what the shopper would see first instead, which is the change that matters on a short list.
export function firstAfter(products, words) {
  const list = (products || []).filter(x => x && x.name);
  const isV = x => !x.accessory && !!variantOf(x.name, words);
  const x = list.find(y => !y.accessory && !isV(y));
  return x ? `${String(x.name).slice(0, 80)} (${money(Number(x.price) || 0)})` : '';
}

export const TARGETS = ['hot water bottle', 'paracetamol'];
export const PROBES = ['hot water bottle', 'blanket', 'slippers', 'gloves', 'paracetamol', 'socks', 'ibuprofen', 'mug', 'moisturiser'];

const money = v => (v > 0 ? '£' + Number(v).toFixed(2) : '?');
// The first few results a shopper sees, so a "found none" trial can be checked by eye.
export const firstNames = (list, n = 4) => (list || []).filter(x => x && x.name).slice(0, n).map(x => `${String(x.name).slice(0, 80)} (${money(Number(x.price) || 0)})`).join('; ');
const names = list => list.slice(0, 5).map(f => `${f.name} (${f.kind}, ${money(f.price)})`).join('; ');

export default {
  id: 'variant-not-item',
  async run({ env, q, live, probe, target, at = new Date() }) {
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
    // The live target check: the searches the care check of 6 Dec found the problem in. A failure here never fails the trial.
    const tq = target !== undefined ? target : TARGETS[at.getUTCHours() % TARGETS.length];
    let t = null;
    if (tq && tq !== qq) {
      try {
        const tr = await live('/search?q=' + encodeURIComponent(tq));
        if (tr && Array.isArray(tr.products)) {
          const tw = wordsOf(tq), tAll = tr.products.filter(x => x && x.name), tNot = tAll.filter(x => !x.accessory);
          const tf = tNot.map(x => ({ name: String(x.name).slice(0, 120), price: Number(x.price) || 0, kind: variantOf(x.name, tw) })).filter(x => x.kind);
          const sh = topShift(tAll, tw), mv = movesText(moves(tAll, tw));
          const th = tAll.filter(x => x.accessory).map(x => ({ name: String(x.name).slice(0, 120), price: Number(x.price) || 0, kind: variantOf(x.name, tw) })).filter(x => x.kind && x.kind !== 'other thing'); // a cover the engine already moves down is not a look-alike
          t = { q: tq, results: tAll.length, checked: tNot.length, flagged: tf.length, top: !!(tNot[0] && variantOf(tNot[0].name, tw)), names: names(tf), top8Before: sh.before, top8After: sh.after,
            first: firstNames(tNot), moves: mv, handled: th.length, handledNames: names(th), firstAfter: firstAfter(tAll, tw) };
        }
      } catch { t = null; }
    }
    const targetLine = !t ? '' : !t.results ? ` Live check "${t.q}": no results.`
      : ` Live check "${t.q}": ${t.flagged} of ${t.checked} results not already moved down read as look-alikes${t.top ? ', including the first one' : ''}${t.flagged ? `: ${t.names}` : ''}.${t.flagged && t.results > 8 ? ` In the first 8 results: ${t.top8Before} look-alike${t.top8Before === 1 ? '' : 's'} now, ${t.top8After} after moving them down.` : ''}${t.moves ? ` Where they would move: ${t.moves}.` : ''}${t.top && t.firstAfter ? ` A shopper would see first instead: ${t.firstAfter}.` : ''}${t.handled ? ` The live engine already moves down ${t.handled} look-alike${t.handled === 1 ? '' : 's'} itself: ${t.handledNames}.` : ''}${t.first ? ` First results: ${t.first}.` : ''}`;
    const probeLine = !p ? '' : !p.checked ? ` Probe "${p.q}": no NoLag Direct results.`
      : ` Probe "${p.q}" (NoLag Direct): ${p.flagged} of ${p.checked} read as look-alikes${p.flagged ? `: ${p.names}` : ''}.`;
    return {
      ok: true, flagged,
      summary: { found: flagged.length, results: all.length, alreadyMovedDown: all.length - notMoved.length, checked: notMoved.length,
        flagged: flagged.length, topChanges, flaggedNames: names(flagged),
        target: t ? t.q : null, targetResults: t ? t.results : 0, targetChecked: t ? t.checked : 0, targetFlagged: t ? t.flagged : 0,
        targetTop: t ? t.top : false, targetNames: t ? t.names : '', targetTop8Before: t ? t.top8Before : 0, targetTop8After: t ? t.top8After : 0,
        targetFirst: t ? t.first : '', targetMoves: t ? t.moves : '', targetHandled: t ? t.handled : 0, targetHandledNames: t ? t.handledNames : '', targetFirstAfter: t ? t.firstAfter : '',
        probe: p ? p.q : null, probeChecked: p ? p.checked : 0, probeFlagged: p ? p.flagged : 0, probeNames: p ? p.names : '' },
      verdict: (!all.length ? 'The live search found nothing for this search, so there was nothing to check.'
        : !flagged.length ? `Of ${all.length} live results (${all.length - notMoved.length} already moved down as accessories), none read as a look-alike of the thing; nothing would change.`
        : `${flagged.length} of ${notMoved.length} live results read as a different kind of the thing${topChanges ? ', including the first one' : ''}: ${flagged.slice(0, 3).map(f => `"${f.name}" (${f.kind})`).join(', ')}. They would move below the real things. Check these names: if any is what a shopper searching this wants, the rule is too strict.`) + targetLine + probeLine,
    };
  },
};
