// Tests for the "Searches nobody clicked" list (api/engine/noclick.mjs).
import assert from 'node:assert/strict';
import { buildNoClick, hintFor, noClickReport } from '../noclick.mjs';

const s = (understood, results) => ({ typed: understood, understood, results });
const out = buildNoClick([s('PS5 console', 1), s('ps5  console', 1), s('Paracetamol', 6), s('kettle', 8), s('Laptop', 0)], [{ understood: 'Kettle' }]);
assert.equal(out.searches, 5); assert.equal(out.clicks, 1);
assert.deepEqual(out.noClick.map(r => r.search), ['PS5 console', 'Paracetamol']);
assert.equal(out.noClick[0].times, 2);
assert.match(out.noClick[0].hint, /too little choice/);
assert.deepEqual(out.nothingFound.map(r => r.search), ['Laptop']);
assert.equal(hintFor({ times: 3, withResults: 2, maxResults: 3 }).includes('1 of 3 times it found nothing'), true);
assert.equal(buildNoClick([s('<b>x</b>', 2)], []).noClick[0].search.includes('<'), false);
// Database stub
const env = { DB: { prepare: sql => ({ bind: () => ({ all: async () => ({ results: /'search'/.test(sql) ? [s('drill', 2)] : [] }) }) }) } };
const r = await noClickReport(env);
assert.equal(r.days, 7); assert.equal(r.noClick[0].search, 'drill');
console.log('noclick tests passed');

// ---------- Hourly "why did nobody click?" check (published from the Sandbox's no-click-why, 26 Dec) ----------
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
import { checkOneNoClick, noClickReportChecked, checkKey } from '../noclick.mjs';
const sq = new DatabaseSync(':memory:');
readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(x => x.trim()).filter(Boolean).forEach(x => sq.exec(x));
const D1 = { prepare(sql) { const st = sq.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); } }; } };
const envS = { DB: D1 };
const ago = h => new Date(Date.now() - h * 3600e3).toISOString();
const ev = (type, understood, results, h) => sq.prepare('INSERT INTO events (ts, type, typed, understood, results) VALUES (?, ?, ?, ?, ?)').run(ago(h), type, understood, understood, results);
// A quiet week: nothing to check, nothing written, the live search never asked.
let asked = [];
const live = async p => { asked.push(p); return { products: [{ name: 'Sony PS5 DualSense Wireless Controller', price: 54.99, speed: 'later', shop: 'eBay' }, { name: 'DualSense Silicone Skin Case', price: 6.99, speed: 'tomorrow', shop: 'eBay' }] }; };
let c = await checkOneNoClick(envS, live);
assert.ok(c.skipped && asked.length === 0, 'quiet week: skipped without a search');
assert.equal(sq.prepare('SELECT count(*) n FROM noclick_checks').get().n, 0);
// One no-click search and one clicked: only the no-click one is re-run, once.
ev('search', 'PS5 DualSense controller', 3, 5); ev('search', 'kettle', 8, 4); ev('click', 'kettle', null, 4);
sq.prepare("INSERT INTO shop_routes (id, name, market, delivery, status, direct_fit, hidden, notes) VALUES ('sg', 'Simply Games', 'GB', 'next_day', 'checked', 1, 0, 'Video games retailer selling the DualSense controller.')").run();
c = await checkOneNoClick(envS, live);
assert.equal(asked.length, 1); assert.match(asked[0], /q=PS5%20DualSense%20controller/);
assert.equal(c.real, 1); assert.equal(c.fast, 0); assert.match(c.reason, /none arrives today or tomorrow/); assert.match(c.reason, /Simply Games/);
assert.equal(sq.prepare('SELECT count(*) n FROM noclick_checks').get().n, 1, 'one row per check');
// A second check of the same search replaces its row (no growth).
await checkOneNoClick(envS, live);
assert.equal(sq.prepare('SELECT count(*) n FROM noclick_checks').get().n, 1);
// HQ's report carries the check next to the search; the clicked one has none.
const rep = await noClickReportChecked(envS);
assert.equal(rep.noClick[0].search, 'PS5 DualSense controller');
assert.ok(rep.noClick[0].checked && /none arrives/.test(rep.noClick[0].checked.reason) && rep.noClick[0].checked.real === 1);
assert.equal(checkKey('  PS5   DualSense Controller '), 'ps5 dualsense controller');
// A live search that fails writes nothing and says so.
sq.exec('DELETE FROM noclick_checks');
c = await checkOneNoClick(envS, async () => { throw new Error('down'); });
assert.ok(c.skipped && /didn’t answer/.test(c.skipped)); assert.equal(sq.prepare('SELECT count(*) n FROM noclick_checks').get().n, 0);
console.log('noclick hourly-check tests passed');
