// Leak left by the 17:55 live sweep on 27 Dec 2026 (logged that evening): "printer ink" listed whole inkjet printers
// (Epson C11CK77401BM inkjet printer £572.83, Canon PIXMA PRO-200s photo printer Inkjet £512.51) because the feeds
// MATCH used a prefix star — "ink"* matched "inkjet". pfts stems with porter (api/schema.sql), so whole-word terms
// still find plurals ("kettles" for "kettle") and the star only added compound swallows; it is gone. eBay's API is
// mocked; no network.
import { DatabaseSync } from 'node:sqlite';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
globalThis.fetch = async (u) => {
  const s = String(u);
  if (s.includes('oauth2/token')) return new Response(JSON.stringify({ access_token: 'T', expires_in: 7200 }));
  return new Response(JSON.stringify({ itemSummaries: [] }));
};
// Feeds stand-in with the real tokenizer (porter unicode61, as api/schema.sql creates pfts): the two whole printers the
// 17:55 sweep flagged, two real inks, a plural kettle and a fancy-dress costume (the same swallow: "fan"* ate "fancy").
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const put = db.prepare("INSERT INTO products (id, shop, name, brand, cat, price, url, stock, speed, barcode) VALUES (?, ?, ?, '', '', ?, ?, 'in', 'later', '')");
const fts = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
let rid = 0;
const feed = (name, price) => { put.run('p' + ++rid, 'IT-Supplies (UK)', name, price, 'https://t.test/' + rid); fts.run(rid, name, '', ''); };
feed('Epson C11CK77401BM inkjet printer', 572.83);
feed('Canon PIXMA PRO-200s photo printer Inkjet 4800 x 2400 DPI Wi-Fi', 512.51);
feed('InkLab E2991XL printer ink refill Compatible', 12.59);
feed('Canon PGI-35BK Black Printer Ink Cartridge', 14.54);
feed('Russell Hobbs Quiet Boil Kettles 1.7L Black', 32.99);
feed('Deluxe Pirate Fancy Dress Costume Adult', 19.99);
feed("groov-e GVBT595BE Kidz Bluetooth Wireless Children's Headphones", 24.99);
const env = { EBAY_CLIENT_ID: 'id', EBAY_CLIENT_SECRET: 'secret', DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q) + '&area=SE15 4AB'), env)).json()).products || [];

const pi = await s('printer ink');
ok(pi.length === 2 && pi.every(x => /refill|Cartridge/.test(x.name)), '"printer ink" shows the two real inks, nothing else (got ' + pi.map(x => x.name).join('; ') + ')');
ok(!pi.some(x => /inkjet|Inkjet/.test(x.name)), 'the whole inkjet printers stay out: "ink" no longer swallows "inkjet" (17:55 sweep, 27 Dec)');

const ke = await s('kettle');
ok(ke.length === 1 && /Kettles/.test(ke[0].name), 'porter still finds the plural: "kettle" matches "Kettles" with no prefix star');

const fan = await s('desk fan');
ok(fan.length === 0, '"fan" no longer swallows "Fancy Dress" (got ' + fan.map(x => x.name).join('; ') + ')');

const kh = await s('kids headphones');
ok(kh.length === 1 && /Kidz/.test(kh[0].name), '"kids headphones" still finds the groov-e Kidz children\'s headphones via the kidz/children synonyms (got ' + kh.map(x => x.name).join('; ') + ')');

console.log(`${pass} passed, ${fail} failed`);
