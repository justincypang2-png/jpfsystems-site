// Experiment: why did nobody click? For one search on the weekly no-click list, run it again through the live search and say
// what a shopper would see now: how many results are the real thing (not a case or a part), how many arrive today or tomorrow,
// and the cheapest of each, with one plain likely reason.
// Why: in the 7 days to 14 Dec only one search led to a click; "ps5 dualsense controller" was searched 3 times, showed at most
// 2 results and got no click, and "hair dryer" and "calpol" showed 1 and 2 (events table, read in the 10:35 R&D run, 14 Dec).
// The published no-click list says that nobody clicked, and guesses why only from how many results were shown.
// How: reads NoLag's own anonymous search log (no shopper is identified), picks ONE no-click search per run (taking turns by the
// hour, so every search on the list gets looked at over a day), and asks the live search once — the same single call the
// no-match rescue already makes, so it stays well inside the Sandbox's allowance of outside calls. It costs nothing.
// Improved in the 12:35 R&D run, 14 Dec: the first two hourly runs ("PS5 DualSense controller" at 11:17, "Calpol" at 12:17) both
// said "none arrives today or tomorrow", but that hides two different problems with different fixes: a result that is SLOW
// (speed 'later', e.g. an eBay seller's estimate of 3 days) needs faster shops, while a result with NO KNOWN DATE (speed
// 'unknown', e.g. a feed shop whose delivery NoLag hasn't checked) needs its delivery details checked. So the reason now says
// which, with counts, and which sources the real results came from (eBay, feeds, NoLag Direct...).
// Improved in the 15:35 R&D run, 14 Dec: the 15:17 run checked "laptop GTX1050 graphics card" and the live search found
// nothing, so the reason could only say "no shop NoLag reads sells it yet". That may be wrong: a long, exact search can find
// nothing while a shorter one finds plenty. So when the search finds nothing and has two or more words, the lab asks the live
// search ONE more time with its last two words (or last word) — in English the thing itself usually comes last ("graphics
// card") — and says whether that finds real results. At most two live calls an hour, still costing nothing.
// Improved in the 17:35 R&D run, 14 Dec: five of the seven hourly runs so far ("PS5 DualSense controller" twice, "Calpol"
// twice, "Hair dryer") ended at "none arrives today or tomorrow", which says what is missing but not who could fill it. The
// source finder's list (shop_routes) already holds next-day shops that say they sell these things: Cloud Nine (hair dryers),
// Simply Games (DualSense controllers), and many pharmacies for paracetamol, which is what Calpol is (read 14 Dec, 17:35). So when
// nothing is fast, or nothing is found, the reason now names up to three of those shops: a lead for Sell on NoLag or a feed,
// not a promise that they stock the exact item. It reads NoLag's own table only, so it still costs nothing.
// Publishing plan: HQ's "Searches nobody clicked" box gets the reason next to each search. Nothing changes on the public site.
import { cleanText, isAccessory, wordsOf, r2 } from './lib.js';
import { buildList } from './no-click-list.js';

const WEEK_MS = 7 * 864e5, DAY_MS = 864e5;

// Which search to check this hour. Improved in the 18:35 R&D run, 14 Dec: the first 8 hourly runs (11:17-18:17) went round
// the same 5 searches evenly, because the list hasn't changed today. But "hour number modulo list length" repeats and skips
// searches as soon as the list grows or shrinks, and a new no-click search could wait up to a whole round before its first
// check. Now it picks a search not checked in the last 24 hours first (taking turns by the hour among those), and only when
// every one was checked, the one checked longest ago. recent = this experiment's lab_runs rows { ts, summary } from the last day.
export function pickNext(todo, recent, at = new Date()) {
  const key = s => cleanText(s, 60).toLowerCase();
  const last = new Map();
  for (const r of recent || []) {
    let s = null; try { s = JSON.parse(r.summary || '{}').search; } catch { s = null; }
    if (!s) continue;
    const k = String(s).toLowerCase();
    if (!last.has(k) || String(r.ts) > last.get(k)) last.set(k, String(r.ts));
  }
  const fresh = todo.filter(t => !last.has(key(t.search)));
  const hour = Math.floor(at.getTime() / 3600e3);
  if (fresh.length) return fresh[hour % fresh.length];
  return todo.slice().sort((a, b) => last.get(key(a.search)).localeCompare(last.get(key(b.search))))[0];
}
const money = n => '£' + Number(n).toFixed(2);

