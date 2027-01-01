// Hourly Amazon prices (api/engine/amazonhour.mjs): one turn an hour at a changing minute, official API only (mocked here),
// one row per search, refusals never wipe a saved answer, nothing kept past 24 hours.
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
import { amazonHour, slotMinute, queryList, SLOT_MINUTES, STAPLES, AMAZON_CRON } from '../amazonhour.mjs';
let passed = 0, failed = 0;
const ok = (c, m) => { if (c) { passed++; console.log('ok  ', m); } else { failed++; process.exitCode = 1; console.error('FAIL', m); } };
const sq = new DatabaseSync(':memory:');
readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(x => x.trim()).filter(Boolean).forEach(x => sq.exec(x));
const DB = { prepare(sql) { const st = sq.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); } }; } };
const env = { DB };
const count = () => sq.prepare('SELECT count(*) n FROM amazon_searches').get().n;

// The changing minute
const H = Date.parse('2027-01-01T00:00:00Z');
const mins = Array.from({ length: 240 }, (_, h) => slotMinute(new Date(H + h * 3600e3)));
ok(mins.every(m => SLOT_MINUTES.includes(m)) && new Set(mins).size === 4, 'every hour gets one of the four timer minutes, and all four are used');
ok(mins.filter((m, i) => i && m !== mins[i - 1]).length > 120, 'the minute changes from hour to hour more often than not');
ok(slotMinute(new Date(H + 5 * 60e3)) === slotMinute(new Date(H + 55 * 60e3)), 'all four firings inside one hour agree on whose turn it is');
ok(AMAZON_CRON.split(' ')[0].split(',').map(Number).join() === SLOT_MINUTES.join(), 'the timer entry fires on exactly those minutes');
const turn = h => new Date(H + h * 3600e3 + slotMinute(new Date(H + h * 3600e3)) * 60e3);

// Exactly one of the four firings does the work
const item = (name, price) => ({ shop: 'Amazon', name, brand: 'B', price, was: null, img: 'https://m.media-amazon.com/x.jpg', url: 'https://www.amazon.co.uk/dp/X?tag=nolag-21', stock: 'in', prime: true, seller: '', deal: '' });
let asked = [];
const search = async q => { asked.push(q); return { ok: true, items: [item(q + ' one', 10), item(q + ' two', 12)] }; };
let ran = 0;
for (const m of SLOT_MINUTES) { const r = await amazonHour(env, search, new Date(H + m * 60e3), { gapMs: 0 }); if (!r.skipped) ran++; }
ok(ran === 1 && asked.length === STAPLES.length, 'of the four firings in an hour, one asks Amazon and three do nothing');
ok(count() === STAPLES.length, 'one row per search (' + count() + ')');
const row = sq.prepare("SELECT * FROM amazon_searches WHERE q = 'kettle'").get(), items = JSON.parse(row.items);
ok(row.n === 2 && items[0].price === 10 && items[0].prime === true && items[0].url.includes('tag=nolag-21'), 'the row holds the products with price, Prime and the tagged link');

// Without keys nothing is asked
asked = []; const waiting = await amazonHour(env, search, turn(1), { on: false, gapMs: 0 });
ok(/Waiting for the Amazon/.test(waiting.skipped) && !asked.length, 'without the Creators API keys nothing is asked');

// A refusal keeps the saved answer; three in a row stop the run
asked = []; const refused = await amazonHour(env, async q => { asked.push(q); return { ok: false, items: [] }; }, turn(1), { gapMs: 0 });
ok(asked.length === 3 && refused.saved === 0 && refused.failed === 3, 'three refusals in a row stop the run (asked ' + asked.length + ')');
ok(JSON.parse(sq.prepare("SELECT items FROM amazon_searches WHERE q = 'kettle'").get().items).length === 2, 'a refusal does not wipe the saved answer');
asked = []; await amazonHour(env, async q => { asked.push(q); throw new Error('network'); }, turn(1), { gapMs: 0 });
ok(asked.length === 3 && count() === STAPLES.length, 'a crashing call is treated like a refusal');

// "Amazon answered: nothing" is a real answer and is saved
sq.prepare("UPDATE amazon_searches SET ts = '2026-12-31T23:00:00.000Z' WHERE q = 'toaster'").run();
asked = []; await amazonHour({ DB, AMAZON_HOURLY_MAX: '1' }, async q => { asked.push(q); return { ok: true, items: [] }; }, turn(2), { gapMs: 0 });
ok(asked.join() === 'toaster' && sq.prepare("SELECT n FROM amazon_searches WHERE q = 'toaster'").get().n === 0, 'the oldest saved search goes first, and an empty answer is saved as empty');

