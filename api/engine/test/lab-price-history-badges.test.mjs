// Tests for the Sandbox's price-history badges on NoLag Direct results.
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
import exp, { badgeFor, PROBES, probeOrder, probeShown, noBadgeLine, probeNames, aboutNotItem } from '../../lab/experiments/price-history-badges.js';
import { EXPERIMENTS } from '../../lab/experiments/index.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } };
const D = 864e5, now = Date.now(), at = d => new Date(now - d * D).toISOString();

// The rules on their own.
const drop = badgeFor({ price: 29.99, shopId: 'x' }, [{ ts: at(10), price: 34.99 }, { ts: at(3), price: 37.99 }, { ts: at(0), price: 29.99 }], at(10), now);
ok(drop && drop.kind === 'drop' && drop.save === 8 && drop.text === 'Down £8.00 in the last 7 days (was £37.99)', 'a fall this week shows how much less, against the week’s highest saved price — ' + JSON.stringify(drop));
ok(badgeFor({ price: 9.8, shopId: 'x' }, [{ ts: at(2), price: 9.99 }, { ts: at(0), price: 9.8 }], at(9), now) === null, 'pennies don’t count (under £1 or 5%)');
const low = badgeFor({ price: 20, shopId: 'x' }, [{ ts: at(6), price: 25 }, { ts: at(0), price: 20 }], at(12), now);
ok(low && low.kind === 'drop', 'a recent drop is said as a drop first');
const low2 = badgeFor({ price: 20, shopId: 'x' }, [{ ts: at(9), price: 25 }, { ts: at(8), price: 20 }], at(9), now);
ok(low2 && low2.kind === 'lowest' && /^Lowest price in \d+ days$/.test(low2.text), 'an older fall to today’s price, never undercut, is the lowest seen');
// 27 Dec: £13 on day 15, £12 from day 11 must not say "since" the first day (it was dearer then); it says how long NoLag watched.
const sw = badgeFor({ price: 12, shopId: 'x' }, [{ ts: at(15), price: 13 }, { ts: at(11), price: 12 }], at(15), now);
ok(sw && sw.kind === 'lowest' && sw.text === 'Lowest price in 15 days' && !/since/.test(sw.text), 'the lowest badge counts the days watched instead of naming a day it was dearer');
ok(badgeFor({ price: 20, shopId: 'x' }, [{ ts: at(9), price: 20 }], at(9), now) === null, 'a price that never moved earns no badge');
ok(badgeFor({ price: 20, shopId: 'x' }, [{ ts: at(9), price: 25 }, { ts: at(8), price: 18 }, { ts: at(1), price: 20 }], at(9), now)?.kind !== 'lowest', 'not “lowest” when it was cheaper before');
ok(badgeFor({ price: 20, shopId: 'x' }, [{ ts: at(2), price: 21 }, { ts: at(1), price: 20 }], at(2), now) === null, 'fewer than 3 days of watching: no “lowest” badge, and a tiny drop is no badge either');
ok(badgeFor({ price: 24, shopId: 'x', vatAdded: true }, [{ ts: at(5), price: 25 }, { ts: at(1), price: 20 }], at(9), now)?.kind === 'drop', 'saved prices get the same VAT the own engine added (25 → £30 with VAT, now £24)');
ok(badgeFor({ price: 85.95, shopId: 'x' }, [{ ts: at(5), price: 94.5 }, { ts: at(0), price: 85.95 }], at(9), now, 4) === null, 'several sizes or colours: no badge, since the cheapest size may simply have come back in stock');
ok(badgeFor({ price: 85.95, shopId: 'x' }, [{ ts: at(5), price: 94.5 }, { ts: at(0), price: 85.95 }], at(9), now, 1)?.kind === 'drop', 'the same fall on a one-version product is a real drop');
// Rows are saved only when a price changes (08:35 R&D run, 14 Dec): a price saved 8 days ago that held until 4 days ago was in force this week.
const held = badgeFor({ price: 43.75, shopId: 'x' }, [{ ts: at(8), price: 46.95 }, { ts: at(4), price: 43.75 }], at(8), now);
ok(held && held.kind === 'drop' && held.save === 3.2 && held.text === 'Down £3.20 in the last 7 days (was £46.95)', 'a price saved before the week but still in force during it counts as this week’s — ' + JSON.stringify(held));
// 1 Jan 2027 (05:35 R&D run): £8.99 saved 24 days ago, £6.74 from 2 days ago must not name the old day as if the fall were that old.
const essie = badgeFor({ price: 6.74, shopId: 'x' }, [{ ts: at(24), price: 8.99 }, { ts: at(2), price: 6.74 }], at(24), now);
ok(essie && essie.kind === 'drop' && essie.text === 'Down £2.25 in the last 7 days (was £8.99)' && !/ on /.test(essie.text), 'an old saved price that fell this week names no old day — ' + JSON.stringify(essie));
ok(badgeFor({ price: 43.75, shopId: 'x' }, [{ ts: at(12), price: 46.95 }, { ts: at(9), price: 43.75 }], at(12), now)?.kind === 'lowest', 'a fall more than a week ago is still only “lowest”, not a drop');

