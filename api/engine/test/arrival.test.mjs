// Arrival dates. Part 1: the shop-promise sum itself (arrival, dayList in api/engine/direct.mjs) over the awkward days of the
// year. Part 2: the same sum as /search uses it, with the clock set to exact moments (UK midnight in summer, the hour the
// clocks change, the last-order minute), because the worker turns "now" into a UK date and hour before asking arrival.
// Before 14 Dec 2026 direct.test.mjs checked one ordinary week and Christmas, and nothing checked the UK clock: every test
// ran at whatever time the machine happened to run it. A wrong answer here is a wrong promise ("arrives tomorrow").
import { mock } from 'node:test';
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
import { arrival, dayList } from '../direct.mjs';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); process.exitCode = 1; } };
const MON_SAT = '1,2,3,4,5,6', MON_FRI = '1,2,3,4,5', ALL = '0,1,2,3,4,5,6';
// England and Wales bank holidays (gov.uk/bank-holidays, read 14 Dec 2026): Boxing Day 2026 falls on a Saturday, so Monday 28 Dec is the holiday.
const HOLS = ['2026-12-25', '2026-12-28', '2027-01-01', '2027-03-26', '2027-03-29', '2027-05-03', '2027-05-31', '2027-08-30', '2027-12-27', '2027-12-28'];

