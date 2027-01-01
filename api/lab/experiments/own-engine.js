// Experiment: Vefra's own engine. Search the products Vefra's daily tracker read itself (api/engine/tracker.mjs, tables
// tracked_products and tracked_prices), from small UK shops whose published rules allow it, with no photos.
// Why: JP wants Vefra to have its own product database that it updates itself every day, so search doesn't depend on networks
// approving Vefra or on Claude. The permission scan (6 Dec) found 12 small next-day shops whose rules don't forbid reading.
// How: for the words searched, it finds tracked products that are in stock and were seen in the last 3 days, works out each
// one's total with the shop's delivery charge and the day it would arrive from the shop's cut-off (Monday to Friday dispatch,
// skipping bank holidays), leaves out accessories, and sorts by arrival and then total. It also says when a price fell, from the
// price history. It reads only Vefra's own database: nothing outside Vefra is called and it costs nothing.
// Publishing plan (only if JP approves in HQ): these products join the live search results with the shop's name, price, delivery
// and arrival day, and the shop's own link; no photo until the shop shares one through Vefra Direct.
import { cleanText, isAccessory } from './lib.js';
import { feeOf, arrival } from '../../engine/direct.mjs';

// The shop must have been read in the last 3 days. Shopify shops are read in full every day, so their products are current;
// shops read through their sitemap are read in daily slices, so each of their products must have been seen in the last 14 days.
const FRESH_MS = 3 * 864e5, SEEN_MS = 14 * 864e5;
const londonNow = (d = new Date()) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, h: +p.hour + +p.minute / 60 }; };
const dayName = ymd => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

// A searched word must appear as a whole word (a plural or singular counts), not inside another word: the 8 Dec trials showed
// "wipes" matching bike fork "Wiper" kits and "kettle" would match "kettlebell". The database query still narrows by LIKE first.
const stem = w => w.replace(/(ss|sh|ch|x|z)es$/, '$1').replace(/([^s])s$/, '$1');
// Plug types are one word: "USB C", "USB-C" and "Type-C" all become "usbc" (likewise "usba"), because the 04:17 trial on 8 Dec
// showed "usb c cable" dropping the one-letter "c" and finding Micro USB and Apple cables too.
export const joinPlugs = s => String(s || '').toLowerCase().replace(/\b(?:usb[\s_-]*(?:type[\s_-]*)?|type[\s_-]*)([abc])\b/g, 'usb$1');
// Two-letter words count: the 14 Dec overnight check found "tv" (an HOURLY_QUERIES search) answered "Type what you're
// looking for." because wordsOf drops words under 3 letters, while the tracker held 40+ in-stock "TV" products. The live
// worker already splits on length > 1 (worker.js). Filler words ("of", "to", "in") are still dropped; words too short for
// the word index (under 3 letters) make the search fall back to the plain database read in indexedIds.
const FILLER = /^(of|to|in|on|at|an|or|by|up|as|is|it)$/;
export const searchWords = q => joinPlugs(q).split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1 && !FILLER.test(w));
export const hasWord = (name, w) => joinPlugs(name).split(/[^\p{L}\p{N}]+/u).some(t => t === w || stem(t) === stem(w) || (w === 'usb' && /^usb[abc]$/.test(t)));
// What the database narrows by first (rank() then checks whole words): a plug word only needs "usb" or "type" in the name.
// Two searched words written as one in a product name count too: the 10:17 "hair dryer" trial on 10 Dec missed Justmylook's
// "Remington On The Go 2000W Compact Travel Hairdryer" (£13.99) and "Power Dry Hairdryer" (£15.95), the two cheapest real dryers,
// because their names say "Hairdryer". So a search also tries each pair of neighbouring words joined ("hairdryer"), at most 3 ways.
export const variantsOf = words => { const out = [words];
  for (let i = 0; i + 1 < words.length && out.length < 4; i++) { const j = words[i] + words[i + 1]; if (j.length <= 24) out.push([...words.slice(0, i), j, ...words.slice(i + 2)]); }
  // A phone named by its kind counts too: the 16:17 "phone case" trial on 10 Dec found only a £55 pouch from 1 shop and missed
  // Biketart's 47 in-stock "MAG Case - iPhone 17" style cases, because their names say "iPhone", not "phone". So "phone" also
  // tries "iphone" and "smartphone" (at most 2 more ways). "headphones" is a different word and is not touched.
  const p = words.findIndex(w => stem(w) === 'phone');
  if (p >= 0) for (const alt of ['iphone', 'smartphone']) out.push(words.map((w, i) => i === p ? alt : w));
  // A bike-mount "Ridecase" is a phone case written as one word: the 16:17 "phone case" trial on 12 Dec showed Biketart's cheapest as
  // a £25.95 MAG Case (£32.95 with delivery) and missed its in-stock "iPhone 11 Ridecase" (£2.95) and "iPhone 11 Pro Max Ridecase"
  // (£3.95). So "phone case" also tries "iphone ridecase" (1 more way); a "Ridecase ... Mount" still goes as a mount.
  const c = words.findIndex(w => stem(w) === 'case');
  if (p >= 0 && c >= 0) out.push(words.map((w, i) => i === p ? 'iphone' : i === c ? 'ridecase' : w));
  // "face" also tries "facial": the 18:17 "face moisturiser" trial on 10 Dec found 18 products, best £10.54, and missed
  // Justmylook's 18 in-stock "Facial Moisturiser" items, the cheapest £4.99 (Biovene) and £6.80 (Palmer's). At most 1 more way.
  const f = words.indexOf('face');
  if (f >= 0) out.push(words.map((w, i) => i === f ? 'facial' : w));
  // "printer ink" also tries "ink cartridge": the 20:17 "printer ink" trial on 10 Dec found nothing, yet Direct Computers and
  // Buy Kingston (both read that evening) had 152 in-stock items named like "Canon PGI-35BK Black Ink Cartridge" (from £13.48),
  // because the names never say "printer". At most 1 more way, and only when "ink" is searched too.
  const pr = words.indexOf('printer');
  if (pr >= 0 && words.includes('ink') && !words.some(w => stem(w) === 'cartridge')) out.push(words.map((w, i) => i === pr ? 'cartridge' : w));
  // An "extension lead" (or extension socket) also tries "surge protector": the 13:17 "extension lead" trial on 12 Dec found
  // nothing, yet Direct Computers had an in-stock "Belkin BSV804AF2M surge protector White 8 AC outlet(s) 2 m" (£45.99), a mains
  // extension lead by another name. At most 1 more way, and only when "extension" comes with "lead" or "socket".
  if (words.includes('extension') && words.some(w => /^(lead|socket)s?$/.test(w))) out.push(['surge', 'protector']);
  return out; };
const likeOf = w => /^usb[abc]$/.test(w) ? null : '%' + stem(w) + '%';

// Word index (8 Dec): without it every search read all ~43,000 tracked rows, about 1 million database reads a day from the
// hourly trial alone. After each tracker run the lab reads the in-stock names once and saves, in 4 lab_cache rows, which
// products contain each word (the database's own row numbers, gaps written in base 36 to keep the rows small). A search then
// reads 1 cache query plus only the products that have every searched word. If the index can't be built, the old full read is used.
const IDX = 'own-index:', SHARDS = 4, MAX_SHARD = 1_800_000;
export const keysOf = name => { const ks = new Set();
  for (const t of joinPlugs(name).split(/[^\p{L}\p{N}]+/u)) { if (t.length < 3) continue; ks.add(stem(t)); if (/^usb[abc]$/.test(t)) ks.add('usb'); }
  return ks; };
