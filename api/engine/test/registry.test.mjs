// Shop registry: the file is complete and dated, and /services says correctly who can still deliver, where and when.
import { readFileSync } from 'node:fs';
const { default: worker } = await import('../../worker.js');
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const REG = JSON.parse(readFileSync(new URL('../../../data/registry.json', import.meta.url), 'utf8'));
const site = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');

// The file itself
const ids = REG.services.map(s => s.id), siteIds = [...site.matchAll(/\{id:'([a-z]+)', /g)].map(m => m[1]).filter(id => /^(amznow|boots|ubereats|deliveroo|johnlewis|argos|amazon|currys)$/.test(id));
ok(new Set(ids).size === ids.length, 'every service id is unique');
ok(siteIds.every(id => ids.includes(id)), 'every shop on the site has a registry entry (' + siteIds.join(', ') + ')');
ok(REG.services.every(s => ['same_day', 'rapid', 'next_day'].includes(s.kind) && s.hours && s.hours.all && /^\d\d:\d\d$/.test(s.hours.all.cutoff)), 'every service has a kind and a cut-off as HH:MM');
ok(REG.services.every(s => s.hoursConfidence === 'estimate' || (s.sources.length && s.sources.every(x => /^https:\/\//.test(x.url) && /^\d{4}-\d\d-\d\d$/.test(x.checked) && x.summary))), 'every fact marked official has a source link, a summary and the date it was checked');
ok(REG.services.every(s => /^\d{4}-\d\d-\d\d$/.test(s.nextCheck)), 'every service has a next-check date');
ok(REG.bankHolidays['england-wales'].includes('2026-12-28') && REG.bankHolidays['england-wales'].includes('2027-01-01'), 'bank holidays include the Boxing Day substitute (28 Dec 2026) and New Year’s Day 2027');

// The engine's answers (registry served from a mocked website)
globalThis.fetch = async u => String(u).includes('registry.json') ? new Response(JSON.stringify(REG)) : new Response('{}', { status: 404 });
const svc = async (area, at) => { const j = await (await worker.fetch(new Request(`https://api.test/services?area=${area}&at=${at}`), {}, {})).json(); return Object.fromEntries(j.services.map(s => [s.id, s])); };

let S = await svc('SE15', '2026-12-02T14:00:00Z'); // Wednesday 2pm
// Argos Fast Track: order before 1pm for 9pm delivery (help.argos.co.uk, re-checked 2 Jan 2027; it said 5pm / 10pm on 2 Dec),
// so at 2pm it is already past the cut-off; at 11am there are 2 hours left.
ok(S.argos.state === 'after_cutoff', 'Wed 2pm, Peckham: Argos same-day closed, past its 1pm cut-off');
ok(S.amazon.state === 'maybe' && S.amazon.laterInSomeAreas === '17:00', 'Wed 2pm: Amazon same-day is past noon but some areas take orders until 5pm');
ok(S.amznow.state === 'open' && S.johnlewis.state === 'open' && S.currys.state === 'open', 'Peckham: Amazon Now, John Lewis rapid and Currys next-day all open');
ok(S.argos.checked === '2027-01-02' && S.argos.sources.length === 2, 'each answer carries its sources and when they were checked');
S = await svc('SE15', '2026-12-02T11:00:00Z');
ok(S.argos.state === 'open' && S.argos.minutesLeft === 120, 'Wed 11am, Peckham: Argos open, 2 hours left before 1pm');

S = await svc('SE15', '2026-12-02T18:30:00Z');
ok(S.argos.state === 'after_cutoff' && S.amazon.state === 'after_cutoff' && S.boots.state === 'open', '6:30pm: Argos and Amazon same-day closed, Boots on the apps still open');

S = await svc('LS1', '2026-12-02T11:00:00Z');
ok(S.amznow.state === 'not_here' && S.johnlewis.state === 'not_here' && S.argos.state === 'open', 'Leeds: no Amazon Now or John Lewis rapid; Argos yes');
S = await svc('EC1A', '2026-12-02T14:00:00Z');
ok(S.amznow.state === 'open', 'EC1A counts as EC1 for Amazon Now');
S = await svc('HS1', '2026-12-02T14:00:00Z');
ok(S.argos.state === 'not_here' && S.currys.state === 'not_here', 'Outer Hebrides: national same-day and next-day services don’t reach');

S = await svc('SE15', '2026-12-24T12:00:00Z');
ok(S.currys.state === 'closed' && /bank holiday/.test(S.currys.why) && S.argos.state === 'open', 'Christmas Eve noon: no Currys next-day (25th is a bank holiday); Argos still open');
S = await svc('SE15', '2026-12-25T12:00:00Z');
ok(S.argos.state === 'closed' && S.amazon.state === 'closed' && S.boots.state === 'closed', 'Christmas Day: Argos, Amazon and Boots closed');
// Boxing Day itself: John Lewis keeps nearly all shops shut (34 of 36 in 2026, per the sources on its registry entry,
// checked 26 Dec 2026), so its rapid delivery — picked from the shops — can't run; Argos and Boots do trade on 26 Dec.
S = await svc('SE15', '2026-12-26T12:00:00Z');
ok(S.johnlewis.state === 'closed' && S.argos.state === 'open' && S.boots.state === 'open', 'Boxing Day: John Lewis rapid closed (shops shut); Argos and Boots open');
S = await svc('SE15', '2026-12-27T12:00:00Z');
ok(S.currys.state === 'closed', 'Sunday 27 Dec: no Currys next-day, Monday 28th is the Boxing Day bank holiday');
S = await svc('SE15', '2026-12-02T07:00:00Z');
ok(S.amznow.state === 'not_open_yet' && S.amznow.opens === '08:00', '7am: Amazon Now not open yet (opens 8am, an estimate)');
S = await svc('SE15', '2026-07-01T12:30:00Z'); // summer time: 1:30pm in the UK
ok(S.argos.state === 'after_cutoff', 'summer time is handled: 12:30 UTC in July is 1:30pm UK, after Argos’s 1pm cut-off');
S = await svc('SE15', '2026-07-01T11:30:00Z'); // 12:30pm in the UK
ok(S.argos.state === 'open', 'summer time: 11:30 UTC in July is 12:30pm UK, still before Argos’s 1pm cut-off');

const st = await (await worker.fetch(new Request('https://api.test/status'), { DB: { prepare() { return { bind() { return this; }, async all() { return { results: [] }; } }; } } }, {})).json();
ok(st.registry && st.registry.services === REG.services.filter(x => !x.parked).length && st.registry.estimates.includes('boots'), 'status lists the registry and which services still rely on estimated hours');
ok(JSON.stringify(st.registry.parked) === JSON.stringify(REG.services.filter(x => x.parked).map(x => x.id)) && st.registry.parked.includes('deliveroo'), 'parked services (Uber Eats, Deliveroo) are listed as parked, not as live');
