// Overseas supplier database: private (engine view only), matched by what a search is about, routes to the UK first, searches translated.
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
const { default: worker } = await import('../../worker.js?suppliers=' + Date.now());
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const db = new DatabaseSync(':memory:');
readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(s => s.trim()).filter(Boolean).forEach(s => db.exec(s));
const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); }, _run() { return st.run(...a); } }; }, async batch(l) { return l.map(s => s._run()); } };
let aiCalls = 0, models = [];
const AI = { run: async (m, o) => { aiCalls++; models.push(m); if (m.includes('70b') && o.messages[1].content.includes('Simplified')) throw new Error('model busy'); if (o.messages[1].content.includes('Korean') && o.messages[1].content.includes('blank')) return { response: ',' }; const u = o.messages[1].content; return { response: u.includes('Japanese') ? '一蘭 ラーメン' : u.includes('Korean') ? '라면' : u.includes('Simplified') ? '拉面' : '拉麵' }; } };
const env = { DB: D1, AI };
const get = async (path, e = env) => { const r = await worker.fetch(new Request('https://api.test' + path), e, { waitUntil() {} }); return { status: r.status, j: await r.json() }; };
const now = new Date().toISOString(), old = new Date(Date.now() - 40 * 864e5).toISOString();
const add = (o) => db.prepare(`INSERT INTO suppliers (id, name, name_local, market, kind, website, sells, uk_route, uk_note, via, days, uk_cards, lang, search_url, api, sources, status, checked, added, updated)
  VALUES (:id, :name, :name_local, :market, :kind, :website, :sells, :uk_route, :uk_note, :via, :days, :uk_cards, :lang, :search_url, :api, :sources, :status, :checked, :added, :updated)`)
  .run({ name_local: null, uk_note: '', via: '', days: '', uk_cards: 'unknown', api: 'none', sources: '[]', checked: now, added: now, updated: now, website: 'https://example.com', search_url: '', ...o });

// 0) Before any supplier is added: an empty report, not an error
let r = await get('/suppliers');
ok(r.status === 200 && r.j.total === 0 && r.j.markets.length === 5 && r.j.live === false, 'empty database: 5 markets listed, nothing live');

add({ id: 'donki', name: 'Don Quijote', name_local: 'ドン・キホーテ', market: 'JP', kind: 'retailer', sells: 'food,beauty,home,toys', uk_route: 'proxy', via: 'buyee', lang: 'ja', search_url: 'https://donki.example/search?q={q}', status: 'verified', sources: '["https://mpglobal.donki.com/static/guide_en.html","javascript:alert(1)"]' });
add({ id: 'rakuten', name: 'Rakuten Ichiba', market: 'JP', kind: 'marketplace', sells: 'everything', uk_route: 'direct', uk_note: 'Some shops ship abroad', lang: 'ja', search_url: 'https://rakuten.example/search/{q}', status: 'verified' });
add({ id: 'hktvmall', name: 'HKTVmall', market: 'HK', kind: 'marketplace', sells: 'everything', uk_route: 'none', lang: 'zh-Hant', search_url: 'https://hktv.example/search?q={q}', status: 'candidate' });
add({ id: 'oliveyoung', name: 'Olive Young Global', market: 'KR', kind: 'retailer', sells: 'beauty,health', uk_route: 'unknown', lang: 'ko', status: 'candidate', search_url: 'javascript:alert({q})' });
add({ id: 'taobao', name: 'Taobao', market: 'CN', kind: 'marketplace', sells: 'everything', uk_route: 'proxy', via: 'superbuy', lang: 'zh-Hans', search_url: 'https://taobao.example/search?q={q}', status: 'verified', checked: old });
add({ id: 'buyee', name: 'Buyee', market: 'JP', kind: 'proxy', sells: 'everything', uk_route: 'direct', lang: 'en', status: 'verified' });
add({ id: 'gone', name: 'Closed shop', market: 'TW', kind: 'retailer', sells: 'everything', uk_route: 'direct', status: 'closed' });
db.prepare("INSERT INTO supplier_changes (ts, supplier, field, old, new, source) VALUES (?, 'donki', 'uk_route', 'unknown', 'proxy', 'https://mpglobal.donki.com/static/guide_en.html')").run(now);

