// Experiment: a branded item from abroad at a fraction of the UK price is probably not the official item.
// Why: approved idea #18 ("Question "From abroad" branded items far cheaper than the UK price", JP, control room). The gaps
// table at 02:17 and 05:17 on 17 Dec showed "ps5 dualsense controller" from abroad (China) from £11.00 against a UK lowest of
// £47.32: a genuine Sony controller at under a quarter of the UK price is unlikely. The care check of 28 Dec found the same
// "ps5 dualsense controller" gap 9 times since 14 Dec, and "ps5 console" from abroad from £16.79 against £668 in the UK
// (5 times, last at 03:17 on 28 Dec).
// Rule tried here: an overseas result (abroad: true) that names a well-known brand (BRANDS, whole words), is not already moved
// down as an accessory, and costs less than RATIO (40%) of the cheapest UK result naming the same brand. Prices are compared
// without delivery, because the live answer does not carry the UK delivery total; overseas postage is usually more than UK
// delivery, so this under-flags rather than over-flags. When no UK result names the brand there is nothing to compare with,
// so nothing is flagged.
// How: one live search per trial plus one live search for one TARGET (they take turns by hour), where the 17 Dec evidence
// was. Costs nothing beyond the live search's own cached eBay calls.
// Publishing plan (only if JP approves in HQ): in pickAbroad (api/worker.js), flagged items move below the other overseas
// items and carry a plain note "Probably not the official item: far below the UK price". Nothing is removed.

// Brands that are commonly copied and that shoppers search by name. Kept short and plain so each trial shows what it catches.
export const BRANDS = ['sony', 'playstation', 'ps5', 'ps4', 'dualsense', 'nintendo', 'xbox', 'apple', 'airpods', 'iphone', 'ipad',
  'samsung', 'dyson', 'airwrap', 'ghd', 'bose', 'beats', 'jbl', 'sennheiser', 'garmin', 'fitbit', 'lego', 'nike', 'adidas',
  'ugg', 'pandora', 'chanel', 'dior', 'rolex', 'canon', 'nikon', 'gopro', 'philips', 'oral-b', 'braun', 'ninja', 'stanley', 'yeti'];
export const RATIO = 0.4;
// "ps5 console" joined on 31 Dec: since the live engine's 31 Dec accessory rules (7ff4844 nozzles, a282e0f parts "for" a
// thing) every overseas "dyson airwrap" result is now an add-on the live search hides, so its live check found 0 overseas
// results at 02:17, 08:17, 11:17 and 17:17 on 31 Dec (4 to 6 on 30 Dec), and "ps5 dualsense controller" 0 at 06:17, 09:17
// and 15:17: those checks test nothing. The gaps table still had "ps5 console" from abroad from £50.07 (South Korea)
// against £549 in the UK at 07:51 on 31 Dec, 25 such gaps since 24 Dec, the case this experiment was built for.
// "lego" replaced "dyson airwrap" on 1 Jan: of the 17 trials from 00:17 on 31 Dec to 04:17 on 1 Jan only one exercised the
// rule on real branded items, the 10:17 "lego" search on 31 Dec (6 overseas results, 3 flagged, among them a "Custom Lego
// Star Wars" minifigure set at £3.59), while all six "dyson airwrap" checks in that time found 0 overseas results and the
// last four "ps5 console" checks met only games. It takes airwrap's turn in the rotation, and the hand-over (fallbackFor)
// now tries it first.
// "ps5 controller" replaced "ps5 dualsense controller" on 1 Jan: from 09:17 on 31 Dec to 09:17 on 1 Jan the longer search's
// live checks found no overseas results twice and only add-ons once, so they tested nothing, while the hour's own
// "ps5 controller" search at 08:17 on 1 Jan met 2 overseas results and judged one of them. Same item, the words shoppers
// type; an hour whose own search is "ps5 controller" simply skips the repeat check.
export const TARGETS = ['ps5 console', 'ps5 controller', 'airpods pro', 'lego'];
// Targets take turns every two hours, not every hour: the trials mostly land on odd hours (all four 31 Dec afternoon trials
// did), so with four targets "hour % 4" would only ever pick two of them.
export const targetAt = at => TARGETS[Math.floor(at.getTime() / 7200000) % TARGETS.length];

