// NoLag Lab: Box.co.uk, Appliances Direct and Chemist4U through their Webgains product feeds. Mocked feed only: nothing while the feed address is missing, quoted CSV read
// correctly even when split into pieces, only in-stock pounds prices with a safe https link, accessories left out, cheapest first.
const { default: exp, csvReader, columns, money, shippingCost, searchFeed } = await import('../../lab/experiments/webgains-box-feed.js?t=' + Date.now());
const { EXPERIMENTS } = await import('../../lab/experiments/index.js?t=' + Date.now());
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const FEED = [
  'id,title,description,link,image_link,availability,price,sale_price,shipping,brand,gtin',
  '1,"ASUS Vivobook 15 Laptop, 16GB","Fast, light\nlaptop",https://track.webgains.com/click.html?wgcampaignid=1&product=1,https://img.box.co.uk/1.jpg,in stock,549.99 GBP,499.99 GBP,GB::Standard:6.95 GBP,ASUS,4711387000000',
  '2,Lenovo IdeaPad Laptop 14,"He said ""great""",https://track.webgains.com/click.html?product=2,https://img.box.co.uk/2.jpg,in stock,399.00 GBP,,GB::Standard:0.00 GBP,Lenovo,',
  '3,Laptop sleeve 15 inch,case,https://track.webgains.com/click.html?product=3,,in stock,12.99 GBP,,,Generic,',
  '4,HP Laptop 15 out of stock,,https://track.webgains.com/click.html?product=4,,out of stock,299.00 GBP,,,HP,',
  '5,Dell Laptop in dollars,,https://track.webgains.com/click.html?product=5,,in stock,199.00 USD,,,Dell,',
  '6,Acer Laptop bad link,,javascript:alert(1),,in stock,250.00 GBP,,,Acer,',
  '7,Samsung Monitor 27,,https://track.webgains.com/click.html?product=7,,in stock,"1,199.00 GBP",,,Samsung,',
].join('\r\n') + '\r\n';
const enc = new TextEncoder();
const bodyOf = (text, size = 37) => (async function* () { for (let i = 0; i < text.length; i += size) yield enc.encode(text.slice(i, i + size)); })();

// CSV reading
const rows = []; const rd = csvReader(r => rows.push(r)); rd.push('a,"b, c","d ""e"""\n1,"line\nbreak",3'); rd.end();
ok(rows.length === 2 && rows[0][1] === 'b, c' && rows[0][2] === 'd "e"' && rows[1][1] === 'line\nbreak', 'quoted commas, quotes and line breaks are read correctly');
const c = columns(['﻿g:id', 'g:title', 'g:link', 'g:price']);
ok(c.id === 0 && c.title === 1 && c.link === 2 && c.price === 3, 'Google Shopping column names with g: are understood');
ok(money('1,299.00 GBP') === 1299 && money('49.5') === 49.5 && money('10.00 USD') === null && money('') === null, 'prices in pounds only');
ok(shippingCost('GB::Standard:6.95 GBP') === 6.95 && shippingCost('standard:3.00 GBP,priority:5.00 GBP') === 3 && shippingCost('') === null, 'cheapest delivery price read from the shipping column');

// Searching the feed (split into small pieces, as it arrives over the network)
const f = await searchFeed(bodyOf(FEED), 'laptop');
ok(f.columnsOk && f.rows === 7, 'all 7 products read, including one whose description has a line break');
ok(f.products.length === 2 && f.products[0].name.startsWith('Lenovo') && f.products[0].total === 399 && f.products[1].price === 499.99 && f.products[1].total === 506.94,
  'two laptops kept, cheapest delivered price first, sale price used when there is one');
ok(!f.products.some(p => /sleeve|out of stock|dollars|bad link/.test(p.name)), 'accessories, out-of-stock, non-pound and unsafe-link products left out');
ok(f.products.every(p => p.url.startsWith('https://')), 'every product links over https');
ok((await searchFeed(bodyOf(FEED), 'monitor')).products[0].price === 1199, 'prices with a thousands comma are read right');