export const shardOf = k => k.codePointAt(0) % SHARDS;
const encode = ids => { let last = 0; return ids.map(n => { const d = (n - last).toString(36); last = n; return d; }).join(','); };
const decode = s => { let last = 0; return String(s || '').split(',').filter(Boolean).map(d => (last += parseInt(d, 36))); };
// Build the shards from [{ rid, name }]. Pure, so it can be tested on its own.
export function buildIndex(rows) {
  const map = new Map();
  for (const r of rows) for (const k of keysOf(r.name)) { let a = map.get(k); if (!a) map.set(k, a = []); a.push(Number(r.rid)); }
  const shards = Array.from({ length: SHARDS }, () => ({}));
  for (const [k, ids] of map) shards[shardOf(k)][k] = encode(ids.sort((a, b) => a - b));
  return shards.map(o => JSON.stringify(o));
}
// Merge finished layers into the big shards. A closed layer (20,000 products, never rebuilt again) was still shipped whole
// to every cold search, because layers aren't sharded: on 26 Dec at 19:55 the L0–L2 rows were 1.37MB of the 3.47MB index,
// while a one-word search needs one 0.44–0.64MB shard. A layer's row numbers all come after the shards' (each layer starts
// where the index ended), so a word's lists concatenate already sorted. Null when a merged shard would pass the size cap,
// so the caller keeps the layers instead. Pure, so it can be tested on its own.
export function mergeLayers(shardJsons, layerObjs) {
  const shards = shardJsons.map(s => JSON.parse(s || '{}'));
  for (const o of layerObjs) for (const [k, v] of Object.entries(o)) {
    const sh = shards[shardOf(k)];
    sh[k] = sh[k] ? encode([...decode(sh[k]), ...decode(v)]) : v;
  }
  const out = shards.map(o => JSON.stringify(o));
  return out.some(s => s.length > MAX_SHARD) ? null : out;
}
// Row numbers of products containing every searched word. get(key) gives a word's encoded row numbers (or undefined). Pure.
export function lookupWith(get, words) {
  let out = null;
  for (const w of words) {
    const ids = decode(get(stem(w)));
    out = out ? ids.filter(Set.prototype.has, new Set(out)) : ids;
    if (!out.length) break;
  }
  return out || [];
}
// The same, from the saved shards ({ shardNo: json }); null when a shard is missing. Pure.
export function lookup(shardJson, words) {
  const parsed = {};
  for (const w of words) if (shardJson[shardOf(stem(w))] == null) return null;
  return lookupWith(k => { const n = shardOf(k); return (parsed[n] ??= JSON.parse(shardJson[n]))[k]; }, words);
}
// 13 Dec: the 18:17 and 19:17 hourly searches left no result at all. The tracker's 17:36 run added products, so the index had
// to be rebuilt, and rebuilding it from all 103,234 in-stock products in one go (about 6,000 more than the last rebuild, on
// 12 Dec at 20:17) was more than the free plan lets one hourly run do, so Cloudflare stopped the run before it could save
// anything, and the next run tried again. Now the big index is kept as it is, and products added after it go into small
// extra "layers" of at most 20,000 products each (own-index:L0, L1, …, listed in own-index:layers). Only the newest, unfinished
// layer is rebuilt when new products appear, so a rebuild reads at most 40,000 rows. Products that sell out stay in the index
// but are left out by the search itself (it only shows products in stock). The whole index is built in one go only when
// there is none yet and at most 60,000 products are in stock; otherwise the search falls back to the plain database read.
const LAYER_MAX = 20_000, FULL_MAX = 60_000;
export function addLayers(layers, rows, start, upTo, complete) {
  const keep = layers.filter(l => l.from < start), out = [...keep];
  let from = start;
  for (let i = 0; i < rows.length || (!rows.length && i === 0); i += LAYER_MAX) {
    const chunk = rows.slice(i, i + LAYER_MAX), last = i + LAYER_MAX >= rows.length;
    const to = last ? (complete ? upTo : Number(chunk[chunk.length - 1]?.rid) || from) : Number(chunk[chunk.length - 1].rid);
    out.push({ from, to, products: chunk.length, data: JSON.stringify(Object.fromEntries(buildIndex(chunk).flatMap(j => Object.entries(JSON.parse(j))))) });
    from = to;
  }
  return out;
}
// The index rows, kept in this Worker's memory between searches. Shipping them from the database is the own engine's real
// cost, not the SQL: on 26 Dec, after the reads were already combined, the 18:18 "toaster" speed trial still timed the own
// engine at 1677ms (the live search's whole wait, against 86ms for "coffee machine" at 17:17) — a one-word search moves
// about 1.9MB of index out of the database (measured: own-index:0 + the three L rows + meta + layers), and how long that
// takes swings with where Cloudflare runs the Worker. The copy is reused for OWN_IDX_CACHE_MS (set in wrangler.toml,
// 5 minutes — the sprint's ceiling for staleness); the newest product number is still read fresh every search, so new
// products keep triggering the layer rebuild, which also refreshes this copy. Off (0) when the variable isn't set, so
// tests see every database change at once. The copy holds only the shards searches have needed so far (19:55, 26 Dec:
// fetching all four shipped ~1.6MB a one-word cold search never looked at); a search whose words hash to a shard the
// copy lacks fetches just that shard, in the same read as the newest product number, and it joins the copy.
let IDX_MEM = { t: 0, got: null };
async function indexedIds(env, words) {
  // The index only holds words of 3+ letters (keysOf), so a search with a shorter word ("tv") can't use it: fall back
  // to the plain LIKE read rather than wrongly answering "nothing found" from an index that never held the word (14 Dec).
  if (words.some(w => stem(w).length < 3)) return { ids: null };
  const vs = variantsOf(words);
  const need = [...new Set(vs.flat().map(w => shardOf(stem(w))))];
  const q = (sql, ...a) => env.DB.prepare(sql).bind(...a).all().then(r => r.results || []);
  const ttl = Number(env.OWN_IDX_CACHE_MS ?? 0);
  let got, maxRid;
  if (ttl && IDX_MEM.got && Date.now() - IDX_MEM.t < ttl) {
    // The memory copy may lack a shard this search's words need (it holds only what earlier searches fetched), so the
    // newest-product read also brings any missing shard rows and they join the copy for the next search.
    got = IDX_MEM.got;
    const want = need.map(n => IDX + n).filter(k => got[k] == null);
    const rows = await q(`SELECT k, v FROM lab_cache WHERE k IN (SELECT value FROM json_each(?))
      UNION ALL SELECT '!maxRid', CAST(MAX(rowid) AS TEXT) FROM tracked_products`, JSON.stringify(want));
    maxRid = 0;
    for (const r of rows) { if (r.k === '!maxRid') maxRid = Number(r.v) || 0; else got[r.k] = r.v; }
  } else {
    // One read brings everything the index needs: meta, the layers list, the shard rows this search's words hash to
    // (a 19:55 size read on 26 Dec put the index at 3.47MB — shards 0.44 to 0.64MB each, 2.10MB in all, layers L0–L2
    // 1.37MB — and a one-word search needs one shard, so fetching all four shipped ~1.6MB it never looked at), every
    // layer row (a layer isn't sharded, so a search reads them all a few lines down; the merge below folds closed
    // layers into the shards, so at most the one open layer remains here) and the newest product number.
    // Until 26 Dec these were 3 reads one after another, and the 16:18 "perfume" speed trial that day showed the own
    // engine as the live search's slowest source (1141ms, the whole wait): most of it was database reads queuing behind
    // one another. GLOB is case-sensitive, so 'own-index:L*' takes the L0, L1… layer rows and not 'own-index:layers'.
    const keys = [IDX + 'meta', IDX + 'layers', ...need.map(n => IDX + n)];
    const first = await q(`SELECT k, v FROM lab_cache WHERE k IN (${keys.map(() => '?').join(',')}) OR k GLOB '${IDX}L*'
      UNION ALL SELECT '!maxRid', CAST(MAX(rowid) AS TEXT) FROM tracked_products`, ...keys);
    got = Object.fromEntries(first.map(r => [r.k, r.v]));
    maxRid = Number(got['!maxRid']) || 0;
    delete got['!maxRid'];
    IDX_MEM = { t: Date.now(), got };
  }
  let meta = null, layers = []; try { meta = JSON.parse(got[IDX + 'meta'] || 'null'); layers = JSON.parse(got[IDX + 'layers'] || '[]'); } catch {}
  if (meta && !(meta.maxRid >= 0)) meta = null;
  if (!meta) layers = [];
  const now = new Date().toISOString();
  const put = (k, v) => env.DB.prepare('INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES (?, ?, ?)').bind(k, now, v);
  // If the database is refusing saves (the free plan's daily limit), a fresh index still works from memory for this search;
  // it just isn't kept, and is rebuilt on the next search until a save succeeds.
  const save = async stmts => { try { if (env.DB.batch) await env.DB.batch(stmts); else for (const st of stmts) await st.run(); } catch {} };
  let built = false, layerData = {};
  if (!meta) {
    const n = Number((await q("SELECT COUNT(*) AS n FROM tracked_products WHERE stock = 'in'"))[0]?.n) || 0;
    if (n > FULL_MAX) return { ids: null };
    const rows = await q("SELECT rowid AS rid, name FROM tracked_products WHERE stock = 'in' AND rowid <= ?", maxRid);
    const shards = buildIndex(rows);
    if (shards.some(s => s.length > MAX_SHARD)) return { ids: null };
    meta = { built: now, maxRid, products: rows.length, bytes: shards.reduce((a, s) => a + s.length, 0) };
    await save([...shards.map((v, i) => put(IDX + i, v)), put(IDX + 'meta', JSON.stringify(meta)), put(IDX + 'layers', '[]')]);
    shards.forEach((v, i) => { got[IDX + i] = v; }); got[IDX + 'meta'] = JSON.stringify(meta); got[IDX + 'layers'] = '[]'; built = true;
  } else {
    const top = layers.length ? layers[layers.length - 1].to : meta.maxRid;
    if (maxRid > top) {
      const open = layers.length && layers[layers.length - 1].products < LAYER_MAX ? layers[layers.length - 1] : null, start = open ? open.from : top;
      const rows = await q("SELECT rowid AS rid, name FROM tracked_products WHERE stock = 'in' AND rowid > ? AND rowid <= ? ORDER BY rowid LIMIT ?", start, maxRid, 2 * LAYER_MAX);
      const fresh = addLayers(layers, rows, start, maxRid, rows.length < 2 * LAYER_MAX);
      const firstNew = layers.filter(l => l.from < start).length;
      fresh.slice(firstNew).forEach((l, j) => { layerData[firstNew + j] = l.data; });
      layers = fresh.map(({ data, ...l }) => l);
      await save([...Object.entries(layerData).map(([i, v]) => put(IDX + 'L' + i, v)), put(IDX + 'layers', JSON.stringify(layers))]);
      got[IDX + 'layers'] = JSON.stringify(layers); for (const [i, v] of Object.entries(layerData)) got[IDX + 'L' + i] = v;
      built = true;
    }
  }
  // Layers rebuilt this search (layerData already set) are newer than the first read's rows, so ??= keeps them.
  layers.forEach((_, i) => { layerData[i] ??= got[IDX + 'L' + i]; });
  const missing = layers.map((_, i) => i).filter(i => layerData[i] == null);
  if (missing.length) for (const r of await q(`SELECT k, v FROM lab_cache WHERE k IN (${missing.map(() => '?').join(',')})`, ...missing.map(i => IDX + 'L' + i))) { layerData[Number(r.k.slice(IDX.length + 1))] = r.v; got[r.k] = r.v; }
  if (missing.some(i => layerData[i] == null)) return { ids: null };
  // Closed layers are folded into the shards (mergeLayers above), so cold searches stop reading them. Merging needs every
  // shard, so it fetches the ones this search's words didn't; that read happens only while a closed layer exists — once the
  // merge saves, its L rows are deleted and the remaining open layer (if any) becomes L0 — not on ordinary searches.
  const openN = layers.length && layers[layers.length - 1].products < LAYER_MAX ? 1 : 0;
  if (layers.length > openN) {
    const want = Array.from({ length: SHARDS }, (_, n) => n).filter(n => got[IDX + n] == null);
    if (want.length) for (const r of await q(`SELECT k, v FROM lab_cache WHERE k IN (${want.map(() => '?').join(',')})`, ...want.map(n => IDX + n))) got[r.k] = r.v;
    const all = Array.from({ length: SHARDS }, (_, n) => got[IDX + n]);
    const closed = layers.slice(0, layers.length - openN);
    const merged = all.every(v => v != null) ? mergeLayers(all, closed.map((_, i) => JSON.parse(layerData[i] || '{}'))) : null;
    if (merged) {
      meta = { ...meta, maxRid: closed[closed.length - 1].to, products: (meta.products || 0) + closed.reduce((a, l) => a + (l.products || 0), 0), bytes: merged.reduce((a, s) => a + s.length, 0) };
      const openLayers = openN ? [layers[layers.length - 1]] : [], openData = openN ? layerData[layers.length - 1] : null;
      const del = k => env.DB.prepare('DELETE FROM lab_cache WHERE k = ?').bind(k);
      await save([...merged.map((v, i) => put(IDX + i, v)), put(IDX + 'meta', JSON.stringify(meta)), put(IDX + 'layers', JSON.stringify(openLayers)),
        ...(openN ? [put(IDX + 'L0', openData)] : [del(IDX + 'L0')]), ...layers.slice(1).map((_, i) => del(IDX + 'L' + (i + 1)))]);
      merged.forEach((v, i) => { got[IDX + i] = v; });
      got[IDX + 'meta'] = JSON.stringify(meta); got[IDX + 'layers'] = JSON.stringify(openLayers);
      for (let i = 0; i < layers.length; i++) delete got[IDX + 'L' + i];
      if (openN) got[IDX + 'L0'] = openData;
      layers = openLayers; layerData = openN ? { 0: openData } : {};
    }
  }
  const shardJson = Object.fromEntries(need.map(n => [n, got[IDX + n]])), layerObjs = layers.map((_, i) => JSON.parse(layerData[i] || '{}')), ids = new Set();
  for (const v of vs) {
    const x = lookup(shardJson, v); if (x == null) return { ids: null }; x.forEach(n => ids.add(n));
    for (const o of layerObjs) lookupWith(k => o[k], v).forEach(n => ids.add(n));
  }
  return { ids: [...ids].sort((a, b) => a - b), built, layers: layers.length };
}

