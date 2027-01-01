// Tests for the Sandbox's "a spare part is not the thing" rule (laptop batteries, keyboards and memory in a laptop search).
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
import exp, { partOf, PROBES } from '../../lab/experiments/parts-not-products.js';
import { EXPERIMENTS } from '../../lab/experiments/index.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } };
const L = ['laptop'];

// Parts, with real Vefra Direct names read from tracked_products in the 11:35 R&D run on 14 Dec.
ok(partOf('DELL 51R71 laptop spare part Battery', L) === 'spare part', 'a "spare part" says so outright');
ok(partOf('BTI Replacement Laptop Battery for LENOVO T14 Gen3 AMD (39Wh)', L) === 'battery', 'a laptop battery is a part');
ok(partOf('Crucial 32GB DDR5 5600MT/s CL46 SODIMM Laptop Memory - CT32G56C46S5', L) === 'memory', 'laptop memory is a part');
ok(partOf('Targus 4Vu Magnetic Privacy Screen for 14” Laptops (16:10)', L) === 'privacy', 'a privacy screen for laptops is a part ("for", then the searched word, plural)');
ok(partOf('TECKNET Laptop Cooling Pad, Laptop Cooler with 9 Quiet Fans at 2600RPM', L) === 'cooling', 'a cooling pad is not a laptop');
ok(partOf('UK Keyboard for Lenovo IdeaPad 5 Laptop', L) === 'keyboard', 'a keyboard for a laptop is a part');
ok(partOf('Makita 18V Battery for Cordless Drill', ['cordless', 'drill']) === 'battery', 'a drill battery is not a drill');
ok(partOf('Sustainable Toothbrush Heads, Pack of 3', ['electric', 'toothbrush']) === 'heads', 'toothbrush heads are not a toothbrush');
ok(partOf('Vacuum Cleaner Hose 32mm', ['vacuum', 'cleaner']) === 'hose', 'a hose is not a vacuum cleaner');
// 02:17 trial, 15 Dec, "printer ink": ink cartridges are the ink itself, not a part
const PI = ['printer', 'ink'];
ok(partOf('Canon PGI-72 Ink Cartridges', PI) === null, 'ink cartridges are printer ink (real 02:17 name)');
ok(partOf('Brother LC3211C ink cartridge 1 pc(s) Original Standard Yield Cyan', PI) === null, 'one ink cartridge is printer ink (real 02:17 name)');
ok(partOf('Ink Cartridges for Canon Printer, Black', PI) === null, 'ink cartridges for a printer are still printer ink (rule b)');
ok(partOf('HP 305A Toner Cartridge', ['toner']) === null, 'a toner cartridge is toner');
ok(partOf('Epson Printer Cartridges Multipack', ['printer']) === 'cartridges', 'for "printer" alone, cartridges are still not a printer');
// 05:17 trial, 17 Dec, "nintendo switch game": a game cartridge is the game, not a part
ok(partOf('Fangamer Stardew Valley Nintendo Switch Game cartridge tested working fast post', ['nintendo', 'switch', 'game']) === null, 'a game cartridge is the game (real 05:17 name)');
ok(partOf('Pokemon Red Game Boy Games Cartridge', ['game', 'boy', 'games']) === null, 'game cartridges for a games search are games');

