// Accessories that passed for the product in the 26 Dec 2026 hourly selfCheck trials move below the real things
// (never removed): three leather belts led the 22:17 "jeans" results, keyboard stickers and LCD screen adhesive strips
// passed for a laptop (12:17), a heat-sink back plate pad for an iphone (14:17) and a milk-hose cleaning brush for a
// coffee machine (17:17). A belt sander stays a real sander. eBay's API is mocked; no network.
// 27 Dec: "Battery Charge Tool DC2017 Activation …" led the 00:17 "watch" trial, so "activation" marks a repair tool too.
import { DatabaseSync } from 'node:sqlite';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const iso = d => new Date(Date.now() + d * 864e5).toISOString();
const item = (title, price, n) => ({ title, price: { value: String(price) }, itemWebUrl: 'https://www.ebay.co.uk/itm/' + n, seller: { username: 's' + n }, shippingOptions: [{ shippingCost: { value: '0.00' }, maxEstimatedDeliveryDate: iso(1) }] });
const answers = {
  'jeans': [item('Mens PU Leather Belts With Buckle - 100% Genuine Full Grain For Jeans Trousers', 6.96, 1),
    item('Levi\u2019s 501 Original Fit Jeans Dark Stonewash', 45, 2)],
  'laptop': [item('Laptop Keyboard Stickers English Deutsch French Spanish Alphabet Layout', 4.16, 3),
    item('Laptop LCD Screen Adhesive Strips Double-Sided Easy Pull Tape 10Pcs Universal', 1.19, 4),
    item('HP 15.6 inch Laptop 8GB RAM 256GB SSD Windows 11', 329, 5)],
  'iphone': [item('LCD Heat Sink Back Plate Pad for iPhone XR', 17.81, 6), item('Apple iPhone 13 128GB Blue Unlocked', 379, 7)],
  'coffee machine': [item('3PCS Silicone Milk Hose Cleaning Brush Tube For Siemens EQ6 Coffee Machine Set', 6.83, 8),
    item('De\u2019Longhi Magnifica S Bean to Cup Coffee Machine', 299, 9)],
  'sander': [item('Makita 9911 Belt Sander 650W 240V', 119, 10)],
  'watch': [item('Battery Charge Tool DC2017 Activation For iPhone 6 to 13 Watch 1 to 6 Android', 29, 11),
    item('Casio F-91W Classic Digital Watch Black', 12.99, 12)],
  'water bottle': [item('Long Handle Water Bottle Cleaning Brush Silicone Bottle Brush with Straw Brush', 5.87, 13),
    item('Chilly\u2019s 500ml Stainless Steel Water Bottle Matte Black', 22, 14)],
  'desk lamp': [item('Brushed Chrome Desk Lamp with Adjustable Arm', 24.99, 15)],
  'candle': [item('Osram LED Filament 4.8w (40w) E27 Candle Bulb - Warm White', 16.66, 16),
    item('Yankee Candle Clean Cotton Large Jar Scented Candle', 24.99, 17)],
  'light bulb': [item('Osram LED Filament Light Bulb E27 4.8w Warm White', 4.99, 18)],
  'daffodil': [item('Daffodil Bulbs Mixed Spring Flowering x 25', 9.99, 19)],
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

const j = (await s('jeans')).filter(p => p.shop === 'eBay');
ok(j.length === 2, 'nothing is removed: both "jeans" results stay (got ' + j.length + ')');
ok(j[0] && /501 Original/.test(j[0].name) && !j[0].accessory, 'the real jeans come first');
ok(j[1] && /Belts With Buckle/.test(j[1].name) && j[1].accessory, 'the belt moves below them (22:17 trial, 26 Dec)');

const l = (await s('laptop')).filter(p => p.shop === 'eBay');
ok(l[0] && /HP 15.6/.test(l[0].name) && !l[0].accessory, 'the real laptop comes first');
ok(l.filter(p => p.accessory).length === 2, 'the keyboard stickers and the LCD adhesive strips move below it (12:17 trial)');

const i = (await s('iphone')).filter(p => p.shop === 'eBay');
ok(i[0] && /Apple iPhone 13/.test(i[0].name) && !i[0].accessory, 'the real iPhone comes first');
ok(i[1] && /Heat Sink Back Plate Pad/.test(i[1].name) && i[1].accessory, 'the heat-sink back plate pad moves below it (14:17 trial)');

const c = (await s('coffee machine')).filter(p => p.shop === 'eBay');
ok(c[0] && /Magnifica/.test(c[0].name) && !c[0].accessory, 'the real coffee machine comes first');
ok(c[1] && /Milk Hose/.test(c[1].name) && c[1].accessory, 'the milk-hose cleaning brush moves below it (17:17 trial)');

const m = (await s('sander')).filter(p => p.shop === 'eBay');
ok(m.length === 1 && !m[0].accessory, 'a belt sander is a real sander, not a clothing accessory');

const w = (await s('watch')).filter(p => p.shop === 'eBay');
ok(w.length === 2, 'nothing is removed: both "watch" results stay (got ' + w.length + ')');
ok(w[0] && /Casio F-91W/.test(w[0].name) && !w[0].accessory, 'the real watch comes first');
ok(w[1] && /Battery Charge Tool/.test(w[1].name) && w[1].accessory, 'the battery activation tool moves below it (00:17 trial, 27 Dec)');

// 00:17 "water bottle" trial on 26 Dec: a long-handle cleaning brush passed for a water bottle.
const b = (await s('water bottle')).filter(p => p.shop === 'eBay');
ok(b.length === 2, 'nothing is removed: both "water bottle" results stay (got ' + b.length + ')');
ok(b[0] && /Chilly/.test(b[0].name) && !b[0].accessory, 'the real water bottle comes first');
ok(b[1] && /Cleaning Brush/.test(b[1].name) && b[1].accessory, 'the bottle cleaning brush moves below it (00:17 trial, 26 Dec)');

// "Brushed" must not trip the new word: a brushed chrome desk lamp is the real thing.
const d = (await s('desk lamp')).filter(p => p.shop === 'eBay');
ok(d.length === 1 && !d[0].accessory, 'a brushed chrome desk lamp stays a real desk lamp');

// 02:17 "scented candle" trial on 26 Dec: an Osram E27 LED candle bulb passed for a candle. Only a name that also
// reads as a light bulb (led, filament, cap code) counts; bulbs stay real for bulb, light and lamp searches, and
// daffodil bulbs are never light bulbs.
const sc = (await s('candle')).filter(p => p.shop === 'eBay');
ok(sc.length === 2, 'nothing is removed: both "candle" results stay (got ' + sc.length + ')');
ok(sc[0] && /Yankee/.test(sc[0].name) && !sc[0].accessory, 'the real candle comes first');
ok(sc[1] && /E27 Candle Bulb/.test(sc[1].name) && sc[1].accessory, 'the LED candle bulb moves below it (02:17 trial, 26 Dec)');
const lb = (await s('light bulb')).filter(p => p.shop === 'eBay');
ok(lb.length === 1 && !lb[0].accessory, 'an LED bulb is the real thing for "light bulb"');
const df = (await s('daffodil')).filter(p => p.shop === 'eBay');
ok(df.length === 1 && !df[0].accessory, 'daffodil bulbs are the real thing for "daffodil"');
console.log(`${pass} passed, ${fail} failed`);
