// Look-alikes in the live search (approved in HQ on 26 Dec 2026, Sandbox experiment "variant-not-item"): an electric hot water
// bottle and a heat pad move below real hot water bottles, a cold-and-flu combo below plain paracetamol. Nothing is removed.
// eBay's API is mocked; no network.
import { DatabaseSync } from 'node:sqlite';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const iso = d => new Date(Date.now() + d * 864e5).toISOString();
const item = (title, price, n) => ({ title, price: { value: String(price) }, itemWebUrl: 'https://www.ebay.co.uk/itm/' + n, seller: { username: 's' + n }, shippingOptions: [{ shippingCost: { value: '0.00' }, maxEstimatedDeliveryDate: iso(1) }] });
const answers = {
  'hot water bottle': [item('Rechargeable Electric Hot Water Bottle with Plush Cover', 16.95, 1), item('Microwavable Plushie Hot Water Bottle', 4.91, 2),
    item('Fashy 2L Classic Hot Water Bottle', 9.99, 3), item('Hot Water Bottle 2 Litre Natural Rubber', 7.5, 4)],
  'paracetamol': [item('Paracetamol Cold and Flu Capsules 16', 3.2, 5), item('Paracetamol 500mg Tablets 32', 1.99, 6)],
  'electric blanket': [item('Silentnight Electric Blanket Double', 39.99, 7), item('Dreamland Electric Blanket King', 59.99, 8)],
  // The 15:5x live sweep on 1 Jan 2027: "water bottle" led with "Aroma Home Hot Water Bottle" (£14.99), and two more hot
  // water bottles sat 6th and 7th — a hot water bottle is a different thing that shares both words (rule d3).
  'water bottle': [item('Aroma Home Hot Water Bottle', 14.99, 9), item('Highland Cow Long Hot Water Bottle', 24.99, 10),
    item('Owala Freesip Stainless Steel Water Bottle', 32, 11), item('Adidas Performance Water Bottle 0.5 L', 3, 12)],
};
globalThis.fetch = async (u) => {
  const s = String(u);
  if (s.includes('oauth2/token')) return new Response(JSON.stringify({ access_token: 'T', expires_in: 7200 }));
  const q = (new URL(s).searchParams.get('q') || '').toLowerCase();
  return new Response(JSON.stringify({ itemSummaries: answers[q] || [] }));
};
const db = new DatabaseSync(':memory:');
const env = { EBAY_CLIENT_ID: 'id', EBAY_CLIENT_SECRET: 'secret', DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q) + '&area=SE15 4AB'), env)).json()).products || [];

const h = (await s('hot water bottle')).filter(p => p.shop === 'eBay');
console.log(h.map(p => `${p.name}${p.accessory ? ' | moved down' : ''}`).join('\n'));
ok(h.length === 4, 'nothing is removed: all 4 hot water bottle results stay (got ' + h.length + ')');
ok(h[0] && /Fashy|Natural Rubber/.test(h[0].name) && h[1] && /Fashy|Natural Rubber/.test(h[1].name), 'the two real rubber bottles come first');
ok(h.slice(2).every(p => p.accessory), 'the rechargeable electric one and the microwavable heat pack move below them');

const p = (await s('paracetamol')).filter(x => x.shop === 'eBay');
ok(p[0] && p[0].name === 'Paracetamol 500mg Tablets 32' && !p[0].accessory, 'plain paracetamol comes before the cold-and-flu combo');
ok(p[1] && p[1].accessory, 'the cold-and-flu combo is still shown, below');

const e = (await s('electric blanket')).filter(x => x.shop === 'eBay');
ok(e.length === 2 && e.every(x => !x.accessory), 'searching "electric blanket" keeps electric blankets as the real thing');

// Rule (d3), from the 15:5x live sweep on 1 Jan 2027: for "water bottle", hot water bottles move below drinking bottles.
const w = (await s('water bottle')).filter(x => x.shop === 'eBay');
ok(w.length === 4, 'nothing is removed: all 4 water bottle results stay (got ' + w.length + ')');
ok(w[0] && /Owala|Adidas/.test(w[0].name) && w[1] && /Owala|Adidas/.test(w[1].name), 'the two drinking bottles come first for "water bottle" (got "' + (w[0] || {}).name + '", "' + (w[1] || {}).name + '")');
ok(w.slice(2).every(p => p.accessory && /Hot Water Bottle/.test(p.name)), 'the two hot water bottles are still shown, below');
ok(h.filter(p => /Fashy|Natural Rubber/.test(p.name)).every(p => !p.accessory), 'searching "hot water bottle" still keeps real hot water bottles the real thing');
console.log(`${pass} passed, ${fail} failed`);
