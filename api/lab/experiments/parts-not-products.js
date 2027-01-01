// Experiment: a spare part for the thing is not the thing ("Laptop Battery", "Keyboard for Lenovo laptop").
// Why: JP's first live test (13 Dec, 23:52, "laptop") showed eBay spare parts among real laptops. The carrier words were added
// to the accessory list that night, but part words (keyboard, battery, screen, memory...) were left out on purpose, because real
// laptops name them too: "Acer TravelMate ... 16GB RAM, 512GB SSD", "Dell Latitude 5520 ... 15.6 Inch Full HD 1080p Screen".
// A check of real Vefra Direct names in the 11:35 R&D run on 14 Dec (tracked_products) found both kinds side by side for "laptop":
// "DELL 51R71 laptop spare part Battery", "BTI Replacement Laptop Battery for LENOVO T14", "Crucial 32GB DDR5 SODIMM Laptop Memory",
// "Targus 4Vu Magnetic Privacy Screen for 14” Laptops" and "TECKNET Laptop Cooling Pad", next to real laptops listing RAM and screens.
// Rule tried here: word ORDER tells them apart, so a part word only counts when
//   (a) it comes straight after a searched word ("Laptop Battery", "Laptop Memory", "Toothbrush Heads", "Vacuum Cleaner Hose"), or
//   (b) it comes before "for" and a searched word comes after that ("Privacy Screen for 14” Laptops", "Battery for Makita drill"), or
//   (c) the name says "spare part" outright.
// "Laptop, 16GB RAM" or "Laptop ... 1080p Screen" have other words in between, so real laptops stay. A part word that was itself
// searched never counts ("laptop battery" keeps batteries), and "battery pack" / "battery powered" are products, not parts.
// How: one live search per trial (the same single call no-click-why makes), and it reports which results the live engine did NOT
// already move down that this rule would. Each trial also checks one part-prone "probe" search against Vefra Direct only (no
// outside calls), so the evidence includes searches where parts really turn up. Costs nothing.
// Publishing plan (only if JP approves in HQ): the same rule joins the live accessory check (isAcc in api/worker.js), so these
// results move below the real things, like cases and cables do now. Nothing is removed.
import own from './own-engine.js';

// Thumbsticks added in the 08:35 R&D run, 1 Jan: the 08:17 "ps5 controller" trial's overseas results held "20x PS5 Controller Thumb
// Stick Analog Analogs Grips, PlayStation 5 Joysticks" (£5.57), and a check of tracked_products names that run found "Replacement
// Analogue Joystick Thumbstick Twin Pack For Xbox One / PS4 / PS5 Controller": spare sticks, not controllers, and no part word caught
// either. A bare "joystick" is left out on purpose, because finished controllers say it ("Arcade Fight Stick Joystick for PS5",
// "QTX 192 Channel DMX Controller with Joystick"); only a thumbstick or an analog(ue) stick counts.
const PART = '(keyboards?|keycaps|batter(?:y|ies)|screens?|fans?|speakers?|memory|ram|ssd|hdd|adhesive|digiti[sz]ers?|lcd|palmrests?|cool(?:er|ers|ing)|heads?|brush(?:es)?|nozzles?|hoses?|belts?|cartridges?|bulbs?|lamps?|lens(?:es)?|privacy|thumb ?sticks?|analog(?:ue)?s? (?:joy|thumb ?)?sticks?)';
const B = '(?<![\\p{L}\\p{N}])', E = '(?![\\p{L}\\p{N}])';
// "included"/"incl" added in the 16:35 R&D run, 14 Dec: the 16:17 "hair dryer" trial flagged "2200W Pro Hair Dryer Concentrator
// Nozzle Included for Home Salon Hair Styling" (£10.99), a hair dryer that comes with a nozzle, not a nozzle.
const NOT_A_PART_AFTER = /^\s*(powered|operated|backup|life|included|incl|inc)(?![\p{L}\p{N}])/u; // "battery powered", "batteries included"
// "pack" moved out of that list in the 19:35 R&D run, 14 Dec. A check of real Vefra Direct names that run found camera batteries
// the rule let through because they say "pack": "Fujifilm NP-W126S Rechargeable Camera Battery Pack" and "PRAKTICA NP-45
// Rechargeable Battery Pack for WP240 Z250 Z212 & Fuji Cameras". A battery pack is only the thing itself when the searched word
// before it is about portable power ("Power Bank Battery Pack", "Portable Battery Pack" for "portable charger"), so only then is
// it kept; a battery pack *for* something (rule b) is always a part.
const PACK_AFTER = /^\s*packs?(?![\p{L}\p{N}])/u;
const POWER_WORDS = /^(power|bank|portable|charger|chargers|usb|external|mobile|phone|phones)$/;
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const same = (a, b) => a === b || a + 's' === b || b + 's' === a || a + 'es' === b || b + 'es' === a || a.replace(/y$/, 'ies') === b || b.replace(/y$/, 'ies') === a;
export const wordsOf = q => String(q || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1);