// ---------- part 1: the sum ----------
// [kind, last order time, delivery days, UK date, UK hour, holidays, expected date, expected days from now, what it shows]
const T = [
  // an ordinary week (Mon 14 Dec 2026)
  ['next_day', '20:00', MON_SAT, '2026-12-14', 10, [], '2026-12-15', 1, 'Monday morning order, next-day shop: Tuesday'],
  ['next_day', '20:00', MON_SAT, '2026-12-14', 19.99, [], '2026-12-15', 1, 'a minute before the last order time still goes today'],
  ['next_day', '20:00', MON_SAT, '2026-12-14', 20, [], '2026-12-16', 2, 'exactly at the last order time is too late: sent Tuesday, arrives Wednesday'],
  ['same_day', '15:00', MON_SAT, '2026-12-14', 14.99, [], '2026-12-14', 0, 'same-day shop before the last order time: today'],
  ['same_day', '15:00', MON_SAT, '2026-12-14', 15, [], '2026-12-15', 1, 'same-day shop at the last order time: tomorrow'],
  // no last order time on file: the shop's day counts as open all day (the own engine passes "12:00" instead when a shop gives none)
  ['next_day', '', MON_FRI, '2026-12-14', 23.9, [], '2026-12-15', 1, 'no last order time: never "too late today"'],
  ['same_day', null, MON_SAT, '2026-12-14', 23.9, [], '2026-12-14', 0, 'same day with no last order time: today'],
  // weekends
  ['next_day', '20:00', MON_SAT, '2026-12-18', 10, [], '2026-12-19', 1, 'Friday order, shop delivers Saturdays: Saturday'],
  ['next_day', '20:00', MON_FRI, '2026-12-18', 10, [], '2026-12-21', 3, 'Friday order, weekday-only shop: Monday'],
  ['next_day', '20:00', MON_SAT, '2026-12-19', 10, [], '2026-12-22', 3, 'Saturday order: parcels are sent on working days, so sent Monday, arrives Tuesday'],
  ['next_day', '20:00', MON_SAT, '2026-12-20', 10, [], '2026-12-22', 2, 'Sunday order: sent Monday, arrives Tuesday'],
  ['next_day', '20:00', MON_FRI, '2026-12-18', 21, [], '2026-12-22', 4, 'Friday night after the last order time, weekday-only shop: Tuesday'],
  ['same_day', '15:00', MON_FRI, '2026-12-19', 9, [], '2026-12-21', 2, 'same-day shop that doesn’t deliver Saturdays: Monday'],
  ['same_day', '15:00', ALL, '2026-12-20', 9, [], '2026-12-20', 0, 'same-day shop that delivers every day: Sunday counts'],
  // shops with few delivery days
  ['same_day', '15:00', '3', '2026-12-16', 15, [], '2026-12-23', 7, 'delivers Wednesdays only and today’s last order time has passed: next Wednesday'],
  ['next_day', '20:00', '6', '2026-12-09', 10, [], '2026-12-19', 10, 'weekend-only shop (Saturdays): sent on its next delivery day, arrives the one after (cautious on purpose)'],
  ['next_day', '20:00', '0,6', '2026-12-18', 10, [], '2026-12-20', 2, 'delivers Saturday and Sunday: Friday order sent Saturday, arrives Sunday'],
  ['next_day', '20:00', '1', '2026-12-14', 10, [], '2026-12-21', 7, 'delivers Mondays only: a Monday order arrives next Monday, never the same day'],
  // Christmas and New Year 2026-27 (25 Dec is a Friday)
  ['next_day', '20:00', MON_SAT, '2026-12-23', 10, HOLS, '2026-12-24', 1, 'Wednesday 23 Dec: Christmas Eve'],
  ['next_day', '20:00', MON_SAT, '2026-12-23', 20.5, HOLS, '2026-12-29', 6, '23 Dec after the last order time: sent on the 24th, nothing moves 25-28 Dec, arrives Tuesday 29th'],
  ['next_day', '20:00', MON_SAT, '2026-12-24', 10, HOLS, '2026-12-29', 5, 'Christmas Eve order: Tuesday 29 Dec'],
  ['same_day', '15:00', ALL, '2026-12-24', 16, HOLS, '2026-12-27', 3, 'every-day same-day shop, Christmas Eve afternoon: Sunday 27 Dec (not Christmas Day or Boxing Day)'],
  ['same_day', '15:00', ALL, '2026-12-24', 16, [], '2026-12-27', 3, 'Christmas Day and Boxing Day are closed even if the bank-holiday list failed to load'],
  ['next_day', '20:00', MON_SAT, '2026-12-31', 10, HOLS, '2027-01-02', 2, 'New Year’s Eve order: Saturday 2 Jan, not New Year’s Day'],
  ['next_day', '20:00', MON_SAT, '2026-12-31', 10, [], '2027-01-02', 2, 'New Year’s Day is closed even without the bank-holiday list'],
  ['next_day', '20:00', MON_SAT, '2026-12-31', 20, HOLS, '2027-01-05', 5, 'New Year’s Eve after the last order time: sent Monday 4 Jan, arrives Tuesday 5 Jan'],
  ['same_day', '15:00', MON_SAT, '2027-01-01', 9, HOLS, '2027-01-02', 1, 'same-day shop on New Year’s Day: Saturday 2 Jan'],
  // Easter 2027 (Good Friday 26 March, Easter Monday 29 March)
  ['next_day', '20:00', MON_FRI, '2027-03-25', 10, HOLS, '2027-03-30', 5, 'Thursday before Easter, weekday-only shop: Tuesday after Easter'],
  ['next_day', '20:00', MON_FRI, '2027-03-25', 21, HOLS, '2027-03-31', 6, 'Thursday night before Easter: sent Tuesday, arrives Wednesday'],
  ['next_day', '20:00', MON_SAT, '2027-03-25', 10, HOLS, '2027-03-27', 2, 'Thursday before Easter, shop delivers Saturdays: Easter Saturday'],
  ['next_day', '20:00', MON_SAT, '2027-03-26', 10, HOLS, '2027-03-31', 5, 'Good Friday order: sent Tuesday (the next working day), arrives Wednesday'],
  ['same_day', '15:00', MON_SAT, '2027-03-29', 9, HOLS, '2027-03-30', 1, 'same-day shop on Easter Monday: Tuesday'],
  // the calendar itself
  ['next_day', '20:00', MON_FRI, '2028-02-28', 10, [], '2028-02-29', 1, '2028 is a leap year: Monday 28 Feb order arrives 29 Feb'],
  ['next_day', '20:00', MON_FRI, '2027-02-26', 10, [], '2027-03-01', 3, '2027 is not: Friday 26 Feb order arrives Monday 1 March'],
  ['next_day', '20:00', MON_SAT, '2027-03-27', 23, [], '2027-03-30', 3, 'the night the clocks go forward (28 March 2027) loses no day'],
  ['next_day', '20:00', MON_SAT, '2027-10-30', 23, [], '2027-11-02', 3, 'the night the clocks go back (31 Oct 2027) gains no day'],
];
for (const [kind, cut, days, date, h, hols, want, n, why] of T) {
  const a = arrival(kind, cut, days, { date, h }, hols);
  ok(a && a.date === want && a.days === n, `${why} (${kind}, ordered ${date} at ${h}) → ${want}${a && a.date === want && a.days === n ? '' : ' — got ' + JSON.stringify(a)}`);
}
// No promise at all rather than a wrong one.
ok(arrival('standard', '20:00', MON_SAT, { date: '2026-12-14', h: 10 }) === null && arrival('', '20:00', MON_SAT, { date: '2026-12-14', h: 10 }) === null, 'a shop that is not same-day or next-day gets no date');
ok(arrival('next_day', '20:00', '', { date: '2026-12-14', h: 10 }) === null && arrival('next_day', '20:00', '7,8,x', { date: '2026-12-14', h: 10 }) === null, 'no readable delivery days: no date');
ok(arrival('next_day', '20:00', null, { date: '2026-12-19', h: 10 }).date === '2026-12-22', 'delivery days never filled in (null) count as Monday to Saturday');
ok(dayList('1, 2,3').join() === '1,2,3' && dayList('6,0').join() === '6,0' && dayList('').length === 0 && dayList(undefined).join() === '1,2,3,4,5,6' && dayList('mon,tue').length === 0, 'delivery days: numbers 0-6 only, spaces allowed, words are not days');
// Whatever day and hour an order is placed, a next-day promise is never for today, a same-day promise is never in the past,
// neither lands on a day the shop doesn't deliver or on 25 Dec, 26 Dec, 1 Jan or a bank holiday, and "days" matches the date.
let bad = [], none = 0;
for (let d = 0; d < 420; d++) { // every day from 1 Dec 2026 to late Jan 2028
  const date = new Date(Date.UTC(2026, 11, 1 + d)).toISOString().slice(0, 10);
  for (const h of [0, 9, 14.99, 15, 19.99, 20, 23.99]) for (const days of [MON_SAT, MON_FRI, ALL, '6', '0', '2,4']) for (const kind of ['same_day', 'next_day']) {
    const a = arrival(kind, kind === 'same_day' ? '15:00' : '20:00', days, { date, h }, HOLS);
    if (!a) { if (dayList(days).length > 1) bad.push([kind, days, date, h, 'no date']); else none++; continue; }
    const gap = (Date.parse(a.date) - Date.parse(date)) / 864e5, wd = new Date(a.date + 'T12:00:00Z').getUTCDay(), late = h >= (kind === 'same_day' ? 15 : 20);
    if (gap !== a.days || gap < (kind === 'next_day' ? 1 : late ? 1 : 0) || !dayList(days).includes(wd) || HOLS.includes(a.date) || ['12-25', '12-26', '01-01'].includes(a.date.slice(5))) bad.push([kind, days, date, h, a.date]);
  }
}
ok(bad.length === 0, '35,280 orders (every day for 14 months, 7 times of day, 6 kinds of shop): never today for next-day, never the past, never a closed day' + (bad.length ? ' — first wrong: ' + JSON.stringify(bad[0]) : ''));

