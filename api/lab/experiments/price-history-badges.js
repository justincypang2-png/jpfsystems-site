// Experiment: price-history badges on NoLag Direct results ("Lowest price in 12 days", "Down £8.00 in the last 7 days (was £37.99)").
// Why: JP asked on 14 Dec (00:03) to take ideas from price.com.hk and booking.com; price history is their signature feature, and
// NoLag already holds it: the daily tracker has saved 151,409 price rows since 7 Dec 2026 (tracked_prices, read 14 Dec 00:50 UTC),
// unused by shoppers so far.
// How: runs the own engine's search (experiments/own-engine.js, unchanged), finds each result's tracked product by shop and link,
// reads that product's saved prices, and gives a badge only when the history really shows it:
//   - "Down £X in the last 7 days (was £Y)" when the price fell in the last 7 days (at least £1 and 5%, so pennies don't count);
//   - "Lowest price in <N> days" when today's price is the lowest NoLag has seen AND it was higher before, after at least 3 days of
//     watching (a price that never moved, or moved by pennies, earns no badge: "lowest" would be true but meaningless).
// Only for products sold in one version (one size, one colour). The tracker saves a product's cheapest option that can be bought
// (api/engine/tracker.mjs, line 27), so for a jacket in five sizes the saved "price" jumps when the cheapest size sells out and
// falls back when it returns: no price changed. A check on 14 Dec (05:45 UTC) found 4,928 tracked products whose latest price is
// at least £1 and 5% under their highest, and 2,709 of them (55%) have several options, e.g. a biketart waterproof jacket going
// £85.95 -> £94.50 on 10 Dec. Calling those "£X less" could be untrue, so they get no badge until per-option prices are saved.
// No urgency, no "hurry", no guessing beyond what was saved. It reads only NoLag's own database, so it costs nothing.
// Publishing plan (only if JP approves in HQ): the same badges show on NoLag Direct results in live search, in small plain text.
import own from './own-engine.js';
import { r2 } from './lib.js';

const DAY = 864e5, WEEK = 7 * DAY, MIN_WATCH_DAYS = 3;

// item: an own-engine result { price, shopId }; hist: [{ ts, price }] oldest first, as saved (before any VAT fix); firstSeen: ISO.
// Pure, so the rules can be tested on their own.
export function badgeFor(item, hist, firstSeen, now = Date.now(), variants = 1) {
  if (variants > 1) return null; // the saved price may be a different size or colour from day to day (see the top of this file)
  const k = item.vatAdded ? 1.2 : 1; // the own engine added the VAT a few shops' pages leave out; saved prices are as read
  const prices = (hist || []).filter(h => h.price > 0).map(h => ({ t: Date.parse(h.ts), p: r2(h.price * k) })).filter(h => h.t <= now);
  const cur = item.price;
  if (!(cur > 0) || !prices.length) return null;
  const start = Math.min(Date.parse(firstSeen) || prices[0].t, prices[0].t);
  const days = Math.floor((now - start) / DAY);
  // A drop in the last 7 days: compare with the highest price in force during that week. The tracker saves a row only when the
  // price changes (api/engine/tracker.mjs, step 4), so a price saved 8 days ago that held until 3 days ago was still the price
  // this week: the saved row before the week starts counts too, if a later row inside the week replaced it. Found 14 Dec (08:35
  // R&D run): biketart's AMPP 400S / Nano 60 set went £46.95 (saved 7 Dec) -> £43.75 (10 Dec), and from 14 Dec the old rule no
  // longer saw the £46.95 at all, so a real £3.20 fall four days ago could never be a "drop".
  const week = prices.filter((h, i) => (h.t >= now - WEEK || (prices[i + 1] && prices[i + 1].t >= now - WEEK)) && h.p > cur);
  if (week.length) {
    const top = week.reduce((a, b) => (b.p > a.p ? b : a));
    const save = r2(top.p - cur);
    // Wording changed 1 Jan 2027 (05:35 R&D run): it said "£X less than on <day the higher price was saved>", but that day can be
    // weeks old. The 03:17 "slippers" trial on 1 Jan badged Essie Nail Lacquer Ballet Slippers at Justmylook "£2.25 less than on
    // Tue 8 Dec": it cost £8.99 from 8 Dec and fell to £6.74 on 29 Dec, so a fall two days old read like a three-week-old
    // comparison. NoLag can't name the last day the old price held (rows are saved only on change), so the badge says only what
    // is certain by construction: the higher price was in force within the last 7 days and today's is lower by this much.
    if (save >= 1 && save / top.p >= 0.05) return { kind: 'drop', save, from: top.p, text: `Down £${save.toFixed(2)} in the last 7 days (was £${top.p.toFixed(2)})`, days };
  }
  // Same materiality as a drop: the highest earlier price must be at least £1 and 5% above today's, or "lowest" says nothing useful.
  const high = Math.max(...prices.map(h => h.p));
  // Wording fixed 27 Dec (23:35 R&D run): it said "Lowest price since <first day watched>", but "lowest since a day" reads as
  // "it was this cheap on that day, and not since". The 23:17 "stopwatch" probe badged a Tis Pro 018 stopwatch at Central Sports
  // "Lowest price since Sat 12 Dec" when it cost £13 on 12 Dec and fell to £12 on 16 Dec: the reverse of what the words suggest.
  // "Lowest price in N days" says only what NoLag saw: in all the days it has watched, the price was never lower.
  if (days >= MIN_WATCH_DAYS && high - cur >= 1 && (high - cur) / high >= 0.05 && prices.every(h => h.p >= cur))
    return { kind: 'lowest', text: `Lowest price in ${days} days`, days, fell: r2(high - cur), from: high };
  return null;
}