// The whole run on a small database.
const db = new DatabaseSync(':memory:');
for (const s of readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(x => x.trim()).filter(Boolean)) db.exec(s);
const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); } }; } };
db.prepare("INSERT INTO shop_routes (id, name, site, delivery, cutoff, fee) VALUES ('uh', 'Umbrella Heaven', 'https://uh.test', 'next_day', '14:00', '£4.95')").run();
const add = (id, name, price, v = 1) => db.prepare('INSERT INTO tracked_products (id, shop, name, price, stock, url, first_seen, last_seen, variants) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, 'uh', name, price, 'in', 'https://uh.test/p/' + id, at(8), at(0), v);
add('uh:1', 'Golf umbrella', 29.99); add('uh:2', 'Compact umbrella', 15); add('uh:3', 'Umbrella hat in 3 colours', 9, 3);
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'uh', 'shopify', 'ok', 2)").run(at(0));
db.prepare('INSERT INTO tracked_prices (pid, ts, price, stock) VALUES (?, ?, ?, ?), (?, ?, ?, ?), (?, ?, ?, ?)').run('uh:1', at(5), 34.99, 'in', 'uh:1', at(0), 29.99, 'in', 'uh:2', at(8), 15, 'in');
db.prepare('INSERT INTO tracked_prices (pid, ts, price, stock) VALUES (?, ?, ?, ?), (?, ?, ?, ?)').run('uh:3', at(5), 12, 'in', 'uh:3', at(0), 9, 'in');
const r = await exp.run({ env: { DB: D1 }, q: 'umbrella' });
const golf = r.items.find(i => i.name === 'Golf umbrella'), compact = r.items.find(i => i.name === 'Compact umbrella'), hat = r.items.find(i => /hat/.test(i.name));
ok(r.ok && golf && golf.badge === 'Down £5.00 in the last 7 days (was £34.99)' && compact && compact.badge === null, 'a real run badges the umbrella whose price fell and leaves the unchanged one alone — ' + JSON.stringify(r.summary));
ok(hat && hat.badge === null && r.summary.skippedSeveralOptions === 1, 'the umbrella hat in 3 colours fell from £12 to £9 but gets no badge, and is counted as skipped');
ok(r.summary.checked === 3 && r.summary.withHistory === 3 && r.summary.badged === 1 && /1 of 3 NoLag Direct results earned a badge/.test(r.verdict), 'the summary counts results, histories and badges plainly');
const none = await exp.run({ env: { DB: D1 }, q: 'kettle' });
ok(none.ok && none.items.length === 0 && /nothing to badge/.test(none.verdict), 'no results: says there was nothing to badge');
ok(EXPERIMENTS['price-history-badges'] === exp, 'the lab lists the experiment');