// Shoppers' own searches lead the list; blocked words never go to Amazon
const ev = (q, results) => sq.prepare("INSERT INTO events (ts, type, typed, understood, results) VALUES (?, 'search', ?, ?, ?)").run(new Date(H).toISOString(), q, q, results);
ev('PS5 Controller', 4); ev('ps5 controller', 4); ev('kettle', 3); ev('red wine', 2); ev('zzz nothing', 0);
const list = await queryList(env, turn(3), q => !/wine/.test(q));
ok(list[0] === 'ps5 controller' && list.filter(q => q === 'kettle').length === 1 && !list.includes('red wine') && !list.includes('zzz nothing'),
  'real searches come first, once each; blocked ones and ones that found nothing are left out');
ok(list.length <= 40, 'the whole list fits in one run (' + list.length + ')');

// Nothing is kept past 24 hours
sq.prepare("INSERT OR REPLACE INTO amazon_searches (q, ts, n, items) VALUES ('old search', '2026-12-30T00:00:00.000Z', 1, '[]')").run();
await amazonHour(env, search, turn(3), { gapMs: 0 });
ok(!sq.prepare("SELECT 1 FROM amazon_searches WHERE q = 'old search'").get(), 'rows older than 24 hours are deleted');
ok(sq.prepare("SELECT 1 FROM amazon_searches WHERE q = 'ps5 controller'").get(), 'a shopper’s search is now kept fresh too');

// The database's daily allowance: stop cleanly
const full = { DB: { prepare: sql => /INSERT/.test(sql) ? { bind() { return this; }, async run() { throw new Error('D1_ERROR: exceeded daily write limit'); } } : DB.prepare(sql) } };
const lim = await amazonHour(full, search, turn(4), { gapMs: 0 });
ok(/allowance/.test(lim.skipped), 'a spent daily allowance stops the run with a plain reason');

// Through the worker's timer: the Amazon entry never runs the watchdog, and uses only the official API
{ const calls = []; const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, o = {}) => { u = String(u); calls.push(u);
    if (u.includes('auth/o2/token')) return new Response(JSON.stringify({ access_token: 'A', expires_in: 3600 }));
    if (u.includes('creatorsapi.amazon')) return new Response(JSON.stringify({ searchResult: { items: [{ asin: 'B01', detailPageURL: 'https://www.amazon.co.uk/dp/B01?tag=nolag-21',
      itemInfo: { title: { displayValue: 'Kettle 1.7L' } }, offersV2: { listings: [{ isBuyBoxWinner: true, availability: { type: 'IN_STOCK' }, condition: { value: 'New' }, price: { money: { amount: 19.99 } } }] } }] } }));
    return new Response('{}', { status: 404 }); };
  const { default: worker } = await import('../../worker.js');
  sq.exec('DELETE FROM amazon_searches');
  const wenv = { DB, AMAZON_CREDENTIAL_ID: 'id', AMAZON_CREDENTIAL_SECRET: 'sec', AMAZON_PARTNER_TAG: 'nolag-21', AMAZON_HOURLY_MAX: '2' };
  const before = sq.prepare('SELECT count(*) n FROM checks').get().n;
  const jobs = []; worker.scheduled({ cron: AMAZON_CRON, scheduledTime: turn(6).getTime() }, wenv, { waitUntil: p => jobs.push(p) }); const [r] = await Promise.all(jobs);
  ok(r.saved === 2 && count() === 2 && sq.prepare('SELECT count(*) n FROM checks').get().n === before, 'the Amazon timer saves its searches and does not run the watchdog (' + JSON.stringify(r) + ')');
  ok(calls.length === 3 && calls.every(u => /^https:\/\/(api\.amazon\.co\.uk\/auth|creatorsapi\.amazon\/)/.test(u)), 'it calls only Amazon’s sign-in and Creators API, never the website');
  const mods = (await (await worker.fetch(new Request('https://api.test/modules'), wenv, { waitUntil() {} })).json()).modules;
  const m = mods.find(x => x.id === 'amazonhour');
  ok(m && m.status === 'ok' && /2 searches refreshed/.test(m.made), 'HQ’s "What’s running" lists it once the keys are saved (' + (m && m.made) + ')');
  const mods2 = (await (await worker.fetch(new Request('https://api.test/modules'), { DB }, { waitUntil() {} })).json()).modules;
  ok(!mods2.some(x => x.id === 'amazonhour'), 'and leaves it out while the keys are not there');
  globalThis.fetch = realFetch; }
console.log(`${passed} passed, ${failed} failed`);