// Where a result came from, in plain words (the live search marks it with src, or a shop name for eBay/Amazon links).
// src values as api/worker.js sets them on 14 Dec: 'own' = NoLag's own engine (lines 210-213), 'direct' = Sell on NoLag shops,
// 'feeds', 'local' (line 204), 'abroad' (line 237); live eBay and Amazon items carry no src, only shop 'eBay' / 'Amazon'.
const SRC = { own: 'NoLag Direct', direct: 'Sell on NoLag shops', feeds: 'shop feeds', local: 'local shops', abroad: 'from abroad' };
// Improved in the 19:35 R&D run, 17 Dec: the live search drops src from what shoppers get (api/worker.js line 253 keeps it only
// in trace mode), so every result not from eBay or Amazon was labelled "other": 42 of the 81 runs so far said "other", e.g. the
// 19:17 run's "laptop GTX1050 graphics card" gave "other 8" from 1 shop, which tells JP nothing. So without src, a result
// marked local or direct is named as such, and anything else by its own shop name (feed, CJ and NoLag Direct items carry it).
function srcName(p) {
  const s = String(p.src || '').toLowerCase(), shop = String(p.shop || '').toLowerCase();
  if (SRC[s]) return SRC[s];
  if (/ebay/.test(s + ' ' + shop)) return 'eBay';
  if (/amazon/.test(s + ' ' + shop)) return 'Amazon';
  if (s) return s;
  if (p.local) return SRC.local;
  if (p.direct) return SRC.direct;
  return cleanText(p.shop, 30) || 'other';
}

export function fromText(from) {
  const e = Object.entries(from).sort((a, b) => b[1] - a[1]);
  const rest = e.slice(4).reduce((t, [, n]) => t + n, 0);
  return e.slice(0, 4).map(([k, n]) => `${k} ${n}`).join(', ') + (rest ? `, ${e.length - 4} other shop${e.length === 5 ? '' : 's'} ${rest}` : '');
}

// What a shopper sees for this search now. products: the live search's products ({ name, price, speed, shop, accessory }).
export function look(q, products) {
  const words = wordsOf(q);
  const all = (products || []).filter(p => p && p.name);
  const real = all.filter(p => !p.accessory && !isAccessory(String(p.name).toLowerCase(), words));
  const fast = real.filter(p => p.speed === 'today' || p.speed === 'tomorrow');
  const slow = real.filter(p => p.speed === 'later').length, noDate = real.length - fast.length - slow;
  const from = {}; for (const p of real) { const k = srcName(p); from[k] = (from[k] || 0) + 1; }
  // Improved in the 06:35 R&D run, 17 Dec: the cheapest "real" result is often a cheap add-on the word check missed (the 02:17
  // and 05:17 runs on 17 Dec gave £9.59 as the cheapest "PS5 DualSense controller", when real controllers start near £50; the
  // 06:17 "Hair dryer" run gave £5.99 from eBay). So with 3 or more prices, a price under a third of the middle price is left
  // out of "cheapest" — the same "too cheap to be the product" rule the eBay Asia experiment uses — and counted in tooCheap.
  const prices = list => list.map(p => Number(p.price)).filter(n => n > 0);
  const floorOf = ps => { if (ps.length < 3) return 0; const s = ps.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)] / 3; };
  const floor = floorOf(prices(real));
  const cheapest = list => { const ps = prices(list).filter(n => n >= floor); return ps.length ? r2(Math.min(...ps)) : null; };
  const tooCheap = prices(real).filter(n => n < floor).length;
  const shops = new Set(real.map(p => String(p.shop || '').toLowerCase()).filter(Boolean));
  return { results: all.length, real: real.length, parts: all.length - real.length, fast: fast.length, slow, noDate,
    // Shop names make more entries than the five source names did, so at most 4 are named and the rest counted.
    from: fromText(from), shops: shops.size,
    cheapest: cheapest(real), cheapestFast: cheapest(fast), tooCheap };
}

// The shorter search to try when the whole search finds nothing: its last two words (last word if it has only two), or null.
export function shorterSearch(q) {
  const w = String(q || '').trim().split(/\s+/).filter(Boolean);
  if (w.length < 2) return null;
  return w.slice(w.length >= 3 ? -2 : -1).join(' ');
}

