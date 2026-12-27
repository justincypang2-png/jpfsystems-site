// Leaks found in the 27 Dec 2026 trials move below the real things (never removed): "Alhamdulillah New Arrival Pram
// Card" (£4.00) topped the 12:18 "pram" trial's results, "Power Functions All Parts Technic Motor Remote Receiver
// Battery Box Fit For Lego" (£5.64) passed for a real set in the 10:17 "lego" trial, and "PME Golf Cake Topper Set"
// (£9.00) passed for golf in the 12:18 probe (football likewise at 05:17). Real memory cards, greeting cards searched
// for by name, mattress toppers searched by name and a "Slim Fit Formal Shirt" all stay real. eBay's API is mocked; no network.
import { DatabaseSync } from 'node:sqlite';
import { isAccessory } from '../../lab/experiments/lib.js';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const iso = d => new Date(Date.now() + d * 864e5).toISOString();
const item = (title, price, n) => ({ title, price: { value: String(price) }, itemWebUrl: 'https://www.ebay.co.uk/itm/' + n, seller: { username: 's' + n }, shippingOptions: [{ shippingCost: { value: '0.00' }, maxEstimatedDeliveryDate: iso(1) }] });
const answers = {
  'pram': [item('Alhamdulillah New Arrival Pram Card', 4.00, 1),
    item('Silver Cross Reef Pram and Pushchair Earth', 495, 2)],
  'lego': [item('Power Functions All Parts Technic Motor Remote Receiver Battery Box Fit For Lego', 5.64, 3),
    item('LEGO Technic 42151 Bugatti Bolide Building Set', 39.99, 4)],
  'golf': [item('PME Golf Cake Topper Set', 9.00, 5),
    item('Titleist Pro V1 Golf Balls White - One Dozen', 44.99, 6)],
  'sandisk': [item('SanDisk Ultra 64GB SDXC Memory Card 140MB/s', 12.49, 7)],
  'birthday card': [item('Happy Birthday Greeting Card with Floral Design', 3.50, 8)],
  'shirt': [item('Mens Slim Fit Formal Shirt White Cotton', 24.99, 9)],
  'mattress topper': [item('SilentNight Heat Genie Double Mattress Topper', 89, 10)],
  'mattress': [item('SilentNight Heat Genie Double Mattress Topper', 89, 11),
    item('Silentnight Miracoil Memory Double Mattress', 319, 12)],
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

const p = (await s('pram')).filter(x => x.shop === 'eBay');
ok(p.length === 2, 'nothing is removed: both "pram" results stay (got ' + p.length + ')');
ok(p[0] && /Silver Cross/.test(p[0].name) && !p[0].accessory, 'the real pram comes first');
ok(p[1] && /New Arrival Pram Card/.test(p[1].name) && p[1].accessory, 'the greeting card moves below it (12:18 trial, 27 Dec)');

const l = (await s('lego')).filter(x => x.shop === 'eBay');
ok(l[0] && /Bugatti Bolide/.test(l[0].name) && !l[0].accessory, 'the real Lego set comes first');
ok(l[1] && /Fit For Lego/.test(l[1].name) && l[1].accessory, 'the "Fit For Lego" battery box moves below it (10:17 trial, 27 Dec)');

const g = (await s('golf')).filter(x => x.shop === 'eBay');
ok(g[0] && /Titleist/.test(g[0].name) && !g[0].accessory, 'the real golf balls come first');
ok(g[1] && /Cake Topper/.test(g[1].name) && g[1].accessory, 'the cake topper moves below them (12:18 probe, 27 Dec)');

const sd = (await s('sandisk')).filter(x => x.shop === 'eBay');
ok(sd.length === 1 && !sd[0].accessory, 'a memory card stays real: "card" alone marks nothing');

const bc = (await s('birthday card')).filter(x => x.shop === 'eBay');
ok(bc.length === 1 && !bc[0].accessory, 'searching for a birthday card keeps greeting cards real');

const f = (await s('shirt')).filter(x => x.shop === 'eBay');
ok(f.length === 1 && !f[0].accessory, 'a "Slim Fit Formal Shirt" stays real ("for" runs into "formal")');

const mt = (await s('mattress topper')).filter(x => x.shop === 'eBay');
ok(mt.length === 1 && !mt[0].accessory, 'searching for a mattress topper keeps toppers real');

const m = (await s('mattress')).filter(x => x.shop === 'eBay');
ok(m[0] && /Miracoil/.test(m[0].name) && !m[0].accessory, 'the real mattress comes first');
ok(m[1] && /Topper/.test(m[1].name) && m[1].accessory, 'the topper moves below it');

// The lab's copy (api/lab/experiments/lib.js) follows the same rules: the Sandbox grades live results with it.
ok(isAccessory('Alhamdulillah New Arrival Pram Card', ['pram']), 'lab copy: the pram card is an accessory');
ok(!isAccessory('Transcend SD Card SDXC/SDHC Class 10 UHS-I 16GB', ['transcend']), 'lab copy: a memory card is not');
ok(isAccessory('Power Functions All Parts Technic Motor Remote Receiver Battery Box Fit For Lego', ['lego']), 'lab copy: "Fit For Lego" is an accessory');
ok(isAccessory('PME Golf Cake Topper Set', ['golf']), 'lab copy: the cake topper is an accessory');
ok(!isAccessory('Mens Slim Fit Formal Shirt White Cotton', ['shirt']), 'lab copy: a Slim Fit Formal Shirt is real');

console.log(`${pass} passed, ${fail} failed`);