// A live check tests something only if at least one overseas result is not an add-on or a game the rule leaves alone.
export const testable = x => !!x && (x.abroad - (x.addOns || 0) - (x.games || 0)) > 0;
// Where an untestable hour target hands over: "lego" first (from 1 Jan; before that "ps5 console", whose checks now meet only
// games), else the next targets in turn; never the hour's own target or the trial's own search.
export const HANDOVER = 'lego';
export const fallbackFor = (tq, qq = '') => { const i = TARGETS.indexOf(tq), n = TARGETS.length;
  return [HANDOVER, TARGETS[(i + 1) % n], TARGETS[(i + 2) % n]].find(x => x && x !== tq && x !== qq) || null; };

const esc = s => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
const BRAND_RE = BRANDS.map(b => [b, new RegExp('(^|[^a-z0-9])' + esc(b) + '($|[^a-z0-9])')]);
export const brandsIn = name => { const n = String(name || '').toLowerCase(); return BRAND_RE.filter(([, re]) => re.test(n)).map(([b]) => b); };

// Add-ons made to fit a branded item are not pretending to be it. The first trial (06:17 on 28 Dec) flagged 6 of 6 overseas
// "ps5 dualsense controller" results, and every one was a £11.00 "For PS5 Dualsense EDGE Controller Handle Joystick
// Cap+Back Button Puller Set": cheap because it is a part, not because it is a fake. Telling a shopper such an item is
// "probably not the official item" would be untrue, so names that start "For <...>" / "Compatible with" / "Replacement",
// or name a part word, are counted as add-ons and left alone. "DualSense Controller for PS5" (no part word, "for" not
// first) is still judged.
// The 07:47 catch-up trial on 28 Dec ("airpods pro" live check) flagged 3 of 3 overseas results that were all add-ons the
// first list missed: a "Repair Parts Dust Filter Mesh For Airpods Pro" (£3.89), a "Lanyard for Airpods Pro" (£2.38) and an
// "Ear Hook Earphone Clip For AirPods 3 Pro" (£5.10). So repair parts, filters, mesh, lanyards, ear hooks, clips, straps-like
// ropes and anti-lost holders count as add-on words too.
const FITS_START = /^\s*(for|compatible (with|for)|replacement|replace|fits?)\b/i;
const PART_WORDS = /\b(caps?|thumb ?grips?|grips?|puller|skins?|stickers?|decals?|case|cases|cover|covers|shell|stand|dock|holder|mount|charger|charging|cable|strap|straps|ear ?tips|tips|buttons?|joystick module|faceplate|protector|pouch|bag|parts?|repair|filters?|mesh|lanyards?|ear ?hooks?|hooks?|clips?|rope|anti-?lost|keychain|keyrings?|sleeves?)\b/i;
// The 11:17 hourly trial on 28 Dec ("dyson airwrap" live check) flagged 2 of 6 overseas results that were attachments, not
// fakes: a "Universal Diffuser Nozzle for Dyson Airwrap HS01/HS05 | Hair Dryer Accessory" (£22.83) and an "Auto Hair Dryer
// Curling Attachment 20/30mm Curling Nozzle For Dyson Airwrap" (£37.64). So nozzles, attachments, diffusers, adapters and
// accessories count as add-on words too, but only before any "with ...": a genuine "Dyson Airwrap Multi-Styler with 6
// attachments" is the item itself and must still be judged, or a too-cheap copy of it would slip through.
// The 18:17 hourly trial on 28 Dec ("ps5 dualsense controller" live check) flagged 2 of 6 overseas results that were
// spare batteries, not fakes: "New LIP1708 Battery For Sony PlayStation 5 PS5 DualSense Wireless Controller" (£14.34) and
// "2x Battery For Sony Playstation 5 PS5 DualSense Controller CFI-1015A CFI-ZCT1W" (£14.50). So batteries count as fitting
// words too, with the same "with ..." guard: a "DualSense Controller with battery" is the controller and is still judged.
// The 08:17 hourly trial on 29 Dec ("ps5 controller", the first everyday flags) flagged 2 of 6 overseas results that were
// clip-on toys for the controller, not fakes: "3D Printing Mini Steering Wheel for PS5 for PS5 Pro/ Slim Racing Game
// Controller" (China, £6.72) and "Mini Racing Steering Wheel for PS5 Controller, Racing Simulator Auxiliary Wheel" (Hong
// Kong, £9.59). So mini/auxiliary wheels and clip-ons count as fitting words too. Kept narrow on purpose: a broader "anything
// before 'for' that names no brand" rule would also wave through the usual fake, "Wireless Controller for PS5".
// The 08:17 hourly trial on 30 Dec ("ps5 controller") flagged a "3D Printed Steering Wheel for PS5 for PS5 Pro/Slim
// Controller with Right Stick" (China, £12.11): the same clip-on toy without the word "mini". A 3D-printed piece is never
// the official item but is not posing as it either, and a steering wheel "for" a console is a different thing from the
// controller, so "3D printed/printing" and "steering wheel(s) for" count as fitting words too (still only before "with").
const FITTING_WORDS = /\b(nozzles?|attachments?|diffusers?|adapters?|adaptors?|accessory|accessories|batter(y|ies)|mini (racing |steering )*wheels?|auxiliary wheels?|clip-?ons?|3d[ -]?print(ed|ing)|steering wheels? for)\b/i;
const beforeWith = name => String(name || '').split(/\bwith\b/i)[0];
// A part word the shopper typed is the thing itself, not an add-on. The 07:17 "phone charger" trial on 1 Jan left all 6
// overseas results alone as "add-ons made to fit it", among them "4-Port Phone Charger Plug UK Fast USB Quick Charge Type C
// PD 120W iPhone Samsung" (China, £1.19 to £1.67): real chargers, caught only because "charger" is on the part list. So a
// search for a charger, a case or a battery would never judge a fake branded charger, case or battery at all. From 1 Jan a
// part or fitting word counts only when the search does not name it (plurals matched: "cases" = "case").
const stem = w => w.replace(/ies$/, 'y').replace(/(?<![su])s$/, '');
const qWords = q => new Set((String(q || '').toLowerCase().match(/[a-z0-9]+/g) || []).map(stem));
// The 11:17 hourly trial on 1 Jan ("desk lamp") left 2 of its 6 overseas results alone as "add-ons made to fit it", and both
// were desk lamps: "Portable LED Folding Desk Lamp AAA Battery Powered Reading Bedside Study Light" (China, £3.78) and "USB
// Flexible Reading LED Light Clip-on Beside Bed Desk Table Lamp Book Lamp 5V" (China, £7.19). Waved through like that, a fake
// branded lamp would never be judged. Two narrow fixes: (1) "battery powered/operated" says how the thing runs, not that it is
// a spare battery; (2) a part or fitting word followed later by the searched item's own word (the last word typed, "lamp"),
// with no "for", "fits", "compatible" or other part word in between and no brand from the part word on, describes that item
// ("Clip-on ... Desk Table Lamp"); a maker named first ("Philips Clip-on Desk Lamp") is then judged as it should be. Still
// add-ons: "Battery For Sony PS5 DualSense Controller" ("for" in between), "Mini Steering Wheel PS5 Controller" (a brand
// after the part word), "Thumb Grips Cap Controller" (another part word in between) and "PS5 Controller Charging Dock" (the
// part word comes after the item).
const RUNS_ON = /\bbatter(y|ies)[ -]?(powered|operated)\b/gi;
const headWord = q => { const ws = (String(q || '').toLowerCase().match(/[a-z0-9]+/g) || []).filter(w => !/^\d+$/.test(w)); return ws.length ? stem(ws[ws.length - 1]) : ''; };
const describesItem = (text, m, head) => {
  if (!head) return false;
  const rest = text.slice(m.index + m[0].length), words = rest.toLowerCase().match(/[a-z0-9]+/g) || [];
  const at = words.findIndex(w => stem(w) === head); if (at < 0) return false;
  const between = words.slice(0, at).join(' ');
  return !/\b(for|fits?|compatible)\b/.test(between) && !PART_WORDS.test(between) && !FITTING_WORDS.test(between) && !brandsIn(m[0] + ' ' + rest).length;
};
const ownAddOnWord = (re, text, qs, head) => { const g = new RegExp(re.source, 'gi'); let m; while ((m = g.exec(text))) { const ws = m[0].toLowerCase().match(/[a-z0-9]+/g) || []; if (!ws.some(w => qs.has(stem(w))) && !describesItem(text, m, head)) return m; } return null; };
export const isAddOn = (name, q = '') => { const n = String(name || '').replace(RUNS_ON, ' '), qs = qWords(q), head = headWord(q);
  return FITS_START.test(n) || !!ownAddOnWord(PART_WORDS, n, qs, head) || !!ownAddOnWord(FITTING_WORDS, beforeWith(n), qs, head); };