// When a cable or lead is searched for, a product that is really a hub, a dock or a drive copier with a cable built in, or a
// video cable (HDMI, DisplayPort, DVI, VGA), is a different thing unless that word was searched too: the 04:17 "usb c cable"
// trial on 10 Dec listed a 3-port USB-C hub (£40.42) and a USB-C to DisplayPort cable (£42.39) among 12 results.
const OTHER_THING = /\b(hubs?|docks?|docking|duplicators?|cloners?|displayport|hdmi|dvi|vga)\b/g;
// When a speaker is searched for, a speaker built into a ceiling or wall is a different thing unless "ceiling" or "wall" was
// searched too: the 08:17 "bluetooth speaker" trial on 10 Dec put a £189 Lithe Audio Bluetooth ceiling speaker first, ahead of
// portable speakers, because it was the only cheap one with a known next-day delivery.
// A hot water bottle is a different thing from a water bottle unless "hot" was searched: the same trial listed two.
const HOT_BOTTLE = /\bhot[\s-]*water[\s-]*bottles?\b/;
const FITTED = /\b(?:in[\s-]*)?(ceiling|wall)[\s-]*(?:mount(?:ed)?\s+)?speakers?\b/g;
// A studio monitor is a speaker, not a screen: the 21:17 "kids headphones" trial on 30 Dec (parts-not-products, probe
// "monitor") found "Gemini Sound SMX-3BT 100W Bluetooth Studio Monitor Speakers" (£67.00) among Vefra Direct's real
// computer monitors. "Monitor" searched on its own means the display, and the audio trade's own name for these speakers
// is "studio monitor" / "monitor speakers", so a name saying either is a different product there. It still shows when
// the shopper types what it is: "studio monitor", "monitor speakers" or "audio monitor" all keep it real.
const SPEAKER_MONITOR = /\b(?:studio\s+monitors?|monitor\s+speakers?)\b/;
export const speakerNotMonitor = (n, words) => words.some(w => /^monitors?$/.test(w))
  && !words.some(w => /^(studio|speakers?|audio)$/.test(w)) && SPEAKER_MONITOR.test(n);