// The words a next-day shop's description must mention: the thing itself, i.e. the last two words of the search (or its only
// word). A few brand names are the medicine itself, and pharmacies describe themselves by the medicine (paracetamol), not the brand.
const SAME_AS = { calpol: 'paracetamol', panadol: 'paracetamol', nurofen: 'ibuprofen', piriton: 'allergy', lemsip: 'cold' };
export function thingWords(q) {
  const w = wordsOf(q).filter(x => !/^\d+$/.test(x));
  return w.slice(-2);
}
// Next-day shops on the source finder's list whose description (the start of its notes) mentions every thing word, as a word
// start, so "dryer" matches "dryers" but "cat" does not match "category". Checked and Direct-friendly shops first.
// Improved in the 21:35 R&D run, 17 Dec: the 21:17 "Hair dryer" check named Additional Lengths first, a hair extensions shop
// whose notes only mention dryers in the source finder's opening tag "For the hair dryer / beauty gaps." (11 next-day rows start
// that way, read 17 Dec 21:35). That tag says why the shop was looked at, not what it sells, so it is now set aside: shops whose
// own description mentions the thing come first, and tag-only matches follow as weaker leads, counted apart in the reason.
const GAP_TAG = /^\s*for the [^.:]{0,80}\bgaps?\b[.:]?\s*/i;
// Broader leads (added in the 07:35 R&D run, 18 Dec): the 07:17 check of "laptop GTX1050 graphics card" named no leads, because
// no next-day shop describes itself by "graphics card", though the source finder lists checked next-day UK shops whose own
// description says they sell laptops (Box.co.uk, Laptop Outlet, Direct Computers, Huawei UK Store and others, read 18 Dec 07:35).
// When the thing words match nobody, each other word of the search (4+ letters, no digits, not a colour or filler like "cheap")
// is tried alone against the shop's own description, and the reason says which word it matched, as a weaker lead.
const NOT_THING = new Set(['cheap', 'best', 'good', 'new', 'used', 'small', 'large', 'big', 'mini', 'mens', 'womens', 'women', 'kids', 'girls', 'boys', 'baby', 'black', 'white', 'grey', 'gray', 'blue', 'green', 'pink', 'purple', 'yellow', 'orange', 'brown', 'silver', 'gold', 'with', 'from', 'next', 'today', 'tomorrow', 'delivery', 'fast', 'free', 'sale', 'deal', 'deals', 'offer', 'offers', 'near', 'size', 'pack', 'set', 'original', 'genuine']);
const wordRe = x => new RegExp('(^|[^\\p{L}\\p{N}])(' + x + (SAME_AS[x] ? '|' + SAME_AS[x] : '') + ')', 'iu');
export function broaderWords(q) {
  const thing = new Set(thingWords(q));
  return wordsOf(q).filter(w => !thing.has(w) && w.length >= 4 && !/\d/.test(w) && !NOT_THING.has(w));
}
export function nextDayLeads(q, routes) {
  const out = nextDayLeadsFor(thingWords(q), routes);
  if (out.length) return out;
  for (const w of broaderWords(q)) {
    const b = nextDayLeadsFor([w], routes, true);
    if (b.length) { b.broader = w; b.described = 0; return b; }
  }
  return out;
}
function nextDayLeadsFor(words, routes, ownOnly = false) {
  const out = [];
  out.described = 0;
  if (!words.length) return out;
  const re = words.map(wordRe);
  const hits = (routes || [])
    .filter(r => r && !r.hidden && (r.delivery === 'next_day' || r.delivery === 'same_day') && /^(uk|gb)$/i.test(String(r.market || '')))
    .map(r => {
      const notes = String(r.notes || ''), tag = (notes.match(GAP_TAG) || [''])[0];
      const own = notes.slice(tag.length, tag.length + 250);
      return { r, own: re.every(x => x.test(own)), any: re.every(x => x.test(notes.slice(0, 250))) };
    })
    .filter(h => h.own || (!ownOnly && h.any))
    .sort((a, b) => b.own - a.own || (b.r.status === 'checked') - (a.r.status === 'checked') || (b.r.direct_fit || 0) - (a.r.direct_fit || 0) || String(a.r.name).localeCompare(String(b.r.name)));
  for (const h of hits) { out.push(cleanText(h.r.name || h.r.id, 40)); if (h.own) out.described++; }
  return out;
}
const leadText = leads => {
  if (!leads || !leads.length) return '';
  if (leads.broader) return ` No next-day shop on the source finder's list says it sells this exact thing, but ${leads.length} whose description mentions “${leads.broader}” could be asked (${leads.slice(0, 3).join(', ')}${leads.length > 3 ? '…' : ''}); whether they stock this item is unknown.`;
  const d = leads.described != null ? leads.described : leads.length, t = leads.length - d;
  const said = d && t ? `${d} next-day shop${d === 1 ? '' : 's'} whose description mentions it and ${t} more it looked at for this kind of search`
    : d ? `${d} next-day shop${d === 1 ? '' : 's'} whose description mentions it`
    : `${t} next-day shop${t === 1 ? '' : 's'} it looked at for this kind of search (their descriptions don't say they sell it)`;
  return ` The source finder already lists ${said} (${leads.slice(0, 3).join(', ')}${leads.length > 3 ? '…' : ''}); if one joins Sell on NoLag or shares a feed, this search could get a next-day answer (whether they stock this exact item is unknown).`;
};