// The brands a listing claims to be. When the searched-for item word is in the name (a charger in a "phone charger"
// search), only brands written before it count: "Apple 20W USB-C Charger" claims Apple, but "Phone Charger Plug ... iPhone
// Samsung" lists the phones it charges, as the 07:17 listings above do, and a generic charger is not posing as an Apple one.
export const claimedBrands = (name, q = '') => {
  const n = String(name || ''), qs = qWords(q), low = n.toLowerCase();
  let cut = -1;
  (low.match(/[a-z0-9]+/g) || []).some(w => { if (qs.has(stem(w)) && (PART_WORDS.test(w) || FITTING_WORDS.test(w)) && !brandsIn(w).length) { cut = low.search(new RegExp('(^|[^a-z0-9])' + esc(w) + '($|[^a-z0-9])')); return true; } return false; });
  // Before the item word, only a maker's name is a claim: "iPhone 15 Case" or "PS5 Controller Charger" names the device it
  // fits, while "Apple 20W Charger" or "Samsung 25W Charger" says who made it.
  return cut < 0 ? brandsIn(n) : brandsIn(n.slice(0, cut)).filter(b => !DEVICE_NAMES.has(b));
};
const DEVICE_NAMES = new Set(['playstation', 'ps5', 'ps4', 'dualsense', 'xbox', 'airpods', 'iphone', 'ipad', 'airwrap']);