// A toy version is a different thing unless a toy was searched: the same "kettle" trial listed Le Toy Van's wooden toy kettles
// (£14.21 and £15) among the kettles. It counts as a toy when the name says "toy <searched word>" or comes from Le Toy Van.
const TOY_WORDS = /^(toys?|kids?|childs?|children|play|wooden|pretend)$/;
export const isToyOf = (n, words) => !words.some(w => TOY_WORDS.test(w))
  && (/\ble toy van\b/.test(n) || [...n.matchAll(/\btoy\s+([\p{L}\p{N}]+)/gu)].some(m => words.some(w => stem(w) === stem(m[1]))));
// When a candle is searched for, "Candle" in a brand name (Yankee Candle, "... Candle Company") doesn't make a product a candle:
// the 14:17 "scented candle" trial on 11 Dec could match Yankee Candle car air fresheners, scent plug refills and wax melts, and
// 75 of the 231 Yankee Candle products the tracker holds are reed diffusers, car jars, plug-ins or advent calendars. Tea lights and
// votives still count. Sulphur candles (for fumigating stables) are a different thing unless "sulphur" was searched.
const CANDLE_BRAND = /\byankee\s+candles?\b|\b[\p{L}'&]+(?:\s+[\p{L}'&]+)?\s+candles?\s+(?:company|co\.?)(?=\s|$)/gu;
const CANDLE_KIND = /\b(candles?|tea[\s-]*lights?|tealights?|votives?)\b/;
export const notACandle = (n, words) => words.some(w => /^candles?$/.test(w))
  && ((/\bsulph?ur\s+candles?\b/.test(n) && !words.some(w => /^sulph?ur$/.test(w))) || !CANDLE_KIND.test(n.replace(CANDLE_BRAND, ' ')));
// A flavour or scent word searched on its own means the thing itself, not something else that tastes, smells or looks like it:
// the 23:17 "matcha" trial on 11 Dec put a £1.50 "Super Matcha Pore Care Mask" (£5.49 with delivery) first, and 21 of the 46
// in-stock "matcha" products were face masks, toners, lip balm, a lubricant, candles, a perfume, gummies, T-shirts, a crib or
// whisks and bowls, while The Tea Makers had matcha powder from £2.95. So when a flavour word is searched, a product whose name
// also names one of these other kinds is left out unless that kind was searched too ("matcha whisk", "vanilla candle").
const FLAVOUR = /^(matcha|vanilla|coconut|strawberr(?:y|ies)|lavender|mint|peppermint|chocolate|coffee|caramel|lemon|cherr(?:y|ies)|mango|honey|aloe|avocado|cinnamon|ginger|peach|raspberr(?:y|ies)|watermelon|pistachio|hazelnut)$/;
const OTHER_KIND = /\b(masks?|toners?|balms?|lubricants?|gels?|creams?|serums?|cleansers?|cleansing|foams?|polish|parfum|perfumes?|toilette|candles?|t-shirts?|tees?|hoodies?|socks?|cribs?|gummies|macarons?|supplements?|sun|shampoos?|conditioners?|soaps?|wash|lotions?|scrubs?|wax|melts?|whisks?|spoons?|bowls?|holders?|chashaku|chasen|mugs?)\b/g;
export const flavourOnly = (n, words) => words.some(w => FLAVOUR.test(w))
  && (n.match(OTHER_KIND) || []).some(t => !words.some(w => stem(w) === stem(t.replace(/-/g, '')) || stem(w.replace(/-/g, '')) === stem(t.replace(/-/g, ''))));
// An HDMI cable search means a plain full-size HDMI to HDMI cable: the 00:17 "hdmi cable" trial on 12 Dec could list "Manhattan
// USB-C to HDMI Cable" (£25.46) and a StarTech "USB C to HDMI" adapter cable (£37.82), Mini and Micro HDMI camera cables (£13.48 to
// £24.99) and a male-to-female HDMI extension among the 30, none of which fit a TV and a games console. Each stays when its own
// word is searched too ("usb c to hdmi cable", "mini hdmi cable", "hdmi extension cable").
const HDMI_OTHER = /\b(usb[\s-]*c|type[\s-]*c|thunderbolt|lightning|mini|micro|extension|extender)\b/g;
export const notPlainHdmi = (n, words) => words.includes('hdmi') && words.some(w => /^(cable|lead)s?$/.test(w))
  && (n.match(HDMI_OTHER) || []).some(t => { const k = t.replace(/[\s-]+/g, ''); const ws = words.map(w => w.replace(/-/g, ''));
    return k === 'usbc' || k === 'typec' ? !(ws.includes('usbc') || ws.includes('typec') || (ws.includes('usb') && (ws.includes('c') || ws.includes('typec'))))
      : k === 'extender' ? !ws.some(w => /^exten/.test(w)) : !ws.some(w => stem(w) === stem(k)); });