// A shop that delivers one day a week and whose day falls on Boxing Day or New Year's Day gets no date at all for a while
// (arrival looks 13 days past the sending day). The result then sits under "later" with no day named: vague, never wrong.
ok(arrival('next_day', '20:00', '6', { date: '2026-12-16', h: 10 }) === null, 'Saturday-only shop, ordered 16 Dec 2026: its next Saturday after sending is Boxing Day, so no date is promised');
ok(none > 0 && none < 400, 'only one-day-a-week shops ever get no date, and rarely (' + none + ' of 35,280 orders)');

// ---------- part 2: /search at exact UK moments ----------
const { default: worker } = await import('../../worker.js?arrival=' + Date.now());
const db = new DatabaseSync(':memory:');
readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(s => s.trim()).filter(Boolean).forEach(s => db.exec(s));
const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); } }; } };
let rid = 0;
const add = (id, shop, name, speed = 'tomorrow') => { rid++;
  db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, img, url, stock, speed, arrive, dfee, updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(rid, id, shop, name, '', 'Lighting', 20, '', 'https://' + id.split(':')[1] + '.test/p' + rid, 'in', speed, '', '£3.95 delivery', '2026-12-14');
  db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?,?,?,?)').run(rid, name, '', 'Lighting'); };
const shop = (id, delivery, cutoff, days) => db.prepare("INSERT INTO direct_shops (id, name, site, host, status, delivery, cutoff, days, fee, delivery_text) VALUES (?, ?, ?, ?, 'live', ?, ?, ?, '£3.95', 'Royal Mail')").run(id, id.toUpperCase() + ' Lights', 'https://' + id + '.test', id + '.test', delivery, cutoff, days);
shop('sd', 'same_day', '15:00', ALL); shop('nd', 'next_day', '20:00', MON_SAT); shop('wk', 'next_day', '17:30', MON_FRI);
add('direct:sd:1', 'SD Lights', 'Desk lamp same day'); add('direct:nd:1', 'ND Lights', 'Desk lamp next day'); add('direct:wk:1', 'WK Lights', 'Desk lamp weekdays');
// A local shop that opens on Wednesdays only, for "next day the shop is open".
db.prepare("INSERT INTO local_shops (id, name, areas, how, days) VALUES ('wed', 'Wednesday Lamps', 'SE15', 'own', '3')").run();
add('local:wed:1', 'Wednesday Lamps', 'Desk lamp local', 'today');
// A local shop open every day (empty days), for bank holidays: until 25 Dec 2026 daysUntilOpen in worker.js only knew
// weekdays, so on Christmas Day itself this shop showed as open today (found in the 25 Dec overnight sweep).
db.prepare("INSERT INTO local_shops (id, name, areas, how, days) VALUES ('ed', 'Every Day Lamps', 'SE15', 'own', '')").run();
add('local:ed:1', 'Every Day Lamps', 'Desk lamp every day', 'today');
// eBay (mocked): what its sellers say today, set before each moment. Each listing: [name, the seller's latest delivery date].
let EBAY = [];
const NEXT_DAY_SERVICE = { id: 'nd-courier', retailer: 'Test courier', service: 'Next day', kind: 'next_day', noDeliveryOnBankHolidays: true, hours: { all: { cutoff: '23:59' } } };
globalThis.fetch = async u => { u = String(u);
  if (u.includes('registry')) return new Response(JSON.stringify({ services: [NEXT_DAY_SERVICE], bankHolidays: { 'england-wales': HOLS } }));
  if (u.includes('oauth2/token')) return new Response(JSON.stringify({ access_token: 'T', expires_in: 7200 }));
  if (u.includes('itemLocationCountry%3AGB')) return new Response(JSON.stringify({ itemSummaries: EBAY.map(([title, max], i) => ({ title, price: { value: '15.00' }, itemWebUrl: 'https://www.ebay.co.uk/itm/' + i, shippingOptions: [{ shippingCost: { value: '0.00' }, maxEstimatedDeliveryDate: max }] })) }));
  return new Response(JSON.stringify({ itemSummaries: [] })); };
