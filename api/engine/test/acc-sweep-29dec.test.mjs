// Leak found in the 18:17 abroad-too-cheap check on 28 Dec 2026: the live "ps5 dualsense controller" results listed
// "New LIP1708 Battery For Sony PlayStation 5 PS5 DualSense Wireless Controller" (£14.34) and "2x Battery For Sony
// Playstation 5 PS5 DualSense Controller CFI-1015A CFI-ZCT1W" (£14.50) among real controllers — a battery sold FOR a
// thing is its spare, never the thing. Bare "battery" was tried on 26 Dec and dropped (real fairy lights are
// "Battery Operated …"), so only "battery for" / "batteries for" / "battery pack for" counts, a bundle
// "with … batteries for …" stays the real thing, and searching "battery" keeps real batteries real.
// Accessories are moved below real things, never removed. eBay's API is mocked; no network.
import { DatabaseSync } from 'node:sqlite';
import { isAccessory } from '../../lab/experiments/lib.js';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const iso = d => new Date(Date.now() + d * 864e5).toISOString();
const item = (title, price, n) => ({ title, price: { value: String(price) }, itemWebUrl: 'https://www.ebay.co.uk/itm/' + n, seller: { username: 's' + n }, shippingOptions: [{ shippingCost: { value: '0.00' }, maxEstimatedDeliveryDate: iso(1) }] });
const answers = {
  'ps5 dualsense controller': [item('New LIP1708 Battery For Sony PlayStation 5 PS5 DualSense Wireless Controller', 14.34, 1),
    item('2x Battery For Sony Playstation 5 PS5 DualSense Controller CFI-1015A CFI-ZCT1W', 14.50, 2),
    item('Sony PS5 DualSense Wireless Controller White Official', 42.30, 3)],
  'car battery': [item('Bosch S4 Car Battery For Ford Fiesta 12V 60Ah', 74.99, 4)],
  'fairy lights': [item('Battery Operated Fairy Lights Warm White 100 LED for Bedroom', 8.99, 5)],
  'cordless drill': [item('Makita DHP484 Cordless Combi Drill with 2x 5.0Ah Batteries for LXT', 189.00, 6)],
  // 29 Dec D1 sweep: 9 of the top 12 feed matches for "watch" were "Renata Watch Battery 357 (SR44W)" and kin — no
  // "for", so BATTERYFOR never saw them. "<searched word> battery" is the thing's spare.
  'watch': [item('Renata Watch Battery 357 (SR44W)', 14.82, 7), item('Timex Expedition Camper Watch', 40.74, 8)],
  'watch battery': [item('Renata Watch Battery 357 (SR44W)', 14.82, 9)],
};
globalThis.fetch = async (u) => {
  const s = String(u);
  if (s.includes('oauth2/token')) return new Response(JSON.stringify({ access_token: 'T', expires_in: 7200 }));
  const q = (new URL(s).searchParams.get('q') || '').toLowerCase();
  return new Response(JSON.stringify({ itemSummaries: answers[q] || [] }));
};
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const env = { EBAY_CLIENT_ID: 'id', EBAY_CLIENT_SECRET: 'secret', DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q) + '&area=SE15 4AB'), env)).json()).products || [];

const ps = (await s('ps5 dualsense controller')).filter(x => x.shop === 'eBay');
ok(ps.length === 3, 'nothing is removed: all 3 "ps5 dualsense controller" results stay (got ' + ps.length + ')');
ok(ps[0] && /Official/.test(ps[0].name) && !ps[0].accessory, 'the real controller comes first');
ok(ps.filter(x => /LIP1708|2x Battery/.test(x.name)).every(x => x.accessory), 'both "Battery For …" spares move below it (18:17 check, 28 Dec)');

const cb = (await s('car battery')).filter(x => x.shop === 'eBay');
ok(cb.length === 1 && !cb[0].accessory, 'searching "car battery" keeps a "Car Battery For Ford Fiesta" real');
const fl = (await s('fairy lights')).filter(x => x.shop === 'eBay');
ok(fl.length === 1 && !fl[0].accessory, '"Battery Operated … for Bedroom" fairy lights stay real (battery not followed by "for")');
const cd = (await s('cordless drill')).filter(x => x.shop === 'eBay');
ok(cd.length === 1 && !cd[0].accessory, 'a drill bundled "with 2x … Batteries for LXT" stays the real thing');

const wa = (await s('watch')).filter(x => x.shop === 'eBay');
ok(wa.length === 2 && /Timex/.test(wa[0].name) && !wa[0].accessory, 'the Timex watch comes first for "watch"');
ok(wa[1] && /Renata/.test(wa[1].name) && wa[1].accessory, 'the "Renata Watch Battery" moves below it (29 Dec D1 sweep)');
const wb = (await s('watch battery')).filter(x => x.shop === 'eBay');
ok(wb.length === 1 && !wb[0].accessory, 'searching "watch battery" keeps the Renata battery real');

// The lab's copy (api/lab/experiments/lib.js) follows the same rules: the Sandbox grades live results with it.
ok(isAccessory('New LIP1708 Battery For Sony PlayStation 5 PS5 DualSense Wireless Controller', ['ps5', 'dualsense', 'controller']), 'lab copy: the LIP1708 battery is a spare');
ok(isAccessory('2x Battery For Sony Playstation 5 PS5 DualSense Controller CFI-1015A CFI-ZCT1W', ['ps5', 'dualsense', 'controller']), 'lab copy: the 2x battery pack is a spare');
ok(!isAccessory('Bosch S4 Car Battery For Ford Fiesta 12V 60Ah', ['car', 'battery']), 'lab copy: a battery searched for by name is not');
ok(!isAccessory('Battery Operated Fairy Lights Warm White 100 LED', ['fairy', 'lights']), 'lab copy: battery-operated lights are not');
ok(isAccessory('Renata Watch Battery 357 (SR44W)', ['watch']), 'lab copy: a watch battery is a spare for "watch"');
ok(!isAccessory('Renata Watch Battery 357 (SR44W)', ['watch', 'battery']), 'lab copy: typing "watch battery" keeps it real');
ok(!isAccessory('Timex Expedition Camper Watch', ['watch']), 'lab copy: a real watch stays real');

console.log(`${pass} passed, ${fail} failed`);
