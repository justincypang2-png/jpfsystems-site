// Look-alikes are not the thing: an electric heat pad is not a hot water bottle, a cold-and-flu combo is not plain paracetamol.
// Moved here from the Sandbox experiment api/lab/experiments/variant-not-item.js on 26 Dec 2026, when JP approved it in HQ
// (10:30 UTC): 131+ hourly trials from 17 to 22 Dec all worked, and the care check of 6 Dec had found 5 of the top 8 "hot water
// bottle" results were heat pads. The live search (isAcc in api/worker.js) now moves these results below the real things, like
// cases and cables; nothing is removed. The Sandbox experiment imports the same rules from here, so both always agree.
// The dated notes below record why each rule exists (trial times are from the Sandbox).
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
// Words that say the shopper means sound gear, not a screen (rule g). "baby" is not needed: a baby monitor's name
// never runs "monitor" straight into "speaker", so rule (g)'s adjacent match leaves it alone either way.
const AUDIO = '(speakers?|studio|wedge|stage|drum|dj|pa|audio|sound)';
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
  // (d3) 1 Jan 2027 (15:5x live sweep): the reverse of (d). The live "water bottle" search was answered FIRST by "Aroma
  // Home Hot Water Bottle" (Coes, £14.99), with "Aroma Home Long Hot Water Bottle" and "Highland Cow Long Hot Water
  // Bottle" (both £24.99) 6th and 7th — a hot water bottle keeps a bed warm, and someone typing "water bottle" wants
  // something to drink from. When the search says "water bottle" without "hot", a name that says "hot water bottle"
  // (hyphen and run-together spellings allowed, as in (d)) is the other thing. Typing "hot" anywhere keeps them real,
  // so "hot water bottle" searches are untouched. Moves down, never out, like every rule here.
  if (has(q, 'water bottles?') && !searched('hot') && has(n, 'hot[\\s-]?water[\\s-]+bottles?')) return 'other thing';
  // (e) 22 Dec (03:40): a word with two meanings. The 03:17 "trainers" trial's Vefra Direct results included "Fitness Mad Safety
  // Resistance Trainer Medium - Blue" (an exercise band, £1.00 off at Central Sports), which the price-history check then badged as
  // a price drop: someone searching "trainers" wants shoes. So for a "trainers" search, a name that calls itself a resistance,
  // pedal, grip, potty or similar trainer, and never says shoe, footwear or sneaker, is reported as "other thing". Only when the
  // shopper did not type that kind themselves ("resistance trainer" is left alone). Moves down, never out.
  if (has(q, 'trainers?') && !searched(TRAINER_DEVICE) && !has(n, SHOE)) {
    if (new RegExp(B + TRAINER_DEVICE + '[\\s-]+trainers?' + E, 'u').test(n)) return 'other thing';
  }
  // (g) 29 Dec (10:50 sprint): "monitor" has two meanings, like "trainers" in (e). The 08:17 "monitor" probe on 29 Dec
  // flagged "Gemini Sound SMX-3BT 100W Bluetooth Studio Monitor Speakers" (£67.00) sitting unmoved among displays (first
  // seen by the 21:17 probe on 23 Dec), and the 21:35 R&D check that night found 15 tracked names saying "monitor
  // speaker(s)" — every one sound gear ("JBL 305P MKIII 5\" Powered Studio Monitor Speaker", "Wharfedale Pro WDG-12 …
  // Wedge Monitor Speaker", "Carlsbro EDA50B Wedge Drum Monitor Speaker") and none a speaker for a computer screen.
  // So for a "monitor" search with no audio word typed, a name that runs "monitor" straight into "speaker" is sound
  // gear, not a display. Searching "studio monitor", "monitor speakers" or anything with an audio word keeps them the
  // real thing. Moves down, never out.
  if (has(q, 'monitors?') && !searched(AUDIO) && has(n, 'monitors?[\\s-]+speakers?')) return 'studio speaker';
  // (f) 24 Dec (00:40): made for an animal. The 00:17 trial searched "face moisturiser"; Vefra Direct also holds "Keratex Hoof
  // Moisturiser", "Lincoln Intensive Hoof Moisturiser" and 2 more hoof creams, which a plain "moisturiser" search would show
  // beside face creams. Run over the 7,200 Vefra Direct names that mention an animal: 81 of 127 "shampoo" names are dog or horse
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