// Probe searches (added 14 Dec, 06:35 R&D run). The first 6 trials (paint, wrapping paper, slippers, gloves, power bank, air fryer;
// 76 results) showed no badge at all, which says nothing about whether the badges come out right when a price really falls.
// Yet a check that run found 2,219 one-version tracked products whose saved price fell at least £1 and 5% since 7 Dec, e.g.
// Stokke Flexi Bath at babynest £43 -> £39 (10 Dec), Lakeland Duo 2-in-1 Steam Mop, Peugeot salt mills at Borough Kitchen,
// FIFINE microphones at magicvision, cashmere shawls at The Wool Company. So each trial also runs one everyday search from this
// list, picked by the hour, where such falls exist, and reports its badges next to the main search. A fixed list costs nothing:
// picking a fallen product from the database each hour would read about 300,000 rows a time (measured), too much for D1's free plan.
// Refreshed 17 Dec (17:35 R&D run): falls older than 7 days stop being drops, so most of the first list went quiet. Of its 12
// probes, 7 never showed a badge in about 7 tries each (microphone, sunscreen, network switch, advent calendar, bike light, muslin,
// darts; sunscreen twice had no NoLag Direct results at all), while salt mill, pie maker, steam mop and cashmere shawl did nearly
// every time. A one-off read that run (191,874 rows) of one-version products whose price fell at least £1 and 5% since 11 Dec found
// fresh ones at beagleboutique (clutch bags, mittens), centralsports (foam roller, resistance band, stopwatch), The Wool Company
// (merino throws) and noaandnani (cabin beds), so those replace the quiet seven.
export const PROBES = ['baby bath', 'steam mop', 'salt mill', 'clutch bag', 'cashmere shawl', 'mittens', 'foam roller', 'resistance band', 'merino throw', 'pie maker', 'cabin bed', 'stopwatch'];

// Fallback probes (17 Dec, 20:35 R&D run): the 20:17 trial's probe "merino throw" came back with no NoLag Direct results at all,
// although 9 in-stock Wool Company merino throws are tracked: their last_seen is 14 Dec and NoLag Direct only shows products from
// shops read in the last 3 days. So a probe that finds nothing wastes the hour; the hour's probe is tried first and, if it finds
// nothing, at most the next two in the list (each try is one small read of about 1,000 rows, well inside D1's free plan).
export function probeOrder(hour) { return [0, 1, 2].map(i => PROBES[(hour + i) % PROBES.length]); }