// The experiment itself
let fetched = [];
globalThis.fetch = async u => { fetched.push(String(u)); return { ok: true, status: 200, body: bodyOf(FEED) }; };
let r = await exp.run({ env: {}, q: 'laptop' });
ok(r.ok === false && /WEBGAINS_BOX_FEED_URL/.test(r.needs) && /WEBGAINS_CHEMIST4U_FEED_URL/.test(r.needs) && r.products.length === 0 && fetched.length === 0, 'without the feed address it returns nothing, fetches nothing and says what it needs');
r = await exp.run({ env: { WEBGAINS_BOX_FEED_URL: 'http://insecure.example/feed' }, q: 'laptop' });
ok(r.ok === false && fetched.length === 0, 'a feed address that isn’t https is not used');
r = await exp.run({ env: { WEBGAINS_BOX_FEED_URL: 'https://feeds.webgains.example/box.csv' }, q: 'laptop' });
ok(r.ok && r.summary.found === 2 && r.summary.feedRows === 7 && /cheapest £399/.test(r.verdict), 'with the feed it finds Box laptops and says what it found');
ok(fetched.length === 1 && fetched[0] === 'https://feeds.webgains.example/box.csv', 'only the Webgains feed is fetched, never Box’s website');
r = await exp.run({ env: { WEBGAINS_BOX_FEED_URL: 'https://feeds.webgains.example/box.csv' }, q: 'toaster' });
ok(r.ok && r.summary.found === 0 && /nothing in stock/.test(r.verdict), 'no match is reported plainly');
globalThis.fetch = async () => ({ ok: true, status: 200, body: bodyOf('name,colour\nx,y\n') });
r = await exp.run({ env: { WEBGAINS_BOX_FEED_URL: 'https://feeds.webgains.example/box.csv' }, q: 'x' });
ok(r.ok === false && /expected columns/.test(r.error), 'a feed without title, price and link is refused');
globalThis.fetch = async () => ({ ok: false, status: 401, body: null });
r = await exp.run({ env: { WEBGAINS_BOX_FEED_URL: 'https://feeds.webgains.example/box.csv' }, q: 'laptop' });
ok(r.ok === false && /401/.test(r.error), 'a refused feed is reported, not hidden');
ok(EXPERIMENTS['webgains-box-feed']?.id === exp.id && EXPERIMENTS['webgains-box-feed'].needs.includes('WEBGAINS_BOX_FEED_URL') && EXPERIMENTS['webgains-box-feed'].needs.length === 6 && EXPERIMENTS['webgains-box-feed'].needs.includes('WEBGAINS_VALUELIGHTS_FEED_URL'), 'listed in the lab, marked as waiting for its six feed addresses (ValueLights, Anglia Tool Centre and Lyco added)');

// Several shops at once
const CHEM = ['id,title,link,availability,price,shipping', '9,Paracetamol 500mg Tablets 32,https://track.webgains.com/click.html?product=9,in stock,1.49 GBP,GB::Standard:3.99 GBP',
  '10,Laptop stand,https://track.webgains.com/click.html?product=10,in stock,19.00 GBP,'].join('\n') + '\n';
