// Experiment: fix the empty "From abroad" row.
// Today the live engine asks eBay UK once for sellers WORLDWIDE, and eBay fills that answer with UK sellers, so overseas offers rarely
// make it through. eBay UK doesn't accept an "Asia" region filter (only eBay Hong Kong and Singapore do), but it does accept one
// search per seller country. This compares the two side by side for the same search, against the cheapest UK eBay offer all-in.
import { ebaySearch, ebayOffer, wordsOf, hasWords, isAccessory } from './lib.js';

export const COUNTRIES = { JP: 'Japan', CN: 'China', HK: 'Hong Kong', KR: 'South Korea', TW: 'Taiwan' };
const BASE = 'buyingOptions:{FIXED_PRICE},conditions:{NEW},deliveryCountry:GB';

// Like for like (added 5 Dec after the first trials): the cheapest UK offer is usually a smaller size or a cheaper version, so
// "cheaper than the cheapest UK offer" almost never happens. Here an overseas offer is also compared with UK offers of the SAME size
// or pack (4L with 4L, 50ml with 50ml, pack of 3 with pack of 3), read from the listing titles. Titles without a size aren't paired.
const UNITS = { ml: 'ml', l: 'l', ltr: 'l', litre: 'l', litres: 'l', liter: 'l', liters: 'l', g: 'g', kg: 'kg', mm: 'mm', cm: 'cm', m: 'm', inch: 'in', in: 'in',
  gb: 'gb', tb: 'tb', w: 'w', mah: 'mah', pcs: 'pcs', pc: 'pcs', pieces: 'pcs', pack: 'pack', pk: 'pack', sheets: 'sheets', tablets: 'tablets', capsules: 'capsules', way: 'way', gang: 'way' };