// Which probe badges to name (18 Dec, 03:35 R&D run): the 03:17 trial's probe "clutch bag" said "4 of 15 results earned a badge"
// but named only 3, in result order, so a reader could not tell the list was cut short or whether the biggest fall was left out.
// Now the named ones are the biggest falls first (a "lowest since" badge has no amount, so it comes after the drops), and the
// verdict says "the 3 biggest falls" whenever more than 3 earned a badge.
export function probeShown(out) {
  return out.filter(o => o.badge).map((o, i) => ({ o, i }))
    .sort((a, b) => (b.o.badgeSave || 0) - (a.o.badgeSave || 0) || a.i - b.i).map(x => x.o);
}

// Probe names show the earlier price behind a "lowest" badge (31 Dec, 16:36 R&D run). The 16:17 "cashmere shawl" probe said
// "11 of 15 results earned a badge" and named three shawls at £58.80, each "Lowest price in 19 days", with nothing to show the
// price ever moved: eleven identical badges read like a bug. They are real (Cashmere Matty Shawl Chianti at The Wool Company was
// saved at £98.00 on 11 Dec and £58.80 from 14 Dec, read that run), but JP could not tell that from the words. The main verdict
// already names the highest earlier price for a "lowest" badge (28 Dec); now the probe line does too. Drops already say "£X less".
export function probeNames(shown) {
  return shown.slice(0, 3).map(o => `${o.name} at ${o.shop}, £${Number(o.price).toFixed(2)}: ${o.badge}${o.badgeKind === 'lowest' && o.badgeFrom ? ` (was £${Number(o.badgeFrom).toFixed(2)} at its highest)` : ''}`).join('; ');
}

