// NoLag API — Cloudflare Worker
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
        const out = await env.AI.run('@cf/meta/llama-3.1-8b-instruct-fast', {
          messages: [{ role: 'system', content: ASK_PROMPT }, { role: 'user', content: user }],
          response_format: { type: 'json_schema', json_schema: ASK_SCHEMA }, max_tokens: 220, temperature: 0.2,
        });
        let r = out && out.response;
        if (typeof r === 'string') { try { r = JSON.parse(r); } catch { r = null; } }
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
        one("SELECT SUM(id NOT LIKE 'local:%') AS products, SUM(id LIKE 'local:%') AS local_products, MAX(updated) AS last_product FROM products"),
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
      const out = body => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': trace ? 'no-store' : 'public, max-age=300' } });
      const time = (k, p) => { const t = Date.now(); return p.then(v => { TR[k] = { ms: Date.now() - t, found: v.length }; return v; }, e => { TR[k] = { ms: Date.now() - t, found: 0, error: String((e && e.message) || e).slice(0, 120) }; return []; }); };
      const q = (url.searchParams.get('q') || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim().slice(0, 80);
      const words = q.split(/\s+/).filter(w => w.length > 1).slice(0, 6);
      if (!words.length) return out({ products: [] });
      // Shops write "PlayStation 5" where people type "ps5", so each word also matches what shops call it.
      const SYN = { ps5: ['playstation 5'], ps4: ['playstation 4'], airpod: ['airpods'], telly: ['tv', 'television'], tv: ['television'], tele: ['tv'], hoover: ['vacuum'], nappies: ['nappy'], nappy: ['nappies'], phone: ['smartphone', 'mobile'], mobile: ['phone'], headphones: ['earphones', 'earbuds'], earbuds: ['earphones', 'headphones'], laptop: ['notebook', 'macbook', 'chromebook'], hairdryer: ['hair dryer'], straighteners: ['straightener'], fridge: ['refrigerator'], specs: ['glasses'], charger: ['adapter', 'plug'] };
      const term = w => '(' + [`"${w}"*`, ...(SYN[w] || []).map(s => `"${s}"`)].join(' OR ') + ')';
      const find = match => env.DB.prepare('SELECT p.*, bm25(pfts, 10.0, 4.0, 1.0) AS score FROM pfts JOIN products p ON p.rid = pfts.rowid WHERE pfts MATCH ? ORDER BY score LIMIT 120').bind(match).all().then(r => r.results);
      const area = (url.searchParams.get('area') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').match(/^[A-Z]{1,2}\d[A-Z\d]?/)?.[0] || '';
      const livePromise = time('ebay', ebayLive(env, q, area)); // runs while the database is searched
      const abroadPromise = time('abroad', ebayAbroad(env, q, area)); // the same search with sellers in other countries
      const amazonPromise = time('amazon', amazonLive(env, q));
      const cjPromise = time('cj', cjLive(env, q));
      let rows = [], feedErr;
      const tf = Date.now();
      try {
        rows = await find(words.map(term).join(' AND '));
        // Wordy searches ("hdmi cable 2m"): if nothing has every word, accept products with most of them.
        if (!rows.length && words.length > 1) {
          const need = Math.ceil(words.length / 2);
          const has = (name, w) => [w, ...(SYN[w] || [])].some(s => name.includes(s));
          rows = (await find(words.map(term).join(' OR '))).filter(r => words.filter(w => has(r.name.toLowerCase(), w)).length >= need);
        }
      } catch { rows = []; feedErr = 'product tables not created yet'; } // tables not filled yet
      const isLocal = r => String(r.id).startsWith('local:');
      TR.feeds = { ms: Date.now() - tf, found: rows.filter(r => !isLocal(r)).length, error: feedErr };
      TR.local = { ms: TR.feeds.ms, found: rows.filter(isLocal).length };
      // Local shops' products: only where the shop delivers (postcode district or whole area), and only while its list is fresh.
      if (rows.some(r => String(r.id).startsWith('local:'))) {
        const shops = await localShops(env), now = Date.now();
        rows = rows.flatMap(r => {
          if (!String(r.id).startsWith('local:')) return [r];
          const s = shops.get(String(r.id).split(':')[1]);
          if (!s || !area || !coversArea(s.areas, area) || (s.list_ok && now - Date.parse(s.list_ok) > 3 * 864e5)) return [];
          const how = String(s.how || '').split(' '), collect = !how.some(h => ['own', 'courier', 'apps'].includes(h));
          const wait = daysUntilOpen(s.days); // 0 = open today
          const extra = { local: true, collect, shopId: s.id, phone: s.phone || '' };
          if (wait === 0) return [{ ...r, ...extra }];
          const day = new Date(Date.now() + wait * 864e5);
          return [{ ...r, ...extra, speed: wait === 1 ? 'tomorrow' : 'later', cutoff: null, arriveDate: wait > 1 ? londonDate(day) : null, arrive: 'Next day the shop is open' }];
        });
      }
      // Someone searching "ps5" wants the console, not a controller or a case: accessories go below the real thing.
      // An item is an accessory when it has an accessory word the person didn't type: for "phone charger" a "charger cable" goes down,
      // for "hdmi cable" the cables stay up.
      const ACC = /\b(case|cases|cover|covers|cable|cables|lead|leads|charger|chargers|charging|controller|strap|protector|skin|stand|mount|adapter|replacement|refill|sleeve|holder|bag|grip|dock|tips|decal|sticker|compatible)\b/g;
      const isAcc = name => (name.match(ACC) || []).some(w => !words.some(q => q === w || q + 's' === w || q === w + 's'));
      const seen = new Set(), groups = { today: [], tomorrow: [], unknown: [], later: [] };
      // Live Amazon and eBay items: keep only ones that really are the thing searched for, at most 4 per source in each arrival group.
      const has = (name, w) => [w, ...(SYN[w] || [])].some(s => name.includes(s));
      // eBay titles must have every word; Amazon's own search is sharper, so its titles need only half of them ("phone charger usb" → "Anker USB C Charger").
      const half = Math.ceil(words.length / 2);
      const tag = (src, list) => list.map(p => ({ ...p, src }));
      const live = [...[...tag('amazon', await amazonPromise), ...tag('cj', await cjPromise)].filter(p => words.filter(w => has(p.name.toLowerCase(), w)).length >= half),
        ...tag('ebay', await livePromise).filter(p => words.every(w => has(p.name.toLowerCase(), w)))];
      live.forEach(p => { TR[p.src].matched = (TR[p.src].matched || 0) + 1; });
      if (trace) live.forEach(p => { const t = TR[p.src], d = p.arriveDate || 'no estimate'; t.byDay = t.byDay || {}; t.byDay[d] = (t.byDay[d] || 0) + 1; }); // when matching items would arrive
      const liveCount = {};
      rows.map(r => ({ ...r, acc: isAcc(r.name.toLowerCase()) ? 1 : 0 }))
        .sort((a, b) => a.acc - b.acc || a.score - b.score || a.price - b.price)
        .forEach(r => {
          const key = r.shop + '|' + r.name.toLowerCase();
          const g = groups[r.speed] || groups.unknown;
          if (seen.has(key) || g.length >= (r.local ? 12 : 8)) return; // local shops keep a place even when big shops fill the group
          seen.add(key);
          g.push({ src: r.local ? 'local' : 'feeds', shop: r.shop, name: r.name, brand: r.brand, price: r.price, was: r.was, img: r.img, url: r.url, stock: r.stock, speed: r.speed in groups ? r.speed : 'unknown', cutoff: r.cutoff, arrive: r.arrive, fee: r.dfee, accessory: !!r.acc, updated: r.updated,
            ...(r.local ? { local: true, collect: r.collect, shopId: r.shopId, phone: r.phone, arriveDate: r.arriveDate || undefined } : {}) });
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
      if (abroadAll.length) logGap(env, ctx, q, uk, abroad, abroadAll.length);
      TR.abroad.matched = abroadAll.length;
      const products = [...uk, ...abroad.items.map(p => ({ ...p, src: 'abroad' }))];
      if (!trace) return out({ products: products.map(({ src, ...p }) => p) });
      const kept = {}; products.forEach(p => { kept[p.src] = (kept[p.src] || 0) + 1; });
      const sources = SOURCES.map(([id, name, kind]) => ({ id, name, kind, on: sourceOn(env, id), ...TR[id], kept: kept[id] || 0 }));
      return out({ products, trace: { q, words, area, ms: Date.now() - T0, sources,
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

    // ---------- source finder: which shops NoLag could connect, and the permitted route for each (private, like /suppliers) ----------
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
        return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="nolag-events-${days}d.csv"` } });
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

    return new Response('NoLag API is running.', { headers: { ...cors, 'Content-Type': 'text/plain' } });
  },
};
export default {
  fetch: (req, env, ctx) => app.fetch(req, env, ctx),
  // Every 30 minutes (wrangler.toml): check every part, fix what can be fixed safely, log the rest.
  scheduled: (event, env, ctx) => ctx.waitUntil(watchdog(env, ctx, app)),
};

// ---------- watchdog ----------
// Each check answers: is this part working right now? ok / warn (working but needs attention) / fail (broken) / info (just a number).
// Safe automatic fixes: get a fresh eBay sign-in, clear saved results, fetch the shop rules again, retry. Anything else is logged as a
// problem; the daily care check (Claude) investigates, fixes code with tests, and asks before building anything new.
const SITE = 'https://www.jpfsystems.co';
const LANGS = ['ar', 'de', 'es', 'fr', 'hi', 'it', 'ja', 'pl', 'pt', 'yue', 'zh'];
const CHECK_LABELS = { database: 'Database', registry: 'Shop rules file', ebay: 'eBay UK (live products)', abroad: 'eBay sellers abroad',
  search: 'Search, end to end', ai: 'Search assistant (AI)', website: 'Website', languages: 'Translations', pages: 'Engine view and NoLag HQ',
  feeds: 'Nightly shop feeds', activity: 'Visitors (last 24 hours)', suppliers: 'Overseas supplier research (private)', deep: 'Nightly deep test' };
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
      const today = londonNow().date, due = reg.services.filter(x => x.nextCheck && x.nextCheck <= today).map(x => x.retailer + ' ' + x.service);
      return due.length ? { status: 'warn', detail: `${due.length} shop rule(s) due for re-checking: ${due.join(', ')}`, fixed } : { status: 'ok', detail: `${reg.services.length} services, updated ${reg.updated}`, fixed };
    }),
    timed('ebay', async () => {
      if (!ebayOn) return { status: 'warn', detail: 'Not connected: eBay keys missing' };
      const once = async () => { LIVE_CACHE.delete(canary + '|SE1'); return ebayLive(env, canary, 'SE1').catch(() => []); };
      let list = await once(), fixed;
      if (!list.length) { EBAY_TOKEN = null; EBAY_EXP = 0; LIVE_CACHE.clear(); list = await once(); if (list.length) fixed = 'Got a fresh eBay sign-in and cleared saved results'; }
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
      if (ebayOn && !(j.products || []).length) { LIVE_CACHE.clear(); j = await go(); if ((j.products || []).length) fixed = 'Cleared saved results and searched again'; }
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
      const fine = t.includes('NoLag') && t.includes('nolag-api');
      return fine ? { status: 'ok', detail: `Home page loads (${Math.round(t.length / 1024)} KB)` } : { status: 'fail', detail: 'Home page loads but looks wrong (NoLag or the engine address missing)' };
    }),
    timed('languages', async () => {
      const lang = LANGS[slot % LANGS.length], r = await fetch(`${SITE}/i18n/${lang}.json`);
      if (!r.ok) return { status: 'fail', detail: `${lang} translations answered ${r.status}` };
      const j = await r.json(), x = Object.keys(j.x || {}).length;
      return x > 400 ? { status: 'ok', detail: `${lang}: ${x} phrases` } : { status: 'warn', detail: `${lang}: only ${x} phrases` };
    }),
    timed('pages', async () => {
      const [a, b] = await Promise.all([fetch(SITE + '/engine.html'), fetch(SITE + '/hq.html')]);
      const bad = [[a, 'engine view'], [b, 'NoLag HQ']].filter(([r]) => !r.ok).map(([r, n]) => `${n} (${r.status})`);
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
async function lastRunTime(env) {
  try { return ((await env.DB.prepare("SELECT MAX(ts) AS t FROM checks WHERE name != 'deep'").all()).results[0] || {}).t || null; } catch { return null; }
}
async function watchdog(env, ctx, app) {
  const checks = await runChecks(env, ctx, app), ts = new Date().toISOString(), run = ts.slice(0, 16);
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
    all('SELECT c.* FROM checks c JOIN (SELECT name, MAX(ts) AS t FROM checks GROUP BY name) m ON c.name = m.name AND c.ts = m.t'),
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
  if (s.kind === 'next_day' && s.noDeliveryOnBankHolidays && holidays.includes(londonNow(now.d.getTime() + 864e5).date))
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
  ['feeds', 'Shop product feeds (Awin)', 'database', 'Awin publisher approval and shops accepting NoLag, then the AWIN_FEED_LIST_URL secret in GitHub. Loads every night at about 3am.'],
  ['local', 'Local shops’ product lists', 'database', 'A shop in local-shops.json with a product list (sheet, Shopify or WooCommerce). Reloads every 2 hours, 7am to 9pm.'],
  ['ebay', 'eBay UK', 'live', 'eBay developer account approval, then EBAY_CLIENT_ID and EBAY_CLIENT_SECRET in GitHub secrets.'],
  ['amazon', 'Amazon Prime', 'live', '10 Amazon sales in 30 days through jpfsystems-21 links, then Creators API keys (AMAZON_CREDENTIAL_ID, AMAZON_CREDENTIAL_SECRET, AMAZON_PARTNER_TAG).'],
  ['cj', 'Argos and other CJ shops', 'live', 'A CJ account with Argos approval, then CJ_TOKEN, CJ_COMPANY_ID and CJ_WEBSITE_ID.'],
  ['abroad', 'eBay sellers abroad', 'live', 'The same eBay keys as eBay UK.'],
];
function sourceOn(env, id) {
  if (id === 'ebay' || id === 'abroad') return !!(env.EBAY_CLIENT_ID && env.EBAY_CLIENT_SECRET);
  if (id === 'amazon') return !!(env.AMAZON_CREDENTIAL_ID && env.AMAZON_CREDENTIAL_SECRET && env.AMAZON_PARTNER_TAG);
  if (id === 'cj') return !!(env.CJ_TOKEN && env.CJ_COMPANY_ID && env.CJ_WEBSITE_ID);
  return true; // the database is always searched; /status says whether it holds anything
}

// ---------- live listings from eBay's free Browse API ----------
// Items people can pay for straight away, with the seller's own delivery estimate to the searcher's area.
// Switched on by three Worker secrets: EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, and optionally EPN_CAMPAIGN_ID (eBay Partner Network, for commission).
let EBAY_TOKEN = null, EBAY_EXP = 0;
const LIVE_CACHE = new Map(); // 15-minute memory per search, to stay well inside 5,000 calls a day
async function ebayToken(env) {
  if (EBAY_TOKEN && Date.now() < EBAY_EXP) return EBAY_TOKEN;
  const r = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + btoa(env.EBAY_CLIENT_ID + ':' + env.EBAY_CLIENT_SECRET) },
    body: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope'),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('eBay sign-in failed');
  EBAY_TOKEN = j.access_token; EBAY_EXP = Date.now() + (j.expires_in - 120) * 1000;
  return EBAY_TOKEN;
}
const londonDate = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d); // 2026-11-25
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
  const j = await r.json(), today = londonDate(new Date()), tomorrow = londonDate(new Date(Date.now() + 864e5));
  const v = (j.itemSummaries || []).map(it => {
    const opts = (it.shippingOptions || []).filter(o => o.maxEstimatedDeliveryDate).sort((a, b) => a.maxEstimatedDeliveryDate.localeCompare(b.maxEstimatedDeliveryDate));
    const so = opts[0] || (it.shippingOptions || [])[0] || {};
    const maxD = so.maxEstimatedDeliveryDate ? new Date(so.maxEstimatedDeliveryDate) : null, max = maxD ? londonDate(maxD) : null;
    const speed = !max ? 'unknown' : max <= today ? 'today' : max <= tomorrow ? 'tomorrow' : 'later';
    const cost = so.shippingCost ? Number(so.shippingCost.value) : null;
    return {
      shop: 'eBay', seller: it.seller?.username || '', name: String(it.title || '').slice(0, 200), price: Number(it.price?.value),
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
async function ebayAbroad(env, q, area) {
  if (!env.EBAY_CLIENT_ID || !env.EBAY_CLIENT_SECRET || !q) return [];
  const key = 'abroad|' + q + '|' + area, hit = LIVE_CACHE.get(key);
  if (hit && Date.now() - hit.t < 15 * 60 * 1000) return hit.v;
  const token = await ebayToken(env);
  // On eBay UK the location filter only offers WORLDWIDE, Europe or the EU, so UK sellers are taken out below.
  const filter = 'buyingOptions:{FIXED_PRICE},conditions:{NEW},deliveryCountry:GB,itemLocationRegion:WORLDWIDE';
  const ctx = 'contextualLocation=' + encodeURIComponent('country=GB,zip=' + (area || 'SE1')) + (env.EPN_CAMPAIGN_ID ? ',affiliateCampaignId=' + env.EPN_CAMPAIGN_ID : '');
  const r = await fetch('https://api.ebay.com/buy/browse/v1/item_summary/search?limit=50&q=' + encodeURIComponent(q) + '&filter=' + encodeURIComponent(filter), {
    headers: { Authorization: 'Bearer ' + token, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB', 'X-EBAY-C-ENDUSERCTX': ctx },
  });
  if (!r.ok) return [];
  const j = await r.json(), today = londonDate(new Date()), tomorrow = londonDate(new Date(Date.now() + 864e5));
  const v = (j.itemSummaries || []).map(it => {
    const from = String(it.itemLocation?.country || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(from) || from === 'GB' || (it.price?.currency && it.price.currency !== 'GBP')) return null;
    // Cheapest postage the seller offers to this postcode; without a postage price we can't say what it costs all-in, so it's left out.
    const so = (it.shippingOptions || []).filter(o => o.shippingCost).sort((a, b) => Number(a.shippingCost.value) - Number(b.shippingCost.value))[0];
    if (!so) return null;
    const price = Number(it.price?.value), ship = Number(so.shippingCost.value);
    const maxD = so.maxEstimatedDeliveryDate ? new Date(so.maxEstimatedDeliveryDate) : null, max = maxD ? londonDate(maxD) : null;
    const imp = importCost('GB', price, ship, from);
    return {
      shop: 'eBay', seller: it.seller?.username || '', name: String(it.title || '').slice(0, 200), price,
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
  const f = String(p.fee || ''); if (/free/i.test(f)) return p.price;
  const m = f.match(/£\s*(\d+(?:\.\d+)?)/);
  return p.price + (m ? parseFloat(m[1]) : 3.99);
}
// Keep overseas items that cost less all-in than the cheapest UK option (or everything, cheapest first, when no UK shop has it).
// When eBay's catalogue says it's the very same product as a UK listing (same epid), say exactly how much less it is.
function pickAbroad(list, uk, acc) {
  if (!list.length) return { items: [], cheapest: null };
  let c = list.map(p => ({ ...p, accessory: !!(acc && acc(p.name.toLowerCase())) }));
  if (c.some(p => !p.accessory)) c = c.filter(p => !p.accessory);
  c.sort((a, b) => a.total - b.total);
  const ukReal = uk.filter(p => !p.accessory), ukMin = ukReal.length ? Math.min(...ukReal.map(ukTotal)) : null;
  const same = new Map();
  uk.forEach(p => { if (p.epid) { const t = ukTotal(p); if (!same.has(p.epid) || t < same.get(p.epid)) same.set(p.epid, t); } });
  const items = c.map(p => { const s = p.epid != null ? same.get(p.epid) : undefined; return { ...p, save: s != null && s - p.total >= 1 ? r2(s - p.total) : undefined }; })
    .filter(p => ukMin == null || p.total < ukMin || p.save)
    .slice(0, 6)
    .map(({ total, ...p }) => ({ ...p, onlyAbroad: ukMin == null ? true : undefined }));
  return { items, cheapest: c[0] };
}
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
function daysUntilOpen(days) { // days: "1,2,3,4,5,6" (0 = Sunday). Empty means open every day.
  if (!days) return 0;
  const open = String(days).split(',').map(Number), wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const today = wd.indexOf(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short' }).format(new Date()));
  for (let k = 0; k < 7; k++) if (open.includes((today + k) % 7)) return k;
  return 0;
}

// ---------- live products from CJ shops, e.g. Argos (CJ Product Search API) ----------
// Products from every CJ shop that has accepted NoLag, with CJ's tracked link (for commission).
// Switched on by three Worker secrets: CJ_TOKEN (a CJ personal access token), CJ_COMPANY_ID (your CJ account ID)
// and CJ_WEBSITE_ID (your website's ID in CJ, for the tracked links). Optional: CJ_ADVERTISER_IDS, comma-separated, to limit to some shops.
// CJ product files don't say how fast a shop delivers, so we add the delivery facts we have checked for each shop.
const SHOP_FACTS = [
  { match: 'argos', name: 'Argos', speed: 'today', cutoff: 17, arrive: 'by 10pm', fee: '£5.95 to £7.95 delivery' },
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
// Switched on by three Worker secrets: AMAZON_CREDENTIAL_ID, AMAZON_CREDENTIAL_SECRET and AMAZON_PARTNER_TAG (your tag, e.g. nolag-21).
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
  const token = await amazonToken(env);
  const r = await fetch(env.AMAZON_API_URL || 'https://creatorsapi.amazon/catalog/v1/searchItems', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'x-marketplace': 'www.amazon.co.uk' },
    body: JSON.stringify({ partnerTag: env.AMAZON_PARTNER_TAG, marketplace: 'www.amazon.co.uk', keywords: q, itemCount: 10, condition: 'New',
      availability: 'Available', deliveryFlags: ['Prime'], resources: AMZ_RESOURCES }),
  });
  if (r.status === 401) { AMZ_TOKEN = null; return []; }
  if (!r.ok) return [];
  const j = await r.json();
  const v = (j.searchResult?.items || []).map(it => {
    const ls = it.offersV2?.listings || [], l = ls.find(x => x.isBuyBoxWinner) || ls[0];
    if (!l || l.condition?.value && l.condition.value !== 'New') return null;
    const price = Number(l.price?.money?.amount), basis = l.price?.savingBasis;
    const was = basis && /WAS_PRICE|LOWEST_PRICE_STRIKETHROUGH/.test(basis.savingBasisType || '') ? Number(basis.money?.amount) : null;
    const type = l.availability?.type || '';
    const slow = /LEADTIME|AVAILABLE_DATE|PREORDER/.test(type);
    if (/OUT_OF_STOCK|UNAVAILABLE/.test(type) || slow) return null; // NoLag is about getting it soon: skip back-orders and pre-orders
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
  return v;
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

// ---------- source finder (table shop_routes, filled by the "NoLag source finder" research task) ----------
// The stage before the sources: for every shop worth having, which permitted route could bring its products into NoLag
// (an affiliate network, an official API, the shop's own product file, or just a link to its own search), and whether NoLag
// already has the code for that route. One network approval can unlock many shops, so routes are also counted per network.
const ROUTES = {
  ebay: { name: 'eBay Browse API', kind: 'api', built: true, live: env => sourceOn(env, 'ebay') },
  amazon: { name: 'Amazon Creators API', kind: 'api', built: true, live: env => sourceOn(env, 'amazon'), needs: '10 Amazon sales in 30 days through your links, then the Creators API keys' },
  awin: { name: 'Awin', kind: 'network', built: true, live: () => false, needs: 'Awin publisher approval, then the shop accepting NoLag; its feed then loads every night' },
  cj: { name: 'CJ', kind: 'network', built: true, live: env => sourceOn(env, 'cj'), needs: 'The shop accepting NoLag on CJ, then the CJ keys' },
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
      hidden: !!r.hidden, shown: shownToShoppers(r) };
  }).sort((a, b) => ['live', 'ready', 'route', 'found'].indexOf(a.stage) - ['live', 'ready', 'route', 'found'].indexOf(b.stage) || a.name.localeCompare(b.name));
  // Per network or API: how many shops one approval would unlock, fastest delivery first.
  const by = {};
  shops.forEach(s => s.routes.filter(x => x.kind !== 'link').forEach(x => {
    const n = by[x.via] || (by[x.via] = { via: x.via, name: x.name, kind: x.kind, built: x.built, live: false, needs: x.needs, shops: [], nextDay: 0 });
    n.shops.push(s.name); if (s.delivery === 'same_day' || s.delivery === 'next_day') n.nextDay++; if (x.live) n.live = true;
  }));
  const networks = Object.values(by).sort((a, b) => Number(a.live) - Number(b.live) || b.nextDay - a.nextDay || b.shops.length - a.shops.length);
  const count = st => shops.filter(s => s.stage === st).length;
  return { ready: true, note: 'Private: the shops NoLag could connect and how. Filled by the source finder research task.', total: shops.length,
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
