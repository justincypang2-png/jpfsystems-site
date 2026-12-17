// Born 17 Dec 2026 (overnight sweep): 2,348 live rows were showing feed HTML entities to shoppers
// ("StarTech.com 13-inch MacBook Pro &amp; MacBook Air…", "it&#039;s"), because the Awin CSV importer
// stored product names exactly as they arrived. Names and brands are now decoded on the way in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { productFrom, decode } from '../import.mjs';

test('product names and brands arrive decoded', () => {
  const p = productFrom({ product_name: 'StarTech.com 13-inch MacBook Pro &amp; MacBook Air (11.6&quot;) it&#039;s new',
    aw_deep_link: 'https://x.test/1', search_price: '43.28', brand_name: 'Tom &amp; Co', aw_product_id: '1' }, 'Shop', 'aw');
  assert.equal(p.name, 'StarTech.com 13-inch MacBook Pro & MacBook Air (11.6") it\'s new');
  assert.equal(p.brand, 'Tom & Co');
});

test('decimal and hex numeric entities decode; broken ones are left as typed', () => {
  assert.equal(decode('it&#039;s &#x27;s &#8211; fine'), "it's 's – fine");
  assert.equal(decode('A&#1114112;B'), 'A&#1114112;B'); // past the last code point: left alone rather than crashing
  assert.equal(decode('5 &amp;&amp; 6'), '5 && 6');
});
