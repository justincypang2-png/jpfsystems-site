// Over-demotion fixes from the 31 Dec 2026 00:1x D1 sweep (sprint run) — the first sweep to hunt the OPPOSITE defect
// after a week of new demotion rules: real products wrongly moved below junk. Twelve demotion-risk queries (each
// searched word in or near the accessory list) were ranked with the real rules; four shapes of wrongly-demoted REAL
// products came back, sharing two causes, both fixed here and in lab/experiments/lib.js:
// 1) An accessory word right before a searched word DESCRIBES the searched thing:
//    - "usb c cable" demoted "StarTech.com 2m (6.6ft) USB-C Charging Cable 2-Pack. USB C Cable" (£16.03) and
//      "Manhattan Dual USB-C Charging Cable. 2m" (£20.17) for "charging" — the very cables the shopper wants.
//    - "phone case" demoted "Samsonite Airglow Mobile mobile phone case Sleeve case Black. Pink" (£31.90), two Hama
//      Sleeve cases and "Mobilis 044023 mobile phone case Pouch case Black" (£93.01) for "sleeve"/"pouch".
// 2) An accessory word just after "with" is something the product COMES WITH, not what it is:
//    - "power bank" demoted "Belkin Power Bank 11K with Retractable Cable" (£72.73) and the 22K (£103.56) for "cable".
//    - "bluetooth speaker" demoted "groov-e GVSP772BK Wave Duo Portable Bluetooth Speaker with Phone Stand" (£21.98).
// Plus one feature phrase: "wireless charging" says what a product does, so "eSTUFF ES641101 power bank Wireless
// charging Black" (£38.20) and "Apple MGPG4ZM/A power bank Wireless charging White" (£113.28) are real power banks.
// True accessories must STAY down: the same sweep correctly demoted every "Kettle Lead"/C13 cord for "kettle", all
// 26 Renata watch batteries for "watch", and "groov-e GVMP229 Sports Armband Phone Holder for Smartphones" (£19.25)
// for "phone case" — those shapes are pinned below. In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
import { isAccessory } from '../../lab/experiments/lib.js';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const rows = [
  // The power-bank shapes the sweep found, beside a plain real one.
  ['Belkin Power Bank 11K with Retractable Cable', 'Belkin', 72.73],
  ['eSTUFF ES641101 power bank Wireless charging Black', 'eSTUFF', 38.20],
  ['ANKER NANO POWER BANK 22.5W VIOLET', 'Anker', 36.22],
  // The usb-c-cable shapes, beside a plain real cable.
  ['StarTech.com 2m (6.6ft) USB-C Charging Cable 2-Pack. USB C Cable. USB', 'StarTech.com', 16.03],
  ['Logitech USB-C to USB-C Cable', 'Logitech', 12.00],
  // The phone-case shapes, beside a plain real case; the armband holder is a true accessory and stays down.
  ['Samsonite Airglow Mobile mobile phone case Sleeve case Black. Pink', 'Samsonite', 31.90],
  ['Mobilis 044023 mobile phone case Pouch case Black', 'Mobilis', 93.01],
  ['Hama Frame mobile phone case Flip case White', 'Hama', 25.00],
  // Live, this row only matches "phone case" through its category column ("Mobile Phone Cases"), so the fixture carries it.
  ['groov-e GVMP229 Sports Armband Phone Holder for Smartphones up to 6.7', 'GROOV-E', 19.25, 'Mobile Phone Cases'],
  // The speaker shape: a real speaker sold with a stand.
  ['groov-e GVSP772BK Wave Duo Portable Bluetooth Speaker with Phone Stand', 'GROOV-E', 21.98],
  ['Sony SRS-XB100 - Wireless Bluetooth Portable Speaker. Durable IP67', 'Sony', 45.00],
  // True accessories that must stay demoted: the kettle lead/cord shapes and a watch battery, beside the real things.
  ['Origin Storage C13 (Kettle) to UK Power Cord', 'Origin Storage', 17.48],
  ['Breville VKT257 BOLD KETTLE WHITE', 'Breville', 32.00],
  ['Renata Watch Battery 357 (SR44W)', 'Renata', 14.82],
  ['Timex Expedition Camper Watch', 'Timex', 40.74],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, price, cat = 'cat'], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, cat, price, 'https://t.test/' + (i + 1), '', 'tomorrow', 'Free delivery');
  insF.run(i + 1, name, brand, cat); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

