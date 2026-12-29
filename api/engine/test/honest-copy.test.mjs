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

// 27 Dec 2026, same pattern: the results-page note read "Every search checks all the shops at
// once" and the shop-name error read "NoLag searches all the shops for you" — but the engine
// checks the shops NoLag reads (feeds, Sell-on-NoLag, NoLag Direct, eBay), not all the shops;
// the error even shows when someone types a shop NoLag does not read, like "argos". Both now
// say "the shops NoLag reads" / "the shops it reads", the rescue heading's established phrase.
// The hero tagline stays as it is: brand voice, JP's call (26 Dec).
//
// 27 Dec 2026 (23:50 sprint run), same pattern again: the bottom "Need something today?" CTA read
// "Search every same-day shop in the UK at once." — the engine searches the shops NoLag reads, not
// every same-day shop in the UK. The line also had no translation, so the 11 non-English pages
// showed the English overclaim. It now matches the step-1 honest line, translated in all 11 files,
// and the orphaned old <title> key ("NoLag: search every same-day shop in the UK at once", unused
// since the title changed) is removed from the i18n files.
//
// 28 Dec 2026 (03:50 sprint run), same pattern again: the results-page note read "product lists are
// updated every night, Amazon and eBay are live" — but the Amazon source has never been on (it needs
// the Creators API keys, which need 10 Amazon sales in 30 days first): every hourly search-speed
// trial shows "amazon 0ms (off)" (e.g. "bluetooth speaker" 02:18 and "yoga mat" 00:17 on 28 Dec),
// so no Amazon product with a live price has ever appeared in results. The note now names only eBay,
// which is live, in index.html and all 11 translation files. When the Amazon keys arrive, the line
// can grow again — an understatement then beats an untruth now.
//
// 28 Dec 2026 (04:50 sprint run), same pattern in the Do-it-for-me copy: the results-page help card
// read "We'll search every shop, order it and track it for you" and the Do-it-for-me lead read "We
// check every same-day option" — nobody searches every shop or checks every option, and the doors
// card and How-it-works step 3 already used the honest "We find it, order it and track it". Both now
// claim only the effort ("We find it...", "We look for the fastest same-day option..."), in English
// and all 11 translations. The operator demo's "You check every same-day option" (an aim set for the
// human fulfilling a request, not a claim to shoppers) stays, so the overclaim guard below is pinned
// to the shopper-voice "We check every same-day option" only. The hero tagline and the About page's
// "connects you with every shop" vision line stay as they are: brand voice, JP's call (26 Dec).
const HONEST_LINES = [
  'We show which shops can deliver it to you and when it would arrive, fastest first.',
  'Photos, prices and stock come from each shop: product lists are updated every night, eBay is live.',
  'Every search checks all the shops NoLag reads at once.',
  'NoLag searches the shops it reads for you, so type the item you need, for example \u201ckettle\u201d or \u201cphone charger\u201d.',
  'One search shows which shops can deliver it to you and when it would arrive.',
  'We find it, order it and track it for you. £2, £5 or £10, paid only once it arrives.',
  'We look for the fastest same-day option, order it for you and keep an eye on it until it arrives.',
];
const OVERCLAIMS = [
  'every shop that can still deliver', // the old step-1 phrasing, in any sentence
  'checks all the shops at once',      // the old results-page note
  'searches all the shops for you',    // the old shop-name error
  'every same-day shop in the UK',     // the old bottom-CTA line and old <title> i18n key
  'Amazon and eBay are live',          // the old results-page note: the Amazon source has never been on
  "We'll search every shop",           // the old Do-it-for-me help card
  'We check every same-day option',    // the old Do-it-for-me lead ("You check..." in the operator demo stays)
];

const page = read('index.html');
// The error line is written with ${BRAND} in the page's script, so test it with the template form.
const inPage = s => page.includes(s) || page.includes(s.replace(/^NoLag/, '${BRAND}'));
for (const line of HONEST_LINES) t(`index.html carries: "${line.slice(0, 40)}..."`, () => assert.ok(inPage(line)));
for (const o of OVERCLAIMS) t(`index.html no longer says "${o}"`, () => assert.ok(!page.includes(o)));

const langs = readdirSync(fileURLToPath(new URL('i18n/', root))).filter(f => f.endsWith('.json'));
t('all 11 language files are present', () => assert.equal(langs.length, 11, langs.join(', ')));
for (const f of langs) {
  const d = JSON.parse(read('i18n/' + f));
  for (const line of HONEST_LINES) t(`i18n/${f} translates: "${line.slice(0, 40)}..."`, () => {
    assert.ok(typeof d.x[line] === 'string' && d.x[line].trim(), 'missing');
    assert.notEqual(d.x[line], line, 'translation equals the English text');
  });
  t(`i18n/${f} no longer keys an overclaim`, () => {
    assert.ok(!Object.keys(d.x).some(k => OVERCLAIMS.some(o => k.includes(o))), 'old key still present');
  });
}

// 29 Dec 2026 (05:50 sprint run), same pattern over the sample cards: with the API unreachable, a
// headless search for "kettle" showed "10 products found: 2 today, 3 tomorrow, 5 slower." over ten
// made-up sample products — nothing was found. When every card is a sample the line now says
// "{n} sample products:" (matching the cards' Sample tags and the banner), in English and all 11
// translations; the wording over real results is unchanged. The sample system itself stays: it is
// JP's pre-launch choice (CONFIG.SAMPLE_PRODUCTS, "Set to false before posting publicly").
t('index.html says "sample products" when every card is a sample', () =>
  assert.ok(page.includes(`prodList.every(p=>p.sample)?'sample products':'products found'`)));
for (const f of readdirSync(fileURLToPath(new URL('i18n/', root))).filter(f => f.endsWith('.json'))) {
  const d = JSON.parse(read('i18n/' + f));
  t(`i18n/${f} translates the "{#0} sample products:" count line`, () => {
    const pair = (d.t || []).find(([k]) => k === '{#0} sample products:');
    assert.ok(pair && typeof pair[1] === 'string' && pair[1].includes('{0}'), 'missing or without {0}');
    assert.notEqual(pair[1], '{0} sample products:', 'translation equals the English text');
  });
}

// 27 Dec 2026: the site promised product files are read "every 2 hours in the day" (the Sell-on-NoLag
// pitch, the privacy list, shop-stats' "within 2 hours of going live", HQ's approve note), but GitHub
// skips most of the feeds workflow's hourly cron slots: its run history that day showed 4-6 runs a day
// with gaps up to 6 hours (e.g. 26 Dec 09:53 -> 14:27 -> 19:07 -> 23:05 -> 27 Dec 03:54 -> 10:14).
// Every page now says "several times a day" / "usually the same day", which the run history supports.
const CADENCE_OVERCLAIMS = ['every 2 hours', 'every two hours', 'within 2 hours'];
for (const f of ['index.html', 'hq.html', 'shop-stats.html', 'api/worker.js', 'local-shops.json']) {
  const text = read(f).toLowerCase();
  for (const o of CADENCE_OVERCLAIMS) t(`${f} no longer promises updates "${o}"`, () => assert.ok(!text.includes(o)));
}
t('index.html says product lists update several times a day', () => assert.ok(page.includes('and updates several times a day.')));

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