const ENV = { DB: D1, EBAY_CLIENT_ID: 'e', EBAY_CLIENT_SECRET: 's' };
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-03-01T12:00:00Z') });
const at = async iso => {
  mock.timers.setTime(Date.parse(iso));
  db.prepare('UPDATE direct_shops SET feed_ok = ?').run(new Date(Date.parse(iso) - 3600e3).toISOString()); // every shop's file was read an hour ago
  const j = await (await worker.fetch(new Request('https://api.test/search?q=desk%20lamp&area=SE15%204AA'), ENV, { waitUntil() {} })).json();
  return { ...Object.fromEntries(j.products.filter(p => p.shopId).map(p => [p.shopId, p])), ebay: Object.fromEntries(j.products.filter(p => p.shop === 'eBay').map(p => [p.name, p.speed])) };
};
const is = (p, speed, date) => p && p.speed === speed && (p.arriveDate || null) === date;
const say = p => (p ? `${p.speed} ${p.arriveDate || '-'}` : 'missing');
// The moments run forward in time, as a real clock does (the worker keeps the shop list for 2 minutes and the registry for 10).
EBAY = [['Desk lamp by Sunday', '2026-03-29T18:00:00Z'], ['Desk lamp by Monday', '2026-03-30T18:00:00Z']];
let r = await at('2026-03-28T23:30:00Z'); // Saturday 23:30 in the UK, the night the clocks go forward
ok(r.ebay['Desk lamp by Sunday'] === 'tomorrow' && r.ebay['Desk lamp by Monday'] === 'later', 'Sat 28 Mar 23:30: an eBay listing due Sunday is "tomorrow"; one due Monday is not (24 hours on, the UK clock already says Monday) — got ' + JSON.stringify(r.ebay));
ok(is(r.sd, 'tomorrow', '2026-03-29'), 'Sat 28 Mar 23:30: same-day shop (last orders 15:00) says tomorrow, Sunday — got ' + say(r.sd));
ok(r.sd.cutoff === null, 'no "order by" time is shown on a result that no longer arrives today');
ok(is(r.nd, 'later', '2026-03-31') && is(r.wk, 'later', '2026-03-31'), 'Sat 28 Mar 23:30: next-day shops send on Monday, so Tuesday 31 March — got ' + say(r.nd) + ' / ' + say(r.wk));
ok(is(r.wed, 'later', '2026-04-01'), 'Sat 28 Mar 23:30: the Wednesday-only local shop says Wednesday 1 April, though the clocks change in between — got ' + say(r.wed));
r = await at('2026-03-29T01:30:00Z'); // 02:30 British Summer Time, Sunday
ok(is(r.sd, 'today', '2026-03-29') && r.sd.cutoff === 15, 'Sun 29 Mar 02:30 (clocks just changed): same-day shop says today, order by 15:00 — got ' + say(r.sd));
r = await at('2026-06-30T23:30:00Z'); // already Wednesday 1 July in the UK (00:30), still Tuesday by the world clock
ok(is(r.sd, 'today', '2026-07-01'), 'Wed 1 Jul 00:30 UK (still 30 June UTC): same-day shop says today, 1 July — got ' + say(r.sd));
ok(is(r.nd, 'tomorrow', '2026-07-02'), 'Wed 1 Jul 00:30 UK: next-day shop says tomorrow, Thursday 2 July (by the world clock it would wrongly be "later") — got ' + say(r.nd));
ok(r.wed && r.wed.speed === 'today' && !r.wed.arriveDate, 'Wed 1 Jul 00:30 UK: the Wednesday-only local shop is open today — got ' + say(r.wed));
r = await at('2026-07-01T13:59:00Z'); // 14:59 in the UK
ok(is(r.sd, 'today', '2026-07-01'), 'Wed 1 Jul 14:59 UK: one minute before the same-day shop’s last order time, still today — got ' + say(r.sd));
r = await at('2026-07-01T14:30:00Z'); // 15:30 in the UK, 14:30 by the world clock
ok(is(r.sd, 'tomorrow', '2026-07-02'), 'Wed 1 Jul 15:30 UK: the same-day shop’s 15:00 has passed (summer time counted), so tomorrow — got ' + say(r.sd));
r = await at('2026-07-01T18:45:00Z'); // 19:45 in the UK
ok(is(r.nd, 'tomorrow', '2026-07-02') && is(r.wk, 'later', '2026-07-03'), 'Wed 1 Jul 19:45 UK: the 20:00 shop still says tomorrow; the 17:30 shop says Friday — got ' + say(r.nd) + ' / ' + say(r.wk));
r = await at('2026-07-01T19:00:00Z'); // 20:00 in the UK exactly
ok(is(r.nd, 'later', '2026-07-03'), 'Wed 1 Jul 20:00 UK exactly: the 20:00 shop no longer says tomorrow — got ' + say(r.nd));
r = await at('2026-07-01T23:10:00Z'); // Thursday 00:10 in the UK: yesterday's Wednesday is over
ok(is(r.wed, 'later', '2026-07-08'), 'Thu 2 Jul 00:10 UK: the Wednesday-only local shop now says next Wednesday, 8 July — got ' + say(r.wed));
EBAY = [['Desk lamp by Sunday night', '2026-10-25T20:00:00Z'], ['Desk lamp by Monday', '2026-10-26T18:00:00Z'], ['Desk lamp by Tuesday', '2026-10-27T18:00:00Z']];
r = await at('2026-10-24T23:30:00Z'); // Sunday 25 Oct 00:30 summer time; the clocks go back at 02:00
ok(r.ebay['Desk lamp by Sunday night'] === 'today' && r.ebay['Desk lamp by Monday'] === 'tomorrow' && r.ebay['Desk lamp by Tuesday'] === 'later', 'Sun 25 Oct 00:30 UK: eBay listings due Sunday, Monday, Tuesday are today, tomorrow, later (24 hours on it is still Sunday by the UK clock) — got ' + JSON.stringify(r.ebay));
ok(is(r.sd, 'today', '2026-10-25') && is(r.nd, 'later', '2026-10-27'), 'Sun 25 Oct 00:30 UK: same-day shop says today; next-day shop sends Monday, arrives Tuesday 27th — got ' + say(r.sd) + ' / ' + say(r.nd));
ok(is(r.wed, 'later', '2026-10-28'), 'Sun 25 Oct 00:30 UK: the Wednesday-only local shop says Wednesday 28 October — got ' + say(r.wed));
r = await at('2026-10-25T01:30:00Z'); // 01:30 Greenwich time, the hour that happens twice
ok(is(r.sd, 'today', '2026-10-25'), 'Sun 25 Oct 01:30 UK (clocks just went back): still today — got ' + say(r.sd));
r = await at('2026-12-24T10:00:00Z'); // Christmas Eve, a Thursday
ok(is(r.sd, 'today', '2026-12-24'), 'Christmas Eve 10:00: same-day shop says today — got ' + say(r.sd));
ok(is(r.nd, 'later', '2026-12-29') && is(r.wk, 'later', '2026-12-29'), 'Christmas Eve 10:00: next-day shops say Tuesday 29 Dec (the bank holiday on Monday 28th comes from the registry file) — got ' + say(r.nd) + ' / ' + say(r.wk));
r = await at('2026-12-25T09:00:00Z');
ok(is(r.sd, 'later', '2026-12-27'), 'Christmas Day: the every-day same-day shop says Sunday 27th, not today or Boxing Day — got ' + say(r.sd));
ok(is(r.ed, 'later', '2026-12-27'), 'Christmas Day: the every-day local shop is shut today and Boxing Day, so Sunday 27th — got ' + say(r.ed));
r = await at('2026-12-28T10:00:00Z'); // Monday 28 Dec, the Boxing Day bank holiday (from the registry file)
ok(is(r.ed, 'tomorrow', null), 'Mon 28 Dec (bank holiday): the every-day local shop says tomorrow, not today — got ' + say(r.ed));
r = await at('2026-12-31T21:00:00Z');
ok(is(r.nd, 'later', '2027-01-05'), 'New Year’s Eve 21:00: sent Monday 4 Jan, arrives Tuesday 5 Jan — got ' + say(r.nd));
ok(is(r.ed, 'today', null), 'New Year’s Eve: an ordinary day, the every-day local shop is open today — got ' + say(r.ed));
// A shop whose file has not been read for 48 hours is left out rather than shown with stale prices.
mock.timers.setTime(Date.parse('2027-01-03T21:00:01Z'));
const stale = await (await worker.fetch(new Request('https://api.test/search?q=desk%20lamp&area=SE15'), { DB: D1 }, { waitUntil() {} })).json();
ok(!stale.products.some(p => p.direct), 'three days later with no fresh file: NoLag Direct shops’ products are no longer shown');
mock.timers.reset();