const pb = await s('power bank');
console.log('power bank ->', pb.map(p => `${p.name.slice(0, 40)}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(pb.some(p => /Belkin/.test(p.name) && !p.accessory), 'a power bank WITH a retractable cable is a real power bank (00:1x sweep: £72.73, demoted before)');
ok(pb.some(p => /eSTUFF/.test(p.name) && !p.accessory), 'a power bank with wireless charging is a real power bank (00:1x sweep: £38.20, demoted before)');
ok(pb.some(p => /ANKER/.test(p.name) && !p.accessory), 'a plain power bank stays real');

const uc = await s('usb c cable');
console.log('usb c cable ->', uc.map(p => `${p.name.slice(0, 40)}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(uc.some(p => /StarTech/.test(p.name) && !p.accessory), 'a USB-C CHARGING CABLE is the cable the shopper searched (00:1x sweep: £16.03, demoted before)');
ok(uc.some(p => /Logitech/.test(p.name) && !p.accessory), 'a plain USB-C cable stays real');

const pc = await s('phone case');
console.log('phone case ->', pc.map(p => `${p.name.slice(0, 40)}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(pc.some(p => /Samsonite/.test(p.name) && !p.accessory), 'a SLEEVE case is a phone case (00:1x sweep: £31.90, demoted before)');
ok(pc.some(p => /Mobilis/.test(p.name) && !p.accessory), 'a POUCH case is a phone case (00:1x sweep: £93.01, demoted before)');
ok(pc.some(p => /Armband/.test(p.name) && p.accessory), 'a phone HOLDER stays demoted: it holds the phone, it is not a case');

const sp = await s('bluetooth speaker');
ok(sp.some(p => /Wave Duo/.test(p.name) && !p.accessory), 'a speaker WITH a phone stand is a real speaker (00:1x sweep: £21.98, demoted before)');

const ke = await s('kettle');
console.log('kettle ->', ke.map(p => `${p.name.slice(0, 40)}${p.accessory ? ' (accessory)' : ''}`).join(' / '));
ok(ke[0] && /Breville/.test(ke[0].name) && !ke[0].accessory, 'the real kettle still comes first');
ok(ke.some(p => /Power Cord/.test(p.name) && p.accessory), 'a kettle power cord stays demoted: the accessory word sits AFTER the searched one');

const wa = await s('watch');
ok(wa.some(p => /Renata/.test(p.name) && p.accessory), 'a watch battery stays demoted (THINGBATT is untouched by the new exceptions)');
ok(wa[0] && /Timex/.test(wa[0].name), 'the real watch still comes first');

// The lab copy carries the same two shapes and the feature phrase.
ok(!isAccessory('Belkin Power Bank 11K with Retractable Cable', ['power', 'bank']), 'lab copy: with-cable power bank is real');
ok(!isAccessory('eSTUFF ES641101 power bank Wireless charging Black', ['power', 'bank']), 'lab copy: wireless-charging power bank is real');
ok(!isAccessory('StarTech.com 2m (6.6ft) USB-C Charging Cable 2-Pack. USB C Cable. USB', ['usb', 'c', 'cable']), 'lab copy: a charging cable is the searched cable');
ok(!isAccessory('Samsonite Airglow Mobile mobile phone case Sleeve case Black. Pink', ['phone', 'case']), 'lab copy: a sleeve case is a phone case');
ok(!isAccessory('groov-e GVSP772BK Wave Duo Portable Bluetooth Speaker with Phone Stand', ['bluetooth', 'speaker']), 'lab copy: a speaker with a stand is a speaker');
ok(isAccessory('Origin Storage C13 (Kettle) to UK Power Cord', ['kettle']), 'lab copy: a kettle cord stays an accessory');
ok(isAccessory('groov-e GVMP229 Sports Armband Phone Holder for Smartphones up to 6.7', ['phone', 'case']), 'lab copy: a phone holder stays an accessory for "phone case"');
ok(isAccessory('Targus CityGear backpack Casual backpack Black', ['laptop']), 'lab copy: a backpack stays an accessory for "laptop"');
ok(isAccessory('Wireless Charging Pad for iPhone', ['iphone']), 'lab copy: a wireless charging PAD still moves down — only the feature phrase is forgiven');
ok(isAccessory('Nintendo For Nintendo Switch Lite Console | Replacement Game Card Slot', ['nintendo', 'switch', 'game']), 'lab copy: a status word (replacement) before a searched word is never forgiven');

console.log(`${pass} passed, ${fail} failed`);