// A spare part or lead made for the searched item is not the item: the 01:17 "kettle" trial on 12 Dec could match Magic Vision's
// "Smeg KLF03 Spout Mesh Grill Filter for KLF03 Kettle" (£11.95) and "Power Base Plate for KLF03 Kettle" (£49.95 to £59.95), and
// "Kettle Lead" computer power cables from Direct Computers (£12.99) and Buy Kingston (£15.42). So a product whose name only names
// the searched word just after "for" (with at most two words between), and never before it, is left out; so is "<searched word>
// lead / cable / cord / plug" unless a lead, cable, cord or plug was searched too. "Smeg Mini Kettle for travel" still shows.
// 14 Dec 01:05 live check: Direct Computers' "Wenger PlayerOne 17 Laptop BP Black" (a backpack, abbreviated BP)
// passed for a laptop. "bp" right after the searched word counts like "bag"; a search for "bp" itself still finds it.
// 14 Dec overnight sweep: Direct Computers' "Origin Storage Basic Dual Monitor Arm with VESA 75x75 and 100x100" (£38.99)
// passed for a monitor and would have topped the list. "arm" right after the searched word counts the same way;
// "monitor arm" searched itself still finds it. ("arm" is not a general accessory word: laptop names say "ARM-based".)
// 14 Dec 04:50 dawn sweep: "LeMieux Cushioned Trainer Socks" passed for trainers, "Knitted Pink Bear Pram Toy" and an
// "Activity Pram Book" for a pram, a "Dog Toy" for dog food. Socks, toys and books made FOR the searched thing are not
// the thing; searching for socks, toys or books still finds them.
// 23 Dec 19:18 "extension lead" trial: "ProperAV Extension Lead Clamp for Mobile Desk Trolley Workstations" (£9.99, Maplin)
// ranked among the leads, because the whole "<searched word> lead / cable / …" rule was skipped whenever a lead was searched.
// Now each trailing word is judged on its own: "Extension Lead Clamp" is a part (the clamp wasn't searched), while
// "Extension Cable Lead" is the lead itself (a lead, cable or cord searched counts for the other two, same as lib.js).
// "clamps" joins the trailing words; a "Clamp-On Desk Lamp" is safe (nothing searched comes just before "clamp").
// 31 Dec 01:4x overnight rank sweep for "watch": the "for" branch's two-word window was too narrow — FoneFunShop's
// "Rear Housing For Series 4 Apple Watch 44MM GPS Cellular LTE A2008" (£78, a spare back casing) ranked 7th and its
// "iBus S2 Tool For MFC Dongle Flash Apple Watch S2 & S3" (£143, a repair tool) 9th among real watches, because three
// and four words sit between "for" and "watch". Now up to four words count; a name saying the word before "for" still stays real.
// The same night's "foundation" sweep put "250g Galvanised Steel Foundation Wire" (£4.99, Simon The Beekeeper — wire
// for fixing beeswax sheets into frames) first, under real makeup foundations from £6.74, so "wires?" joins the
// trailing words; searching "foundation wire" or "wire" still finds it.
// 31 Dec 05:17 "printer" probe (parts-not-products, lab_runs 3085): "CLEVERCLOGS Printer Head Kit" (£19.94, a set of
// replacement printheads) ranked among Vefra Direct's real printers. A head named after the searched thing is its
// spare (printer head, mop head, razor head), so "heads?" joins the trailing words; searching "head", "shower head"
// or "brush head" types the word and keeps real heads real.
// 31 Dec 02:17 "christmas tree" probe (theme-not-item, 06:50 sprint read of lab_runs): "Golden Mirror Acrylic Christmas
// Tree Ornaments DIY Hanging Decorations - 20PCS" (£9.00), a "DIY Christmas Tree Craft Kit Handmade Ornaments" (£11.00)
// and a "Christmas Tree Garland Banner" (£11.00) passed for the tree itself. Ornaments and a garland named after the
// searched thing hang ON it — they are not it — so "ornaments?" and "garlands?" join the trailing words; searching
// "ornaments", "christmas garland" or "tree ornaments" types the word and still finds them.
const CABLEISH = /^(leads?|cables?|cords?)$/;
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const partFor = (n, words) => {
  // "gift" and "set" name a bundle, not the thing in it (1 Jan 2027 02:5x D1 sweep): "Barbour Fragrance for Her Trio
  // Gift Set" read as made-for-the-thing for "perfume gift set" because "gift" sat after "for". Same rule as the live copy.
  const key = words.filter(w => w.length > 1 && !/^(for|the|and|with|gift|sets?)$/.test(w));
  if (!key.length) return false;
  const has = (s, w) => new RegExp(`(?<![\\p{L}\\p{N}])${esc(w)}(?:e?s)?(?![\\p{L}\\p{N}])`, 'u').test(s);
  const askedFor = t => words.some(w => stem(w) === stem(t)) || (CABLEISH.test(t) && words.some(w => CABLEISH.test(w)));
  for (const w of key) {
    const trail = [...n.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${esc(w.replace(/([^s])s$/, '$1'))}(?:e?s)?\\s+(leads?|cables?|cords?|plugs?|bps?|arms?|socks?|toys?|books?|clamps?|wires?|heads?|ornaments?|garlands?)\\b`, 'gu'))];
    if (trail.some(m => !askedFor(m[1]))) return true;
  }
  const f = n.search(/\bfor\b/);
  if (f >= 0) {
    const before = n.slice(0, f), after = n.slice(f);
    if (!key.some(w => has(before, w))
      && key.some(w => new RegExp(`^for\\s+(?:\\S*[\\p{L}\\p{N}]\\S*\\s+){0,4}${esc(w)}(?:e?s)?(?![\\p{L}\\p{N}])`, 'u').test(after))) return true;
  }
  // A thing used *in* the searched item is not the item: the 14 Dec overnight sweep found "2 Lakeland Toastabags -
  // Toasted Sandwiches In A Toaster" (£6.66) would have been the cheapest "toaster". A name whose only mention of the
  // searched word comes just after "in a / in an / in the" is about something that goes in it. "Architect Kettle in
  // Grey" still shows: "in" there isn't followed by an article, and "Kettle" also comes before it.
  const g = n.search(/\bin\s+(?:a|an|the)\s/);
  if (g < 0) return false;
  return !key.some(w => has(n.slice(0, g), w))
    && key.some(w => new RegExp(`^in\\s+(?:a|an|the)\\s+(?:\\S*[\\p{L}\\p{N}]\\S*\\s+){0,1}${esc(w)}(?:e?s)?(?![\\p{L}\\p{N}])`, 'u').test(n.slice(g)));
};
// A USB-C cable search means a cable for charging or data: the 04:17 "usb c cable" trial on 12 Dec could list a Belkin 3.5mm
// audio cable (£36.99), a StarTech USB-C to Parallel Printer Cable (£48.10) and a USB-C to Ethernet adapter among 36 results, none of
// which charge a phone or laptop. Each still shows when its own word is searched ("usb c audio cable", "usb c ethernet").
const USBC_OTHER = /\b(audio|aux|3\.5\s?mm|headphones?|parallel|serial|rs-?232|ethernet|rj-?45|gigabit)\b/g;
export const notPlainUsbC = (n, words) => words.includes('usbc') && words.some(w => /^(cable|lead)s?$/.test(w))
  && (n.match(USBC_OTHER) || []).some(t => { const k = t.replace(/[\s.-]+/g, '');
    const group = /^(audio|aux|35mm|headphones?)$/.test(k) ? /^(audio|aux|3\.?5\s?mm|35mm|jack|headphones?)$/ : /^(ethernet|rj45|gigabit)$/.test(k) ? /^(ethernet|rj-?45|gigabit|network|lan)$/ : /^(parallel|serial|rs-?232)$/;
    return !words.some(w => group.test(w)); });
// A sunscreen search means sun protection for skin, not a lip balm with an SPF: the 09:17 "sunscreen" trial on 12 Dec put Sun Bum's
// "Original Sunscreen Lip Balm SPF30 4.25g" (£3.95, £7.94 with delivery) first, ahead of real sunscreens such as Altruist SPF50
// 100ml (£4.75). So when sunscreen, sun cream, sun lotion or SPF is searched, a lip product is left out unless "lip" was searched.
const SUNCARE = /^(sunscreens?|suncreams?|sunblocks?|spf\d*)$/;
export const lipNotSun = (n, words) => (words.some(w => SUNCARE.test(w)) || (words.includes('sun') && words.some(w => /^(creams?|lotions?|blocks?)$/.test(w))))
  && !words.some(w => /^lips?$/.test(w)) && /\blips?\b/.test(n);
// A collectible figure of a thing is not the thing: the 14 Dec overnight sweep found "McFarlane Outcast Action Figure TV
// Sidney" (£2.00) and "Funko POP! TV: Futurama - Zapp Brannigan" (£8.00) would have been the two cheapest results for "tv"
// once two-letter searches work. They still show when a figure is what was searched ("funko", "action figure", "toy").
const FIGURE = /\baction\s+figures?\b|\bfunko\b/;
export const isFigureOf = (n, words) => FIGURE.test(n) && !words.some(w => /^(figures?|funko|pop|toys?)$/.test(w));
// A slogan uses the searched word as a verb: the same sweep found "Watch Me Grow Photo Blanket, Black/White" (£4.00)
// would have been the cheapest "watch". A searched word whose every mention in the name comes right before "me" is a
// verb ("Watch Me Grow"), not the thing. A real watch names itself somewhere else in the name too, so it still shows.
export const verbNotThing = (n, words) => words.some(w => {
  const ms = [...n.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${esc(w)}(?:e?s)?(?![\\p{L}\\p{N}])`, 'gu'))];
  return ms.length > 0 && ms.every(m => /^\s+me(?![\p{L}\p{N}])/u.test(n.slice(m.index + m[0].length)));
});
// A "set up kit" mounts or installs the thing, it isn't the thing: the same sweep found "Maplin Dual Monitor Set Up Kit"
// (£51.18, two mounting arms) passing for a monitor. It still shows when a kit is what was searched.
const SETUP_KIT = /\b(?:set[\s-]?up|setup|mounting|installation)\s+kits?\b/;
// "Trainers" (the shoes) are a plural-only name: the 21:17 "trainers" trial on 28 Dec badged "Fitness Mad Safety
// Resistance Trainer Medium - Blue" (£11.00, Central Sports) "Lowest price in 16 days" — an exercise band, not a shoe.
// A 28 Dec read of tracked_products showed shops name the shoes in the plural (HOKA, New Balance, Givenchy, UGG,
// Shires — all "Trainers"), while the machines are one "Trainer" ("Turbo Trainer", "Mag trainer", "Resistance Trainer")
// and "Trainer Socks" are socks. So a "trainers" search needs the plural word in the name, unless the singular stands
// right after a word that was also searched ("turbo trainers" still finds a "Turbo Trainer"). The measured cost on that
// read: 2 singular-named shoes of ~40 trainer rows ("LeMieux Trax Waterproof Trainer", "Proterrain Elevate Waterproof
// Trainer") drop too — a fair trade against exercise machines outranking the shoes. Entries here must end in a plain
// "s" whose singular names a different product.
const PLURAL_ONLY = ['trainers'];
export const pluralNotSingular = (n, words) => words.some(w => PLURAL_ONLY.includes(w)
  && !new RegExp(`(?<![\\p{L}\\p{N}])${w}(?![\\p{L}\\p{N}])`, 'u').test(n)
  && ![...n.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])([\\p{L}\\p{N}]+)[\\s-]+${stem(w)}(?![\\p{L}\\p{N}])`, 'gu'))]
    .some(m => words.some(q => stem(q) === stem(m[1]))));
export const otherThing = (name, words) => {
  const n = String(name || '').toLowerCase();
  if (isFigureOf(n, words)) return true;
  if (verbNotThing(n, words)) return true;
  if (pluralNotSingular(n, words)) return true;
  if (SETUP_KIT.test(n) && !words.some(w => /^kits?$/.test(w))) return true;
  if (lipNotSun(n, words)) return true;
  if (isToyOf(n, words)) return true;
  if (partFor(n, words)) return true;
  if (notPlainHdmi(n, words)) return true;
  if (notPlainUsbC(n, words)) return true;
  if (flavourOnly(n, words)) return true;
  if (notACandle(n, words)) return true;
  if (words.some(w => /^bottles?$/.test(w)) && !words.includes('hot') && HOT_BOTTLE.test(n)) return true;
  if (words.some(w => /^speakers?$/.test(w)) && [...n.matchAll(FITTED)].some(m => !words.some(w => stem(w) === m[1]))) return true;
  if (speakerNotMonitor(n, words)) return true;
  return words.some(w => /^(cable|lead)s?$/.test(w))
    && (n.match(OTHER_THING) || []).some(t => !words.some(w => stem(w) === stem(t) || (t === 'docking' && stem(w) === 'dock')));
};

// Things made to go with the searched item (a cleaner, moulds, a cookbook, spare bungs or skewers) are not the item unless that word
// was searched: the 06:17 "air fryer" trial on 10 Dec put "Air Fryer Cleaner 500ml" (£9.16 with delivery) first, ahead of real
// air fryers from £49.99, with silicone moulds and cookbooks among the 18 results. A cleaner that is itself a machine (vacuum,
// steam, carpet, window, floor) still counts as the item.
// Likewise an attachment, nozzle, diffuser or concentrator made for the item: the 10:17 "hair dryer" trial on 10 Dec put a £4.99
// "Wahl Professional Afro One Pik Hair Dryer Attachment" (£8.98 with delivery) first, ahead of real hair dryers from £13.99.
// And a brush, cage or bolts made for it: the 12:17 "water bottle" trial on 10 Dec listed Lakeland's "LoofCo Water Bottle Brush" and
// Biketart's "Water Bottle Cage Bolts" among the bottles.
// And an amplifier or DAC made for it: the 15:17 "headphones" trial on 10 Dec counted 5 of Peter Tyson's "Headphone Amplifier" and
// "DAC & Headphone Amp" boxes (£49 to £1,299) among the headphones. "amp" alone is left alone: it is also a bike light and a dart name.
// And descaler sachets made for it: the 01:17 "kettle" trial on 11 Dec put Lakeland's "3 Quickshine Kettle Limescale Descaler
// Sachets" (£9.99 with delivery) first, ahead of real kettles from £25.00. ("Sachets" alone is not a sign: the 23:17 "matcha" trial
// on 11 Dec showed it hid The Tea Makers' £2.95 "Ceremonial Matcha Powder Sachet"; "descaler" already catches the kettle case.)
const GOES_WITH = /\b(cleaners?|cleaning|cookbooks?|recipes?|moulds?|molds?|bungs?|skewers?|attachments?|nozzles?|diffusers?|concentrators?|brush|brushes|cages?|bolts?|amplifiers?|dacs?|descalers?|descaling)\b/g;
const MACHINE_CLEANER = /\b(vacuum|steam|carpet|window|floor|pool)\s+cleaners?\b/;
export const goesWith = (name, words) => {
  const n = String(name || '').toLowerCase();
  return (n.match(GOES_WITH) || []).some(t => !words.some(w => stem(w) === stem(t)) && !(/^cleaner/.test(t) && MACHINE_CLEANER.test(n)));
};

// Lakeland's product pages give the tracker its price before VAT: on 10 Dec, 2,406 of its 2,934 in-stock prices became an ordinary
// shop price (.99, .95, .50 or .00) once 20% VAT was added, against 440 as read (other shops: well under half). A kettle read as
// £20.83 is £25.00 at the till, so for these shops a price that only looks right with VAT added is shown with VAT added.
// 12 Dec 15:35: the 15:17 "headphones" trial's best was Hifi Headphones at £10.83, which is £13.00 at the till. Of in-stock prices,
// Hifi Headphones has 357 of 409 that look like a shop price only once VAT is added (115 as read), and Double Top Darts 1,169 of
// 2,541 (291 as read); every other tracked shop with 20+ products looks right as read. So both are treated like Lakeland.
const BEFORE_VAT = new Set(['lakeland', 'hifiheadphones', 'doubletopdarts']);
const RETAIL_PENCE = [99, 95, 50, 0];
export const vatFix = (shop, price) => {
  if (!BEFORE_VAT.has(shop) || !(price > 0)) return 1;
  const inc = Math.round(price * 120) / 100;
  return RETAIL_PENCE.includes(Math.round(inc * 100) % 100) && !RETAIL_PENCE.includes(Math.round(price * 100) % 100) ? 1.2 : 1;
};

// A basket, tray, lid or handle named just before the searched words describes the item, not a spare: the 06:17 "air fryer" trial on
// 12 Dec missed Lakeland's "Adjustable Basket 9L Air Fryer" (£109.99 with VAT) because "basket" counts as an accessory word. So when
// the name ends with the searched words (a " - code" or colour after a dash aside), its only accessory words are basket, tray, lid
// or handle, and it says nothing like spare, replacement or "for", it is the item. "Lakeland Non-Stick Air Fryer Basket" still goes.
const DESCRIBES = /^(baskets?|trays?|lids?|handles?)$/;
export const describedItem = (name, words) => {
  const n = String(name || '').toLowerCase().split(/\s+[-–]\s+/)[0].replace(/[^\p{L}\p{N}]+$/u, '');
  if (!words.length || /\b(for|spare|spares|replacement|part|parts|accessory|accessories)\b/.test(n)) return false;
  const tail = words.map(w => `${esc(w)}(?:e?s)?`).join('[\\s-]+');
  if (!new RegExp(`(?<![\\p{L}\\p{N}])${tail}$`, 'u').test(n)) return false;
  const acc = (n.match(/\b(case|cases|cover|covers|cable|cables|lead|leads|charger|chargers|charging|controller|strap|protector|skin|stand|mount|adapter|refill|sleeve|holder|bag|grip|dock|tips|decal|sticker|compatible|feet|foot|rack|racks|liner|liners|paper|tray|trays|basket|baskets|mat|mats|pad|pads|lid|lids|knob|knobs|handle|handles|seal|gasket|filter|filters|insert|inserts)\b/g) || [])
    .filter(w => !words.some(q => q === w || q + 's' === w || q === w + 's'));
  return acc.length > 0 && acc.every(w => DESCRIBES.test(w));
};

// Rank tracked rows for a search. Pure, so it can be tested on its own.
export function rank(rows, q, now = londonNow()) {
  const words = searchWords(q); if (!words.length) return [];
  const vs = variantsOf(words), out = [];
  for (const raw of rows) {
    const k = vatFix(raw.shop, raw.price), up = v => (v > 0 ? Math.round(v * k * 100) / 100 : v);
    const r = k === 1 ? raw : { ...raw, price: up(raw.price), was: up(raw.was), prev: up(raw.prev) };
    const mv = vs.find(v => v.every(w => hasWord(r.name, w))); if (!mv) continue;
    if (otherThing(r.name, words) || goesWith(r.name, words)) continue;
    // A word that only a tried way brings in (the "protector" of "surge protector") is what was asked for, not an accessory.
    const aw = mv === words ? words : [...words, ...mv.filter(w => !words.includes(w))];
    // A "charging cable" is the cable itself, not an accessory, when a cable or lead is what was searched for. Likewise "Wireless
    // charging" describes a charger when a charger is searched: the 07:17 "phone charger" trial on 12 Dec showed 3 of 8 real chargers
    // from Direct Computers and left out 5 Belkin and HYPER wireless phone chargers (£33.99 to £152.99) for the word "charging".
    if (!describedItem(r.name, aw) && isAccessory(words.some(w => /^(cable|lead|charger)s?$/.test(w)) ? String(r.name || '').replace(/\bcharging\b/gi, '') : r.name, aw)) continue;
    // A shop with no stated cut-off is assumed to dispatch orders placed by noon, and the day is marked "probably".
    // A delivery charge given as a range ("from £2.99", "£4.59 to £7.99") makes the total a "from" total.
    const fee = feeOf(r.fee, r.price), a = r.delivery === 'next_day' || r.delivery === 'same_day' ? arrival(r.delivery, r.cutoff || '12:00', '1,2,3,4,5', now) : null;
    const feeFrom = fee > 0 && /\bfrom\b|\bto\b|-|–/i.test(String(r.fee || '').split(/,|;/)[0]);
    out.push({ shop: cleanText(r.shop_name, 60), shopId: r.shop, name: cleanText(r.name, 140), price: r.price, fee, total: Math.round((r.price + (fee ?? 0)) * 100) / 100, feeKnown: fee != null, feeFrom,
      arrives: a ? a.date : null, arrivesLabel: a ? (r.cutoff ? '' : 'probably ') + dayName(a.date) : 'Delivery time not known', days: a ? a.days : 99, url: r.url,
      was: r.was && r.was > r.price ? r.was : (r.prev && r.prev > r.price ? r.prev : null), seen: r.last_seen, vatAdded: k !== 1 });
  }
  return out.sort((x, y) => x.days - y.days || x.total - y.total);
}

// How many index matches a search considers before keeping each shop's cheapest 300.
const MAX_CANDIDATES = 3000;

export default {
  id: 'own-engine',
  async run({ env, q }) {
    const words = searchWords(q);
    if (!words.length) return { ok: false, error: 'Type what you’re looking for.' };
    let rows = [], shops = 0, waiting = null, indexed = false, built = false, candidates = null;
    // Where the engine's own time goes, for the trace and the hourly search-speed trial. The sprint's unattended runs
    // can't fetch live with trace=1 (27 Dec: two runs hit the fetch-approval wall), and the per-source trace only says
    // "own took 1179ms" (the 22:17 "usb c cable" trial, 27 Dec) without saying WHICH of the engine's reads was the wait.
    // idx/stats/wait are when each parallel read came back (they start together, so that is each one's whole cost);
    // main and rank are plain durations that follow. Numbers only — nothing a shopper sees changes.
    const T0 = Date.now(), ms = { idx: 0, stats: 0, wait: 0, main: 0, rank: 0 };
    const back = k => v => { ms[k] = Date.now() - T0; return v; };
    try {
      const plug = words.some(w => /^usb[abc]$/.test(w));
      const like = words.map(likeOf).filter(Boolean).slice(0, 4);
      const since = new Date(Date.now() - FRESH_MS).toISOString(), seen = new Date(Date.now() - SEEN_MS).toISOString();
      // These three reads don't depend on one another, so they go to the database together rather than one after another:
      // the 16:18 "perfume" speed trial on 26 Dec timed the own engine at 1141ms, the live search's whole wait, and its
      // reads ran in single file. The index read (indexedIds) still comes back before the product read, which needs it.
      const stP = env.DB.prepare("SELECT COUNT(DISTINCT CASE WHEN r.status = 'ok' AND r.ts >= ? AND s.id IS NOT NULL AND COALESCE(s.hidden, 0) = 0 THEN r.shop END) AS n, MAX(r.ts) AS last FROM tracker_runs r LEFT JOIN shop_routes s ON s.id = r.shop").bind(since).all().then(back('stats'));
      // 10 Dec 19:35: the tracker's log said it "read 126 shops" while only 33 were read that run (23 with products), because
      // the daily database allowance ran out and the rest wait for the next run. So the trial also counts the shops the
      // permission scan allows (same rules as the tracker: green, scanned in the last 9 days, a Direct fit, not hidden) that
      // haven't been read in the last 3 days. One read of about 1,000 small rows.
      const waitP = env.DB.prepare(`SELECT COUNT(*) AS n FROM lab_cache c JOIN shop_routes s ON s.id = json_extract(c.v, '$.id')
          WHERE c.k LIKE 'permscan|%' AND c.k != 'permscan|summary' AND json_extract(c.v, '$.overall') = 'green' AND COALESCE(s.site, '') != ''
            AND COALESCE(s.hidden, 0) = 0 AND COALESCE(s.direct_fit, 0) != 0 AND COALESCE(json_extract(c.v, '$.checked'), c.ts) >= ?
            AND s.id NOT IN (SELECT shop FROM tracker_runs WHERE status = 'ok' AND ts >= ?)`).bind(new Date(Date.now() - 9 * 864e5).toISOString(), since).all()
        .then(r => Number(((r.results || [])[0] || {}).n) || 0).then(back('wait')).catch(() => null);
      const idxP = indexedIds(env, words).then(back('idx')).catch(() => null); /* on any index trouble, fall back to the full read */
      const st = ((await stP).results || [])[0] || {};
      shops = Number(st.n) || 0;
      waiting = await waitP;
      const x = await idxP; if (x && x.ids) { candidates = x.ids.slice(0, MAX_CANDIDATES); indexed = true; built = !!x.built; }
      const base = `SELECT t.id, t.shop, t.name, t.price, t.was, t.url, t.last_seen, s.name AS shop_name, s.delivery, s.cutoff, s.fee,
          (SELECT p.price FROM tracked_prices p WHERE p.pid = t.id AND p.price > t.price ORDER BY p.ts DESC LIMIT 1) AS prev
        FROM tracked_products t JOIN shop_routes s ON s.id = t.shop
        WHERE t.stock = 'in' AND COALESCE(s.hidden, 0) = 0 AND t.shop IN (SELECT shop FROM tracker_runs WHERE status = 'ok' AND ts >= ?)
          AND (t.last_seen >= ? OR t.shop IN (SELECT shop FROM tracker_runs WHERE status = 'ok' AND method = 'shopify' AND ts >= ?))`;
      // 11 Dec 22:17: "running shoes" matched 665 Run4It shoes but the trial only looked at the first 300 by row number, so its
      // cheapest was £35 while £30 pairs were in stock. Now up to 3,000 matches are considered, and the 300 kept are each shop's
      // cheapest first, taken in turn, so one big shop can't crowd out a cheaper one (or its own cheaper products).
      const tMain = Date.now();
      if (indexed) rows = candidates.length ? (await env.DB.prepare(base + ` AND t.rowid IN (SELECT rid FROM (SELECT t2.rowid AS rid,
          ROW_NUMBER() OVER (PARTITION BY t2.shop ORDER BY t2.price) AS n FROM tracked_products t2 WHERE t2.stock = 'in'
          AND t2.rowid IN (SELECT value FROM json_each(?))) ORDER BY n, rid LIMIT 300) LIMIT 300`).bind(since, seen, since, JSON.stringify(candidates)).all()).results || [] : [];
      else rows = (await env.DB.prepare(base + ` ${like.map(() => 'AND LOWER(t.name) LIKE ?').join(' ')} ${plug ? "AND (LOWER(t.name) LIKE '%usb%' OR LOWER(t.name) LIKE '%type%c%')" : ''} LIMIT 300`)
        .bind(since, seen, since, ...like).all()).results || [];
      ms.main = Date.now() - tMain;
    } catch (e) { return { ok: false, error: 'The tracker’s tables aren’t there yet: run the daily tracker first.' }; }
    const tRank = Date.now();
    const items = rank(rows, q);
    ms.rank = Date.now() - tRank;
    const best = items[0], fast = items.filter(i => i.arrives);
    const priceOf = i => `£${i.total.toFixed(2)}${i.feeKnown ? ' with delivery' : ' plus delivery'}`;
    const forPrice = i => `${i.feeFrom ? 'from' : 'for'} ${priceOf(i)}`;
    const vatShops = [...new Set(items.filter(i => i.vatAdded).map(i => i.shop))];
    const vatNote = vatShops.length ? ` ${vatShops.join(' and ')} prices include the 20% VAT ${vatShops.length === 1 ? 'its' : 'their'} pages leave out.` : '';
    const out = {
      ok: shops > 0, items: items.slice(0, 15), tracked: shops,
      summary: { indexed, indexBuilt: built, candidates: candidates ? candidates.length : null, ms, found: items.length, nextDay: fast.length, shops: new Set(items.map(i => i.shopId)).size, trackedShops: shops, waitingShops: waiting, cheapest: best ? best.total : null, arrives: best ? best.arrives : null, vatAdded: items.filter(i => i.vatAdded).length },
      verdict: !shops ? 'Vefra’s own tracker hasn’t read any shop yet.'
        : items.length ? `${items.length} product${items.length === 1 ? '' : 's'} from ${new Set(items.map(i => i.shopId)).size} of the ${shops} shops Vefra tracks itself; ${fast.length
          ? `the best arrives ${best.arrivesLabel} ${forPrice(best)}, from ${best.shop}.`
          : `none of them says when it would arrive, because Vefra doesn’t know these shops’ delivery times yet (cheapest: ${best.feeFrom ? 'from ' : ''}${priceOf(best)} from ${best.shop}).`}${vatNote}`
        : `None of the ${shops} shops Vefra tracks itself sells “${cleanText(q, 60)}” right now.`,
    };
    const queued = waiting ? ` ${waiting} more shop${waiting === 1 ? '' : 's'} that allow${waiting === 1 ? 's' : ''} reading ${waiting === 1 ? 'is' : 'are'} still waiting to be read (the tracker stops each day when its database allowance runs out).` : '';
    return { ...out, verdict: out.verdict + queued };
  },
};
