// Leak fixes from the 31 Dec 2026 02:5x D1 sweep (sprint run) of never-swept HOURLY_QUERIES (laptop, monitor, office
// chair, bluetooth speaker, printer ink, backpack, extension lead, board game ranked with the real worker over real
// feed rows; monitor, office chair, bluetooth speaker, backpack, extension lead and board game came back clean).
// 1) "printer ink" ranked "Epson ColorWorks D3800e dye ink label printer" (£1,456.76 — a printer, not ink) FIRST,
//    because every InkLab "printer ink refill Compatible" row (£12.06–£12.59), which IS printer ink, sat demoted
//    under the STATUS words "refill" and "compatible". Fix: a refill right after a searched word is the searched
//    thing in another form, and a "compatible" whose preceding words (skipping refill/cartridge) reach a searched
//    word only says third-party. Searching "printer" alone still demotes the refills.
// 2) "laptop" listed only things bought FOR a laptop as real: "Getac GMHDX7 laptop accessory Laptop handle" (£26.69,
//    FIRST), "CoreParts KIT384 laptop accessory Laptop HDD/SSD caddy" (£32.10, forgiven because "accessory" sat right
//    before the searched "Laptop"), "StarTech.com VESA Laptop Tray …" (£31.80) and "NATEC ASP Black Laptop
//    microphone" (£30.97). Fix: accessory, handle, tray, caddy, microphone join ACC, and "accessory" is a STATUS
//    word, never forgiven — a shop that writes "accessory" has said what the product is.
// In-memory SQLite; no network.
import { DatabaseSync } from 'node:sqlite';
import { isAccessory } from '../../lab/experiments/lib.js';
const { default: worker } = await import('../../worker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
CREATE VIRTUAL TABLE pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');`);
const rows = [
  // The 02:5x "printer ink" leak: the label printer, the demoted real refills, and the xTool ink that was already real.
  ['Epson ColorWorks D3800e dye ink label printer', 'Epson', 1456.76],
  ['InkLab E2991XL printer ink refill Compatible', 'INKLAB', 12.59],
  ['InkLab E502XL printer ink refill Compatible', 'INKLAB', 12.06],
  ['xTool Selected Apparel Printer Ink (500ml) Cyan', 'xTool', 60.37],
  // The 02:5x "laptop" leaks: all four passed as real laptops.
  ['Getac GMHDX7 laptop accessory Laptop handle', 'Getac', 26.69],
  ['CoreParts KIT384 laptop accessory Laptop HDD/SSD caddy', 'CoreParts', 32.10],
  ['StarTech.com VESA Laptop Tray - Adjustable Monitor Arm Laptop Tray', 'StarTech.com', 31.80],
  ['NATEC ASP Black Laptop microphone', 'NATEC', 30.97],
];
const insP = db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, url, stock, speed, dfee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
const insF = db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?, ?, ?, ?)');
rows.forEach(([name, brand, price], i) => { insP.run(i + 1, 'p' + (i + 1), 'IT-Supplies (UK)', name, brand, 'cat', price, 'https://t.test/' + (i + 1), '', 'tomorrow', 'Free delivery');
  insF.run(i + 1, name, brand, 'cat'); });
const env = { DB: { prepare(sql) { let a = []; const st = (() => { try { return db.prepare(sql); } catch { return null; } })(); return { bind(...x) { a = x; return this; }, async all() { if (!st) throw new Error('no table'); return { results: st.all(...a) }; }, async first() { return null; }, async run() { return {}; } }; } } };
const s = async q => (await (await worker.fetch(new Request('https://api.test/search?q=' + encodeURIComponent(q)), env)).json()).products || [];

// "printer ink": the refills and the xTool ink are real; both rank above the £1,456.76 label printer.
const ink = await s('printer ink');
const at = (list, part) => list.findIndex(p => p.name.includes(part));
ok(at(ink, 'E2991XL') >= 0 && !ink[at(ink, 'E2991XL')].accessory, 'InkLab printer ink refill is real for "printer ink"');
ok(at(ink, 'xTool') >= 0 && !ink[at(ink, 'xTool')].accessory, 'xTool Apparel Printer Ink stays real for "printer ink"');
ok(at(ink, 'E2991XL') < at(ink, 'ColorWorks') && at(ink, 'E502XL') < at(ink, 'ColorWorks'), 'real ink ranks above the £1,456.76 label printer');

// "printer": the refills are not printers, so they stay below the printer there.
const pr = await s('printer');
ok(pr[at(pr, 'E2991XL')].accessory, 'InkLab refill is still demoted for "printer" (ink was not searched)');
ok(!pr[at(pr, 'ColorWorks')].accessory, 'the label printer is real for "printer"');

// "laptop": all four 02:5x leaks are demoted now.
const lap = await s('laptop');
for (const part of ['Laptop handle', 'caddy', 'VESA Laptop Tray', 'microphone'])
  ok(lap[at(lap, part)].accessory, `"${part}" row is demoted for "laptop"`);

// The pinned 30 Dec STATUS evidence still holds, and the lab copy agrees with the live one.
ok(isAccessory('2 in 1 replacement game card slot tray holder', ['nintendo', 'switch', 'game']), 'Replacement Game Card Slot stays down for "nintendo switch game"');
ok(!isAccessory('inklab e2991xl printer ink refill compatible', ['printer', 'ink']), 'lab copy: the ink refill is real for "printer ink"');
ok(isAccessory('inklab e2991xl printer ink refill compatible', ['printer']), 'lab copy: the refill stays down for "printer"');
ok(isAccessory('coreparts kit384 laptop accessory laptop hdd/ssd caddy', ['laptop']), 'lab copy: the caddy stays down for "laptop"');
// Forgivenesses that must survive the STATUS change (the 00:1x over-demotion sweep's pinned shapes).
ok(!isAccessory('startech.com 2m (6.6ft) usb-c charging cable 2-pack', ['usb', 'c', 'cable']), 'lab copy: USB-C Charging Cable stays real for "usb c cable"');
ok(!isAccessory('belkin power bank 11k with retractable cable', ['power', 'bank']), 'lab copy: with-window still forgives');

console.log(`${pass} passed, ${fail} failed`);