fetched = [];
globalThis.fetch = async u => { fetched.push(String(u)); if (/chemist/.test(u)) return { ok: true, status: 200, body: bodyOf(CHEM) }; if (/appliances/.test(u)) return { ok: false, status: 403, body: null }; return { ok: true, status: 200, body: bodyOf(FEED) }; };
const all = { WEBGAINS_BOX_FEED_URL: 'https://feeds.webgains.example/box.csv', WEBGAINS_APPLIANCESDIRECT_FEED_URL: 'https://feeds.webgains.example/appliances.csv', WEBGAINS_CHEMIST4U_FEED_URL: 'https://feeds.webgains.example/chemist.csv' };
r = await exp.run({ env: all, q: 'paracetamol' });
ok(r.ok && r.summary.found === 1 && r.products[0].shop === 'Chemist4U' && /Chemist4U/.test(r.verdict), 'a Chemist4U product is found and named with its shop');
ok(r.summary.feeds === 2 && r.summary.feedsFailed === 1 && /403/.test(r.verdict), 'one refused feed is reported while the other two still work');
ok(fetched.length === 3 && fetched.every(u => u.startsWith('https://feeds.webgains.example/')), 'only the three Webgains feeds are fetched, no shop website');
r = await exp.run({ env: { WEBGAINS_CHEMIST4U_FEED_URL: all.WEBGAINS_CHEMIST4U_FEED_URL }, q: 'paracetamol' });
ok(r.ok && r.summary.feeds === 1 && r.products.length === 1, 'works with just one shop’s feed saved');
const LAMPS = ['id,title,link,availability,price,shipping', '20,Brushed Chrome Desk Lamp,https://track.webgains.com/click.html?product=20,in stock,24.99 GBP,GB::Next Day:3.95 GBP',
  '21,LED Desk Lamp Bulb,https://track.webgains.com/click.html?product=21,out of stock,4.99 GBP,'].join('\n') + '\n';
fetched = [];
globalThis.fetch = async u => { fetched.push(String(u)); return { ok: true, status: 200, body: bodyOf(LAMPS) }; };
r = await exp.run({ env: { WEBGAINS_VALUELIGHTS_FEED_URL: 'https://feeds.webgains.example/valuelights.csv' }, q: 'desk lamp' });
ok(r.ok && r.products.length === 1 && r.products[0].shop === 'ValueLights' && r.products[0].total === 28.94 && fetched.length === 1, 'a ValueLights feed alone works: in-stock desk lamp found with its £3.95 delivery, out-of-stock left out');
globalThis.fetch = async () => { throw new Error('network down'); };
r = await exp.run({ env: all, q: 'laptop' });
ok(r.ok === false && /couldn’t be read/.test(r.error), 'a network failure on every feed is reported, not thrown');
const { waitingFor } = await import('../../lab/lab.js?t=' + Date.now());
ok(waitingFor(exp, {}) && !waitingFor(exp, { WEBGAINS_CHEMIST4U_FEED_URL: 'x' }) && waitingFor({ needs: 'K' }, {}) === 'K' && !waitingFor({}, {}), 'the lab tries it once any one feed address is saved');

// 13 Dec: Anglia Tool Centre and Lyco added; one saved feed is enough, and only that feed is fetched.
{
  const TOOLS = ['id,title,link,availability,price,shipping', '30,Makita 18V Cordless Drill Body,https://track.webgains.com/click.html?product=30,in stock,79.95 GBP,GB::Express:6.95 GBP',
    '31,HSS Drill Bit Set 19pc,https://track.webgains.com/click.html?product=31,in stock,29.95 GBP,'].join('\n') + '\n';
  const seen = [];
  globalThis.fetch = async u => { seen.push(String(u)); return { ok: true, status: 200, body: bodyOf(TOOLS) }; };
  const t1 = await exp.run({ env: { WEBGAINS_ANGLIATOOLCENTRE_FEED_URL: 'https://feeds.webgains.example/anglia.csv' }, q: 'cordless drill' });
  ok(t1.ok && t1.products[0]?.shop === 'Anglia Tool Centre' && t1.products[0].total === 86.9 && seen.length === 1 && seen[0] === 'https://feeds.webgains.example/anglia.csv', 'Anglia Tool Centre feed alone works, with delivery added, and only its feed is fetched');
  const none = await exp.run({ env: {}, q: 'desk lamp' });
  ok(!none.ok && /Anglia Tool Centre/.test(none.error) && /Lyco/.test(none.error) && /WEBGAINS_LYCO_FEED_URL/.test(none.error), 'without any feed it names all six shops and their setting names');
}
