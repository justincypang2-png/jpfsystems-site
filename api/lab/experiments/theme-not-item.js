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
// How: runs Vefra Direct's search (experiments/own-engine.js, unchanged) and reports which results the rule would leave out, with
// their names, so the hourly trials show whether it only catches merchandise. Reads only Vefra's own database; costs nothing.
// Tightened 14 Dec (04:00 R&D run) after checking the rule against real Vefra Direct names in tracked_products:
// - "print"/"prints" removed: in shop names it is nearly always a pattern ("Baby Blanket, Floral Bunny Print", "Hy Liza Dog
//   Print Waterproof Dog Coat", "Kids Sun Hat - Navy Leopard Print"), so it would have dropped real blankets, coats and hats.
// - the theme word must come after the LAST searched word, not the first: "House of Games Card Game" is a game and "Dog Print
//   Dog Coat" is a dog coat, because the searched word comes again after the theme word.
// - a theme word glued on with a hyphen is not a theme: "Hannspree HannsNote2 e-book reader" is a reader, not a book.
// Improved 14 Dec (05:35 R&D run): the hourly trials search everyday items ("slippers" 03:17, "gloves" 04:17) where merchandise
// almost never turns up, so they could not show whether the rule works. Each trial now also checks one "probe" search from PROBES,
// words that shops often print on other things (picked by the hour, so every probe comes round about twice a day). A one-off check
// that run of 1,000+ real Vefra Direct names for christmas, dinosaur, unicorn, football, dog and cat found the rule dropping the
// right things (dart shirts, cake toppers, snuggle blankets, Christmas cards) but also football socks and shirts for "football" and
// a dog jumper for "dog": arguably not the thing searched, but borderline, so the probes report them for JP to judge.
// Improved 14 Dec (07:35 R&D run): the 07:17 "cat" probe left out "Cat Reflective Collar Charm - Ninja" and "- Heart" (£4.00
// each). Those are charms for a cat's collar, so a cat owner searching "cat" may well want them. When a word naming something an
// animal wears or uses (collar, harness, lead, bowl, bed...) sits between the searched word and the theme word, the theme word is
// a part *for* that thing, not merchandise, so the name stays. "Cat Face Socks-Kids" (also left out at 07:17) is still left out.
// Improved 14 Dec (09:35 R&D run): a check of the rule against 3,000 real Vefra Direct names found it would leave out 263 of
// 1,583 "baby" products: baby blankets, baby socks, high-contrast baby books, a Stokke baby set cushion. "Baby" says who a thing
// is for, not what it is, so a "baby" search wants exactly those. When every searched word is a who-it's-for word (baby, kids,
// toddler...), the rule now keeps everything. "Baby monitor" still drops a "Baby Monitor Tee", as "monitor" is the thing.
// The same check found parts the rule took for merchandise: "E-Bike Speed Sensor Magnet", "Universal Bike Wheel Magnet" (a
// magnet for the wheel's speed sensor) and "Tea Infuser Mug". A sensor, wheel, infuser or seat word between them now means a
// part for that thing, like the collar words above.
// Improved 18 Dec (00:35 R&D run): the hourly probes repeat the same 12 words, so "tv" has left out the same Bullseye dart shirt
// at 00:18, 12:18 and 13:18 on 17 Dec and 00:17 on 18 Dec, which adds no new evidence. A check of the rule against 5,000+ real
// Vefra Direct names for 11 new theme-prone words found three kinds of wrong catch the probes never reached:
// - a golf tee is golf kit, not a T-shirt: "Golf Tee and Ball Holder with Carabiner Hook" was left out for "golf";
// - an SD card is a memory card: "Maplin Lightning Camera Download Adapter SD / MicroSD Card Reader" was left out for "camera";
// - riding kit and horse rugs are for the horse or rider: "Rhinegold Ladies Performance Horse Riding Socks" and 9 more riding
//   socks, and "HKM Hobby Horse Fly Rug Mesh Neck Blanket", were left out for "horse".
// Those three are now kept, and the probe list has 24 words (one per hour, each once a day) so new words keep being tried.
// Improved 18 Dec (18:35 R&D run): the 18:17 "reindeer" probe left out "Reindeer Plush Comforter Blanket" (£24.50). That is a
// baby comforter: a soft toy reindeer with a small blanket attached, so it IS a reindeer toy, not merchandise with the word on it.
// When "plush" or "comforter" sits between the searched word and the theme word, the thing is a soft toy and the name stays. A
// check of all real Vefra Direct names with plush or comforter beside a theme word found only 8, and this keeps just that one.
// Improved 23 Dec (23:35 R&D run): the 23:17 "christmas" probe left out "Blank Christmas Gift Card With Envelope" (£5.49),
// "Glick Christmas Sprigs Present Toppers" (£6.55) and "Christmas Scratch-Off Surprise Card" (£7.00). Like "baby", "christmas"
// says what a thing is for, not what it is: someone searching only "christmas" wants exactly the cards, toppers and decorations
// made for it, so the 14 Dec note calling Christmas cards a right catch was wrong for that search. When every searched word is
// an occasion word (christmas, birthday, easter, halloween...), the rule now keeps everything. "Christmas tree" and "reindeer"
// still drop a card, because "tree" and "reindeer" are the things.
// Improved 27 Dec (10:35 R&D run): the probes had repeated the same catches every day since 24 Dec (the dart shirt for "tv" at
// 00:17 on 25, 26 and 27 Dec; the cake topper for "football" at 05:17 each day), so they had stopped adding evidence. Running
// the rule over 6,000 real Vefra Direct names for 23 new theme-prone words found five kinds of wrong catch:
// - sport kit is the thing for that sport: "Gray Nicolls Matrix V2 Cricket Shirt", "Hrc+ Merino Wool Cycling Socks", "Ralph
//   Lauren Boys Striped Jersey Rugby Shirt" and "SuperTee Carter Rugby Kicking Tee" were left out for "cricket", "cycling" and
//   "rugby". When a searched word is a sport, shirts, tees, socks and jerseys now stay. Hoodies and sweatshirts still go, as
//   the 18 Dec "golf" check judged ("Guess Boys Bear Golf Club Hoodie").
// - a graphics card is not a greetings card: 9 "GIGABYTE ... GAMING OC ... Graphics Card" were left out for "gaming".
// - a moving magnet cartridge is a record-player part: 5 "Ortofon Concorde Music ... Moving Magnet Cartridge" for "music".
// - a theme word straight before a pet-gear word describes the gear: "Digby & Fox Cushion Web Lead" is a dog lead.
// - cuddly comforters are soft toys: "Cuddly Elephant Blanket 32cm" and "Jellycat Smudge Elephant Blanket" for "elephant".
// The probe list doubles to 48 words and rotates by day too, so each word comes round every other day with new ones between.
// Improved 27 Dec (19:36 R&D run): the 19:17 "penguin" probe left out "Original Penguin Blocked Performance Tennis T-Shirt"
// (£33.00). There the searched word is the maker's name, not a picture printed on the shirt, and a check of Vefra Direct's
// tracked brands found the same for "fox" (5 Fox Head tees from the brand Fox, which has 688 products), "unicorn" (Unicorn dart
// shirts; Unicorn is a darts brand with 249) and "horse" (a Just Horse Riders gift card). When the shop's own brand field
// contains a searched word, the name now stays. IzzyBee's "Fox Socks-Kids" and "Make a Shark Keyring Kit" are still left out,
// because IzzyBee's brand doesn't contain those words.
// Improved 1 Jan (03:35 R&D run): the 03:17 "slippers" trial on 1 Jan showed "Essie Nail Lacquer 6 Ballet Slippers 13.5ml"
// (Justmylook) among Vefra Direct's slippers, and the price-history trial even badged it. "Ballet Slippers" is the polish's
// colour name, not a pair of slippers. A read of 120 real nail polish, gel polish, lip gloss and eyeshadow names in
// tracked_products the same hour found shade names are everyday words all the time, before or after the product word:
// "Halo Mermaid Gel Polish 8ml" (a "mermaid" probe), "Essie Nail Lacquer 514 Birthday Girl", "Glitterbels Hazelnut Latte Gel
// Polish", "Essie Glass Nails Crystal Ball Nail Polish", "Essie Dancing Around The Xmas Tree ... Lip Gloss". So a name that is a
// shade product (nail polish/lacquer/varnish, gel polish, lipstick, lip gloss, eyeshadow, hair dye, emulsion paint) is now left
// out as a "shade" when nothing searched is a beauty or paint word. Kept: removers, base and top coats, brushes, lamps and sets
// or duos (the searched word may name what comes with it: "Salted Caramel Scented ... Nail Polish Remover"), and anything joined
// with "&"/"and"/"with" ("Eau De Parfum & Lipstick Gift Set" is a perfume set).
// Improved 1 Jan (10:35 R&D run): the rule assumed the searched word always names a physical thing, but a film, game or
// cartoon name does not. A read of real Vefra Direct names that hour found it would leave out exactly what a fan searches for:
// "Monnalisa Girls Disney Toy Story Best Friends T-Shirt" and two "Disney 101 Dalmations" tops for "disney" (brand Monnalisa,
// so the brand check does not save them), "Adidas Marvel Spider-Man Socks Kids" for "marvel" and "Childsplay ... Paw Patrol
// Bundle (Colouring Book, 2 Activity Packs)" for "paw patrol". Someone searching only "disney" or "paw patrol" wants the
// shirts, pyjamas, books and mugs, so a search naming one of the characters or franchises in FRANCHISE now keeps everything,
// like "christmas" does. Words that are also everyday things ("frozen", "stitch", "thomas", "lego") are left off the list on
// purpose, so "frozen peas" or a "lego" search are judged the normal way. "Brain Train Logic Puzzles" (the 09:17 "train" probe)
// stays left out for "train", rightly; a "brain train" search would still drop it, which no word-order rule can tell apart from
// "christmas tree card", so that one is noted, not forced. The "harry potter" and "star wars" probes (which franchise searches now
// keep whole anyway) are swapped for "disney" and "paw patrol", where the wrong catches were found.
// Publishing plan (only if JP approves in HQ): the same rule joins the live Vefra Direct filter (otherThing in own-engine.js).
import own from './own-engine.js';