// Plug sizes (added 11 Dec after the 15:17 "headphones" trial): "3.5mm" paired two different pairs of headphones for a £9.65
// "saving". 2.5mm, 3.5mm and 6.35mm are the size of the headphone jack, which nearly every wired pair shares, not the size of the
// product, so in audio titles they are no longer read as a size (a 3.5mm drill bit keeps its size). Words that only say what kind of item it is (wired, earphones, stereo, gaming)
// are also no longer taken for a brand.
const AUDIO = /jack|\baux\b|audio|\bear|earphone|earbud|in-ear|headphone|headset|stereo|microphone|\bmic\b/;
const JACK = /\b(?:2\.5|3\.5|6\.35)\s?mm\b/g;
// Mobile networks (added 17 Dec after the 14:17 "iphone" trial): "5G" in phone titles was read as 5 grams, so "256gb 5g" no longer
// counted as a spec-only size and two different iPhones were paired for a £497.40 "saving". In titles about phones, SIMs, routers or
// storage, 2G to 5G mean the mobile network, not a weight; a 5g sachet of matcha keeps its weight.
const NETWORK_CONTEXT = /phone|\bsim\b|\blte\b|unlocked|router|hotspot|dongle|modem|\bmobile\b|galaxy|pixel|\d\s?[gt]b\b/;
const NETWORK = /(^|[^\d.])[2-5]\s?g\b/g;
export function sizeKey(name) {
  let n = String(name || '').toLowerCase().replace(/(\d),(\d)/g, '$1.$2'), out = new Set();
  if (AUDIO.test(n)) n = n.replace(JACK, ' ');
  if (NETWORK_CONTEXT.test(n)) n = n.replace(NETWORK, '$1 ');
  for (const m of n.matchAll(/(\d+(?:\.\d+)?)\s?(ml|ltr|litres?|liters?|l|kg|g|mm|cm|m|inch|in|gb|tb|mah|w|pcs|pc|pieces|pack|pk|sheets|tablets|capsules|way|gang)(?![a-z])/g)) out.add(Number(m[1]) + UNITS[m[2]]);
  for (const m of n.matchAll(/\b(?:pack|set|box) of (\d+)\b/g)) out.add(Number(m[1]) + 'pack');
  for (const m of n.matchAll(/\b(\d+)\s?x\b(?!\s?\d)/g)) out.add(Number(m[1]) + 'pack');
  return [...out].sort().join(' ');
}
// Same model (added 6 Dec): electronics titles rarely carry a size ("bluetooth speaker" paired 1 of 157 overseas offers), but they
// often carry a model number (WH-1000XM5, SRS-XB13, T110). An overseas offer with no same-size UK offer is paired with the cheapest UK
// offer sharing a model number, as long as their sizes don't disagree. Spec words (BT5.3, IPX7, 4K, 1080p, USB3, 2024) aren't models.
// Speeds and ratings (added 8 Dec after the 00:17 "hdmi cable" trial): "96Gbps" was read as a model number and paired two unrelated
// cables for a £17.17 "saving". Gbps, Mbps, GHz, fps, nits, rpm and similar are specs, not models.
// Counts (added 10 Dec after the 07:17 "perfume gift set" trial): "4PIECE" was read as a model number and counted £28.74 saved
// between two different gift sets. Piece, pair, set, count, layer, ply, seater and oz counts are not models.
// Game and console names (added 11 Dec after the 06:17 "ps5 controller" trial): "GTA6" was read as a model number and paired two
// different controllers (a game-themed one and a bundle) for a £56.12 "saving". Names of games and consoles (GTA6, FC25, FIFA23,
// NBA2K25, COD, PS4/PS5, Xbox, Switch 2) say what a product goes with, not which product it is.
// Resolutions and dimensions (added 20 Dec after the 01:17 "monitor" trial): "1920X1080" was read as a model number and paired a
// £30.23 DVI switch from abroad with a £60.98 UK 24" monitor, counting a £30.75 "saving" worth the wait. Screen resolutions and
// measurements (1920x1080, 2560x1440p, 60x90cm, 10x10x5, and screen sizes like 24in) describe a size, not which product it is.
const SPEC = [/^\d+x\d+(x\d+)?(p|i|cm|mm|m|in|ft)?$/, /^(gta|fc|fifa|nba2k|madden|mw|bo|cod|ps|xbox|switch|wii|ds|ff|re|mk|sf)\d{1,2}$/, /^(bt|v|ipx?|usb|wifi|type|gen|ddr|pcie|hdmi|qi|cat|rgb|ver)\d/, /^\d+(k|p|g|hz|th|nd|rd|st|x|in1|mp|hrs?|h|mins?|ft|v|a|w|db|mm|cm|m|in|inch|inches|kg|ml|l|gb|tb|mah|pcs|pack|gbps|mbps|kbps|ghz|mhz|khz|fps|nits?|rpm|lm|kw|wh|ah|awg|pieces?|pc|pairs?|sets?|packs?|pk|count|ct|layers?|ply|seaters?|oz|tiers?|colou?rs|sheets|tablets|capsules)$/, /^(19|20)\d\d$/];
export function modelKeys(name) {
  const out = new Set();
  for (const t of String(name || '').toLowerCase().split(/[^a-z0-9-]+/)) {
    const c = t.replace(/^-+|-+$/g, '');
    if (c.replace(/-/g, '').length < 4 || !/[a-z]/.test(c) || !/\d/.test(c) || SPEC.some(r => r.test(c.replace(/-/g, '')))) continue;
    out.add(c.replace(/-/g, ''));
  }
  return [...out];
}
// Spec-only sizes (added 6 Dec after the 10:17 hair dryer trial): power, battery, screen and storage (800W, 5000mAh, 55in, 128GB)
// say what kind of device it is, not which product. "800W" paired two unrelated hair dryers and counted a £19.37 saving. A spec-only
// size now pairs only when both titles also share a brand-like word near the start (not the searched words or filler like "new").
// Capacity and length (added 8 Dec after the 01:17 "kettle" trial): a 3L kettle from abroad was paired with a different 3L UK kettle
// for a £4.93 "saving", like the 3m extension lead earlier. Litres and lengths (l, m, cm, mm) describe a device, not which product it
// is, so they now also need a shared brand word. Weights, ml and pack counts (500g matcha, pack of 3) still pair alone (sunscreen no longer does, see below).
// Socket counts (added 21 Dec after the 13:17 "extension lead" trial): a "2m 4 Way Extension Lead" from abroad (£9.59) was paired
// with a UK "Extension Lead 8 way 3 USB" (£13.98) by length alone, because both titles shared the word "way", which was taken for a
// brand, and counted a £4.39 like-for-like saving. "4 way" and "4 gang" are now read as a size (so 4-way never pairs with 8-way), they
// are spec-only like lengths (so two 4-way leads still need a real shared brand), and way, gang, socket and extension are filler words.
const SPEC_ONLY = /^\d+(?:\.\d+)?(w|mah|in|gb|tb|l|m|cm|mm|way)$/;
export const specOnly = k => !!k && k.split(' ').every(x => SPEC_ONLY.test(x));
// Form words are not a brand (added 24 Dec after the 09:17 "sunscreen" trial): a "20G Bio Sun Stick Pro Sunscreen Stick SPF50+" from
// abroad (£8.60) was paired with a UK "SUPERGOOP! Unseen Sunscreen Stick" 20g (£12.94) and counted a £4.34 like-for-like saving,
// because the only "brand" word the two titles shared was "stick", which says what shape it comes in, not who made it. Stick, balm,
// oil, mist, roll, tube, sun, natural, organic, tinted, invisible and clear are now filler, so two sunscreen sticks need a real
// shared brand (Supergoop and Supergoop). Matcha by weight still pairs alone.
const FILLER = new Set(['new', 'the', 'and', 'for', 'with', 'brand', 'original', 'genuine', 'official', 'free', 'fast', 'hot', 'sale', 'black', 'white', 'pink', 'blue', 'red', 'grey', 'gray', 'silver', 'gold', 'professional', 'pro', 'mini', 'portable', 'electric', 'wireless', 'plug', 'uk', 'eu', 'us', 'ship', 'shipping', 'post', 'delivery', 'stock', 'best', 'quality', 'high', 'power', 'powerful', 'smart', 'digital', 'household', 'home', 'travel', 'women', 'men', 'kids', 'large', 'small', 'wired', 'earphones', 'earphone', 'earbuds', 'earbud', 'headphones', 'headphone', 'headset', 'headsets', 'stereo', 'bass', 'ear', 'over', 'noise', 'cancelling', 'bluetooth', 'sports', 'sport', 'gaming', 'jack', 'aux', 'cable', 'lead', 'charger', 'adapter', 'universal', 'compatible', 'replacement', 'set', 'kit', 'lotion', 'cream', 'milk', 'spray', 'gel', 'face', 'body', 'skin', 'care', 'ultra', 'way', 'gang', 'socket', 'sockets', 'outlet', 'outlets', 'extension', 'surge', 'protector',
  'stick', 'sticks', 'balm', 'oil', 'mist', 'roll', 'tube', 'sun', 'natural', 'organic', 'tinted', 'invisible', 'clear']);