// The 10:17 morning trial on 31 Dec ("lego", the first everyday flags that were not add-ons) flagged 3 of 6 overseas results:
// "Custom Lego Star Wars Hero Toy Mini Figures..." (China, £3.59), "Moc Lego Jurassic World Dinosaur..." (Japan, £8.39) and
// "Cute LEGO Gingerbread Man & Woman Minifigures | Genuine LEGO Figures" (China, £5.70), each against a £34.43 UK Lego set.
// Two lessons. (1) "Custom" and "MOC" (a fan's own build) mean the listing itself says it is not the official item, which is
// firmer than any price guess, so such names are flagged whenever a UK result shares the brand, even when not far cheaper,
// and carry the reason "says so itself". (2) A pair of minifigures is simply a smaller thing than a boxed set; being cheaper
// than the cheapest set says nothing about whether it is genuine, so minifigures and single figures are left alone unless
// their own words say custom. Kept narrow: "compatible" mid-name ("building blocks compatible with Lego") counts as saying so.
export const SAYS_UNOFFICIAL = /\b(custom(?:i[sz]ed)?|moc|replica|unofficial|bootleg|knock-?off|non-?original|compatible with)\b/i;
const SMALL_PIECE = /\bmini-?fig(ure)?s?\b|\bminifigures?\b|\bsingle figures?\b/i;
export const saysUnofficial = name => SAYS_UNOFFICIAL.test(String(name || ''));
export const isSmallPiece = name => SMALL_PIECE.test(String(name || ''));
// The first "ps5 console" live check (22:17 on 31 Dec) flagged 6 of 6 overseas results, and the three it named were
// Korean PS5 games, not consoles: "ANNO 1800 Console Edition [Korean English Chinese Japanese] PS5" (£40.62), "PS5 ANNO
// 1800 Console Edition [Korean Version] English + Multi Language" (£44.39) and "PS5 Football Manager 2026 Console Korean
// English Multi Language FM26" (£51.95), each set against a £475.90 UK console. A game is a smaller, different thing, like a
// minifigure beside a boxed set: being far cheaper than the console says nothing about whether it is genuine, and telling a
// shopper an official game is "probably not the official item" would be untrue. So games are left alone (unless their own
// words say custom) and named, like add-ons, so a wrong wave-through can be checked. Kept narrow on purpose: plain "game" or
// "games" is not enough, because "PS5 games console" is the console and a "retro game console" clone must still be judged;
// "Digital Edition" is a real PS5 console, so only "Console Edition" (a game's PC-to-console port) counts.
// The 00:17 live check on 1 Jan still flagged "Football Manager 2024 Console - PS5" from Japan (£40.60, 6% of a £659.50 UK
// console): a game's title with the year it came out straight before "Console", which none of the words above catch. A
// year right before "Console" names a game's console version; a console's own model year follows a model word ("PS5 Slim
// 2023 Console"), so those are kept out of this wording and still judged.
export const GAME_WORDS = /\b(console edition|multi[- ]?languages?|(korean|japanese|chinese|asian|english|hong kong|asia) (version|ver\.?)|video ?games?|game dis[ck]s?|game cartridges?|(?<!\b(slim|pro|model|edition|new|digital|disc|ps5|ps4|playstation ?[45]|xbox|switch|series [xs]) )(19|20)\d\d console)\b/i;
export const isGame = name => GAME_WORDS.test(String(name || ''));

