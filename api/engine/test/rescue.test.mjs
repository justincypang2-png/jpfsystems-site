// "Try these shops" when a search finds nothing (live version of the Sandbox experiment no-match-rescue, approved by JP on 13 Dec 2026).
import { readFileSync } from 'node:fs';
import { rescueLinks, pickShops, kindsOf } from '../rescue.mjs';
import * as lab from '../../lab/experiments/no-match-rescue.js';
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const names = l => l.map(s => s.name).join(', ');
const routes = [
  { id: 'umbrellaheaven', name: 'Umbrella Heaven', market: 'GB', sells: 'home', status: 'checked', delivery: 'next_day', site: 'https://www.umbrellaheaven.com/', cutoff: '14:00', fee: '£4.95', notes: 'Umbrella specialist. phone 01234' },
  { id: 'teamakers', name: 'The Tea Makers', market: 'GB', sells: 'food', search_url: 'https://www.theteamakers.co.uk/search?q={q}', status: 'checked', delivery: 'next_day', notes: 'Loose tea and matcha.' },
  { id: 'candles', name: 'Candle Shop', market: 'GB', sells: 'home', status: 'checked', delivery: 'next_day', site: 'https://candles.example/', notes: 'Scented candles.' },
  { id: 'bad', name: 'Bad', market: 'GB', sells: 'home', status: 'checked', delivery: 'next_day', site: 'javascript:alert(1)', notes: 'Umbrella things.' },
  { id: 'abroadshop', name: 'Abroad', market: 'US', sells: 'home', status: 'checked', delivery: 'next_day', site: 'https://abroad.example/', notes: 'Umbrella shop.' },
];
// A database stand-in: answers the shop list and the Shopify reads.
const db = (rows, shopify = []) => ({ DB: { prepare: sql => ({ bind() { return this; }, async all() { return { results: /shop_routes/.test(sql) ? rows : shopify.map(shop => ({ shop })) }; } }) } });
let l = await rescueLinks(db(routes), 'umbrella');
{ const u = l.find(s => s.id === 'umbrellaheaven');
  ok(u && u.delivery === 'Next-day delivery if ordered by 14:00, £4.95' && u.homeOnly && l.indexOf(u) < l.findIndex(s => s.id === 'amazon'), 'umbrella: the umbrella specialist is offered before Amazon, with its delivery facts, marked as a home page (' + names(l) + ')'); }
ok(!l.some(s => s.id === 'candles' || s.id === 'bad' || s.id === 'abroadshop'), 'no broad candle shop, no unsafe link, no overseas shop');
ok(l.length <= 5 && l.some(s => s.id === 'amazon' && s.url.includes('tag=jpfsystems-21')), 'at most 5 links and Amazon keeps the Vefra tag');
l = await rescueLinks(db(routes, ['umbrellaheaven']), 'umbrella');
ok(l[0].id === 'umbrellaheaven' && l[0].url === 'https://www.umbrellaheaven.com/search?q=umbrella' && !l[0].homeOnly, 'a Shopify shop Vefra read this week opens on its own search page');
l = await rescueLinks(db(routes), 'matcha');
ok(l.some(s => s.id === 'teamakers' && s.url === 'https://www.theteamakers.co.uk/search?q=matcha'), 'matcha offers the tea shop on its own search page (' + names(l) + ')');
l = await rescueLinks(db([]), 'zxqv thing');
ok(names(l) === 'Amazon, eBay UK', 'an unclear search only offers the shops that sell almost everything');
l = await rescueLinks({ DB: { prepare() { throw new Error('no table'); } } }, 'laptop gtx1050 graphics card');
ok(l.length === 5 && l.every(s => s.url.startsWith('https://') && /gtx1050/.test(s.url)), 'with no tables it still offers 5 big-shop search pages (' + names(l) + ')');
ok((await rescueLinks(db(routes), '   ')).length === 0, 'an empty search gets no links');
// The live copy picks exactly what the Sandbox trials tested.
for (const q of ['umbrella', 'matcha', 'kids headphones', 'nintendo switch game', 'printer ink', 'xyz'])
  ok(JSON.stringify(pickShops(q, kindsOf(q), routes, new Set(['umbrellaheaven']))) === JSON.stringify(lab.pickShops(q, lab.kindsOf(q), routes, new Set(['umbrellaheaven']))), 'live and Sandbox pick the same shops for "' + q + '"');
// The page: only safe https links, at most 5, with delivery facts and the home-page note.
const site = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
const part = site.split('/*RESCUE-START*/')[1].split('/*RESCUE-END*/')[0];
const { rescueItems } = new Function(part + '; return { rescueItems };')();
const items = rescueItems([{ id: 'a', name: 'A', url: 'https://a.example/s?q=x', delivery: 'Next-day delivery if ordered by 14:00' }, { id: 'b', name: 'B', url: 'javascript:alert(1)' },
  { id: 'c', name: 'C', url: 'https://c.example/', homeOnly: true }, ...Array.from({ length: 6 }, (_, i) => ({ id: 'x' + i, name: 'X', url: 'https://x.example/' }))]);
ok(items.length === 5 && !items.some(s => s.id === 'b'), 'the page shows at most 5 links and drops unsafe ones');
// facts is one fact per entry (28 Dec 2026): the page shows each in its own <span>, so the translator matches each
// known string separately instead of missing the joined "A; B" English string in all 11 languages.
ok(items[0].facts.join('; ') === 'Next-day delivery if ordered by 14:00' && /home page/.test(items[1].facts.join('; ')), 'the page shows delivery facts and says when a link opens a home page');
ok(/id="rescue"/.test(site) && /drawRescue\(label,RESCUE\[key\]/.test(site), 'the page has the "Try these shops" box and fills it when nothing matched');