// A title that is *about* the searched thing, not the thing (31 Dec, 23:35 R&D run). The 11:17 "dress" trial on 31 Dec named
// "THE BEAUTY OF ISLAMIC DRESS" at Amsons (£4.00, was £6.00) as its furthest fall: the badge was true, but it is a book, and a
// badge would make the wrong result stand out more. Book and print titles are typically "The/A <word> of/to ... <thing>", so a
// name that opens that way and ends on the searched word gets no badge. Quantities stay the thing itself ("A Pack of Nappies",
// "The Set of 3 Pans"), as do "made of"/"full of". Deliberately narrow: names like "Queen of Hearts Dress" don't open with
// "The"/"A", so they are still judged on price alone. Pure, so the rule can be tested on its own; returns true for "about".
const HOLDS = /^(packs?|sets?|box(es)?|bags?|pairs?|rolls?|bottles?|tubs?|tins?|jars?|cases?|cartons?|bundles?|multipacks?|kits?|selection|collection|range|choice|bunch|bouquet|sheets?|pieces?|dozen|lots?|loads?|cups?|glass|slices?|made|full|out|one|two|three|four|five|six|ten)$/;
export function aboutNotItem(name, words) {
  const n = String(name || '').toLowerCase().trim();
  const key = (words || []).map(w => String(w).toLowerCase()).filter(w => w.length > 1 && !/^(for|the|and|with|of|to|a|an)$/.test(w));
  if (!key.length) return false;
  const m = n.match(/^(?:the|a|an)\s+((?:[\p{L}'-]+\s+){0,1}?[\p{L}'-]+)\s+(?:of|to)\s+(.+)$/u);
  if (!m || HOLDS.test(m[1].split(/\s+/).pop())) return false;
  const tail = m[2].replace(/[^\p{L}\p{N}]+$/u, '');
  return key.some(k => new RegExp(`(?<![\\p{L}\\p{N}])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:e?s)?$`, 'u').test(tail));
}

// One search: NoLag Direct's results with the badge each would get.
async function badgeSearch(env, q) {
  const words = String(q || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1);
  const res = await own.run({ env, q });
  if (!res.ok) return { res };
  const items = (res.items || []).slice(0, 15);
  if (!items.length) return { res, out: [], withHistory: 0, maxDays: 0, severalOptions: 0, about: [] };
  // Find the tracked product ids: by shop (indexed) and link. One read.
  const shops = [...new Set(items.map(i => i.shopId))], urls = items.map(i => i.url);
  const ids = (await env.DB.prepare(`SELECT id, shop, url, first_seen, variants FROM tracked_products WHERE shop IN (SELECT value FROM json_each(?)) AND url IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(shops), JSON.stringify(urls)).all()).results || [];
  const byKey = new Map(ids.map(r => [r.shop + '|' + r.url, r]));
  const pids = ids.map(r => r.id);
  const rows = pids.length ? (await env.DB.prepare('SELECT pid, ts, price FROM tracked_prices WHERE pid IN (SELECT value FROM json_each(?)) ORDER BY pid, ts')
    .bind(JSON.stringify(pids)).all()).results || [] : [];
  const hist = new Map(); for (const r of rows) { if (!hist.has(r.pid)) hist.set(r.pid, []); hist.get(r.pid).push(r); }
  let withHistory = 0, maxDays = 0, severalOptions = 0, movedNoBadge = 0; const about = [];
  const out = items.map(i => {
    const t = byKey.get(i.shopId + '|' + i.url); const h = t ? hist.get(t.id) || [] : [];
    if (h.length) withHistory++;
    const v = t ? Number(t.variants) || 1 : 1;
    if (v > 1 && new Set(h.map(x => x.price)).size > 1) severalOptions++; // moved, but maybe only because a size sold out
    const isAbout = aboutNotItem(i.name, words);
    let b = t ? badgeFor(i, h, t.first_seen, Date.now(), v) : null;
    if (b && isAbout) { about.push(i.name); b = null; } // true, but it would spotlight a book about the thing, not the thing
    if (v <= 1 && !b && !isAbout && new Set(h.map(x => x.price)).size > 1) movedNoBadge++; // changed, but went up or fell too little to say
    if (t && t.first_seen) maxDays = Math.max(maxDays, Math.floor((Date.now() - Date.parse(t.first_seen)) / DAY));
    return { shop: i.shop, name: i.name, price: i.price, total: i.total, arrivesLabel: i.arrivesLabel, url: i.url, priceRows: h.length, badge: b ? b.text : null, badgeKind: b ? b.kind : null, badgeSave: b && b.save ? b.save : 0, badgeFell: b && b.fell ? b.fell : 0, badgeFrom: b && b.from ? b.from : 0 };
  });
  return { res, out, withHistory, maxDays, severalOptions, movedNoBadge, about };
}

// The "no badge" sentence (18 Dec, 06:35 R&D run). It used to say every un-badged result's price "hasn't moved since NoLag started
// watching", but a read that run of the one-version tracked products whose saved price changed (11,000 of them) found 3,398 now
// dearer than when first seen and 2,211 cheaper by less than £1 or 5%: their prices did move, just not in a way worth a badge.
// So the sentence now says how many changed price that way, and claims "haven't moved" only when that is true.
export function noBadgeLine(checked, maxDays, movedNoBadge, severalOptions) {
  const days = maxDays ? ` (${maxDays} days at most)` : '';
  const still = checked - movedNoBadge - severalOptions;
  const parts = [];
  if (still > 0) parts.push(`${movedNoBadge || severalOptions ? `${still} of them ${still === 1 ? 'has' : 'have'}` : 'their prices have'}n't moved since NoLag started watching${days}`);
  if (movedNoBadge) parts.push(`${movedNoBadge} changed price but went up, or fell by less than £1 or 5%, which is not worth a badge`);
  const body = parts.length ? parts.join('; ') : 'every price change seen was in a product with several sizes or colours'; // only reached when all moved that way
  return `None of the ${checked} NoLag Direct results earned a badge: ${body}, so there is nothing honest to say yet.${severalOptions ? ` (${severalOptions} with several sizes or colours did change price, but that may only be the cheapest size selling out, so they get no badge.)` : ''}`;
}

export default {
  id: 'price-history-badges',
  async run({ env, q, probe }) {
    const m = await badgeSearch(env, q);
    if (!m.out) return { ...m.res, verdict: m.res.error || m.res.verdict };
    // The probe: one search where real price falls are known to exist, so trials show the badges themselves.
    const self = String(q || '').toLowerCase().trim();
    const list = (probe !== undefined ? (Array.isArray(probe) ? probe : [probe]) : probeOrder(new Date().getUTCHours())).filter(x => x && x !== self);
    let p = null; const skipped = [];
    for (const pq of list) {
      try {
        const c = await badgeSearch(env, pq);
        if (c.out) { const b = probeShown(c.out); p = { q: pq, checked: c.out.length, badged: b.length, names: probeNames(b) }; }
      } catch { p = null; } // a probe failing must never fail the trial itself
      if (p && p.checked) break;
      skipped.push(pq); // no NoLag Direct results right now (e.g. its shop wasn't read in the last 3 days): try the next one
    }
    if (p && !p.checked) skipped.pop(); // the last one tried is reported as the probe itself
    const skipLine = skipped.length ? ` (${skipped.map(s => `"${s}"`).join(' and ')} had no NoLag Direct results right now, so the next probe was tried.)` : '';
    const probeLine = !p ? '' : !p.checked ? ` Probe "${p.q}": no NoLag Direct results.${skipLine}`
      : ` Probe "${p.q}": ${p.badged} of ${p.checked} results earned a badge${p.badged ? `${p.badged > 3 ? ', the 3 biggest falls' : ''}: ${p.names}` : ''}.${skipLine}`;
    const probeSummary = { probe: p ? p.q : null, probeChecked: p ? p.checked : 0, probeBadged: p ? p.badged : 0, probeBadges: p ? p.names : '', probeSkipped: skipped.join(', ') };
    const { res, out, withHistory, maxDays, severalOptions, movedNoBadge, about } = m;
    const aboutLine = !about.length ? '' : about.length === 1
      ? ` "${about[0]}" also fell in price but gets no badge: it reads as a book or print about the thing searched, not the thing itself.`
      : ` ${about.length} more fell in price but get no badge: they read as books or prints about the thing searched, not the thing itself (first: "${about[0]}").`;
    if (!out.length) return { ok: true, items: [], summary: { checked: 0, withHistory: 0, drops: 0, lowest: 0, ...probeSummary }, verdict: `No NoLag Direct results for this search, so there was nothing to badge. ${res.verdict}${probeLine}` };
    const drops = out.filter(o => o.badgeKind === 'drop'), lowest = out.filter(o => o.badgeKind === 'lowest');
    const best = drops.slice().sort((a, b) => parseFloat(b.badge.slice(1)) - parseFloat(a.badge.slice(1)))[0];
    const n = drops.length + lowest.length;
    // Name a "lowest" badge too (28 Dec, 01:35 R&D run): the 01:17 "perfume gift set" trial said "5 of 6 ... 0 price drops this
    // week and 5 at the lowest price seen" and named none of them, because only drops have an amount to pick the biggest by. Five
    // of six badged sounds like too many to be true, and nobody reading the verdict could check it. So when no drop is named, the
    // verdict names the "lowest" badge whose price fell furthest, with its highest earlier price, so JP can judge it is real.
    const bigLow = best ? null : lowest.slice().sort((a, b) => (b.badgeFell || 0) - (a.badgeFell || 0))[0];
    const lowLine = bigLow ? ` Furthest fall: ${bigLow.name} at ${bigLow.shop}, £${Number(bigLow.price).toFixed(2)}, ${bigLow.badge}${bigLow.badgeFrom ? ` (it was £${Number(bigLow.badgeFrom).toFixed(2)} at its highest)` : ''}.` : '';
    return {
      ok: true, items: out,
      summary: { checked: out.length, withHistory, drops: drops.length, lowest: lowest.length, badged: n, watchedDays: maxDays, skippedSeveralOptions: severalOptions, movedNoBadge, aboutNoBadge: about.length, aboutNames: about.slice(0, 3).join('; '), ...probeSummary },
      verdict: (n
        ? `${n} of ${out.length} NoLag Direct results earned a badge from their saved prices: ${drops.length} price drop${drops.length === 1 ? '' : 's'} this week and ${lowest.length} at the lowest price seen.${best ? ` Biggest: ${best.name} at ${best.shop}, ${best.badge}.` : lowLine}`
        : out.length > about.length ? noBadgeLine(out.length - about.length, maxDays, movedNoBadge, severalOptions) : `None of the ${out.length} NoLag Direct results earned a badge.`) + aboutLine + probeLine,
    };
  },
};