// Overseas results that name a brand and cost under RATIO of the cheapest UK result naming that same brand, plus overseas
// results whose own name says they are custom or unofficial (when a UK result shares the brand).
export function tooCheap(products, ratio = RATIO, q = '') {
  const list = (products || []).filter(p => p && p.name && Number(p.price) > 0 && !p.accessory && !(p.abroad && isAddOn(p.name, q)));
  const uk = list.filter(p => !p.abroad), ukMin = {};
  uk.forEach(p => claimedBrands(p.name, q).forEach(b => { if (!(b in ukMin) || p.price < ukMin[b]) ukMin[b] = Number(p.price); }));
  return list.filter(p => p.abroad).map(p => {
    const b = claimedBrands(p.name, q).filter(x => x in ukMin).sort((x, y) => ukMin[x] - ukMin[y])[0]; // the cheapest UK result sharing a brand word: the cautious comparison
    if (!b) return null;
    const own = saysUnofficial(p.name);
    if (!own && (isSmallPiece(p.name) || isGame(p.name) || Number(p.price) >= ratio * ukMin[b])) return null;
    return { name: String(p.name).slice(0, 120), from: p.fromName || p.from || '', price: Number(p.price), brand: b, ukMin: ukMin[b], pct: Math.round(100 * p.price / ukMin[b]), reason: own ? 'says so itself' : 'price' };
  }).filter(Boolean);
}