export function brandWords(name, q = '') {
  const skip = new Set(String(q).toLowerCase().split(/[^a-z]+/).filter(Boolean).flatMap(w => [w, w.replace(/s$/, ''), w + 's']));
  return String(name || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).slice(0, 4).filter(w => /^[a-z]{3,}$/.test(w) && !FILLER.has(w) && !skip.has(w));
}
export const sameBrand = (a, b, q) => { const bw = new Set(brandWords(b, q)); return brandWords(a, q).some(w => bw.has(w)); };
// Same generation (added 17 Dec after the 14:17 "iphone" trial): a shared brand ("Apple") and storage (256GB) still paired an
// iPhone 11 with an iPhone 16. When a searched word is followed by a number in both titles (iPhone 13 / iPhone 16, Galaxy S23 /
// S24, PS4 / PS5) those numbers must match, and so must edition words after it (Pro, Max, Plus, Ultra, Mini, Lite, SE).
// One trailing letter (added 19 Dec after the 20:17 "iphone" trial): "iPhone 16e" was not read as a generation at all, because the
// "e" stuck to the number, so an iPhone 12 mini from abroad (£238.79) was paired with a UK iPhone 16e (£449.99) by storage alone and
// counted as a £211.20 like-for-like saving. A single letter straight after the number now belongs to it (16e, 5c, 9t).
// Edition with no number (added 22 Dec after the 02:17 "iphone" trial): "iPhone SE 3rd Gen (2022)" has no number straight after
// "iPhone", so it had no generation at all and was paired with a UK "iPhone 13 mini" by brand and storage (256GB) alone, counting a
// £23.40 like-for-like saving. An edition word straight after the searched word (iPhone SE, Galaxy FE) is now the generation, with
// its "3rd gen" if given, so an SE pairs only with an SE (and a 3rd-gen SE only with a 3rd-gen or undated SE).
const EDITION = new Set(['pro', 'max', 'plus', 'ultra', 'mini', 'lite', 'se', 'fe']);
export function generation(name, q = '') {
  const n = String(name || '').toLowerCase(), words = String(q).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 2);
  const ed = [...EDITION].join('|');
  for (const w0 of words) {
    const w = w0.replace(/\d+$/, '');
    if (!/^[a-z]{2,}$/.test(w)) continue;
    const m = n.match(new RegExp('\\b' + w + '\\s?([a-z]?\\d{1,3}[a-z]?)\\b((?:\\s(?:' + ed + '))*)'));
    if (m) return (m[1] + m[2].replace(/\s+/g, ' ')).trim();
    const e = n.match(new RegExp('\\b' + w + '\\s((?:' + ed + ')(?:\\s(?:' + ed + '))*)\\b(?:\\s\\(?(\\d)(?:st|nd|rd|th)\\s?gen)?'));
    if (e) return (e[1].replace(/\s+/g, ' ') + (e[2] ? ' ' + e[2] : '')).trim();
  }
  return '';
}
export const sameGeneration = (a, b, q) => { const ga = generation(a, q), gb = generation(b, q); return !ga || !gb || ga === gb; };
// Too cheap to be the same thing (added 8 Dec after the 07:17 "perfume gift set" trial): a 15ml offer from China was paired with a
// 15ml UK perfume for an £88.20 "saving". Same size doesn't make it the same perfume. When the overseas offer costs under a third of
// the UK offer it is paired with (the same line the lab already uses for "too cheap to be the product"), the pair now also needs a
// shared brand word. 500g of matcha at £22 against £60 (37%) still pairs by weight alone.
export const TOO_CHEAP_SHARE = 1 / 3;
// Scents are the brand (added 19 Dec after the 22:17 "perfume" trial): a FORMENT "Cotton Memory" perfume from abroad (£48.84) was
// paired with a UK Marc Jacobs Daisy Dream 50ml (£97.68) by size alone, at exactly half the price so the too-cheap line didn't catch
// it, and counted a £48.84 like-for-like saving. Two 50ml perfumes are different products unless the name matches, so perfume,
// aftershave and cologne titles now always need a shared brand word. 500g of matcha and 90ml of sunscreen still pair by size alone.
// Skincare and make-up too (added 20 Dec after the 09:17 "sunscreen" morning trial): an unbranded "Sport Sunscreen Lotion Cream
// SPF 110" from abroad (£9.46) was paired with a UK La Roche-Posay Anthelios SPF 100 (£24.54) because both were 90ml, at 39% of
// the price so the too-cheap line didn't catch it, and counted a £15.08 like-for-like saving. As with perfume, two 90ml sunscreens
// are different products unless the brand matches, so sunscreen, SPF, serum, moisturiser, foundation and similar titles now need a
// shared brand word. Words like "lotion" and "cream" are filler, so two unbranded lotions don't count as the same brand.
const SCENT = /perfume|parfum|fragrance|eau de|\bedp\b|\bedt\b|cologne|aftershave|body mist|sunscreen|sun cream|suncream|sunblock|\bspf\s?\d|serum|moisturi[sz]er|foundation|concealer|mascara|lipstick|retinol|hyaluronic|niacinamide|cleanser|toner\b/;
export const isScent = name => SCENT.test(String(name || '').toLowerCase());
// Counts need a shared thing (added 20 Dec after the 11:17 "advent calendar" trial): "24Pcs Christmas Advent Calendar Bags" from
// abroad (£11.83) was paired with a UK "24PCS/Set Pokemon Blind Box Advent Calendar" (£11.99) because both said 24pcs. A count says
// how many, not what they are: 24 empty bags and 24 Pokemon toys are different products. When the only size in common is a count
// (pcs, pack, sheets, tablets, capsules), the two titles must also share at least one word beyond the search and filler words
// (Duracell, Pokemon, bags). Weights and ml (500g matcha) still pair alone.
const COUNT_ONLY = /^\d+(?:\.\d+)?(pcs|pack|sheets|tablets|capsules)$/;
export const countOnly = k => !!k && k.split(' ').every(x => COUNT_ONLY.test(x));
export function contentWords(name, q = '') {
  const skip = new Set(String(q).toLowerCase().split(/[^a-z]+/).filter(Boolean).flatMap(w => [w, w.replace(/s$/, ''), w + 's']));
  return String(name || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => /^[a-z]{3,}$/.test(w) && !FILLER.has(w) && !skip.has(w)).map(w => w.replace(/s$/, ''));
}
// Occasion words don't say what it is (added 22 Dec after the 17:17 "advent calendar" trial): the same two listings, empty "24Pcs
// Christmas Advent Calendar Bags 24 Day" (£11.83 from abroad) and a UK "24PCS/Set Pokemon Blind Box Advent Calendar" (£11.99), paired
// again, because both titles also said an occasion word (the bags' visible title has "Christmas" and "Day"; the UK title is cut off in
// the verdict, so which word it shared is unknown). Christmas, gift, countdown and similar words say when or why you'd buy it, not
// what it is, so for a count they no longer count as a shared word. Duracell AA 12pcs still pairs with Duracell Plus AA 12pcs.
const OCCASION = new Set(['christmas', 'xmas', 'festive', 'holiday', 'seasonal', 'easter', 'halloween', 'valentine', 'birthday', 'party', 'gift', 'present', 'stocking', 'filler', 'countdown', 'day', 'daily', 'surprise', 'decoration', 'decor', 'novelty', 'fun', 'cute', 'girl', 'boy', 'children', 'adult', 'year', 'old', 'idea']);
// contentWords drops a final s (bags -> bag), which also turns christmas into christma, so check both spellings.
const occasion = w => OCCASION.has(w) || OCCASION.has(w + 's');
// Size words are not a shared thing (added 23 Dec after the 20:17 "scented candle" trial): "3 Pack Candles Holders Metal Tealight"
// from abroad (£13.81) was paired with a UK "Kitchen Essentials Linen Room Scented Jar Candle" 3-pack (£16.15) and counted a £2.34
// like-for-like saving, because the only word the two titles shared was "pack", the unit of the size they were paired by. Unit
// words (pack, pcs, pieces, set, count...) now never count as the shared word, so a pair by count needs a real one (Duracell, Kraft).
const UNIT = new Set(['pack', 'pcs', 'piece', 'sheet', 'tablet', 'capsule', 'count', 'lot', 'bundle', 'multipack', 'pair', 'box']);
const unitWord = w => UNIT.has(w) || UNIT.has(w.replace(/e$/, ''));
export const shareWord = (a, b, q) => { const keep = w => !occasion(w) && !unitWord(w); const bw = new Set(contentWords(b, q).filter(keep)); return contentWords(a, q).some(w => keep(w) && bw.has(w)); };
// A holder is not the thing it holds (same trial): candle holders are not candles, whatever the size or price. When exactly one of
// the two titles says it is a holder, stand, mount, tray, rack, mould or wick, they are different products and never pair. Words
// like case and cover are left out on purpose: "earbuds with charging case" is still the earbuds.
const HOLDER = /\b(holders?|stands?|mounts?|brackets?|trays?|racks?|moulds?|molds?|wicks?)\b/;
export const holderClash = (a, b) => HOLDER.test(String(a || '').toLowerCase()) !== HOLDER.test(String(b || '').toLowerCase());
const believable = (o, u, q) => sameGeneration(o.name, u.name, q) && !holderClash(o.name, u.name) && ((isScent(o.name) || isScent(u.name)) ? sameBrand(o.name, u.name, q) : (o.total >= u.total * TOO_CHEAP_SHARE || sameBrand(o.name, u.name, q)));
// Two brands up front clash (added 23 Dec after the 15:17 "electric toothbrush" trial): a "Philips Sonicare 5500 HX7119/03" from
// abroad (£262.03) was paired with a UK "ORAL-B iO 10 ULTIMATE DUO" (£299.95) because both were 2-packs and shared some word further
// along the titles (which one is unknown: the verdict cuts both titles off), and counted a £37.92 like-for-like saving. Philips and
// Oral-B are different products. For a count, when both titles open with a brand-like word and neither title mentions the other's
// opening word anywhere, the brands clash and they no longer pair. Kraft bags and Duracell packs still pair; an opening number
// ("24Pcs") is not a brand, so it never clashes.
const titleWords = n => String(n || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
export function openingBrand(name, q = '') {
  const skip = new Set(String(q).toLowerCase().split(/[^a-z]+/).filter(Boolean).flatMap(w => [w, w.replace(/s$/, ''), w + 's']));
  const w = titleWords(name)[0] || '';
  return /^[a-z]{3,}$/.test(w) && !FILLER.has(w) && !skip.has(w) && !occasion(w) ? w : '';
}
export const brandsClash = (a, b, q) => {
  const fa = openingBrand(a, q), fb = openingBrand(b, q);
  return !!fa && !!fb && fa !== fb && !titleWords(b).includes(fa) && !titleWords(a).includes(fb);
};
const believableCount = (o, u, q) => believable(o, u, q) && shareWord(o.name, u.name, q) && !brandsClash(o.name, u.name, q);
export function sameSizePairs(abroad, uk, q = '') {
  const ukBySize = new Map(), ukByModel = new Map();
  for (const o of uk) {
    const k = sizeKey(o.name); if (k) { if (!ukBySize.has(k)) ukBySize.set(k, []); ukBySize.get(k).push(o); }
    for (const m of modelKeys(o.name)) if (!ukByModel.has(m) || o.total < ukByModel.get(m).total) ukByModel.set(m, o);
  }
  for (const list of ukBySize.values()) list.sort((a, b) => a.total - b.total);
  const pair = (o, u, label, by) => ({ size: label, by, abroad: o, uk: u, save: Math.round((u.total - o.total) * 100) / 100 });
  return abroad.map(o => {
    const k = sizeKey(o.name);
    const u = k && ukBySize.has(k) && (specOnly(k) ? ukBySize.get(k).find(x => sameBrand(o.name, x.name, q) && sameGeneration(o.name, x.name, q)) : countOnly(k) ? ukBySize.get(k).find(x => believableCount(o, x, q)) : ukBySize.get(k).find(x => believable(o, x, q)));
    if (u) return pair(o, u, k, 'size');
    for (const m of modelKeys(o.name)) {
      const um = ukByModel.get(m), uk = um && sizeKey(um.name);
      if (um && (!k || !uk || uk === k) && believable(o, um, q)) return pair(o, um, 'model ' + m.toUpperCase(), 'model');
    }
    return null;
  }).filter(Boolean).sort((a, b) => b.save - a.save);
}

// Name the pair (added 19 Dec after the 10:17 "lego" morning trial reported "£66.94 less for model 620R" with no way to tell from
// the verdict whether the two listings were really the same set). The best like-for-like saving now names both listings and their
// prices, so a wrong pairing can be spotted by eye in HQ and fixed, as with the "GTA6" and "4PIECE" pairings before.
const short = (n, len = 45) => { const t = String(n || '').trim(); return t.length > len ? t.slice(0, len - 1).trimEnd() + '…' : t; };
export const pairNames = p => `"${short(p.abroad.name)}" from abroad £${Number(p.abroad.total).toFixed(2)} against "${short(p.uk.name)}" in the UK £${Number(p.uk.total).toFixed(2)}`;

// Worth the wait (added 6 Dec after hourly trials): savings of 38p (desk lamp) and 61p (USB-C cable) were counted as "cheaper",
// but an overseas parcel takes a week or more and can be harder to return. A like-for-like saving only counts as worth it when it
// is at least £3 AND at least 10% of the same-size UK price.
export const WORTH_IT = { pounds: 3, share: 0.1 };
export const worthIt = p => p.save >= WORTH_IT.pounds && p.save >= p.uk.total * WORTH_IT.share;

// UK plug (added 11 Dec after the 13:17 "extension lead" trial): a 2m extension lead from China was counted as £3.31 cheaper than
// a UK one, but a lead, kettle or charger sold overseas often has a foreign plug and can't be used here without an adapter (and may
// not meet UK safety rules). For mains items, an overseas offer only counts when its title says it has a UK plug (UK plug, 3-pin,
// BS1363, Type G); the rest are counted as "no UK plug" and left out of the savings.
const MAINS = /\b(extension (lead|cable|socket)s?|power (strip|bar)s?|\d+ ?(way|gang)\b|kettles?|toasters?|hair ?dryers?|hairdryers?|straighteners?|curling (iron|wand)s?|heaters?|air ?fryers?|microwaves?|slow cookers?|blenders?|irons?|vacuums?|hoovers?|plug[- ]?in|mains|wall chargers?|plug chargers?|power adapters?)\b/i;
// 23 Dec, after the 19:17 "extension lead" trial left 14 overseas offers out as "no UK plug", including "Cube Extension Lead 3 Gang
// ... 2500W" and "Extension Lead 2Way Power Strip(13A/3250W)": a 13 amp rating is the fused BS1363 (Type G) plug, the one used in the
// UK and in Hong Kong, Singapore and Malaysia, so "13A" or "13 amp" in the title now counts as a UK plug. "3 gang" alone does not,
// and a 16A caravan hook-up lead still stays out (it uses a different connector).
const UK_PLUG = /\b(uk ?plug|uk[- ]?3[- ]?pin|3[- ]?pin|bs ?1363|type[- ]?g|uk mains|uk socket|uk version|uk standard|13 ?a|13 ?amps?)\b/i;
// In a listing's title (12 Dec, after the 10:17 "lego" and 11:17 "board game" trials each left 3 overseas offers out as "no UK
// plug"): "Iron" in "Iron Man" or "Iron Throne", or "4 way" in a game, doesn't make a toy a mains item. So in a title, an iron only
// counts as a steam, clothes, travel, garment, hair, flat or curling iron, and "N way" only next to socket, extension, adapter,
// plug or power. What was searched is still read the broad way, so a search for "iron" or "4 way" still needs a UK plug.
const MAINS_TITLE = new RegExp(MAINS.source
  .replace('\\d+ ?(way|gang)\\b', '\\d+ ?gang\\b|\\d+ ?way (?:sockets?|extensions?|adapt[eo]rs?|plugs?|power)')
  .replace('|irons?|', '|(?:steam|clothes|travel|garment|hair|flat|curling) irons?|')
  // 12 Dec, after the 12:17 "water bottle" trial left 9 overseas offers out as "no UK plug": "vacuum insulated" bottles and flasks,
  // and shaker bottles with a "blender ball", are not mains items. So in a title, vacuum and blender don't count when the next word
  // says it's a flask, bottle, cup, seal, storage bag or the like.
  .replace('|blenders?|', '|blenders?(?![- ]?(?:bottles?|balls?|cups?|shakers?)\\b)|')
  // 23 Dec, after the 18:17 "water bottle" trial again left 4 overseas offers out as "no UK plug": titles such as "vacuum water
  // bottle", "vacuum thermos" or "vacuum sports bottle" slipped past the list, so water, thermos, thermal, sports, travel, coffee,
  // tea, drink and kids now also mark a flask rather than a cleaner. The left-out titles are now listed (noUkPlugNames) so the
  // next trial shows exactly what was left out.
  .replace('|vacuums?|', '|vacuums?(?![- ]?(?:insulat\\w*|flasks?|bottles?|cups?|mugs?|tumblers?|jugs?|seal\\w*|storage|bags?|lids?|containers?|food|packs?|pumps?|jars?|stainless|double|water|thermos|thermal|sports?|travel|coffee|tea|drinks?|drinking|kids|children)\\b)|'), 'i');
export const needsUkPlug = (q, name) => MAINS.test(q) || MAINS_TITLE.test(name);
export const ukPlugOK = (q, name) => !needsUkPlug(q, name) || UK_PLUG.test(name);

// UK TV channels (added 17 Dec after the 13:17 "tv" trial counted 17 overseas offers "worth a look", every one cheaper than the
// cheapest UK TV and none paired like for like). A TV bought from Japan, South Korea, China, Hong Kong or Taiwan is built for that
// country's broadcasts (ISDB-T, ATSC, DTMB, older DVB-T), and UK Freeview HD needs DVB-T2, so it may not pick up UK channels at
// all; the cheap ones are often TV boxes or sticks rather than TVs. So on a TV search an overseas offer only counts when its title
// says it receives UK TV (Freeview, DVB-T2, UK version); the rest are counted as "may not get UK channels" and left out.
const TV_SEARCH = /\b(tvs?|televisions?|smart tvs?|oled tvs?|qled tvs?)\b/i;
const UK_TV = /\b(freeview|dvb-?t2|uk version|uk model|uk tuner|freesat)\b/i;
// A search for something that goes WITH a TV (stand, bracket, remote, aerial, box) is not a TV search.
const TV_EXTRA = /\b(stands?|brackets?|mounts?|remotes?|cables?|leads?|aerials?|antennas?|box(es)?|sticks?|units?|cabinets?|headphones?|covers?|guards?|protectors?|lights?|tables?|trays?|bench(es)?)\b/i;
export const ukTvOK = (q, name) => !(TV_SEARCH.test(q) && !TV_EXTRA.test(q)) || UK_TV.test(name);

export default {
  id: 'ebay-asia',
  async run({ env, q, area }) {
    if (!env.EBAY_CLIENT_ID || !env.EBAY_CLIENT_SECRET) return { ok: false, error: 'The eBay keys aren’t saved for the lab yet (they come from the same GitHub secrets).' };
    const words = wordsOf(q), codes = Object.keys(COUNTRIES);
    const [uk, world, ...per] = await Promise.all([
      ebaySearch(env, q, BASE + ',itemLocationCountry:GB,priceCurrency:GBP', area, 50),
      ebaySearch(env, q, BASE + ',itemLocationRegion:WORLDWIDE', area, 50),
      ...codes.map(c => ebaySearch(env, q, BASE + ',itemLocationCountry:' + c, area, 50)),
    ]);
    // Matching offers, cheapest first; accessories dropped when the real thing is there too (as the live engine does).
    const offers = (res, keep) => {
      const list = res.items.map(ebayOffer).filter(o => o && keep(o) && hasWords(o.name, words)).sort((a, b) => a.total - b.total);
      const real = list.filter(o => !isAccessory(o.name, words));
      return real.length ? real : list;
    };
    const ukOffers = offers(uk, o => o.from === 'GB');
    const ukCheapest = ukOffers.length ? ukOffers[0].total : null;
    // Like with like: an overseas offer under a third of the typical (median) UK price is almost always a part, not the product.
    const ukMedian = ukOffers.length ? ukOffers[Math.floor(ukOffers.length / 2)].total : null;
    const comparable = o => ukMedian == null || o.total >= ukMedian / 3;
    const plugOK = o => ukPlugOK(q, o.name) && ukTvOK(q, o.name);
    const beatsUK = o => comparable(o) && plugOK(o) && (ukCheapest == null || o.total < ukCheapest);

    const today = offers(world, o => o.from !== 'GB'), todayShown = today.filter(beatsUK);
    const byCountry = codes.map((c, i) => {
      const list = offers(per[i], o => o.from === c);
      return { code: c, name: COUNTRIES[c], ok: per[i].ok, warning: per[i].warning || undefined, found: list.length, cheaperThanUK: list.filter(beatsUK).length, cheapest: list[0] || null };
    });
    const all = codes.flatMap((c, i) => offers(per[i], o => o.from === c)).sort((a, b) => a.total - b.total), allShown = all.filter(beatsUK);
    const from = [...new Set(allShown.map(o => COUNTRIES[o.from]))];
    const noTv = all.filter(o => comparable(o) && !ukTvOK(q, o.name)).length;
    const noPlugList = all.filter(o => comparable(o) && ukTvOK(q, o.name) && !ukPlugOK(q, o.name)), noPlug = noPlugList.length;
    const noPlugNames = noPlugList.slice(0, 3).map(o => String(o.name).slice(0, 60)).join('; ');
    const pairs = sameSizePairs(all.filter(o => comparable(o) && plugOK(o)), ukOffers, q), cheaperPairs = pairs.filter(p => p.save > 0), worthPairs = cheaperPairs.filter(worthIt);
    const failed = byCountry.filter(c => !c.ok).map(c => c.name);
    // What the lab counts as "found" (changed 6 Dec): overseas offers worth a shopper's look, either cheaper than the cheapest UK
    // offer or a same-size saving worth the wait. Before, only the first counted, so 22 trials in a row read "0 found" even when
    // sunscreen and matcha had real like-for-like savings.
    const worthLook = new Set([...allShown, ...worthPairs.map(p => p.abroad)]);
    return {
      ok: uk.ok || world.ok || per.some(p => p.ok),
      ukCheapest, ukMedian, ukFound: ukOffers.length,
      methods: {
        today: { label: 'Today: one worldwide search', calls: 1, found: today.length, shown: todayShown.length, sample: todayShown.slice(0, 3), warning: world.warning || undefined },
        perCountry: { label: 'New: one search per country', calls: codes.length, found: all.length, shown: allShown.length, sample: allShown.slice(0, 4), byCountry },
      },
      sameSize: { label: 'Same size, pack or model as a UK offer', paired: pairs.length, byModel: pairs.filter(p => p.by === 'model').length, cheaper: cheaperPairs.length, worthIt: worthPairs.length, sample: pairs.slice(0, 4) },
      summary: { found: worthLook.size, cheaperThanCheapestUK: allShown.length, todayShown: todayShown.length, newFound: all.length, todayFound: today.length, tooCheapToBeTheProduct: all.filter(o => !comparable(o)).length, ebayCalls: 2 + codes.length, sameSizePaired: pairs.length, sameModelPaired: pairs.filter(p => p.by === 'model').length, sameSizeCheaper: cheaperPairs.length,
        bestSameSizeSave: cheaperPairs.length ? cheaperPairs[0].save : 0, bestPair: cheaperPairs.length ? pairNames(cheaperPairs[0]) : '', sameSizeWorthIt: worthPairs.length, noUkPlug: noPlug, noUkPlugNames: noPlugNames, noUkTv: noTv },
      verdict: `One search per country found ${allShown.length} overseas offer${allShown.length === 1 ? '' : 's'} cheaper than the cheapest UK eBay offer` +
        (from.length ? ` (from ${from.join(', ')})` : '') + `; today's worldwide search found ${todayShown.length}.` +
        (ukCheapest == null ? ' No UK eBay offer matched, so every overseas offer counts.' : '') +
        (all.some(o => !comparable(o)) ? ` ${all.filter(o => !comparable(o)).length} left out as far too cheap to be the product (under a third of the typical UK price).` : '') +
        (noPlug ? ` ${noPlug} left out because the listing doesn't say it has a UK plug (such as ${noPlugNames}).` : '') +
        (noTv ? ` ${noTv} left out because the listing doesn't say it gets UK channels (Freeview or DVB-T2), so a TV from there may not work here.` : '') +
        (pairs.length ? ` Like for like, ${pairs.length} overseas offer${pairs.length === 1 ? '' : 's'} had a UK offer of the same size, pack or model number, and ${cheaperPairs.length} ${cheaperPairs.length === 1 ? 'was' : 'were'} cheaper` +
          (cheaperPairs.length ? ` (best: £${cheaperPairs[0].save.toFixed(2)} less for ${cheaperPairs[0].size}: ${pairNames(cheaperPairs[0])}).` : '.') +
          (cheaperPairs.length ? ` ${worthPairs.length} of those saved enough to be worth the overseas wait (at least £3 and 10%).` : '') : ' No overseas offer had a UK offer of the same size, pack or model number to compare with.') +
        (failed.length ? ` eBay didn't answer for ${failed.join(', ')}.` : ''),
    };
  },
};
