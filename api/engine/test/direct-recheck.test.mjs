// Waiting applications get their product file re-checked about once a day (idea 20, approved by JP).
// Why: Tourist applied on 18 Dec 2026 and HQ still showed its apply-time verdict ("the link answered 404") on 30 Dec,
// so JP couldn't tell whether the shop had fixed its link. The re-check must only refresh check_json/checked:
// never status, never products (an application's items must not reach search before JP approves).
import { DatabaseSync } from 'node:sqlite'; import { readFileSync, rmSync } from 'node:fs';
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.error('FAIL', m); process.exitCode = 1; } else { pass++; console.log('ok  ', m); } };
process.on('exit', () => console.log(`\n${pass} passed, ${fail} failed`));
const DBFILE = '/tmp/nolag-direct-recheck-test.sqlite'; rmSync(DBFILE, { force: true });
process.env.LOCAL_DB = DBFILE;
const db = new DatabaseSync(DBFILE);
readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(s => s.trim()).filter(Boolean).forEach(s => db.exec(s));

// The outside world: one shop has fixed its file, one still answers 404.
let fetched = [];
globalThis.fetch = async u => { u = String(u); fetched.push(u);
  if (u === 'https://fixed.example.co.uk/products.csv') return new Response('name,price,link,in stock\nTravel adaptor UK,12.50,https://fixed.example.co.uk/p/1,yes\nNeck pillow,9.99,https://fixed.example.co.uk/p/2,yes\n', { status: 200 });
  return new Response('not found', { status: 404 });
};
const { recheckApplications } = await import('../import.mjs');

const NOW = Date.parse('2026-12-30T06:00:00Z');
const oldCheck = JSON.stringify({ verdict: 'bad', problems: ['NoLag couldn’t read the file: the link answered 404'], at: '2026-12-18T14:43:27.571Z' });
const ins = db.prepare("INSERT INTO direct_shops (id, name, host, feed_url, feed_type, status, check_json, checked) VALUES (?, ?, ?, ?, 'auto', ?, ?, ?)");
ins.run('fixed', 'Fixed Shop', 'fixed.example.co.uk', 'https://fixed.example.co.uk/products.csv', 'applied', oldCheck, '2026-12-18T14:43:27.571Z');
ins.run('broken', 'Broken Shop', 'broken.example.co.uk', 'https://broken.example.co.uk/products.csv', 'applied', oldCheck, '2026-12-18T14:43:27.571Z');
ins.run('fresh', 'Fresh Shop', 'fresh.example.co.uk', 'https://fresh.example.co.uk/products.csv', 'applied', oldCheck, '2026-12-30T01:00:00.000Z');
ins.run('live1', 'Live Shop', 'live.example.co.uk', 'https://live.example.co.uk/products.csv', 'live', oldCheck, '2026-12-18T14:43:27.571Z');

const r = await recheckApplications(NOW);
const row = id => db.prepare('SELECT * FROM direct_shops WHERE id = ?').get(id);
const chk = id => JSON.parse(row(id).check_json);

ok(r.checked === 2, 'two waiting applications were due (the one checked 5 hours ago was not): ' + r.checked);
ok(chk('fixed').verdict !== 'bad' && chk('fixed').usable === 2 && row('fixed').checked === '2026-12-30T06:00:00.000Z', 'a shop that fixed its link now shows a fresh, good verdict');
ok(chk('broken').verdict === 'bad' && /couldn’t read the file: HTTP 404/.test(chk('broken').problems[0]) && chk('broken').at === '2026-12-30T06:00:00.000Z', 'a link that still fails gets a dated "couldn’t read" verdict');
ok(row('fresh').checked === '2026-12-30T01:00:00.000Z' && !fetched.some(u => u.includes('fresh.example')), 'a file checked in the last 20 hours is left alone');
ok(row('live1').checked === '2026-12-18T14:43:27.571Z' && !fetched.some(u => u.includes('live.example')), 'live shops are not touched here (the main import reads them)');
ok(['fixed', 'broken', 'fresh'].every(id => row(id).status === 'applied'), 'status never changes: approving stays JP’s job');
ok(db.prepare("SELECT COUNT(*) AS n FROM products WHERE id LIKE 'direct:%'").get().n === 0, 'no products from an application reach search');

// Second run straight after: nothing is due, so no database writes.
fetched = [];
ok((await recheckApplications(NOW + 60e3)).checked === 0 && fetched.length === 0, 'running again within the day re-reads nothing');
