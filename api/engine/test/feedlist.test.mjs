// The saved list of Awin product files: names and numbers, never a link, because every link carries the Awin key.
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } };

const csv = `"Advertiser ID","Advertiser Name","Primary Region","Membership Status","Feed ID","Feed Name","Language","Vertical","Last Imported","Last Checked","No of products","URL"
"101","O'Neill's Shop","GB","Not Joined","9","Default","English","retail","2026-12-30 10:00:00","2026-12-31","1200","https://productdata.awin.com/datafeed/download/apikey/SECRETKEY/fid/9"
"102","Coes","GB","active","10","Default","English","retail","2026-12-31 10:00:00","2026-12-31","8773","https://productdata.awin.com/datafeed/download/apikey/SECRETKEY/fid/10"
`;
const srv = createServer((q, r) => r.end(csv)).listen(0); await new Promise(r => srv.once('listening', r));
const file = join(mkdtempSync(join(tmpdir(), 'feedlist-')), 'x.db'), db = new DatabaseSync(file);
db.exec('CREATE TABLE lab_cache (k TEXT PRIMARY KEY, ts TEXT, v TEXT)');
Object.assign(process.env, { LOCAL_DB: file, FEED_LIST_URL: `http://127.0.0.1:${srv.address().port}/list.csv`, LIST_ONLY: 'yes' });
const lines = [], say = console.log; console.log = (...a) => lines.push(a.join(' '));
const { main, FEEDLIST_KEY, feedListRow } = await import('../import.mjs');
await main(); console.log = say; srv.close();
const row = db.prepare('SELECT v FROM lab_cache WHERE k = ?').get(FEEDLIST_KEY), v = JSON.parse(row.v);
ok(v.length === 2 && v[0][1] === "O'Neill's Shop" && v[0][2] === 'Not Joined' && v[0][6] === 1200 && v[1][1] === 'Coes', 'every listed shop is saved with its status and size: ' + row.v);
ok(!/SECRETKEY|apikey|https?:/i.test(row.v) && !lines.some(l => /SECRETKEY|apikey|O'Neill/i.test(l)), 'no link, no key, and no shop name in the public log');
ok(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'products'").get().n === 0, 'list only: no products are read or saved');
const many = Array.from({ length: 1500 }, (_, i) => ({ 'advertiser id': String(i), 'advertiser name': 'A Fairly Long Shop Name Ltd ' + i, 'membership status': 'Not Joined', 'primary region': i % 2 ? 'GB' : 'DE', vertical: 'retail', language: 'English', 'no of products': '5', 'last imported': '2026-12-30 10:00:00' }));
const cut = feedListRow(many), kept = JSON.parse(cut);
ok(cut.length <= 90000 && kept.length > 900 && kept.filter(r => r[3] === 'GB').length === 750, `a list too long for one row keeps every UK shop and still fits (${kept.length} of 1,500 kept, ${cut.length} characters)`);
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
