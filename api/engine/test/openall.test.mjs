// "Open every shop" on the live site (index.html): which shops a search opens. The pure part of the page script is run on its own.
import { readFileSync } from 'node:fs';
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const site = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
const part = site.split('/*OPENALL-START*/')[1].split('/*OPENALL-END*/')[0];
const { openAllLinks, oeKinds } = new Function(part + '; return { openAllLinks, oeKinds };')();
const names = l => l.map(s => s.name).join(', ');
const specialists = [
  { id: 'argos', name: 'Argos', url: 'https://www.argos.co.uk/' },
  { id: 'goodandproper', name: 'Good & Proper Tea', url: 'https://goodandpropertea.com/', searchLink: false, delivery: 'next_day', cutoff: '12:00', fee: '£6.50' },
  { id: 'teamakers', name: 'The Tea Makers', url: 'https://www.theteamakers.co.uk/search?q=matcha', searchLink: true, delivery: 'next_day' },
  { id: 'third', name: 'Third shop', url: 'https://third.example/' },
  { id: 'bad', name: 'Bad', url: 'javascript:alert(1)' },
];
let l = openAllLinks('air fryer', []);
ok(names(l) === 'Argos, Amazon, Currys, John Lewis, eBay UK', 'air fryer opens the electronics shops, not Boots (' + names(l) + ')');
ok(l.find(s => s.id === 'amazon').url.includes('tag=jpfsystems-21'), 'the Amazon link keeps the NoLag tag');
ok(l.every(s => s.url.startsWith('https://') && s.url.includes('air')), 'every big-shop link is a search page with the searched words');
l = openAllLinks('scented candle', []);
ok(!l.some(s => s.id === 'currys') && l.some(s => s.id === 'johnlewis'), 'scented candle leaves out Currys (' + names(l) + ')');
l = openAllLinks('running shoes', []);
ok(l.some(s => s.id === 'johnlewis') && !l.some(s => s.id === 'currys'), 'running shoes keeps John Lewis');
l = openAllLinks('zxqv thing', specialists);
ok(l.length === 6 && !l.some(s => s.id === 'goodandproper'), 'an unclear search opens all 6 big shops and no specialist');
l = openAllLinks('matcha', specialists);
ok(names(l) === 'Amazon, eBay UK, Good & Proper Tea, The Tea Makers', 'matcha adds 2 checked tea shops after Amazon and eBay (' + names(l) + ')');
// notes is one fact per entry (28 Dec 2026): the page shows each in its own <span>, so the translator matches
// "Next-day delivery" and "order by 12:00" separately instead of missing the joined English string in all 11 languages.
ok(l[2].homeOnly && l[2].notes.join(', ') === 'Next-day delivery, order by 12:00, £6.50' && !l[3].homeOnly, 'specialists say when they deliver and whether they open on the home page');
ok(!l.some(s => s.id === 'bad' || s.id === 'third'), 'at most 2 specialists, only safe https links');
l = openAllLinks('air fryer', [], id => id !== 'argos');
ok(!l.some(s => s.id === 'argos'), 'a shop that doesn’t reach the postcode is left out');
ok(!oeKinds('nintendo switch game').includes('toys'), '"game" with a console name is a video game, not a toy');
