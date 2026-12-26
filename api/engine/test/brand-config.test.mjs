// Brand switch prep (sprint item 6, 26 Dec 2026): the shopper-visible brand name on each public
// page is gathered behind one BRAND constant, so a future rename is a one-line change per page.
// The rename itself is JP's decision (on hold while networks review), so these tests also pin the
// visible name to "NoLag": if BRAND ever changes in the repo without JP's say-so, a test goes red.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const read = f => readFileSync(join(root, f), 'utf8');
const pages = ['index.html', 'engine.html', 'shop-stats.html']; // hq.html is JP's private page, not shopper-visible

test('every public page defines BRAND and the applyBrand no-op guard', () => {
  for (const p of pages) {
    const s = read(p);
    assert.match(s, /BRAND\s*[:=]\s*'NoLag'/, `${p}: BRAND constant missing or visible name changed (the rename is JP's decision)`);
    assert.match(s, /const brandText\s*=/, `${p}: brandText helper missing`);
    assert.match(s, /applyBrand/, `${p}: applyBrand missing`);
    assert.match(s, /BRAND==='NoLag'\)\s*return/, `${p}: applyBrand must be a no-op while the name is NoLag`);
  }
});

test('brandText substitutes only when BRAND differs, and leaves non-strings alone', () => {
  // Run the page's own helper, not a copy: extract it from index.html and evaluate it.
  const s = read('index.html');
  const m = s.match(/const brandText = (s => [^\n]+);/);
  assert.ok(m, 'brandText definition not found in index.html');
  const make = BRAND => new Function('BRAND', `return (${m[1]});`)(BRAND);
  const now = make('NoLag');
  assert.equal(now('Sell on NoLag'), 'Sell on NoLag', 'must change nothing today');
  const later = make('Dash');
  assert.equal(later('Sell on NoLag, NoLag Direct'), 'Sell on Dash, Dash Direct');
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
    if (t.startsWith('//') || t.startsWith('*')) continue; // comments may name NoLag
    if (/brandText|BRAND==='NoLag'|BRAND:\s*'NoLag'|includes\('NoLag'\)/.test(line)) continue; // the mechanism itself
    if (/['"`][^'"`]*NoLag/.test(line)) offenders.push(`${i}: ${t.slice(0, 100)}`);
  }
  assert.deepEqual(offenders, [], 'these lines hardcode the brand in a string; use ${BRAND}');
});

test('tr() output is brand-substituted so translated text follows a rename', () => {
  const s = read('index.html');
  assert.match(s, /function tr\(s\)\{ return brandText\(trPlain\(s\)\); \}/);
  assert.match(s, /function trPlain\(s\)\{/);
});
