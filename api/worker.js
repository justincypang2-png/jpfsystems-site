// Vefra API — Cloudflare Worker
// 1) POST /event        : the website records one anonymous event (search, click, sort, do-it-for-me)
// 2) GET  /report?key=… : a summary for you (top searches, searches we didn't understand, clicks by shop…)
// 3) GET  /export.csv?key=… : every event as a spreadsheet file
// 3b) GET /status       : which sources are switched on and what the database holds (for the live engine view)
// 3c) GET /services?area=SE15 : which delivery services can still deliver there today, and why (from the shop registry)
// 4) GET  /search?q=…&area=SE15 : real products (photo, price, stock, delivery) from the shops' own feeds (loaded nightly by
//    engine/import.mjs) plus live Amazon Prime items, CJ shops such as Argos, and eBay listings, grouped by when they arrive,
//    and eBay sellers abroad who post to the UK when they cost less all-in (item + postage + any import VAT and fees)
// 5) POST /ask          : the search assistant. Reads a vague search ("tv", "present for dad") and asks one short
//    question with tap-able answers, or returns precise search words. Uses Cloudflare Workers AI (free daily allowance).
// Stores no names, emails, IP addresses or cookies. Postcodes are cut to the area (e.g. "SE15").

const ALLOWED_ORIGINS = ['https://www.jpfsystems.co', 'https://jpfsystems.co'];
const TYPES = ['search', 'click', 'sort', 'doit', 'local', 'listing']; // local = Call/Website on a local shop, listing = a shop sent its details
// Keep only the postcode area: "SE15 4AB" -> "SE15", "SE5 4AB" -> "SE5", "SE5" -> "SE5".
const outward = pc => {
  if (!pc) return null;
  const m = String(pc).toUpperCase().replace(/[^A-Z0-9]/g, '').match(/^([A-Z]{1,2}\d[A-Z\d]?)(\d[A-Z]{2})?$/);
  return m ? m[1] : null;
};