// "No delivery tomorrow: it's a bank holiday" (/services, for next-day couriers that don't run on bank holidays).
// Easter Sunday 2027 is 28 March, the day the clocks go forward, and Easter Monday is a bank holiday.
const svc = async iso => (await (await worker.fetch(new Request('https://api.test/services?area=SE15&at=' + iso), ENV)).json()).services[0];
let s = await svc('2027-03-25T12:00:00Z');
ok(s.state === 'closed' && /bank holiday/.test(s.why), 'Thursday 25 March 2027: tomorrow is Good Friday, so the next-day courier is closed for today’s orders');
s = await svc('2027-03-27T23:30:00Z');
ok(s.state === 'open', 'Saturday 27 March 2027, 23:30: tomorrow is Easter Sunday, not a bank holiday (24 hours on, the UK clock says Easter Monday) — got ' + s.state + ' ' + (s.why || ''));
s = await svc('2027-03-28T12:00:00Z');
ok(s.state === 'closed', 'Easter Sunday 2027: tomorrow is Easter Monday, a bank holiday');
s = await svc('2027-03-29T12:00:00Z');
ok(s.state === 'open', 'Easter Monday 2027: tomorrow, Tuesday, is an ordinary day');
console.log(`\n${pass} passed, ${fail} failed`);