// 1) Coverage by market
r = await get('/suppliers');
const jp = r.j.markets.find(m => m.code === 'JP'), cn = r.j.markets.find(m => m.code === 'CN'), tw = r.j.markets.find(m => m.code === 'TW');
ok(r.j.total === 6 && jp.suppliers === 3 && jp.verified === 3 && jp.directToUK === 2, 'coverage counts per market (closed suppliers left out)');
ok(cn.needsRecheck === 1 && tw.suppliers === 0, 'facts older than 30 days are flagged for re-checking');
ok(r.j.changes.length === 1 && r.j.changes[0].new === 'proxy', 'recent changes are listed with their source');
ok(!r.j.matches, 'no search: no matches computed');

// 2) A food search: food sellers and everything-marketplaces match; beauty-only shops and proxies do not
r = await get('/suppliers?q=ichiran%20ramen');
const ids = r.j.matches.map(m => m.id);
ok(r.j.query.categories.includes('food'), '"ichiran ramen" is recognised as food');
ok(ids.includes('donki') && ids.includes('rakuten') && ids.includes('taobao') && ids.includes('hktvmall'), 'food seller and marketplaces match');
ok(!ids.includes('oliveyoung') && !ids.includes('buyee') && !ids.includes('gone'), 'beauty-only shop, proxy services and closed shops do not');
ok(ids.indexOf('rakuten') < ids.indexOf('donki') && ids.indexOf('donki') < ids.indexOf('hktvmall'), 'ships to the UK directly first, then via a service, then not at all');
const dk = r.j.matches.find(m => m.id === 'donki');
ok(dk.searchedFor === '一蘭 ラーメン' && dk.searchLink === 'https://donki.example/search?q=' + encodeURIComponent('一蘭 ラーメン'), 'Japanese suppliers get the search in Japanese, inside their own search link');
ok(dk.via[0] === 'Buyee' && dk.sources.length === 1, 'route service named; only https sources passed on');
ok(r.j.matches.find(m => m.id === 'taobao').searchedFor === '拉面' && r.j.matches.find(m => m.id === 'hktvmall').searchedFor === '拉麵', 'mainland China gets Simplified, Hong Kong Traditional Chinese');

ok(models.includes('@cf/meta/llama-3.3-70b-instruct-fp8-fast') && models.includes('@cf/meta/llama-3.1-8b-instruct-fast'), 'translations use the larger model, falling back to the small one if it fails');

// 3) Translations are remembered; unsafe search templates are never used
const before = aiCalls; await get('/suppliers?q=ichiran%20ramen');
ok(aiCalls === before, 'the same search is not translated twice');
r = await get('/suppliers?q=sunscreen%20spf50');
const oy = r.j.matches.find(m => m.id === 'oliveyoung');
ok(oy && oy.searchLink === 'https://example.com', 'a non-https search template falls back to the website');
ok(r.j.query.categories.includes('beauty') && r.j.matches.find(m => m.id === 'donki'), 'sunscreen is beauty, so Donki (which sells beauty) matches');

r = await get('/suppliers?q=blank%20sunscreen');
ok(r.j.query.translations.ko === 'blank sunscreen', 'a translation with no letters in it (just a comma) falls back to the original words');

// 4) Private once a control key exists
let rr = await get('/suppliers', { ...env, REPORT_KEY: 'k3y' });
ok(rr.status === 401 && rr.j.locked, 'locked without the control key once REPORT_KEY is set');
rr = await get('/suppliers?key=k3y', { ...env, REPORT_KEY: 'k3y' });
ok(rr.status === 200 && rr.j.total === 6, 'opens with the control key');

// 5) The public search is untouched
const s = await (await worker.fetch(new Request('https://api.test/search?q=ichiran%20ramen&area=SE1'), { DB: D1 }, { waitUntil() {} })).json();
ok(!JSON.stringify(s).includes('Don Quijote'), 'the public search never includes the private suppliers');