// Real things that name their parts, which must stay.
ok(partOf('Acer TravelMate X X2 14 laptop (TMX214-52) - Intel Core 5, 16GB RAM, 512GB SSD, 14inch 120Hz WUXGA display, Windows 11 Pro', L) === null, 'a laptop listing its RAM and SSD stays');
ok(partOf('PREMIUM REFURBISHED Dell Latitude 5520 Intel Core i5 1145G7 11th Gen Laptop, 15.6 Inch Full HD 1080p Screen, 16GB RAM, 256GB SSD', L) === null, 'a laptop listing its screen stays');
ok(partOf('ASUS ProArt P16 Laptop 40.6 cm (16") Touchscreen WQUXGA 128 GB LPDDR5x-SDRAM 2 TB SSD Windows 11 Home Black QWERTY UK English', L) === null, 'touchscreen and SDRAM are not part words');
ok(partOf('HP 15 Laptop with Backlit Keyboard', L) === null, '"with" a keyboard: still a laptop');
ok(partOf('Makita DHP482 Cordless Drill with 2 Batteries and Charger', ['cordless', 'drill']) === null, 'a drill that comes with batteries stays');
ok(partOf('Anker Power Bank Battery Pack 20000mAh', ['power', 'bank']) === null, 'a battery pack is a product, not a part');
ok(partOf('FireAngel Smoke Alarm Battery Powered', ['smoke', 'alarm']) === null, '"battery powered" describes the product');
ok(partOf('Laptop Battery 6 Cell', ['laptop', 'battery']) === null, 'a searched part word never counts');
ok(partOf('JBL Bluetooth Speaker Flip 6', ['bluetooth', 'speaker']) === null, 'a searched speaker is the thing');
ok(partOf('Philips Sonicare 3100 Electric Toothbrush', ['electric', 'toothbrush']) === null, 'a real toothbrush stays');
ok(partOf('2200W Pro Hair Dryer Concentrator Nozzle Included for Home Salon Hair Styling', ['hair', 'dryer']) === null, 'a dryer with a nozzle included stays (16:17 trial, 14 Dec)');
ok(partOf('Professional Hair dryer Nozzle Low Noise 2200w Ionic Blow Dryerwith Diffuser Red', ['hair', 'dryer']) === null, 'a name that says "dryer" again as the thing stays (16:17 trial, 14 Dec)');
ok(partOf('Hair Dryer Nozzle Attachment Universal for Dyson Hair Dryer', ['hair', 'dryer']) === 'nozzle', 'a nozzle "for" a hair dryer is still a part');
ok(partOf('Laptop Battery for Dell Latitude Laptop', L) === 'battery', 'a repeat after "for" keeps it a part');
ok(partOf('Electric Toothbrush Heads Fit For Oral B Electric Toothbrush', ['electric', 'toothbrush']) === 'heads', 'a repeat after "fit for" keeps it a part');
ok(partOf('AA Batteries Included', ['aa']) === null, '"batteries included" is not a part');
// Real Vefra Direct names checked in the 19:35 R&D run, 14 Dec: a camera battery that says "pack" is still a battery.
ok(partOf('Fujifilm NP-W126S Rechargeable Camera Battery Pack', ['camera']) === 'battery', 'a camera battery pack is not a camera');
ok(partOf('PRAKTICA NP-45 Rechargeable Battery Pack for WP240 Z250 Z212 & Fuji Cameras', ['camera']) === 'battery', 'a battery pack "for" cameras is a part');
ok(partOf('Anker 10000mAh Portable Battery Pack', ['portable', 'charger']) === null, 'a portable battery pack is the thing for "portable charger"');
ok(partOf('Panasonic Lumix DC-TZ99 Super Zoom Digital Camera, 4K Ultra HD, 20.3MP, 30x Optical Zoom, Wi-Fi, Bluetooth, 3” LCD Tiltable Touch Screen, Black', ['camera']) === null, 'a camera listing its LCD screen stays');
ok(partOf('Reolink Go Series 2K Battery 4G LTE Outdoor Security Camera with Solar Panel', ['camera']) === null, 'a battery camera stays');
ok(partOf('', L) === null && partOf('Laptop Battery', []) === null, 'empty name or search: nothing');

// The whole run with a stubbed live search and a small Vefra Direct database for the probe.
const db = new DatabaseSync(':memory:');
for (const s of readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(x => x.trim()).filter(Boolean)) db.exec(s);
const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); } }; } };
const at = d => new Date(Date.now() - d * 864e5).toISOString();
db.prepare("INSERT INTO shop_routes (id, name, site, delivery, cutoff, fee) VALUES ('ls', 'Laptop Shop', 'https://ls.test', 'next_day', '14:00', '£3.95')").run();
const add = (id, name, price) => db.prepare('INSERT INTO tracked_products (id, shop, name, price, stock, url, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, 'ls', name, price, 'in', 'https://ls.test/p/' + id, at(3), at(0));
// 29 Dec 2026: the probe row was "BTI Laptop Battery for Dell Latitude", but "battery for" became an accessory word that
// day (the 18:17 "ps5 dualsense controller" check on 28 Dec found £14 batteries passing for the controller), so Vefra
// Direct now leaves that name out before the probe sees it. Later that day "laptop battery" (the searched word, then
// battery) became one too — the D1 sweep found "Renata Watch Battery" filling the "watch" results — so the 6-cell
// stand-in moved on as well. Laptop memory is still a part by word order (rule a) and not an accessory ("sodimm" is,
// so the name here leaves it out), keeping the probe mechanism itself tested.
add('ls:1', 'Lenovo IdeaPad Slim 3 Laptop 16GB RAM', 449); add('ls:2', 'Crucial Laptop Memory 32GB DDR5 5600MT/s', 89.99);
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'ls', 'shopify', 'ok', 2)").run(at(0));
const env = { DB: D1 };
let asked = [];
const live = async path => { asked.push(path); return { products: [
  { name: 'HP 15 Laptop, 8GB RAM, 256GB SSD', price: 329, src: 'amazon' },
  { name: 'Laptop Keyboard UK Layout for HP 15', price: 12.5, src: 'ebay' },
  { name: 'Laptop Backpack 15.6', price: 20, accessory: true }] }; };
