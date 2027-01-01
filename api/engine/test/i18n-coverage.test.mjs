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
  'Nothing matched in the shops Vefra reads. Try these shops',
  'Each link opens the shop\u2019s own search for \u201C',
  '\u201D, so check the price and delivery to your address there.',
  'More shops that deliver soon',
  'Found and checked by Vefra\u2019s research. Each link opens the shop\u2019s own search, so check delivery to your address there.',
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

// The combined delivery notes (28 Dec 2026, evening sweep): the 20:11 sprint run translated the panels' fixed text but
// left the script-built notes English — "Next-day delivery, order by 5pm, £3.95" under each shop link, and the no-match
// panel's "Next-day delivery if ordered by 14:00, £4.95" composed by rescue.mjs. The page now shows each client-joined
// fact in its own <span> (so "Next-day delivery" matches the dictionary), and these templates cover the parts and the
// server-composed shapes. Every template must exist in every language file, keeping its argument slots.
const NOTE_TPLS = [
  'Same-day delivery if ordered by {0}, {1}',
  'Next-day delivery if ordered by {0}, {1}',
  'Same-day delivery if ordered by {0}',
  'Next-day delivery if ordered by {0}',
  'Same-day delivery, {0}',
  'Next-day delivery, {0}',
  'order by {0}',
  '(checked {0})',
];
// The "{n} products found: {n} today, …" line (29 Dec 2026 sprint): the first line above every result list stayed
// English in all 11 non-English languages, because its parts were comma-joined into one text node no template could
// match. index.html now wraps each part in its own <span> (same fix as the delivery-note spans, 28 Dec), and these
// digit-slot templates cover the bold count and each part.
// 29 Dec 2026 (05:50 sprint run): when every card is a made-up sample the bold count now reads
// "{n} sample products:" instead of claiming they were found (see honest-copy.test.mjs), so the
// bold is built as `${tot} ${found}:` and both wordings need a template in every language file.
const FOUND_TPLS = [
  '{#0} products found:',
  '{#0} sample products:',
  '{#0} today',
  '{#0} tomorrow',
  '{#0} with no delivery estimate',
  '{#0} slower',
];
t('index.html still builds the products-found line in per-part spans', () =>
  assert.ok(page.includes("?'sample products':'products found'") && page.includes('${tot} ${found}:</b>') && page.includes('.map(s=>`<span>${s}</span>`)'), 'foundLine wording changed: update FOUND_TPLS and the i18n files together'));

// The search box's own messages (29 Dec 2026 sprint, second sweep): the "that looks like a postcode" helper,
// the postcode-shape check, the pop-up-blocked note after "Open every shop", and the two copy fallbacks were
// set by script (err.textContent / toast) with no i18n entries, so shoppers in all 11 non-English languages
// read them in English. Sentences are listed as tr() splits them; the source keeps JS escapes ("doesn\'t"),
// so the page checks below match the source spelling while the i18n keys hold the runtime string.
const SEARCH_MSGS = [
  'That looks like a postcode, so we put it in the postcode box.',
  'Now type what you need.',
  // the postcode-shape check was already translated as one whole-string entry; pinned here so it stays
  "That postcode doesn't look right. Try one like SE15 4AB, or leave it blank.",
  'If only one opened, your browser blocked the rest: allow pop-ups for Vefra, or use the links below.',
  'Link copied.',
  'Copy didn\u2019t work: press and hold the link to copy it.',
];
const SEARCH_TPL = 'Opening {#0} shops.';
const SEARCH_IN_PAGE = [
  'That looks like a postcode, so we put it in the postcode box. Now type what you need.',
  "That postcode doesn\\'t look right. Try one like SE15 4AB, or leave it blank.",
  "blocked the rest: allow pop-ups for '+BRAND+', or use the links below.",
  "toast('Link copied.')",
  'Copy didn\u2019t work: press and hold the link to copy it.',
  "toast('Opening '+OE_LINKS.length+' shops.",
];
for (const s of SEARCH_IN_PAGE) {
  t(`index.html still shows "${s.slice(0, 40)}"`, () => assert.ok(page.includes(s), 'string no longer in index.html: update SEARCH_MSGS/SEARCH_IN_PAGE and the i18n files together'));
}