export const THEME = /(?<![\p{L}\p{N}-])(t-?shirts?|shirts?|tees?|hoodies?|sweatshirts?|jumpers?|sweaters?|socks|pyjamas|pajamas|onesies?|costumes?|mugs?|posters?|keyrings?|keychains?|magnets?|cards?|ornaments?|baubles?|toppers?|badges?|books?|puzzles?|jigsaws?|cushions?|blankets?|bunting|banners?|wallpapers?|cufflinks|earrings?|necklaces?|pendants?|charms?)(?![\p{L}\p{N}])/gu;
const JOIN = /(?<![\p{L}\p{N}])(with|and|plus|including|inc|incl)(?![\p{L}\p{N}])|[&+]/u;
// Things an animal wears or uses: a theme word after one of these is an accessory for it ("Cat Reflective Collar Charm").
// Also parts of a thing (wheel, sensor, seat, infuser): "Bike Wheel Magnet" is a bike part, "Tea Infuser Mug" a tea tool.
const FOR_IT = /(?<![\p{L}\p{N}])(collars?|harness(?:es)?|leads?|leash(?:es)?|bowls?|beds?|crates?|kennels?|carriers?|litter|cages?|hutch(?:es)?|wheels?|sensors?|seats?|saddles?|infusers?|riding|rugs?)(?![\p{L}\p{N}])/u;
// Words that say who a thing is for, not what it is: a search made only of these keeps everything.
// A soft toy shaped like the searched thing ("Reindeer Plush Comforter Blanket"): the theme word after it is part of the toy.
const SOFT_TOY = /(?<![\p{L}\p{N}])(plush|plushies|plushie|comforters?|soft toys?)(?![\p{L}\p{N}])/u;
// A cuddly comforter is a soft toy wherever the word sits ("Cuddly Elephant Blanket 32cm", "Jellycat Smudge Elephant Blanket").
const CUDDLY = /(?<![\p{L}\p{N}])(cuddly|jellycat)(?![\p{L}\p{N}])/u;
// Sports: a shirt, tee, sock or jersey for a searched sport is kit for it ("Cricket Shirt", "Cycling Socks", "Rugby Kicking Tee").
const SPORT = /^(rugby|cricket|cycling|cycle|football|soccer|tennis|golf|running|hockey|netball|badminton|squash|skiing|ski|swimming|swim|yoga|gym|riding|equestrian|climbing|hiking|walking|boxing|basketball|baseball|darts|padel|pickleball|triathlon|athletics|bowls|bowling|fishing)$/;
const KIT = /^(t-?shirts?|shirts?|tees?|socks|jerseys?)$/;
const FOR_WHOM = /^(baby|babies|newborns?|infants?|toddlers?|kids?|child|children|premature|preemie|nursery)$/;
// Words that say which occasion a thing is for: a search made only of these (with who-it's-for words) keeps everything.
const OCCASION = /^(christmas|xmas|festive|birthday|easter|halloween|valentines?|valentine's|wedding|anniversary|diwali|eid|hanukkah|chanukah|thanksgiving|new-?year|mothers?|fathers?|day|gift|gifts|present|presents|secret|santa)$/;
// Products sold in named colours: the searched word in their name is the colour's name, not the thing ("Ballet Slippers" polish).
const SHADE = /(?<![\p{L}\p{N}])(nail (?:lacquer|polish|varnish|colou?r)|gel (?:polish|nail polish)|lipsticks?|lip ?gloss(?:es)?|lip liners?|eye ?shadows?|hair (?:dye|colou?r)|(?:matt|silk|vinyl|wall) emulsion|emulsion paint)(?![\p{L}\p{N}])/u;
// A shade product that comes with something else, or is a tool for one, is judged the normal way instead.
const SHADE_KEEP = /(?<![\p{L}\p{N}])(removers?|base coat|top coat|primers?|brush(?:es)?|lamps?|dryers?|sets?|duo|trio|packs?|kits?|bags?|palettes?|gift)(?![\p{L}\p{N}])|[&+]|(?<![\p{L}\p{N}])(and|with|plus)(?![\p{L}\p{N}])/u;
// Searches about beauty or paint themselves: the shade rule stays out of them ("essie ballet slippers", "red lipstick", "grey paint").
const BEAUTY = /^(nails?|polish|lacquer|varnish|gel|manicure|pedicure|lips?|lipsticks?|gloss|liner|eyes?|eyeshadows?|shadow|makeup|make-up|cosmetics?|beauty|shades?|colou?rs?|dye|hair|paint|paints|emulsion|matt|silk|essie|opi|halo|glitterbels|revlon|nyx|rimmel|maybelline|dulux|crown|shellac)$/;
// Films, games and cartoon characters: the name is a theme, so merchandise IS what the shopper wants ("disney", "paw patrol").
const FRANCHISE = /(?<![\p{L}\p{N}])(disney|pixar|marvel|avengers|spider-?man|spidey|batman|superman|harry potter|hogwarts|star wars|mandalorian|pokemon|pok\u00e9mon|pikachu|minecraft|fortnite|roblox|super mario|mario kart|peppa pig|paw patrol|bluey|hey duggee|gruffalo|paddington|peter rabbit|hello kitty|barbie|toy story|mickey mouse|minnie mouse|jurassic world|jurassic park|sonic the hedgehog|moomins?|miffy|snoopy|peanuts|sesame street|cocomelon|encanto|my little pony|transformers|teenage mutant ninja turtles|ninja turtles|hot wheels|wednesday addams|stranger things|lord of the rings|hobbit|doctor who|dr who)(?![\p{L}\p{N}])/u;
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const stem = w => w.replace(/-/g, '').replace(/(?:es|s)$/, '');

// Pure, so the rule can be tested on its own. Returns the theme word ("shirt") when the name is merchandise, otherwise null.
export function themeOf(name, words, brand) {
  const n = String(name || '').toLowerCase();
  const key = (words || []).map(w => String(w).toLowerCase()).filter(w => w.length > 1 && !/^(for|the|and|with)$/.test(w));
  if (!key.length || key.every(w => FOR_WHOM.test(w))) return null;
  // The searched word is the maker's own name ("Original Penguin", "Fox", "Unicorn" darts): the product is that brand's, not merchandise.
  const b = String(brand || '').toLowerCase();
  if (b && key.some(w => b.split(/[^\p{L}\p{N}]+/u).some(x => x && stem(x) === stem(w)))) return null;
  // Occasion-only searches ("christmas", "birthday", "secret santa gift") keep everything; at least one occasion word is needed,
  // and "mothers"/"day"/"gift" alone are not enough to count, so "day bag" or "gift wrap" are judged normally.
  if (key.some(w => /^(christmas|xmas|birthday|easter|halloween|valentines?|valentine's|wedding|anniversary|diwali|eid|hanukkah|chanukah|thanksgiving|santa)$/.test(w))
    && key.every(w => OCCASION.test(w) || FOR_WHOM.test(w))) return null;
  // A franchise search ("disney", "paw patrol", "harry potter mug"): the shirts, books and mugs are the things being looked for.
  if (FRANCHISE.test(key.join(' '))) return null;
  const searched = new Set(key.map(stem));
  let last = -1; // where the last mention of any searched word starts
  for (const w of key) {
    for (const m of n.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${esc(w)}(?:e?s)?(?![\\p{L}\\p{N}])`, 'gu'))) last = Math.max(last, m.index);
  }
  if (last < 0) return null;
  if (SHADE.test(n) && !SHADE_KEEP.test(n) && !key.some(w => BEAUTY.test(w) || SHADE.test(w))) return 'shade';
  for (const m of n.matchAll(THEME)) {
    if (m.index <= last || searched.has(stem(m[1]))) continue;
    if (JOIN.test(n.slice(last, m.index))) continue;
    if (FOR_IT.test(n.slice(last, m.index))) continue;
    if (SOFT_TOY.test(n.slice(last, m.index)) || CUDDLY.test(n)) continue;
    if (KIT.test(m[1]) && key.some(w => SPORT.test(w))) continue; // sport kit
    if (FOR_IT.test(n.slice(m.index + m[0].length).split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 4).join(' '))) continue; // "Cushion Web Lead"
    if (/^magnets?$/.test(m[1]) && /^\s*cartridges?(?![\p{L}\p{N}])/u.test(n.slice(m.index + m[0].length))) continue; // a moving magnet cartridge
    if (/^tees?$/.test(m[1]) && /(?<![\p{L}\p{N}])golf(?![\p{L}\p{N}])/u.test(n)) continue; // a golf tee
    if (/^cards?$/.test(m[1]) && /(?:^|[^\p{L}\p{N}])(?:sd|micro ?sd|sdhc|sdxc|cf|cfexpress|xqd|memory|sim|graphics|video|sound|network|capture|wi-?fi|expansion)[\s/-]*$/u.test(n.slice(0, m.index))) continue; // a memory card
    return m[1];
  }
  return null;
}

export const PROBES = ['tv', 'watch', 'christmas tree', 'dinosaur', 'unicorn', 'football', 'dog bed', 'cat', 'kettle', 'game', 'air fryer', 'mouse',
  'golf', 'horse', 'camera', 'rainbow', 'tennis', 'teddy', 'reindeer', 'penguin', 'coffee', 'bike', 'shark', 'christmas',
  'elephant', 'fox', 'flamingo', 'mermaid', 'tractor', 'rugby', 'cricket', 'pizza', 'space', 'train', 'bee', 'music',
  'gaming', 'cycling', 'disney', 'dragon', 'owl', 'sloth', 'llama', 'frog', 'guitar', 'paw patrol', 'fishing', 'panda'];
// Which probe a trial uses: by hour and by day, so the 48 words alternate days (each hour gets a different word tomorrow).
export function probeFor(d = new Date()) {
  return PROBES[(Math.floor(d.getTime() / 86400000) * 24 + d.getUTCHours()) % PROBES.length];
}
const wordsOf = q => String(q || '').toLowerCase().split(/[^\p{L}\p{N}-]+/u).filter(Boolean);

// Runs one search and splits its Vefra Direct results into kept and flagged.
async function check(env, q) {
  const res = await own.run({ env, q });
  if (!res.ok) return { res };
  const words = wordsOf(q);
  const items = res.items || [];
  const brands = await brandsOf(env, items.filter(i => themeOf(i.name, words)));
  const th = i => themeOf(i.name, words, brands.get(i.url));
  const flagged = items.map(i => ({ name: i.name, shop: i.shop, total: i.total, theme: th(i) })).filter(i => i.theme);
  const kept = items.filter(i => !th(i));
  return { res, items, flagged, kept, topChanges: !!(items[0] && th(items[0])) };
}

// Reads the shop's brand for the few names the rule would leave out (one small read, by shop index, only when something is flagged).
// A failed read keeps the old behaviour (no brand), so it can never break a trial.
export async function brandsOf(env, list) {
  const out = new Map();
  const ok = list.filter(i => i.url && i.shopId).slice(0, 50);
  if (!ok.length || !env || !env.DB) return out;
  try {
    const shops = [...new Set(ok.map(i => i.shopId))], urls = ok.map(i => i.url);
    const r = await env.DB.prepare(`SELECT url, brand FROM tracked_products WHERE shop IN (${shops.map(() => '?').join(',')}) AND url IN (${urls.map(() => '?').join(',')})`)
      .bind(...shops, ...urls).all();
    for (const row of r.results || []) if (row.brand) out.set(row.url, row.brand);
  } catch { /* keep going without brands */ }
  return out;
}

export default {
  id: 'theme-not-item',
  async run({ env, q, probe }) {
    const main = await check(env, q);
    if (!main.items) return { ...main.res, verdict: main.res.error || main.res.verdict };
    const { res, items, flagged, kept, topChanges } = main;
    const money = v => (v > 0 ? '£' + Number(v).toFixed(2) : '?');
    const names = list => list.slice(0, 5).map(f => `${f.name} (${f.theme}, ${money(f.total)})`).join('; ');
    // The probe: one theme-prone search per trial, so the evidence includes searches where merchandise really turns up.
    const pq = probe !== undefined ? probe : probeFor();
    let p = null;
    if (pq && pq !== String(q || '').toLowerCase().trim()) {
      try { const c = await check(env, pq); if (c.items) p = { q: pq, checked: c.items.length, flagged: c.flagged.length, names: names(c.flagged) }; }
      catch { p = null; } // a probe failing must never fail the trial itself
    }
    const probeLine = !p ? '' : !p.checked ? ` Probe "${p.q}": no Vefra Direct results.`
      : ` Probe "${p.q}": ${p.flagged} of ${p.checked} would be left out${p.flagged ? `: ${p.names}` : ''}.`;
    return {
      ok: true, items: kept, flagged,
      summary: { checked: items.length, flagged: flagged.length, kept: kept.length, topChanges, flaggedNames: names(flagged),
        probe: p ? p.q : null, probeChecked: p ? p.checked : 0, probeFlagged: p ? p.flagged : 0, probeNames: p ? p.names : '' },
      verdict: (!items.length ? `No Vefra Direct results for this search, so there was nothing to check. ${res.verdict || ''}`.trim()
        : !flagged.length ? `None of the ${items.length} Vefra Direct results looked like a shirt, mug, poster or similar with the word printed on it, or a nail polish or paint colour named after it; nothing would change.`
        : `${flagged.length} of ${items.length} Vefra Direct results would be left out as merchandise or a colour name rather than the thing itself${topChanges ? ', including the first result' : ''}: ${flagged.slice(0, 3).map(f => `"${f.name}" (${f.theme})`).join(', ')}. Check these names: if any is the real thing, the rule is too strict.`) + probeLine,
    };
  },
};
