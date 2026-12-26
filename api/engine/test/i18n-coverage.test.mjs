// Guards the translation files against strings the page injects after load (added 26 Dec 2026):
// the "Finding products…" skeleton (shipped 26 Dec) and the slow-load box with its Try again button
// (shipped 26 Dec, commit f906425) reached shoppers in English in all 11 non-English languages,
// because the MutationObserver that translates injected text can only translate strings the
// i18n/*.json files carry. Every string here must exist, word for word, in every language file,
// and the strings themselves must still appear in index.html, so a rewording on either side fails
// loudly instead of quietly showing English.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = new URL('../../../', import.meta.url);
const read = f => readFileSync(fileURLToPath(new URL(f, root)), 'utf8');

let passed = 0, failed = 0;
const t = (name, fn) => { try { fn(); passed++; } catch (e) { failed++; console.error('FAIL', name, '\n  ', e.message); } };

// Strings index.html injects into the products area after load (exact text, including the … character).
const INJECTED = [
  'Finding products…',
  'Products are taking too long to load',
  'Your connection or our engine is slow right now. The shops above still work.',
  'Try again',
];

const page = read('index.html');
for (const s of INJECTED) {
  t(`index.html still injects "${s.slice(0, 40)}"`, () => assert.ok(page.includes(s), 'string no longer in index.html: update INJECTED and the i18n files together'));
}

const langs = readdirSync(fileURLToPath(new URL('i18n/', root))).filter(f => f.endsWith('.json'));
t('all 11 language files are present', () => assert.equal(langs.length, 11, langs.join(', ')));
for (const f of langs) {
  const d = JSON.parse(read('i18n/' + f));
  for (const s of INJECTED) {
    t(`i18n/${f} translates "${s.slice(0, 40)}"`, () => {
      assert.ok(typeof d.x[s] === 'string' && d.x[s].trim(), 'missing');
      assert.notEqual(d.x[s], s, 'translation equals the English text');
    });
  }
}

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