// One plain likely reason, most serious first. shorter = { q, real, fast } when a shorter search was tried because the whole
// one found nothing.
// Improved in the 05:35 R&D run, 18 Dec: the search log's "results" number is NOT how many products the shopper saw. index.html
// (line ~2026, read 18 Dec) records n = how many shop rows could still deliver today when the search ran, before the product
// list loads. Proof in the events table: "Laptop" (13 Dec 23:52) and "PS5 DualSense controller" (6 Dec 17:59) were both
// logged with 0 results yet the shopper clicked a product in 3rd and 1st place seconds later. So the old notes "That week the
// shopper saw at most 0, so the search has changed since" (05:17 run, 18 Dec) and "more than the N shown that week" compared
// shops open today with products now, which says nothing. The second argument is now ignored (kept so callers don't break),
// and the verdict calls the logged number what it is.
export function reasonFor(s, _shopsOpenThen, shorter, leads) {
  return baseReason(s, shorter) + (!s.results || (s.real && !s.fast) ? leadText(leads) : '');
}
function baseReason(s, shorter) {
  if (!s.results) {
    if (shorter && shorter.real) return `The live search still finds nothing for it, but the shorter “${shorter.q}” finds ${shorter.real} real result${shorter.real === 1 ? '' : 's'} (${shorter.fast} by tomorrow), so the search is too exact for the shops NoLag reads: matching fewer of the words would help.`;
    if (shorter) return `The live search still finds nothing for it, nor for the shorter “${shorter.q}”, so no shop NoLag reads sells it yet.`;
    return 'The live search still finds nothing for it, so no shop NoLag reads sells it yet.';
  }
  if (!s.real) return `All ${s.results} results are accessories or parts, not the thing itself.`;
  if (!s.fast) {
    const head = `${s.real} real result${s.real === 1 ? '' : 's'}${s.from ? ` (${s.from})` : ''}, but none arrives today or tomorrow, which is what NoLag promises`;
    const slow = s.slow || 0, noDate = s.noDate != null ? s.noDate : s.real - slow;
    // (The 14 Dec note comparing this with what "the shopper saw" was removed on 18 Dec: see reasonFor.)
    if (!slow && noDate) return `${head}: for ${noDate === s.real ? 'all of them' : noDate} NoLag doesn't know the delivery date, so checking those shops' delivery would help more than adding shops.`;
    if (slow && !noDate) return `${head}: all ${slow} take longer, so it needs a shop that delivers it next day.`;
    if (slow && noDate) return `${head}: ${slow} take longer and for ${noDate} the delivery date is unknown.`;
    return head + '.';
  }
  if (s.real <= 2) return `Only ${s.real} real result${s.real === 1 ? '' : 's'} (cheapest ${money(s.cheapest)}): too little choice to compare.`;
  return `${s.real} real results, ${s.fast} by tomorrow from ${money(s.cheapestFast)}: the results look fine, so price or the shops may not have suited.`;
}

// The logged number, in plain words: shop rows that could still deliver today when it was searched (see reasonFor).
export function shopsOpenText(n) {
  n = Number(n) || 0;
  return n ? `at most ${n} shop${n === 1 ? '' : 's'} could still deliver it today when searched`
    : 'no shop could still deliver it today when searched, though products may still have shown';
}

