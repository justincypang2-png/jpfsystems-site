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

// The no-match rescue panel, "More shops that deliver soon" and the "Open every shop" button (approved
// by JP in HQ on 7 Dec 2026) shipped with no translations at all: the 19:51 sprint sweep on 28 Dec
// rendered index.html and found all of them English-only in every one of the 11 languages. Same deal
// as INJECTED: word-for-word in every language file, and still on the page.
const PANELS = [
  'Nothing matched in the shops NoLag reads. Try these shops',
  'Each link opens the shop\u2019s own search for \u201C',
  '\u201D, so check the price and delivery to your address there.',
  'More shops that deliver soon',
  'Found and checked by NoLag\u2019s research. Each link opens the shop\u2019s own search, so check delivery to your address there.',
  'Compare every shop yourself',
  'Open every shop',
  'Opens each shop\u2019s own search for this item, each in a new tab. Your browser may ask once to allow several tabs, so the links are here too.',
  'opens its home page: search there',
];
// Built by scripts, so they are not in index.html as fixed text: the openallbtn count and the
// next-day shop notes ("Next-day delivery, order by 5pm") from openAllLinks.
const PANEL_DYNAMIC = ['Same-day delivery', 'Next-day delivery'];
const PANEL_TPL = 'Open every shop ({#0})';
for (const s of PANELS) {
  t(`index.html still shows "${s.slice(0, 40)}"`, () => assert.ok(page.includes(s), 'string no longer in index.html: update PANELS and the i18n files together'));
}
t('index.html still builds the Open every shop count', () => assert.ok(page.includes('`Open every shop (${'), 'button text changed: update PANEL_TPL and the i18n files together'));

const langs = readdirSync(fileURLToPath(new URL('i18n/', root))).filter(f => f.endsWith('.json'));
t('all 11 language files are present', () => assert.equal(langs.length, 11, langs.join(', ')));
for (const f of langs) {
  const d = JSON.parse(read('i18n/' + f));
  for (const s of INJECTED.concat(PANELS, PANEL_DYNAMIC)) {
    t(`i18n/${f} translates "${s.slice(0, 40)}"`, () => {
      assert.ok(typeof d.x[s] === 'string' && d.x[s].trim(), 'missing');
      assert.notEqual(d.x[s], s, 'translation equals the English text');
    });
  }
  t(`i18n/${f} translates the Open every shop count`, () => {
    const row = d.t.find(p => p[0] === PANEL_TPL);
    assert.ok(row, 'missing template');
    assert.ok(/\{#?0\}/.test(row[1]), 'translated template lost its {0} slot');
  });
}

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
