// Experiment: a shirt, mug or poster with the searched word printed on it is not the searched thing.
// Why: the 01:55 live check on 14 Dec (lab_log) found "Bullseye TV Game Show Custom Dart Shirt" (£48.95) as the first result
// for "tv" in live search, and the overnight sweep the same night had "Watch Me Grow Photo Blanket" (£4.00) as the cheapest
// "watch". The engine already leaves out parts made *for* the item ("for <item>"), toys and figures, but not merchandise that
// only uses the word as a theme. The 01:55 note asked R&D for this because a blunt fix ("shirt" as an accessory word) would also
// drop real shirt dresses from a "dress" search.
// Rule tried here: a name is a theme product when, AFTER the searched word, it names a different kind of thing from the list below
// (shirt, mug, poster, card, book...), that thing was not searched itself, and no "with / and / plus / including" sits between them
// (so "Casio watch with gift card" still counts as a watch). Word order is what makes it safe: "Shirt Dress" names the shirt
// BEFORE "dress", so a dress search keeps it; "TV ... Shirt" names it after, so a TV search drops it.
// How: runs NoLag Direct's search (experiments/own-engine.js, unchanged) and reports which results the rule would leave out, with
// their names, so the hourly trials show whether it only catches merchandise. Reads only NoLag's own database; costs nothing.
// Tightened 14 Dec (04:00 R&D run) after checking the rule against real NoLag Direct names in tracked_products:
// - "print"/"prints" removed: in shop names it is nearly always a pattern ("Baby Blanket, Floral Bunny Print", "Hy Liza Dog
//   Print Waterproof Dog Coat", "Kids Sun Hat - Navy Leopard Print"), so it would have dropped real blankets, coats and hats.
// - the theme word must come after the LAST searched word, not the first: "House of Games Card Game" is a game and "Dog Print
//   Dog Coat" is a dog coat, because the searched word comes again after the theme word.
// - a theme word glued on with a hyphen is not a theme: "Hannspree HannsNote2 e-book reader" is a reader, not a book.
// Publishing plan (only if JP approves in HQ): the same rule joins the live NoLag Direct filter (otherThing in own-engine.js).
import own from './own-engine.js';

export const THEME = /(?<![\p{L}\p{N}-])(t-?shirts?|shirts?|tees?|hoodies?|sweatshirts?|jumpers?|sweaters?|socks|pyjamas|pajamas|onesies?|costumes?|mugs?|posters?|keyrings?|keychains?|magnets?|cards?|ornaments?|baubles?|toppers?|badges?|books?|puzzles?|jigsaws?|cushions?|blankets?|bunting|banners?|wallpapers?|cufflinks|earrings?|necklaces?|pendants?|charms?)(?![\p{L}\p{N}])/gu;
const JOIN = /(?<![\p{L}\p{N}])(with|and|plus|including|inc|incl)(?![\p{L}\p{N}])|[&+]/u;
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const stem = w => w.replace(/-/g, '').replace(/(?:es|s)$/, '');

// Pure, so the rule can be tested on its own. Returns the theme word ("shirt") when the name is merchandise, otherwise null.
export function themeOf(name, words) {
  const n = String(name || '').toLowerCase();
  const key = (words || []).map(w => String(w).toLowerCase()).filter(w => w.length > 1 && !/^(for|the|and|with)$/.test(w));
  if (!key.length) return null;
  const searched = new Set(key.map(stem));
  let last = -1; // where the last mention of any searched word starts
  for (const w of key) {
    for (const m of n.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${esc(w)}(?:e?s)?(?![\\p{L}\\p{N}])`, 'gu'))) last = Math.max(last, m.index);
  }
  if (last < 0) return null;
  for (const m of n.matchAll(THEME)) {
    if (m.index <= last || searched.has(stem(m[1]))) continue;
    if (JOIN.test(n.slice(last, m.index))) continue;
    return m[1];
  }
  return null;
}

export default {
  id: 'theme-not-item',
  async run({ env, q }) {
    const res = await own.run({ env, q });
    if (!res.ok) return { ...res, verdict: res.error || res.verdict };
    const words = String(q || '').toLowerCase().split(/[^\p{L}\p{N}-]+/u).filter(Boolean);
    const items = res.items || [];
    const flagged = items.map(i => ({ name: i.name, shop: i.shop, total: i.total, theme: themeOf(i.name, words) })).filter(i => i.theme);
    const kept = items.filter(i => !themeOf(i.name, words));
    const topChanges = !!(items[0] && themeOf(items[0].name, words));
    const money = v => (v > 0 ? '£' + Number(v).toFixed(2) : '?');
    return {
      ok: true, items: kept, flagged,
      summary: { checked: items.length, flagged: flagged.length, kept: kept.length, topChanges,
        flaggedNames: flagged.slice(0, 5).map(f => `${f.name} (${f.theme}, ${money(f.total)})`).join('; ') },
      verdict: !items.length ? `No NoLag Direct results for this search, so there was nothing to check. ${res.verdict || ''}`.trim()
        : !flagged.length ? `None of the ${items.length} NoLag Direct results looked like a shirt, mug, poster or similar with the word printed on it; nothing would change.`
        : `${flagged.length} of ${items.length} NoLag Direct results would be left out as merchandise rather than the thing itself${topChanges ? ', including the first result' : ''}: ${flagged.slice(0, 3).map(f => `"${f.name}" (${f.theme})`).join(', ')}. Check these names: if any is the real thing, the rule is too strict.`,
    };
  },
};