// Pure, so the rule can be tested on its own. Returns the part word ("battery") when the name reads as a part, otherwise null.
export function partOf(name, words) {
  const n = String(name || '').toLowerCase();
  const key = (words || []).map(w => String(w).toLowerCase()).filter(w => w.length > 1 && !/^(for|the|and|with)$/.test(w));
  if (!key.length) return null;
  // A part of two words ("thumb stick") counts as searched when each of its words was, or when it was typed joined ("thumbstick").
  const searched = w => key.some(k => same(k, w) || same(k, w.replace(/\s+/g, '')))
    || (/\s/.test(w) && w.split(/\s+/).every(p => key.some(k => same(k, p))));
  // Same 16:17 trial: "Professional Hair dryer Nozzle Low Noise 2200w Ionic Blow Dryerwith Diffuser Red" (£11.99) is a hair dryer;
  // its name says "dryer" again later, as the thing itself. So in rule (a), a searched word that comes back after the part word
  // means the listing names the product again, unless "for"/"fits"/"compatible"/"replacement" comes first ("Laptop Battery for Dell
  // Laptop" stays a part) or the repeat is itself followed by a part word ("Laptop Cooling Pad, Laptop Cooler" stays a part).
  // The repeat may run into the next word ("Dryerwith"), a typo common in eBay titles, so only its start must be a word start.
  const namedAgain = rest => {
    for (const k of key) {
      for (const m of rest.matchAll(new RegExp(`${B}${esc(k)}(?:e?s)?`, 'gu'))) {
        if (/(?<![\p{L}\p{N}])(for|fits?|compatible|replacement|replaces)(?![\p{L}\p{N}])/u.test(rest.slice(0, m.index))) return false;
        if (new RegExp(`^\\s+${PART}${E}`, 'u').test(rest.slice(m.index + m[0].length))) continue;
        return true;
      }
    }
    return false;
  };
  // Added in the 02:35 R&D run, 15 Dec: the 02:17 "printer ink" trial flagged 13 of 20 live results, first among them "Canon PGI-72
  // Ink Cartridges" (£13.99) and "Brother LC3211C ink cartridge" (£15.99). For someone searching ink or toner, the cartridge IS the
  // thing they want, so a cartridge never counts as a part when ink or toner was searched. (For "printer" alone it still does.)
  // Games added in the 05:35 R&D run, 17 Dec: the 05:17 "nintendo switch game" trial flagged "Fangamer Stardew Valley Nintendo
  // Switch Game cartridge tested working fast post" (£18.71) as a part, by rule (a) ("Game cartridge"). A game cartridge is the
  // game itself, so a cartridge never counts as a part when a game was searched either.
  const isTheThing = word => /^cartridges?$/.test(word) && key.some(k => /^(ink|inks|toner|toners|game|games)$/.test(k));
  // Added in the 07:35 R&D run, 15 Dec: the 07:17 "phone charger" trial flagged "Power Bank 10000mAh Fast Charger Pack USB External
  // Battery For Mobile Phone" (£12.99) and a 20000mAh one (£29.99) as batteries, by rule (b) ("Battery For Mobile Phone"). A power
  // bank is a finished product that charges a phone, not a spare part of one, so a battery never counts as a part when the name
  // says "power bank" or calls it an external or portable battery.
  const powerBank = /(?<![\p{L}\p{N}])(power ?banks?|(external|portable)\s+batter(y|ies))(?![\p{L}\p{N}])/u.test(n);
  const isPowerBank = word => powerBank && /^batter(y|ies)$/.test(word);
  // Added in the 06:35 R&D run, 21 Dec: the 06:17 "air fryer" morning trial flagged "2400W 6L Air Fryer LCD Digital Display Touch
  // Control 6 Programmes Black/Silver" as an "lcd" part by rule (a) ("Fryer LCD"). It is an air fryer with a display. A check of
  // tracked_products names that run found the same pattern on finished products ("Maile Infrared Forehead Thermometer LCD Display
  // Certified", "Sony XDR-S41D Portable DAB/DAB+ Wireless Radio with LCD Display"), while the real LCD parts all said "for", a
  // digitiser, "replacement" or "service pack" ("Screen For Samsung SM-X115 ... LCD Display / Screen + Touch", "Screen Digitizer For
  // Samsung Tab S7 ... Lcd Display Black"). So "LCD" straight before "display" or "digital" describes a feature, unless the name
  // has one of those part signs anywhere.
  const lcdFeature = (word, end) => /^lcd$/.test(word) && /^\s+(digital|display)(?![\p{L}\p{N}])/u.test(n.slice(end))
    && !/(?<![\p{L}\p{N}])(for|replacement|compatible|fits?|digiti[sz]ers?|assembly|service pack|refurbished)(?![\p{L}\p{N}])/u.test(n);
  // Added in the 12:35 R&D run, 23 Dec: the 12:17 "bluetooth speaker" probe flagged "Gemini AS-15TOGO Portable Speaker Bluetooth
  // Battery PA System" (£137.00) as a "battery" by rule (a) ("Bluetooth Battery"). It is a battery-powered PA speaker. A check of
  // tracked_products names that run found the same wording only on finished sound gear ("Gemini GPSS-650 Portable Professional
  // Battery PA System", "Mackie Thump Sub Go Battery Subwoofer", "JBL BandBox Solo AI Battery Speaker"), so "battery" straight
  // before PA, speaker, subwoofer, amp, radio or lantern says how the thing is powered, not that it is a battery.
  const batteryPowered = (word, end) => /^batter(y|ies)$/.test(word)
    && /^\s+(pa|subwoofers?|speakers?|amp|amps|amplifiers?|radios?|lanterns?)(?![\p{L}\p{N}])/u.test(n.slice(end));
  // Added in the 12:35 R&D run, 1 Jan. A read of tracked_products that run found 147 in-stock Vefra Direct rows named
  // "projector lamp" (every one a BTI replacement bulb: "BTI Projector Lamp for Epson EB-580 EB-585W ...", "BTI 280W Projector
  // Lamp for SONY VPL-FH60") against 126 other "projector" rows, and neither the live accessory rules nor this check caught the
  // ones without "replacement" in the name, so more than half of a "projector" search could be spare bulbs. "Lamp" is now a
  // part word, but only when a projector was searched: for "table" or "desk" a table or desk lamp is a finished product.
  // Lenses added in the 13:35 R&D run, 1 Jan: the same kind of read found "Valerion Max Lens V-TR 1.7-2.0 - Long Throw Projector
  // Lens" and "iFootage 40° Projector Lens" among Vefra Direct's projectors, caught by nothing. Like lamps, a lens only counts when
  // a projector was searched: for "glasses" or "camera" a lens can be part of what the shopper wants, and no other search was read.
  const lampNotPart = word => (/^lamps?$/.test(word) || /^lens(es)?$/.test(word)) && !key.some(k => same(k, 'projector'));
  // Same run: the same read flagged "Mercusys MC210 security camera Bulb Indoor 2304 x 1296 pixels Ceiling/Desk" for "camera"
  // by rule (a) ("camera Bulb"). It is a security camera shaped like a light bulb that screws into a lamp socket, the camera
  // itself. So "bulb" straight after camera, CCTV or speaker is the thing's shape, unless the name carries a part sign
  // ("for", "replacement", "compatible", "fits", "flash").
  const bulbShaped = (word, end) => /^bulbs?$/.test(word)
    && /(?<![\p{L}\p{N}])(cameras?|cctv|speakers?)\s+$/u.test(n.slice(0, end - word.length))
    && !/(?<![\p{L}\p{N}])(for|replacement|compatible|fits?|flash)(?![\p{L}\p{N}])/u.test(n);
  // Added in the 16:35 R&D run, 1 Jan, while shipping this rule to the live search: the live test of 26 Dec (acc-sweep-26dec)
  // has "Daffodil Bulbs Mixed Spring Flowering x 25" (£9.99) as the real thing for "daffodil", and rule (a) read it as a "bulbs"
  // part ("Daffodil Bulbs"). A flower bulb is a plant, not a spare light, so "bulb" never counts when the name speaks of
  // flowers, planting or a garden plant.
  const plantBulb = word => /^bulbs?$/.test(word)
    && /(?<![\p{L}\p{N}])(daffodils?|tulips?|alliums?|crocus(es)?|hyacinths?|lil(y|ies)|dahlias?|snowdrops?|iris(es)?|narcissus|gladioli|flowers?|flowering|bloom(s|ing)?|planting|plants?|perennials?)(?![\p{L}\p{N}])/u.test(n);
  const ok = (word, end) => !searched(word) && !isTheThing(word) && !isPowerBank(word) && !lcdFeature(word, end) && !batteryPowered(word, end) && !lampNotPart(word) && !bulbShaped(word, end) && !plantBulb(word) && !NOT_A_PART_AFTER.test(n.slice(end));
  // Added in the 22:35 R&D run, 17 Dec: the 22:17 "jeans" trial flagged "Mens PU Leather Belts With Buckle - 100% Genuine Full
  // Grain For Jeans Trousers" (£6.96 and £7.31, 3 listings) as "belts" by rule (b). Moving a belt below jeans is right (it isn't
  // jeans), but it is something you wear with them, not a spare part like a vacuum or printer belt, so the label says so.
  const clothingBelt = /(?<![\p{L}\p{N}])(leather|buckle|waist|mens|men's|womens|women's|ladies)(?![\p{L}\p{N}])/u.test(n);
  // Added in the 21:35 R&D run, 23 Dec: the 21:17 "monitor" probe flagged "Gemini Sound SMX-3BT 100W Bluetooth Studio Monitor
  // Speakers" (£67.00) as "speakers" by rule (a). A check of tracked_products names that run found 15 names saying "monitor
  // speaker(s)", every one of them sound gear ("JBL 305P MKIII 5\" Powered Studio Monitor Speaker", "Wharfedale Pro WDG-12 ...
  // Wedge Monitor Speaker", "Carlsbro EDA50B Wedge Drum Monitor Speaker") and none a speaker for a computer screen. Moving it below
  // real monitors is still right (it isn't a screen), but it is a different product, not a spare part, so the label says so.
  const studioSpeaker = word => /^speakers?$/.test(word) && key.some(k => same(k, 'monitor'))
    && /(?<![\p{L}\p{N}])monitors?\s+speakers?(?![\p{L}\p{N}])/u.test(n);
  const label = word => (/^belts?$/.test(word) && clothingBelt ? 'clothing accessory'
    : studioSpeaker(word) ? 'studio speaker, a different product' : word);
  // (c) said outright
  if (/(?<![\p{L}\p{N}])spare parts?(?![\p{L}\p{N}])/u.test(n) && !key.some(k => k === 'spare' || k === 'part' || k === 'parts')) return 'spare part';
  // Added in the 04:35 R&D run, 15 Dec: the 04:17 "watch" probe flagged "Apple Watch Battery Repair Service" (£39.00) as a
  // "battery". Moving it down was right (it is a repair, not a watch), but the label was wrong, and a "Laptop Repair Service"
  // with no part word would not have been caught at all. A repair service said outright is never the thing, unless repairs
  // were what the shopper searched for.
  if (/(?<![\p{L}\p{N}])repair services?(?![\p{L}\p{N}])/u.test(n) && !key.some(k => /^(repair|repairs|service|services|fix)$/.test(k))) return 'repair service';
  // Added in the 16:50 Sprint run, 1 Jan 2027: that hour's R&D live check found "laptop" showing "Screwdriver Set Relife
  // RL728B Laptop Repair" (£19, Vefra Direct) FIRST — a screwdriver set for repairing laptops, not a laptop, and neither a
  // part word nor "repair service" caught it. So a name that says "<searched thing> repair" AND names a repair tool
  // (screwdriver, spudger, pry tool, tweezers, tool kit) is a repair tool, never the thing — unless repairs or tools were
  // what the shopper searched for ("screwdriver set" and "laptop repair kit" keep their results).
  if (/(?<![\p{L}\p{N}])(screwdrivers?|spudgers?|pry|tweezers|tool ?kits?)(?![\p{L}\p{N}])/u.test(n)
    && !key.some(k => /^(repair|repairs|screwdriver|screwdrivers|spudger|spudgers|pry|tweezers|tool|tools|kit|kits)$/.test(k))
    && key.some(k => new RegExp(`${B}${esc(k)}(?:e?s)?\\s+repairs?${E}`, 'u').test(n))) return 'repair tool';
  // Added in the 17:50 Sprint run, 1 Jan 2027: that run's live "projector" check showed two heat-insulation polarizer
  // lenses passing unflagged — "120X75mm Wimius K1 Projector Repair Heat Insulation Glass Polarizer Lens" (£16.27) and
  // "86.7X49.8mm Projector Heat Insulation Polarized Glass Lens HD Polarizer" (£17.63), both eBay sellers abroad —
  // because the lens sits nowhere near the searched word, so neither word-order rule fires. Two narrow signs catch them
  // without touching finished products: a name that says "<searched thing> repair" names a part sold for the repair, so
  // a part word ANYWHERE in it counts (unless repairs were searched, as in the repair-tool rule above); and a name that
  // OPENS with millimetre dimensions ("120X75mm", "86.7X49.8mm") is a component sold by its measurements — no finished
  // product leads with its size in mm — so a part word anywhere counts there too.
  const repairNamed = !key.some(k => /^(repair|repairs)$/.test(k))
    && key.some(k => new RegExp(`${B}${esc(k)}(?:e?s)?\\s+repairs?${E}`, 'u').test(n));
  const mmSized = /^[\d.]+\s*x\s*[\d.]+\s*mm(?![\p{L}\p{N}])/u.test(n);
  if (repairNamed || mmSized) {
    for (const m of n.matchAll(new RegExp(`${B}${PART}${E}`, 'gu'))) {
      const end = m.index + m[0].length;
      if (ok(m[1], end)) return label(m[1]);
    }
  }
  // Added in the 03:35 R&D run, 28 Dec: the 03:17 "electric toothbrush" trial flagged "Oral-B Vitality Pro Electric Toothbrush - 2
  // Toothbrush Heads & 3 Modes (Black)" (£18.00) as "heads" by rule (a) ("2 Toothbrush Heads"). It is a toothbrush that comes with
  // two heads. So in rule (a), when a count stands straight before the match ("2 Toothbrush Heads", "x4 heads") and the name has
  // already named the searched thing earlier with no "for"/"replacement"/"compatible"/"fits" in front, the name is listing what
  // comes in the box. "Philips Sonicare 4 Toothbrush Heads" (no earlier mention) and "Replacement Heads for Oral-B Toothbrush, 8
  // Toothbrush Heads" (a part sign comes first) stay parts.
  const inTheBox = (start, k) => {
    const before = n.slice(0, start);
    const c = before.match(/(?<![\p{L}\p{N}])(\d{1,2}|x\s?\d{1,2}|\d{1,2}\s?x|two|three|four|five|six)\s*$/u);
    if (!c) return false;
    const earlier = before.slice(0, c.index);
    return new RegExp(`${B}${esc(k)}(?:e?s)?${E}`, 'u').test(earlier)
      && !/(?<![\p{L}\p{N}])(for|fits?|compatible|replacement|replacements|spare)(?![\p{L}\p{N}])/u.test(earlier);
  };
  // (a) straight after a searched word
  for (const k of key) {
    for (const m of n.matchAll(new RegExp(`${B}${esc(k)}(?:e?s)?\\s+${PART}${E}`, 'gu'))) {
      const end = m.index + m[0].length;
      if (PACK_AFTER.test(n.slice(end)) && POWER_WORDS.test(k)) continue; // "Power Bank Battery Pack" is a power bank
      if (inTheBox(m.index, k)) continue; // "Electric Toothbrush - 2 Toothbrush Heads" is a toothbrush
      if (ok(m[1], end) && !namedAgain(n.slice(end))) return label(m[1]);
    }
  }
  // (b) part word, then "for", then a searched word somewhere after
  for (const m of n.matchAll(new RegExp(`${B}${PART}${E}`, 'gu'))) {
    const end = m.index + m[0].length, rest = n.slice(end);
    const f = rest.match(/^[^,;|]{0,40}?(?<![\p{L}\p{N}])for(?![\p{L}\p{N}])/u);
    if (!f || !ok(m[1], end)) continue;
    const after = rest.slice(f[0].length);
    if (key.some(k => new RegExp(`${B}${esc(k)}(?:e?s)?${E}`, 'u').test(after))) return label(m[1]);
  }
  return null;
}

