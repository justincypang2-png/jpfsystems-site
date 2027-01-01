// HQ and the pitch page must stay cheap to open (1 Jan 2027): opening HQ read the 191,730-row products table three times, it
// refreshed every minute, and Cloudflare's free plan stops every query, search included, after 5 million rows a day.
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
let passed = 0, failed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error('FAIL', m); process.exitCode = 1; } };
const read = f => readFileSync(new URL('../../../' + f, import.meta.url), 'utf8');
const db = new DatabaseSync(':memory:');
read('api/schema.sql').split(';').map(s => s.trim()).filter(Boolean).forEach(s => db.exec(s));
const seen = [];
const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; },
  async all() { seen.push(sql); return { results: st.all(...a) }; }, async run() { seen.push(sql); return st.run(...a); } }; } };
globalThis.fetch = async u => String(u).includes('registry.json') ? new Response(JSON.stringify({ updated: 'x', services: [] })) : new Response('{}', { status: 404 });
const { default: worker } = await import('../../worker.js');
const P = await import('../pulse.mjs');
const get = async (path, env = {}) => (await worker.fetch(new Request('https://api.test' + path), { DB: D1, ...env }, { waitUntil() {} })).json();
const counts = () => seen.filter(s => /FROM (products|tracked_products|tracked_prices)\b/.test(s)).length;

const now = Date.now(), iso = t => new Date(t).toISOString();
const ins = db.prepare('INSERT INTO products (rid, id, shop, name, price, updated) VALUES (?, ?, ?, ?, ?, ?)');
[['aw:1', 'Coes'], ['aw:2', 'Coes'], ['aw:3', 'IT-Supplies (UK)'], ['local:x:1', 'Corner Shop'], ['direct:nolag-test:1', 'Vefra test shop'], ['direct:gadget:1', 'Gadget Hub']]
  .forEach(([id, shop], i) => ins.run(i + 1, id, shop, 'Kettle', 10, iso(now)));
db.prepare('INSERT INTO shops (name, products, updated) VALUES (?, ?, ?)').run('Coes', 2, iso(now - 5 * 3600e3));
db.prepare("INSERT INTO direct_shops (id, name, status, feed_ok) VALUES ('nolag-test', 'Vefra test shop', 'test', ?)").run(iso(now - 2 * 3600e3));

// The first reader counts and saves; nobody counts again
P.forgetCatalogue(); seen.length = 0;
let st = await get('/status');
ok(st.catalogue.products === 4 && st.catalogue.localProducts === 1, 'the count leaves out the hidden test shop and keeps local shops apart (' + JSON.stringify(st.catalogue) + ')');
ok(counts() === 1, 'with nothing saved yet, one reader counts once');
ok(JSON.parse(db.prepare("SELECT v FROM lab_cache WHERE k = 'hq|catalogue'").get().v).products === 4, 'and saves the answer for everyone else');
P.forgetCatalogue(); seen.length = 0;
st = await get('/status'); let m = await get('/modules');
ok(st.catalogue.products === 4 && counts() === 0, 'after that, opening HQ never reads a big table');
const feeds = m.modules.find(x => x.id === 'feeds');
ok(/^4 products live from 3 signed-up shops$/.test(feeds.made), 'What’s running shows the saved count (' + feeds.made + ')');
ok(feeds.status === 'ok' && feeds.ageMin >= 119 && feeds.ageMin <= 121, 'product feeds: the last run is when a shop file was last read, not when a product last changed (' + feeds.status + ', ' + feeds.ageMin + ' min)');

// Over a day old: counted again. Saves refused: the old number still shows.
const row = () => JSON.parse(db.prepare("SELECT v FROM lab_cache WHERE k = 'hq|catalogue'").get().v);
const age = h => db.prepare("UPDATE lab_cache SET v = ? WHERE k = 'hq|catalogue'").run(JSON.stringify({ ...row(), counted: iso(now - h * 3600e3), products: 99 }));
age(25); P.forgetCatalogue(); ok((await P.catalogueNow({ DB: D1 })).products === 99, 'a count from yesterday is still good');
age(27); P.forgetCatalogue(); ok((await P.catalogueNow({ DB: D1 })).products === 4, 'a count over 26 hours old is done again');
age(27); P.forgetCatalogue();
ok((await P.catalogueNow({ DB: { prepare(sql) { if (/FROM products/.test(sql)) throw new Error('D1_ERROR: exceeded daily row read limit'); return D1.prepare(sql); } } })).products === 99, 'if the count is refused, the last saved number is used');
ok((await P.catalogueNow({ DB: { prepare() { throw new Error('down'); } } })) === null, 'no database: no number, never a made-up one');

// The import: a full load counts again, a daytime run only notes the time
const c1 = P.catalogueOf([{ name: 'A', n: 5, local: 0 }], null, now - 3600e3, true), c2 = { ...c1, runs: P.catalogueOf([], c1, now, true).runs };
ok(c1.products === 5 && c1.runs.length === 1 && c2.runs.length === 2 && c2.counted === c1.counted, 'each import run is noted, and only a full load changes the count');
ok(P.catalogueOf([], { runs: [iso(now - 30 * 3600e3)] }, now, true).runs.length === 1, 'runs older than 26 hours are forgotten');
const imp = read('api/engine/import.mjs');
ok(/await saveCatalogue\(full\)/.test(imp), 'the import saves the count at the end of every run');

// HQ itself
const hq = read('hq.html');
const every = [...hq.matchAll(/setInterval\([^;]*;?\s*\},\s*(\d+)\)/g)].map(x => Number(x[1]));
ok(every.length && every.every(ms => ms >= 300000) && /document\.hidden/.test(hq), 'HQ refreshes at most every 5 minutes, and only while it is on screen');
const wf = read('.github/workflows/deploy-api.yml');
ok(wf.includes("'api/engine/pulse.mjs'"), 'a change to this file deploys the engine');

console.log(`${passed} passed, ${failed} failed`);
