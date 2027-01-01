// Spare parts named by word order move below the real things in the live search (Sandbox "parts-not-products",
// approved by JP in HQ on 1 Jan 2027 15:27 UTC, shipped in the 16:35 R&D run). The names come from that experiment's
// trials: a BTI projector lamp among projectors (13:17 probe, 1 Jan), PS5 thumb-stick packs (08:17 trial, 1 Jan), a
// laptop battery "for" a Lenovo. Real things that merely name a part stay real: a laptop with 16GB RAM, an air fryer
// with an LCD display, a toothbrush that comes with 2 heads, daffodil bulbs. Nothing is removed. eBay is mocked; no network.
import { DatabaseSync } from 'node:sqlite';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const iso = d => new Date(Date.now() + d * 864e5).toISOString();
const item = (title, price, n) => ({ title, price: { value: String(price) }, itemWebUrl: 'https://www.ebay.co.uk/itm/' + n, seller: { username: 's' + n }, shippingOptions: [{ shippingCost: { value: '0.00' }, maxEstimatedDeliveryDate: iso(1) }] });
const answers = {
  'projector': [item('BTI Projector Lamp for EPSON ELPLP61 D6150 EB-430 EB-435W EB-910W', 79.99, 1), item('Epson EB-W49 3LCD Projector', 499, 2)],
  'ps5 controller': [item('Replacement Analogue Joystick Thumbstick Twin Pack For Xbox One / PS4 / PS5 Controller', 4.99, 3),
    item('Sony DualSense Wireless Controller for PS5 White', 54.99, 4)],
  'laptop': [item('BTI Replacement Laptop Battery for LENOVO T14', 59.99, 5), item('Acer Aspire 5 Laptop 15.6 inch, 16GB RAM, 512GB SSD', 549, 6)],
  'air fryer': [item('2400W 6L Air Fryer LCD Digital Display Touch Control 6 Programmes Black/Silver', 49.99, 7)],
  'electric toothbrush': [item('Oral-B Vitality Pro Electric Toothbrush - 2 Toothbrush Heads & 3 Modes (Black)', 18, 8)],
  'daffodil': [item('Daffodil Bulbs Mixed Spring Flowering x 25', 9.99, 9)],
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

for (const [q, real, part] of [['projector', /EB-W49/, /Projector Lamp/], ['ps5 controller', /DualSense/, /Thumbstick/], ['laptop', /Aspire 5/, /Laptop Battery/]]) {
  const r = (await s(q)).filter(p => p.shop === 'eBay');
  ok(r.length === 2, `nothing is removed: both "${q}" results stay (got ${r.length})`);
  ok(r[0] && real.test(r[0].name) && !r[0].accessory, `the real thing comes first for "${q}"`);
  ok(r[1] && part.test(r[1].name) && r[1].accessory, `the spare part moves below it for "${q}"`);
}
for (const q of ['air fryer', 'electric toothbrush', 'daffodil']) {
  const r = (await s(q)).filter(p => p.shop === 'eBay');
  ok(r.length === 1 && !r[0].accessory, `a real product that names a part stays real for "${q}"`);
}
console.log(`${pass} passed, ${fail} failed`);
