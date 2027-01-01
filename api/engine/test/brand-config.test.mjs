// The name (sprint item 6, 26 Dec 2026; renamed 1 Jan 2027): the shopper-visible brand name on each public page sits behind
// one BRAND constant, so a rename is a one-line change per page. JP renamed NoLag to Vefra on 1 Jan 2027 ("scan through
// everything we bult, to change everthing into vefra"). The name is his decision, so these tests pin it to "Vefra": if it ever
// changes, or the old name creeps back into words people read, a test goes red.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const read = f => readFileSync(join(root, f), 'utf8');
const pages = ['index.html', 'engine.html', 'shop-stats.html']; // hq.html is JP's private page; its name is fixed text

test('every public page defines BRAND and the applyBrand no-op guard', () => {
  for (const p of pages) {
    const s = read(p);
    assert.match(s, /BRAND\s*[:=]\s*'Vefra'/, `${p}: BRAND constant missing or visible name changed (the rename is JP's decision)`);
    assert.match(s, /const brandText\s*=/, `${p}: brandText helper missing`);
    assert.match(s, /applyBrand/, `${p}: applyBrand missing`);
    assert.match(s, /BRAND==='Vefra'\)\s*return/, `${p}: applyBrand must be a no-op while the name is Vefra`);
  }
});

test('brandText substitutes only when BRAND differs, and leaves non-strings alone', () => {
  // Run the page's own helper, not a copy: extract it from index.html and evaluate it.
  const s = read('index.html');
  const m = s.match(/const brandText = (s => [^\n]+);/);
  assert.ok(m, 'brandText definition not found in index.html');
  const make = BRAND => new Function('BRAND', `return (${m[1]});`)(BRAND);
  const now = make('Vefra');
  assert.equal(now('Sell on Vefra'), 'Sell on Vefra', 'must change nothing today');
  const later = make('Dash');
  assert.equal(later('Sell on Vefra, Vefra Direct'), 'Sell on Dash, Dash Direct');
  assert.equal(later(null), null);
  assert.equal(later(42), 42);
});

test('dynamic shopper-visible strings in index.html go through BRAND, not a bare literal', () => {
  const s = read('index.html');
  // The one JS block (after the CONFIG line) must not rebuild the name in quoted UI strings.
  const js = s.slice(s.indexOf('const CONFIG'));
  const offenders = [];
  for (const [i, line] of js.split('\n').entries()) {
    const t = line.trim();
    if (t.startsWith('//') || t.startsWith('*')) continue; // comments may name Vefra
    if (/brandText|BRAND==='Vefra'|BRAND:\s*'Vefra'|includes\('Vefra'\)/.test(line)) continue; // the mechanism itself
    if (/['"`][^'"`]*Vefra/.test(line)) offenders.push(`${i}: ${t.slice(0, 100)}`);
  }
  assert.deepEqual(offenders, [], 'these lines hardcode the brand in a string; use ${BRAND}');
});

test('tr() output is brand-substituted so translated text follows a rename', () => {
  const s = read('index.html');
  assert.match(s, /function tr\(s\)\{ return brandText\(trPlain\(s\)\); \}/);
  assert.match(s, /function trPlain\(s\)\{/);
});

test('the old name is gone from everything people read, except the lines that say what Vefra used to be called', () => {
  // Kept on purpose: NoLagBot (the name shops see when the tracker reads them: a shop that blocked it by name must stay
  // blocked) and lower-case technical names (nolag-api, nolag-lab, the database, saved browser settings, the test shop's id).
  const HISTORY = [/was called NoLag until January 2027/, /Formerly NoLag\./, /Renamed from NoLag on 1 Jan 2027/, /NoLag became Vefra/,
    /Old palette \(as NoLag\)/, /they still had NoLag's blue|kept NoLag's blue/, /the site was called NoLag until 1 Jan 2027/, /\/Vefra\|NoLag\//,
    /NoLag — Project Log/, /replace\(\/NoLag\(\?!Bot\)\/g, ?'Vefra'\)/, /older notes say NoLag/i, /it was called NoLag before/];
  const list = dir => readdirSync(join(root, dir), { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? (e.name === 'test' ? [] : list(join(dir, e.name))) : [join(dir, e.name)]);
  const files = ['index.html', 'hq.html', 'pitch.html', 'vefra.css', 'vefra-charts.js', 'engine.html', 'shop-stats.html', 'control.html', 'direct-test.html', 'jpf/index.html', 'robots.txt', 'sitemap.xml',
    'CLAUDE.md', 'local-shops.json', ...list('api').filter(f => /\.(m?js|sql|toml)$/.test(f)), ...list('data'), ...list('.github').filter(f => /\.ya?ml$/.test(f))];
  const left = [];
  for (const f of files) for (const [i, line] of read(f).split('\n').entries())
    if (/NoLag(?!Bot)/.test(line) && !HISTORY.some(h => h.test(line))) left.push(`${f}:${i + 1}: ${line.trim().slice(0, 90)}`);
  // Each language file holds the old name twice: the About line in English and its translation.
  for (const f of list('i18n')) { const n = (read(f).match(/NoLag/g) || []).length; if (n !== 2) left.push(`${f}: ${n} mentions, expected 2`); }
  assert.deepEqual(left, [], 'JP renamed NoLag to Vefra on 1 Jan 2027: write Vefra');
});

test('the wordmark keeps its wide spacing', () => {
  // The 28 Dec preview lost it without anyone noticing: an older "letter-spacing:normal !important" rule for the header won.
  const s = read('index.html');
  assert.match(s, /\n {2}\.logo\{[^}]*font-family:'Archivo'[^}]*letter-spacing:7px[^}]*text-transform:uppercase/);
  assert.ok(!/\.logo[^{}]*\{[^}]*letter-spacing:normal/.test(s), 'a later rule cancels the wordmark\'s spacing');
  assert.match(s, /<a class="logo" href="#top" aria-label="Vefra home">Vefra<\/a>/);
});