// The probe (06:35 R&D run, 14 Dec): one search where real price falls exist, reported next to the main one.
const pr = await exp.run({ env: { DB: D1 }, q: 'kettle', probe: 'umbrella' });
ok(pr.ok && pr.items.length === 0 && pr.summary.probe === 'umbrella' && pr.summary.probeChecked === 3 && pr.summary.probeBadged === 1 && /Golf umbrella at Umbrella Heaven, £29\.99: Down £5\.00 in the last 7 days \(was £34\.99\)/.test(pr.summary.probeBadges), 'the probe search is badged and its badges reported — ' + JSON.stringify(pr.summary));
ok(/Probe "umbrella": 1 of 3 results earned a badge/.test(pr.verdict), 'the verdict says what the probe found — ' + pr.verdict);
const same = await exp.run({ env: { DB: D1 }, q: 'umbrella', probe: 'umbrella' });
ok(same.summary.probe === null && !/Probe/.test(same.verdict) && same.summary.badged === 1, 'no probe when it is the same search as the trial');
const off = await exp.run({ env: { DB: D1 }, q: 'umbrella', probe: '' });
ok(off.summary.badged === 1 && off.summary.probe === null, 'the main result is unchanged without a probe');
ok(PROBES.length >= 6 && PROBES.every(x => typeof x === 'string' && x), 'there is a list of probe searches');
// 17 Dec (17:35 R&D run): seven probes never showed a badge in about 7 tries each, so they were swapped for searches with fresh falls.
ok(new Set(PROBES).size === PROBES.length, 'no probe is listed twice');
ok(!['microphone', 'sunscreen', 'network switch', 'advent calendar', 'bike light', 'muslin', 'darts'].some(x => PROBES.includes(x)), 'the probes that never showed a badge are gone');
// 17 Dec (20:35 R&D run): the 20:17 probe "merino throw" had no NoLag Direct results, so a probe that finds nothing falls back to the next.
const fb = await exp.run({ env: { DB: D1 }, q: 'kettle', probe: ['merino throw', 'umbrella', 'salt mill'] });
ok(fb.summary.probe === 'umbrella' && fb.summary.probeChecked === 3 && fb.summary.probeSkipped === 'merino throw' && /"merino throw" had no NoLag Direct results right now, so the next probe was tried/.test(fb.verdict), 'a probe with no results falls back to the next one and says so — ' + fb.verdict);
const allEmpty = await exp.run({ env: { DB: D1 }, q: 'kettle', probe: ['merino throw', 'salt mill'] });
ok(allEmpty.summary.probe === 'salt mill' && allEmpty.summary.probeChecked === 0 && allEmpty.summary.probeSkipped === 'merino throw' && /Probe "salt mill": no NoLag Direct results/.test(allEmpty.verdict), 'when every probe finds nothing, the last one is reported as empty — ' + allEmpty.verdict);
const first = await exp.run({ env: { DB: D1 }, q: 'kettle', probe: ['umbrella', 'merino throw'] });
ok(first.summary.probe === 'umbrella' && first.summary.probeSkipped === '' && !/next probe/.test(first.verdict), 'a probe with results is used straight away');
ok(probeOrder(8).length === 3 && probeOrder(8)[0] === 'merino throw' && probeOrder(11)[1] === PROBES[0] && new Set(probeOrder(5)).size === 3, 'each hour tries its own probe first, then at most the next two');
// 18 Dec (03:35 R&D run): the 03:17 probe "clutch bag" said 4 badges but named 3 in result order; now the biggest falls are named and the cut is said.
for (const [id, name, was, now2] of [['uh:p1', 'Beach parasol small', 12, 10], ['uh:p2', 'Beach parasol large', 40, 25], ['uh:p3', 'Garden parasol', 30, 22], ['uh:p4', 'Patio parasol', 20, 18], ['uh:p5', 'Parasol base', 15, 15]]) {
  add(id, name, now2);
  db.prepare('INSERT INTO tracked_prices (pid, ts, price, stock) VALUES (?, ?, ?, ?), (?, ?, ?, ?)').run(id, at(5), was, 'in', id, at(0), now2, 'in');
}
const big = await exp.run({ env: { DB: D1 }, q: 'kettle', probe: 'parasol' });
ok(big.summary.probeChecked === 5 && big.summary.probeBadged === 4 && /^Beach parasol large .*Down £15\.00 .*; Garden parasol .*Down £8\.00 .*; (Beach parasol small|Patio parasol) /.test(big.summary.probeBadges) && big.summary.probeBadges.split('; ').length === 3, 'with more than 3 badges the biggest falls are named first — ' + big.summary.probeBadges);
ok(/Probe "parasol": 4 of 5 results earned a badge, the 3 biggest falls: Beach parasol large/.test(big.verdict), 'the verdict says only the 3 biggest are named — ' + big.verdict);
ok(/Probe "umbrella": 1 of 3 results earned a badge: Golf/.test((await exp.run({ env: { DB: D1 }, q: 'kettle', probe: 'umbrella' })).verdict), 'with 3 or fewer badges nothing is said about a cut');
const order = probeShown([{ badge: 'Lowest price since Mon', badgeSave: 0 }, { badge: '£2.00 less', badgeSave: 2 }, { badge: null }, { badge: '£9.00 less', badgeSave: 9 }]);
ok(order.length === 3 && order[0].badgeSave === 9 && order[1].badgeSave === 2 && /Lowest/.test(order[2].badge), 'drops come biggest first, then “lowest since” badges');
// 18 Dec (06:35 R&D run): "haven't moved" was said even when prices had gone up or fallen by pennies (3,398 and 2,211 such products).
ok(/2 of them haven't moved/.test(noBadgeLine(4, 9, 2, 0)), 'plural when more than one is unmoved');
ok(/^None of the 4 NoLag Direct results earned a badge: their prices haven't moved since NoLag started watching \(9 days at most\), so/.test(noBadgeLine(4, 9, 0, 0)), 'nothing moved: says so as before');
const mv = noBadgeLine(4, 9, 3, 0);
ok(/: 1 of them hasn't moved since NoLag started watching \(9 days at most\); 3 changed price but went up, or fell by less than £1 or 5%/.test(mv), 'some moved too little or went up: counted and said, not called unmoved — ' + mv);
ok(!/haven't moved/.test(noBadgeLine(2, 9, 2, 0)) && /2 changed price but went up/.test(noBadgeLine(2, 9, 2, 0)), 'all moved too little: never says "haven\'t moved"');
ok(!/haven't moved/.test(noBadgeLine(1, 9, 0, 1)) && /several sizes or colours/.test(noBadgeLine(1, 9, 0, 1)), 'only a several-sizes product moved: no "haven\'t moved" either');
db.prepare("INSERT INTO shop_routes (id, name, site, delivery, cutoff, fee) VALUES ('kk', 'Kettle Kingdom', 'https://kk.test', 'next_day', '14:00', '£4.95')").run();
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'kk', 'shopify', 'ok', 2)").run(at(0));
for (const [id, name, was, now2] of [['kk:1', 'Glass kettle', 20, 25], ['kk:2', 'Steel kettle', 30, 30]]) {
  db.prepare('INSERT INTO tracked_products (id, shop, name, price, stock, url, first_seen, last_seen, variants) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)').run(id, 'kk', name, now2, 'in', 'https://kk.test/p/' + id, at(8), at(0));
  db.prepare('INSERT INTO tracked_prices (pid, ts, price, stock) VALUES (?, ?, ?, ?)').run(id, at(8), was, 'in');
  if (was !== now2) db.prepare('INSERT INTO tracked_prices (pid, ts, price, stock) VALUES (?, ?, ?, ?)').run(id, at(2), now2, 'in');
}
const up = await exp.run({ env: { DB: D1 }, q: 'kettle', probe: '' });
ok(up.summary.checked === 2 && up.summary.movedNoBadge === 1 && /1 of them hasn't moved.*1 changed price but went up/.test(up.verdict), 'a real run: the kettle whose price rose is counted as changed, not unmoved — ' + up.verdict);
// 28 Dec (01:35 R&D run): the 01:17 "perfume gift set" trial badged 5 of 6 "lowest" and named none; now the furthest fall is named.
db.prepare("INSERT INTO shop_routes (id, name, site, delivery, cutoff, fee) VALUES ('ps', 'Perfume Spot', 'https://ps.test', 'next_day', '14:00', '£3.95')").run();
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'ps', 'shopify', 'ok', 2)").run(at(0));
for (const [id, name, was, now2] of [['ps:1', 'Rose perfume gift set', 40, 30], ['ps:2', 'Oud perfume gift set', 60, 35]]) {
  db.prepare('INSERT INTO tracked_products (id, shop, name, price, stock, url, first_seen, last_seen, variants) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)').run(id, 'ps', name, now2, 'in', 'https://ps.test/p/' + id, at(15), at(0));
  db.prepare('INSERT INTO tracked_prices (pid, ts, price, stock) VALUES (?, ?, ?, ?), (?, ?, ?, ?)').run(id, at(15), was, 'in', id, at(10), now2, 'in');
}
const lw = await exp.run({ env: { DB: D1 }, q: 'perfume', probe: '' });
ok(lw.summary.drops === 0 && lw.summary.lowest === 2 && /Furthest fall: Oud perfume gift set at Perfume Spot, £35\.00, Lowest price in 15 days \(it was £60\.00 at its highest\)\./.test(lw.verdict), 'only "lowest" badges: the verdict names the one that fell furthest, with its highest price — ' + lw.verdict);
ok(!/Furthest fall/.test(r.verdict) && /Biggest: Golf umbrella/.test(r.verdict), 'when a drop is named, no "lowest" example is added');
// 31 Dec (16:36 R&D run): the 16:17 "cashmere shawl" probe named three shawls "Lowest price in 19 days" at £58.80 with no sign the
// price had moved; probe names now carry the highest earlier price behind a "lowest" badge, and drops stay as they were.
ok(probeNames([{ name: 'Shawl', shop: 'Wool Co', price: 58.8, badge: 'Lowest price in 19 days', badgeKind: 'lowest', badgeFrom: 98 }, { name: 'Brolly', shop: 'X', price: 10, badge: 'Down £2.00 in the last 7 days (was £12.00)', badgeKind: 'drop', badgeFrom: 12 }])
  === 'Shawl at Wool Co, £58.80: Lowest price in 19 days (was £98.00 at its highest); Brolly at X, £10.00: Down £2.00 in the last 7 days (was £12.00)', 'probe names: earlier price for "lowest", unchanged for drops');
const pn = await exp.run({ env: { DB: D1 }, q: "kettle", probe: "perfume" });
ok(pn.summary.probeBadged === 2 && /Probe "perfume": 2 of 2 results earned a badge: .*Oud perfume gift set at Perfume Spot, £35\.00: Lowest price in 15 days \(was £60\.00 at its highest\)/.test(pn.verdict), "a real probe run names the earlier price — " + pn.verdict);
// 31 Dec (23:35 R&D run): the 11:17 "dress" trial named a book, "THE BEAUTY OF ISLAMIC DRESS" (£4.00, was £6.00), as its furthest fall.
ok(aboutNotItem('THE BEAUTY OF ISLAMIC DRESS', ['dress']) && aboutNotItem('A History of Lego', ['lego']) && aboutNotItem('The Art of the Kettle', ['kettle']), 'book-style titles about the searched thing are spotted');
ok(!aboutNotItem('A Pack of Nappies', ['nappies']) && !aboutNotItem('The Set of 3 Pans', ['pans']) && !aboutNotItem('The Range of Kettles', ['kettle']), 'quantities and ranges are still the thing itself');
ok(!aboutNotItem('Queen of Hearts Dress', ['dress']) && !aboutNotItem('Embroidered Kettle Gold 736', ['kettle']) && !aboutNotItem('A Guide to Air Fryer Cooking', ['air', 'fryer']) && !aboutNotItem('Golf umbrella', ['umbrella']), 'names that do not open with The/A ... of, or do not end on the searched word, are left alone');
db.prepare("INSERT INTO shop_routes (id, name, site, delivery, cutoff, fee) VALUES ('am', 'Amsons Test', 'https://am.test', 'next_day', '14:00', '£3.95')").run();
db.prepare("INSERT INTO tracker_runs (ts, shop, method, status, found) VALUES (?, 'am', 'shopify', 'ok', 2)").run(at(0));
for (const [id, name, was, now2] of [['am:1', 'THE BEAUTY OF ISLAMIC DRESS', 6, 4], ['am:2', 'Short Sleeve Slip Dress Blue', 30, 30]]) {
  db.prepare('INSERT INTO tracked_products (id, shop, name, price, stock, url, first_seen, last_seen, variants) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)').run(id, 'am', name, now2, 'in', 'https://am.test/p/' + id, at(14), at(0));
  db.prepare('INSERT INTO tracked_prices (pid, ts, price, stock) VALUES (?, ?, ?, ?)').run(id, at(14), was, 'in');
  if (was !== now2) db.prepare('INSERT INTO tracked_prices (pid, ts, price, stock) VALUES (?, ?, ?, ?)').run(id, at(10), now2, 'in');
}
const bk = await exp.run({ env: { DB: D1 }, q: 'dress', probe: '' });
const book = bk.items.find(i => /ISLAMIC/.test(i.name));
ok(book && book.badge === null && bk.summary.badged === 0 && bk.summary.aboutNoBadge === 1 && bk.summary.movedNoBadge === 0, 'a real run: the book about dresses gets no badge and is not counted as an ordinary price change — ' + JSON.stringify(bk.summary));
ok(/None of the 1 NoLag Direct results earned a badge/.test(bk.verdict) && /"THE BEAUTY OF ISLAMIC DRESS" also fell in price but gets no badge: it reads as a book or print about the thing searched/.test(bk.verdict), 'the verdict names the book plainly — ' + bk.verdict);
console.log(`${pass} passed, ${fail} failed`); if (fail) process.exit(1);