// Probes changed in the 13:35 R&D run, 14 Dec: the 13:17 trial's probe "cordless drill" had no Vefra Direct results, so that hour
// taught nothing. A count of tracked_products names that run found none for "cordless drill", "smoke alarm" or "hoover", and only
// 4 for "ps5", against 5,669 for "drill", 262 for "headphones" and 165 for "tablet", so those replace them. And if an hour's probe
// still finds nothing, the next one on the list is tried once (another read of Vefra's own database, still no outside calls).
// "printer ink" added in the 03:35 R&D run, 15 Dec: the 02:17 trial wrongly flagged 13 of 20 ink cartridges for that search and
// the 02:38 run fixed it, but no later trial searched for ink, so the fix is now re-checked twice a day (hours 6 and 19 UTC)
// (Vefra Direct has ink: the 02:17 theme-not-item trial checked 15 of its results for "printer ink").
export const PROBES = ['laptop', 'drill', 'electric toothbrush', 'vacuum cleaner', 'watch', 'printer', 'printer ink', 'iphone', 'monitor',
  'headphones', 'power bank', 'tablet', 'bluetooth speaker', 'projector'];
// "projector" added in the 12:35 R&D run, 1 Jan, so the projector-lamp rule above is re-checked on real Vefra Direct names once a
// day (hour 13 UTC); with 14 probes "printer ink" now comes round at hours 6 and 20.