let r = await exp.run({ env, q: 'laptop', live, probe: '' });
ok(r.ok && asked.length === 1 && /q=laptop$/.test(asked[0]), 'asks the live search exactly once');
ok(r.summary.results === 3 && r.summary.alreadyMovedDown === 1 && r.summary.checked === 2 && r.summary.flagged === 1 && !r.summary.topChanges, 'counts only what the engine did not already move down — ' + JSON.stringify(r.summary));
ok(/Laptop Keyboard UK Layout/.test(r.verdict) && /move below/.test(r.verdict), 'the verdict names the part so JP can check it — ' + r.verdict);
r = await exp.run({ env, q: 'kettle', live: async () => ({ products: [{ name: 'Russell Hobbs Kettle', price: 30 }] }), probe: 'laptop' });
ok(r.ok && r.summary.flagged === 0 && r.summary.probe === 'laptop' && r.summary.probeChecked === 2 && r.summary.probeFlagged === 1 && /Crucial Laptop Memory/.test(r.summary.probeNames), 'the probe checks Vefra Direct and names the part — ' + JSON.stringify(r.summary));
ok(/Probe "laptop" \(Vefra Direct\): 1 of 2/.test(r.verdict) && /nothing would change/.test(r.verdict), 'the verdict says what the probe found — ' + r.verdict);
r = await exp.run({ env, q: 'laptop', live: async () => { throw new Error('down'); } });
ok(!r.ok && /didn’t answer/.test(r.error), 'a live search failure is a failed run, not a made-up result');
r = await exp.run({ env, q: 'laptop', live: async () => ({ products: [] }), probe: 'laptop' });
ok(r.ok && r.summary.probe === null && /found nothing/.test(r.verdict), 'no probe when it is the same search; nothing found says so');
ok(PROBES.length >= 6 && PROBES.every(x => typeof x === 'string' && x), 'there is a list of probe searches');
// 13:35 R&D run, 14 Dec: when the hour's probe finds nothing in Vefra Direct, the next probe on the list is tried once.
{
  const h = PROBES.indexOf('laptop'), at = new Date(Date.UTC(2026, 11, 14, (h - 1 + PROBES.length) % PROBES.length, 17));
  r = await exp.run({ env, q: 'kettle', live: async () => ({ products: [] }), at });
  ok(r.ok && PROBES[(h - 1 + PROBES.length) % PROBES.length] !== 'laptop' && r.summary.probe === 'laptop' && r.summary.probeChecked === 2, 'an empty probe falls back to the next one — ' + JSON.stringify(r.summary));
}
// Repair services (04:17 "watch" probe, 15 Dec).
ok(partOf('Apple Watch Battery Repair Service', ['watch']) === 'repair service', 'a watch repair service is labelled as a repair service, not a battery');
ok(partOf('Laptop Repair Service - Next Day Return', L) === 'repair service', 'a repair service with no part word is still not the thing');
ok(partOf('Apple Watch Battery Repair Service', ['watch', 'repair']) === null, 'when repairs are searched, a repair service is the thing');
// 16:50 Sprint run, 1 Jan 2027: the R&D live check that hour found this screwdriver set FIRST for live "laptop"
// (£19, Vefra Direct) — a tool for repairing laptops, not a laptop, caught by nothing.
ok(partOf('Screwdriver Set Relife RL728B Laptop Repair', L) === 'repair tool', 'a screwdriver set for laptop repair is a repair tool, not a laptop (real 1 Jan name)');
ok(partOf('Screwdriver Set Relife RL728B Laptop Repair', ['screwdriver', 'set']) === null, 'when screwdrivers are searched, a screwdriver set is the thing');
ok(partOf('Precision Tool Kit for Watch Repair with Tweezers', ['watch']) === 'repair tool', 'a watch-repair tool kit is not a watch');
ok(partOf('Precision Tool Kit for Watch Repair with Tweezers', ['watch', 'repair', 'kit']) === null, 'when a repair kit is searched, a repair kit is the thing');
ok(partOf('Acer TravelMate X X2 14 laptop - Intel Core 5, 16GB RAM', L) === null, 'a real laptop has no repair-tool words and stays');
ok(partOf('Apple Watch Series 9 GPS 41mm', ['watch']) === null, 'a real watch is untouched');
// 17:50 Sprint run, 1 Jan 2027: the live "projector" check that hour showed two heat-insulation polarizer lenses
// passing unflagged (£16.27 and £17.63, eBay sellers abroad) — the lens sits nowhere near "projector", so neither
// word-order rule fired. A "<searched thing> repair" name holding a part word anywhere is that part, and a name
// OPENING with millimetre dimensions is a component sold by its measurements, so a part word anywhere counts.
ok(partOf('120X75mm Wimius K1 Projector Repair Heat Insulation Glass Polarizer Lens', ['projector']) === 'lens', 'a projector-repair polarizer lens is a lens, not a projector (real 1 Jan name)');
ok(partOf('86.7X49.8mm Projector Heat Insulation Polarized Glass Lens HD Polarizer', ['projector']) === 'lens', 'a glass lens sold by its millimetre size is a lens, not a projector (real 1 Jan name)');
ok(partOf('Valerion Max Lens V-TR 1.7-2.0 - Long Throw Projector Lens', ['projector', 'lens']) === null, 'when a lens is searched, a projector lens is the thing');
ok(partOf('40x60cm Canvas Print Projector Art', ['projector']) === null, 'centimetre sizes are everyday product sizes and prove nothing');
ok(partOf('22mm Watch Strap Leather Brown', ['watch']) === null, 'a single measurement is not an opening "width x height" size');
// Power banks (07:17 "phone charger" trial, 15 Dec).
const PC = ['phone', 'charger'];
ok(partOf('Power Bank 10000mAh Fast Charger Pack USB External Battery For Mobile Phone', PC) === null, 'a power bank is not a spare battery for a phone');
ok(partOf('Power Bank 20000mah 45W Portable Fast Charger External Battery for Mobile Phone', PC) === null, 'a bigger power bank is not a part either');
ok(partOf('Anker Portable Battery for iPhone 15', ['iphone']) === null, 'a portable battery is a power bank');
ok(partOf('Replacement Battery for iPhone 11 with Tools', ['iphone']) === 'battery', 'a real replacement phone battery is still a part');
ok(partOf('Battery for Makita drill', ['drill']) === 'battery', 'a drill battery is still a part');
ok(partOf('Mens PU Leather Belts With Buckle - 100% Genuine Full Grain For Jeans Trousers', ['jeans']) === 'clothing accessory', 'a leather belt for jeans still moves down, labelled as a clothing accessory (22:17 trial, 17 Dec)');
ok(partOf('Replacement Drive Belt for Henry Vacuum Cleaner', ['vacuum', 'cleaner']) === 'belt', 'a vacuum drive belt is still a part');
ok(partOf('Levi\'s 501 Original Fit Mens Jeans', ['jeans']) === null, 'real jeans are untouched');
// 06:17 morning trial, 21 Dec, "air fryer": an LCD display is a feature of the appliance, an LCD screen for a phone is a part
ok(partOf('2400W 6L Air Fryer LCD Digital Display Touch Control 6 Programmes Black/Silver', ['air', 'fryer']) === null, 'an air fryer with an LCD display stays (real 06:17 name)');
ok(partOf('Maile Infrared Forehead Thermometer LCD Display Certified', ['thermometer']) === null, 'a thermometer with an LCD display stays (real tracked name)');
ok(partOf('Screen Digitizer For Samsung Tab S7 11Inch T870 T875 Lcd Display Black', ['samsung', 'tab']) !== null, 'an LCD screen for a tablet is still a part (real tracked name)');
ok(partOf('Laptop LCD Display Replacement 15.6', L) === 'lcd', 'a replacement laptop LCD display is still a part');
ok(partOf('Laptop LCD Panel 15.6 FHD', L) === 'lcd', 'a laptop LCD panel is still a part');
// 00:17 "laptop" trial, 22 Dec: the one live result the engine showed as a real thing that reads as a part — £1.19 screen
// adhesive strips among laptops. The rule caught it (rule a, "Laptop LCD"); this keeps it caught.
ok(partOf('Laptop LCD Screen Adhesive Strips Double-Sided Easy Pull Tape 10Pcs Universal', L) === 'lcd', 'screen adhesive strips are a part, not a laptop (real 00:17 live name, 22 Dec)');
// 12:17 "bluetooth speaker" probe, 23 Dec: "Battery PA System" is a battery-powered speaker, not a battery
const BS = ['bluetooth', 'speaker'];
ok(partOf('Gemini AS-15TOGO Portable Speaker Bluetooth Battery PA System', BS) === null, 'a battery PA system stays (real 12:17 probe name, 23 Dec)');
ok(partOf('Mackie Thump Sub Go Battery Subwoofer & Thrash 212 Go Battery Speaker Bundle', ['subwoofer']) === null, 'a battery subwoofer stays (real tracked name)');
ok(partOf('Bluetooth Speaker Battery for JBL Charge 3', BS) === 'battery', 'a replacement speaker battery is still a part');
ok(partOf('Replacement Battery for JBL Flip 5 Bluetooth Speaker', BS) === 'battery', 'a battery for a speaker is still a part');
ok(partOf('Gemini Sound SMX-3BT 100W Bluetooth Studio Monitor Speakers', ['monitor']) === 'studio speaker, a different product', 'studio monitor speakers still move down for "monitor", labelled as a different product (21:17 probe, 23 Dec)');
ok(partOf('JBL 305P MKIII 5" Powered Studio Monitor Speaker', ['monitor']) === 'studio speaker, a different product', 'a single studio monitor speaker gets the same label (real tracked name)');
ok(partOf('Gemini Sound SMX-3BT 100W Bluetooth Studio Monitor Speakers', ['monitor', 'speakers']) === null, 'searching for monitor speakers keeps them');
ok(partOf('Laptop Speakers Replacement for HP 250 G7', ['laptop']) === 'speakers', 'laptop speakers are still a part, not a laptop');
// 03:17 "electric toothbrush" trial, 28 Dec: a toothbrush listing the heads that come with it is a toothbrush
const ET = ['electric', 'toothbrush'];
ok(partOf('Oral-B Vitality Pro Electric Toothbrush - 2 Toothbrush Heads & 3 Modes (Black)', ET) === null, 'a toothbrush that comes with 2 heads stays (real 03:17 live name, 28 Dec)');
ok(partOf('Philips Sonicare 4 Toothbrush Heads', ET) === 'heads', 'a pack of heads with no toothbrush named first is still a part');
ok(partOf('Replacement Heads for Oral-B Toothbrush, 8 Toothbrush Heads', ET) === 'heads', 'replacement heads stay a part even with a count');
// 08:17 "ps5 controller" trial, 1 Jan, and tracked_products names read that run: spare thumbsticks are not controllers
const P5 = ['ps5', 'controller'];
ok(partOf('20x PS5 Controller Thumb Stick Analog Analogs Grips, PlayStation 5 Joysticks', P5) === 'thumb stick', 'a pack of spare thumb sticks is a part (real 08:17 overseas name, 1 Jan)');
ok(partOf('Replacement Analogue Joystick Thumbstick Twin Pack For Xbox One / PS4 / PS5 Controller', P5) === 'analogue joystick', 'replacement analogue sticks for a PS5 controller are a part (real tracked name)');
ok(partOf('Sony DualSense PS5 Wireless Controller - White', P5) === null, 'a real DualSense stays');
ok(partOf('Arcade Fight Stick Joystick for PS5 and PC', P5) === null, 'an arcade stick is a controller, so a bare "joystick" never counts');
ok(partOf('QTX 192 Channel DMX Controller with Joystick', ['dmx', 'controller']) === null, 'a controller with a joystick stays (real tracked name)');
ok(partOf('PS5 Controller Thumb Stick Caps 8 Pack', ['controller', 'thumb', 'stick']) === null, 'searching for thumb sticks keeps them');
ok(partOf('PS5 Controller Thumbstick Replacement', ['controller', 'thumbstick']) === null, 'a thumbstick typed joined is searched too');
ok(partOf('PS5 Controller Thumb Stick Replacement', ['controller', 'thumbstick']) === null, 'typed joined, a spaced "thumb stick" in the name still counts as searched');
ok(PROBES.includes('printer ink'),'the ink fix of 15 Dec is re-checked by a probe');
ok(!PROBES.includes('cordless drill') && !PROBES.includes('smoke alarm'), 'probes with no Vefra Direct results were replaced');
// 12:35 R&D run, 1 Jan: 147 Vefra Direct rows are BTI projector lamps, and a bulb-shaped security camera is a camera.
ok(partOf('BTI Projector Lamp for Epson EB-580 EB-585W EB-585WI EB-595WI POWERLITE 580', ['projector']) === 'lamp', 'a projector lamp is a part when a projector was searched');
ok(partOf('BTI 280W Projector Lamp for SONY VPL-FH60', ['projector']) === 'lamp', 'a projector lamp with a wattage first is still a part');
ok(partOf('BTI lamp for Epson EMP-53 EMP-73 EMP-73C projectors replacing OEM Part numbers: V13H010L21', ['projector']) === 'lamp', 'a lamp "for" projectors is a part');
ok(partOf('Epson EB-W49 3LCD Projector', ['projector']) === null, 'a real projector stays');
ok(partOf('Oak Bedside Table Lamp', ['table']) === null && partOf('Anglepoise Type 75 Desk Lamp', ['desk']) === null, 'a table or desk lamp is a finished product, not a part');
ok(partOf('Mercusys MC210 security camera Bulb Indoor 2304 x 1296 pixels Ceiling/Desk', ['camera']) === null, 'a bulb-shaped security camera is the camera');
ok(partOf('Smart Speaker Bulb E27 Bluetooth', ['speaker']) === null, 'a speaker bulb is the speaker');
ok(partOf('Replacement Camera Bulb for Polaroid flash', ['camera']) === 'bulb', 'a replacement camera bulb is still a part');
ok(PROBES.includes('projector'), 'the projector-lamp rule is re-checked by a probe');
// 13:35 R&D run, 1 Jan: projector lenses (real Vefra Direct names) are parts for "projector" only; repeated listings are named once.
ok(partOf('Valerion Max Lens V-TR 1.7-2.0 - Long Throw Projector Lens', ['projector']) === 'lens', 'a long-throw projector lens is a part');
ok(partOf('iFootage 40° Projector Lens', ['projector']) === 'lens', 'a projector lens is a part');
ok(partOf('Canon Camera Lens Cap 58mm', ['camera']) === null && partOf('Ray-Ban Glasses Lenses Polarised', ['glasses']) === null, 'a lens is not a part for other searches');
ok(partOf('XGIMI HORIZON 30 Ultra Max 4K RGB Triple Laser DLP 6,000lm Projector', ['projector']) === null, 'a real projector still stays');
const bti = { name: 'BTI Projector Lamp for EPSON ELPLP61 D6150 EB-430 EB-435W EB-910W', price: 79.99, src: 'own' };
r = await exp.run({ env, q: 'projector', live: async () => ({ products: [bti, { ...bti }, { ...bti }, { name: 'Epson EB-W49 3LCD Projector', price: 499 }] }), probe: '' });
ok(r.summary.flagged === 3 && r.summary.distinct === 1 && /×3/.test(r.summary.flaggedNames) && (r.summary.flaggedNames.match(/BTI/g) || []).length === 1, 'the same listing three times is named once with ×3 — ' + r.summary.flaggedNames);
// 16:35 R&D run, 1 Jan (shipping to live): a flower bulb is a plant, not a spare light; a fridge bulb is still a part.
ok(partOf('Daffodil Bulbs Mixed Spring Flowering x 25', ['daffodil']) === null && partOf('Tulip Bulbs Red x 10', ['tulip']) === null, 'flower bulbs are not parts');
ok(partOf('Fridge Bulb 15W E14 Replacement', ['fridge']) === 'bulb', 'a fridge bulb is still a part');
ok(EXPERIMENTS['parts-not-products'] === exp, 'the lab lists the experiment');
console.log(`${pass} passed, ${fail} failed`); if (fail) process.exit(1);