export default {
  id: 'no-click-why',
  async run({ env, live, at = new Date() }) {
    const since = new Date(at.getTime() - WEEK_MS).toISOString();
    let searches, clicks;
    try {
      searches = (await env.DB.prepare("SELECT typed, understood, results, area FROM events WHERE type = 'search' AND ts >= ?").bind(since).all()).results || [];
      clicks = (await env.DB.prepare("SELECT understood FROM events WHERE type = 'click' AND ts >= ?").bind(since).all()).results || [];
    } catch { return { ok: false, error: 'The lab couldn’t read the search log.' }; }
    const list = buildList(searches, clicks);
    // Searches that found nothing are on the list too: "why" is then whether anything matches now.
    const todo = [...list.noClick, ...list.nothingFound];
    // An empty list has two very different causes, and from 15 Dec the old single sentence ("led to a click, or there were none")
    // hid which: the events table holds no shopper search at all after 14 Dec (read in the 04:35 R&D run, 22 Dec), so the hourly
    // trials since then said nothing about clicks. Now the verdict says plainly which it is, with the day of the last search.
    if (!todo.length) {
      if (searches.length) return { ok: true, summary: { found: 0, onList: 0, searches: searches.length }, verdict: `${searches.length === 1 ? "The only search" : `All ${searches.length} searches`} in the last 7 days led to a click, so there was nothing to check.` };
      let last = null;
      try { last = ((await env.DB.prepare("SELECT max(ts) AS ts FROM events WHERE type = 'search'").all()).results || [])[0]?.ts || null; } catch { last = null; }
      const when = last && !isNaN(Date.parse(last)) ? new Date(last).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/London' }) : null;
      return { ok: true, summary: { found: 0, onList: 0, searches: 0, lastSearch: last },
        verdict: `No shopper searched NoLag in the last 7 days${when ? ` (the last search was on ${when})` : ''}, so there was nothing to check.` };
    }
    let recent = [];
    try { recent = (await env.DB.prepare("SELECT ts, summary FROM lab_runs WHERE experiment = 'no-click-why' AND ts >= ?").bind(new Date(at.getTime() - DAY_MS).toISOString()).all()).results || []; } catch { recent = []; }
    const pick = pickNext(todo, recent, at);
    let res = null;
    try { res = live ? await live('/search?q=' + encodeURIComponent(pick.search)) : null; } catch { res = null; }
    if (!res || !Array.isArray(res.products)) return { ok: false, error: `The live search didn’t answer for “${pick.search}”, so the lab couldn’t say why nobody clicked.`, summary: { onList: todo.length } };
    const seen = look(pick.search, res.products);
    let shorter = null;
    const sq = !seen.results ? shorterSearch(pick.search) : null;
    if (sq) {
      let r2res = null;
      try { r2res = await live('/search?q=' + encodeURIComponent(sq)); } catch { r2res = null; }
      // If the second call fails, say nothing about the shorter search rather than guess.
      if (r2res && Array.isArray(r2res.products)) { const l = look(sq, r2res.products); shorter = { q: cleanText(sq, 40), real: l.real, fast: l.fast }; }
    }
    // Leads only matter when nothing fast was found; a missing table just means no leads.
    let leads = [];
    if (!seen.fast) {
      try { leads = nextDayLeads(pick.search, (await env.DB.prepare('SELECT id, name, market, delivery, status, direct_fit, hidden, notes FROM shop_routes').all()).results || []); } catch { leads = []; }
    }
    seen.leads = leads.length; seen.leadsDescribed = leads.described || 0; seen.leadNames = leads.slice(0, 3).join(', '); if (leads.broader) seen.leadsBroader = leads.broader;
    const reason = reasonFor(seen, pick.maxResults, shorter, leads);
    if (shorter) { seen.shorter = shorter.q; seen.shorterReal = shorter.real; seen.shorterFast = shorter.fast; }
    return {
      ok: true,
      checked: { search: pick.search, times: pick.times, shownThen: pick.maxResults, ...seen, reason },
      summary: { found: seen.real, onList: todo.length, search: cleanText(pick.search, 60), times: pick.times, shownThen: pick.maxResults, ...seen },
      verdict: `Checked “${cleanText(pick.search, 60)}” (searched ${pick.times}× in 7 days, no click; ${shopsOpenText(pick.maxResults)}). ${reason}` +
        ` ${todo.length} search${todo.length === 1 ? '' : 'es'} on the list; one is checked each hour.`,
    };
  },
};
