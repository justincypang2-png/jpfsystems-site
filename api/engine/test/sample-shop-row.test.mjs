// Idea 6: the made-up "Your shop here" row never appears in search results (products or local shops),
// and with no local shops the page still offers the "Run a local shop near …?" link instead.
import { readFileSync } from 'node:fs';
const site = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
const ok=(c,m)=>{ if(!c){ console.error('FAIL',m); process.exitCode=1;} else console.log('ok  ',m); };
const script = site.split('<script').slice(1).join('<script');
ok(!/shop:\s*'Your shop here'/.test(script), 'no "Your shop here" product row in the sample products');
ok(!/name:\s*'Your shop here'/.test(script), 'no "Your shop here" local shop row');
ok(!/shopId:\s*'example'/.test(script), 'no example shop id left in product rows');
ok(/Run a local shop near \$\{d\}\?/.test(script), 'the "Run a local shop near …?" link is still offered when no local shop covers the area');
ok(/SAMPLE_PRODUCTS:\s*false/.test(site), 'made-up sample products stay off on the live site');
