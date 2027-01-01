// Idea 19: HQ labels Sell on Vefra applications that look like a sales pitch rather than a shop. The first case is the real
// "Tourist" application of 18 Dec (home page as the file link, 404, 13 categories, notes offering to list Vefra in a catalogue).
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.error('FAIL', m); process.exitCode = 1; } else { pass++; console.log('ok  ', m); } };
process.on('exit', () => console.log(`\n${pass} passed, ${fail} failed`));
import { readFileSync } from 'node:fs';
const { notAShopSigns } = await import('../direct.mjs');
const all13 = 'electronics,home,diy,gifts,toys,beauty,health,baby,fashion,sports,pets,books,food'.split(',');

const tourist = notAShopSigns({ site: 'https://touristcove.com', feedUrl: 'https://touristcove.com', sells: all13, check: { items: 0, verdict: 'bad' },
  notes: 'Hi, We run Tourist, a catalogue for travelers, and we want to add your business to it. It is free and there is no commission. If you want, reply "yes" and I will add you.' });
ok(tourist.likely, 'the 18 Dec "Tourist" application is labelled probably not a shop');
ok(tourist.signs.length === 3 && /home page/.test(tourist.signs[0]) && /offer to Vefra/.test(tourist.signs[1]) && /13 categories/.test(tourist.signs[2]), 'with three plain reasons: home page link, pitch notes, every category');

const realShop = notAShopSigns({ site: 'https://www.gadgethub.test', feedUrl: 'https://www.gadgethub.test/feeds/google.xml', sells: ['electronics', 'home'],
  check: { items: 120, verdict: 'good' }, notes: 'We deliver next day across London, order by 8pm.' });
ok(!realShop.likely && realShop.signs.length === 0, 'a normal shop with a working file and plain notes gets no label');

const brokenFile = notAShopSigns({ site: 'https://kettles.test', feedUrl: 'https://kettles.test/products.csv', sells: ['home'], check: { items: 0, verdict: 'bad' }, notes: '' });
ok(!brokenFile.likely && brokenFile.signs.length === 1, 'a real shop whose file link is broken is not called "not a shop" (one sign only)');

const seo = notAShopSigns({ site: 'https://agency.test', feedUrl: 'https://agency.test/products.csv', sells: ['gifts'], check: { items: 0 }, notes: 'We offer SEO and backlinks to grow your store.' });
ok(seo.likely, 'SEO/backlink pitch with no readable file is labelled');

const pitchButFile = notAShopSigns({ site: 'https://shop.test', feedUrl: 'https://shop.test/feed.xml', sells: ['toys'], check: { items: 40 }, notes: 'Happy to feature your logo on our packaging?' });
ok(!pitchButFile.likely, 'pitch-like words alone, with a working product file, are not enough');

ok(!notAShopSigns({ site: '', feedUrl: 'not a url', sells: undefined, check: null, notes: null }).likely, 'missing or odd values do not crash');

const hq = readFileSync(new URL('../../../hq.html', import.meta.url), 'utf8');
ok(/x\.notShop && x\.notShop\.likely/.test(hq) && /Probably not a shop/.test(hq), 'HQ shows the label on waiting applications');
const w = readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
ok(/notShop: s\.status === 'applied' \? notAShopSigns/.test(w), 'the worker sends the label to HQ for applications only');
