// Guards the How-it-works copy against an overclaim that was live until 26 Dec 2026: step 1 read
// "We show every shop that can still deliver it to you today, fastest first", but the results page
// itself orders products by delivery day ("Cheapest by delivery day" — many arrive tomorrow or
// later), and no source list is every shop. The 22:50 sprint run on 26 Dec replaced it with a line
// that claims only what the engine does: which shops, and when it would arrive. This test pins the
// honest line in index.html and in all 11 translation files, and fails if the overclaim returns.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = new URL('../../../', import.meta.url);
const read = f => readFileSync(fileURLToPath(new URL(f, root)), 'utf8');

let passed = 0, failed = 0;
const t = (name, fn) => { try { fn(); passed++; } catch (e) { failed++; console.error('FAIL', name, '\n  ', e.message); } };

const HONEST = 'We show which shops can deliver it to you and when it would arrive, fastest first.';
const OVERCLAIM = 'every shop that can still deliver'; // the old phrasing, in any sentence

const page = read('index.html');
t('index.html carries the honest step-1 line once', () => assert.equal(page.split(HONEST).length - 1, 1));
t('the "every shop ... today" overclaim is gone from index.html', () => assert.ok(!page.includes(OVERCLAIM)));

const langs = readdirSync(fileURLToPath(new URL('i18n/', root))).filter(f => f.endsWith('.json'));
t('all 11 language files are present', () => assert.equal(langs.length, 11, langs.join(', ')));
for (const f of langs) {
  const d = JSON.parse(read('i18n/' + f));
  t(`i18n/${f} translates the honest line`, () => {
    assert.ok(typeof d.x[HONEST] === 'string' && d.x[HONEST].trim(), 'missing');
    assert.notEqual(d.x[HONEST], HONEST, 'translation equals the English text');
  });
  t(`i18n/${f} no longer keys the overclaim`, () => {
    assert.ok(!Object.keys(d.x).some(k => k.includes(OVERCLAIM)), 'old key still present');
  });
}

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