const rescueEngine = read('api/engine/rescue.mjs');
t('index.html still builds the per-fact shop notes', () => assert.ok(page.includes("'order by '+s.cutoff") && page.includes('(checked ${'), 'note wording changed: update NOTE_TPLS and the i18n files together'));
t('rescue.mjs still composes the if-ordered-by note', () => assert.ok(rescueEngine.includes("' if ordered by '"), 'rescue wording changed: update NOTE_TPLS and the i18n files together'));

// The price-history badges on Vefra Direct results (approved by JP in HQ, 1 Jan 2027 15:27 UTC, shipped by the 15:35 R&D
// run): the worker sends the Sandbox's own English text ("Down £2.25 in the last 7 days (was £8.99)", "Lowest price in 19
// days") and the page shows it in <p class="phist">, so both shapes need a digit-slot template in every language file, and
// the wording in price-history-badges.js must still be what the templates expect.
const HIST_TPLS = ['Down £{#0} in the last 7 days (was £{#1})', 'Lowest price in {#0} days'];
const histSrc = read('api/lab/experiments/price-history-badges.js');
t('the badge wording is still what the templates expect', () => {
  assert.ok(histSrc.includes('`Down £${save.toFixed(2)} in the last 7 days (was £${top.p.toFixed(2)})`'), 'drop wording changed: update HIST_TPLS and the i18n files');
  assert.ok(histSrc.includes('`Lowest price in ${days} days`'), 'lowest wording changed: update HIST_TPLS and the i18n files');
});
t('index.html shows the badge', () => assert.ok(page.includes('<p class="phist">${esc(p.hist)}</p>'), 'phist line gone'));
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
  for (const en of NOTE_TPLS) {
    t(`i18n/${f} translates the note "${en.slice(0, 40)}"`, () => {
      const row = d.t.find(p => p[0] === en);
      assert.ok(row, 'missing template');
      for (const m of en.match(/\{#?\d\}/g)) assert.ok(row[1].includes(m.replace('#', '')) || row[1].includes(m), `translated template lost its ${m} slot`);
    });
  }
  for (const en of HIST_TPLS) {
    t(`i18n/${f} translates the price badge "${en.slice(0, 30)}"`, () => {
      const row = d.t.find(p => p[0] === en);
      assert.ok(row, 'missing template');
      for (const m of en.match(/\{#?\d\}/g)) assert.ok(row[1].includes(m.replace('#', '')), `translated template lost its ${m} slot`);
      assert.notEqual(row[1], en, 'translation equals the English text');
    });
  }
  for (const s of SEARCH_MSGS) {
    t(`i18n/${f} translates the search message "${s.slice(0, 40)}"`, () => {
      assert.ok(typeof d.x[s] === 'string' && d.x[s].trim(), 'missing');
      assert.notEqual(d.x[s], s, 'translation equals the English text');
    });
  }
  t(`i18n/${f} translates the opening-shops toast`, () => {
    const row = d.t.find(p => p[0] === SEARCH_TPL);
    assert.ok(row, 'missing template');
    assert.ok(row[1].includes('{0}'), 'translated template lost its {0} slot');
  });
  for (const en of FOUND_TPLS) {
    t(`i18n/${f} translates the found-line part "${en.slice(0, 40)}"`, () => {
      const row = d.t.find(p => p[0] === en);
      assert.ok(row, 'missing template');
      assert.ok(row[1].includes('{0}'), 'translated template lost its {0} slot');
      assert.notEqual(row[1], en, 'translation equals the English text');
    });
  }
  // tr1 tries templates in file order, so a short template must come after any longer one it would otherwise swallow:
  // "order by {0}" before "order by {0}, arrives {1}" would capture ", arrives Tue" into {0} and break that line.
  const idx = en => d.t.findIndex(p => p[0] === en);
  t(`i18n/${f} keeps "order by {0}" after the longer order-by templates`, () =>
    assert.ok(idx('order by {0}') > idx('order by {0}, arrives {1}') && idx('order by {0}, arrives {1}') >= 0, 'template order would mis-capture'));
  for (const w of ['Same-day', 'Next-day']) {
    t(`i18n/${f} keeps "${w} delivery if ordered by {0}" after its two-slot form`, () =>
      assert.ok(idx(`${w} delivery if ordered by {0}`) > idx(`${w} delivery if ordered by {0}, {1}`) && idx(`${w} delivery if ordered by {0}, {1}`) >= 0, 'template order would mis-capture'));
  }
  // The results title "Products for “kettle”" (shown when an unknown search turns out to have products,
  // index.html's unknown-rescue path) had no template in any language file: the 02:50 sprint sweep on
  // 29 Dec 2026 matched every script-set r-title string against fr.json and this was the one miss —
  // its siblings ("No match for “{0}” yet", "Not something we can help with") were already covered.
  t(`i18n/${f} translates the "Products for “{0}”" results title`, () => {
    const row = d.t.find(p => p[0] === 'Products for \u201c{0}\u201d');
    assert.ok(row, 'missing template');
    assert.ok(row[1].includes('{0}'), 'translated template lost its {0} slot');
    assert.notEqual(row[1], row[0], 'translation equals the English text');
  });
}
t('index.html still sets the Products-for results title', () =>
  assert.ok(page.includes('`Products for \u201c${label}\u201d`'), 'r-title wording changed: update the Products-for template and the i18n files together'));

// The month in "(checked 28 Dec)" stayed English in all 11 non-English languages: the 21:05 i18n commit
// on 28 Dec 2026 named it as its known residual, because i18nDate only recognised strings that start with
// a weekday and only scanned 3 days back, while a shop's checked date is weekday-less and in the past.
// Run the page's own i18nDate (extracted, as brand-config.test.mjs runs brandText) and prove it now
// translates a past day+month, still translates the weekday forms, and leaves a non-date alone.
{
  const fnSrc = page.match(/function i18nDate\(s\)\{[\s\S]*?\n  \}/)?.[0];
  t('index.html still defines i18nDate', () => assert.ok(fnSrc, 'i18nDate not found: update this test'));
  const localeSrc = page.match(/const LOCALE=\{[^\n]*\};/)?.[0];
  t('index.html still defines LOCALE', () => assert.ok(localeSrc, 'LOCALE not found: update this test'));
  if (fnSrc && localeSrc) {
    const makeDate = lang => new Function(`${localeSrc} const I18N={lang:${JSON.stringify(lang)}}; ${fnSrc}; return i18nDate;`)();
    const day = n => new Date(Date.now() + n * 864e5);
    const enOf = (d, opt) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...opt }).format(d).replace(/,/g, '');
    const frOf = (d, opt) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/London', ...opt }).format(d);
    const fr = makeDate('fr');
    const dm = { day: 'numeric', month: 'short' };
    t('i18nDate translates a checked date from 10 days ago', () => assert.equal(fr(enOf(day(-10), dm)), frOf(day(-10), dm)));
    t('i18nDate translates a checked date from 200 days ago', () => assert.equal(fr(enOf(day(-200), dm)), frOf(day(-200), dm)));
    const wdm = { weekday: 'short', day: 'numeric', month: 'short' };
    t('i18nDate still translates a weekday arrival date 5 days ahead', () => assert.equal(fr(enOf(day(5), wdm)), frOf(day(5), wdm)));
    t('i18nDate leaves a non-date like "3 Pack" alone', () => assert.equal(fr('3 Pack'), null));
  }
}

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