const money = v => '£' + Number(v).toFixed(2);
export const describe = fs => fs.slice(0, 3).map(f => `"${f.name}" from ${f.from || 'abroad'} at ${money(f.price)}, ${f.reason === 'says so itself' ? 'its own name says custom or unofficial' : `${f.pct}% of the UK's cheapest ${f.brand} result (${money(f.ukMin)})`}`).join('; ');

async function check(live, q) {
  const res = await live('/search?q=' + encodeURIComponent(q));
  if (!res || !Array.isArray(res.products)) return null;
  const all = res.products.filter(p => p && p.name);
  const ons = all.filter(p => p.abroad && isAddOn(p.name, q));
  const games = all.filter(p => p.abroad && !isAddOn(p.name, q) && isGame(p.name) && !saysUnofficial(p.name));
  const branded = all.filter(p => p.abroad && !isAddOn(p.name, q) && !games.includes(p) && claimedBrands(p.name, q).length).length;
  return { q, abroad: all.filter(p => p.abroad).length, branded, addOns: ons.length, addOnNames: describeAddOns(ons), games: games.length, gameNames: describeAddOns(games), flagged: tooCheap(all, RATIO, q) };
}

// Name the add-ons the rule leaves alone, so a wrong wave-through can be spotted. The 17:17 "advent calendar" trial on
// 31 Dec counted "1 is an add-on made to fit it" among 6 overseas results with no way to see which: an advent calendar
// has no parts or adapters, so that one may be a real calendar the add-on words let through untested. Up to 3 names.
// Listings with the same name from the same country are named once with their price range: the 20:17 "airpods pro" check
// on 31 Dec named "Lookism Official MD Goods Shirooni Earphone PVC Case [Airpods Pro] Korea Webtoon" from South Korea twice
// (£12.60 and £15.11), so a repeat filled a slot a different add-on could have used and read like two different items.
export const describeAddOns = ps => {
  const groups = [];
  (ps || []).forEach(p => {
    if (!p || !p.name) return;
    const name = String(p.name).slice(0, 80), from = p.fromName || p.from || '';
    let g = groups.find(x => x.name.toLowerCase() === name.toLowerCase() && x.from === from);
    if (!g) groups.push(g = { name, from, prices: [] });
    if (Number(p.price) > 0) g.prices.push(Number(p.price));
  });
  const priced = g => {
    if (!g.prices.length) return '';
    const lo = Math.min(...g.prices), hi = Math.max(...g.prices), n = g.prices.length;
    return n === 1 ? ` at ${money(lo)}` : lo === hi ? ` at ${money(lo)} each` : ` at ${money(lo)} to ${money(hi)}`;
  };
  return groups.slice(0, 3).map(g => `${g.prices.length > 1 ? `${g.prices.length} listings of ` : ''}"${g.name}"${g.from ? ` from ${g.from}` : ''}${priced(g)}`).join('; ');
};

export default {
  id: 'abroad-too-cheap',
  async run({ q, live, target, at = new Date() }) {
    let r = null;
    try { r = live ? await check(live, q) : null; } catch { r = null; }
    if (!r) return { ok: false, error: `The live search didn’t answer for “${q}”, so the lab couldn’t check its overseas results.` };
    const qq = String(q || '').toLowerCase().trim();
    const tq = target !== undefined ? target : targetAt(at);
    let t = null, empty = null, emptyWhy = '';
    if (tq && tq !== qq) { try { t = await check(live, tq); } catch { t = null; } } // a failing target check never fails the trial
    // When the hour picked the target itself and it came back with no overseas results, try the next target once. The
    // 15:17 ("ps5 dualsense controller") and 17:17 ("dyson airwrap") checks on 31 Dec both found 0 overseas results, as did
    // every airwrap check that day (02:17, 08:17, 11:17), so half the live checks tested nothing while "airpods pro" still
    // had 2 or 3 overseas results each time (04:17, 07:17, 10:17, 13:17). One extra live search at most (about 7 eBay calls),
    // so the lab stays well under its 1,000 a day.
    // From 20:36 on 31 Dec "nothing to test" also covers a target whose overseas results are all add-ons the rule leaves
    // alone: "airpods pro" had 2 overseas results at 07:17, 10:17, 13:17 and 20:17 on 31 Dec and both were add-ons every time
    // (the 20:17 pair two Korean earphone cases), so those checks tested nothing either. The hand-over now goes to "ps5 console"
    // first (see fallbackFor), not simply the next in turn, because the next after "airpods pro" is "dyson airwrap", empty in
    // all four of its 31 Dec checks.
    if (target === undefined && t && !testable(t)) {
      const nq = fallbackFor(tq, qq);
      if (nq) { let t2 = null; try { t2 = await check(live, nq); } catch { t2 = null; } if (t2) { empty = tq; emptyWhy = !t.abroad ? 'no overseas results' : t.games && t.addOns ? 'only add-ons and games' : t.games ? 'only games' : 'only add-ons'; t = t2; } }
    }
    const ons = x => (x.addOns ? ` (${x.addOns} ${x.addOns === 1 ? 'is an add-on' : 'are add-ons'} made to fit it, left alone${x.addOnNames ? `: ${x.addOnNames}` : ''})` : '')
      + (x.games ? ` (${x.games} ${x.games === 1 ? 'is a game' : 'are games'}, a different thing, left alone${x.gameNames ? `: ${x.gameNames}` : ''})` : '');
    // Whether this trial met at least one overseas item the rule could judge. The 22:17 and 02:17 checks on 31 Dec / 1 Jan
    // met only games, add-ons or nothing in both the hour's search and the live check (02:17: "wrapping paper" 4 overseas
    // results, all unbranded; "ps5 dualsense controller" only add-ons; "ps5 console" 6 of 6 games), and the gaps table has
    // had no cheap overseas "ps5 console" since 07:51 on 31 Dec. Counting these hours lets the findings say how often the
    // rule is actually exercised, so JP can judge whether it is still worth publishing.
    const judged = x => !!x && (x.flagged.length > 0 || (x.branded || 0) > 0);
    const tested = judged(r) || judged(t);
    const line = x => !x.abroad ? `no overseas results.` : !x.flagged.length ? `${x.abroad} overseas result${x.abroad === 1 ? '' : 's'}${ons(x)}, none suspiciously cheap.`
      : `${x.flagged.length} of ${x.abroad} overseas results${ons(x)} would be marked "probably not the official item": ${describe(x.flagged)}.`;
    return {
      ok: true, flagged: r.flagged,
      summary: { found: r.flagged.length, abroad: r.abroad, addOns: r.addOns, addOnNames: r.addOnNames || '', targetAddOns: t ? t.addOns : 0, targetAddOnNames: t ? t.addOnNames || '' : '', games: r.games, gameNames: r.gameNames || '', targetGames: t ? t.games : 0, targetGameNames: t ? t.gameNames || '' : '', flagged: r.flagged.length, flaggedNames: describe(r.flagged),
        target: t ? t.q : null, targetAbroad: t ? t.abroad : 0, targetFlagged: t ? t.flagged.length : 0, targetNames: t ? describe(t.flagged) : '', targetEmpty: empty, targetEmptyWhy: emptyWhy, tested },
      verdict: `"${q}": ${line(r)}${empty ? ` Live check "${empty}": ${emptyWhy}, nothing to test, so tried "${t.q}" instead.` : ''}${t ? ` Live check "${t.q}": ${line(t)}` : ''}${r.flagged.length || (t && t.flagged.length) ? ' Check these names: if any is the genuine item at a real discount, the rule is too strict.' : ''}${tested ? '' : ' No branded overseas item to judge this hour, so the rule was not exercised.'}`,
    };
  },
};
