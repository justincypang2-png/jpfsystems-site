// Small helpers shared by the lab's experiments. Kept separate from the live engine on purpose: an experiment can change these
// without any risk to the live search. When an experiment is approved and published, its code is moved into api/worker.js with tests.

export const londonDate = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d); // 2026-12-05
export const r2 = n => Math.round(n * 100) / 100;
export const wordsOf = q => String(q || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2);
// A word counts only where a word in the name starts with it, as in the live search since 01:34 on 18 Dec (8ec4203): plain
// includes() let "hot" hide inside "Photos" and "watch" inside "Swatch", so the 22:18 "hot water bottle" live check on 17 Dec
// listed Epson "Ink bottle … Photos 70ml" refills. "bottles" still matches "bottle". wordsOf() leaves only letters and digits,
// so the words are safe inside a regular expression.
export const hasWords = (name, words) => { const n = String(name || '').toLowerCase(); return words.every(w => new RegExp('(^|[^\\p{L}\\p{N}])' + w, 'u').test(n)); };
export const cleanText = (v, max) => String(v ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
// Accessories and spare parts (a case or a rack for the thing, not the thing): the live engine's words plus spare-part words found in the
// lab's first real trial (5 Dec: the cheapest "air fryers" from China were rubber feet and racks). A word counts unless it was searched for.
// 13 Dec: JP's live "laptop" search returned laptop backpacks, a riser and a lock among the results, so the carrier words the
// list was missing are added here and in the live engine's copy: backpack, rucksack, riser, lock, pouch, satchel, docking.
// 14 Dec overnight sweep ("tv", once two-letter searches work): "ProperAV Flat TV Wall Bracket" (£9.99), "Mixx StreamPort TV
// Audio Transmitter" (£49.95) and "Philips Wireless Over-Ear TV Headphones" (£58.95) passed for a TV, and "FIFINE HD8 Studio
// Monitor Headphones" (£32.95) for a monitor — so bracket, transmitter and headphones are added here and in the live copy.
// 17 Dec overnight sweep: C13 mains cords passed for a kettle ("Origin Storage C13 (Kettle) to UK Power Cord" £17.48), a "tv"
// search led with aerials and a signal amplifier, "Laptop Privacy Screen" filled 7 of the top 12 for "laptop", and
// "WESTCOAST ETCHING SERVICE -IPAD IPHONE IPOD" came first for "iphone" — cord, antenna, aerial, amplifier, privacy, service
// and the IEC connector names (iec, c13, c14, c15) join the list here and in the live engine's copy (spare was already here;
// it joins the live copy the same night). Not "plug": real chargers are titled "… Charger Plug" (amazon.test.mjs).
// 26 Dec sprint, from that day's hourly selfCheck trials: three "Mens PU Leather Belts … For Jeans Trousers" led the 22:17
// "jeans" results, "Laptop Keyboard Stickers" and "Laptop LCD Screen Adhesive Strips" passed for a laptop (12:17) and a
// "Silicone Milk Hose Cleaning Brush Tube" for a coffee machine (17:17) — belt, hose, stickers and strips join the list here
// and in the live copy (pad was already here; it joins the live copy the same night). Not "lcd" or "battery": real monitors
// are titled "… LCD Monitor" and real fairy lights "Battery Operated …".
// 27 Dec sprint: "Battery Charge Tool DC2017 Activation For iPhone 6 to 13 Watch 1 to 6 Android" (£29.00) led the 00:17
// "watch" trial's live results (also the "watch" probe's flag on 26 Dec at 04:17 and 17:17) — "activation" is a repair-bench
// word, never on the product itself, so it joins the list here and in the live copy. Not "tool" or "bulb": a "Dremel Rotary
// Tool" is the real thing for "dremel", and daffodil bulbs for "daffodil".
// Also 27 Dec: "Long Handle Water Bottle Cleaning Brush Silicone Bottle Brush with Straw Brush" (£5.87) passed for a water
// bottle in the 00:17 trial on 26 Dec — brush joins the list here and in the live copy. Word-boundary matching keeps
// "Brushed Chrome Desk Lamp" and "Brushless Combi Drill" as the real thing; a "makeup brush" search has the word.
// 27 Dec sprint, afternoon: cake toppers pass for the thing on them — the 12:18 "golf" probe flagged "PME Golf Cake Topper
// Set" (£9.00) and the 05:17 "football" probe "PME Football Match Cake Topper Set - 9 Piece Set" (£7.99) — so topper joins
// the list here and in the live copy. A mattress topper is likewise not a mattress; "cake topper" searched has the word.
// 27 Dec sprint, evening: the 17:55 live sweep listed "Memory Foam Lumbar Back Support Cushion Pillow for Office Chair
// Car Seat Black" (£11.86) 7th of 8 for "office chair" — so cushion and pillow join the list here and in the live copy.
// Searching "cushion", "pillow" or "memory foam pillow" has the word, so real cushions and pillows stay real.
// 30 Dec sprint: "Zebra RFD40. 1 Device Slot/0 Toaster Slots. Communication Cradle with" passed for a toaster in that
// evening's D1 sweep — a cradle is a holder a device sits in, never the thing itself, so cradle joins the list here and
// in the live copy. Searching "cradle" or "charging cradle" has the word.
// 30 Dec sprint, late: the 22:5x D1 sweep's "extension lead" check listed "ProperAV Extension Lead Clamp for Mobile Desk
// Workstation PB152" (£13.76) among real leads — a clamp grips the thing, it never is the thing — so clamp joins the list
// here and in the live copy. Searching "clamp" or "desk clamp" has the word, so real clamps stay.
// Same sweep: "monitor" keeps answering studio speakers — the 21:17 probe flagged "Gemini Sound SMX-3BT 100W Bluetooth
// Studio Monitor Speakers" (£67.00, Vefra Direct, second night running) and the feeds hold "Dynaudio LYD-5 Active
// Nearfield Monitor Speaker" (£364.97) — an audio "monitor" is a speaker, not the screen a shopper means, so speaker
// joins the list. Searching "speaker", "speakers" or "bluetooth speaker" has the word, so real speakers stay real.
// 31 Dec sprint (00:5x D1 sweep): "tv" led with "Savio RC-07 do TV Samsung remote control" (£34.07) — only the
// two-word phrase "remote control" joins (bare "remote" is spec wording on real cable testers, presentation remotes
// and Remote Desktop licences), typed either word keeps remotes real, and German accessory compounds ("Gembird TV
// Standfuß mit Rollen" £558.48, ONEFORALL's "TV Wandhalterung") match GERMAN_PART below as substrings, because German
// writes compounds as one word. Same rules as the live copy.
// 31 Dec sprint (05:17 "coffee machine" trial, lab_runs 3085): the live engine ranked "1PC Coffee Machine Modified
// Reusable Steam Nozzle For Breville 8 Series Coffee" (£8.27) as a real coffee machine — nozzle joins here and in the
// live copy (own-engine's GOES_WITH had it since 10 Dec; the merged-source lists never did). "with Diffuser Nozzle"
// is forgiven by the with-window, and searching "nozzle" types the word.
// "dongle" (1 Jan 2027 07:5x D1 sweep): "Hisense HT002A Smart TV dongle USB White" (£72.26) led "tv" above every
// real TV — the feed cuts its category to the leaf "Television", so the leaf rule read it as a TV. A dongle hangs
// off a thing, never is it; typing "dongle" keeps real dongles real. Same word joins the live copy (worker.js).
// "back support(s)" and "back rest(s)" (1 Jan 2027 19:5x sprint D1 sweep): "Fellowes 8026501 chair back support
// Black" (£40.19) and "Kensington SmartFit Conform Back Rest" (£73.26) passed as real chairs for "office chair" —
// no single word could join ("support" is spec wording, one-word "backrest" describes real chairs). All 8 feed names
// with either phrase ARE back supports; typing "back support" or "lumbar support" keeps them real. Same phrases in
// the live copy (worker.js).
const ACC =/\b(case|cases|cover|covers|belt|belts|hose|hoses|brush|brushes|cushion|cushions|pillow|pillows|topper|toppers|stickers|strips|activation|activations|cable|cables|lead|leads|charger|chargers|charging|remote controls?|controller|strap|screen protectors?|protector|skin|stand|mount|adapter|dongle|dongles|replacement|refill|sleeve|holder|bag|grip|dock|docking|cradle|cradles|tips|decal|sticker|compatible|back supports?|back rests?|feet|foot|rack|racks|liner|liners|paper|tray|trays|basket|baskets|mat|mats|pad|pads|lid|lids|knob|knobs|handle|handles|seal|gasket|filter|filters|spare|spares|part|parts|accessory|accessories|insert|inserts|backpack|backpacks|rucksack|rucksacks|riser|risers|lock|locks|pouch|pouches|satchel|satchels|sodimm|dimm|motherboard|motherboards|hinge|hinges|bezel|bezels|hub|hubs|bracket|brackets|transmitter|transmitters|headphone|headphones|ridecase|ridecases|folio|folios|atomiser|atomisers|atomizer|atomizers|cord|cords|antenna|antennas|aerial|aerials|amplifier|amplifiers|clamp|clamps|speaker|speakers|privacy|service|services|iec|c13|c14|c15|wire|wires|nozzle|nozzles|caddy|caddies|microphone|microphones)\b/g;
// caddy, microphone joined 31 Dec 2026 (02:5x D1 sweep): "CoreParts KIT384 laptop accessory Laptop HDD/SSD caddy"
// (£32.10) and "NATEC ASP Black Laptop microphone" (£30.97) passed as real laptops — things bought FOR a laptop.
// "wire" joined on 31 Dec 2026: the 01:5x overnight rank sweep for "foundation" put "250g Galvanised Steel Foundation
// Wire" (£4.99, Simon The Beekeeper) first, under real makeup foundations from £6.74. "Wire Shelving" and "Wire Whisk"
// stay real (descriptor before a searched word), and searching "wire" keeps wire products. Same as the live copy.
// "Stainless Steel Case" is how watchmakers describe the watch body, not a phone-style case: the 17 Dec sweep found the real
// "Apple Watch Series 9 … Graphite Stainless Steel Case" (£621.32) flagged as an accessory. Material + "case" doesn't count.
const CASE_OK = /\b(?:stainless steel|steel|aluminium|aluminum|titanium|ceramic|gold|silver|\d+ ?mm)[ -]case\b/g;
// A lead, a cable and a cord are the same thing by different names: the 23 Dec 19:18 "extension lead" trial dropped the real
// "SMJ 2m 4 Socket 13A plus 2x USB-A Ports Extension Cable Lead" (£9.99, Maplin) and "VonHaus Tower Extension Lead … 2M Cable"
// (£36.99, Direct Computers) for the word "cable", leaving surge protectors as most of the list. Searching any one of the three
// words counts as searching the others; "kettle" alone still filters a "Kettle Lead".
const CABLEISH = /^(leads?|cables?|cords?)$/;
// A belt sander (or grinder, or a belt-drive machine) is a tool whose name has "belt" in it, not a clothing accessory:
// "Makita 9911 Belt Sander" must stay a real sander (26 Dec, same sweep that added "belt" above). Same rule as the live copy.
const BELT_OK = /\bbelt[ -](?:sander|grinder|drive|driven)s?\b/g;
// "Clamp-On" says how a thing attaches, not what it is: the own engine's rank test keeps "Clamp-On Desk Lamp, White"
// a real desk lamp (its clamp finding, 28 Dec). Same exception in the live copy.
const CLAMP_OK = /\bclamp[ -]on\b/g;
// "Wireless charging" names a feature a product has, not a thing it charges: the 31 Dec 2026 00:1x D1 sweep found real
// power banks demoted for it ("eSTUFF ES641101 power bank Wireless charging Black" £38.20, "Apple MGPG4ZM/A power bank
// Wireless charging White" £113.28). Only the two-word phrase is forgiven: a wireless charging PAD or STAND still moves
// down, because pad/stand remain. Same exception in the live copy.
const FEATURE_OK = /\bwireless charging\b/g;

// A light bulb passing for something else: "Osram LED Filament 4.8w (40w) E27 Candle Bulb - Warm White" (£16.66) passed for a
// scented candle in the 02:17 trial on 26 Dec. The bare word "bulb" was dropped that night (daffodil bulbs are the real thing
// for "daffodil"), so only a name that also reads as a light bulb counts — led, filament, halogen, or a lamp cap code — and
// searching for bulbs, lights or lamps keeps them real. Same rule as the live copy.
const LIGHTBULB = /\b(?:led|filament|halogen|incandescent|dimmable|e14|e27|b22|gu10)\b[^]*\bbulbs?\b|\bbulbs?\b[^]*\b(?:e14|e27|b22|gu10)\b/;
const BULBISH = /^(?:bulbs?|lightbulbs?|lights?|lamps?|spotlights?)$/;
// A greeting card themed on the thing searched: "Alhamdulillah New Arrival Pram Card" (£4.00) topped the 12:18 "pram" trial's
// Vefra Direct results on 27 Dec 2026 (theme-not-item flagged it; topChanges was true). Bare "card" can't join ACC — the
// feeds are full of real cards ("Transcend SD Card SDXC", "Paxton Proximity 50 card pack") — so, like LIGHTBULB, a card only
// counts when the name also carries an occasion word, and searching for cards keeps them. Same rule as the live copy.
const GREETCARD = /\b(?:greetings?|birthday|anniversary|wedding|christening|congratulations|new arrival|new baby|thank you|get well|sympathy|valentines?)\b[^]*\bcards?\b|\bcards?\b[^]*\b(?:greetings?|birthday|anniversary|wedding|christening|congratulations|new arrival|new baby|thank you|get well|sympathy|valentines?)\b/;
const CARDISH = /^(?:cards?|postcards?)$/;
// A thing sold as fitting another is that thing's accessory or spare, never the thing itself: the 10:17 "lego" trial on
// 27 Dec 2026 listed "Power Functions All Parts Technic Motor Remote Receiver Battery Box Fit For Lego" (£5.64) among real
// sets, and the feeds hold "HP IDE HARD DRIVE disk Fit For HP Designjet T1100". The word boundary keeps "Slim Fit Formal
// Shirt" a real shirt ("for" runs straight into "formal"). Same rule as the live copy.
const FITFOR = /\bfits? for\b/;
// A battery sold for a thing is that thing's spare, never the thing itself: the 18:17 "ps5 dualsense controller" check
// on 28 Dec 2026 listed "New LIP1708 Battery For Sony PlayStation 5 PS5 DualSense Wireless Controller" (£14.34) and
// "2x Battery For Sony Playstation 5 PS5 DualSense Controller CFI-1015A CFI-ZCT1W" (£14.50) among real controllers.
// Bare "battery" stays off ACC (real fairy lights are "Battery Operated …", 26 Dec), so only "battery for" /
// "batteries for" / "battery pack for" counts; a bundle "with … batteries for …" is the real thing plus its batteries,
// and searching "battery" or "car battery" has the word, so real batteries stay real. Same rule as the live copy.
const BATTERYFOR = /\bbatter(?:y|ies)(?: pack)? for\b/, BATT_OK = /\bwith\b[^]{0,24}\bbatter(?:y|ies)\b/, BATTISH = /^batter(?:y|ies)$/;
// A battery named after the searched thing is its spare too: 9 of the top 12 feed matches for "watch" in the 29 Dec
// D1 sweep were "Renata Watch Battery 357 (SR44W)" and kin, with no "for" for BATTERYFOR to see. Only
// "<searched word> battery" counts — a watch battery for "watch" — and typing "watch battery" keeps them real,
// as does a bundle "with … battery". Same rule as the live copy.
const thingBatt = words => { const ws = (words || []).map(w => String(w).toLowerCase()).filter(w => /^[a-z0-9]+$/.test(w));
  return ws.length ? new RegExp('\\b(?:' + ws.join('|') + ') batter(?:y|ies)\\b') : null; };
// A count of pieces right before a model-numbered device is a trade lot of that device's parts, never the device:
// the 1 Jan 2027 07:5x D1 sweep left "eSTUFF 50 pcs. iPhone 15 Screen" (£184.93) first for "iphone", above real
// phones from £609.40, and the feeds hold "eSTUFF 50 pcs. iPhone 15 Pro Mx", cut before any part word — the lot
// shape itself has to catch it. Real multipacks write the count AFTER the thing ("LogiLink Modular Plug RJ45 …
// 50 pcs.", "Jabra Ear gels. 10 pcs"), so those stay real, and searching a protective word ("iphone screen")
// keeps the lots real. Same rule as the live copy.
const tradeLot = words => { const ws = (words || []).map(w => String(w).toLowerCase()).filter(w => /^[a-z0-9]+$/.test(w));
  return ws.length ? new RegExp('\\b\\d+ ?pcs\\b[^a-z0-9]+(?:' + ws.join('|') + ')\\b[^a-z0-9]+\\d') : null; };
// A support or training plan is a service for a thing, never the thing itself: the 29 Dec 2026 D1 sweep showed
// "foundation" answered only by enterprise service SKUs ("Opengear 5-YEAR FOUNDATION SUPPORT FOR" £331.45, "Zebra
// FOUNDATION COURSE 1 DAY" £468.35, "Zebra 1YR SW SUPPORT RNWL", "AudioCodes CHAMPS 24X7 SUPPORT CONTRACT"). Bare
// "support" can't join ACC (a real cable's name says "PD support", and a lumbar support is a product), so, like
// LIGHTBULB, support or course only counts when the name also carries a plan marker (a term of years or days, 24x7,
// 9x5, NBD, renewal, contract, on-site, training, certification) or says "support for", and searching for support
// or a course keeps them real. Same rule as the live copy.
// 30 Dec sprint, 21:5x sweep: "trainers" listed "Allied Telesis TRAIN THE TRAINER FOR CERTIFIED" (£1,820.72, twice)
// and "Educate Training Keytools Train the Trainer - Remote - single session" (£1,033.46) among the sleep-trainer
// clocks — no plan marker, and "trainer" sits before "for", so neither this rule nor forPart saw them. "Train the
// trainer" is a course by name, so the phrase alone now counts. Same rule as the live copy.
const SERVICEPLAN = /\b(?:train the trainer|supports? for|(?:support|courses?)\b[^]*\b(?:contracts?|renewals?|rnwl|on-?site|24x7|9x5|nbd|training|certification|\d+ ?-? ?(?:y|yr|yrs|year|years|day|days)\b)|(?:contracts?|renewals?|rnwl|on-?site|24x7|9x5|nbd|training|certification|\d+ ?-? ?(?:y|yr|yrs|year|years|day|days))\b[^]*\b(?:support|courses?))\b/;
const SERVICEISH = /^(?:supports?|courses?)$/;
// A searched word that the name only says with "-ing" on the end names the activity or a thing used for it, never the
// thing itself: porter (and the live prefix match) let "painting" and "dressing" answer the searched word, so the
// 30 Dec 2026 late D1 sweep showed "dress" answered ONLY by sterile wound dressings ("HypaCover Adhesive Dressing.
// Large 10cm" £11.89 — all 6 feed matches) and "paint" listing Sihl "Clara Painting Rolled canvas" (£57.61–£92.02,
// 4 of the top 7) among real paints. An ironing board and a bedding set pass the same way for "iron" and "bed".
// Typing the -ing word ("wound dressing", "painting") keeps them real, and a name that also says the word itself
// stays real. Same rule as the live copy.
const stemES = w => w.replace(/(ss|sh|ch|x|z)es$/, '$1').replace(/([^s])s$/, '$1');
const ingOnly = (n, words) => words.some(w => { const s = stemES(w);
  return s.length > 2 && !/ing$/.test(s)
    && new RegExp('\\b' + s + 'ings?\\b').test(n)
    && !new RegExp('\\b' + s + '(?:e?s)?\\b').test(n); });
// A thing whose name only mentions a searched word just after "for" (at most four words between), and never before it,
// is made FOR the thing, not the thing: the 30 Dec sweep found "Bosch X440 Best for Wood and Paint" (jigsaw
// blades, £31.21–£31.70, 3 rows) among real paints. The 31 Dec 01:4x overnight rank sweep for "watch" found a two-word
// window too narrow: "Rear Housing For Series 4 Apple Watch 44MM GPS Cellular LTE A2008" (£78, FoneFunShop) and
// "iBus S2 Tool For MFC Dongle Flash Apple Watch S2 & S3" (£143) passed for watches, with three and four words between
// "for" and "watch". The own engine has run this rule since 12 Dec 2026 ("Smeg KLF03
// Spout Mesh Grill Filter for KLF03 Kettle", own-engine.js partFor); a name that says the word before "for"
// ("Smeg Mini Kettle for travel", "Perfume Gift Set for Him") stays real. Same rule as the live copy.
const forPart = (n, words) => {
  // "gift" and "set" name a bundle, not the thing in it (1 Jan 2027 02:5x D1 sweep): "Barbour Fragrance for Her Trio
  // Gift Set" was demoted for "perfume gift set" because "gift" sat after "for". Same rule as the live copy.
  const key = words.filter(w => !/^(for|the|and|with|gift|sets?)$/.test(w));
  const f = key.length ? n.search(/\bfor\b/) : -1;
  if (f < 0) return false;
  const word = w => stemES(w) + '(?:e?s)?';
  return !key.some(w => new RegExp('\\b' + word(w) + '\\b').test(n.slice(0, f)))
    && key.some(w => new RegExp('^for\\s+(?:\\S+\\s+){0,4}' + word(w) + '\\b').test(n.slice(f)));
};
// An accessory word only counts when it names what the product IS (31 Dec 2026, 00:1x D1 over-demotion sweep; the
// live copy's isPart carries the full evidence): a word right before a searched word describes the searched thing
// ("USB-C Charging Cable" for "usb c cable", "Sleeve case" for "phone case"), and a word just after "with" is
// something the product comes with ("Power Bank with Retractable Cable", "Speaker with Phone Stand" — the same
// 28-character window as BATT_OK's "with … batteries"). "Kettle Leads" and "Laptop Backpack" stay down: there the
// accessory word is the product, sitting after the searched word or before the "with". A STATUS word (replacement,
// spare, compatible, refill) says the product's relation to another product, never what kind of thing it is, so it is
// never forgiven: "… Replacement Game Card Slot" stays down for "nintendo switch game" (acc-sweep-30dec-2300.test.mjs).
// Two 31 Dec 2026 changes (02:5x D1 sweep, same as the live copy):
// 1) "accessory" joined the STATUS words: "CoreParts KIT384 laptop accessory Laptop HDD/SSD caddy" (£32.10) passed as
//    a real laptop because "accessory" sat right before the searched "Laptop" and was forgiven — but a shop that
//    writes "accessory" has said what the product is.
// 2) "refill(s)" IS forgiven when the word just before it was searched, and "compatible" when the words before it,
//    skipping refill/cartridge words, reach a searched word: every InkLab "printer ink refill Compatible" row
//    (£12.06–£12.59), which IS printer ink, sat demoted for "printer ink" while a £1,456.76 label printer ranked
//    first. A refill of ink is ink; "replacement" and "spare" stay unforgiven (a kettle's replacement lid is a part),
//    and searching "printer" alone still demotes the refills ("ink" was not searched).
const STATUS_WORD = /^(?:replacement|spares?|compatible|refills?|accessor(?:y|ies))$/;
const REFILLISH = /^(?:refills?|cartridges?)$/;
const accWord = (name, words) => {
  // A phrase match ("remote control") is forgiven when ANY of its words was typed ("tv remote", "remote control car"),
  // and is the product's whole name, never a descriptor of the word after it: "Sony RMF-TX200E remote control TV
  // Press buttons" is the TV's remote, not a "remote-control TV" (31 Dec, same as the live copy).
  const searched = w => w.split(' ').some(part => words.some(q => q === part || q + 's' === part || q === part + 's' || (CABLEISH.test(part) && CABLEISH.test(q))));
  const s = String(name || '').toLowerCase().replace(CASE_OK, '').replace(BELT_OK, '').replace(CLAMP_OK, '').replace(FEATURE_OK, '');
  const withs = [...s.matchAll(/\bwith\b/g)].map(m => m.index);
  // "&" right after a searched word joins what the product COMES WITH, same shape as "with" (1 Jan 2027, 09:5x D1
  // sweep): "TP-Link Robot Vacuum Cleaner & Auto-Empty Dock" (£256.39) demoted under "dock". Only an "&" whose
  // previous word was searched counts, and a STATUS word is never forgiven. Same rule as the live copy.
  const ands = [...s.matchAll(/&/g)].map(m => m.index)
    .filter(i => { const w = (s.slice(0, i).match(/([a-z0-9]+)[^a-z0-9]*$/) || [])[1]; return !!w && searched(w); });
  const prevSearched = at => { let head = s.slice(0, at);
    for (;;) { const m2 = head.match(/([a-z0-9]+)[^a-z0-9]*$/); if (!m2) return false;
      if (searched(m2[1])) return true; if (!REFILLISH.test(m2[1])) return false; head = head.slice(0, m2.index); } };
  return [...s.matchAll(ACC)].some(m => {
    if (searched(m[0])) return false;
    if (/^(?:refills?|compatible)$/.test(m[0]) && prevSearched(m.index)) return false;
    const next = (s.slice(m.index + m[0].length).match(/^[^a-z0-9]+([a-z0-9]+)/) || [])[1];
    if (next && searched(next) && !STATUS_WORD.test(m[0]) && !m[0].includes(' ')) return false;
    return !withs.some(i => i < m.index && m.index - i <= 28)
      && !ands.some(i => i < m.index && m.index - i <= 28 && !STATUS_WORD.test(m[0]));
  });
};
// A name that says a searched word with two different model numbers fits both, so it is the thing's accessory, never
// the thing itself (31 Dec 2026, 03:5x D1 sweep): "dbramante1928 Greenland - iPhone 18 Pro/iPhone 17 Pro - Clear"
// (£39.25) ranked FIRST for "iphone" — a case whose name never says "case" — with 7 of the top 8 the same shape, above
// every real phone. A real product is one model ("Apple iPhone 15 256GB Pink (Renewed)" says iPhone once). Two-letter
// words (tv) stay out: a real "55 TV / 65 TV" size range must not match. Same rule as the live copy.
// Every content word must fit two models, or the shopper named the accessory itself: "iphone screen protector" keeps
// the protector real, while "iphone" and "iphone 15" (a digit is not a content word) still demote it.
const multiFit = (name, words) => { const s = String(name || '').toLowerCase();
  const key = words.filter(w => w.length >= 3 && !/^\d+$/.test(w));
  return key.length > 0 && key.every(w => {
    const nums = [...s.matchAll(new RegExp('\\b' + stemES(w) + '(?:e?s)?\\b[^a-z0-9]+(\\d+[a-z]*)', 'g'))].map(m => m[1]);
    return nums.length > 1 && new Set(nums).size > 1; }); };
// The searched thing named with the same model code twice, once plain and once with a model word, is a thing made for
// both models, never the thing itself (31 Dec 2026, 07:5x D1 sweep): "Xiaomi Vacuum Cleaner G20 / G20 Max Fi" (£40.21)
// ranked FIRST for "vacuum cleaner" — its EAN 6941812791646 is Xiaomi's "Vacuum Cleaner G20 / G20 Max Filter Kit"
// (mi-home.lv and proshop.nl, read 31 Dec 2026); the feed cuts the name at "Fi". The WHOLE searched phrase must sit
// right before the twin code, so "…Filter Kit" searched as "vacuum cleaner filter kit" and "Charger for iPhone
// 15 / 15 Pro" searched as "iphone charger" stay real, as do "55 TV / 65 TV" size ranges (different codes).
// Same rule as the live copy.
const twinFit = (name, words) => { const s = String(name || '').toLowerCase();
  const key = words.filter(w => !/^\d+$/.test(w));
  if (!key.length || key.join('').length < 3) return false;
  const phrase = key.map(w => stemES(w) + '(?:e?s)?').join('[^a-z0-9]+');
  return new RegExp('\\b' + phrase + '\\b[^a-z0-9]+([a-z]{0,3}\\d+[a-z]*)\\s*/\\s*\\1[ -](?:pro|plus|max|mini|lite|ultra|xl|se)\\b').test(s); };
// A run of three or more codes sharing a letter prefix ("M1 M2 M3 M4 M5") is a fits-list, and one model base said
// twice with two different model words ("MacBook Pro & MacBook Air") fits both models — neither is ever the thing
// itself (1 Jan 2027, the 04:5x D1 sweep's noted leftover: three StarTech privacy screens, names cut before "Privacy",
// leaf bare "Peripherals", still passing for "laptop"). A searched word BEFORE the fit phrase says what the product
// is first and keeps it real ("Cable Tester RJ11. RJ12 & RJ45" lists its ports, not what it hangs off); an
// "A4 A5 A6" paper-size range is not a fits-list. Same two rules as the live copy.
const saidBefore = (head, words) => words.some(w => w.length > 1 && !/^\d+$/.test(w) && new RegExp('\\b' + stemES(w) + '(?:e?s)?\\b').test(head));
const fitRun = (name, words) => { const s = String(name || '').toLowerCase();
  const m = /\b([a-z]{1,3})\d+[a-z]*(?:[^a-z0-9]+\1\d+[a-z]*){2,}/.exec(s);
  if (!m || /^a\d(?:[^a-z0-9]+a\d)+$/.test(m[0])) return false;
  return !saidBefore(s.slice(0, m.index), words); };
const MODEL_WORD = '(pro|air|plus|max|mini|lite|ultra|xl|se)';
const pairFit = (name, words) => { const s = String(name || '').toLowerCase();
  const m = new RegExp('\\b([a-z]{3,}[0-9]*) ' + MODEL_WORD + '\\b[^a-z0-9]+\\1 (?!\\2\\b)' + MODEL_WORD + '\\b').exec(s);
  return !!m && !saidBefore(s.slice(0, m.index), words); };
// Zero of a thing is not the thing (31 Dec 2026, 03:5x D1 sweep): "Zebra RFD40/RFD90 1DEV SLOT/0 TOASTER RFID reader"
// (£142.50) ranked as a real toaster — "0 TOASTER" counts its toaster-style charging slots, i.e. it has none.
// "Size 0" clothing and version numbers stay real: a size is the thing in a size, and the 0 in "HDMI 2.0 SWITCH" is a version digit, not an absence (acc-sweep-31dec-tv.test.mjs read it in the same sweep). Same rule as the live copy.
const zeroOf = (name, words) => { const s = String(name || '').toLowerCase();
  return words.some(w => w.length > 2 && new RegExp('(?<!\\bsize )(?<!\\d[.,])\\b0 ' + stemES(w) + '(?:e?s)?\\b').test(s)); };
// A searched word written between a separator and a plain colour is the product's COLOUR, never the product
// (31 Dec 2026, 14:5x D1 sweep): "Fujifilm Instax mini LiPlay - Matcha Green VN EX D…" (£143.52, an instant camera)
// was the feeds' ONLY answer for "matcha" — "Matcha Green" is the camera's shade, written the way shops write colours
// after a dash ("… - Sage Green"). Only that whole shape counts: a spaced dash must sit right before the searched
// word and a base colour right after it (a comma is a list, not a colour position: real chargers say "… charger
// Headset, Smartphone Black …", the devices they charge plus the colour), so "Russell Hobbs Kettle White" and "Casio Watch Black" (the product, then
// its colour, no dash) stay real, as does "Kettle - White". A colour of tea or its servings is the drink, not a shade
// ("Teapigs - Matcha Green Tea" stays real), a name that also says the word outside the colour phrase stays real,
// and typing the colour ("matcha green") keeps colour-named items real. Same rule as the live copy.
const COLOUR_BASE = '(?:green|blue|black|white|grey|gray|red|pink|purple|yellow|orange|brown|silver|gold|beige)';
const colourNamed = (name, words) => { const s = String(name || '').toLowerCase();
  return !words.some(q => new RegExp('^' + COLOUR_BASE + '$').test(q)) && words.some(w => {
    if (w.length < 3 || /^\d+$/.test(w)) return false;
    const word = '\\b' + stemES(w) + '(?:e?s)?\\b';
    if (!new RegExp('[-–]\\s+' + word + '\\s+' + COLOUR_BASE + '\\b(?!\\s+(?:teas?|powders?|blends?|lattes?)\\b)').test(s)) return false;
    return [...s.matchAll(new RegExp(word, 'g'))].length === [...s.matchAll(new RegExp('[-–]\\s+' + word + '\\s+' + COLOUR_BASE + '\\b', 'g'))].length;
  }); };
// Text after the count "N pc(s)" is the feed's own descriptor column — a genre ("Clementoni Batman Jigsaw puzzle
// 1000 pc(s) Television/films"), a colour ("KMP H11 ink cartridge 1 pc(s) Black") — never the thing, which every such
// row names BEFORE the count (1 Jan 2027, 10:5x D1 sweep: that sweep ranked the three Clementoni jigsaws as the
// feeds' top 3 for "tv", "television" matching only in the genre tail; all 649 "pc(s)" rows read, every tail a
// descriptor). A name whose every searched-word match sits after the count is the tail's subject, never the searched
// thing. A searched word before the count keeps the row real ("black ink" keeps the KMP cartridge, "paw patrol" its
// jigsaw). Same rule as the live copy.
const tailOnly = (name, words) => { const s = String(name || '').toLowerCase();
  const m = /\b\d+ ?pc\(s\)(?=\s+\S)/.exec(s); if (!m) return false;
  const head = s.slice(0, m.index + m[0].length);
  const word = w => new RegExp('\\b' + stemES(w) + '(?:e?s)?\\b');
  const hit = words.filter(w => word(w).test(s));
  return hit.length > 0 && hit.every(w => !word(w).test(head)); };
// Case and screen-protector makers whose product names never say what the product is (31 Dec 2026, 03:5x D1 sweep):
// with multiFit in place the "iphone" top 4 were still "Noname SCREENOR EMPERED iPHONE 15" (£19.39, a tempered-glass
// protector whose name arrives garbled), "Apple Otterbox Iphone 16 MagSafe" (£27.97), "DSLOWN APPLE IPHONE SE 2020
// TEMPEREDGLASS" (£15.29) and "Krusell Broby Cover iPhone 11 Olive" (£19.03 — "Cover" was forgiven by the "iPhone"
// after it), all above the first real phone (£147.10). Like GERMAN_PART, only brands read in the feeds join — never a
// guess — and every feed row of these brands is a case, cover or protector. Searching the brand, or any
// protective-gear word (shopping FOR a case keeps cases real), skips the rule. Same rule as the live copy.
const CASEMAKER = /\b(?:otterbox|dbramante1928|krusell|burga|panzerglass|screenor|dslown|xquisite|crong|zagg)\b/;
const PROTECTIVEISH = /^(?:cases?|covers?|protectors?|screens?|glass|folios?|skins?|temperedglass)$/;
const caseMaker = (name, words) => CASEMAKER.test(String(name || '').toLowerCase()) && !words.some(q => CASEMAKER.test(q)) && !words.some(q => PROTECTIVEISH.test(q));
// German accessory compounds, matched as substrings because German writes compounds as one word ("Multifunktionsstandfuß",
// "Wandhalterung") so \bstand\b never fires. Only stems read in the feeds join — never a guess at a dictionary.
const GERMAN_PART = /standfu(?:ss|ß)|halterung/;
export const isAccessory = (name, words) => accWord(name, words)
  || (GERMAN_PART.test(String(name || '').toLowerCase()) && !words.some(q => GERMAN_PART.test(q)))
  || (LIGHTBULB.test(String(name || '').toLowerCase()) && !words.some(q => BULBISH.test(q)))
  || (GREETCARD.test(String(name || '').toLowerCase()) && !words.some(q => CARDISH.test(q)))
  || (BATTERYFOR.test(String(name || '').toLowerCase()) && !BATT_OK.test(String(name || '').toLowerCase()) && !words.some(q => BATTISH.test(q)))
  || (() => { const tb = thingBatt(words); return tb && tb.test(String(name || '').toLowerCase()) && !BATT_OK.test(String(name || '').toLowerCase()) && !words.some(q => BATTISH.test(q)); })()
  || (() => { const tl = tradeLot(words); return tl && tl.test(String(name || '').toLowerCase()) && !words.some(q => PROTECTIVEISH.test(q)); })()
  || (SERVICEPLAN.test(String(name || '').toLowerCase()) && !words.some(q => SERVICEISH.test(q)))
  || FITFOR.test(String(name || '').toLowerCase())
  || ingOnly(String(name || '').toLowerCase(), words)
  || forPart(String(name || '').toLowerCase(), words)
  || multiFit(name, words)
  || twinFit(name, words)
  || fitRun(name, words)
  || pairFit(name, words)
  || zeroOf(name, words)
  || colourNamed(name, words)
  || tailOnly(name, words)
  || caseMaker(name, words);
// Waits at most ms for a slow call; gives back null (and calls onLate) instead of making the shopper wait.
export const withTimeout = (p, ms, onLate) => {
  let t;
  const late = new Promise(res => { t = setTimeout(() => { if (onLate) onLate(); res(null); }, ms); });
  return Promise.race([Promise.resolve(p).catch(() => null), late]).finally(() => clearTimeout(t));
};
export const httpsUrl = u => (/^https:\/\/[^\s"'<>]+$/.test(String(u || '')) ? String(u) : '');

// UK import costs on top of the price and postage (same rule as the live engine): eBay adds VAT at checkout up to £135;
// above that the buyer pays 20% VAT on item and postage plus a courier clearance fee of about £12 on arrival.
export function importEstimate(price, ship) { return price <= 135 ? 0 : r2(0.2 * (price + (ship || 0)) + 12); }

// ---------- eBay (Browse API, the same official keys as the live engine) ----------
let TOKEN = null, EXP = 0;
export async function ebayToken(env) {
  if (TOKEN && Date.now() < EXP) return TOKEN;
  const r = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + btoa(env.EBAY_CLIENT_ID + ':' + env.EBAY_CLIENT_SECRET) },
    body: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope'),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('eBay sign-in failed');
  TOKEN = j.access_token; EXP = Date.now() + ((j.expires_in || 7200) - 120) * 1000;
  return TOKEN;
}
// One search on eBay UK. Returns { ok, status, items, warning } and never throws, so one failed country doesn't stop the others.
export async function ebaySearch(env, q, filter, area, limit = 50) {
  try {
    const token = await ebayToken(env);
    const ctx = 'contextualLocation=' + encodeURIComponent('country=GB,zip=' + (area || 'SE1'));
    const r = await fetch(`https://api.ebay.com/buy/browse/v1/item_summary/search?limit=${limit}&q=${encodeURIComponent(q)}&filter=${encodeURIComponent(filter)}`, {
      headers: { Authorization: 'Bearer ' + token, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB', 'X-EBAY-C-ENDUSERCTX': ctx },
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, status: r.status, items: [], warning: cleanText((j.errors || [])[0]?.message || 'eBay answered ' + r.status, 160) };
    return { ok: true, status: r.status, items: j.itemSummaries || [], warning: cleanText((j.warnings || [])[0]?.message || '', 160) };
  } catch (e) { return { ok: false, status: 0, items: [], warning: cleanText(e.message, 160) }; }
}
// One eBay UK lookup by barcode (the Browse API's gtin parameter, the same official keys as the live engine): listings
// whose seller filed them under exactly this GTIN. New, fixed-price, GB-located, GBP only — a barcode group claims "the
// same product", so a used or abroad listing is a different offer and never joins. Never throws.
// timeoutMs (optional, added 28 Dec): give up on a slow answer, so one stuck eBay call can't run a trial past the lab's
// 20 s limit (the 02:17 "bluetooth speaker" grouping trial on 28 Dec was stopped at 20 s and saved nothing at all).
export async function ebayGtinSearch(env, gtin, limit = 10, { timeoutMs = 0 } = {}) {
  const ac = timeoutMs > 0 ? new AbortController() : null, tid = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
  try {
    const token = await ebayToken(env);
    const filter = 'buyingOptions:{FIXED_PRICE},itemLocationCountry:GB,priceCurrency:GBP,conditions:{NEW}';
    // The contextual location header, as every live eBay call sends (worker.js). Without it the Browse API often returns
    // shippingOptions with no shippingCost, and a listing without a stated postage price is dropped by ebayOffer — the
    // likely reason every grouping trial through 26 Dec 20:17 ("office chair", 3 barcodes asked) counted ebayOffers: 0.
    const ctx = 'contextualLocation=' + encodeURIComponent('country=GB,zip=SE1');
    const r = await fetch(`https://api.ebay.com/buy/browse/v1/item_summary/search?limit=${limit}&gtin=${encodeURIComponent(gtin)}&filter=${encodeURIComponent(filter)}`, {
      headers: { Authorization: 'Bearer ' + token, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB', 'X-EBAY-C-ENDUSERCTX': ctx },
      ...(ac ? { signal: ac.signal } : {}),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, status: r.status, items: [], warning: cleanText((j.errors || [])[0]?.message || 'eBay answered ' + r.status, 160) };
    return { ok: true, status: r.status, items: j.itemSummaries || [], warning: cleanText((j.warnings || [])[0]?.message || '', 160) };
  } catch (e) {
    if (ac && ac.signal.aborted) return { ok: false, status: 0, items: [], timedOut: true, warning: `eBay gave no answer within ${Math.round(timeoutMs / 100) / 10} s` };
    return { ok: false, status: 0, items: [], warning: cleanText(e.message, 160) };
  } finally { if (tid) clearTimeout(tid); }
}
// An eBay listing as an offer to a UK buyer: price, cheapest postage to the postcode, import costs, total and arrival estimate.
// Listings in another currency or without a postage price are left out (we can't say what they cost all-in).
export function ebayOffer(it) {
  const from = String(it.itemLocation?.country || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(from) || (it.price?.currency && it.price.currency !== 'GBP')) return null;
  const so = (it.shippingOptions || []).filter(o => o.shippingCost).sort((a, b) => Number(a.shippingCost.value) - Number(b.shippingCost.value))[0];
  const price = Number(it.price?.value);
  if (!so || !(price > 0)) return null;
  const ship = Number(so.shippingCost.value), imp = from === 'GB' ? 0 : importEstimate(price, ship);
  const url = httpsUrl(it.itemAffiliateWebUrl || it.itemWebUrl);
  if (!url) return null;
  return { name: cleanText(it.title, 160), from, price: r2(price), ship: r2(ship), importEst: imp, total: r2(price + ship + imp),
    arrive: so.maxEstimatedDeliveryDate ? londonDate(new Date(so.maxEstimatedDeliveryDate)) : null, url };
}
