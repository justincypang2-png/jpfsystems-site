// A repeat of the same /search within 5 minutes is answered from the Worker's memory (27 Dec 2026 sprint): the hourly
// search-speed trials that day took 782-1444 ms end to end ("pram" 782, "hdmi cable" 1391, "slippers" 1444), all of it
// waiting on sources, so the second shopper asking the same thing should not wait again. The staleness is the same the
// response header has always declared (public, max-age=300). Real SQLite stands in for D1, as trace.test.mjs does;
// D1 statements are counted to prove a repeat prepares none.
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
const { default: worker, SEARCH_CACHE } = await import('../../worker.js');
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const db = new DatabaseSync(':memory:');
readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8').split(';').map(s => s.trim()).filter(Boolean).forEach(s => db.exec(s));
const add = (rid, id, shop, name, price, speed, dfee) => {
  db.prepare('INSERT INTO products (rid, id, shop, name, brand, cat, price, img, url, stock, speed, arrive, dfee, updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(rid, id, shop, name, '', 'Kitchen', price, 'https://img.test/' + rid, 'https://t.test/' + rid, 'in', speed, '', dfee, '2026-12-27');
  db.prepare('INSERT INTO pfts (rowid, name, brand, cat) VALUES (?,?,?,?)').run(rid, name, '', 'Kitchen');
};
add(1, 'aw:1', 'Argos', 'Steel kettle 1.7L', 24.99, 'today', '£3.95 delivery');
add(2, 'aw:2', 'Currys', 'Rapid boil kettle white', 19.99, 'tomorrow', 'Free delivery');
db.prepare("INSERT INTO shops (name, products, updated) VALUES ('Argos', 1, '2026-12-27T03:17:00Z'), ('Currys', 1, '2026-12-27T03:17:00Z')").run();
let prepares = 0;
const D1 = { prepare(sql) { prepares++; const st = db.prepare(sql); let a = []; return { bind(...x) { a = x; return this; }, async all() { return { results: st.all(...a) }; }, async run() { return st.run(...a); } }; } };
const call = async path => worker.fetch(new Request('https://api.test' + path), { DB: D1 }, { waitUntil() {} });

SEARCH_CACHE.clear();
const first = await call('/search?q=kettle&area=SE15');
const firstBody = await first.text(), askedFirst = prepares;
ok(JSON.parse(firstBody).products.length === 2 && askedFirst > 0, 'first search: 2 kettles, read from the database');
ok(first.headers.get('Cache-Control') === 'public, max-age=300', 'first search: the 5-minute staleness is declared, as it always was');

// The same search again, inside 5 minutes: same answer, from memory, no database statement prepared.
const again = await call('/search?q=kettle&area=SE15');
ok(await again.text() === firstBody, 'the repeat gives byte-for-byte the same answer');
ok(prepares === askedFirst, 'the repeat prepared no database statement');
ok(again.headers.get('Cache-Control') === 'public, max-age=300', 'the repeat declares the same staleness');

// The order of the query parameters must not matter — the key is the sorted parameters, not the raw string.
await call('/search?area=SE15&q=kettle');
ok(prepares === askedFirst, 'the same parameters in another order are the same search');

// A different search is not the same key: area and q variants each read afresh.
await call('/search?q=kettle');
const askedNoArea = prepares;
ok(askedNoArea > askedFirst, 'the same words without an area is a different search, read afresh');
await call('/search?q=kettle&area=M1');
ok(prepares > askedNoArea, 'another area is a different search, read afresh');

// A traced search never reads or writes the memory: it exists to measure the real sources.
const before = prepares;
const traced = await (await call('/search?q=kettle&area=SE15&trace=1')).json();
ok(prepares > before && traced.trace && typeof traced.trace.ms === 'number', 'trace=1 reads the real sources even though the plain answer is saved');
const afterTrace = prepares;
await call('/search?q=kettle&area=SE15');
ok(prepares === afterTrace, 'the traced search did not overwrite or empty the saved plain answer');

// After 5 minutes the saved answer has gone stale and the database is read again.
const realNow = Date.now;
Date.now = () => realNow() + 300001;
try {
  const stale = prepares;
  const later = await (await call('/search?q=kettle&area=SE15')).json();
  ok(prepares > stale && later.products.length === 2, 'after 5 minutes the same search reads the database again');
} finally { Date.now = realNow; }
