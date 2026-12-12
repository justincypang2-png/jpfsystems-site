// Experiment: when a search finds nothing, offer links to the same search on the UK shops most likely to sell it.
// Why: in the week to 5 Dec, 3 of 12 searches matched nothing, and on 5 Dec "Laptop" and "laptop GTX1050 graphics card" came back with
// 0 results, so the shopper had nowhere to go. NoLag copies nothing here: it only builds links to each shop's OWN search page.
// It guesses what kind of thing was searched for (electronics, health and beauty, baby, toys, home) from simple words, then puts the
// shops that sell that kind of thing first (from the source finder's shop list, shop_routes), then the everything shops.
// Publishing plan: on the live site, under "Nothing matched", show up to 5 of these links (the Amazon link keeps the NoLag tag).
import { UK_SHOPS } from './open-every-shop.js';
import { httpsUrl, wordsOf } from './lib.js';

// Simple word lists for the kind of thing searched for. A word matches if the search contains it (or it plus "s").
export const KINDS = {
  electronics: ['laptop', 'notebook', 'computer', 'pc', 'gpu', 'graphics', 'gtx', 'rtx', 'monitor', 'keyboard', 'mouse', 'ssd', 'hdmi', 'usb', 'cable',
    'charger', 'phone', 'iphone', 'samsung', 'tablet', 'ipad', 'tv', 'television', 'headphone', 'earbud', 'speaker', 'bluetooth', 'ps5', 'ps4',
    'playstation', 'xbox', 'nintendo', 'switch', 'controller', 'console', 'camera', 'printer', 'ink', 'router', 'kettle', 'toaster', 'fryer',
    'hoover', 'vacuum', 'drill', 'lamp', 'radiator', 'heater', 'fan', 'dryer', 'toothbrush',
    // Added 6 Dec: the 13:17 "extension lead" trial couldn't be placed, so it only got Amazon and eBay. ("lead" alone stays out: dog lead.)
    'extension', 'adapter', 'adaptor', 'battery', 'batteries', 'powerbank', 'surge'],
  health: ['paracetamol', 'ibuprofen', 'vitamin', 'plaster', 'cold', 'flu', 'allergy', 'hayfever', 'medicine', 'thermometer', 'toothpaste', 'toothbrush'],
  beauty: ['perfume', 'aftershave', 'sunscreen', 'spf', 'moisturiser', 'moisturizer', 'serum', 'shampoo', 'conditioner', 'makeup', 'mascara',
    'lipstick', 'foundation', 'skincare', 'cream', 'lotion', 'deodorant', 'nail', 'hair'],
  // Changed 6 Dec: "bottle" on its own no longer means baby. The 12:17 "water bottle" trial offered BABYGO and Little Mouse;
  // a baby bottle still counts through "baby", "teat", "steriliser" or the brand Tommee Tippee.
  baby: ['baby', 'nappy', 'nappies', 'wipes', 'formula', 'dummy', 'pram', 'buggy', 'teat', 'steriliser', 'sterilizer', 'tommee'],
  toys: ['lego', 'toy', 'toys', 'game', 'puzzle', 'doll', 'pokemon', 'barbie', 'nerf', 'jigsaw'],
  home: ['candle', 'towel', 'duvet', 'pillow', 'mug', 'pan', 'knife', 'umbrella', 'mat', 'blanket', 'radiator', 'heater', 'lamp',
    'bottle', 'flask', 'tumbler', 'saucepan', 'wok', 'cookware', 'casserole', 'teapot', 'cafetiere', 'cutlery', 'dehumidifier'],
  // Added 6 Dec: the source finder now lists DIY, pet, gift and food shops, and "matcha" (5 Dec) couldn't be placed.
  food: ['matcha', 'tea', 'coffee', 'chocolate', 'biscuit', 'cake', 'beef', 'hamburger', 'burger', 'snack', 'sweets', 'protein', 'pasta',
    'rice', 'honey', 'wine', 'gin', 'beer', 'whisky', 'hamper'],
  pets: ['dog', 'cat', 'puppy', 'kitten', 'pet', 'bird', 'fish', 'litter', 'collar', 'kibble', 'hamster', 'rabbit', 'feeder'],
  diy: ['screw', 'screwdriver', 'drill', 'hammer', 'saw', 'paint', 'tape', 'glue', 'sealant', 'silicone', 'bolt', 'spanner', 'wrench',
    'ladder', 'fuse', 'socket', 'bulb', 'pipe', 'timber', 'toolbox', 'extension'],
  gifts: ['gift', 'present', 'hamper', 'personalised', 'birthday', 'christmas', 'stocking'],
  // Added 6 Dec (18:35): the source finder added a bike shop (Biketart) and a riding shop (Just Horse Riders) as "sports", but no
  // search could be placed as sports, so "bike pump" or "riding boots" only ever got Amazon and eBay.
  sports: ['bike', 'bicycle', 'cycling', 'cycle', 'puncture', 'pedal', 'saddle', 'helmet', 'horse', 'pony', 'riding', 'equestrian',
    'jodhpurs', 'bridle', 'gym', 'yoga', 'dumbbell', 'kettlebell', 'football', 'tennis', 'golf', 'running', 'swimming', 'goggles', 'racket'],
};
// How each kind reads in a sentence.
const KIND_NAMES = { diy: 'DIY', health: 'health', beauty: 'beauty', baby: 'baby', toys: 'toys', home: 'home', electronics: 'electronics',
  food: 'food', pets: 'pets', gifts: 'gifts', sports: 'sports' };