const app = {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });

    // ---------- search assistant: one clarifying question at a time ----------
    if (url.pathname === '/ask' && req.method === 'POST') {
      const reply = b => new Response(JSON.stringify(b), { headers: { ...cors, 'Content-Type': 'application/json' } });
      if (!env.AI || !ALLOWED_ORIGINS.includes(origin)) return reply({ ai: false });
      if (!askAllowed(req.headers.get('CF-Connecting-IP') || '')) return reply({ ai: false, reason: 'busy' });
      let body; try { body = JSON.parse(await req.text()); } catch { return reply({ ai: false }); }
      const q = String(body.q || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      const history = (Array.isArray(body.history) ? body.history : []).slice(-3)
        .map(h => ({ q: String(h.q || '').slice(0, 140), a: String(h.a || '').slice(0, 140) })).filter(h => h.q && h.a);
      if (!q) return reply({ ai: false });
      if (BLOCKED.test(q) || history.some(h => BLOCKED.test(h.a))) return reply({ ai: true, done: true, question: '', options: [], search: '' });
      const user = `They searched: "${q}"` + (history.length ? '\nTheir answers so far:\n' + history.map(h => `- ${h.q} ${h.a}`).join('\n') : '') +
        `\nQuestions asked so far: ${history.length} of 2.` +
        (LANG_NAMES[body.lang] ? `\nWrite "question" and "options" in ${LANG_NAMES[body.lang]}. Keep "search" in English, because the shops search in English.` : '');
      try {
        // The small model muddles Polish and Arabic, so those two try the larger model first; if it fails or answers
        // something unreadable, the small one still answers. Every other language stays on the small free model.
        let r = null;
        for (const model of ASK_MODELS[body.lang] || ASK_MODELS.default) {
          try {
            const out = await env.AI.run(model, {
              messages: [{ role: 'system', content: ASK_PROMPT }, { role: 'user', content: user }],
              response_format: { type: 'json_schema', json_schema: ASK_SCHEMA }, max_tokens: 220, temperature: 0.2,
            });
            r = out && out.response;
            if (typeof r === 'string') { try { r = JSON.parse(r); } catch { r = null; } }
          } catch { r = null; }
          if (r && typeof r === 'object') break;
        }
        if (!r || typeof r !== 'object') return reply({ ai: false });
        const clean = t => String(t || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
        const search = clean(r.search).slice(0, 70);
        const done = !!r.done || history.length >= 2 || !clean(r.question);
        const options = done ? [] : (Array.isArray(r.options) ? r.options : []).map(o => clean(o).slice(0, 30)).filter(Boolean).slice(0, 5);
        return reply({ ai: true, done, question: done ? '' : clean(r.question).slice(0, 120), options, search: search || q });
      } catch { return reply({ ai: false }); }
    }

    // ---------- shop registry: which delivery services can still deliver here today, and why (facts from data/registry.json) ----------
    if (url.pathname === '/services' && req.method === 'GET') {
      const reply = (b, status = 200) => new Response(JSON.stringify(b, null, 2), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
      const reg = await registry(env);
      if (!reg) return reply({ error: 'The shop registry could not be loaded.', services: [] }, 503);
      const at = url.searchParams.get('at'), now = londonNow(at && !isNaN(Date.parse(at)) ? at : undefined);
      const area = outward(url.searchParams.get('area')) || '';
      const hol = (reg.bankHolidays && reg.bankHolidays['england-wales']) || [];
      return reply({ updated: reg.updated, time: `${now.date} ${String(Math.floor(now.h)).padStart(2, '0')}:${String(Math.round((now.h % 1) * 60)).padStart(2, '0')} UK`, area, services: (reg.services || []).map(sv => serviceState(sv, now, area, hol)) });
    }

    // ---------- engine status: which sources are switched on and what the database holds (no keys, no personal data) ----------
    if (url.pathname === '/status' && req.method === 'GET') {
      const one = async (sql, ...a) => { try { const st = env.DB.prepare(sql); return ((await (a.length ? st.bind(...a) : st).all()).results || [])[0] || {}; } catch { return {}; } };
      const week = new Date(Date.now() - 7 * 864e5).toISOString();
      const [cat, loc, ev, gap] = await Promise.all([
        catalogueNow(env).then(c => (c ? { products: c.products, local_products: c.local } : {})), // saved once a day, never counted per visit
        one('SELECT COUNT(*) AS shops, MAX(updated) AS last FROM local_shops'),
        one("SELECT SUM(type = 'search') AS searches, SUM(type = 'click') AS clicks, SUM(type = 'doit') AS doit, MAX(ts) AS last FROM events WHERE ts >= ?", week),
        one('SELECT COUNT(*) AS n, SUM(uk_min > abroad_min) AS cheaper FROM gaps WHERE ts >= ?', week),
      ]);
      const feedShops = await one('SELECT COUNT(*) AS n, MAX(updated) AS last FROM shops');
      const n = v => Number(v) || 0;
      const detail = { feeds: `${n(cat.products)} products from ${n(feedShops.n)} shops`, local: `${n(loc.shops)} local shops, ${n(cat.local_products)} products` };
      const sources = SOURCES.map(([id, name, kind, needs]) => ({ id, name, kind, on: id === 'feeds' ? n(cat.products) > 0 : id === 'local' ? n(cat.local_products) > 0 : sourceOn(env, id), detail: detail[id], needs }));
      const extras = [['ai', 'Search assistant (Cloudflare AI)', !!env.AI, 'The AI binding in wrangler.toml.'],
        ['epn', 'eBay commission (Partner Network)', !!env.EPN_CAMPAIGN_ID, 'An eBay Partner Network campaign ID saved as EPN_CAMPAIGN_ID.'],
        ['report', 'Private report', !!env.REPORT_KEY, 'A REPORT_KEY secret, so /report can show your numbers.']].map(([id, name, on, needs]) => ({ id, name, on, needs }));
      const reg = await registry(env), today = londonNow().date;
      const registryInfo = reg ? { updated: reg.updated, services: (reg.services || []).length, parked: reg.parked || [],
        estimates: (reg.services || []).filter(x => x.hoursConfidence !== 'official').map(x => x.id),
        dueForCheck: (reg.services || []).filter(x => x.nextCheck && x.nextCheck <= today).map(x => x.id) } : null;
      return new Response(JSON.stringify({ time: new Date().toISOString(), sources, extras, registry: registryInfo,
        catalogue: { products: n(cat.products), feedShops: n(feedShops.n), lastFeed: feedShops.last || null, localShops: n(loc.shops), localProducts: n(cat.local_products), lastLocal: loc.last || null },
        week: { searches: n(ev.searches), clicks: n(ev.clicks), doItForMe: n(ev.doit), lastSearch: ev.last || null, abroadChecked: n(gap.n), cheaperAbroad: n(gap.cheaper) } }, null, 2),
        { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
    }

    // ---------- product search: real products from the shops' own feeds ----------
    if (url.pathname === '/search' && req.method === 'GET') {
      // ?trace=1 also returns what each source did (switched on, found, kept, milliseconds): the live engine view at /engine.html shows it.
      const trace = url.searchParams.get('trace') === '1', T0 = Date.now(), TR = {};
      // A repeat of the same search within 5 minutes is answered from memory (27 Dec 2026 sprint): the hourly search-speed
      // trials that day took 782-1444 ms end to end ("pram" 782, "hdmi cable" 1391, "slippers" 1444), all of it waiting on
      // sources in parallel — and on a repeat the eBay legs were already saved (LIVE_CACHE, 15 min), so the wait was the
      // D1 reads (own 309-870 ms in those trials). The response header below has promised "public, max-age=300" since the
      // engine shipped, so a shopper's browser already re-serves a search unchanged for 5 minutes; this holds the same
      // response for the same 5 minutes inside the Worker, so OTHER shoppers (and the same shopper on a new device) asking
      // the same thing get it at memory speed too. Same staleness as already declared, nothing shoppers see changes.
      // Traced searches never read or write it (they exist to measure the real sources), and the key is every query
      // parameter except trace, sorted, so q/area/at/test variants never collide (search-cache.test.mjs).
      const JSON_HDRS = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': trace ? 'no-store' : 'public, max-age=300' };
      const ckey = [...url.searchParams].filter(([k]) => k !== 'trace').sort().map(p => p.join('=')).join('&');
      if (!trace) { const hit = SEARCH_CACHE.get(ckey); if (hit && Date.now() - hit.t < 300000) return new Response(hit.body, { headers: JSON_HDRS }); }
      const out = body => { const s = JSON.stringify(body);
        if (!trace) { if (SEARCH_CACHE.size > 200) SEARCH_CACHE.clear(); SEARCH_CACHE.set(ckey, { t: Date.now(), body: s }); }
        return new Response(s, { headers: JSON_HDRS }); };
      const time = (k, p) => { const t = Date.now(); return p.then(v => { TR[k] = { ms: Date.now() - t, found: v.length }; return v; }, e => { TR[k] = { ms: Date.now() - t, found: 0, error: String((e && e.message) || e).slice(0, 120) }; return []; }); };
      // Single letters count (29 Dec sprint): they used to be dropped, so "usb c cable" searched as "usb cable" and the
      // feeds' whole first page was USB-A/USB-B printer leads (that day's D1 sweep: "Cables Direct 3m USB 2.0 USB cable
      // USB A USB B" £6.80 first, no USB-C in the top 12); with "c" kept the same index answers real USB-C cables
      // ("Logitech USB-C to USB-C Cable" £23.51). "vitamin c" works the same way. Apostrophes are deleted, not turned to
      // spaces, so "men's" becomes "mens" (porter stems it to "men", matching Mens and Men's alike) instead of leaving a
      // stray required "s". A search that is ONLY single letters ("a", "s") still finds nothing, as before.
      const q = (url.searchParams.get('q') || '').toLowerCase().replace(/['\u2019]/g, '').replace(/[^a-z0-9 ]+/g, ' ').trim().slice(0, 80);
      const words = q.split(/\s+/).filter(Boolean).slice(0, 6);
      if (!words.some(w => w.length > 1)) return out({ products: [] });
      // Shops write "PlayStation 5" where people type "ps5", so each word also matches what shops call it.
      const SYN = { ps5: ['playstation 5'], ps4: ['playstation 4'], airpod: ['airpods'], telly: ['tv', 'television'], tv: ['television'], tele: ['tv'], hoover: ['vacuum'], nappies: ['nappy'], nappy: ['nappies'], phone: ['smartphone', 'mobile'], mobile: ['phone'], headphones: ['earphones', 'earbuds'], earbuds: ['earphones', 'headphones'], laptop: ['notebook', 'macbook', 'chromebook'], hairdryer: ['hair dryer'], straighteners: ['straightener'], fridge: ['refrigerator'], specs: ['glasses'], charger: ['adapter', 'plug'],
        // perfume ↔ fragrance (1 Jan 2027 02:5x D1 sweep): shops write "fragrance" where shoppers type "perfume" — the
        // feeds' real perfume gift sets ("Barbour Fragrance for Her Trio Gift Set" £39.95) never matched "perfume gift
        // set", so the most-words fallback filled the top 10 with sock, beanie and scrunchie gift sets instead.
        perfume: ['fragrance'], fragrance: ['perfume'],
        // kids → kidz/children: the 27 Dec whole-words check found 4 real groov-e children's headphones ("Kidz DJ-Style…",
        // "Kidz Bluetooth … Children's Headphones") that only ever matched "kids" through a quirk of the old prefix star.
        kids: ['kidz', 'children'] };
      // Whole words only, no prefix star: pfts stems with porter, so "kettle" already finds "kettles" without it,
      // while the star let a word swallow a longer, different word — the 17:55 live sweep on 27 Dec showed "printer ink"
      // listing whole inkjet printers (Epson C11CK77401BM £572.83, Canon PIXMA PRO-200s £512.51) because "ink"* matched
      // "inkjet". A D1 check that evening put the cost at ~1% of matches across 10 common words (e.g. laptop 11,281 both
      // ways, hdmi 3,522 → 3,490), all compound swallows of the same kind.
      const term = w => '(' + [`"${w}"`, ...(SYN[w] || []).map(s => `"${s}"`)].join(' OR ') + ')';
      const find = match => env.DB.prepare('SELECT p.*, bm25(pfts, 10.0, 4.0, 1.0) AS score FROM pfts JOIN products p ON p.rid = pfts.rowid WHERE pfts MATCH ? ORDER BY score LIMIT 120').bind(match).all().then(r => r.results);
      const area = (url.searchParams.get('area') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').match(/^[A-Z]{1,2}\d[A-Z\d]?/)?.[0] || '';
      const livePromise = time('ebay', ebayLive(env, q, area)); // runs while the database is searched
      const abroadPromise = time('abroad', ebayAbroad(env, q, area)); // the same search with sellers in other countries
      const amazonPromise = time('amazon', amazonLive(env, q));
      const cjPromise = time('cj', cjLive(env, q));
      const ownPromise = time('own', ownLive(env, q)); // Vefra Direct, the own engine (empty until JP approves it in HQ)
      // A search word counts as present only where a word in the name starts with it: plain includes() let "hot" hide inside
      // "Photos", so the 22:18 "hot water bottle" live check on 17 Dec listed four Epson "Ink bottle … Photos 70ml" refills
      // ("Photos" + "bottle" = 2 of 3 words) in the first 8. q is already cut to [a-z0-9 ], so the words are regex-safe.
      // A single-letter word needs both ends closed ("c" must be the C in "USB-C", not the start of "cable"); longer
      // words keep the open end so "kettle" still counts in "kettles".
      const has = (name, w) => [w, ...(SYN[w] || [])].some(s => new RegExp('\\b' + s + (s.length === 1 ? '\\b' : '')).test(name));
      let rows = [], feedErr;
      const tf = Date.now();
      try {
        rows = await find(words.map(term).join(' AND '));
        // Wordy searches ("hdmi cable 2m"): if nothing has every word, accept products with most of them.
        // In a short search (2-3 words) the last word that isn't a measurement is the thing itself ("hot water
        // bottle" → bottle, "hdmi cable 2m" → cable), and it must still be in the name: every hourly live check on
        // 20 Dec listed "tado° Wireless Smart Thermostat with Hot Water Control Starter Kit V3+" (£156.17) 3rd of 11
        // for "hot water bottle" — "hot" + "water" made 2 of 3 words, and no feed sells a real hot water bottle to
        // outrank it. Longer searches ("apple airpods pro 2nd gen white") end in qualifiers, so they keep the plain
        // most-words rule (engine.test.mjs).
        // Two-word searches get no such slack (27 Dec sprint): "most of them" is ceil(2/2) = 1, so only the head word
        // counted, and the 17:55 live sweep that day showed "water bottle" filling 4 of its top 8 with printer bottles —
        // "Data Direct Kyocera TA6500 6550 Waste Toner Bottle" (£22.85), "Alphacool 14467 … Filling bottle" (£11.99)
        // and two "InkLab Bottle-Magenta/LightCyan Compatible" ink bottles — because no feed sells a real water bottle
        // and "water" was simply ignored. A result missing half of a two-word search is a different thing, so the feeds
        // show nothing instead (eBay still answers with real ones; it requires every word).
        if (!rows.length && words.length > 2) {
          const need = Math.ceil(words.length / 2);
          const head = words.length <= 3 ? [...words].reverse().find(w => !/\d/.test(w)) || words[words.length - 1] : null;
          // "gift" and "set" name a bundle, not the thing in it (1 Jan 2027 02:5x D1 sweep): for "perfume gift set"
          // those two words alone let "Barbour Dog Socks Gift Set" (£29.95) and "GANT Essential Beanie & Glove Gift
          // Set" (£56.95) fill the feeds' whole top 10 with no perfume in sight. A result here must also match a word
          // that says what the thing is — unless the search itself has no such word (engine.test.mjs).
          const BUNDLE = ['gift', 'set'], plain = words.filter(w => !BUNDLE.includes(w));
          rows = (await find(words.map(term).join(' OR '))).filter(r => { const n = r.name.toLowerCase();
            return (!head || has(n, head)) && words.filter(w => has(n, w)).length >= need && (!plain.length || plain.some(w => has(n, w))); });
        }
      } catch (e) { rows = []; feedErr = 'feeds search failed: ' + ((e && e.message) || e); } // 28 Dec: a 6.5s D1 stall showed "product tables not created yet" while products held 182,957 rows — name the real error, because the old words sent the debugging to the wrong place
      const isLocal = r => String(r.id).startsWith('local:');
      TR.feeds = { ms: Date.now() - tf, found: rows.filter(r => !isLocal(r)).length, error: feedErr };
      TR.local = { ms: TR.feeds.ms, found: rows.filter(isLocal).length };
      // Local shops' products: only where the shop delivers (postcode district or whole area), and only while its list is fresh.
      if (rows.some(r => String(r.id).startsWith('local:'))) {
        const shops = await localShops(env), now = Date.now();
        // Bank holidays, so a shop open Fridays isn't shown as open on Christmas Day 2026 (a Friday): found in the 25 Dec
        // overnight sweep — the Direct block below already skipped them, this one didn't.
        const regL = await registry(env).catch(() => null), lhols = (regL && regL.bankHolidays && regL.bankHolidays['england-wales']) || [];
        rows = rows.flatMap(r => {
          if (!String(r.id).startsWith('local:')) return [r];
          const s = shops.get(String(r.id).split(':')[1]);
          if (!s || !area || !coversArea(s.areas, area) || (s.list_ok && now - Date.parse(s.list_ok) > 3 * 864e5)) return [];
          const how = String(s.how || '').split(' '), collect = !how.some(h => ['own', 'courier', 'apps'].includes(h));
          const wait = daysUntilOpen(s.days, lhols); // 0 = open today
          const extra = { local: true, collect, shopId: s.id, phone: s.phone || '' };
          if (wait === 0) return [{ ...r, ...extra }];
          return [{ ...r, ...extra, speed: wait === 1 ? 'tomorrow' : 'later', cutoff: null, arriveDate: wait > 1 ? londonPlus(wait) : null, arrive: 'Next day the shop is open' }];
        });
      }
      // Vefra Direct shops' products: only while the shop is live and its prices are under 48 hours old. Arrival is worked out from the
      // shop's own promise (cut-off and delivery days), and the link goes through /go so Vefra can count the click for the shop.
      const isDirect = r => String(r.id).startsWith('direct:');
      TR.direct = { ms: TR.feeds.ms, found: rows.filter(isDirect).length };
      if (rows.some(isDirect)) {
        const ds = await directShops(env), nowL = londonNow(), withTest = url.searchParams.get('test') === '1';
        const reg = await registry(env).catch(() => null), hols = (reg && reg.bankHolidays && reg.bankHolidays['england-wales']) || [];
        rows = rows.flatMap(r => {
          if (!isDirect(r)) return [r];
          const s = ds.get(String(r.id).split(':')[1]);
          if (!s || !(s.status === 'live' || (s.status === 'test' && withTest)) || !s.feed_ok || Date.now() - Date.parse(s.feed_ok) > 48 * 3600e3) return [];
          const a = arrival(s.delivery, s.cutoff, s.days, nowL, hols), speed = !a ? 'later' : a.days === 0 ? 'today' : a.days === 1 ? 'tomorrow' : 'later';
          const go = `${url.origin}/go/${s.id}?u=${encodeURIComponent(r.url)}&p=${encodeURIComponent(String(r.id).split(':').slice(2).join(':'))}${area ? '&a=' + area : ''}`;
          return [{ ...r, direct: true, shopId: s.id, speed, cutoff: speed === 'today' ? cutoffHour(s.cutoff) : null, arriveDate: a ? a.date : null,
            arrive: s.delivery_text || '', url: go }];
        });
      }
      // Someone searching "ps5" wants the console, not a controller or a case: accessories go below the real thing.
      // An item is an accessory when it has an accessory word the person didn't type: for "phone charger" a "charger cable" goes down,
      // for "hdmi cable" the cables stay up.
      // 13 Dec: JP's live "laptop" search showed 8 carriers and parts among 16 results (laptop backpacks, a riser, a lock,
      // a keyboard), so the carrier words the list was missing are added: backpack, rucksack, riser, lock, pouch, satchel, docking.
      // 14 Dec overnight sweep: TV wall brackets, a TV audio transmitter and TV headphones passed for a TV, and studio
      // monitor headphones for a monitor, so bracket, transmitter and headphones join the list (here and in lab/experiments/lib.js).
      // 17 Dec overnight sweep: C13 mains cords passed for a kettle ("Origin Storage C13 (Kettle) to UK Power Cord" £17.48,
      // "Lindy 30446 1m UK 3 Pin Plug To Right Angle IEC C13 (Kettle)" £7.58), a "tv" search led with aerials, a signal
      // amplifier and "Samsung BN39-01899A TV spare part", "Laptop Privacy Screen" filled 7 of the top 12 for "laptop",
      // and "WESTCOAST ETCHING SERVICE -IPAD IPHONE IPOD" came first for "iphone" — so cord, antenna, aerial, amplifier,
      // spare, privacy, service and the IEC connector names (iec, c13, c14, c15) join the list (here and in
      // lab/experiments/lib.js). Not "plug": real chargers are titled "… Charger Plug" (amazon.test.mjs) and the abroad
      // check counts air fryers "with EU plug" (abroad.test.mjs) — both broke when plug was tried first that night.
      // 26 Dec sprint, from that day's hourly selfCheck trials: three "Mens PU Leather Belts … For Jeans Trousers" led the
      // 22:17 "jeans" results, "Laptop Keyboard Stickers" and "Laptop LCD Screen Adhesive Strips" passed for a laptop (12:17),
      // "LCD Heat Sink Back Plate Pad for iPhone XR" for an iphone (14:17) and a "Silicone Milk Hose Cleaning Brush Tube" for a
      // coffee machine (17:17) — so belt, hose, pad, stickers and strips join the list (here and in lab/experiments/lib.js).
      // Not "lcd" or "battery": real monitors are titled "… LCD Monitor" and real fairy lights "Battery Operated …".
      // 27 Dec sprint, evening: the 17:55 live sweep listed "Memory Foam Lumbar Back Support Cushion Pillow for Office
      // Chair Car Seat Black" (£11.86) 7th of 8 for "office chair" — a cushion is a thing you put ON a chair, not the
      // chair — so cushion and pillow join the list (here and in lab/experiments/lib.js). Searching "cushion",
      // "pillow", "sofa cushion" or "memory foam pillow" has the word, so real cushions and pillows stay real.
      // 27 Dec sprint: "Battery Charge Tool DC2017 Activation For iPhone 6 to 13 Watch 1 to 6 Android" (£29.00) led the
      // 00:17 "watch" trial's live results (also flagged as the "watch" probe on 26 Dec at 04:17 and 17:17) — "activation"
      // is a repair-bench word, never on the product itself, so it joins the list (here and in lab/experiments/lib.js).
      // Not "tool" or "bulb": a "Dremel Rotary Tool" is the real thing for "dremel", and daffodil bulbs for "daffodil".
      // Also 27 Dec: "Long Handle Water Bottle Cleaning Brush Silicone Bottle Brush with Straw Brush" (£5.87) passed for a
      // water bottle in the 00:17 trial on 26 Dec — brush joins the list (here and in lab/experiments/lib.js). Word-boundary
      // matching keeps "Brushed Chrome Desk Lamp" and "Brushless Combi Drill" as the real thing, and a search for
      // "makeup brush" has the word, so its brushes stay.
      // 27 Dec sprint, afternoon: cake toppers pass for the thing on them — the 12:18 "golf" probe flagged "PME Golf Cake
      // Topper Set" (£9.00) and the 05:17 "football" probe "PME Football Match Cake Topper Set - 9 Piece Set" (£7.99) —
      // so topper joins the list (here and in lab/experiments/lib.js). A mattress topper is likewise not a mattress, and
      // searching "cake topper" or "mattress topper" has the word, so those stay real.
      // 30 Dec sprint: "Zebra RFD40. 1 Device Slot/0 Toaster Slots. Communication Cradle with" (£200-class, IT-Supplies)
      // passed for a toaster in that evening's D1 sweep — a cradle is a holder a device sits in, never the thing itself,
      // so cradle joins the list (here and in lab/experiments/lib.js). Searching "cradle" or "charging cradle" has the word.
      // 30 Dec sprint, late: the 22:5x D1 sweep's "extension lead" check listed "ProperAV Extension Lead Clamp for Mobile
      // Desk Workstation PB152" (£13.76) among real leads — a clamp grips the thing, never is it — and "monitor" keeps
      // answering studio speakers (the 21:17 probe flagged "Gemini Sound SMX-3BT 100W Bluetooth Studio Monitor Speakers"
      // £67.00, second night running; the feeds hold "Dynaudio LYD-5 Active Nearfield Monitor Speaker" £364.97): an audio
      // "monitor" is a speaker, not the screen a shopper means. Clamp and speaker join the list (here and in
      // lab/experiments/lib.js). Searching "clamp", "speaker" or "bluetooth speaker" has the word, so those stay real.
      // 31 Dec sprint (00:5x D1 sweep of never-swept queries): "tv" led with "Savio RC-07 do TV Samsung remote control"
      // (£34.07) and "Sony RMF-TX200E remote control TV" sat among real TVs — a remote is the TV's accessory. Only the
      // two-word phrase "remote control" joins the list: bare "remote" is spec wording on real products the same sweep
      // read ("Targus Laser Presentation Remote", "LogiLink Cable Tester … with remote unit", Microsoft Remote Desktop
      // licences), so it stays off, as "plug" and "lcd" did before it. Typing either word ("tv remote", "remote
      // control car") keeps remotes real — see accSearched — and "HDMI SWITCH WITH REMOTE CONTROL" is forgiven by the
      // "with" window like any bundled extra. Same rule as lab/experiments/lib.js.
      // "nozzle": the 05:17 "coffee machine" trial on 31 Dec 2026 (parts-not-products, lab_runs 3085) showed the live
      // engine ranking "1PC Coffee Machine Modified Reusable Steam Nozzle For Breville 8 Series Coffee" (£8.27) as a
      // real coffee machine — the own engine's GOES_WITH has had nozzles since 10 Dec, but this merged-source list
      // never did. A dryer sold "with Diffuser Nozzle" is forgiven by the with-window, and searching "nozzle" or
      // "hose nozzle" types the word, so real nozzles stay real. Same word joins lab/experiments/lib.js.
      // "wire": the 31 Dec 01:5x overnight rank sweep for "foundation" put "250g Galvanised Steel Foundation Wire"
      // (£4.99, Simon The Beekeeper — wire for fixing beeswax sheets into frames) first, under real makeup foundations
      // from £6.74. Wire named FOR a thing is not the thing; "Wire Shelving" and "Wire Whisk" stay real (the word
      // right before a searched word describes it), and searching "wire" or "foundation wire" still finds it.
      // "dongle": the 1 Jan 2027 07:5x D1 sweep's "tv" check led with "Hisense HT002A Smart TV dongle USB White"
      // (£72.26) above every real TV, with the Xiaomi PFJ4197EU and two Hikvision dongles close behind — the feed cuts
      // their category to the leaf "Television", so the category-leaf rule read them as real TVs. A dongle hangs off a
      // thing, never is it, and searching "dongle" or "hdmi dongle" types the word, so real dongles stay real. Not
      // "stick": "Memory Stick" is the real thing for "usb memory", so the Fire TV Sticks stay put for now (noted
      // leftover, like "plug" and "lcd" before). Same word joins lab/experiments/lib.js.
      const ACC = /\b(case|cases|cover|covers|belt|belts|hose|hoses|brush|brushes|cushion|cushions|pillow|pillows|pad|pads|topper|toppers|stickers|strips|activation|activations|cable|cables|lead|leads|charger|chargers|charging|remote controls?|controller|strap|screen protectors?|protector|skin|stand|mount|adapter|dongle|dongles|replacement|refill|filter|filters|sleeve|holder|bag|grip|dock|docking|cradle|cradles|tips|decal|sticker|compatible|back supports?|back rests?|backpack|backpacks|rucksack|rucksacks|riser|risers|lock|locks|pouch|pouches|satchel|satchels|sodimm|dimm|motherboard|motherboards|hinge|hinges|bezel|bezels|hub|hubs|bracket|brackets|transmitter|transmitters|headphone|headphones|folio|folios|atomiser|atomisers|atomizer|atomizers|liner|liners|footrest|footrests|blanket|blankets|cord|cords|antenna|antennas|aerial|aerials|amplifier|amplifiers|clamp|clamps|speaker|speakers|spare|spares|privacy|service|services|iec|c13|c14|c15|wire|wires|nozzle|nozzles|accessory|accessories|handle|handles|tray|trays|caddy|caddies|microphone|microphones)\b/g;
      // accessory, handle, tray, caddy, microphone joined 31 Dec 2026 (02:5x D1 sweep): the feed's top "laptop" matches
      // passing as real were "Getac GMHDX7 laptop accessory Laptop handle" (£26.69, FIRST), "CoreParts KIT384 laptop
      // accessory Laptop HDD/SSD caddy" (£32.10), "StarTech.com VESA Laptop Tray - Adjustable Monitor Arm Laptop Tray"
      // (£31.80) and "NATEC ASP Black Laptop microphone" (£30.97) — all things bought FOR a laptop, none a laptop.
      // filter, filters joined 1 Jan 2027 (18:5x sprint D1 sweep): "Atrix Omega OMEGA3M Vacuum Filter" (£31.84)
      // ranked SECOND for "vacuum" (and so for "hoover"), a spare filter above real vacuums from £40.21. The lab copy
      // (lab/experiments/lib.js) has had the word all along; the live list never did. "Filter Coffee Machine" stays a
      // real coffee machine (accessory word right before a searched word describes it), and searching "filter",
      // "water filter" or "hepa filter" types the word, so real filters stay real.
      // "back support(s)" and "back rest(s)" joined 1 Jan 2027 (19:5x sprint D1 sweep): "Fellowes 8026501 chair back
      // support Black" (£40.19) and "Kensington SmartFit Conform Back Rest" (£73.26) passed as real chairs for
      // "office chair" — their feed category is literally "Office Furniture Accessories>chair back supports", but no
      // single word could join ACC ("support" is spec wording on cables, a one-word "backrest" describes real chairs:
      // "LC-Power ... Padded seat Padded backrest"). A 19:5x read found every feed name with either phrase IS a back
      // support (8 rows, all Fellowes/Kensington), so the phrases are safe; typing "back support" or "lumbar support"
      // keeps them real (a phrase is forgiven when any of its words was typed), and "Chair with back support" is
      // forgiven by the "with" shape. The sibling "Back Support for Office Chair" rows were already down (made FOR a
      // thing); these two names just never said "for".
      // "accessory" is also a STATUS word below, so "laptop accessory Laptop handle" can never be forgiven for naming
      // the laptop right after it: a shop that writes "accessory" has said what the product is.
      // German accessory compounds pass the word-boundary list: the same 31 Dec sweep ranked "Gembird TV Standfuß mit
      // Rollen 37 - 100" (a rolling TV stand, £558.48) second for "tv", above every real TV, and the feeds hold
      // "ONEFORALL … TV Wandhalterung" and ID11's "Halterung" mounting kits. German writes compounds as one word
      // ("Multifunktionsstandfuß"), so \bstand\b never fires; these two stems match as substrings instead. Only stems
      // read in the feeds join — never a guess at a dictionary.
      const GERMAN_PART = /standfu(?:ss|ß)|halterung/;
      // "Stainless Steel Case" is how watchmakers describe the watch body, not a phone-style case: the 17 Dec sweep found the
      // real "Apple Watch Series 9 … Graphite Stainless Steel Case" (£621.32) demoted below straps. Material + "case" doesn't count.
      const CASE_OK = /\b(?:stainless steel|steel|aluminium|aluminum|titanium|ceramic|gold|silver|\d+ ?mm)[ -]case\b/g;
      // A lead, a cable and a cord are the same thing by different names (23 Dec: the "extension lead" trial dropped Maplin's real
      // "… Extension Cable Lead" for the word "cable"): searching any one of the three counts as searching the others. Same rule
      // as lab/experiments/lib.js.
      const CABLEISH = /^(leads?|cables?|cords?)$/;
      // A belt sander (or grinder, or a belt-drive machine) is a tool whose name has "belt" in it, not a clothing accessory:
      // "Makita 9911 Belt Sander" must stay a real sander (26 Dec, same sweep that added "belt" above).
      const BELT_OK = /\bbelt[ -](?:sander|grinder|drive|driven)s?\b/g;
      // "Clamp-On" says how a thing attaches, not what it is: the own engine's rank test keeps "Clamp-On Desk Lamp, White"
      // a real desk lamp (its clamp finding, 28 Dec). Same exception as in lab/experiments/lib.js.
      const CLAMP_OK = /\bclamp[ -]on\b/g;
      // "Wireless charging" names a feature a product has, not a thing it charges: the 31 Dec 2026 00:1x D1 sweep found
      // real power banks demoted for it — "eSTUFF ES641101 power bank Wireless charging Black" (£38.20), "Apple
      // MGPG4ZM/A power bank Wireless charging White" (£113.28) — because "charging" is an accessory word. A wireless
      // charging PAD or STAND still moves down: only the two-word feature phrase is forgiven, and pad/stand remain.
      // Same exception as in lab/experiments/lib.js.
      const FEATURE_OK = /\bwireless charging\b/g;

      // A light bulb passing for something else: "Osram LED Filament 4.8w (40w) E27 Candle Bulb - Warm White" (£16.66) passed
      // for a scented candle in the 02:17 trial on 26 Dec. The bare word "bulb" was tried that night and dropped (daffodil
      // bulbs are the real thing for "daffodil"), so only a name that also reads as a light bulb counts — led, filament,
      // halogen, or a lamp cap code — and searching for bulbs, lights or lamps keeps them real. Same rule as lab/experiments/lib.js.
      const LIGHTBULB = /\b(?:led|filament|halogen|incandescent|dimmable|e14|e27|b22|gu10)\b[^]*\bbulbs?\b|\bbulbs?\b[^]*\b(?:e14|e27|b22|gu10)\b/;
      const BULBISH = /^(?:bulbs?|lightbulbs?|lights?|lamps?|spotlights?)$/;
      // A greeting card themed on the thing searched: "Alhamdulillah New Arrival Pram Card" (£4.00) topped the 12:18 "pram"
      // trial's Vefra Direct results on 27 Dec 2026. Bare "card" can't join ACC — the feeds are full of real cards
      // ("Transcend SD Card SDXC", "Paxton Proximity 50 card pack", network and sound cards) — so, like LIGHTBULB, a card
      // only counts when the name also carries an occasion word, and searching for cards keeps them. Same rule as
      // lab/experiments/lib.js.
      const GREETCARD = /\b(?:greetings?|birthday|anniversary|wedding|christening|congratulations|new arrival|new baby|thank you|get well|sympathy|valentines?)\b[^]*\bcards?\b|\bcards?\b[^]*\b(?:greetings?|birthday|anniversary|wedding|christening|congratulations|new arrival|new baby|thank you|get well|sympathy|valentines?)\b/;
      const CARDISH = /^(?:cards?|postcards?)$/;
      // A thing sold as fitting another is that thing's accessory or spare, never the thing itself: the 10:17 "lego" trial
      // on 27 Dec 2026 listed "Power Functions All Parts Technic Motor Remote Receiver Battery Box Fit For Lego" (£5.64)
      // among real sets, and the feeds hold "HP IDE HARD DRIVE disk Fit For HP Designjet T1100". The word boundary keeps "Slim Fit
      // Formal Shirt" a real shirt ("for" runs straight into "formal") and "GRIP FIT Fork" a fork. Same rule as lab/experiments/lib.js.
      const FITFOR = /\bfits? for\b/;
      // A battery sold for a thing is that thing's spare, never the thing itself: the 18:17 "ps5 dualsense controller"
      // check on 28 Dec 2026 listed "New LIP1708 Battery For Sony PlayStation 5 PS5 DualSense Wireless Controller"
      // (£14.34) and "2x Battery For Sony Playstation 5 PS5 DualSense Controller CFI-1015A CFI-ZCT1W" (£14.50) among
      // real controllers. Bare "battery" stays off ACC (real fairy lights are "Battery Operated …", 26 Dec), so only
      // "battery for" / "batteries for" / "battery pack for" counts; a bundle "with … batteries for …" is the real
      // thing plus its batteries, and searching "battery" or "car battery" has the word, so real batteries stay real.
      // Same rule as lab/experiments/lib.js.
      const BATTERYFOR = /\bbatter(?:y|ies)(?: pack)? for\b/, BATT_OK = /\bwith\b[^]{0,24}\bbatter(?:y|ies)\b/, BATTISH = /^batter(?:y|ies)$/;
      // A battery named after the searched thing is its spare, never the thing itself: 9 of the top 12 feed matches for
      // "watch" in the 29 Dec D1 sweep were "Renata Watch Battery 357 (SR44W)" and kin. Bare "battery" stays off ACC
      // (real fairy lights are "Battery Operated …", 26 Dec), so only "<searched word> battery" counts — a watch battery
      // for "watch", a laptop battery for "laptop" — and searching "watch battery" types the word, so real batteries
      // stay real, as does a bundle "with … battery". Same rule as lab/experiments/lib.js.
      const THINGBATT = words.length ? new RegExp('\\b(?:' + words.join('|') + ') batter(?:y|ies)\\b') : null;
      // A count of pieces right before a model-numbered device is a trade lot of that device's parts, never the device:
      // the 1 Jan 2027 07:5x D1 sweep left "eSTUFF 50 pcs. iPhone 15 Screen" (£184.93, category only "PC
      // Components>Other") first for "iphone", above real phones from £609.40, and the feeds hold four more of the
      // family, some cut before any part word ("eSTUFF 50 pcs. iPhone 15 Pro Mx", read from D1 at 08:5x) — no ACC word
      // can catch those, so the lot shape itself has to. Every real multipack in the feeds writes the count AFTER the
      // thing ("LogiLink Modular Plug RJ45 Cat.6 UTP. pass through. 50 pcs.", "Jabra Ear gels. 10 pcs", same 08:5x
      // read), so those stay real — only "<count> pcs <searched word> <digit>" counts, the digit being the model the
      // pieces are FOR — and a shopper searching a protective word ("iphone screen") wants the part, so PROTECTIVEISH
      // keeps the lots real for them. Same rule as lab/experiments/lib.js.
      const TRADELOT = words.length ? new RegExp('\\b\\d+ ?pcs\\b[^a-z0-9]+(?:' + words.join('|') + ')\\b[^a-z0-9]+\\d') : null;
      // A support or training plan is a service for a thing, never the thing itself: the 29 Dec 2026 D1 sweep showed
      // "foundation" answered only by enterprise service SKUs — "Opengear 5-YEAR FOUNDATION SUPPORT FOR" (£331.45),
      // "Zebra FOUNDATION COURSE 1 DAY" (£468.35), "Zebra 1YR SW SUPPORT RNWL", "AudioCodes CHAMPS 24X7 SUPPORT
      // CONTRACT" — not one thing a shopper could hold. Bare "support" can't join ACC (a real cable's name says
      // "PD support", spec wording, and a lumbar support is a product), so, like LIGHTBULB, support or course only
      // counts when the name also carries a plan marker (a term of years or days, 24x7, 9x5, NBD, renewal, contract,
      // on-site, training, certification) or says "support for", and searching for support or a course keeps them
      // real. Same rule as lab/experiments/lib.js.
      // "Train the trainer" is a course by name, whatever else the name says: the 30 Dec 2026 21:5x D1 sweep showed
      // "trainers" listing "Allied Telesis TRAIN THE TRAINER FOR CERTIFIED" (£1,820.72, twice) and "Educate Training
      // Keytools Train the Trainer - Remote - single session" (£1,033.46) among the sleep-trainer clocks — no plan
      // marker, and "trainer" sits before "for", so neither SERVICEPLAN nor forPart saw them. Same rule as the lab copy.
      const SERVICEPLAN = /\b(?:train the trainer|supports? for|(?:support|courses?)\b[^]*\b(?:contracts?|renewals?|rnwl|on-?site|24x7|9x5|nbd|training|certification|\d+ ?-? ?(?:y|yr|yrs|year|years|day|days)\b)|(?:contracts?|renewals?|rnwl|on-?site|24x7|9x5|nbd|training|certification|\d+ ?-? ?(?:y|yr|yrs|year|years|day|days))\b[^]*\b(?:support|courses?))\b/;
      const SERVICEISH = /^(?:supports?|courses?)$/;
      // A searched word that the name only says with "-ing" on the end names the activity or a thing used for it, never
      // the thing itself: porter stems "painting" and "dressing" down to the searched word, so the 30 Dec 2026 late D1
      // sweep showed "dress" answered ONLY by sterile wound dressings ("HypaCover Adhesive Dressing. Large 10cm" £11.89 —
      // all 6 feed matches) and "paint" listing Sihl "Clara Painting Rolled canvas" (£57.61–£92.02, 4 of the top 7)
      // among real paints. An ironing board and a bedding set pass the same way for "iron" and "bed". Typing the -ing
      // word ("wound dressing", "painting") keeps them real, and a name that also says the word itself stays real.
      // Same rule as lab/experiments/lib.js.
      const stemES = w => w.replace(/(ss|sh|ch|x|z)es$/, '$1').replace(/([^s])s$/, '$1');
      const ingOnly = name => words.some(w => { const s = stemES(w);
        return s.length > 2 && !/ing$/.test(s)
          && new RegExp('\\b' + s + 'ings?\\b').test(name)
          && !new RegExp('\\b' + s + '(?:e?s)?\\b').test(name); });
      // A thing whose name only mentions a searched word just after "for" (at most four words between), and never before
      // it, is made FOR the thing, not the thing: the 30 Dec sweep found "Bosch X440 Best for Wood and Paint"
      // (jigsaw blades, £31.21–£31.70, 3 rows) among real paints — noted unfixed in that evening's sweep, now caught.
      // The two-word window was too narrow: the 31 Dec 01:4x overnight rank sweep of the tracker's own rows for "watch"
      // put FoneFunShop's "Rear Housing For Series 4 Apple Watch 44MM GPS Cellular LTE A2008" (£78, a spare back casing)
      // 7th and its "iBus S2 Tool For MFC Dongle Flash Apple Watch S2 & S3" (£143, a repair tool) 9th among real watches —
      // three and four words sit between "for" and "watch", so now up to four count.
      // The own engine has run this rule since 12 Dec 2026 ("Smeg KLF03 Spout Mesh Grill Filter for KLF03 Kettle",
      // api/lab/experiments/own-engine.js partFor); a name that says the word before "for" ("Smeg Mini Kettle for
      // travel", "Perfume Gift Set for Him" — perfume comes first) stays real. Same rule as lab/experiments/lib.js.
      const forPart = name => {
        // "gift" and "set" name a bundle, not the thing in it, so neither can be the word that makes a name "made for
        // the thing" (1 Jan 2027 02:5x D1 sweep): "Barbour Fragrance for Her Trio Gift Set" (£60) was demoted for
        // "perfume gift set" because "gift" sat inside "for Her Trio Gift Set" — a recipient, not a part.
        const key = words.filter(w => w.length > 1 && !/^(for|the|and|with|gift|sets?)$/.test(w));
        const f = key.length ? name.search(/\bfor\b/) : -1;
        if (f < 0) return false;
        const word = w => stemES(w) + '(?:e?s)?';
        return !key.some(w => new RegExp('\\b' + word(w) + '\\b').test(name.slice(0, f)))
          && key.some(w => new RegExp('^for\\s+(?:\\S+\\s+){0,4}' + word(w) + '\\b').test(name.slice(f)));
      };
      // A name that says a searched word with two different model numbers fits both, so it is the thing's accessory,
      // never the thing itself (31 Dec 2026, 03:5x D1 sweep): "dbramante1928 Greenland - iPhone 18 Pro/iPhone 17 Pro
      // - Clear" (£39.25) ranked FIRST for "iphone" — a case whose name never says "case" — with 7 of the top 8 the
      // same shape, above every real phone. A real product is one model ("Apple iPhone 15 256GB Pink (Renewed)" says
      // iPhone once). Two-letter words (tv) stay out: a real "55 TV / 65 TV" size range must not match. Same rule as
      // lab/experiments/lib.js.
      // Every content word must fit two models, or the shopper named the accessory itself: "iphone screen protector"
      // keeps the PanzerGlass protector real ("screen" and "protector" are not multi-fitted), while "iphone" and
      // "iphone 15" (a digit is not a content word) still demote it.
      const multiFit = name => { const key = words.filter(w => w.length >= 3 && !/^\d+$/.test(w));
        return key.length > 0 && key.every(w => {
          const nums = [...name.matchAll(new RegExp('\\b' + stemES(w) + '(?:e?s)?\\b[^a-z0-9]+(\\d+[a-z]*)', 'g'))].map(m => m[1]);
          return nums.length > 1 && new Set(nums).size > 1; }); };
      // The searched thing named with the same model code twice, once plain and once with a model word, is a thing made
      // for both models, never the thing itself (31 Dec 2026, 07:5x D1 sweep): "Xiaomi Vacuum Cleaner G20 / G20 Max Fi"
      // (£40.21, feed category "PC Components > Other") ranked FIRST for "vacuum cleaner", above the real £65.40
      // Rediffusion stick vacuum — the feed cuts the name at "Fi"; its EAN 6941812791646 is sold by Xiaomi's own shops
      // as the "Vacuum Cleaner G20 / G20 Max Filter Kit" (mi-home.lv and proshop.nl product pages, read 31 Dec 2026).
      // No shop names one vacuum "G20 / G20 Max": a real product is one model, as multiFit found for the iPhone cases.
      // The WHOLE searched phrase must sit right before the twin code, so "…G20 / G20 Max Filter Kit" stays real for
      // "vacuum cleaner filter kit" (the phrase doesn't end at the code) and "Charger for iPhone 15 / 15 Pro" stays a
      // real charger for "iphone charger" ("iphone charger" never appears together); "55 TV / 65 TV" size ranges stay
      // real too (different codes). Same rule as lab/experiments/lib.js.
      const twinFit = name => { const key = words.filter(w => !/^\d+$/.test(w));
        if (!key.length || key.join('').length < 3) return false;
        const phrase = key.map(w => stemES(w) + '(?:e?s)?').join('[^a-z0-9]+');
        return new RegExp('\\b' + phrase + '\\b[^a-z0-9]+([a-z]{0,3}\\d+[a-z]*)\\s*/\\s*\\1[ -](?:pro|plus|max|mini|lite|ultra|xl|se)\\b').test(name); };
      // A run of three or more codes sharing a letter prefix is a fits-list, never the thing itself (1 Jan 2027: the
      // 04:5x D1 sweep's noted leftover, rows re-read from D1 at 06:0x): "StarTech.com 14-inch MacBook Pro M1 M2 M3 M4
      // M5 Magnetic Laptop…" (£45.74) and its 16-inch twin (£51.74) — privacy screens whose names the feed cuts before
      // "Privacy", leaf bare "Peripherals" — still passed for "laptop" after the category-leaf rule, but no real laptop
      // is five chips. Likewise one model base said twice with two different model words: "StarTech.com 13-inch MacBook
      // Pro & MacBook Air Magnetic Laptop…" (£43.28) — no shop names one laptop both Pro and Air, as twinFit found for
      // "G20 / G20 Max". A searched word BEFORE the fit phrase says what the product is first, so "StarTech.com USB-C
      // Docking Station for MacBook Pro / Air M1 M2 M3 M4 M" (£176.69, same sweep) stays a real docking station for
      // "docking station", and "LogiLink Cable Tester RJ11. RJ12 & RJ45. with remote unit" (the 31 Dec tv sweep's
      // fixture) a real tester for "cable tester" — a code run after the thing's own name lists its ports or chips,
      // not what it hangs off. Paper sizes are a size range, not a fits-list: an "A4 A5 A6" notebook set stays real
      // for "notebook". Same two rules as lab/experiments/lib.js.
      const saidBefore = head => words.some(w => w.length > 1 && !/^\d+$/.test(w) && new RegExp('\\b' + stemES(w) + '(?:e?s)?\\b').test(head));
      const fitRun = name => { const m = /\b([a-z]{1,3})\d+[a-z]*(?:[^a-z0-9]+\1\d+[a-z]*){2,}/.exec(name);
        if (!m || /^a\d(?:[^a-z0-9]+a\d)+$/.test(m[0])) return false;
        return !saidBefore(name.slice(0, m.index)); };
      const MODEL_WORD = '(pro|air|plus|max|mini|lite|ultra|xl|se)';
      const pairFit = name => { const m = new RegExp('\\b([a-z]{3,}[0-9]*) ' + MODEL_WORD + '\\b[^a-z0-9]+\\1 (?!\\2\\b)' + MODEL_WORD + '\\b').exec(name);
        return !!m && !saidBefore(name.slice(0, m.index)); };
      // Case and screen-protector makers whose product names never say what the product is (31 Dec 2026, 03:5x D1
      // sweep): with multiFit in place the "iphone" top 4 were still "Noname SCREENOR EMPERED iPHONE 15" (£19.39, a
      // tempered-glass protector whose name arrives garbled), "Apple Otterbox Iphone 16 MagSafe" (£27.97), "DSLOWN
      // APPLE IPHONE SE 2020 TEMPEREDGLASS" (£15.29) and "Krusell Broby Cover iPhone 11 Olive" (£19.03 — "Cover" was
      // forgiven by the "iPhone" after it), all above the first real phone (£147.10). Like GERMAN_PART, only brands
      // read in the feeds join — never a guess — and every feed row of these brands is a case, cover or protector.
      // Searching the brand, or any protective-gear word (shopping FOR a case keeps cases real), skips the rule.
      const CASEMAKER = /\b(?:otterbox|dbramante1928|krusell|burga|panzerglass|screenor|dslown|xquisite|crong|zagg)\b/;
      const PROTECTIVEISH = /^(?:cases?|covers?|protectors?|screens?|glass|folios?|skins?|temperedglass)$/;
      const caseMaker = name => CASEMAKER.test(name) && !words.some(q => CASEMAKER.test(q)) && !words.some(q => PROTECTIVEISH.test(q));
      // Zero of a thing is not the thing (31 Dec 2026, 03:5x D1 sweep): "Zebra RFD40/RFD90 1DEV SLOT/0 TOASTER RFID
      // reader" (£142.50) ranked as a real toaster — "0 TOASTER" counts its toaster-style charging slots, i.e. it has
      // none. "Size 0" clothing and version numbers stay real: a size is the thing in a size, and the 0 in "HDMI 2.0 SWITCH" is a version digit, not an absence (acc-sweep-31dec-tv.test.mjs read it in the same sweep). Same rule as
      // lab/experiments/lib.js.
      const zeroOf = name => words.some(w => w.length > 2 && new RegExp('(?<!\\bsize )(?<!\\d[.,])\\b0 ' + stemES(w) + '(?:e?s)?\\b').test(name));
      // A searched word written between a separator and a plain colour is the product's COLOUR, never the product
      // (31 Dec 2026, 14:5x D1 sweep): "Fujifilm Instax mini LiPlay - Matcha Green VN EX D…" (£143.52, an instant
      // camera) was the feeds' ONLY answer for "matcha" — "Matcha Green" is the camera's shade, written the way shops
      // write colours after a dash ("… - Sage Green"). Only that whole shape counts: a spaced dash must sit right
      // before the searched word and a base colour right after it (a comma is a list, not a colour position: real
      // chargers say "… charger Headset, Smartphone Black …", the devices they charge plus the colour), so "Russell Hobbs Kettle White" and "Casio Watch
      // Black" (the product, then its colour, no dash) stay real, as does "Kettle - White" (the dash isn't before a
      // searched word). A colour of tea or its servings is the drink, not a shade ("Teapigs - Matcha Green Tea" stays
      // real), a name that also says the word outside the colour phrase stays real ("Matcha Whisk - Matcha Green"),
      // and typing the colour ("matcha green") keeps colour-named items real. Same rule as lab/experiments/lib.js.
      const COLOUR_BASE = '(?:green|blue|black|white|grey|gray|red|pink|purple|yellow|orange|brown|silver|gold|beige)';
      const colourNamed = name => !words.some(q => new RegExp('^' + COLOUR_BASE + '$').test(q)) && words.some(w => {
        if (w.length < 3 || /^\d+$/.test(w)) return false;
        const word = '\\b' + stemES(w) + '(?:e?s)?\\b';
        if (!new RegExp('[-–]\\s+' + word + '\\s+' + COLOUR_BASE + '\\b(?!\\s+(?:teas?|powders?|blends?|lattes?)\\b)').test(name)) return false;
        return [...name.matchAll(new RegExp(word, 'g'))].length === [...name.matchAll(new RegExp('[-–]\\s+' + word + '\\s+' + COLOUR_BASE + '\\b', 'g'))].length;
      });
      // Text after the count "N pc(s)" is the feed's own descriptor column — a genre ("Clementoni Batman Jigsaw puzzle
      // 1000 pc(s) Television/films", "Cartoons", "Comics"), a colour ("KMP H11 ink cartridge 1 pc(s) Black"), a shape
      // ("Zebra Z-Select 2000D 190 Tag 8640 pc(s) White Rectangle") — never the thing, which every such row names
      // BEFORE the count (a 1 Jan 2027 10:5x read of all 649 "pc(s)" feed rows: every tail is a descriptor). That
      // 10:5x D1 sweep ranked the three Clementoni jigsaw puzzles ("… 1000 pc(s) Television/films", £34.96–£39.43) as
      // the feeds' top 3 for "tv", above the first real TV (Samsung HG50Q60AAEU, £654.14): "television" appears ONLY
      // in that genre tail. So a row whose every searched-word match sits after the count is the tail's subject at
      // best, never the searched thing, and moves below real things, never removed. A searched word written before
      // the count keeps the row real: "black ink" keeps "KMP H11 ink cartridge 1 pc(s) Black" real ("ink" is before
      // the count), and "paw patrol" keeps the Paw Patrol jigsaw real (the theme is before the count), so theme
      // searches keep their merchandise. Same rule as lab/experiments/lib.js.
      const tailOnly = name => { const m = /\b\d+ ?pc\(s\)(?=\s+\S)/.exec(name); if (!m) return false;
        const head = name.slice(0, m.index + m[0].length);
        const hit = words.filter(w => has(name, w));
        return hit.length > 0 && hit.every(w => !has(head, w)); };
      // An accessory word only counts when it names what the product IS, so two shapes are forgiven (31 Dec 2026,
      // 00:1x D1 sweep of 12 demotion-risk queries — the first sweep to hunt OVER-demotion after a week of new rules):
      // 1) An accessory word right before a searched word describes the searched thing: "StarTech.com 2m (6.6ft) USB-C
      //    Charging Cable 2-Pack" (£16.03) and "Manhattan Dual USB-C Charging Cable" (£20.17) ARE the cables a
      //    "usb c cable" shopper wants, yet sat demoted under "charging"; "Samsonite Airglow … phone case Sleeve case"
      //    (£31.90), Hama's two Sleeve cases and "Mobilis 044023 … Pouch case" (£93.01) ARE phone cases, demoted under
      //    "sleeve"/"pouch". "Kettle Leads" stays down for "kettle" (the accessory word is AFTER the searched one),
      //    and "Charging Cable" still goes down for "phone charger" ("cable" isn't the searched word). A STATUS word
      //    (replacement, spare, compatible, refill) says the product's relation to another product, never what kind of
      //    thing it is, so it is never forgiven: "… Replacement Game Card Slot" stays down for "nintendo switch game"
      //    (the 22:5x sweep's finding, pinned in acc-sweep-30dec-2300.test.mjs).
      // 2) An accessory word just after "with" is something the product comes with, not what it is: "Belkin Power Bank
      //    11K with Retractable Cable" (£72.73) and 22K (£103.56) are real power banks, and "groov-e GVSP772BK Wave Duo
      //    Portable Bluetooth Speaker with Phone Stand" (£21.98) a real speaker — all three sat demoted. The same
      //    28-character window as BATT_OK's "with … batteries"; "Backpack with Laptop Compartment" stays down for
      //    "laptop" because "backpack" sits before the "with". Same two shapes in lab/experiments/lib.js.
      // A phrase match ("remote control") is forgiven when ANY of its words was typed: "tv remote" and "remote control
      // car" both mean the remote-controlled thing itself (31 Dec, with the phrase above).
      const accSearched = w => w.split(' ').some(part => words.some(q => q === part || q + 's' === part || q === part + 's' || (CABLEISH.test(part) && CABLEISH.test(q))));
      const STATUS_WORD = /^(?:replacement|spares?|compatible|refills?|accessor(?:y|ies))$/;
      // A refill right AFTER a searched word is the searched thing in another form, not its accessory (31 Dec 2026,
      // 02:5x D1 sweep): "printer ink" was answered FIRST by "Epson ColorWorks D3800e dye ink label printer"
      // (£1,456.76 — a printer, not ink) because every InkLab "printer ink refill Compatible" row (£12.06–£12.59),
      // which IS printer ink, sat demoted under "refill" and "compatible". A refill of ink is ink; a trailing
      // "Compatible" after that refill only says it is third-party, not what it is. So "refill(s)" is forgiven when
      // the word just before it was searched, and "compatible" when the words before it, skipping refill/cartridge
      // words, reach a searched word. "replacement" and "spare" stay unforgiven everywhere: a kettle's replacement
      // lid is a part, not a kettle. Searching "printer" alone still demotes the refills ("ink" was not searched),
      // so refills never outrank printers. Same rule as lab/experiments/lib.js.
      const REFILLISH = /^(?:refills?|cartridges?)$/;
      const prevSearched = (s, at) => { let head = s.slice(0, at);
        for (;;) { const m2 = head.match(/([a-z0-9]+)[^a-z0-9]*$/); if (!m2) return false;
          if (accSearched(m2[1])) return true; if (!REFILLISH.test(m2[1])) return false; head = head.slice(0, m2.index); } };
      const accWord = name => {
        const s = name.replace(CASE_OK, '').replace(BELT_OK, '').replace(CLAMP_OK, '').replace(FEATURE_OK, '');
        const withs = [...s.matchAll(/\bwith\b/g)].map(m => m.index);
        // "&" right after a searched word joins what the product COMES WITH, same shape as "with" (1 Jan 2027, 09:5x
        // D1 sweep): "TP-Link Robot Vacuum Cleaner & Auto-Empty Dock" (£256.39) was the feeds' only robot vacuum for
        // "vacuum cleaner", demoted under "dock" — the dock is the vacuum's own base, sold in the same box. Only an
        // "&" whose PREVIOUS word was searched counts ("Marks & Spencer … Kettle Leads" stays down for "kettle": the
        // word before its "&" is the brand's), and a STATUS word is never forgiven ("… & Replacement Brush" stays a
        // part, as in shape 1). Same rule as lab/experiments/lib.js.
        const ands = [...s.matchAll(/&/g)].map(m => m.index)
          .filter(i => { const w = (s.slice(0, i).match(/([a-z0-9]+)[^a-z0-9]*$/) || [])[1]; return !!w && accSearched(w); });
        return [...s.matchAll(ACC)].some(m => {
          if (accSearched(m[0])) return false;
          if (/^(?:refills?|compatible)$/.test(m[0]) && prevSearched(s, m.index)) return false;
          // A phrase match ("remote control") is the product's whole name, never a descriptor of the word after it:
          // "Sony RMF-TX200E remote control TV Press buttons" is the TV's remote, not a "remote-control TV" (31 Dec).
          const next = (s.slice(m.index + m[0].length).match(/^[^a-z0-9]+([a-z0-9]+)/) || [])[1];
          if (next && accSearched(next) && !STATUS_WORD.test(m[0]) && !m[0].includes(' ')) return false;
          return !withs.some(i => i < m.index && m.index - i <= 28)
            && !ands.some(i => i < m.index && m.index - i <= 28 && !STATUS_WORD.test(m[0]));
        });
      };
      const isPart = name => accWord(name)
        || (GERMAN_PART.test(name) && !words.some(q => GERMAN_PART.test(q)))
        || (LIGHTBULB.test(name) && !words.some(q => BULBISH.test(q)))
        || (GREETCARD.test(name) && !words.some(q => CARDISH.test(q)))
        || (BATTERYFOR.test(name) && !BATT_OK.test(name) && !words.some(q => BATTISH.test(q)))
        || (THINGBATT && THINGBATT.test(name) && !BATT_OK.test(name) && !words.some(q => BATTISH.test(q)))
        || (TRADELOT && TRADELOT.test(name) && !words.some(q => PROTECTIVEISH.test(q)))
        || (SERVICEPLAN.test(name) && !words.some(q => SERVICEISH.test(q)))
        || FITFOR.test(name)
        || ingOnly(name)
        || forPart(name)
        || multiFit(name)
        || twinFit(name)
        || fitRun(name)
        || pairFit(name)
        || zeroOf(name)
        || colourNamed(name)
        || tailOnly(name)
        || caseMaker(name);
      // Look-alikes move down with the accessories (api/engine/variant.mjs): an electric heat pad for "hot water bottle", a
      // cold-and-flu combo for "paracetamol", a dog shampoo for "shampoo". The care check of 6 Dec found 5 of the top 8 "hot water
      // bottle" results were heat pads; JP approved the Sandbox experiment "variant-not-item" in HQ on 26 Dec 2026 after 131+
      // trials that all worked. Like accessories, they are moved below the real things, never removed.
      // Spare parts named by word order move down too (Sandbox "parts-not-products", approved by JP in HQ on 1 Jan 2027
      // 15:27 UTC after 382 trials that all worked): "Laptop Battery", "Keyboard for Lenovo laptop", "BTI Projector Lamp for
      // Epson ..." read as parts, while "Laptop, 16GB RAM" stays a laptop. The Sandbox's rule is reused unchanged, like the
      // price-history badges; moved below the real things, never removed.
      const isAcc = name => isPart(name) || !!variantOf(name, words) || !!partOf(name, words);
      // A searched word that lives only inside the shop's stated brand is the maker's name, not the thing itself: the
      // 29 Dec 2026 D1 sweep showed all 12 top feed matches for "gloves" were ProGlove barcode-scanner gear and care
      // contracts ("PRO GLOVE Reel Lanyard" £14.05, "PRO GLOVE LANA PROGLOVE CARE 3Y" £343.56, brand "PRO GLOVE") —
      // porter stems "gloves" to "glove", which those names only say inside the brand. A search that is the brand
      // itself keeps its products real ("dyson", "lego", "pro glove": every brand word searched), and a searched word
      // written anywhere outside the brand still counts ("Samsonite … Suitcase" for "suitcase"). Feed rows only: the
      // live sources carry no stated brand, and a demoted row is moved below real things, never removed.
      const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const stem1 = w => (w.length > 3 && w.endsWith('s') && !/(ss|ies|us)$/.test(w) ? w.slice(0, -1) : w);
      const inName = (n, w) => { const s = escRe(stem1(w)); return new RegExp('\\b' + s + (stem1(w).length === 1 ? '\\b' : '')).test(n); };
      const brandOnly = r => {
        const b = String(r.brand || '').toLowerCase().trim();
        if (!b) return false;
        const bw = b.split(/[^a-z0-9]+/).filter(Boolean);
        if (!bw.length || bw.every(x => words.some(q => stem1(q) === stem1(x)))) return false; // the shopper searched the brand itself
        const name = String(r.name || '').toLowerCase();
        const stripped = name.replace(new RegExp('\\b' + bw.map(escRe).join('[^a-z0-9]+') + '\\b', 'g'), ' ');
        if (stripped === name) return false; // the brand isn't written in the name: nothing to judge
        return words.some(w => inName(name, w) && !inName(stripped, w));
      };
      // A maker's software service line is a service, never the thing its name means in plain English: the 30 Dec 2026
      // evening D1 sweep found 6 of the top 12 feed matches for "umbrella" were Cisco Umbrella SKUs — "Cisco UMBRELLA
      // SUPPORT - PLATINUM", "CISCO UMBRELLA SIG SECURITY", "CISCO UMBRELLA DNS SECURITY", "UMBRELLA CLOUD SECURITY
      // FOR SP" (brand "Cisco", IT-Supplies) — a cloud security subscription, nothing that keeps rain off. Only lines
      // whose SKU names themselves say so go here (those four say SUPPORT/SECURITY and not one names a physical thing),
      // the same written-evidence bar as SISTER_SHOPS in the lab. Searching the maker ("cisco", "cisco umbrella") keeps
      // them real, and a demoted row is moved below real things, never removed. Feed rows only, like brandOnly: the live
      // sources carry no stated brand.
      // 30 Dec 21:5x sweep: every one of the 37 feed matches for "foundation" was an enterprise software or service SKU
      // (HPE 24, Cisco 6, Lenovo 4, Zebra, Opengear, Microsoft) and not one a makeup foundation. The service/course/support
      // rows were already demoted, but "CISCO ONE FOUNDATION LICENSE" (£890.47), "Cisco C1 BRANCH WAN FOUNDATION"
      // (£2,094.65), "ENH SW CISCO ONE FOUNDATION", "HPE Aruba Networking 90xx SD-Branch Gateway Foundation Base Plus"
      // (£1,179.06), "HPE Veeam Data Platform Foundation Enterprise Perpetual" (£919.01) and "Microsoft Visual Studio
      // Team Foundation Server - License & Software Assurance" (£107.81) passed as the real thing — their SKU names say
      // LICENSE / SW / Perpetual / Gateway, never a physical thing, so those three makers' Foundation lines join here.
      const SOFTWARE_LINES = [{ brand: 'cisco', line: 'umbrella' }, { brand: 'cisco', line: 'foundation' },
        { brand: 'hpe', line: 'foundation' }, { brand: 'microsoft', line: 'foundation' }];
      const softwareLine = r => { const b = String(r.brand || '').toLowerCase();
        return SOFTWARE_LINES.some(l => b.includes(l.brand) && !words.some(q => stem1(q) === l.brand)
          && words.some(q => stem1(q) === l.line) && inName(String(r.name || '').toLowerCase(), l.line)); };
      // The feed's own category says what a product IS, even where the feed cuts the name off before the telling word
      // (1 Jan 2027 04:5x D1 sweep): "laptop"'s top feed result was "Tucano IDEA Notebook 13"/14" and MacBook Pro 14"
      // Messen" (£22.56) — a messenger BAG, cut mid-word, filed by the shop under "Laptops > Cases & Covers" — with
      // "Kensington FLYLIGHT USB NOTEBOOK" (a clip-on light, "Laptops > Laptop Accessories") 4th and two Manhattan
      // charging cabinets ("Portable Device Management Carts & Cabinets", £946.37 and £1,238.99) 6th and 7th, above
      // every real Chromebook; "nintendo switch game" ranked the "Nintendo Switch 2 Piranha Kamera Camera" ("Console
      // Accessories > Game Accessories") 8th. The name rules can't see a word the feed cut away, but the shop filed
      // the row under a path whose LEAF (the segment before the doubled ">PCHub Root" copy) names its kind, so that
      // leaf counts as the shop's word for what the row is. Only leaves read in the feeds join, each with the kind
      // words a shopper could type to mean it: typing one ("laptop case", "monitor arm") keeps those rows real, real
      // products' leaves that sweep showed (Laptops, Monitors, Power Banks, Portable Consoles, Games) never join, and
      // a demoted row moves below real things, never removed. Feed rows only: the live sources carry no category.
      const CAT_KINDS = new Map([
        ['cases & covers', ['case', 'cover']], ['laptop accessories', ['accessory']],
        ['arms & stands', ['arm', 'stand']], ['cable locks', ['lock']],
        ['portable device management carts & cabinets', ['cart', 'cabinet']],
        ['rechargeable batteries', ['battery']], ['game accessories', ['accessory']],
        ['console cases', ['case']],
      ]);
      const catLeaf = c => { const s = String(c || '').toLowerCase(), i = s.indexOf('>pchub root');
        const path = i >= 0 ? s.slice(0, i) : s; return path.slice(path.lastIndexOf('>') + 1).trim(); };
      const norm1 = w => w.replace(/ies$/, 'y').replace(/([^s])s$/, '$1');
      const catKind = r => { const kinds = CAT_KINDS.get(catLeaf(r.cat));
        return !!kinds && !words.some(q => kinds.includes(norm1(q))); };
      // Rows imported before 17 Dec 2026 still carry feed HTML entities ("&amp;", "&#039;"): show the real character until
      // the next feed run rewrites them (the importer decodes on the way in since that date).
      const unent = s => String(s || '').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
      const seen = new Set(), groups = { today: [], tomorrow: [], unknown: [], later: [] };
      // Live Amazon and eBay items: keep only ones that really are the thing searched for, at most 4 per source in each arrival group
      // (word matching is `has`, defined above the database search, which shares it).
      // eBay titles must have every word; Amazon's own search is sharper, so its titles need only half of them ("phone charger usb" → "Anker USB C Charger").
      const half = Math.ceil(words.length / 2);
      const tag = (src, list) => list.map(p => ({ ...p, src }));
      const live = [...[...tag('amazon', await amazonPromise), ...tag('cj', await cjPromise)].filter(p => words.filter(w => has(p.name.toLowerCase(), w)).length >= half),
        ...tag('ebay', await livePromise).filter(p => words.every(w => has(p.name.toLowerCase(), w)))];
      live.forEach(p => { TR[p.src].matched = (TR[p.src].matched || 0) + 1; });
      if (trace) live.forEach(p => { const t = TR[p.src], d = p.arriveDate || 'no estimate'; t.byDay = t.byDay || {}; t.byDay[d] = (t.byDay[d] || 0) + 1; }); // when matching items would arrive
      const liveCount = {};
      rows.map(r => ({ ...r, acc: isAcc(r.name.toLowerCase()) || brandOnly(r) || softwareLine(r) || catKind(r) ? 1 : 0 }))
        .sort((a, b) => a.acc - b.acc || a.score - b.score || a.price - b.price)
        .forEach(r => {
          // The shop's name in small letters, as Vefra Direct and the live sources below write it. Until 14 Dec 2026 it was
          // left as typed here, so a shop in both a feed and Vefra Direct ("Umbrella Heaven") showed the same product twice (merge.test.mjs).
          const key = String(r.shop || '').toLowerCase() + '|' + r.name.toLowerCase();
          const g = groups[r.speed] || groups.unknown;
          if (seen.has(key) || g.length >= (r.local ? 12 : 8)) return; // local shops keep a place even when big shops fill the group
          seen.add(key);
          g.push({ src: r.local ? 'local' : r.direct ? 'direct' : 'feeds', shop: r.shop, name: unent(r.name), brand: unent(r.brand), price: r.price, was: r.was, img: r.img, url: r.url, stock: r.stock, speed: r.speed in groups ? r.speed : 'unknown', cutoff: r.cutoff, arrive: r.arrive, fee: r.dfee, accessory: !!r.acc, updated: r.updated,
            ...(r.local ? { local: true, collect: r.collect, shopId: r.shopId, phone: r.phone, arriveDate: r.arriveDate || undefined } : {}),
            ...(r.direct ? { direct: true, shopId: r.shopId, arriveDate: r.arriveDate || undefined } : {}) });
        });
      // Vefra Direct (the own engine): after the shops that signed up, before the marketplaces, at most 8 per arrival group.
      // Its items pass the same accessory rules as every other source: the 17:50 sprint run on 1 Jan 2027 found live
      // "laptop" STILL led by "Screwdriver Set Relife RL728B Laptop Repair" (£19, FoneFunShop) 45 minutes after e456ed3
      // taught partOf to catch it — the rule was deployed, but own-engine rows were the one source pushed without isAcc,
      // so the set arrived with no accessory flag, led the list (FoneFunShop delivers fast) and could even be chosen as
      // a pick. Flagged and sorted below the engine's real things now, never removed, like every other source's accessories.
      (await ownPromise).map(p => ({ ...p, acc: isAcc(p.name.toLowerCase()) ? 1 : 0 }))
        .sort((a, b) => a.acc - b.acc)
        .forEach(p => {
          const g = groups[p.speed] || groups.unknown;
          const key = p.shop.toLowerCase() + '|' + p.name.toLowerCase();
          if (seen.has(key) || g.length >= 8) return;
          seen.add(key);
          const { acc, ...rest } = p;
          g.push({ src: 'own', ...rest, accessory: !!acc });
        });
      // Next day first: a live source can fill the today and tomorrow groups (up to 8 each), but adds only 3 slower items
      // once something faster exists, so the page leads with what arrives soonest. With nothing fast, it shows up to 6 slower ones.
      const liveFast = live.some(p => (p.speed === 'today' || p.speed === 'tomorrow') && !isAcc(p.name.toLowerCase()));
      // Items with no delivery estimate are listed above slower dated ones, so only 2 of those per source.
      const liveCap = speed => speed === 'today' || speed === 'tomorrow' ? 8 : speed === 'unknown' ? 2 : liveFast ? 3 : 6;
      // Soonest arrival first within each group (so Monday beats Wednesday when nothing comes tomorrow), then the source's own order.
      live.map((p, i) => ({ ...p, acc: isAcc(p.name.toLowerCase()) ? 1 : 0, i }))
        .sort((a, b) => a.acc - b.acc || (a.arriveDate || '9').localeCompare(b.arriveDate || '9') || a.i - b.i)
        .forEach(p => {
          const g = groups[p.speed] || groups.unknown;
          const key = p.shop.toLowerCase() + '|' + p.name.toLowerCase(), n = p.shop + '|' + p.speed;
          if (seen.has(key) || g.length >= 8 || (liveCount[n] || 0) >= liveCap(p.speed)) return;
          seen.add(key); liveCount[n] = (liveCount[n] || 0) + 1;
          const { acc, i, ...rest } = p; g.push({ ...rest, accessory: !!acc });
        });
      const uk = [...groups.today, ...groups.tomorrow, ...groups.unknown, ...groups.later];
      const abroadAll = (await abroadPromise).filter(p => words.every(w => has(p.name.toLowerCase(), w)));
      const abroad = pickAbroad(abroadAll, uk, isAcc);
      // The 30-minute watchdog's own canary searches are not shoppers: on 14 Dec ~250 of ~350 gap rows since 7 Dec were
      // "air fryer", "hdmi cable", "kettle" and "phone case" from the watchdog, inflating the "nothing by tomorrow" figure in HQ.
      // The Sandbox's hourly trials are not shoppers either: they call this worker as nolag-api.lab (api/lab/lab.js). On 23 Dec
      // the watchdog counted 0 shopper searches in 24 h, yet gaps had a row every hour at :17-:18 (often twice, e.g. "power bank"
      // at 05:17:58 and 05:18:13), so HQ's "29 of 62 searches had nothing by tomorrow" was entirely trial traffic.
      if (abroadAll.length && !NOT_SHOPPERS.has(url.hostname)) logGap(env, ctx, q, uk, abroad, abroadAll.length);
      TR.abroad.matched = abroadAll.length;
      const products = [...uk, ...abroad.items.map(p => ({ ...p, src: 'abroad' }))];
      // Nothing matched: up to 5 links to UK shops' own search pages for this kind of item (approved by JP in HQ on 13 Dec 2026,
      // from the Sandbox experiment no-match-rescue). Links only: nothing is read from the shops. Not added when anything was found.
      const rescue = products.length ? null : await rescueLinks(env, q).catch(() => []);
      if (!trace) return out({ products: products.map(({ src, ...p }) => p), ...(rescue ? { rescue } : {}) });
      const kept = {}; products.forEach(p => { kept[p.src] = (kept[p.src] || 0) + 1; });
      const sources = SOURCES.map(([id, name, kind]) => ({ id, name, kind, on: sourceOn(env, id), ...TR[id], kept: kept[id] || 0,
        ...(id === 'own' && OWN_TRACE ? { detail: OWN_TRACE } : {}) })); // which of the own engine's reads was its wait (see OWN_TRACE)
      return out({ products, ...(rescue ? { rescue } : {}), trace: { q, words, area, ms: Date.now() - T0, sources,
        groups: { today: groups.today.length, tomorrow: groups.tomorrow.length, unknown: groups.unknown.length, later: groups.later.length, abroad: abroad.items.length },
        accessoriesMovedDown: products.filter(p => p.accessory).length, ukCheapest: uk.filter(p => !p.accessory).length ? r2(Math.min(...uk.filter(p => !p.accessory).map(ukTotal))) : null } });
    }

    // ---------- overseas supplier database: private, shown only in the engine view until JP decides to put it live ----------
    // Open while no control key exists; once REPORT_KEY is saved it needs ?key= (the engine view and HQ send the key saved on the device).
    if (url.pathname === '/suppliers' && req.method === 'GET') {
      const reply = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
      if (env.REPORT_KEY && url.searchParams.get('key') !== env.REPORT_KEY) return reply({ locked: true, error: 'Needs your control key (type it once in HQ, Settings, on this device).' }, 401);
      return reply(await supplierReport(env, (url.searchParams.get('q') || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80), url.searchParams.get('all') === '1'));
    }

    // ---------- Vefra Direct: online shops that sign up with Vefra themselves ----------
    if (url.pathname === '/direct/apply' && req.method === 'POST') return directApply(req, env, cors, origin);
    if (url.pathname === '/direct/stats' && req.method === 'GET') return directStats(env, url);
    if (url.pathname === '/direct/shop' && req.method === 'POST') return directShopPost(req, env);
    if (url.pathname === '/direct/clicks.csv' && req.method === 'GET') return directClicksCsv(env, url);
    if (url.pathname === '/direct/admin' && req.method === 'GET') return directAdminGet(env, url);
    if (url.pathname === '/direct/admin' && req.method === 'POST') return directAdminPost(req, env);
    const goMatch = url.pathname.match(/^\/go\/([a-z0-9-]{2,50})$/);
    if (goMatch && req.method === 'GET') return directGo(req, env, ctx, url, goMatch[1]);

    // ---------- source finder: which shops Vefra could connect, and the permitted route for each (private, like /suppliers) ----------
    if (url.pathname === '/sources' && req.method === 'GET') {
      const reply = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
      if (env.REPORT_KEY && url.searchParams.get('key') !== env.REPORT_KEY) return reply({ locked: true, error: 'Needs your control key (type it once in HQ, Settings, on this device).' }, 401);
      return reply(await sourceReport(env));
    }

    // ---------- more shops for a search, from the source finder's research (public; only checked shops with fast delivery) ----------
    if (url.pathname === '/shops' && req.method === 'GET') {
      const reply = b => new Response(JSON.stringify(b), { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
      return reply(await moreShops(env, (url.searchParams.get('q') || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 100)));
    }

    // ---------- HQ: hide or show a researched shop to shoppers. Control key only. ----------
    if (url.pathname === '/admin/sources' && req.method === 'POST') {
      const reply = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
      const text = await req.text();
      if (text.length > 2000) return reply({ ok: false, error: 'Too long.' }, 413);
      let b; try { b = JSON.parse(text); } catch { return reply({ ok: false, error: 'Bad request.' }, 400); }
      if (!env.REPORT_KEY) return reply({ ok: false, error: 'Switched off until you save a control key (REPORT_KEY) in GitHub.' }, 403);
      if (b.key !== env.REPORT_KEY) return reply({ ok: false, error: 'That control key doesn’t match the REPORT_KEY saved in GitHub.' }, 403);
      const id = String(b.id || ''), hidden = b.hidden ? 1 : 0;
      const r = await env.DB.prepare('UPDATE shop_routes SET hidden = ?, updated = ? WHERE id = ?').bind(hidden, new Date().toISOString(), id).run();
      if (!(r.meta ? r.meta.changes : r.changes)) return reply({ ok: false, error: 'No such shop.' }, 404);
      try { await env.DB.prepare('INSERT INTO lab_log (ts, experiment, who, text) VALUES (?, NULL, ?, ?)').bind(new Date().toISOString(), 'JP', (hidden ? 'Hid ' : 'Showed ') + id + (hidden ? ' from shoppers' : ' to shoppers again')).run(); } catch {}
      return reply({ ok: true, id, hidden: !!hidden });
    }

    // ---------- HQ: add or correct a supplier. Only with the control key; switched off until REPORT_KEY exists. Every change is logged. ----------
    if (url.pathname === '/admin/suppliers' && req.method === 'POST') {
      const reply = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
      const text = await req.text();
      if (text.length > 6000) return reply({ ok: false, error: 'Too long.' }, 413);
      let b; try { b = JSON.parse(text); } catch { return reply({ ok: false, error: 'Bad request.' }, 400); }
      if (!env.REPORT_KEY) return reply({ ok: false, error: 'Edits are switched off until you save a control key (REPORT_KEY) in GitHub.' }, 403);
      if (b.key !== env.REPORT_KEY) return reply({ ok: false, error: 'That control key doesn’t match the REPORT_KEY saved in GitHub.' }, 403);
      const r = await saveSupplier(env, b);
      return reply(r, r.ok ? 200 : 400);
    }

    // ---------- record an event ----------
    if (url.pathname === '/event' && req.method === 'POST') {
      if (!ALLOWED_ORIGINS.includes(origin)) return new Response('forbidden', { status: 403, headers: cors });
      const body = await req.text();
      if (body.length > 2000) return new Response('too large', { status: 413, headers: cors });
      let e;
      try { e = JSON.parse(body); } catch { return new Response('bad json', { status: 400, headers: cors }); }
      const text = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
      const type = text(e.type, 10);
      if (!TYPES.includes(type)) return new Response('bad type', { status: 400, headers: cors });
      const area = text(e.area, 8);
      await env.DB.prepare(
        'INSERT INTO events (ts, type, typed, understood, matched, area, shop, position, sort, results, session) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(
        new Date().toISOString(),
        type,
        text(e.typed, 120),
        text(e.understood, 120),
        e.matched === true ? 1 : e.matched === false ? 0 : null,
        outward(area),
        text(e.shop, 20),
        Number.isInteger(e.position) ? e.position : null,
        text(e.sort || e.act, 10),
        Number.isInteger(e.results) ? e.results : null,
        text(e.session, 16),
      ).run();
      return new Response(null, { status: 204, headers: cors });
    }

    // ---------- HQ: searches nobody clicked in the last 7 days (published from the Sandbox, 7 Dec). Needs the control key. ----------
    if (url.pathname === '/noclick' && req.method === 'GET') {
      const reply = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
      if (!env.REPORT_KEY || url.searchParams.get('key') !== env.REPORT_KEY) return reply({ locked: true, error: 'Needs your control key (type it once in HQ, Settings, on this device).' }, 401);
      try { return reply(await noClickReportChecked(env, 7)); } catch { return reply({ error: 'Couldn’t read the search log.' }, 500); }
    }

    // ---------- reports (protected by your secret key) ----------
    if (url.pathname === '/report' || url.pathname === '/export.csv') {
      if (!env.REPORT_KEY || url.searchParams.get('key') !== env.REPORT_KEY) return new Response('not allowed', { status: 401 });
      const days = Math.min(365, Math.max(1, parseInt(url.searchParams.get('days') || '7', 10) || 7));
      const since = new Date(Date.now() - days * 864e5).toISOString();

      if (url.pathname === '/export.csv') {
        const { results } = await env.DB.prepare('SELECT * FROM events WHERE ts >= ? ORDER BY ts').bind(since).all();
        const cols = ['ts', 'type', 'typed', 'understood', 'matched', 'area', 'shop', 'position', 'sort', 'results', 'session'];
        const cell = v => (v == null ? '' : /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
        const csv = [cols.join(',')].concat(results.map(r => cols.map(c => cell(r[c])).join(','))).join('\n');
        return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="vefra-events-${days}d.csv"` } });
      }

      const q = (sql, ...args) => env.DB.prepare(sql).bind(since, ...args).all().then(r => r.results);
      const [byType, visits, topSearches, notUnderstood, clicksByShop, clicksByProduct, doit, byHour, byArea, localLeads] = await Promise.all([
        q('SELECT type, COUNT(*) AS n FROM events WHERE ts >= ? GROUP BY type'),
        q("SELECT COUNT(DISTINCT session) AS visits_that_searched FROM events WHERE ts >= ? AND type = 'search'"),
        q("SELECT COALESCE(understood, typed) AS search, COUNT(*) AS n FROM events WHERE ts >= ? AND type = 'search' GROUP BY 1 ORDER BY n DESC LIMIT 25"),
        q("SELECT LOWER(typed) AS typed, COUNT(*) AS n FROM events WHERE ts >= ? AND type = 'search' AND matched = 0 GROUP BY 1 ORDER BY n DESC LIMIT 25"),
        q("SELECT shop, COUNT(*) AS clicks FROM events WHERE ts >= ? AND type = 'click' GROUP BY shop ORDER BY clicks DESC"),
        q("SELECT understood AS product, shop, COUNT(*) AS clicks, ROUND(AVG(position), 1) AS avg_position FROM events WHERE ts >= ? AND type = 'click' GROUP BY 1, 2 ORDER BY clicks DESC LIMIT 40"),
        q("SELECT understood AS product, COUNT(*) AS n FROM events WHERE ts >= ? AND type = 'doit' GROUP BY 1 ORDER BY n DESC"),
        q("SELECT CAST(strftime('%H', ts) AS INTEGER) AS hour_utc, COUNT(*) AS searches FROM events WHERE ts >= ? AND type = 'search' GROUP BY 1 ORDER BY 1"),
        q("SELECT area, COUNT(*) AS searches FROM events WHERE ts >= ? AND type = 'search' AND area IS NOT NULL GROUP BY area ORDER BY searches DESC LIMIT 20"),
        q("SELECT shop, SUM(sort = 'call') AS calls, SUM(sort = 'web') AS website_visits, COUNT(*) AS leads FROM events WHERE ts >= ? AND type = 'local' GROUP BY shop ORDER BY leads DESC"),
      ]);
      // Searches where buying from abroad was cheaper, all costs included: the shortlist of products worth bringing in.
      const priceGaps = await q(`SELECT q AS search, COUNT(*) AS searches, ROUND(AVG(uk_min), 2) AS uk_cheapest, ROUND(AVG(uk_fast_min), 2) AS uk_cheapest_today_or_tomorrow,
        ROUND(AVG(abroad_min), 2) AS abroad_cheapest_all_in, ROUND(AVG(uk_min - abroad_min), 2) AS average_gap, MAX(same_item_save) AS best_same_item_saving,
        GROUP_CONCAT(DISTINCT origin) AS from_countries FROM gaps WHERE ts >= ? AND abroad_min IS NOT NULL GROUP BY q
        ORDER BY SUM(CASE WHEN uk_min > abroad_min THEN 1 ELSE 0 END) DESC, searches DESC LIMIT 30`).catch(() => []);
      const count = t => (byType.find(r => r.type === t) || {}).n || 0;
      const searches = count('search'), clicks = count('click');
      const report = {
        period_days: days,
        totals: {
          searches,
          visits_that_searched: visits[0]?.visits_that_searched || 0,
          shop_clicks: clicks,
          click_rate: searches ? Math.round((100 * clicks) / searches) + '%' : '0%',
          do_it_for_me: count('doit'),
          sort_changes: count('sort'),
          local_shop_leads: count('local'),
          shop_listings_sent: count('listing'),
        },
        top_searches: topSearches,
        searches_we_did_not_understand: notUnderstood,
        clicks_by_shop: clicksByShop,
        clicks_by_product_and_shop: clicksByProduct,
        do_it_for_me_by_product: doit,
        searches_by_hour_utc: byHour,
        leads_by_local_shop: localLeads,
        searches_by_area: byArea,
        cheaper_from_abroad: priceGaps,
      };
      return new Response(JSON.stringify(report, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    }

    // ---------- watchdog: health of every part, problems and fixes, ideas waiting for the founder ----------
    // ---------- what's running: every background machine, its last run and whether it's overdue ----------
    // Read-only, built from the rows each machine writes anyway, so it stays truthful even when saves are capped.
    // The Progress sheet, as data and as a spreadsheet file (newest first)
    if ((url.pathname === '/stats' || url.pathname === '/stats.csv') && req.method === 'GET') {
      const rows = await statRows(env); // searches and clicks come from the visitor log, not from the midnight row
      if (url.pathname === '/stats') return new Response(JSON.stringify({ rows }), { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' } });
      const cols = rows.length ? Object.keys(rows[0]) : ['day'];
      const csv = '\ufeff' + [cols.join(','), ...rows.map(r => cols.map(k => r[k] ?? '').join(','))].join('\r\n');
      return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="vefra-progress.csv"', 'Access-Control-Allow-Origin': '*' } });
    }

    // Every number the charts in HQ and on the pitch page need, saved for 30 minutes at a time (engine/pulse.mjs)
    if (url.pathname === '/pulse' && req.method === 'GET') {
      return new Response(JSON.stringify(await pulse(env)), { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' } });
    }

    if (url.pathname === '/modules' && req.method === 'GET') {
      const reply = b => new Response(JSON.stringify(b), { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=60' } });
      const one = async (sql) => { try { return (((await env.DB.prepare(sql).all()).results || [])[0] || {}).t || null; } catch { return null; } };
      const mods = [
        { id: 'watchdog', name: 'Watchdog (self-checks and fixes)', where: 'Cloudflare, every 30 min', everyMin: 40, t: await one('SELECT MAX(ts) AS t FROM checks') },
        { id: 'feeds', name: 'Product feeds (signed-up shops, several times a day)', where: 'GitHub', everyMin: 390, // asked for hourly, but GitHub skips most slots: gaps of up to 6 hours are normal (27 Dec 2026 run history)
          t: await one('SELECT MAX(t) AS t FROM (SELECT MAX(updated) AS t FROM shops UNION ALL SELECT MAX(feed_ok) FROM direct_shops)') }, // every run reads the test shop's file, so its time is the last run
        { id: 'tracker', name: 'Vefra Direct tracker (reads allowed shops nightly)', where: 'GitHub', everyMin: 1560, t: await one('SELECT MAX(ts) AS t FROM tracker_runs') },
        { id: 'permscan', name: 'Permission scan (green, amber, red; daily)', where: 'GitHub', everyMin: 1560, t: await one("SELECT ts AS t FROM lab_cache WHERE k = 'permscan|summary'") },
        { id: 'sourcefinder', name: 'Source finder (new shops and facts, hourly)', where: 'Claude', everyMin: 90, t: await one('SELECT MAX(updated) AS t FROM shop_routes') },
        { id: 'trials', name: 'Sandbox trials (every experiment, hourly)', where: 'Cloudflare', everyMin: 90, t: await one('SELECT MAX(ts) AS t FROM lab_runs') },
        { id: 'rnd', name: 'Research and development (builds in the Sandbox, hourly)', where: 'Claude', everyMin: 150, t: await one("SELECT MAX(replace(ts, ' ', 'T')) AS t FROM lab_log WHERE who != 'JP'") },  // some writers store "2026-12-28 01:02:50" (no T), which MAX() ranks below every ISO ts of the day
        { id: 'suppliers', name: 'Overseas supplier research (nightly)', where: 'Claude', everyMin: 1560, t: await one('SELECT MAX(ts) AS t FROM supplier_changes') },
      ];
      // Hourly Amazon prices (1 Jan 2027): listed only once the Creators API keys are saved, so HQ doesn't show a red
      // "Never" for a machine that is simply waiting for Amazon. 130 minutes: two turns can be up to 105 minutes apart (:11 then :56).
      if (sourceOn(env, 'amazon')) mods.push({ id: 'amazonhour', name: 'Amazon prices (official API, hourly)', where: 'Cloudflare', everyMin: 130, t: await one('SELECT MAX(ts) AS t FROM amazon_searches') });
      const now = Date.now();
      for (const m of mods) { const age = m.t ? Math.round((now - Date.parse(m.t)) / 60000) : null;
        m.ageMin = age; m.status = age == null ? 'never' : age <= m.everyMin ? 'ok' : age <= m.everyMin * 2 ? 'late' : 'overdue'; delete m.everyMin; }
      // What each machine produced lately, read from the rows it writes anyway. Any query that fails just leaves the line out.
      const row = async (sql) => { try { return (((await env.DB.prepare(sql).all()).results) || [])[0] || null; } catch { return null; } };
      const byId = Object.fromEntries(mods.map(m => [m.id, m]));
      // Times are saved as 2027-01-01T15:30:00Z. datetime('now') writes a space instead of the T, which sorts before it, so until
      // 1 Jan 2027 "last half hour" took in the whole day so far and "last 24h" up to two days. And the four information-only
      // checks (visitors and so on) were counted as warnings: "10 of 15 checks fine, 5 with warnings" on a day with none.
      const wd = await row("SELECT COUNT(DISTINCT name) AS n, COUNT(DISTINCT CASE WHEN status IN ('warn', 'fail') THEN name END) AS bad, SUM(CASE WHEN COALESCE(fixed, '') != '' THEN 1 ELSE 0 END) AS fixed FROM checks WHERE ts >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-35 minutes')");
      if (wd && wd.n) byId.watchdog.made = `last half hour: ${wd.n - (wd.bad || 0)} of ${wd.n} checks fine${wd.bad ? `, ${wd.bad} with warnings` : ''}${wd.fixed ? `, ${wd.fixed} fixed by itself` : ''}`;
      const fe = await catalogueNow(env);
      if (fe) byId.feeds.made = fe.products ? `${fe.products} products live from ${fe.shops.length} signed-up shop${fe.shops.length === 1 ? '' : 's'}` : 'nothing to load yet: no signed-up shops and no network feed';
      const tr = await row("SELECT COUNT(*) AS shops, SUM(found) AS found, SUM(added) AS added, SUM(changed) AS changed FROM tracker_runs WHERE ts >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 day')");
      if (tr && tr.shops) byId.tracker.made = `last 24h: read ${tr.shops} shops, saw ${tr.found || 0} products, ${tr.added || 0} new, ${tr.changed || 0} price changes`;
      const ps = await row("SELECT SUM(json_extract(v, '$.overall') = 'green') AS g, SUM(json_extract(v, '$.overall') = 'amber') AS a, SUM(json_extract(v, '$.overall') = 'red') AS r FROM lab_cache WHERE k LIKE 'permscan|%' AND k != 'permscan|summary'");
      if (ps && (ps.g || ps.a || ps.r)) byId.permscan.made = `${ps.g || 0} green, ${ps.a || 0} amber, ${ps.r || 0} red`;
      const sf = await row("SELECT SUM(added >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 day')) AS a, SUM(checked >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 day')) AS c, COUNT(*) AS n FROM shop_routes");
      if (sf) byId.sourcefinder.made = `last 24h: ${sf.a || 0} shops added, ${sf.c || 0} fact-checked (${sf.n} in the book)`;
      const tl = await row("SELECT COUNT(*) AS n, COUNT(DISTINCT experiment) AS e FROM lab_runs WHERE ts >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 day')");
      if (tl && tl.n) byId.trials.made = `last 24h: ${tl.n} trial searches across ${tl.e} experiment${tl.e === 1 ? '' : 's'}`;
      const ex = await row("SELECT SUM(status = 'ready') AS r, SUM(status = 'testing' OR status = 'building') AS t, SUM(status = 'idea') AS i FROM experiments");
      if (ex) byId.rnd.made = `${ex.r || 0} waiting for your Approve, ${ex.t || 0} in work, ${ex.i || 0} ideas queued`;
      const su = await row("SELECT (SELECT COUNT(*) FROM suppliers) AS n, COUNT(*) AS ch, COUNT(DISTINCT supplier) AS s FROM supplier_changes WHERE ts >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 day')");
      const az = byId.amazonhour && await row("SELECT COUNT(*) AS n, SUM(n) AS p FROM amazon_searches WHERE ts >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-130 minutes')");
      if (az && az.n) byId.amazonhour.made = `last 2 hours: ${az.n} searches refreshed, ${az.p || 0} Prime products held (kept 24 hours at most)`;
      if (su) byId.suppliers.made = su.ch ? `last 24h: ${su.ch} facts updated on ${su.s} supplier${su.s === 1 ? '' : 's'} (${su.n} listed)` : `${su.n} suppliers listed; nothing new in 24h`;
      // Approved idea #17: a permission scan that crashed or was killed shows as Failed the same morning, not only once the
      // summary is a day old (16 Dec: the 01:22 and 03:14 scans crashed and nothing flagged it; 19 Dec 10:52: killed at 30 min).
      // Reads the repository's public run list, no key; if GitHub doesn't answer, the line just keeps its age-based status.
      try {
        const gr = await fetch(PERMSCAN_RUNS, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'nolag-modules' } });
        if (gr.ok) { const p = permscanRunProblem(((await gr.json()).workflow_runs || [])[0], byId.permscan.t);
          if (p) { byId.permscan.status = 'failed'; byId.permscan.made = p + (byId.permscan.made ? ' · last good scan: ' + byId.permscan.made : ''); } }
      } catch {}
      return reply({ ts: new Date(now).toISOString(), note: 'Times show when each machine last left a mark in the database. On a day when the free plan refuses saves, machines run but cannot leave marks, so they read late until midnight.', modules: mods });
    }

    if (url.pathname === '/health' && req.method === 'GET') {
      const reply = (b, status = 200) => new Response(JSON.stringify(b, null, 2), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
      if (url.searchParams.get('run') === '1') { // "Run checks now" button: at most once every 5 minutes
        const last = await lastRunTime(env);
        if (!last || Date.now() - Date.parse(last) > 5 * 60 * 1000) await watchdog(env, ctx, app);
      }
      return reply(await healthReport(env));
    }
    if (url.pathname === '/ideas' && req.method === 'POST') {
      const reply = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
      let b; try { b = JSON.parse(await req.text()); } catch { return reply({ ok: false, error: 'bad request' }, 400); }
      if (!env.REPORT_KEY || b.key !== env.REPORT_KEY) return reply({ ok: false, error: 'wrong or missing control key' }, 403);
      const now = new Date().toISOString(), txt = (v, n) => String(v || '').replace(/[<>]/g, '').trim().slice(0, n);
      if (b.action === 'decide' && ['approved', 'declined', 'proposed'].includes(b.decision)) {
        await env.DB.prepare('UPDATE ideas SET status = ?, decided = ?, note = COALESCE(?, note) WHERE id = ?').bind(b.decision, now, txt(b.note, 300) || null, Number(b.id)).run();
        return reply({ ok: true });
      }
      if (b.action === 'add' && txt(b.title, 140)) { // the founder's own idea counts as approved
        await env.DB.prepare("INSERT INTO ideas (created, title, why, effort, source, status, decided) VALUES (?, ?, ?, ?, 'you', 'approved', ?)")
          .bind(now, txt(b.title, 140), txt(b.why, 600), txt(b.effort, 40) || 'to estimate', now).run();
        return reply({ ok: true });
      }
      return reply({ ok: false, error: 'unknown action' }, 400);
    }

    return new Response('Vefra API is running.', { headers: { ...cors, 'Content-Type': 'text/plain' } });
  },
};
import { checkFeed, googleRows, fromRow, parseCSV, sheetLink, fileType, hostOf, onSite, arrival, cutoffHour, dayList, feeOf, publicLink, CLOSED_MD, notAShopSigns } from './engine/direct.mjs';
import { noClickReportChecked, checkOneNoClick } from './engine/noclick.mjs';
import { catalogueNow, statRows, pulse } from './engine/pulse.mjs';
import { rescueLinks } from './engine/rescue.mjs';
import { amazonHour, AMAZON_CRON } from './engine/amazonhour.mjs';
import { variantOf } from './engine/variant.mjs';
import ownEngine from './lab/experiments/own-engine.js';
// Price-history badges (approved by JP in HQ, 1 Jan 2027 15:27 UTC): the Sandbox's rules, reused unchanged, like the own engine.
import { badgeFor as histBadgeFor, aboutNotItem as histAbout } from './lab/experiments/price-history-badges.js';
// Spare parts still pass for the product (approved by JP in HQ, 1 Jan 2027 15:27 UTC): the Sandbox's rule, reused unchanged.
import { partOf } from './lab/experiments/parts-not-products.js';

// A failed save (for example Cloudflare's free daily write limit) must answer politely, with CORS headers:
// without them the browser can only say "Failed to fetch" and HQ can't show the real reason.
const friendlyError = e => /limit/i.test(String(e && e.message)) ?
  'The database is refusing saves right now: Cloudflare\u2019s free daily limit, which resets at midnight UK time. Nothing was saved \u2014 try this again after midnight, or sooner if the Cloudflare plan is upgraded.' :
  'Something went wrong in the engine: ' + String((e && e.message) || e).slice(0, 140);
const errorReply = (e, origin) => new Response(JSON.stringify({ ok: false, error: friendlyError(e) }),
  { status: 500, headers: { 'Access-Control-Allow-Origin': origin, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
export default {
  fetch: async (req, env, ctx) => {
    try { return await app.fetch(req, env, ctx); }
    catch (e) { return errorReply(e, '*'); }
  },
  // Every 30 minutes (wrangler.toml): check every part, fix what can be fixed safely, log the rest.
  // The :17 timer (added 26 Dec when JP approved "Why did nobody click?") checks one no-click search; it has its own run so its
  // searches don't eat into the watchdog's allowance of outside calls.
  // The :11/:26/:41/:56 timer (1 Jan 2027, asked for by JP): the hourly Amazon prices; only one of the four does the work
  // each hour (engine/amazonhour.mjs), and like the :17 timer it never runs the watchdog.
  scheduled: (event, env, ctx) => ctx.waitUntil(event && event.cron === AMAZON_CRON
    ? amazonHour(env, q => amazonFetch(env, q), new Date(event.scheduledTime || Date.now()), { on: sourceOn(env, 'amazon'), allowed: q => !BLOCKED.test(q) })
    : event && event.cron === NOCLICK_CRON ? noClickHour(env, ctx) : watchdog(env, ctx, app)),
};
const NOCLICK_CRON = '17 * * * *';
async function noClickHour(env, ctx) {
  const live = async path => (await app.fetch(new Request('https://noclick.internal' + path), env, ctx)).json();
  try { return await checkOneNoClick(env, live); } catch (e) { return { skipped: 'Failed: ' + String(e && e.message || e).slice(0, 120) }; }
}

// ---------- watchdog ----------
// Each check answers: is this part working right now? ok / warn (working but needs attention) / fail (broken) / info (just a number).
// Safe automatic fixes: get a fresh eBay sign-in, clear saved results, fetch the shop rules again, retry. Anything else is logged as a
// problem; the daily care check (Claude) investigates, fixes code with tests, and asks before building anything new.
const SITE = 'https://www.jpfsystems.co';
const LANGS = ['ar', 'de', 'es', 'fr', 'hi', 'it', 'ja', 'pl', 'pt', 'yue', 'zh'];
const CHECK_LABELS = { database: 'Database', registry: 'Shop rules file', ebay: 'eBay UK (live products)', abroad: 'eBay sellers abroad',
  search: 'Search, end to end', ai: 'Search assistant (AI)', website: 'Website', languages: 'Translations', pages: 'Engine view and Vefra HQ',
  feeds: 'Nightly shop feeds', direct: 'Sell on Vefra shops', activity: 'Visitors (last 24 hours)', suppliers: 'Overseas supplier research (private)', nextday: 'Searches with nothing from the UK by tomorrow', deep: 'Nightly deep test' };
async function timed(name, fn) {
  const t = Date.now();
  try { const r = await fn(); return { name, label: CHECK_LABELS[name] || name, ms: Date.now() - t, ...r }; }
  catch (e) { return { name, label: CHECK_LABELS[name] || name, ms: Date.now() - t, status: 'fail', detail: 'Error: ' + String((e && e.message) || e).slice(0, 160) }; }
}
async function runChecks(env, ctx, app) {
  const n = new Date(), slot = Math.floor(n.getTime() / (30 * 60 * 1000));
  const ebayOn = !!(env.EBAY_CLIENT_ID && env.EBAY_CLIENT_SECRET);
  const canary = ['air fryer', 'hdmi cable', 'kettle', 'phone case'][slot % 4];
  const checks = await Promise.all([
    timed('database', async () => {
      const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM events').all();
      return { status: 'ok', detail: `Reachable; ${r.results[0].n} events stored` };
    }),
    timed('registry', async () => {
      REG_T = 0; let reg = await registry(env), fixed;
      if (!reg) { REG = null; reg = await registry(env); fixed = reg ? 'Fetched the shop rules again' : undefined; }
      if (!reg || !(reg.services || []).length) return { status: 'fail', detail: 'The shop rules file could not be loaded from the website', fixed };
      // Due when its own next-check date has come, or when its facts were last checked over 30 days ago
      // (approved idea #7, "Re-check shop delivery rules every month": a forgotten nextCheck must not hide stale hours).
      const today = londonNow().date, monthAgo = new Date(Date.parse(today) - 30 * 864e5).toISOString().slice(0, 10);
      const due = reg.services.filter(x => (x.nextCheck && x.nextCheck <= today) || (x.checked && x.checked < monthAgo)).map(x => x.retailer + ' ' + x.service);
      return due.length ? { status: 'warn', detail: `${due.length} shop rule(s) due for re-checking: ${due.join(', ')}`, fixed } : { status: 'ok', detail: `${reg.services.length} services, updated ${reg.updated}`, fixed };
    }),
    timed('ebay', async () => {
      if (!ebayOn) return { status: 'warn', detail: 'Not connected: eBay keys missing' };
      const once = async () => { LIVE_CACHE.delete(canary + '|SE1'); return ebayLive(env, canary, 'SE1').catch(() => []); };
      let list = await once(), fixed;
      if (!list.length) { EBAY_TOKEN = null; EBAY_EXP = 0; LIVE_CACHE.clear(); SEARCH_CACHE.clear(); list = await once(); if (list.length) fixed = 'Got a fresh eBay sign-in and cleared saved results'; }
      return list.length ? { status: 'ok', detail: `"${canary}": ${list.length} live listings`, fixed } : { status: 'fail', detail: `"${canary}": eBay returned nothing, even after a fresh sign-in` };
    }),
    timed('abroad', async () => {
      if (!ebayOn) return { status: 'warn', detail: 'Not connected: eBay keys missing' };
      LIVE_CACHE.delete('abroad|' + canary + '|SE1');
      const list = await ebayAbroad(env, canary, 'SE1').catch(() => []);
      return list.length ? { status: 'ok', detail: `"${canary}": ${list.length} overseas listings that post to the UK` } : { status: 'warn', detail: `"${canary}": no overseas sellers found (the "From abroad" row stays empty)` };
    }),
    timed('search', async () => {
      const go = async () => (await app.fetch(new Request(`https://watchdog.internal/search?trace=1&area=SE1&q=${encodeURIComponent(canary)}`), env, ctx)).json();
      let j = await go(), fixed;
      if (ebayOn && !(j.products || []).length) { LIVE_CACHE.clear(); SEARCH_CACHE.clear(); j = await go(); if ((j.products || []).length) fixed = 'Cleared saved results and searched again'; }
      const n = (j.products || []).length, ms = j.trace ? j.trace.ms : null;
      if (!n) return { status: ebayOn ? 'fail' : 'warn', detail: `"${canary}": no products came back` + (ebayOn ? '' : ' (no product source switched on)'), fixed };
      return { status: ms > 4000 ? 'warn' : 'ok', detail: `"${canary}": ${n} products in ${ms} ms` + (ms > 4000 ? ' (slow)' : ''), fixed };
    }),
    timed('ai', async () => {
      if (!env.AI) return { status: 'warn', detail: 'AI not connected' };
      const ask = async () => (await app.fetch(new Request('https://watchdog.internal/ask', { method: 'POST', headers: { Origin: SITE }, body: JSON.stringify({ q: '充電器', lang: 'yue', history: [] }) }), env, ctx)).json();
      let j = await ask(), fixed;
      if (!j.ai) { j = await ask(); if (j.ai) fixed = 'Asked again'; }
      if (!j.ai) return { status: 'fail', detail: 'The assistant did not answer' };
      return /[a-z]/i.test(j.search || '') ? { status: 'ok', detail: `Cantonese "充電器" became "${j.search}"`, fixed } : { status: 'warn', detail: `Answered, but gave no English shop words ("${j.search || ''}")`, fixed };
    }),
    timed('website', async () => {
      const r = await fetch(SITE + '/?watchdog=1', { cf: { cacheTtl: 0 } }), t = r.ok ? await r.text() : '';
      if (!r.ok) return { status: 'fail', detail: `Home page answered ${r.status}` };
      // Either name: the website and this engine go live minutes apart, and the site was called NoLag until 1 Jan 2027.
      const fine = /Vefra|NoLag/.test(t) && t.includes('nolag-api');
      return fine ? { status: 'ok', detail: `Home page loads (${Math.round(t.length / 1024)} KB)` } : { status: 'fail', detail: 'Home page loads but looks wrong (Vefra or the engine address missing)' };
    }),
    timed('languages', async () => {
      const lang = LANGS[slot % LANGS.length], r = await fetch(`${SITE}/i18n/${lang}.json`);
      if (!r.ok) return { status: 'fail', detail: `${lang} translations answered ${r.status}` };
      const j = await r.json(), x = Object.keys(j.x || {}).length;
      return x > 400 ? { status: 'ok', detail: `${lang}: ${x} phrases` } : { status: 'warn', detail: `${lang}: only ${x} phrases` };
    }),
    timed('pages', async () => {
      const [a, b] = await Promise.all([fetch(SITE + '/engine.html'), fetch(SITE + '/hq.html')]);
      const bad = [[a, 'engine view'], [b, 'Vefra HQ']].filter(([r]) => !r.ok).map(([r, n]) => `${n} (${r.status})`);
      return bad.length ? { status: 'warn', detail: 'Not loading: ' + bad.join(', ') } : { status: 'ok', detail: 'Both load' };
    }),
    timed('feeds', async () => {
      const r = (await env.DB.prepare('SELECT COUNT(*) AS n, MAX(updated) AS last FROM shops').all()).results[0];
      if (!r.n) return { status: 'info', detail: 'Not connected yet (waiting for Awin)' };
      const age = (Date.now() - Date.parse(r.last)) / 36e5;
      return age > 36 ? { status: 'warn', detail: `Last loaded ${Math.round(age)} hours ago` } : { status: 'ok', detail: `${r.n} shops, loaded ${Math.round(age)} h ago` };
    }),
    timed('activity', async () => {
      const day = new Date(Date.now() - 864e5).toISOString();
      const r = (await env.DB.prepare("SELECT SUM(type = 'search') AS s, SUM(type = 'click') AS c, SUM(type = 'doit') AS d FROM events WHERE ts >= ?").bind(day).all()).results[0];
      return { status: 'info', detail: `${Number(r.s) || 0} searches, ${Number(r.c) || 0} clicks to shops, ${Number(r.d) || 0} Do it for me` };
    }),
    timed('direct', async () => {
      let r; try { r = (await env.DB.prepare("SELECT SUM(status = 'applied') AS waiting, SUM(status = 'live') AS live, SUM(status = 'live' AND (feed_fails >= 2 OR feed_ok IS NULL OR feed_ok < ?)) AS failing, SUM(CASE WHEN status = 'live' THEN feed_count ELSE 0 END) AS products FROM direct_shops").bind(new Date(Date.now() - 26 * 3600e3).toISOString()).all()).results[0]; }
      catch { return { status: 'info', detail: 'Vefra Direct tables not set up yet' }; }
      try { await env.DB.prepare('UPDATE direct_clicks SET dkey = NULL WHERE dkey IS NOT NULL AND ts < ?').bind(new Date(Date.now() - 2 * 864e5).toISOString()).run(); } catch {}
      const n = k => Number(r[k]) || 0;
      // Vefra's own hidden test shop is read on every product run: if it goes stale, the product run itself has stopped.
      let stale = 0; try { const t = (await env.DB.prepare("SELECT feed_ok FROM direct_shops WHERE status = 'test' ORDER BY feed_ok DESC LIMIT 1").all()).results[0]; if (t) stale = t.feed_ok ? (Date.now() - Date.parse(t.feed_ok)) / 36e5 : 99; } catch {}
      // Approved idea #14: GitHub skips most scheduled Product feeds runs (18 Dec: 5 runs instead of the 16 asked for, gaps of
      // up to 5 hours in the day), so when the test shop is overdue the watchdog starts the run itself (needs GH_DISPATCH_TOKEN).
      let kick = null;
      if (feedsRunOverdue(stale, londonNow().h)) { try { kick = await startFeedsRun(env); } catch (e) { kick = { error: String((e && e.message) || e).slice(0, 80) }; } }
      const kickNote = !kick ? '' : kick.started ? 'Started the Product feeds run on GitHub (its own schedule was skipped)' : kick.skipped ? '' : `Couldn’t start the Product feeds run: ${kick.error}`;
      if (stale > 10) return { status: 'warn', detail: `The product run hasn’t read Vefra’s test shop for ${Math.round(stale)} hours: check the "Product feeds" workflow on GitHub` + (kickNote && !kick.started ? '. ' + kickNote : ''), fixed: kick && kick.started ? kickNote : undefined };
      const detail = `${n('live')} live shop${n('live') === 1 ? '' : 's'} with ${n('products')} products; ${n('waiting')} application${n('waiting') === 1 ? '' : 's'} waiting for you` + (kickNote ? `; ${kickNote} (shop files last read ${Math.round(stale)} h ago)` : '');
      return n('failing') ? { status: 'warn', detail: detail + `; ${n('failing')} shop file${n('failing') === 1 ? '' : 's'} not read for over a day` } : { status: 'info', detail };
    }),
    // How often Vefra's core promise is missing: of the searches checked in the last 24 hours (every search with overseas
    // listings, the watchdog's own included), how many had no UK option arriving today or tomorrow. Shows which shops to connect first.
    timed('nextday', async () => {
      let r, top = [];
      try {
        const day = new Date(Date.now() - 864e5).toISOString();
        r = (await env.DB.prepare('SELECT COUNT(*) AS n, SUM(uk_fast_min IS NULL) AS slow FROM gaps WHERE ts >= ?').bind(day).all()).results[0];
        top = (await env.DB.prepare('SELECT q, COUNT(*) AS n FROM gaps WHERE ts >= ? AND uk_fast_min IS NULL GROUP BY q ORDER BY n DESC, q LIMIT 3').bind(day).all()).results || [];
      } catch { return { status: 'info', detail: 'Price-gap log not set up yet' }; }
      const n = Number(r.n) || 0, slow = Number(r.slow) || 0;
      if (!n) return { status: 'info', detail: 'No searches checked in the last 24 hours' };
      return { status: 'info', detail: `${slow} of ${n} searches (${Math.round((100 * slow) / n)}%) had nothing from a UK shop by tomorrow` + (top.length ? '; most often: ' + top.map(t => `"${t.q}" (${t.n})`).join(', ') : '') };
    }),
    timed('suppliers', async () => {
      let r; try { r = (await env.DB.prepare("SELECT COUNT(*) AS n, SUM(status = 'verified') AS v, MAX(updated) AS u FROM suppliers").all()).results[0]; }
      catch { return { status: 'info', detail: 'Supplier tables not set up yet' }; }
      if (!r.n) return { status: 'info', detail: 'No suppliers yet' };
      const hrs = r.u ? (Date.now() - Date.parse(r.u)) / 36e5 : 999;
      const detail = `${r.n} suppliers, ${Number(r.v) || 0} verified; last research update ${hrs < 1 ? 'under an hour' : Math.round(hrs) + ' h'} ago`;
      return hrs > 50 ? { status: 'warn', detail: detail + ' (the daily research has not run for 2 days)' } : { status: 'info', detail };
    }),
  ]);
  return checks;
}
// Is a Product feeds run overdue? It is asked for hourly 07:47-21:47 UK time and nightly at 03:17, and each run reads Vefra's
// test shop. In the day, over 3 hours without a read means GitHub skipped runs; at any hour, over 10 hours means something is wrong.
export function feedsRunOverdue(staleHours, londonHour) {
  if (!(staleHours > 0)) return false;
  return staleHours > 10 || (londonHour >= 9 && londonHour < 23 && staleHours > 3);
}
// Start the "Product feeds" workflow through GitHub's official API. Does nothing without the GH_DISPATCH_TOKEN Worker secret
// (JP creates it: a fine-grained token for this one repository with "Actions: read and write"). Never starts a second run while
// one is queued or running, or within 90 minutes of the last one (if a fresh run didn't read the test shop, another won't help).
const FEEDS_WORKFLOW = 'https://api.github.com/repos/justincypang2-png/jpfsystems-site/actions/workflows/product-feeds.yml';
export async function startFeedsRun(env, now = Date.now()) {
  if (!env.GH_DISPATCH_TOKEN) return null;
  const headers = { Authorization: 'Bearer ' + env.GH_DISPATCH_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'nolag-watchdog' };
  const r = await fetch(FEEDS_WORKFLOW + '/runs?per_page=1', { headers });
  if (!r.ok) return { error: `GitHub answered ${r.status} when asked for recent runs` };
  const last = ((await r.json()).workflow_runs || [])[0];
  if (last && last.status !== 'completed') return { skipped: 'a run is already ' + last.status };
  if (last && now - Date.parse(last.created_at) < 90 * 60e3) return { skipped: 'the last run started under 90 minutes ago' };
  const d = await fetch(FEEDS_WORKFLOW + '/dispatches', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: 'main' }) });
  return d.status === 204 ? { started: true } : { error: `GitHub answered ${d.status}` };
}
// Did the newest permission scan fail after the last good one? Returns a plain sentence for HQ, or null when all is well.
// A run that is still going, or a failure older than the last saved summary (a later run already fixed it), is not a problem.
const PERMSCAN_RUNS = 'https://api.github.com/repos/justincypang2-png/jpfsystems-site/actions/workflows/permission-scan.yml/runs?per_page=1';
export function permscanRunProblem(run, summaryTs) {
  if (!run || run.status !== 'completed' || run.conclusion === 'success' || run.conclusion === 'skipped') return null;
  const at = run.run_started_at || run.created_at;
  if (summaryTs && Date.parse(summaryTs) >= Date.parse(at)) return null;
  const why = { failure: 'crashed', cancelled: 'was stopped (often the time limit)', timed_out: 'ran out of time' }[run.conclusion] || 'ended with "' + run.conclusion + '"';
  return `The scan that started ${String(at).slice(0, 16).replace('T', ' ')} UTC ${why}; see Permission scan in GitHub's Actions tab`;
}
async function lastRunTime(env) {
  try { return ((await env.DB.prepare("SELECT MAX(ts) AS t FROM checks WHERE name != 'deep'").all()).results[0] || {}).t || null; } catch { return null; }
}
// ---------- the Progress sheet: one row per day, written by the watchdog, downloadable as a spreadsheet ----------
const STAT_COLS = ['vendors', 'green', 'fact_checked', 'engine_products', 'engine_shops', 'price_rows', 'direct_shops', 'searches', 'shop_clicks', 'overseas', 'in_stock', 'feed_products'];
async function dailyStats(env) {
  const day = londonNow().date;
  try {
    const got = (await env.DB.prepare('SELECT day FROM daily_stats WHERE day = ?').bind(day).all()).results || [];
    if (got.length) return; // today's row already written
    const n = async sql => { try { return Number((((await env.DB.prepare(sql).all()).results || [])[0] || {}).n) || 0; } catch { return 0; } };
    // One pass over the tracked products gives all three numbers (two passes until 1 Jan 2027: 433,000 rows read instead of 217,000).
    // "In stock" is what the pitch page calls "products in stock to search", so it follows the search's own rule (FRESH_MS in
    // own-engine.js): only shops with a good read in the last 3 days. Until 2 Jan 2027 it counted every saved row, 11 shops and
    // about 25,000 products more than a search could show.
    const fresh = new Date(Date.now() - 3 * 864e5).toISOString();
    let own = {}; try { own = ((await env.DB.prepare("SELECT COUNT(*) AS n, SUM(stock = 'in' AND shop IN (SELECT shop FROM tracker_runs WHERE status = 'ok' AND ts >= ?)) AS stock, COUNT(DISTINCT CASE WHEN stock != 'gone' THEN shop END) AS shops FROM tracked_products").bind(fresh).all()).results || [])[0] || {}; } catch {}
    const cat = await catalogueNow(env);
    const row = [
      await n('SELECT COUNT(*) AS n FROM shop_routes'),
      await n(`SELECT COUNT(*) AS n FROM lab_cache WHERE k LIKE 'permscan|%' AND k != 'permscan|summary' AND v LIKE '%"overall":"green"%'`),
      await n(`SELECT COUNT(*) AS n FROM shop_routes WHERE status != 'candidate'`),
      Number(own.n) || 0, Number(own.shops) || 0,
      await n('SELECT MAX(id) AS n FROM tracked_prices'), // prices ever recorded: ids are never reused or skipped (checked 1 Jan 2027), and this reads 1 row, not 311,258
      await n(`SELECT COUNT(*) AS n FROM direct_shops WHERE status = 'live'`),
      0, 0, // searches and clicks: a new day has none yet; statRows() counts them from the visitor log when the rows are read
      await n('SELECT COUNT(*) AS n FROM suppliers'),
      own.stock == null ? null : Number(own.stock), cat ? cat.products : null,
    ];
    await env.DB.prepare(`INSERT OR IGNORE INTO daily_stats (day, ${STAT_COLS.join(', ')}) VALUES (?, ${STAT_COLS.map(() => '?').join(', ')})`).bind(day, ...row).run();
  } catch { /* table missing or saves refused today: tries again on the next watchdog run */ }
}

async function watchdog(env, ctx, app) {
  const checks = await runChecks(env, ctx, app), ts = new Date().toISOString(), run = ts.slice(0, 16);
  await dailyStats(env); // the Progress sheet: writes today's row once, the first time the watchdog runs after midnight
  const db = env.DB, stmts = checks.map(c => db.prepare('INSERT INTO checks (ts, run, name, status, ms, detail, fixed) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(ts, run, c.name, c.status, c.ms, c.detail || '', c.fixed || null));
  const open = Object.fromEntries(((await db.prepare("SELECT id, name FROM incidents WHERE status = 'open'").all()).results || []).map(r => [r.name, r.id]));
  for (const c of checks) {
    if (c.status === 'fail') {
      if (open[c.name]) stmts.push(db.prepare('UPDATE incidents SET detail = ? WHERE id = ?').bind(c.detail, open[c.name]));
      else stmts.push(db.prepare("INSERT INTO incidents (name, opened, detail, fixes, status) VALUES (?, ?, ?, ?, 'open')").bind(c.name, ts, c.detail, 'Tried the automatic fixes; still failing'));
    } else if (open[c.name]) {
      stmts.push(db.prepare("UPDATE incidents SET status = 'resolved', closed = ?, fixes = COALESCE(fixes, '') || ? WHERE id = ?").bind(ts, ' | Working again: ' + (c.fixed || c.detail), open[c.name]));
    } else if (c.fixed) {
      stmts.push(db.prepare("INSERT INTO incidents (name, opened, closed, detail, fixes, status) VALUES (?, ?, ?, ?, ?, 'auto-fixed')").bind(c.name, ts, ts, c.detail, c.fixed));
    }
  }
  stmts.push(db.prepare('DELETE FROM checks WHERE ts < ?').bind(new Date(Date.now() - 14 * 864e5).toISOString())); // keep 14 days
  await db.batch(stmts);
  return checks;
}
async function healthReport(env) {
  const all = async (sql, ...a) => { try { const st = env.DB.prepare(sql); return ((await (a.length ? st.bind(...a) : st).all()).results) || []; } catch { return []; } };
  const day = new Date(Date.now() - 864e5).toISOString();
  const [latest, hist, incidents, ideas] = await Promise.all([
    // The last 3 days is enough to find each check's latest result; looking through all 14 read about 19,000 rows per HQ refresh.
    all('SELECT c.* FROM checks c JOIN (SELECT name, MAX(ts) AS t FROM checks WHERE ts >= ? GROUP BY name) m ON c.name = m.name AND c.ts = m.t', new Date(Date.now() - 3 * 864e5).toISOString()),
    all('SELECT name, status, ts FROM checks WHERE ts >= ? ORDER BY ts', day),
    all('SELECT * FROM incidents ORDER BY opened DESC LIMIT 25'),
    all("SELECT * FROM ideas ORDER BY CASE status WHEN 'proposed' THEN 0 WHEN 'approved' THEN 1 WHEN 'building' THEN 2 WHEN 'done' THEN 3 ELSE 4 END, id DESC LIMIT 60"),
  ]);
  const byName = {}; hist.forEach(h => (byName[h.name] = byName[h.name] || []).push(h.status));
  const real = hist.filter(h => h.status !== 'info'), good = real.filter(h => h.status !== 'fail').length;
  const order = Object.keys(CHECK_LABELS);
  const checks = latest.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name))
    .map(c => ({ name: c.name, label: CHECK_LABELS[c.name] || c.name, status: c.status, detail: c.detail, ms: c.ms, fixed: c.fixed, ts: c.ts, history: (byName[c.name] || []).slice(-48) }));
  const overall = checks.some(c => c.status === 'fail') ? 'fail' : checks.some(c => c.status === 'warn') ? 'warn' : checks.length ? 'ok' : 'unknown';
  const lastRun = latest.filter(c => c.name !== 'deep').map(c => c.ts).sort().pop() || null;
  return { time: new Date().toISOString(), overall, lastRun, everyMinutes: 30,
    uptime24h: real.length ? Math.round((1000 * good) / real.length) / 10 : null, controlKeySet: !!env.REPORT_KEY, checks, incidents, ideas };
}

// ---------- shop registry (data/registry.json on the website): cut-offs, hours, fees, coverage, with sources and checked dates ----------
let REG = null, REG_T = 0;
async function registry(env) {
  if (REG && Date.now() - REG_T < 10 * 60 * 1000) return REG;
  try { const r = await fetch(env.REGISTRY_URL || 'https://www.jpfsystems.co/data/registry.json');
    if (r.ok) { const j = await r.json(), all = j.services || [];
      // Services marked "parked" (Uber Eats and Deliveroo shops, since 5 Dec 2026) stay in the file for later but are left out everywhere.
      REG = { ...j, services: all.filter(x => !x.parked), parked: all.filter(x => x.parked).map(x => x.id) }; REG_T = Date.now(); } } catch { /* keep the last copy */ }
  return REG;
}
// UK time as date, month-day, weekday and decimal hour.
function londonNow(at) {
  const d = at != null ? new Date(at) : new Date();
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
  return { d, date: `${p.year}-${p.month}-${p.day}`, md: `${p.month}-${p.day}`, wd: p.weekday.toLowerCase().slice(0, 3), h: +p.hour + +p.minute / 60 };
}
const hoursOf = t => (t ? +t.slice(0, 2) + +t.slice(3, 5) / 60 : null);
const REMOTE_OUT = /^(GY|JE|IM|HS|ZE)\d|^KW1[5-7]$|^TR2[1-5]$|^PH4\d$|^IV(4[1-9]|5\d)$|^PA(2\d|[3-7]\d)$/;
// Does a service reach this postcode area ("SE15")? sure = we know; otherwise the shop or app has the final say.
function covers(cov, area) {
  if (!cov || !area) return { ok: true, sure: false };
  const letters = (area.match(/^[A-Z]+/) || [''])[0], ex = cov.except || [];
  if (cov.type === 'national') return { ok: !(ex.includes('remote') && REMOTE_OUT.test(area)) && !(ex.includes('NI') && letters === 'BT'), sure: true };
  if (cov.type === 'districts') return { ok: cov.list.includes(area) || cov.list.includes(area.replace(/[A-Z]$/, '')), sure: false }; // EC1A counts as EC1
  if (cov.type === 'areas') return { ok: cov.list.includes(letters), sure: false };
  return { ok: true, sure: false }; // "app": the delivery app decides
}
function serviceState(s, now, area, holidays) {
  const checked = (s.sources || []).map(x => x.checked).filter(Boolean).sort().pop() || null;
  const base = { id: s.id, retailer: s.retailer, service: s.service, kind: s.kind, arrives: s.arrives, fee: s.fee, coverageNote: (s.coverage && s.coverage.note) || '',
    hoursConfidence: s.hoursConfidence, checked, nextCheck: s.nextCheck || null, overdue: !!(s.nextCheck && s.nextCheck < now.date), sources: s.sources || [] };
  const cov = covers(s.coverage, area);
  if (!cov.ok) return { ...base, state: 'not_here', why: 'Doesn’t reach this area' };
  if ((s.closedOn || []).includes(now.md)) return { ...base, state: 'closed', why: 'Closed today' };
  if (s.kind === 'next_day' && s.noDeliveryOnBankHolidays && holidays.includes(londonPlus(1, now.d.getTime())))
    return { ...base, state: 'closed', why: 'No delivery tomorrow: it’s a bank holiday' };
  const h = (s.hours && (s.hours[now.wd] || s.hours.all)) || {}, opens = hoursOf(h.opens), cutoff = hoursOf(h.cutoff), later = hoursOf(h.laterInSomeAreas);
  if (opens != null && now.h < opens) return { ...base, state: 'not_open_yet', opens: h.opens, cutoff: h.cutoff, why: `Opens at ${h.opens}` };
  if (cutoff != null && now.h >= cutoff) {
    if (later != null && now.h < later) return { ...base, state: 'maybe', cutoff: h.cutoff, laterInSomeAreas: h.laterInSomeAreas, why: `Usual cut-off ${h.cutoff} passed; some areas until ${h.laterInSomeAreas}` };
    return { ...base, state: 'after_cutoff', cutoff: h.cutoff, why: `Orders closed at ${h.cutoff}` };
  }
  return { ...base, state: 'open', opens: h.opens || null, cutoff: h.cutoff || null, minutesLeft: cutoff != null ? Math.round((cutoff - now.h) * 60) : null, areaSure: cov.sure };
}

// ---------- the sources the engine searches, and what each needs to switch on ----------
const SOURCES = [
  ['feeds', 'Shop product feeds (Awin)', 'database', 'Awin publisher approval and shops accepting Vefra, then the AWIN_FEED_LIST_URL secret in GitHub. Loads every night at about 3am.'],
  ['local', 'Local shops’ product lists', 'database', 'A shop in local-shops.json with a product list (sheet, Shopify or WooCommerce). Reloads several times a day.'],
  ['ebay', 'eBay UK', 'live', 'eBay developer account approval, then EBAY_CLIENT_ID and EBAY_CLIENT_SECRET in GitHub secrets.'],
  ['amazon', 'Amazon Prime', 'live', '10 Amazon sales in 30 days through jpfsystems-21 links, then Creators API keys (AMAZON_CREDENTIAL_ID, AMAZON_CREDENTIAL_SECRET, AMAZON_PARTNER_TAG).'],
  ['cj', 'Argos and other CJ shops', 'live', 'A CJ account with Argos approval, then CJ_TOKEN, CJ_COMPANY_ID and CJ_WEBSITE_ID.'],
  ['abroad', 'eBay sellers abroad', 'live', 'The same eBay keys as eBay UK.'],
  ['own', 'Vefra Direct (the own engine)', 'database', 'Products Vefra reads itself every day from shops whose rules allow it. In live search since JP approved the own-engine experiment in HQ (13 Dec 2026).'],
];
function sourceOn(env, id) {
  if (id === 'ebay' || id === 'abroad') return !!(env.EBAY_CLIENT_ID && env.EBAY_CLIENT_SECRET);
  if (id === 'amazon') return !!(env.AMAZON_CREDENTIAL_ID && env.AMAZON_CREDENTIAL_SECRET && env.AMAZON_PARTNER_TAG);
  if (id === 'cj') return !!(env.CJ_TOKEN && env.CJ_COMPANY_ID && env.CJ_WEBSITE_ID);
  return true; // the database is always searched; /status says whether it holds anything
}

// ---------- Vefra Direct, the own engine: live only after JP approves it in HQ (Sandbox, "Approve to publish") ----------
// The gate is the own-engine experiment's status in the experiments table; it is re-read at most once a minute.
// 'approved' (JP pressed Approve in HQ on 13 Dec 2026, 22:44 UTC) and 'published' (the R&D run's step after shipping)
// both mean on; until 14 Dec only 'approved' counted, so marking it published would have switched it off again.
let OWN_GATE = { t: 0, on: false };
// The own engine's last search's intra-read timings (its summary.ms: idx/stats/wait are when each parallel read came
// back, main and rank are durations). Shown only in ?trace=1, so the hourly search-speed trial can say WHICH of the
// engine's reads is the wait — the 22:17 "usb c cable" trial on 27 Dec could only say "own 1179ms", the slowest source
// that hour, with nothing to point at. Module-level like OWN_GATE: two searches racing in one isolate could in theory
// swap details, which is fine for a diagnostic number and costs no read or write.
let OWN_TRACE = null;
async function ownLive(env, q) {
  try {
    OWN_TRACE = null; // this search's trace must never show an earlier search's numbers (also when the gate is off)
    // ">=" not ">": with OWN_GATE_MS 0 (tests) two searches in the same millisecond reused the stale "off" answer, which —
    // not the 2.5s race — made merge.test.mjs fail about 1 run in 3 on 14 Dec ("got feeds,ebay"), even on an idle machine.
    if (Date.now() - OWN_GATE.t >= Number(env.OWN_GATE_MS ?? 60e3)) {
      const r = await env.DB.prepare("SELECT status FROM experiments WHERE id = 'own-engine'").all();
      OWN_GATE = { t: Date.now(), on: ['approved', 'published'].includes(((r.results || [])[0] || {}).status) };
    }
    if (!OWN_GATE.on) return [];
    // The Sandbox's own search, unchanged, with a time limit so a slow day never slows shoppers.
    // The window is an env knob only so tests can widen it: the 04:52 deep test on 14 Dec failed merge.test.mjs
    // ("got feeds,ebay") because node --test runs all suites at once and a busy runner pushed the engine past 2.5s.
    const res = await Promise.race([ownEngine.run({ env, q }), new Promise(ok => setTimeout(() => ok(null), Number(env.OWN_RACE_MS ?? 2500)))]);
    if (!res || !res.ok || !Array.isArray(res.items)) return [];
    OWN_TRACE = res.summary && res.summary.ms ? res.summary.ms : null;
    const hist = await ownBadges(env, q, res.items);
    return res.items.map((it, i) => ({ ...(hist[i] ? { hist: hist[i] } : {}), shop: it.shop, shopId: it.shopId, name: it.name, price: it.price, was: it.was || undefined,
      url: it.url, stock: 'in', speed: it.days === 0 ? 'today' : it.days === 1 ? 'tomorrow' : it.arrives ? 'later' : 'unknown',
      arriveDate: it.arrives || undefined,
      fee: it.feeKnown ? (it.fee ? (it.feeFrom ? 'from ' : '') + '£' + it.fee.toFixed(2) + ' delivery' : 'Free delivery') : '' }));
  } catch { return []; }
}

// Price-history badges on Vefra Direct results ("Down £2.25 in the last 7 days (was £8.99)", "Lowest price in 19 days"),
// approved by JP in HQ on 1 Jan 2027 (15:27 UTC) after the Sandbox trials since 14 Dec. The rules are the Sandbox's own
// (api/lab/experiments/price-history-badges.js badgeFor): only one-version products, only falls of at least £1 and 5%,
// only what the saved prices show, and no badge on a book or print *about* the thing searched. Two small reads of Vefra's
// own database (the products' ids, then their saved prices), no writes, at most 30 results, and a 600 ms limit: a slow
// database day means no badges, never a slower search. Returns one badge text (or null) per item, in the items' order.
export async function ownBadges(env, q, items) {
  const none = items.map(() => null);
  try {
    const top = items.slice(0, 30);
    if (!top.length) return none;
    const words = String(q || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1);
    const work = (async () => {
      const shops = [...new Set(top.map(i => i.shopId))], urls = top.map(i => i.url);
      const ids = (await env.DB.prepare('SELECT id, shop, url, first_seen, variants FROM tracked_products WHERE shop IN (SELECT value FROM json_each(?)) AND url IN (SELECT value FROM json_each(?))')
        .bind(JSON.stringify(shops), JSON.stringify(urls)).all()).results || [];
      if (!ids.length) return none;
      const rows = (await env.DB.prepare('SELECT pid, ts, price FROM tracked_prices WHERE pid IN (SELECT value FROM json_each(?)) ORDER BY pid, ts')
        .bind(JSON.stringify(ids.map(r => r.id))).all()).results || [];
      const byKey = new Map(ids.map(r => [r.shop + '|' + r.url, r])), hist = new Map();
      for (const r of rows) { if (!hist.has(r.pid)) hist.set(r.pid, []); hist.get(r.pid).push(r); }
      return items.map((it, i) => {
        const t = i < 30 && byKey.get(it.shopId + '|' + it.url);
        if (!t || histAbout(it.name, words)) return null;
        const b = histBadgeFor(it, hist.get(t.id) || [], t.first_seen, Date.now(), Number(t.variants) || 1);
        return b ? b.text : null;
      });
    })();
    return (await Promise.race([work, new Promise(ok => setTimeout(() => ok(null), Number(env.BADGE_MS ?? 600)))])) || none;
  } catch { return none; }
}

// Idea 3 (approved by JP): tidy shouty eBay titles. Emojis and symbol runs go, "!!!" becomes nothing, delivery-marketing
// phrases ("FREE NEXT DAY", "FAST & FREE P&P", "UK SELLER") go, and a title written mostly in capitals is put into normal
// case, keeping short codes and model numbers (USB, HDMI, PS5, 4K). The full original stays on the eBay page the link opens.
const KEEP_CAPS = new Set(['UK','USB','HDMI','LED','LCD','OLED','QLED','TV','PC','PS4','PS5','XL','XXL','XS','DAB','DVD','UV','AA','AAA','GB','TB','MB','HD','UHD','SSD','HDD','RGB','USA','EU','PVC','BBQ','DIY','NFC','GPS','MP3','AC','DC','UPS','PD','ANC','TWS','HP','LG','JBL','AMD','RAM','SIM','CD','PU','NHS','VAT','II','III','IV','4K','8K']);
const PROMO = /\b(?:free\s+)?(?:fast\s+)?(?:&\s*)?(?:free\s+)?(?:next|same)[\s-]?day\s*(?:delivery|del|dispatch|post(?:age)?|p\s*&\s*p)?\b|\bfast\s*(?:&|and)\s*free\s*(?:delivery|postage|p\s*&\s*p)?\b|\bfree\s+(?:uk\s+)?(?:delivery|postage|p\s*&\s*p)\b|\b(?:uk|british)\s+(?:seller|stock|stockist)\b|\bfast\s+(?:delivery|dispatch|shipping)\b|\b(?:brand\s+new|new)\s+in\s+box\b/gi;
export function tidyTitle(t) {
  let s = String(t || '');
  const orig = s;
  s = s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{2190}-\u{21FF}\u{25A0}-\u{25FF}★☆✓✔✅❌➤►▶◆♦●•™®©]/gu, ' ');
  s = s.replace(PROMO, ' ');
  s = s.replace(/[!]{1,}/g, ' ').replace(/[*~#=_]{2,}/g, ' ').replace(/(?:\s*[-|/,:;]\s*){2,}/g, ' - ');
  const words = s.split(/\s+/).filter(Boolean);
  const caps = words.filter(w => /[A-Z]/.test(w) && w === w.toUpperCase() && /[A-Z]{2}/.test(w));
  const lettered = words.filter(w => /[A-Za-z]{2}/.test(w)); // ratio over real words, not sizes like 2M or 4K
  if (lettered.length >= 2 && caps.length / lettered.length > 0.5) {
    s = words.map(w => {
      const bare = w.replace(/[^A-Za-z0-9]/g, '');
      if (KEEP_CAPS.has(bare.toUpperCase()) && bare === bare.toUpperCase()) return w;
      if (/\d/.test(w) || w !== w.toUpperCase() || bare.length <= 2 && /^[A-Z]+$/.test(bare) && words.length > 1 && bare !== 'OF' && bare !== 'TO' && bare !== 'IN' && bare !== 'ON' && bare !== 'BY' && bare !== 'AN' && bare !== 'OR') return w;
      const lw = w.toLowerCase();
      return /^(and|or|for|with|of|to|in|on|by|the|a|an)$/.test(lw.replace(/[^a-z]/g, '')) ? lw : lw.replace(/[a-z]/, c => c.toUpperCase());
    }).join(' ');
  } else s = words.join(' ');
  s = s.replace(/^[\s\-|/,:;&+]+|[\s\-|/,:;&+]+$/g, '').replace(/\s{2,}/g, ' ').trim();
  s = s.replace(/^./, c => c.toUpperCase());
  return s.length >= 4 ? s : orig.trim(); // never leave a title empty or near-empty
}

// Idea 10 (approved by JP): leave out eBay listings whose own title says they can't be bought ("Completely Sold Out!!" was the
// top "advent calendar" result on 6 Dec, shown as in stock). A title that also says it is back in stock or restocked is kept.
export function soldOutTitle(t) {
  const s = String(t || '');
  if (/\b(?:back|now)\s+in\s+stock\b|\bre-?stocked\b/i.test(s)) return false;
  return /\bsold[\s-]*out\b|\bout\s+of\s+stock\b|\bno\s+stock\b|\bcurrently\s+unavailable\b/i.test(s);
}

// ---------- live listings from eBay's free Browse API ----------
// Items people can pay for straight away, with the seller's own delivery estimate to the searcher's area.
// Switched on by three Worker secrets: EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, and optionally EPN_CAMPAIGN_ID (eBay Partner Network, for commission).
let EBAY_TOKEN = null, EBAY_EXP = 0, EBAY_GETTING = null;
const LIVE_CACHE = new Map(); // 15-minute memory per search, to stay well inside 5,000 calls a day
// Whole /search responses, held 5 minutes (the staleness the Cache-Control header has always declared); see the /search
// handler for the 27 Dec 2026 timings that justify it. Exported so tests can empty it between searches of a changed database.
export const SEARCH_CACHE = new Map();
// 26 Dec 2026: the UK and abroad eBay searches start together (lines ~125-126), so on a fresh Worker both found no saved
// token and each asked eBay to sign in — two identical OAuth calls per cold search. The call in flight is now shared:
// whoever asks while one is running waits for that one. Results are unchanged; eBay just gets asked once (live.test.mjs).
async function ebayToken(env) {
  if (EBAY_TOKEN && Date.now() < EBAY_EXP) return EBAY_TOKEN;
  if (EBAY_GETTING) return EBAY_GETTING;
  EBAY_GETTING = (async () => {
    const r = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + btoa(env.EBAY_CLIENT_ID + ':' + env.EBAY_CLIENT_SECRET) },
      body: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope'),
    });
    const j = await r.json();
    if (!j.access_token) throw new Error('eBay sign-in failed');
    EBAY_TOKEN = j.access_token; EBAY_EXP = Date.now() + (j.expires_in - 120) * 1000;
    return EBAY_TOKEN;
  })().finally(() => { EBAY_GETTING = null; }); // a failed sign-in clears too, so the next search tries afresh
  return EBAY_GETTING;
}
const londonDate = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d); // 2026-11-25
// The UK date n days after today's (or after the moment "at"), counted in calendar days. Adding n × 24 hours to the clock
// instead is an hour out on the two nights a year the clocks change: at 23:30 on Sat 28 Mar 2026 "tomorrow" came out as
// Monday, and a Wednesday-only local shop's next open day as Thursday 2 April (arrival.test.mjs, 14 Dec 2026).
const londonPlus = (n, at = Date.now()) => new Date(Date.parse(londonDate(new Date(at)) + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const shortDate = d => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short' }).format(d);
async function ebayLive(env, q, area) {
  if (!env.EBAY_CLIENT_ID || !env.EBAY_CLIENT_SECRET || !q) return [];
  const key = q + '|' + area, hit = LIVE_CACHE.get(key);
  if (hit && Date.now() - hit.t < 15 * 60 * 1000) return hit.v;
  const token = await ebayToken(env);
  const filter = 'buyingOptions:{FIXED_PRICE},conditions:{NEW},deliveryCountry:GB,itemLocationCountry:GB,priceCurrency:GBP';
  const ctx = 'contextualLocation=' + encodeURIComponent('country=GB,zip=' + (area || 'SE1')) + (env.EPN_CAMPAIGN_ID ? ',affiliateCampaignId=' + env.EPN_CAMPAIGN_ID : '');
  // 200 results (eBay's maximum), not 50: most eBay sellers post in 2 to 4 days, so a wider net finds more that arrive tomorrow.
  const r = await fetch('https://api.ebay.com/buy/browse/v1/item_summary/search?limit=200&q=' + encodeURIComponent(q) + '&filter=' + encodeURIComponent(filter), {
    headers: { Authorization: 'Bearer ' + token, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB', 'X-EBAY-C-ENDUSERCTX': ctx },
  });
  if (!r.ok) return [];
  const j = await r.json(), today = londonDate(new Date()), tomorrow = londonPlus(1);
  const v = (j.itemSummaries || []).filter(it => !soldOutTitle(it.title)).map(it => {
    const opts = (it.shippingOptions || []).filter(o => o.maxEstimatedDeliveryDate).sort((a, b) => a.maxEstimatedDeliveryDate.localeCompare(b.maxEstimatedDeliveryDate));
    const so = opts[0] || (it.shippingOptions || [])[0] || {};
    const maxD = so.maxEstimatedDeliveryDate ? new Date(so.maxEstimatedDeliveryDate) : null, max = maxD ? londonDate(maxD) : null;
    const speed = !max ? 'unknown' : max <= today ? 'today' : max <= tomorrow ? 'tomorrow' : 'later';
    const cost = so.shippingCost ? Number(so.shippingCost.value) : null;
    return {
      shop: 'eBay', seller: it.seller?.username || '', name: tidyTitle(it.title).slice(0, 200), price: Number(it.price?.value),
      img: it.image?.imageUrl || it.thumbnailImages?.[0]?.imageUrl || '', url: it.itemAffiliateWebUrl || it.itemWebUrl,
      stock: 'in', speed, cutoff: null, live: true, arriveDate: max, epid: it.epid || undefined,
      arrive: !maxD ? '' : speed === 'later' ? 'by ' + shortDate(maxD) + ' (seller’s estimate)' : 'seller’s estimate',
      fee: cost === 0 ? 'Free delivery' : cost != null ? `£${cost.toFixed(2)} delivery` : '',
    };
  }).filter(p => p.price > 0 && p.url && p.name);
  if (LIVE_CACHE.size > 500) LIVE_CACHE.clear();
  LIVE_CACHE.set(key, { t: Date.now(), v });
  return v;
}

// ---------- from abroad: the same search on eBay, sellers in other countries who post to the UK ----------
// Shown only when it is cheaper than buying in the UK, all costs included (or when no UK shop has it at all).
// What it costs to bring an item into each country, on top of the price and postage. Only the UK for now; more countries in stage 2.
// UK: on parcels worth £135 or less, eBay adds UK VAT at checkout and it is already in the price shown; no duty is due.
// Above £135 the buyer pays 20% import VAT (on the item and postage), any duty, and the courier's clearance fee when it arrives.
const IMPORT_RULES = { GB: { vat: 0.2, collectedUpTo: 135, clearanceFee: 12 } };
const r2 = n => Math.round(n * 100) / 100;
function importCost(dest, price, ship, from) {
  const rule = IMPORT_RULES[dest];
  if (!rule || from === dest) return { est: 0, note: '' };
  if (price <= rule.collectedUpTo) return { est: 0, note: 'vat-in' };
  return { est: r2(rule.vat * (price + (ship || 0)) + rule.clearanceFee), note: 'vat-door' };
}
const COUNTRY = { JP: 'Japan', CN: 'China', HK: 'Hong Kong', KR: 'South Korea', TW: 'Taiwan', US: 'United States', CA: 'Canada', AU: 'Australia',
  DE: 'Germany', FR: 'France', IT: 'Italy', ES: 'Spain', NL: 'Netherlands', IE: 'Ireland', PL: 'Poland', BE: 'Belgium', SG: 'Singapore',
  TH: 'Thailand', MY: 'Malaysia', IN: 'India', VN: 'Vietnam' };
const countryName = c => { if (COUNTRY[c]) return COUNTRY[c]; try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(c) || c; } catch { return c; } };
// Seller countries searched one by one as well as the worldwide search (idea 2; tried first in the lab's eBay Asia experiment).
// South Korea and Taiwan added 26 Dec 2026 when JP approved "Sellers in Asia on eBay" in HQ: its 385 trials (5 to 23 Dec) asked all
// five countries at 7 calls a search with no errors, and found a real saving in about 1 search in 12 (matcha, ink, perfume).
// That is 6 eBay calls a search here, cached 15 minutes, well inside eBay's 5,000 a day.
const ABROAD_COUNTRIES = ['JP', 'CN', 'HK', 'KR', 'TW'];
async function ebayAbroad(env, q, area) {
  if (!env.EBAY_CLIENT_ID || !env.EBAY_CLIENT_SECRET || !q) return [];
  const key = 'abroad|' + q + '|' + area, hit = LIVE_CACHE.get(key);
  if (hit && Date.now() - hit.t < 15 * 60 * 1000) return hit.v;
  const token = await ebayToken(env);
  // On eBay UK the location filter only offers WORLDWIDE, Europe or the EU, so UK sellers are taken out below.
  // A worldwide search comes back mostly from UK sellers, so the "From abroad" row was nearly always empty. As well as it,
  // ask once per main seller country (eBay UK accepts one country per search), in parallel; duplicates are dropped.
  const base = 'buyingOptions:{FIXED_PRICE},conditions:{NEW},deliveryCountry:GB,';
  const ctx = 'contextualLocation=' + encodeURIComponent('country=GB,zip=' + (area || 'SE1')) + (env.EPN_CAMPAIGN_ID ? ',affiliateCampaignId=' + env.EPN_CAMPAIGN_ID : '');
  const one = loc => fetch('https://api.ebay.com/buy/browse/v1/item_summary/search?limit=50&q=' + encodeURIComponent(q) + '&filter=' + encodeURIComponent(base + loc), {
    headers: { Authorization: 'Bearer ' + token, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB', 'X-EBAY-C-ENDUSERCTX': ctx },
  }).then(r => (r.ok ? r.json() : null)).catch(() => null);
  const answers = await Promise.all(['itemLocationRegion:WORLDWIDE', ...ABROAD_COUNTRIES.map(c => 'itemLocationCountry:' + c)].map(one));
  if (!answers.some(Boolean)) return [];
  const seen = new Set(), summaries = answers.flatMap(x => (x && x.itemSummaries) || [])
    .filter(it => { const k = it.itemId || it.itemWebUrl; if (!k || seen.has(k) || soldOutTitle(it.title)) return false; seen.add(k); return true; });
  const today = londonDate(new Date()), tomorrow = londonPlus(1);
  const v = summaries.map(it => {
    const from = String(it.itemLocation?.country || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(from) || from === 'GB' || (it.price?.currency && it.price.currency !== 'GBP')) return null;
    // Cheapest postage the seller offers to this postcode; without a postage price we can't say what it costs all-in, so it's left out.
    const so = (it.shippingOptions || []).filter(o => o.shippingCost).sort((a, b) => Number(a.shippingCost.value) - Number(b.shippingCost.value))[0];
    if (!so) return null;
    const price = Number(it.price?.value), ship = Number(so.shippingCost.value);
    const maxD = so.maxEstimatedDeliveryDate ? new Date(so.maxEstimatedDeliveryDate) : null, max = maxD ? londonDate(maxD) : null;
    const imp = importCost('GB', price, ship, from);
    return {
      shop: 'eBay', seller: it.seller?.username || '', name: tidyTitle(it.title).slice(0, 200), price,
      img: it.image?.imageUrl || it.thumbnailImages?.[0]?.imageUrl || '', url: it.itemAffiliateWebUrl || it.itemWebUrl,
      stock: 'in', speed: !max ? 'later' : max <= today ? 'today' : max <= tomorrow ? 'tomorrow' : 'later', cutoff: null, live: true,
      abroad: true, from, fromName: countryName(from), epid: it.epid || undefined,
      arriveDate: max, arrive: max ? 'seller’s estimate' : 'Delivery date not given by the seller',
      fee: ship === 0 ? 'Free delivery' : `£${ship.toFixed(2)} delivery`,
      importEst: imp.est || undefined, importNote: imp.note || undefined, total: r2(price + ship + imp.est),
    };
  }).filter(p => p && p.price > 0 && p.url && p.name);
  if (LIVE_CACHE.size > 500) LIVE_CACHE.clear();
  LIVE_CACHE.set(key, { t: Date.now(), v });
  return v;
}
// What a UK result costs with delivery. When a shop doesn't say, count a typical £3.99, so a missing charge never makes the UK look cheaper.
function ukTotal(p) {
  if (p.prime) return p.price;
  const d = feeOf(p.fee, p.price);
  // To the penny: £32.99 + £3.99 adds up to 36.980000000000004 here, so until 26 Dec 2026 an overseas listing at exactly
  // £36.98 all-in was shown as costing less than it (abroad-sums.test.mjs).
  return r2(p.price + (d != null ? d : 3.99));
}
// Keep overseas items that cost less all-in than the cheapest UK option (or everything, cheapest first, when no UK shop has it).
// When eBay's catalogue says it's the very same product as a UK listing (same epid), say exactly how much less it is.
function pickAbroad(list, uk, acc) {
  if (!list.length) return { items: [], cheapest: null };
  let c = list.map(p => ({ ...p, accessory: !!(acc && acc(p.name.toLowerCase())) }));
  const ukReal = uk.filter(p => !p.accessory);
  if (c.some(p => !p.accessory)) c = c.filter(p => !p.accessory);
  // Only accessories abroad while the UK has the real thing: a £5 barometer case is not a cheaper barometer, so nothing is
  // offered (until 26 Dec 2026 the case was compared with the UK's £60 barometer and shown; abroad-sums.test.mjs).
  else if (ukReal.length) return { items: [], cheapest: null };
  c.sort((a, b) => a.total - b.total);
  const ukMin = ukReal.length ? Math.min(...ukReal.map(ukTotal)) : null;
  const same = new Map();
  uk.forEach(p => { if (p.epid) { const t = ukTotal(p); if (!same.has(p.epid) || t < same.get(p.epid)) same.set(p.epid, t); } });
  const items = c.map(p => { const s = p.epid != null ? same.get(p.epid) : undefined; return { ...p, save: s != null && s - p.total >= 1 ? r2(s - p.total) : undefined }; })
    .filter(p => ukMin == null || p.total < ukMin || p.save)
    .slice(0, 6)
    .map(({ total, ...p }) => ({ ...p, onlyAbroad: ukMin == null ? true : undefined }));
  return { items, cheapest: c[0] };
}
// Hosts used by Vefra's own machines (watchdog canary, Sandbox trials) when they call search in-process: never logged as shopper gaps.
const NOT_SHOPPERS = new Set(['watchdog.internal', 'nolag-api.lab']);
// Anonymous price-gap log: the search words, the cheapest UK and overseas totals and where the cheapest came from. Nothing about the person.
// It shows which products are worth bringing in, and is written after the answer has gone so it never slows the search.
function logGap(env, ctx, q, uk, pick, n) {
  const job = (async () => {
    try {
      const ukReal = uk.filter(p => !p.accessory), fast = ukReal.filter(p => p.speed === 'today' || p.speed === 'tomorrow');
      const min = a => (a.length ? r2(Math.min(...a)) : null);
      const save = pick.items.reduce((m, p) => Math.max(m, p.save || 0), 0) || null;
      await env.DB.prepare('INSERT INTO gaps (ts, q, uk_min, uk_fast_min, abroad_min, origin, same_item_save, n_abroad) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(new Date().toISOString(), q, min(ukReal.map(ukTotal)), min(fast.map(ukTotal)), pick.cheapest ? pick.cheapest.total : null,
          pick.cheapest ? pick.cheapest.from : null, save, n).run();
    } catch { /* table not created yet */ }
  })();
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(job);
}

// ---------- local shops (copied from local-shops.json into D1 by the importer) ----------
let LOCAL_SHOPS = null, LOCAL_T = 0;
async function localShops(env) {
  if (LOCAL_SHOPS && Date.now() - LOCAL_T < 10 * 60 * 1000) return LOCAL_SHOPS;
  try { LOCAL_SHOPS = new Map((await env.DB.prepare('SELECT * FROM local_shops').all()).results.map(s => [s.id, s])); } catch { LOCAL_SHOPS = new Map(); }
  LOCAL_T = Date.now(); return LOCAL_SHOPS;
}
// "SE15" covers SE15; "SE" covers every SE district. area is the searcher's district, e.g. "SE15".
const coversArea = (areas, area) => String(areas || '').split(/[\s,]+/).filter(Boolean).some(a => a === area || (/^[A-Z]{1,2}$/.test(a) && area.replace(/\d.*$/, '') === a));
// days: "1,2,3,4,5,6" (0 = Sunday). Empty means open every day. Until 25 Dec 2026 only weekdays counted, so on Christmas
// Day itself a local shop open Fridays showed as open today; now the official bank holidays and the three days nearly every
// shop shuts (CLOSED_MD: Christmas Day, Boxing Day, New Year's Day — the same list arrival() uses) are skipped too.
// Exported for arrival.test.mjs; `at` exists so tests can set the day.
export function daysUntilOpen(days, holidays = [], at = Date.now()) {
  const open = String(days || '').split(',').filter(x => x !== '').map(Number);
  for (let k = 0; k < 14; k++) {
    const date = londonPlus(k, at), wd = new Date(date + 'T12:00:00Z').getUTCDay();
    if ((!open.length || open.includes(wd)) && !holidays.includes(date) && !CLOSED_MD.includes(date.slice(5))) return k;
  }
  return 0; // nothing open in a fortnight: bad data, treat as open rather than hide the shop
}

// ---------- live products from CJ shops, e.g. Argos (CJ Product Search API) ----------
// Products from every CJ shop that has accepted Vefra, with CJ's tracked link (for commission).
// Switched on by three Worker secrets: CJ_TOKEN (a CJ personal access token), CJ_COMPANY_ID (your CJ account ID)
// and CJ_WEBSITE_ID (your website's ID in CJ, for the tracked links). Optional: CJ_ADVERTISER_IDS, comma-separated, to limit to some shops.
// CJ product files don't say how fast a shop delivers, so we add the delivery facts we have checked for each shop.
const SHOP_FACTS = [
  // Argos: order before 1pm for delivery by 9pm, £7.95 (help.argos.co.uk delivery guide and Fast Track FAQ, re-checked 2 Jan 2027;
  // the 5pm / 10pm / from £5.95 facts from 2 Dec were no longer on either page).
  { match: 'argos', name: 'Argos', speed: 'today', cutoff: 13, arrive: 'by 9pm', fee: '£7.95 delivery' },
  { match: 'currys', name: 'Currys', speed: 'tomorrow', cutoff: null, arrive: 'next day', fee: '£5.99 next-day delivery' },
  { match: 'john lewis', name: 'John Lewis', speed: 'tomorrow', cutoff: null, arrive: 'next day', fee: '' },
];
const CJ_CACHE = new Map();
const gql = s => JSON.stringify(String(s));
async function cjLive(env, q) {
  if (!env.CJ_TOKEN || !env.CJ_COMPANY_ID || !env.CJ_WEBSITE_ID || !q) return [];
  const hit = CJ_CACHE.get(q);
  if (hit && Date.now() - hit.t < 15 * 60 * 1000) return hit.v;
  const ids = String(env.CJ_ADVERTISER_IDS || '').split(',').map(x => x.trim()).filter(Boolean);
  const query = `{ products(companyId: ${gql(env.CJ_COMPANY_ID)}, keywords: [${q.split(/\s+/).slice(0, 8).map(gql).join(', ')}]${ids.length ? `, partnerIds: [${ids.map(gql).join(', ')}]` : ''}, limit: 40) {
    resultList { advertiserId advertiserName title price { amount currency } salePrice { amount currency } imageLink link availability linkCode(pid: ${gql(env.CJ_WEBSITE_ID)}) { clickUrl } } } }`;
  const r = await fetch(env.CJ_API_URL || 'https://ads.api.cj.com/query', { method: 'POST', headers: { Authorization: 'Bearer ' + env.CJ_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
  if (!r.ok) return [];
  const j = await r.json();
  const v = (j.data?.products?.resultList || []).map(it => {
    const facts = SHOP_FACTS.find(f => String(it.advertiserName || '').toLowerCase().includes(f.match));
    const full = Number(it.price?.amount), sale = Number(it.salePrice?.amount), price = sale > 0 && sale < full ? sale : full;
    const cur = it.salePrice?.currency || it.price?.currency;
    if (cur && cur !== 'GBP') return null;
    if (/out[ _]of[ _]stock|discontinued|preorder|backorder/i.test(it.availability || '')) return null;
    const url = it.linkCode?.clickUrl; // tracked links only, so every sale can earn commission
    if (!url || !(price > 0) || !it.title) return null;
    return { shop: facts?.name || String(it.advertiserName || 'Shop').replace(/\s+(UK|GB)$/i, '').slice(0, 60), name: String(it.title).slice(0, 200), price,
      was: sale > 0 && sale < full ? full : null, img: it.imageLink || '', url, stock: /in[ _]stock/i.test(it.availability || '') ? 'in' : null,
      speed: facts?.speed || 'unknown', cutoff: facts?.cutoff ?? null, arrive: facts?.arrive || '', fee: facts?.fee || '', live: false };
  }).filter(Boolean);
  if (CJ_CACHE.size > 500) CJ_CACHE.clear();
  CJ_CACHE.set(q, { t: Date.now(), v });
  return v;
}

// ---------- live products from Amazon (Creators API) ----------
// Real Amazon photos, prices and Prime items, through Amazon's official API for Associates.
// Switched on by three Worker secrets: AMAZON_CREDENTIAL_ID, AMAZON_CREDENTIAL_SECRET and AMAZON_PARTNER_TAG (your tag, e.g. vefra-21).
// Amazon only gives API access once an Associates account has 10 qualifying sales in 30 days; until then this returns nothing
// and the site's tagged "Search Amazon" links earn those first sales.
// Amazon's rules: images are shown straight from Amazon's servers, never copied; links to them are kept at most 24 hours (we keep 15 minutes).
// The API does not give a delivery date, so we ask only for Prime items and say "usually tomorrow, Amazon shows your date".
let AMZ_TOKEN = null, AMZ_EXP = 0;
const AMZ_CACHE = new Map();
const AMZ_RESOURCES = ['images.primary.large', 'itemInfo.title', 'itemInfo.byLineInfo', 'offersV2.listings.price', 'offersV2.listings.availability',
  'offersV2.listings.condition', 'offersV2.listings.isBuyBoxWinner', 'offersV2.listings.merchantInfo', 'offersV2.listings.dealDetails'];
async function amazonToken(env) {
  if (AMZ_TOKEN && Date.now() < AMZ_EXP) return AMZ_TOKEN;
  const r = await fetch(env.AMAZON_TOKEN_URL || 'https://api.amazon.co.uk/auth/o2/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grant_type: 'client_credentials', client_id: env.AMAZON_CREDENTIAL_ID, client_secret: env.AMAZON_CREDENTIAL_SECRET, scope: 'creatorsapi::default' }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('Amazon sign-in failed');
  AMZ_TOKEN = j.access_token; AMZ_EXP = Date.now() + ((j.expires_in || 3600) - 120) * 1000;
  return AMZ_TOKEN;
}
async function amazonLive(env, q) {
  if (!env.AMAZON_CREDENTIAL_ID || !env.AMAZON_CREDENTIAL_SECRET || !env.AMAZON_PARTNER_TAG || !q) return [];
  const hit = AMZ_CACHE.get(q);
  if (hit && Date.now() - hit.t < 15 * 60 * 1000) return hit.v;
  return (await amazonFetch(env, q)).items;
}
// One fresh call to Amazon. ok says whether Amazon answered, so the hourly Amazon prices (engine/amazonhour.mjs) can tell
// "Amazon has nothing for this" from "Amazon refused", and never replace a saved answer with a refusal.
async function amazonFetch(env, q) {
  const token = await amazonToken(env);
  const r = await fetch(env.AMAZON_API_URL || 'https://creatorsapi.amazon/catalog/v1/searchItems', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'x-marketplace': 'www.amazon.co.uk' },
    body: JSON.stringify({ partnerTag: env.AMAZON_PARTNER_TAG, marketplace: 'www.amazon.co.uk', keywords: q, itemCount: 10, condition: 'New',
      availability: 'Available', deliveryFlags: ['Prime'], resources: AMZ_RESOURCES }),
  });
  if (r.status === 401) { AMZ_TOKEN = null; return { ok: false, items: [] }; }
  if (!r.ok) return { ok: false, items: [] };
  const j = await r.json();
  const v = (j.searchResult?.items || []).map(it => {
    const ls = it.offersV2?.listings || [], l = ls.find(x => x.isBuyBoxWinner) || ls[0];
    if (!l || l.condition?.value && l.condition.value !== 'New') return null;
    const price = Number(l.price?.money?.amount), basis = l.price?.savingBasis;
    const was = basis && /WAS_PRICE|LOWEST_PRICE_STRIKETHROUGH/.test(basis.savingBasisType || '') ? Number(basis.money?.amount) : null;
    const type = l.availability?.type || '';
    const slow = /LEADTIME|AVAILABLE_DATE|PREORDER/.test(type);
    if (/OUT_OF_STOCK|UNAVAILABLE/.test(type) || slow) return null; // Vefra is about getting it soon: skip back-orders and pre-orders
    const seller = l.merchantInfo?.name && !/^amazon/i.test(l.merchantInfo.name) ? l.merchantInfo.name : '';
    return {
      shop: 'Amazon', seller, name: String(it.itemInfo?.title?.displayValue || '').slice(0, 200), brand: it.itemInfo?.byLineInfo?.brand?.displayValue || '',
      price, was: was > price ? was : null, img: it.images?.primary?.large?.url || it.images?.primary?.medium?.url || '', url: it.detailPageURL,
      stock: type === 'IN_STOCK_SCARCE' ? 'low' : type === 'IN_STOCK' ? 'in' : null, speed: slow ? 'later' : 'tomorrow', cutoff: null, live: true, prime: !slow,
      arrive: 'Prime delivery: Amazon shows your exact date before you pay',
      fee: slow ? '' : 'Free delivery with Prime', deal: l.dealDetails?.badge || '',
    };
  }).filter(p => p && p.price > 0 && p.url && p.name);
  if (AMZ_CACHE.size > 500) AMZ_CACHE.clear();
  AMZ_CACHE.set(q, { t: Date.now(), v });
  return { ok: true, items: v };
}

// ---------- search assistant settings ----------
const BLOCKED = /\b(beers?|wines?|vodka|gin|whiske?y|rum|spirits?|alcohol|lager|cider|cigarettes?|cigars?|tobacco|nicotine|vapes?|vaping|e-?cigs?|knife|knives|weapon|gun|drugs?)\b/i;
const LANG_NAMES = { fr: 'French', es: 'Spanish', de: 'German', it: 'Italian', pt: 'Portuguese', pl: 'Polish', zh: 'Simplified Chinese', yue: 'Cantonese as written in Hong Kong (Traditional Chinese characters)', ja: 'Japanese', ar: 'Arabic', hi: 'Hindi' };
const ASK_PROMPT = `You help people in the UK find an item they need delivered today. They typed a search into a shopping site.
Decide whether it is specific enough to search shops for. Specific enough means a shopper could pick the right product: for example "PS5 DualSense controller", "43 inch smart TV", "65W USB-C laptop charger", "red roses bouquet".
If it is not specific enough, ask ONE short, friendly question (under 12 words) about the most important missing detail: what type, what size, what it must fit or work with, or who it is for. Give 2 to 5 short answer options (each under 25 characters) that a person can tap. Do not ask about price, colour or brand unless it truly decides the product.
Ask at most 2 questions in total. When the item is clear, or 2 questions have been answered, set done to true, leave question empty and options empty.
Always set "search" to the best plain search words so far, under 60 characters, for example "43 inch smart TV". Keep any brand or model the person gave.
Never mention prices, stock, shops or delivery times. Write in British English.`;
const ASK_SMALL = '@cf/meta/llama-3.1-8b-instruct-fast', ASK_LARGE = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const ASK_MODELS = { default: [ASK_SMALL], pl: [ASK_LARGE, ASK_SMALL], ar: [ASK_LARGE, ASK_SMALL] };
const ASK_SCHEMA = {
  type: 'object',
  properties: {
    done: { type: 'boolean' },
    question: { type: 'string' },
    options: { type: 'array', items: { type: 'string' }, maxItems: 5 },
    search: { type: 'string' },
  },
  required: ['done', 'question', 'options', 'search'],
};
// A light per-visitor limit so one person can't use up the free daily AI allowance: 20 questions a minute.
const ASK_HITS = new Map();
function askAllowed(ip) {
  const now = Date.now(), k = ip || 'unknown', h = (ASK_HITS.get(k) || []).filter(t => now - t < 60000);
  if (h.length >= 20) return false;
  h.push(now); ASK_HITS.set(k, h);
  if (ASK_HITS.size > 5000) ASK_HITS.clear();
  return true;
}

// ---------- overseas supplier database (tables suppliers and supplier_changes, filled by the daily research task) ----------
const MARKETS = { CN: 'China', JP: 'Japan', TW: 'Taiwan', HK: 'Hong Kong', KR: 'South Korea' };
const ROUTE_ORDER = { direct: 0, proxy: 1, forwarder: 2, unknown: 3, none: 4 };
const LANG_FOR = { ja: 'Japanese', 'zh-Hans': 'Simplified Chinese (mainland China)', 'zh-Hant': 'Traditional Chinese (Taiwan and Hong Kong)', ko: 'Korean' };
// What a search is about, so it only meets suppliers that sell that kind of thing. Marketplaces that sell everything always match.
const SUPPLIER_CATS = {
  food: /\b(snacks?|ramen|noodles?|tea|matcha|sweets?|chocolates?|kit ?kats?|sauces?|spices?|coffee|rice|candy|sweets|biscuits?|crisps?|miso|seaweed|mochi)\b/,
  beauty: /\b(skin ?care|sunscreen|sun ?cream|spf\d*|serums?|toners?|moisturi[sz]ers?|cleansers?|face ?masks?|sheet ?masks?|make ?up|lipsticks?|foundation|cosmetics?|lotions?|shampoo|perfume|nail)\b/,
  health: /\b(vitamins?|supplements?|eye ?drops?|plasters?|thermometers?|face ?masks?|masks?|first ?aid)\b/,
  electronics: /\b(chargers?|cables?|headphones?|earbuds?|earphones?|cameras?|lens(es)?|phones?|laptops?|keyboards?|mouse|consoles?|ps5|switch|speakers?|power ?banks?|adapters?|smart ?watch|tablets?|ipad|iphone)\b/,
  fashion: /\b(clothes|t ?shirts?|shirts?|dress(es)?|jackets?|coats?|hoodies?|jeans|trousers|shoes|trainers|sneakers|bags?|handbags?|wallets?|socks|hats?|caps?|scarf|scarves)\b/,
  toys: /\b(anime|figures?|figurines?|gundam|gunpla|lego|plush(ies)?|toys?|manga|trading ?cards?|pokemon|games?|model ?kits?|kawaii)\b/,
  home: /\b(kitchen|rice ?cookers?|knife|knives|pans?|towels?|bedding|storage|lamps?|mugs?|bowls?|chopsticks|bento|teapots?)\b/,
  books: /\b(books?|stationery|pens?|pencils?|notebooks?|planners?|washi|journals?)\b/,
  baby: /\b(nappies|diapers|baby|babies|formula|wipes|toddler)\b/,
};
function supplierCategories(q) { const s = String(q || '').toLowerCase(); return Object.keys(SUPPLIER_CATS).filter(c => SUPPLIER_CATS[c].test(s)); }
const listOf = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean);
const httpsList = v => { try { const j = JSON.parse(v || '[]'); return Array.isArray(j) ? j.filter(u => /^https:\/\/[^\s"'<>]+$/.test(u)).slice(0, 6) : []; } catch { return []; } };
const TRANSLATED = new Map();
async function translateQuery(env, q, lang) {
  if (!q || !LANG_FOR[lang] || !env.AI) return q;
  const k = lang + '|' + q.toLowerCase();
  if (TRANSLATED.has(k)) return TRANSLATED.get(k);
  // The larger model knows local brand names far better (Ichiran is 一蘭, not 一番); the small one is the fallback. Engine view only, so cost stays tiny.
  const messages = [
    { role: 'system', content: 'You translate shopping searches into the requested language, the way a shopper there would type them into a shopping site. Translate every word that describes the item, using the everyday local word for it. For a brand, use its official local name if you are sure of it, otherwise keep the brand in Latin letters. Reply with the search words only: one line, no brackets, no quotes, no notes.' },
    { role: 'user', content: `Language: ${LANG_FOR[lang]}\nSearch: ${q}` }];
  // Try the larger model, then the small one; an answer with no letters in it (e.g. just ",") doesn't count.
  for (const model of ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/meta/llama-3.1-8b-instruct-fast']) {
    try {
      const out = await env.AI.run(model, { messages, max_tokens: 40, temperature: 0 });
      const t = String((out && out.response) || '').split('\n')[0].replace(/["'<>「」“”()（）\[\]]/g, '').trim().slice(0, 60);
      if (!/\p{L}/u.test(t)) continue;
      if (TRANSLATED.size > 500) TRANSLATED.clear();
      TRANSLATED.set(k, t);
      return t;
    } catch {}
  }
  return q;
}
async function supplierReport(env, q, all = false) {
  let rows, changes = [];
  try { rows = (await env.DB.prepare('SELECT * FROM suppliers').all()).results || []; }
  catch { return { live: false, error: 'The supplier tables are not set up yet.', total: 0, markets: [], changes: [] }; }
  try { changes = (await env.DB.prepare('SELECT c.ts, c.supplier, s.name, c.field, c.old, c.new, c.source FROM supplier_changes c LEFT JOIN suppliers s ON s.id = c.supplier ORDER BY c.ts DESC, c.id DESC LIMIT 20').all()).results || []; } catch {}
  const now = Date.now(), stale = s => !s.checked || now - Date.parse(s.checked) > 30 * 864e5;
  const open = rows.filter(s => s.status !== 'closed');
  const markets = Object.entries(MARKETS).map(([code, name]) => {
    const m = open.filter(s => s.market === code);
    return { code, name, suppliers: m.length, verified: m.filter(s => s.status === 'verified').length, toCheck: m.filter(s => s.status !== 'verified').length,
      directToUK: m.filter(s => s.uk_route === 'direct').length, viaService: m.filter(s => s.uk_route === 'proxy' || s.uk_route === 'forwarder').length,
      noUK: m.filter(s => s.uk_route === 'none').length, needsRecheck: m.filter(s => s.status === 'verified' && stale(s)).length,
      lastChecked: m.map(s => s.checked).filter(Boolean).sort().pop() || null };
  });
  const out = { live: false, note: 'Private: only the engine view shows this, until you decide to put it live.', total: open.length,
    lastUpdate: rows.map(s => s.updated).filter(Boolean).sort().pop() || null, markets, changes };
  if (all) out.list = rows.map(s => ({ ...s, sources: httpsList(s.sources), needsRecheck: s.status === 'verified' && stale(s) })).sort((a, b) => String(a.market).localeCompare(String(b.market)) || String(a.name).localeCompare(String(b.name)));
  if (!q) return out;
  const cats = supplierCategories(q), byId = Object.fromEntries(rows.map(s => [s.id, s]));
  const shops = open.filter(s => s.kind !== 'proxy' && s.kind !== 'forwarder');
  const hits = shops.filter(s => listOf(s.sells).includes('everything') || listOf(s.sells).some(c => cats.includes(c)));
  const every = s => listOf(s.sells).includes('everything') ? 1 : 0;
  hits.sort((a, b) => (ROUTE_ORDER[a.uk_route] ?? 3) - (ROUTE_ORDER[b.uk_route] ?? 3) || (a.status === 'verified' ? 0 : 1) - (b.status === 'verified' ? 0 : 1)
    || every(a) - every(b) || String(a.name).localeCompare(String(b.name)));
  const top = hits.slice(0, 24), langs = [...new Set(top.map(s => s.lang).filter(l => LANG_FOR[l]))];
  const tr = Object.fromEntries(await Promise.all(langs.map(async l => [l, await translateQuery(env, q, l)])));
  out.query = { q, categories: cats, translations: tr };
  out.matchCount = hits.length;
  out.matches = top.map(s => {
    const t = tr[s.lang] || q, tpl = /^https:\/\/[^\s"'<>]+$/.test(s.search_url || '') && (s.search_url || '').includes('{q}') ? s.search_url : '';
    return { id: s.id, name: s.name, nameLocal: s.name_local, market: s.market, marketName: MARKETS[s.market] || s.market, kind: s.kind,
      website: /^https:\/\//.test(s.website || '') ? s.website : '', route: s.uk_route || 'unknown', routeNote: s.uk_note || '',
      via: listOf(s.via).map(v => (byId[v] && byId[v].name) || v), days: s.days || '', ukCards: s.uk_cards || 'unknown', api: s.api || '',
      status: s.status, checked: s.checked, needsRecheck: s.status === 'verified' && stale(s),
      why: every(s) ? 'Sells almost everything' : 'Sells ' + listOf(s.sells).filter(c => cats.includes(c)).join(', '),
      searchedFor: t, searchLink: tpl ? tpl.replace('{q}', encodeURIComponent(t)) : (/^https:\/\//.test(s.website || '') ? s.website : ''), sources: httpsList(s.sources) };
  });
  return out;
}

// ---------- HQ supplier edits: checked, cleaned and logged (supplier_changes), so the research and JP's edits share one history ----------
const SUP_FIELDS = { name: 80, name_local: 80, market: 2, kind: 12, website: 200, sells: 120, uk_route: 10, uk_note: 400, via: 120, days: 20, uk_cards: 8, lang: 8, search_url: 300, api: 120, status: 10, notes: 300 };
const SUP_ENUM = { market: Object.keys(MARKETS), kind: ['marketplace', 'retailer', 'brand', 'proxy', 'forwarder'], uk_route: ['direct', 'proxy', 'forwarder', 'none', 'unknown'],
  uk_cards: ['yes', 'no', 'unknown'], lang: ['ja', 'zh-Hans', 'zh-Hant', 'ko', 'en'], status: ['candidate', 'verified', 'closed'] };
const SELLS = ['everything', 'food', 'beauty', 'health', 'electronics', 'fashion', 'toys', 'home', 'books', 'baby'];
const HTTPS = /^https:\/\/[^\s"'<>]+$/;
async function saveSupplier(env, b) {
  const s = b.supplier || {}, id = String(s.id || '').trim().toLowerCase(), errors = [], clean = {};
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(id)) return { ok: false, error: 'The id must be 2 to 41 lowercase letters, numbers or dashes, e.g. olive-young.' };
  for (const [f, max] of Object.entries(SUP_FIELDS)) {
    if (!(f in s)) continue;
    let v = String(s[f] ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
    if (SUP_ENUM[f] && v && !SUP_ENUM[f].includes(v)) errors.push(`${f} must be one of: ${SUP_ENUM[f].join(', ')}`);
    if (f === 'sells') { const l = listOf(v.toLowerCase()); if (l.some(x => !SELLS.includes(x))) errors.push('sells can only use: ' + SELLS.join(', ')); v = SELLS.filter(x => l.includes(x)).join(','); }
    if ((f === 'website' || f === 'search_url') && v && !HTTPS.test(v)) errors.push(`${f === 'website' ? 'The website' : 'The search link'} must start with https://`);
    if (f === 'search_url' && v && !v.includes('{q}')) errors.push('The search link needs {q} where the search words go');
    clean[f] = v;
  }
  const src = String(b.source || '').trim();
  if (src && !HTTPS.test(src)) errors.push('The source must be a link starting with https://');
  if (errors.length) return { ok: false, error: errors.join('. ') + '.' };
  const now = new Date().toISOString(), by = src || 'Edited by JP in HQ';
  const old = ((await env.DB.prepare('SELECT * FROM suppliers WHERE id = ?').bind(id).all()).results || [])[0];
  const log = (field, o, n) => env.DB.prepare('INSERT INTO supplier_changes (ts, supplier, field, old, new, source) VALUES (?, ?, ?, ?, ?, ?)').bind(now, id, field, o, n, by);
  if (b.action === 'add') {
    if (old) return { ok: false, error: 'A supplier with that id already exists.' };
    if (!clean.name || !clean.market) return { ok: false, error: 'A new supplier needs at least a name and a market.' };
    const r = { name_local: '', kind: 'retailer', website: '', sells: 'everything', uk_route: 'unknown', uk_note: '', via: '', days: '', uk_cards: 'unknown', lang: 'en', search_url: '', api: '', status: 'candidate', notes: '', ...clean };
    if (r.status === 'verified' && !src) return { ok: false, error: 'To add a supplier as checked, include the link to the page that proves it.' };
    await env.DB.batch([
      env.DB.prepare('INSERT INTO suppliers (id, name, name_local, market, kind, website, sells, uk_route, uk_note, via, days, uk_cards, lang, search_url, api, sources, status, checked, added, updated, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, r.name, r.name_local, r.market, r.kind, r.website, r.sells, r.uk_route, r.uk_note, r.via, r.days, r.uk_cards, r.lang, r.search_url, r.api, JSON.stringify(src ? [src] : []), r.status, r.status === 'verified' ? now : null, now, now, r.notes),
      log('added', '', r.name),
    ]);
    return { ok: true, id, changed: ['added'] };
  }
  if (!old) return { ok: false, error: 'There is no supplier with that id.' };
  const canon = (f, v) => f === 'sells' ? SELLS.filter(x => listOf(String(v || '').toLowerCase()).includes(x)).join(',') : String(v ?? '');
  const changed = Object.keys(clean).filter(f => canon(f, old[f]) !== clean[f]);
  const sources = httpsList(old.sources), addSrc = src && !sources.includes(src);
  if (!changed.length && !addSrc) return { ok: true, id, changed: [] };
  const status = clean.status ?? old.status;
  if (status === 'verified' && old.status !== 'verified' && !src && !sources.length) return { ok: false, error: 'To mark a supplier checked, add the link to the page that proves it.' };
  const sets = changed.map(f => `${f} = ?`), vals = changed.map(f => clean[f]);
  sets.push('sources = ?', 'updated = ?'); vals.push(JSON.stringify(addSrc ? [...sources, src].slice(-6) : sources), now);
  if (status === 'verified' && (old.status !== 'verified' || src)) { sets.push('checked = ?'); vals.push(now); }
  await env.DB.batch([env.DB.prepare(`UPDATE suppliers SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id),
    ...changed.map(f => log(f, String(old[f] ?? ''), clean[f])), ...(addSrc && !changed.length ? [log('sources', '', src)] : [])]);
  return { ok: true, id, changed: addSrc ? [...changed, 'sources'] : changed };
}

// ---------- source finder (table shop_routes, filled by the "Vefra source finder" research task) ----------
// The stage before the sources: for every shop worth having, which permitted route could bring its products into Vefra
// (an affiliate network, an official API, the shop's own product file, or just a link to its own search), and whether Vefra
// already has the code for that route. One network approval can unlock many shops, so routes are also counted per network.
const ROUTES = {
  ebay: { name: 'eBay Browse API', kind: 'api', built: true, live: env => sourceOn(env, 'ebay') },
  amazon: { name: 'Amazon Creators API', kind: 'api', built: true, live: env => sourceOn(env, 'amazon'), needs: '10 Amazon sales in 30 days through your links, then the Creators API keys' },
  awin: { name: 'Awin', kind: 'network', built: true, live: () => false, needs: 'Awin publisher approval, then the shop accepting Vefra; its feed then loads every night' },
  cj: { name: 'CJ', kind: 'network', built: true, live: env => sourceOn(env, 'cj'), needs: 'The shop accepting Vefra on CJ, then the CJ keys' },
  kelkoo: { name: 'Kelkoo Group', kind: 'network', built: false, needs: 'Kelkoo publisher approval; the connector is still to build' },
  rakuten: { name: 'Rakuten Advertising', kind: 'network', built: false, needs: 'Publisher approval; the connector is still to build' },
  impact: { name: 'impact.com', kind: 'network', built: false, needs: 'Publisher approval; the connector is still to build' },
  webgains: { name: 'Webgains', kind: 'network', built: false, needs: 'Publisher approval; the connector is still to build' },
  partnerize: { name: 'Partnerize', kind: 'network', built: false, needs: 'Publisher approval; the connector is still to build' },
  tradedoubler: { name: 'Tradedoubler', kind: 'network', built: false, needs: 'Publisher approval; the connector is still to build' },
  sovrn: { name: 'Sovrn Commerce', kind: 'network', built: false, needs: 'Publisher approval; the connector is still to build' },
  api: { name: 'The shop’s own API', kind: 'api', built: false, needs: 'A developer key from the shop; the connector is still to build' },
  file: { name: 'The shop’s own product file', kind: 'file', built: true, live: () => false, needs: 'The shop agreeing to share its file (List your shop, or asking them)' },
  link: { name: 'Link to its own search', kind: 'link', built: true, live: () => true },
};
const ROUTE_STATUS = ['found', 'applied', 'approved', 'connected'];
async function sourceReport(env) {
  let rows;
  try { rows = (await env.DB.prepare('SELECT * FROM shop_routes').all()).results || []; }
  catch { return { ready: false, error: 'The source finder tables are not set up yet.', shops: [], networks: [] }; }
  const parseRoutes = v => { try { const j = JSON.parse(v || '[]'); return Array.isArray(j) ? j : []; } catch { return []; } };
  const shops = rows.map(r => {
    const routes = parseRoutes(r.routes).filter(x => x && ROUTES[x.via]).map(x => {
      const R = ROUTES[x.via];
      return { via: x.via, name: R.name, kind: R.kind, built: R.built, live: !!(R.live && R.live(env)) && (x.via === 'link' || x.status === 'connected' || x.via === 'ebay'),
        status: ROUTE_STATUS.includes(x.status) ? x.status : 'found', detail: String(x.detail || '').replace(/[<>]/g, '').slice(0, 200),
        url: /^https:\/\/[^\s"'<>]+$/.test(x.url || '') ? x.url : '', needs: R.needs || '' };
    });
    const real = routes.filter(x => x.kind !== 'link');
    const stage = routes.some(x => x.live && x.kind !== 'link') ? 'live' : real.some(x => x.built) ? 'ready' : real.length ? 'route' : 'found';
    return { id: r.id, name: r.name, site: /^https:\/\//.test(r.site || '') ? r.site : '', market: r.market || 'GB', sells: listOf(r.sells), delivery: r.delivery || 'unknown',
      routes, stage, needs: r.needs || '', notes: r.notes || '', status: r.status || 'candidate', checked: r.checked || null, updated: r.updated || null, sources: httpsList(r.sources),
      searchUrl: searchTemplate(r.search_url), cutoff: r.cutoff || '', fee: r.fee || '', deliveryUrl: /^https:\/\/[^\s"'<>]+$/.test(r.delivery_url || '') ? r.delivery_url : '',
      hidden: !!r.hidden, shown: shownToShoppers(r),
      // An independent shop that would suit Vefra Direct, with the public contact address or page from its own website (for JP's invites)
      directFit: !!r.direct_fit, contact: /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(r.contact || '') || /^https:\/\/[^\s"'<>]+$/.test(r.contact || '') ? r.contact : '' };
  }).sort((a, b) => ['live', 'ready', 'route', 'found'].indexOf(a.stage) - ['live', 'ready', 'route', 'found'].indexOf(b.stage) || a.name.localeCompare(b.name));
  // Per network or API: how many shops one approval would unlock, fastest delivery first.
  const by = {};
  shops.forEach(s => s.routes.filter(x => x.kind !== 'link').forEach(x => {
    const n = by[x.via] || (by[x.via] = { via: x.via, name: x.name, kind: x.kind, built: x.built, live: false, needs: x.needs, shops: [], nextDay: 0 });
    n.shops.push(s.name); if (s.delivery === 'same_day' || s.delivery === 'next_day') n.nextDay++; if (x.live) n.live = true;
  }));
  const networks = Object.values(by).sort((a, b) => Number(a.live) - Number(b.live) || b.nextDay - a.nextDay || b.shops.length - a.shops.length);
  const count = st => shops.filter(s => s.stage === st).length;
  return { ready: true, note: 'Private: the shops Vefra could connect and how. Filled by the source finder research task.', total: shops.length,
    pipeline: { found: shops.length, route: shops.length - count('found'), ready: count('ready') + count('live'), live: count('live') },
    lastUpdate: rows.map(r => r.updated).filter(Boolean).sort().pop() || null, networks, shops };
}

// ---------- more shops for a shopper's search, from the source finder's research ----------
// Shown under the results: shops the background research found and checked that sell this kind of thing and deliver same-day or
// next-day, each linking to the shop's own search for the item. Only facts with a source page; nothing is read from the shops' pages.
// The shops the site already lists by hand (and the parked food apps) are left out; JP can hide any shop in HQ.
const SITE_SHOPS = new Set(['argos', 'amazon', 'amznow', 'currys', 'johnlewis', 'boots', 'ebay', 'ubereats', 'deliveroo']);
const UK_EXTRA_CATS = { // added to the supplier categories above; a key that exists there too simply adds more words
  home: /\b(air ?fryers?|fryers?|kettles?|toasters?|heaters?|fans?|irons?|hoovers?|vacuums?|blenders?|microwaves?|cookers?|slow ?cookers?|coffee ?machines?|duvets?|pillows?|bins?|mattress(es)?|curtains?|rugs?|cushions?|dehumidifiers?)\b/,
  electronics: /\b(tvs?|televisions?|monitors?|printers?|ink|routers?|hdmi|usb|bluetooth|kindle|xbox|playstation|nintendo|headsets?|webcams?|sd ?cards?|hard ?drives?)\b/,
  beauty: /\b(hair ?dryers?|straighteners?|toothbrush(es)?|razors?|shavers?|deodorants?)\b/,
  toys: /\b(board ?games?|puzzles?|jigsaws?|dolls?|teddy|teddies)\b/,
  diy: /\b(drills?|screws?|screwdrivers?|hammers?|tools?|paint|brushes|glue|tape|fuses?|plugs?|extension ?leads?|light ?bulbs?|bulbs?|batter(y|ies)|ladders?|sealant|nails)\b/,
  gifts: /\b(gifts?|presents?|birthday|anniversary|flowers?|bouquets?|hampers?|candles?|cards?|balloons?|wrapping)\b/,
  sports: /\b(yoga|gym|weights?|dumbbells?|running|football|tennis|bikes?|cycling|fitness|trainers|swim(ming)?)\b/,
  pets: /\b(dogs?|cats?|pets?|puppy|kitten|litter|leads?|collars?|pet ?food)\b/,
};
const ukCategories = q => { const s = String(q || '').toLowerCase(); return [...new Set([...supplierCategories(q), ...Object.keys(UK_EXTRA_CATS).filter(c => UK_EXTRA_CATS[c].test(s))])]; };
const searchTemplate = u => (/^https:\/\/[^\s"'<>]+$/.test(u || '') && String(u).includes('{q}') ? u : '');
const shownToShoppers = r => r.status === 'checked' && !r.hidden && (r.delivery === 'same_day' || r.delivery === 'next_day') && !SITE_SHOPS.has(r.id) && /^https:\/\//.test(r.site || '');
async function moreShops(env, q) {
  if (!q || BLOCKED.test(q)) return { q, shops: [] };
  let rows = [];
  try { rows = (await env.DB.prepare("SELECT * FROM shop_routes WHERE status = 'checked' AND delivery IN ('same_day', 'next_day')").all()).results || []; } catch { return { q, shops: [] }; }
  const cats = ukCategories(q);
  const shops = rows.filter(shownToShoppers).filter(r => { const s = listOf(r.sells); return s.includes('everything') ? cats.length > 0 : s.some(c => cats.includes(c)); })
    .map(r => { const t = searchTemplate(r.search_url);
      return { id: r.id, name: String(r.name || '').replace(/[<>]/g, '').slice(0, 60), url: t ? t.replace('{q}', encodeURIComponent(q)) : r.site, searchLink: !!t,
        delivery: r.delivery, cutoff: String(r.cutoff || '').replace(/[<>]/g, '').slice(0, 30), fee: String(r.fee || '').replace(/[<>]/g, '').slice(0, 40),
        checked: r.checked ? String(r.checked).slice(0, 10) : null, source: /^https:\/\/[^\s"'<>]+$/.test(r.delivery_url || '') ? r.delivery_url : '',
        specialist: !listOf(r.sells).includes('everything') }; })
    .sort((a, b) => (a.delivery === 'same_day' ? 0 : 1) - (b.delivery === 'same_day' ? 0 : 1) || Number(b.specialist) - Number(a.specialist) || Number(b.searchLink) - Number(a.searchLink) || a.name.localeCompare(b.name))
    .slice(0, 6).map(({ specialist, ...x }) => x);
  return { q, categories: cats, shops };
}

// ---------- Vefra Direct ----------
// Online shops sign up on the site (#sell) with their own product file. The engine checks the file straight away (first 100 items),
// JP approves in HQ, the importer then reads the whole file at each feeds run (a few times a day; GitHub skips most of the hourly
// cron slots — 27 Dec 2026: 4-6 runs a day, gaps up to 6 hours) and every night, and /search shows the products
// with links through /go, which counts each click for the shop's stats page and its monthly statement. Nothing is ever charged here.
const DIRECT_DELIVERY = ['same_day', 'next_day', 'standard'];
const DIRECT_SELLS = ['electronics', 'home', 'beauty', 'health', 'baby', 'toys', 'fashion', 'books', 'food', 'diy', 'gifts', 'sports', 'pets', 'everything'];
const DIRECT_PLANS = ['free', 'cpc', 'subscription', 'commission'];
let DIRECT = null, DIRECT_T = 0;
async function directShops(env) {
  if (DIRECT && Date.now() - DIRECT_T < 2 * 60 * 1000) return DIRECT;
  try { DIRECT = new Map(((await env.DB.prepare('SELECT id, name, site, host, status, delivery, cutoff, days, fee, delivery_text, feed_ok FROM direct_shops').all()).results || []).map(s => [s.id, s])); }
  catch { DIRECT = new Map(); }
  DIRECT_T = Date.now(); return DIRECT;
}
const djson = (b, status = 200, extra = {}) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', ...extra } });
const clean = (v, max) => String(v ?? '').replace(/[<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const slugOf = t => String(t || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'shop';
const APPLY_HITS = new Map();

// Reads the start of a shop's file (about 300 KB, the first 100 items) for an instant check. The full file is read by the importer.
async function sampleFeed(feedUrl) {
  if (!publicLink(feedUrl)) throw new Error('the link isn’t a public web address');
  const type = fileType(feedUrl), limit = 300000;
  const read = async u => {
    const r = await fetch(u, { headers: { 'User-Agent': 'Vefra product file check (the shop sent us this link)', Accept: '*/*' }, signal: AbortSignal.timeout(8000), redirect: 'follow' });
    if (!r.ok) throw new Error('the link answered ' + r.status);
    const reader = r.body.getReader(), parts = []; let size = 0;
    while (size < limit) { const { done, value } = await reader.read(); if (done) break; parts.push(value); size += value.length; }
    try { reader.cancel(); } catch {}
    let bytes = new Uint8Array(size), o = 0; for (const p of parts) { bytes.set(p, o); o += p.length; }
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) { // gzip: unpack what arrived
      const ds = new DecompressionStream('gzip'), w = ds.writable.getWriter(); w.write(bytes).catch(() => {}); w.close().catch(() => {});
      const rd = ds.readable.getReader(), out = []; let n = 0;
      try { while (n < limit * 4) { const { done, value } = await rd.read(); if (done) break; out.push(value); n += value.length; } } catch {}
      bytes = new Uint8Array(n); o = 0; for (const p of out) { bytes.set(p, o); o += p.length; }
    }
    return { text: new TextDecoder().decode(bytes), cut: size >= limit };
  };
  if (type === 'sheet') { const { text, cut } = await read(sheetLink(feedUrl)); const rows = parseCSV(text); if (cut) rows.pop(); return { items: rows.slice(0, 100).map(fromRow), type, partial: cut || rows.length > 100 }; }
  if (type === 'google') { const { text, cut } = await read(feedUrl); const rows = googleRows(text, 101); return { items: rows.slice(0, 100).map(fromRow), type, partial: cut || rows.length > 100 }; }
  const base = new URL(feedUrl).origin;
  try {
    const j = JSON.parse((await read(base + '/products.json?limit=100')).text);
    if (!Array.isArray(j.products)) throw new Error('not Shopify');
    return { type: 'shopify', partial: j.products.length >= 100, items: j.products.map(p => { const vs = p.variants || [], av = vs.filter(v => v.available !== false), v = [...(av.length ? av : vs)].sort((a, b) => Number(a.price) - Number(b.price))[0] || {};
      return { id: String(p.id), name: p.title, price: Number(v.price) || null, was: Number(v.compare_at_price) > Number(v.price) ? Number(v.compare_at_price) : null, url: `${base}/products/${p.handle}`, img: p.images?.[0]?.src || '',
        stock: vs.some(x => 'available' in x) ? (av.length ? 'in' : 'out') : null, brand: p.vendor || '', cat: p.product_type || '', barcode: v.barcode || '' }; }) };
  } catch {
    const ps = JSON.parse((await read(base + '/wp-json/wc/store/v1/products?per_page=100')).text);
    if (!Array.isArray(ps)) throw new Error('Vefra couldn’t find products at that link');
    return { type: 'woocommerce', partial: ps.length >= 100, items: ps.map(p => { const d = 10 ** (p.prices?.currency_minor_unit ?? 2), price = Number(p.prices?.price) / d, reg = Number(p.prices?.regular_price) / d;
      return { id: String(p.id), name: String(p.name || ''), price: Math.round(price * 100) / 100, was: reg > price ? reg : null, url: p.permalink, img: p.images?.[0]?.src || '',
        stock: p.is_in_stock === false ? 'out' : p.is_in_stock ? 'in' : null, brand: '', cat: p.categories?.[0]?.name || '', barcode: '', currency: p.prices?.currency_code || 'GBP' }; }) };
  }
}
async function quickCheck(shop) {
  try { const s = await sampleFeed(shop.feed_url); return { type: s.type, check: checkFeed(s.items, shop, { partial: s.partial }) }; }
  catch (e) { return { type: fileType(shop.feed_url), check: checkFeed([], shop, { error: clean(e.message, 160) }) }; }
}

async function directApply(req, env, cors, origin) {
  const reply = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (!ALLOWED_ORIGINS.includes(origin)) return reply({ ok: false, error: 'Please apply from www.jpfsystems.co.' }, 403);
  const text = await req.text();
  if (text.length > 6000) return reply({ ok: false, error: 'That’s too long.' }, 413);
  let b; try { b = JSON.parse(text); } catch { return reply({ ok: false, error: 'Something went wrong. Please try again.' }, 400); }
  if (b.website2) return reply({ ok: true, id: 'received' }); // the hidden spam-trap field was filled in: pretend all is well
  const ip = req.headers.get('CF-Connecting-IP') || '', now = Date.now(), hits = (APPLY_HITS.get(ip) || []).filter(t => now - t < 3600e3);
  if (hits.length >= 3) return reply({ ok: false, error: 'You’ve sent a few applications already. Please try again in an hour.' }, 429);
  hits.push(now); APPLY_HITS.set(ip, hits); if (APPLY_HITS.size > 2000) APPLY_HITS.clear();
  const f = { name: clean(b.name, 80), site: clean(b.site, 200), contact: clean(b.contact, 80), email: clean(b.email, 120).toLowerCase(), phone: clean(b.phone, 30),
    feed: clean(b.feed, 500), delivery: String(b.delivery || ''), cutoff: clean(b.cutoff, 5), fee: clean(b.fee, 60), deliveryText: clean(b.deliveryText, 120), notes: clean(b.notes, 500) };
  const errors = {};
  if (f.name.length < 2) errors.name = 'Enter your shop’s name.';
  if (!/^https:\/\/[^\s"'<>]+\.[^\s"'<>]+$/.test(f.site) || !hostOf(f.site)) errors.site = 'Enter your shop’s web address, starting https://';
  if (f.contact.length < 2) errors.contact = 'Enter your name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email)) errors.email = 'Enter an email address, like name@yourshop.co.uk.';
  if (!/^https:\/\/[^\s"'<>]+$/.test(f.feed)) errors.feed = 'Enter the link to your product file, starting https://';
  else if (!publicLink(f.feed)) errors.feed = 'This link must be a public web address, like https://www.yourshop.co.uk/feed.xml';
  if (!DIRECT_DELIVERY.includes(f.delivery)) errors.delivery = 'Choose how fast you deliver.';
  if (f.cutoff && cutoffHour(f.cutoff) == null) errors.cutoff = 'Write the time like 20:00.';
  if ((f.delivery === 'same_day' || f.delivery === 'next_day') && !f.cutoff) errors.cutoff = 'Enter your last order time for that delivery, like 20:00.';
  const days = (Array.isArray(b.days) ? b.days : []).map(Number).filter(d => d >= 0 && d <= 6);
  if (!days.length) errors.days = 'Choose the days you deliver.';
  const sells = (Array.isArray(b.sells) ? b.sells : []).filter(x => DIRECT_SELLS.includes(x));
  if (!sells.length) errors.sells = 'Choose at least one.';
  if (b.terms !== true) errors.terms = 'Please agree to the terms to apply.';
  if (Object.keys(errors).length) return reply({ ok: false, errors, error: 'Please check the questions marked in red.' }, 400);
  try { const recent = (await env.DB.prepare('SELECT COUNT(*) AS n FROM direct_shops WHERE applied > ?').bind(new Date(now - 3600e3).toISOString()).all()).results[0].n; if (recent >= 30) return reply({ ok: false, error: 'We’re getting a lot of applications right now. Please try again later today.' }, 429); }
  catch { return reply({ ok: false, error: 'Applications aren’t open yet. Please email us instead.' }, 503); }
  const host = hostOf(f.site);
  const dup = (await env.DB.prepare("SELECT id FROM direct_shops WHERE host = ? AND status IN ('applied', 'live', 'paused')").bind(host).all()).results[0];
  if (dup) return reply({ ok: false, error: 'This shop has already applied. Use the link from your first application to see where it is, or email us.' }, 409);
  let id = slugOf(f.name);
  if ((await env.DB.prepare('SELECT 1 FROM direct_shops WHERE id = ?').bind(id).all()).results.length) id = (id.slice(0, 24) + '-' + Math.random().toString(36).slice(2, 6));
  const shop = { id, name: f.name, host, feed_url: f.feed, delivery: f.delivery };
  const q = await quickCheck(shop), token = crypto.randomUUID().replace(/-/g, ''), ts = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO direct_shops (id, name, site, host, contact_name, email, phone, feed_url, feed_type, delivery, cutoff, days, fee, delivery_text, sells, notes, status, plan, rate, token, check_json, checked, applied, updated, terms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'applied', 'free', NULL, ?, ?, ?, ?, ?, ?)`)
    .bind(id, f.name, f.site, host, f.contact, f.email, f.phone || null, f.feed, q.type, f.delivery, f.cutoff || null, days.join(','), f.fee || null, f.deliveryText || null, sells.join(','), f.notes || null,
      token, JSON.stringify(q.check), ts, ts, ts, 'Vefra Direct terms, 5 Dec 2026').run();
  try { await env.DB.prepare('INSERT INTO lab_log (ts, experiment, who, text) VALUES (?, NULL, ?, ?)').bind(ts, 'Vefra Direct', `New application: ${f.name} (${host}), file check: ${q.check.verdict}, ${q.check.usable} of ${q.check.items} items usable`).run(); } catch {}
  const c = q.check;
  return reply({ ok: true, id, statsLink: `${SITE}/shop-stats.html?shop=${id}&t=${token}`,
    check: { verdict: c.verdict, items: c.items, usable: c.usable, partial: c.partial, problems: c.problems.slice(0, 4), sample: c.sample.slice(0, 3) } });
}

// Counts clicks Vefra sends to a shop, by day and month, and the most-clicked products, for the shop's own stats page (with its token).
async function clickStats(env, id) {
  const since = new Date(Date.now() - 60 * 864e5).toISOString();
  const byDay = (await env.DB.prepare("SELECT substr(ts, 1, 10) AS day, COUNT(*) AS n FROM direct_clicks WHERE shop = ? AND ts >= ? GROUP BY day ORDER BY day").bind(id, since).all()).results || [];
  const byMonth = (await env.DB.prepare("SELECT substr(ts, 1, 7) AS month, COUNT(*) AS n FROM direct_clicks WHERE shop = ? GROUP BY month ORDER BY month DESC LIMIT 12").bind(id).all()).results || [];
  const top = (await env.DB.prepare("SELECT c.product, COUNT(*) AS n, MAX(p.name) AS name FROM direct_clicks c LEFT JOIN products p ON p.id = 'direct:' || c.shop || ':' || c.product WHERE c.shop = ? AND c.ts >= ? GROUP BY c.product ORDER BY n DESC LIMIT 10").bind(id, since).all()).results || [];
  const sum = d => byDay.filter(x => x.day >= new Date(Date.now() - d * 864e5).toISOString().slice(0, 10)).reduce((a, x) => a + x.n, 0);
  return { today: sum(0), last7: sum(6), last30: sum(29), byDay, byMonth, top: top.map(t => ({ product: t.product, name: t.name || 'An item no longer listed', clicks: t.n })) };
}
const shopView = s => { let check = null; try { check = JSON.parse(s.check_json || 'null'); } catch {}
  return { id: s.id, name: s.name, site: s.site, status: s.status, delivery: s.delivery, cutoff: s.cutoff, days: dayList(s.days), fee: s.fee, deliveryText: s.delivery_text,
    sells: String(s.sells || '').split(',').filter(Boolean), plan: s.plan || 'free', rate: s.rate, products: s.feed_count, feedOk: s.feed_ok, feedError: s.feed_error, feedFails: s.feed_fails || 0,
    check, applied: s.applied, approved: s.approved, reason: s.reason, pausedBy: s.paused_by || null, leftAt: s.left_at || null, feedUrl: s.feed_url, contact: s.contact_name, phone: s.phone }; };
async function directStats(env, url) {
  const id = String(url.searchParams.get('shop') || ''), t = String(url.searchParams.get('t') || '');
  let s; try { s = (await env.DB.prepare('SELECT * FROM direct_shops WHERE id = ?').bind(id).all()).results[0]; } catch {}
  if (!s || !t || s.token !== t) return djson({ ok: false, error: 'This link isn’t right. Use the link from your application email, or ask us for a new one.' }, 404);
  return djson({ ok: true, shop: shopView(s), clicks: await clickStats(env, id), help: 'Questions: email enquiries@jpfsystems.co' });
}

// A shop's own controls, from its private page (the token in its link is its key): pause or put back its listing, leave Vefra,
// update its delivery promise, contact details or product file link. A new file link is checked first and refused if it can't be
// used, so a typo never takes a shop off Vefra. Every change is kept in direct_changes and shown to JP in HQ.
const SHOP_HITS = new Map();
async function directShopPost(req, env) {
  const text = await req.text();
  if (text.length > 4000) return djson({ ok: false, error: 'That’s too long.' }, 413);
  let b; try { b = JSON.parse(text); } catch { return djson({ ok: false, error: 'Something went wrong. Please try again.' }, 400); }
  let s; try { s = (await env.DB.prepare('SELECT * FROM direct_shops WHERE id = ?').bind(String(b.shop || '')).all()).results[0]; } catch {}
  if (!s || !b.t || s.token !== String(b.t)) return djson({ ok: false, error: 'This link isn’t right. Use the link from your application, or email enquiries@jpfsystems.co for a new one.' }, 404);
  const now = Date.now(), hits = (SHOP_HITS.get(s.id) || []).filter(x => now - x < 3600e3);
  if (hits.length >= 30) return djson({ ok: false, error: 'That’s a lot of changes in one hour. Please try again later.' }, 429);
  hits.push(now); SHOP_HITS.set(s.id, hits); if (SHOP_HITS.size > 5000) SHOP_HITS.clear();
  const ts = new Date().toISOString();
  const log = async changes => {
    for (const [field, old, nu] of changes) { try { await env.DB.prepare('INSERT INTO direct_changes (ts, shop, field, old, new, who) VALUES (?, ?, ?, ?, ?, ?)').bind(ts, s.id, field, old == null ? null : String(old), nu == null ? null : String(nu), 'shop').run(); } catch {} }
    try { await env.DB.prepare('INSERT INTO lab_log (ts, experiment, who, text) VALUES (?, NULL, ?, ?)').bind(ts, 'Vefra Direct', `${s.name} changed ${changes.map(c => c[0]).join(', ')} on its own page`).run(); } catch {}
  };
  const a = String(b.action || '');
  if (a === 'pause') {
    if (s.status !== 'live') return djson({ ok: false, error: 'Only a live listing can be paused.' }, 409);
    await env.DB.prepare("UPDATE direct_shops SET status = 'paused', paused_by = 'shop', updated = ? WHERE id = ?").bind(ts, s.id).run(); DIRECT = null;
    await log([['listing', 'live', 'paused']]); return djson({ ok: true, status: 'paused' });
  }
  if (a === 'resume') {
    if (s.status !== 'paused') return djson({ ok: false, error: 'Your listing isn’t paused.' }, 409);
    if (s.paused_by !== 'shop') return djson({ ok: false, error: 'Vefra paused your listing, so it can’t be put back from here. Email enquiries@jpfsystems.co and we’ll sort it out.' }, 409);
    await env.DB.prepare("UPDATE direct_shops SET status = 'live', paused_by = NULL, updated = ? WHERE id = ?").bind(ts, s.id).run(); DIRECT = null;
    await log([['listing', 'paused', 'live']]); return djson({ ok: true, status: 'live' });
  }
  if (a === 'leave') {
    if (!['applied', 'live', 'paused'].includes(s.status)) return djson({ ok: false, error: 'This listing has already ended.' }, 409);
    await env.DB.prepare("UPDATE direct_shops SET status = 'left', left_at = ?, paused_by = NULL, updated = ? WHERE id = ?").bind(ts, ts, s.id).run(); DIRECT = null;
    await log([['listing', s.status, 'left']]); return djson({ ok: true, status: 'left' });
  }
  if (a !== 'update') return djson({ ok: false, error: 'Unknown action.' }, 400);
  if (['left', 'rejected'].includes(s.status)) return djson({ ok: false, error: 'This listing has ended, so it can’t be changed. You’re welcome to apply again at jpfsystems.co/#sell.' }, 409);
  const f = b.fields && typeof b.fields === 'object' ? b.fields : {}, errors = {}, changes = [], sets = [], vals = [];
  const put = (col, field, nu) => { const old = s[col] ?? null; if (String(old ?? '') === String(nu ?? '')) return; changes.push([field, old, nu]); sets.push(`${col} = ?`); vals.push(nu); };
  if ('delivery' in f) { if (!DIRECT_DELIVERY.includes(f.delivery)) errors.delivery = 'Choose how fast you deliver.'; else put('delivery', 'delivery speed', f.delivery); }
  if ('cutoff' in f) { const c = clean(f.cutoff, 5); if (c && cutoffHour(c) == null) errors.cutoff = 'Write the time like 20:00.'; else put('cutoff', 'last order time', c || null); }
  const delivery = 'delivery' in f ? f.delivery : s.delivery, cutoff = 'cutoff' in f ? clean(f.cutoff, 5) : s.cutoff;
  if ((delivery === 'same_day' || delivery === 'next_day') && !cutoff && !errors.cutoff) errors.cutoff = 'Enter your last order time for that delivery, like 20:00.';
  if ('days' in f) { const d = [...new Set((Array.isArray(f.days) ? f.days : []).map(Number).filter(x => Number.isInteger(x) && x >= 0 && x <= 6))].sort((x, y) => x - y);
    if (!d.length) errors.days = 'Choose the days you deliver.'; else put('days', 'delivery days', d.join(',')); }
  if ('fee' in f) put('fee', 'delivery charge', clean(f.fee, 60) || null);
  if ('deliveryText' in f) put('delivery_text', 'delivery wording', clean(f.deliveryText, 120) || null);
  if ('contact' in f) { const c = clean(f.contact, 80); if (c.length < 2) errors.contact = 'Enter your name.'; else put('contact_name', 'contact name', c); }
  if ('phone' in f) put('phone', 'phone', clean(f.phone, 30) || null);
  let check = null;
  if ('feed' in f) {
    const feed = clean(f.feed, 500);
    if (!/^https:\/\/[^\s"'<>]+$/.test(feed) || !publicLink(feed)) errors.feed = 'Enter the link to your product file, starting https://';
    else if (feed !== s.feed_url) {
      const q = await quickCheck({ ...s, feed_url: feed }); check = q.check;
      if (q.check.verdict === 'bad') { const why = String(q.check.problems[0] || 'it has no items Vefra can show').replace(/[.\s]*$/, '.'); errors.feed = 'We couldn’t use that file: ' + why + ' Your current file stays in use.'; }
      else { put('feed_url', 'product file link', feed); sets.push('feed_type = ?', 'check_json = ?', 'checked = ?'); vals.push(q.type, JSON.stringify(q.check), ts); }
    }
  }
  if (Object.keys(errors).length) return djson({ ok: false, errors, error: 'Please check the questions marked in red.', check }, 400);
  if (!changes.length) return djson({ ok: true, changed: [] });
  await env.DB.prepare(`UPDATE direct_shops SET ${sets.join(', ')}, updated = ? WHERE id = ?`).bind(...vals, ts, s.id).run(); DIRECT = null;
  await log(changes);
  return djson({ ok: true, changed: changes.map(c => c[0]), check });
}

// The shop's clicks as a spreadsheet file (UK date and time, product, postcode area), for its own records or a statement.
// Opened with the shop's token, or by JP with the control key. Cells that a spreadsheet could read as a formula are made plain text.
async function directClicksCsv(env, url) {
  const id = String(url.searchParams.get('shop') || ''), t = String(url.searchParams.get('t') || ''), key = url.searchParams.get('key');
  let s; try { s = (await env.DB.prepare('SELECT id, token FROM direct_shops WHERE id = ?').bind(id).all()).results[0]; } catch {}
  const plain = (body, status) => new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
  if (!s || !((t && s.token === t) || (env.REPORT_KEY && key === env.REPORT_KEY))) return plain('This link isn’t right.', 404);
  const month = /^\d{4}-\d{2}$/.test(url.searchParams.get('month') || '') ? url.searchParams.get('month') : null;
  const rows = (await env.DB.prepare(`SELECT c.ts, c.product, c.area, p.name FROM direct_clicks c LEFT JOIN products p ON p.id = 'direct:' || c.shop || ':' || c.product
    WHERE c.shop = ?${month ? ' AND substr(c.ts, 1, 7) = ?' : ''} ORDER BY c.ts DESC LIMIT 20000`).bind(...(month ? [id, month] : [id])).all()).results || [];
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const uk = iso => { const p = Object.fromEntries(fmt.formatToParts(new Date(iso)).map(x => [x.type, x.value])); return [`${p.year}-${p.month}-${p.day}`, `${p.hour}:${p.minute}`]; };
  const cell = v => { let x = String(v ?? ''); if (/^[=+\-@\t\r]/.test(x)) x = "'" + x; return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; };
  const lines = ['Date (UK),Time (UK),Product ID,Product,Postcode area'].concat(rows.map(r => [...uk(r.ts), r.product, r.name || 'An item no longer listed', r.area].map(cell).join(',')));
  return new Response('\ufeff' + lines.join('\r\n') + '\r\n', { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="vefra-clicks-${id}${month ? '-' + month : ''}.csv"`,
    'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
}

// The link behind every Vefra Direct product: counts the click (once per person per item per half hour; bots not counted), then sends
// the shopper straight to the shop's own page, tagged so the shop sees Vefra in its own analytics. Only links on the shop's own site.
// Visits that aren't a person choosing a product: search and AI crawlers, link previews, scripts, test browsers, uptime checks.
// Shops may pay per click one day, so when in doubt a visit is not counted.
const NOT_A_SHOPPER = /bot|crawl|spider|slurp|preview|facebookexternalhit|curl|wget|python|headless|monitor|claude|anthropic|openai|gpt|perplexity|bytespider|semrush|ahrefs|httpclient|axios|node-fetch|undici|go-http|java\/|okhttp|postman|lighthouse|pingdom|uptime/i;
async function directGo(req, env, ctx, url, id) {
  const s = (await directShops(env)).get(id), u = url.searchParams.get('u') || '';
  if (!s) return Response.redirect(SITE + '/', 302);
  if (!/^https:\/\//.test(u) || !onSite(u, s.host)) return Response.redirect(s.site || SITE + '/', 302);
  const dest = new URL(u);
  if (!dest.searchParams.has('utm_source')) { dest.searchParams.set('utm_source', 'vefra'); dest.searchParams.set('utm_medium', 'referral'); dest.searchParams.set('utm_campaign', 'vefra-direct'); }
  const ua = req.headers.get('User-Agent') || '';
  if ((s.status === 'live' || s.status === 'test') && ua && !NOT_A_SHOPPER.test(ua) && req.headers.get('Purpose') !== 'prefetch' && req.headers.get('Sec-Purpose') !== 'prefetch') {
    const job = (async () => {
      try {
        const day = new Date().toISOString().slice(0, 10), ip = req.headers.get('CF-Connecting-IP') || '';
        const dig = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${env.REPORT_KEY || 'nolag'}|${day}|${ip}|${ua}|${u}`));
        const dkey = [...new Uint8Array(dig)].slice(0, 8).map(x => x.toString(16).padStart(2, '0')).join('');
        const dup = (await env.DB.prepare('SELECT 1 FROM direct_clicks WHERE dkey = ? AND ts > ?').bind(dkey, new Date(Date.now() - 30 * 60e3).toISOString()).all()).results.length;
        if (!dup) await env.DB.prepare('INSERT INTO direct_clicks (ts, shop, product, area, dkey) VALUES (?, ?, ?, ?, ?)')
          .bind(new Date().toISOString(), s.id, clean(url.searchParams.get('p'), 80) || null, outward(url.searchParams.get('a')) || null, dkey).run();
      } catch { /* never block the shopper */ }
    })();
    if (ctx && ctx.waitUntil) ctx.waitUntil(job); else await job;
  }
  return new Response(null, { status: 302, headers: { Location: dest.toString(), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer-when-downgrade' } });
}

// Monthly statement per shop: clicks in the month and what the agreed plan would come to. Drafts only: Vefra never charges anyone here.
async function statementFor(env, s, month) {
  const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM direct_clicks WHERE shop = ? AND substr(ts, 1, 7) = ?').bind(s.id, month).all()).results[0].n;
  const rate = Number(s.rate) || 0, plan = s.plan || 'free';
  const amount = plan === 'cpc' ? Math.round(n * rate * 100) / 100 : plan === 'subscription' ? rate : 0;
  const cl = n === 1 ? '1 click' : `${n} clicks`;
  const line = plan === 'free' ? `${cl} from Vefra. Free while Vefra launches: nothing to pay.`
    : plan === 'cpc' ? `${cl} from Vefra at £${rate.toFixed(2)} a click: £${amount.toFixed(2)}.`
    : plan === 'subscription' ? `Monthly listing: £${rate.toFixed(2)}. ${cl} from Vefra this month.`
    : `${cl} from Vefra. Commission of ${rate}% on sales, from your own sales report.`;
  return { shop: s.id, name: s.name, month, plan, rate, clicks: n, amount, draft: `Statement for ${s.name}, ${month}: ${line} (Draft: not sent, nothing charged.)` };
}
async function directAdminGet(env, url) {
  if (!env.REPORT_KEY || url.searchParams.get('key') !== env.REPORT_KEY) return djson({ locked: true, error: 'Needs your control key (type it once in HQ, Settings, on this device).' }, 401);
  let rows; try { rows = (await env.DB.prepare('SELECT * FROM direct_shops ORDER BY applied DESC').all()).results || []; } catch { return djson({ ready: false, error: 'The Vefra Direct tables are not set up yet.' }); }
  const month = /^\d{4}-\d{2}$/.test(url.searchParams.get('month') || '') ? url.searchParams.get('month') : new Date().toISOString().slice(0, 7);
  const shops = await Promise.all(rows.map(async s => ({ ...shopView(s), contact: s.contact_name, email: s.email, phone: s.phone, feedUrl: s.feed_url, feedType: s.feed_type, notes: s.notes,
    notShop: s.status === 'applied' ? notAShopSigns({ ...shopView(s), notes: s.notes }) : null,
    statsLink: `${SITE}/shop-stats.html?shop=${s.id}&t=${s.token}`, clicks30: (await env.DB.prepare('SELECT COUNT(*) AS n FROM direct_clicks WHERE shop = ? AND ts >= ?').bind(s.id, new Date(Date.now() - 30 * 864e5).toISOString()).all()).results[0].n,
    statement: ['live', 'paused', 'test', 'left'].includes(s.status) ? await statementFor(env, s, month) : null,
    changes: await (async () => { try { return (await env.DB.prepare('SELECT ts, field, old, new, who FROM direct_changes WHERE shop = ? ORDER BY id DESC LIMIT 6').bind(s.id).all()).results || []; } catch { return []; } })() })));
  const count = st => shops.filter(s => s.status === st).length;
  return djson({ ready: true, month, waiting: count('applied'), live: count('live'), paused: count('paused'), products: shops.filter(s => s.status === 'live').reduce((a, s) => a + (s.products || 0), 0),
    clicksMonth: shops.filter(s => s.statement).reduce((a, s) => a + s.statement.clicks, 0), shops });
}
async function directAdminPost(req, env) {
  const text = await req.text();
  if (text.length > 4000) return djson({ ok: false, error: 'Too long.' }, 413);
  let b; try { b = JSON.parse(text); } catch { return djson({ ok: false, error: 'Bad request.' }, 400); }
  if (!env.REPORT_KEY) return djson({ ok: false, error: 'Switched off until you save a control key (REPORT_KEY) in GitHub.' }, 403);
  if (b.key !== env.REPORT_KEY) return djson({ ok: false, error: 'That control key doesn’t match the REPORT_KEY saved in GitHub.' }, 403);
  const s = (await env.DB.prepare('SELECT * FROM direct_shops WHERE id = ?').bind(String(b.id || '')).all()).results[0];
  if (!s) return djson({ ok: false, error: 'No such shop.' }, 404);
  const ts = new Date().toISOString(), set = async (sql, ...v) => env.DB.prepare(`UPDATE direct_shops SET ${sql}, updated = ? WHERE id = ?`).bind(...v, ts, s.id).run();
  const note = async t => { try { await env.DB.prepare('INSERT INTO lab_log (ts, experiment, who, text) VALUES (?, NULL, ?, ?)').bind(ts, 'JP', 'Vefra Direct: ' + t).run(); } catch {} };
  const a = String(b.action || '');
  if (a === 'approve') { if (!['applied', 'paused', 'rejected'].includes(s.status)) return djson({ ok: false, error: 'Only an application or a paused shop can be approved.' }, 409);
    await set("status = 'live', approved = COALESCE(approved, ?), reason = NULL, paused_by = NULL", ts); DIRECT = null; await note(`approved ${s.name}. Its products load at the next product update (usually the same day).`); return djson({ ok: true, status: 'live' }); }
  if (a === 'pause') { if (s.status !== 'live') return djson({ ok: false, error: 'Only a live shop can be paused.' }, 409); await set("status = 'paused', paused_by = 'nolag'"); DIRECT = null; await note(`paused ${s.name}.`); return djson({ ok: true, status: 'paused' }); }
  if (a === 'reject') { const reason = clean(b.reason, 300); if (!reason) return djson({ ok: false, error: 'Write the reason; the shop will be told it.' }, 400);
    await set("status = 'rejected', reason = ?", reason); DIRECT = null; await note(`turned down ${s.name}: ${reason}`); return djson({ ok: true, status: 'rejected' }); }
  if (a === 'plan') { const plan = String(b.plan || ''), rate = Number(b.rate);
    if (!DIRECT_PLANS.includes(plan)) return djson({ ok: false, error: 'Choose a plan.' }, 400);
    if (plan !== 'free' && !(rate > 0 && rate <= (plan === 'commission' ? 50 : plan === 'cpc' ? 5 : 2000))) return djson({ ok: false, error: plan === 'cpc' ? 'Enter a price per click between £0.01 and £5.' : plan === 'commission' ? 'Enter a commission between 0.1% and 50%.' : 'Enter a monthly price.' }, 400);
    await set('plan = ?, rate = ?', plan, plan === 'free' ? null : rate); await note(`${s.name}: plan set to ${plan}${plan === 'free' ? '' : ' (' + rate + ')'}. Tell the shop at least 30 days before any charge starts.`); return djson({ ok: true, plan }); }
  if (a === 'recheck') { const q = await quickCheck(s); await set('check_json = ?, checked = ?, feed_type = ?', JSON.stringify(q.check), ts, q.type); return djson({ ok: true, check: q.check }); }
  if (a === 'note') { await set('notes = ?', clean(b.notes, 500) || null); return djson({ ok: true }); }
  return djson({ ok: false, error: 'Unknown action.' }, 400);
}
