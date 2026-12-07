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