const kindText = kinds => kinds.map(k => KIND_NAMES[k] || k).join(' and ');
const hasWord = (q, w) => String(q || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  // "gtx1050" and "rtx4060" count as graphics cards.
  .some(x => x === w || x === w + 's' || x + 's' === w || ((w === 'gtx' || w === 'rtx') && x.startsWith(w)));
// Added 6 Dec: the 17:17 "nintendo switch game" trial offered Leisure Games, a board-game shop, because "game" matched its name.
// When the search names a games console, "game" means a video game: it no longer makes the search a toy or points to a board-game shop.
const VIDEO_GAME = ['nintendo', 'switch', 'ps5', 'ps4', 'playstation', 'xbox', 'console', 'steam'];
export const isVideoGame = q => VIDEO_GAME.some(w => hasWord(q, w));
const skipWord = (q, w) => isVideoGame(q) && (w === 'game' || w === 'games');
export function kindsOf(q) {
  return Object.keys(KINDS).filter(k => KINDS[k].some(w => !skipWord(q, w) && hasWord(q, w)));
}
// Added 6 Dec: "home" in the source finder's list covers both cookware shops and heater shops. The 14:17 "scented candle" trial
// offered ProCook (pans and knives), and a radiator search would have offered it too. These specialist shops now only count for
// "home" when the search names something they actually sell.
const KITCHEN = ['pan', 'saucepan', 'frying', 'wok', 'knife', 'cookware', 'casserole', 'mug', 'kettle', 'toaster', 'fryer', 'flask',
  'tumbler', 'teapot', 'cafetiere', 'cutlery', 'bakeware', 'baking', 'whisk', 'grater', 'chopping', 'utensil', 'blender', 'mixer'];
const HEATING = ['radiator', 'heater', 'heating', 'dehumidifier', 'fan'];
// Added 6 Dec (18:35): the same rule for "sports": a bike shop only for cycling searches, a riding shop only for horse and riding
// searches, so a yoga mat doesn't get either. (Just Horse Riders still counts for pet searches through its pets section.)
const CYCLING = ['bike', 'bicycle', 'cycling', 'cycle', 'puncture', 'pedal', 'saddle', 'helmet'];
const EQUESTRIAN = ['horse', 'pony', 'riding', 'equestrian', 'jodhpurs', 'bridle', 'saddle'];
// Added 10 Dec: the 05:17 "desk lamp" trial offered Reboxed (refurbished phones) and Simply Games (video games) ahead of Amazon,
// only because both are listed as "electronics" and have a confirmed search page. Narrow tech shops now only count for electronics
// (and games shops for toys) when the search names something they actually sell. Broad tech shops (Argos, Currys, Box...) are unaffected.
const PHONES = ['phone', 'iphone', 'samsung', 'pixel', 'android', 'tablet', 'ipad', 'mac', 'macbook', 'laptop', 'watch', 'smartwatch',
  'charger', 'case', 'airpods', 'earbud', 'refurbished'];
const GAMES = ['ps5', 'ps4', 'playstation', 'xbox', 'nintendo', 'switch', 'console', 'controller', 'dualsense', 'gaming', 'video'];
const INK = ['ink', 'toner', 'cartridge', 'printer', 'paper', 'label'];
// Added 11 Dec (12:35): the hi-fi shop and the computer shop came up for a drill, printer ink, batteries and a graphics card.
const HIFI = ['hifi', 'speaker', 'speakers', 'amplifier', 'amp', 'turntable', 'record', 'vinyl', 'headphone', 'earbud', 'soundbar', 'stereo',
  'audio', 'dac', 'receiver', 'cinema', 'projector', 'tv', 'television', 'subwoofer', 'bluetooth', 'hdmi', 'cable', 'cables'];
const COMPUTERS = ['laptop', 'notebook', 'computer', 'pc', 'gpu', 'graphics', 'gtx', 'rtx', 'monitor', 'keyboard', 'mouse', 'ssd', 'ram', 'memory',
  'router', 'wifi', 'printer', 'webcam', 'motherboard', 'processor', 'cpu', 'chromebook', 'desktop', 'usb', 'hdmi'];
const POND = ['pond', 'aquarium', 'fish', 'koi', 'tank', 'pump', 'filter', 'uv', 'reptile', 'terrarium', 'waterfall', 'fountain', 'pet', 'dog', 'cat'];
// Added 11 Dec (17:35): Pimoroni and The Pi Hut (Raspberry Pi maker shops) filled 1 or 2 of the 5 links for "nintendo switch game",
// "printer ink", "tv", "monitor", "router", "batteries" and "extension lead", only because they are listed as "electronics" and open on
// their own search page. Maker, CNC and drone shops now only count for the things they actually sell.
const MAKER = ['raspberry', 'pi', 'pico', 'arduino', 'microbit', 'esp32', 'sensor', 'breadboard', 'soldering', 'solder', 'servo', 'gpio',
  'neopixel', 'led', 'robot', 'robotics', 'jumper', 'lipo', 'maker'];
const CNC = ['cnc', 'stepper', 'extrusion', 'workbee', 'duet', 'linear', 'rail', 'spindle', 'arduino', 'sensor'];
const DRONE = ['drone', 'fpv', 'quadcopter', 'rc', 'propeller', 'propellers', 'lipo', 'goggles', 'arduino', 'raspberry'];
// Same run: once those two gave way, a commercial audio shop (Audio Volt) took their place for printer ink, a TV and a router, and
// a garden shop (Gardener's Dream) for an extension lead, so the other audio specialists, an AV cable shop (Screen Moove, which then came up for printer ink and batteries) and that
// garden shop follow the same rule.
const HEADPHONES = ['headphone', 'headphones', 'earbud', 'earbuds', 'earphones', 'headset', 'silent', 'disco', 'transmitter'];
const GARDEN = ['garden', 'plant', 'plants', 'bulb', 'bulbs', 'compost', 'seed', 'seeds', 'bird', 'feeder', 'trowel', 'spade', 'hose', 'pot',
  'planter', 'fertiliser', 'lawn', 'grass', 'shed', 'secateurs', 'gardening'];
const CASES = ['phone', 'iphone', 'samsung', 'pixel', 'case', 'cover', 'protector', 'wallet', 'ipad', 'tablet'];
// Added 11 Dec (18:35): the 18:17 "face moisturiser" trial offered Cloud Nine (a hair straightener and dryer brand) and Izzy Bee (a gift
// hamper shop) as 2 of its 5 links, only because both are listed as "beauty" and open on their own search page. Hair-tool, perfume and
// hamper shops now only count for beauty when the search names something they sell; skincare and general beauty shops are unaffected.
const HAIR = ['hair', 'hairdryer', 'dryer', 'straightener', 'straighteners', 'curler', 'curlers', 'curling', 'tong', 'tongs', 'wand', 'styler',
  'brush', 'shampoo', 'conditioner', 'salon'];
const FRAGRANCE = ['perfume', 'fragrance', 'aftershave', 'cologne', 'scent', 'scented', 'parfum', 'toilette', 'eau', 'diffuser', 'candle',
  'body', 'lotion', 'bath', 'gift', 'set'];
const HAMPERS = ['hamper', 'gift', 'present', 'birthday', 'christmas', 'pamper', 'chocolate', 'biscuit', 'sweets', 'tea', 'treat', 'box'];
export const HOME_SPECIALISTS = { procook: KITCHEN, boroughkitchen: KITCHEN, lakeland: KITCHEN, heatershop: HEATING, electricradiatorshop: HEATING,
  biketart: CYCLING, justhorseriders: EQUESTRIAN,
  reboxed: PHONES, techmarket: PHONES, imfixed: PHONES, simplygames: GAMES, electricgames: GAMES, game: GAMES, thegamecollection: GAMES,
  cartridgesave: INK, stinkyinkshop: INK, tonergiant: INK, gadgetwear: CASES, mediadevil: CASES, skinnydip: CASES, snakehive: CASES,
  dougbradyhifi: HIFI, directcomputers: COMPUTERS, allpondsolutions: POND,
  pimoroni: MAKER, thepihut: MAKER, ooznest: CNC, unmannedtech: DRONE,
  audiovolt: HIFI, simplysoundandlighting: HIFI, hifigear: HIFI, petertyson: HIFI, richersounds: HIFI, smarthomesounds: [...HIFI, ...GAMES],
  hifiheadphones: HEADPHONES, silentdiscoking: HEADPHONES, gardenersdream: GARDEN,
  screenmoove: [...HIFI, 'usb', 'adapter', 'adaptor', 'mount', 'bracket', 'monitor', 'displayport', 'ethernet'],
  cloudnine: HAIR, northlainehairco: HAIR, izzybee: HAMPERS,
  theperfumeshop: FRAGRANCE, thefragranceshop: FRAGRANCE, florislondon: FRAGRANCE, floralstreet: FRAGRANCE, pairfum: FRAGRANCE, bloomperfume: FRAGRANCE };
// Added 11 Dec (12:35): DIY now counts as a limited kind too, so a pond shop listed as "DIY" no longer comes up for a drill.
// Added 11 Dec (18:35): beauty too, so the hair-tool, perfume and hamper shops above only come up for beauty searches they fit.
const LIMITED_KINDS = new Set(['home', 'sports', 'electronics', 'toys', 'diy', 'beauty']);
// Added 11 Dec (12:35): "food" and "sports" each cover very different trades (a tea shop, a fishmonger, a bakery; a darts shop, a
// golf shop, a running shop). The real search "beef regular hamburger" (2 searches this week) would have offered Biscuiteers, Izzy Bee
// and The Tea Makers, and "football boots" offered a darts shop. For these two kinds, a shop the source finder found now only counts
// when its own name or notes mention the searched item, or it is a specialist listed above whose words match (Biketart for a helmet).
const NAMED_ONLY_KINDS = new Set(['food', 'sports']);
export const specialistFits = (id, q) => !HOME_SPECIALISTS[id] || HOME_SPECIALISTS[id].some(w => hasWord(q, w));
// Added 11 Dec: the 01:17 "kettle" and 05:17 "desk lamp" trials offered Doug Brady HiFi (a hi-fi shop) and Direct Computers (a
// computer shop), only because kettles and lamps count as "electronics" and both shops open on their own search page. When the only
// electronics words in a search are household appliances, a shop the source finder lists as selling electronics but not home goods
// now only counts if its own name or notes mention the item (a kettle brand shop still does). Argos, Currys and John Lewis are unaffected.
const APPLIANCES = ['kettle', 'toaster', 'fryer', 'hoover', 'vacuum', 'lamp', 'radiator', 'heater', 'fan', 'dryer', 'toothbrush'];
export const applianceOnly = q => APPLIANCES.some(w => hasWord(q, w)) && !KINDS.electronics.some(w => !APPLIANCES.includes(w) && hasWord(q, w));
// What each of the built-in shops sells (the source finder's own rows win when they exist).
const BUILT_IN_SELLS = { argos: 'electronics,home,toys', amazon: 'everything', currys: 'electronics,home', johnlewis: 'home,electronics,toys,beauty',
  boots: 'health,beauty,baby', ebay: 'everything' };
const MAX_LINKS = 5;
// Added 6 Dec: Currys and AO sell home APPLIANCES (kettles, heaters), not homeware. The 03:17 trial offered Currys for "umbrella",
// so for these shops "home" only counts when the search is also an electronics item.
const APPLIANCE_ONLY = new Set(['currys', 'ao']);
const MAX_HOME_PAGES = 2;
const BROAD_KINDS = new Set(['home', 'gifts', 'food']);
// Does this text (a shop's name and notes) mention one of the searched words (3+ letters, singular or plural)?
// Returns how many different searched words it mentions (0 = none), so "phone charger" prefers a shop selling chargers.
export const namesSearchWord = (text, q) => {
  const t = String(text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return [...new Set(wordsOf(q))].filter(w => !COMMON.has(w) && !skipWord(q, w)).filter(w => t.some(x => x === w || x === w + 's' || x + 's' === w || x === w + 'es')).length;
};
// Only the first sentence of the source finder's notes describes what the shop sells; later sentences are about delivery, phone
// numbers and pages ("phone 01423..."), which would make a phone charger search pick a hair-tool shop.
export const firstSentence = notes => String(notes || '').split(/\.\s/)[0];
// Words too common in notes to show what a shop specialises in.
const COMMON = new Set(['set', 'pack', 'gift', 'gifts', 'the', 'and', 'for', 'with', 'next', 'day', 'delivery', 'uk', 'shop', 'new', 'mini', 'large', 'small', 'store', 'independent', 'brand', 'direct', 'online', 'london', 'searches', 'gap', 'fits',
  // Place names in notes (My Small World is in Bath, so "bath towel" must not pick a toy shop).
  'bath',
  // Added 6 Dec (21:35): words for WHO the item is for, not WHAT it is. The 21:17 "kids headphones" trial offered Scandiborn (a baby
  // and kids shop) ahead of Amazon because its notes say "kids". A kids or baby shop still counts when the item itself is a toy or a
  // baby item, through the kind of thing searched for.
  'kid', 'kids', 'child', 'children', 'childrens', 'toddler', 'men', 'mens', 'women', 'womens', 'ladies', 'boys', 'girls', 'adult', 'adults']);

// Added 10 Dec: Shopify shops all answer the same search address, the shop's own site plus /search?q=... (Shopify's storefront
// search page: https://shopify.dev/docs/storefronts/themes/navigation-search/search). A shop counts as Shopify only when NoLag's own
// daily tracker read it successfully through its Shopify product list in the last 7 days, so it is known, not guessed. The 02:17
// "baby wipes" trial on 10 Dec sent shoppers to 2 home pages; 16 checked shops (Baby Nest, Little Mouse, Lakeland, Borough Kitchen,
// Cloud Nine...) now open straight on their own search page. Still links only: nothing is read from the shop.
export const shopifySearch = (site, q) => { const u = httpsUrl(String(site || '').trim()); if (!u) return null;
  try { const x = new URL(u); return httpsUrl(x.origin + '/search?q=' + encodeURIComponent(q)); } catch { return null; } };

export function pickShops(q, kinds, routes, shopify = new Set()) {
  const byId = new Map((routes || []).filter(r => !r.hidden).map(r => [r.id, r]));
  const shops = UK_SHOPS.map(s => ({ id: s.id, name: s.name, url: s.url(q), sells: (byId.get(s.id)?.sells || BUILT_IN_SELLS[s.id] || '').split(',') }));
  // Shops the source finder found that have a confirmed search page (search_url with {q} in it), UK only.
  for (const r of byId.values()) {
    if (shops.some(s => s.id === r.id) || r.market !== 'GB' || !r.search_url || !String(r.search_url).includes('{q}')) continue;
    const url = httpsUrl(String(r.search_url).replace('{q}', encodeURIComponent(q)));
    if (url) shops.push({ id: r.id, name: String(r.name || r.id).slice(0, 40), url, sells: String(r.sells || '').split(','), finder: true,
      named: !specialistFits(r.id, q) ? 0 : namesSearchWord(String(r.name || '') + ' ' + firstSentence(r.notes), q) });
  }
  // Added 6 Dec: none of the source finder's 32 UK shops has a confirmed search page yet, so pet, DIY, food and gift searches only
  // ever got Amazon and eBay. A checked UK shop that fits and delivers next day or same day can now be offered on its HOME page,
  // after the shops whose own search page opens, and clearly marked as a home page. Still links only: nothing is read from the shop.
  for (const r of byId.values()) {
    if (shops.some(s => s.id === r.id) || r.market !== 'GB' || r.status !== 'checked' || !['next_day', 'same_day'].includes(r.delivery)) continue;
    const named = !specialistFits(r.id, q) ? 0 : namesSearchWord(String(r.name || '') + ' ' + firstSentence(r.notes), q);
    const found = shopify.has(r.id) ? shopifySearch(r.site, q) : null;
    if (found) { shops.push({ id: r.id, name: String(r.name || r.id).slice(0, 40), url: found, sells: String(r.sells || '').split(','), shopifySearch: true, named }); continue; }
    const url = httpsUrl(String(r.site || '').trim());
    if (url) shops.push({ id: r.id, name: String(r.name || r.id).slice(0, 40), url, sells: String(r.sells || '').split(','), homeOnly: true, named });
  }
  // The delivery facts the source finder wrote down (order-by time, fee), so a shopper can see if it will come tomorrow.
  const deliveryNote = id => {
    const r = byId.get(id); if (!r || !['next_day', 'same_day'].includes(r.delivery)) return '';
    const when = r.delivery === 'same_day' ? 'Same-day delivery' : 'Next-day delivery';
    return when + (/^\d\d:\d\d$/.test(r.cutoff || '') ? ' if ordered by ' + r.cutoff : '') + (r.fee ? ', ' + String(r.fee).slice(0, 60) : '');
  };
  const appliances = applianceOnly(q);
  // Which of the searched-for kinds this shop sells (so "why" names only those: Argos sells electronics, not DIY, for a drill).
  const fitKinds = s => s.sells.map(x => x.trim())
    .filter(x => !(x === 'home' && APPLIANCE_ONLY.has(s.id) && !kinds.includes('electronics')))
    .filter(x => !(LIMITED_KINDS.has(x) && !specialistFits(s.id, q)))
    .filter(x => !(NAMED_ONLY_KINDS.has(x) && !BUILT_IN_SELLS[s.id] && !s.named && !(HOME_SPECIALISTS[s.id] && specialistFits(s.id, q))))
    .filter(x => !(x === 'electronics' && appliances && !BUILT_IN_SELLS[s.id] && !s.sells.map(y => y.trim()).includes('home') && !s.named))
    .filter(x => kinds.includes(x));
  const fits = s => fitKinds(s).length > 0;
  // Added 6 Dec: a home-page shop whose own name or source-finder notes mention a searched word is a specialist for it (Umbrella Heaven
  // for "umbrella", Leisure Games for "board game", Cloud Nine for "hair dryer"). It counts even if its kind list doesn't match, and it
  // comes before the everything shops (1.5). When a specialist exists, broad home, gift and food shops that don't mention the item
  // are dropped, so an umbrella search no longer offers a candle shop. At most 2 home pages, so search pages stay the main links.
  const anyNamed = shops.some(s => (s.homeOnly || s.shopifySearch) && s.named && kinds.length);
  const broadOnly = s => fitKinds(s).every(k => BROAD_KINDS.has(k));
  // A Shopify shop's search page ranks like any confirmed search page (2 when it sells that kind), and a specialist one comes
  // first (2.5 and up); broad home, gift and food shops still give way when a specialist exists.
  // Added 10 Dec: the 03:17 "umbrella" trial offered Atlantic Shopping, a furniture shop (stools, beds) with a confirmed search
  // page, ahead of the two umbrella specialists, only because it is listed as "home". The rule above now also covers shops the source
  // finder found with a confirmed search page: when a specialist exists, a broad home, gift or food shop that doesn't mention the item
  // gives way. The big built-in shops (Argos, John Lewis, Amazon...) are not affected.
  const giveWay = s => anyNamed && broadOnly(s) && !s.named;
  const score = s => s.finder && giveWay(s) ? 0 : s.homeOnly ? (s.named && kinds.length ? 1.5 + Math.min(s.named, 4) / 10 : fits(s) && !(anyNamed && broadOnly(s)) ? 0.5 : 0)
    : s.shopifySearch ? (s.named && kinds.length ? 2.5 + Math.min(s.named, 4) / 10 : fits(s) && !(anyNamed && broadOnly(s)) ? 2 : 0)
    : (fits(s) ? 2 : 0) + (s.sells.includes('everything') ? 1 : 0);
  const ranked = shops.map((s, i) => ({ ...s, i, score: score(s), matched: fitKinds(s) })).sort((a, b) => b.score - a.score || a.i - b.i);
  // With no idea what it is, only the everything shops make sense; otherwise shops that sell that kind of thing, then everything shops.
  let homes = 0;
  let picked = ranked.filter(s => kinds.length ? s.score > 0 : s.sells.includes('everything') && !s.homeOnly)
    .filter(s => !s.homeOnly || ++homes <= MAX_HOME_PAGES);
  // Added 12 Dec (17:35): in 17 of the 24 hourly trials from 17:17 on 11 Dec to 17:17 on 12 Dec (nintendo switch game, phone case,
  // headphones, kettle...), five shops of the right kind filled every link and Amazon was left out, although it sells almost
  // everything, often delivers next day and is the only link that carries NoLag's tag. When the kind is known and Amazon would be
  // squeezed out, it now takes the place of the lowest-ranked shop that doesn't specialise in the searched item (a specialist such
  // as Umbrella Heaven for "umbrella" is never pushed out for it). Still links only.
  const amazon = ranked.find(s => s.id === 'amazon'), top = picked.filter(s => s.id !== 'amazon').slice(0, MAX_LINKS);
  if (kinds.length && amazon && top.length >= MAX_LINKS && !picked.slice(0, MAX_LINKS).some(s => s.id === 'amazon')) {
    let drop = -1; for (let i = top.length - 1; i >= 0; i--) if (!(top[i].named > 0)) { drop = i; break; }
    if (drop >= 0) picked = [...top.filter((_, i) => i !== drop), amazon];
  }
  return picked.slice(0, MAX_LINKS)
    .map(({ id, name, url, score, homeOnly, shopifySearch: viaShopify, matched, named }) => {
      const what = named && kinds.length ? 'Specialises in what you searched for' : 'Sells ' + kindText(matched);
      const why = homeOnly ? what + ' (opens its home page: its search page isn’t confirmed yet)' : viaShopify ? what : score >= 2 ? 'Sells ' + kindText(matched) : 'Sells almost everything';
      const delivery = deliveryNote(id);
      return { id, name, url, why, ...(homeOnly ? { homeOnly: true } : {}), ...(viaShopify ? { shopifySearch: true } : {}), ...(delivery ? { delivery } : {}) };
    });
}

// How long to wait before asking the live search again (tests set it to 0).
export const RETRY = { ms: 2000 };
export default {
  id: 'no-match-rescue',
  async run({ env, q, area, live }) {
    // trace=1 makes the live search say what each source did, so "found nothing" can be told apart from "a source failed".
    const ask = () => live('/search?trace=1&q=' + encodeURIComponent(q) + '&area=' + encodeURIComponent(area || '')).catch(() => null);
    const failedIn = r => ((r && r.trace && r.trace.sources) || []).filter(s => s.on && s.error);
    let res = await ask(), retried = 0;
    // Added 8 Dec: the 06:18 morning trials on 6 and 8 Dec saw eBay fail and 0 live results on 4 of 5 searches, while the live
    // health check minutes later was fine. A shopper would just search again, so when nothing was found and a source failed,
    // the lab waits a moment and asks once more before counting it as "nothing matched".
    if (res && !(res.products || []).length && failedIn(res).length) {
      await new Promise(r => setTimeout(r, RETRY.ms)); retried = 1;
      const again = await ask(); if (again) res = again;
    }
    if (!res) return { ok: false, error: 'The live search didn’t answer, so the lab couldn’t tell whether anything matched.' };
    const liveResults = (res.products || []).length;
    // Added 6 Dec: the 06:18 morning trial saw 0 live results for all 5 everyday searches, while the hourly trials before it saw 6 to 9.
    // Sources that were switched on but failed are now named, and if every one failed the trial says it couldn't tell.
    const on = ((res.trace && res.trace.sources) || []).filter(s => s.on);
    const failed = on.filter(s => s.error).map(s => String(s.name || s.id).slice(0, 30));
    // The first failure's own reason is kept (short), so the next morning shows why eBay failed (too many calls, a timeout, ...).
    const why = failedIn(res).map(s => String(s.error).slice(0, 80))[0] || '';
    // Added 11 Dec: every morning-trial failure since 6 Dec was "Too many subrequests": the Sandbox itself running out of its
    // free allowance of 50 outside calls per run (other experiments had used it up), not eBay or the live site failing.
    // Such a run can't show anything, so it no longer counts as a working trial.
    if (!liveResults && /too many subrequests/i.test(why))
      return { ok: false, error: 'The Sandbox ran out of its own allowance of outside calls during this run (a lab limit, not a problem with eBay or the live site), so the live search couldn’t be tested.', summary: { liveResults: 0, liveFailed: failed.length, retried, labLimit: 1, failReason: why } };
    if (!liveResults && on.length && failed.length === on.length)
      return { ok: false, error: `The live search found nothing because every source failed (${failed.join(', ')}), so the lab couldn’t tell whether anything really matched.`, summary: { liveResults: 0, liveFailed: failed.length, retried, failReason: why } };
    let routes = [];
    try { routes = (await env.DB.prepare('SELECT id, name, market, sells, search_url, hidden, status, delivery, site, cutoff, fee, notes FROM shop_routes').all()).results || []; } catch { /* table not there */ }
    // Shops NoLag's tracker read through their Shopify product list in the last 7 days (one small database read).
    let shopify = new Set();
    try { shopify = new Set(((await env.DB.prepare("SELECT DISTINCT shop FROM tracker_runs WHERE status = 'ok' AND method = 'shopify' AND ts >= ?").bind(new Date(Date.now() - 7 * 864e5).toISOString()).all()).results || []).map(r => r.shop).filter(Boolean)); } catch { /* table not there */ }
    const kinds = kindsOf(q), links = pickShops(q, kinds, routes, shopify);
    const wouldShow = liveResults === 0, homePages = links.filter(l => l.homeOnly).length, shopifyPages = links.filter(l => l.shopifySearch).length;
    return {
      ok: links.length > 0, links, liveResults, kinds,
      summary: { found: links.length, liveResults, wouldShow: wouldShow ? 1 : 0, guessedKind: kinds.length ? 1 : 0, liveFailed: failed.length, retried, ...(why ? { failReason: why } : {}), homePages, shopifyPages, withDelivery: links.filter(l => l.delivery).length },
      verdict: (wouldShow ? `The live search found nothing for “${q}”, so shoppers would see ` : `The live search found ${liveResults} result${liveResults === 1 ? '' : 's'}, so nothing extra would show; if it had found nothing, shoppers would see `) +
        `${links.length} shop link${links.length === 1 ? '' : 's'} (${links.map(l => l.name).join(', ')})` + (kinds.length ? `, chosen for ${kindText(kinds)}.` : ', the shops that sell almost everything (the kind of item wasn’t clear).') +
        (homePages ? ` ${homePages} of them open${homePages === 1 ? 's' : ''} the shop’s home page, because its search page isn’t confirmed yet.` : '') +
        (failed.length ? ` Note: ${failed.join(', ')} failed during this search.` : ''),
    };
  },
};