const money = v => (v > 0 ? '£' + Number(v).toFixed(2) : '?');
// Repeats counted once from the 13:35 R&D run, 1 Jan: the 13:17 "projector" probe listed "BTI Projector Lamp for EPSON ELPLP61
// D6150 ..." three times over, because Direct Computers itself sells it as three separate product pages (ids ...38381436,
// ...19605372, ...94963836, all £79.99). Five names then showed only two different products. Now each name and price is listed
// once with "×N", and the summary also gives how many different products were flagged (probeDistinct / distinct).
const distinct = list => {
  const m = new Map();
  for (const f of list) { const k = f.name.toLowerCase() + '|' + money(f.price); const e = m.get(k); if (e) e.n++; else m.set(k, { ...f, n: 1 }); }
  return [...m.values()];
};
const names = list => distinct(list).slice(0, 5).map(f => `${f.name} (${f.part}, ${money(f.price)})${f.n > 1 ? ' ×' + f.n : ''}`).join('; ');

export default {
  id: 'parts-not-products',
  async run({ env, q, live, probe, at = new Date() }) {
    const words = wordsOf(q);
    let res = null;
    try { res = live ? await live('/search?q=' + encodeURIComponent(q)) : null; } catch { res = null; }
    if (!res || !Array.isArray(res.products)) return { ok: false, error: `The live search didn’t answer for “${q}”, so the lab couldn’t check it for spare parts.` };
    const all = res.products.filter(p => p && p.name);
    const notMoved = all.filter(p => !p.accessory);
    const flagged = notMoved.map(p => ({ name: String(p.name).slice(0, 120), shop: p.shop, price: Number(p.price) || 0, src: p.src, part: partOf(p.name, words) })).filter(p => p.part);
    const topChanges = !!(notMoved[0] && partOf(notMoved[0].name, words));
    // The probe: one part-prone search against Vefra Direct only (Vefra's own database, no outside calls).
    const qq = String(q || '').toLowerCase().trim();
    const tryProbe = async pq => {
      if (!pq || pq === qq) return null;
      try {
        const r = await own.run({ env, q: pq });
        if (!r.ok) return null;
        const items = r.items || [], pw = wordsOf(pq);
        const pf = items.map(i => ({ name: String(i.name).slice(0, 120), price: Number(i.total) || 0, part: partOf(i.name, pw) })).filter(i => i.part);
        return { q: pq, checked: items.length, flagged: pf.length, distinct: distinct(pf).length, names: names(pf) };
      } catch { return null; } // a probe failing must never fail the trial itself
    };
    let p;
    if (probe !== undefined) p = await tryProbe(probe);
    else {
      const h = at.getUTCHours() % PROBES.length;
      p = await tryProbe(PROBES[h]);
      if (!p || !p.checked) p = (await tryProbe(PROBES[(h + 1) % PROBES.length])) || p; // one fallback when the hour's probe found nothing
    }
    const probeLine = !p ? '' : !p.checked ? ` Probe "${p.q}": no Vefra Direct results.`
      : ` Probe "${p.q}" (Vefra Direct): ${p.flagged} of ${p.checked} read as spare parts${p.distinct < p.flagged ? ` (${p.distinct} different products; the rest are the same listing repeated)` : ''}${p.flagged ? `: ${p.names}` : ''}.`;
    return {
      ok: true, flagged,
      summary: { found: flagged.length, results: all.length, alreadyMovedDown: all.length - notMoved.length, checked: notMoved.length,
        flagged: flagged.length, distinct: distinct(flagged).length, topChanges, flaggedNames: names(flagged),
        probe: p ? p.q : null, probeChecked: p ? p.checked : 0, probeFlagged: p ? p.flagged : 0, probeDistinct: p ? p.distinct || 0 : 0, probeNames: p ? p.names : '' },
      verdict: (!all.length ? 'The live search found nothing for this search, so there was nothing to check.'
        : !flagged.length ? `Of ${all.length} live results (${all.length - notMoved.length} already moved down as accessories), none read as a spare part for the thing; nothing would change.`
        : `${flagged.length} of ${notMoved.length} live results the engine shows as the real thing read as spare parts or accessories${topChanges ? ', including the first one' : ''}: ${flagged.slice(0, 3).map(f => `"${f.name}" (${f.part})`).join(', ')}. They would move below the real things. Check these names: if any is the real thing, the rule is too strict.`) + probeLine,
    };
  },
};