// 6) No tables yet: a clear message instead of an error
const bare = { prepare() { return { bind() { return this; }, async all() { throw new Error('no such table: suppliers'); } }; } };
rr = await get('/suppliers', { DB: bare });
ok(rr.status === 200 && /not set up/.test(rr.j.error), 'missing tables give a plain message');

// 7) HQ edits: only with the control key, checked, and logged
const post = async (body, e) => { const r = await worker.fetch(new Request('https://api.test/admin/suppliers', { method: 'POST', body: JSON.stringify(body) }), e, { waitUntil() {} }); return { status: r.status, j: await r.json() }; };
const keyed = { ...env, REPORT_KEY: 'k3y' };
let pr = await post({ key: 'x', action: 'save', supplier: { id: 'donki', days: '7-14' } }, env);
ok(pr.status === 403 && /switched off/.test(pr.j.error), 'edits are switched off until a control key exists');
pr = await post({ key: 'wrong', action: 'save', supplier: { id: 'donki', days: '7-14' } }, keyed);
ok(pr.status === 403, 'a wrong key cannot edit');
pr = await post({ key: 'k3y', action: 'save', supplier: { id: 'donki', uk_route: 'teleport', website: 'http://x.com' } }, keyed);
ok(pr.status === 400 && /must be one of/.test(pr.j.error) && /https/.test(pr.j.error), 'bad values are refused with a plain reason');
pr = await post({ key: 'k3y', action: 'save', supplier: { id: 'donki', days: '7-14', uk_route: 'none', via: 'buyee' }, source: 'https://buyee.jp/help' }, keyed);
ok(pr.j.ok && pr.j.changed.sort().join() === 'days,sources,uk_route', 'an edit saves only what changed (via was already buyee), plus the new source');
const row = db.prepare("SELECT * FROM suppliers WHERE id = 'donki'").get();
ok(row.days === '7-14' && JSON.parse(row.sources).includes('https://buyee.jp/help'), 'the new source is kept with the supplier');
ok(db.prepare("SELECT COUNT(*) AS n FROM supplier_changes WHERE supplier = 'donki' AND source = 'https://buyee.jp/help'").get().n === 2, 'each changed field is logged with its source');
pr = await post({ key: 'k3y', action: 'save', supplier: { id: 'oliveyoung', status: 'verified' } }, keyed);
ok(!pr.j.ok && /proves it/.test(pr.j.error), 'marking checked needs a source');
pr = await post({ key: 'k3y', action: 'add', supplier: { id: 'musinsa', name: 'Musinsa', market: 'KR', kind: 'retailer', sells: 'fashion', lang: 'ko' } }, keyed);
ok(pr.j.ok && db.prepare("SELECT status FROM suppliers WHERE id = 'musinsa'").get().status === 'candidate', 'a new supplier is added as not checked yet');
pr = await post({ key: 'k3y', action: 'add', supplier: { id: 'musinsa', name: 'Again', market: 'KR' } }, keyed);
ok(!pr.j.ok && /already exists/.test(pr.j.error), 'the same id cannot be added twice');
pr = await post({ key: 'k3y', action: 'save', supplier: { id: 'musinsa', name: '<script>x</script>Musinsa' } }, keyed);
ok(db.prepare("SELECT name FROM suppliers WHERE id = 'musinsa'").get().name === 'scriptx/scriptMusinsa', 'angle brackets are stripped from text');
rr = await get('/suppliers?all=1&key=k3y', keyed);
ok(rr.j.list && rr.j.list.length === 8 && rr.j.list[0].market <= rr.j.list[rr.j.list.length - 1].market, 'HQ gets the full supplier list, sorted by market');
pr = await post({ key: 'k3y', action: 'save', supplier: { id: 'donki', sells: 'toys,home,food,beauty' } }, keyed);
ok(pr.j.ok && pr.j.changed.length === 0, 'ticking the same categories in a different order is not a change');
