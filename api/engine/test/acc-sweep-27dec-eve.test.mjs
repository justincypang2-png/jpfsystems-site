// Leaks found in the 27 Dec 2026 17:55 live sweep. (1) "office chair" listed "Memory Foam Lumbar Back Support Cushion
// Pillow for Office Chair Car Seat Black" (£11.86) 7th of 8 — a cushion goes ON a chair, so cushion and pillow move
// below the real things (never removed); real cushions and pillows searched for by name stay real. (2) "water bottle"
// filled 4 of its top 8 with printer bottles ("Data Direct Kyocera TA6500 6550 Waste Toner Bottle" £22.85, "Alphacool
// 14467 … Filling bottle" £11.99, two InkLab ink bottles) because the two-word most-words fallback needed only
// ceil(2/2) = 1 word — the head — so "water" was ignored. A two-word search now needs both words in the feeds; the
// three-word fallback ("hot water bottle", 20 Dec) keeps working. eBay's API is mocked; no network.
import { DatabaseSync } from 'node:sqlite';
import { isAccessory } from '../../lab/experiments/lib.js';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const iso = d => new Date(Date.now() + d * 864e5).toISOString();
const item = (title, price, n) => ({ title, price: { value: String(price) }, itemWebUrl: 'https://www.ebay.co.uk/itm/' + n, seller: { username: 's' + n }, shippingOptions: [{ shippingCost: { value: '0.00' }, maxEstimatedDeliveryDate: iso(1) }] });
const answers = {
  'office chair': [item('Memory Foam Lumbar Back Support Cushion Pillow for Office Chair Car Seat Black', 11.86, 1),
    item('Ergonomic Mesh Office Chair with Adjustable Arms Black', 89.99, 2)],
  'cushion': [item('Scatter Cushion 45x45cm Velvet Teal with Insert', 12.99, 3)],
  'pillow': [item('Silentnight Deep Sleep Pillow Pair Hotel Quality', 14.99, 4)],
  'memory foam pillow': [item('Memory Foam Pillow Orthopaedic Contour Neck Support', 19.99, 5)],
};
globalThis.fetch = async (u) => {
  const s = String(u);
  if (s.includes('oauth2/token')) return new Response(JSON.stringify({ access_token: 'T', expires_in: 7200 }));
  const q = (new URL(s).searchParams.get('q') || '').toLowerCase();
  return new Response(JSON.stringify({ itemSummaries: answers[q] || [] }));
};
// Feeds stand-in with real FTS: holds printer bottles (one word of "water bottle" each), a real hot water bottle
// (so the 3-word fallback still has something to find) and a thermostat that must not pass for one.
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const put = db.prepare("INSERT INTO products (id, shop, name, brand, cat, price, url, stock, speed, barcode) VALUES (?, ?, ?, '', '', ?, ?, 'in', 'later', '')");
const fts = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
let rid = 0;
const feed = (name, price) => { put.run('p' + ++rid, 'IT-Supplies (UK)', name, price, 'https://t.test/' + rid); fts.run(rid, name, '', ''); };
feed('Data Direct Kyocera TA6500 6550 Waste Toner Bottle Waste Toner Bottle', 22.85);
feed('Alphacool 14467 computer cooling system part/accessory Filling bottle', 11.99);
feed('InkLab Bottle-Magenta Compatible', 12.19);
feed('Hotties Classic Hot Water Bottle Cream Knitted Cover', 14.99);
feed('tado Wireless Smart Thermostat with Hot Water Control Starter Kit V3+', 156.17);
const env = { EBAY_CLIENT_ID: 'id', EBAY_CLIENT_SECRET: 'secret', DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q) + '&area=SE15 4AB'), env)).json()).products || [];

const oc = (await s('office chair')).filter(x => x.shop === 'eBay');
ok(oc.length === 2, 'nothing is removed: both "office chair" results stay (got ' + oc.length + ')');
ok(oc[0] && /Ergonomic Mesh/.test(oc[0].name) && !oc[0].accessory, 'the real chair comes first');
ok(oc[1] && /Cushion Pillow/.test(oc[1].name) && oc[1].accessory, 'the lumbar cushion moves below it (17:55 sweep, 27 Dec)');

const cu = (await s('cushion')).filter(x => x.shop === 'eBay');
ok(cu.length === 1 && !cu[0].accessory, 'searching for a cushion keeps cushions real');
const pi = (await s('pillow')).filter(x => x.shop === 'eBay');
ok(pi.length === 1 && !pi[0].accessory, 'searching for a pillow keeps pillows real');
const mf = (await s('memory foam pillow')).filter(x => x.shop === 'eBay');
ok(mf.length === 1 && !mf[0].accessory, 'a "memory foam pillow" search keeps the pillow real');

const wb = (await s('water bottle')).filter(x => x.shop !== 'eBay');
ok(wb.length === 1 && /Hotties/.test(wb[0].name), '"water bottle" keeps the one feed row with both words (got ' + wb.map(x => x.name).join('; ') + ')');
ok(!wb.some(x => /Toner|Filling|InkLab/.test(x.name)), 'the one-word printer bottles stay out of "water bottle" (17:55 sweep, 27 Dec)');

const gb = (await s('glass bottle')).filter(x => x.shop !== 'eBay');
ok(gb.length === 0, 'a two-word search with no both-word feed row shows nothing, not every "bottle" (got ' + gb.map(x => x.name).join('; ') + ')');

const hwb = (await s('hot water bottle')).filter(x => x.shop !== 'eBay');
ok(hwb.length === 1 && /Hotties/.test(hwb[0].name), 'the three-word fallback still finds the real hot water bottle (got ' + hwb.map(x => x.name).join('; ') + ')');
ok(!hwb.some(x => /Thermostat/.test(x.name)), 'the thermostat ("hot" + "water", no "bottle") still stays out');

// The lab's copy (api/lab/experiments/lib.js) follows the same rules: the Sandbox grades live results with it.
ok(isAccessory('Memory Foam Lumbar Back Support Cushion Pillow for Office Chair Car Seat Black', ['office', 'chair']), 'lab copy: the lumbar cushion is an accessory');
ok(!isAccessory('Scatter Cushion 45x45cm Velvet Teal', ['cushion']), 'lab copy: a cushion searched for by name is not');
ok(!isAccessory('Memory Foam Pillow Orthopaedic Contour', ['memory', 'foam', 'pillow']), 'lab copy: a pillow searched for by name is not');

console.log(`${pass} passed, ${fail} failed`);
