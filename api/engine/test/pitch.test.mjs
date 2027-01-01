// HQ's charts and the pitch page (1 Jan 2027). The pitch page goes to shops and investors, so what it may say is pinned here:
// live numbers from /pulse, the honest stage, and nothing private.
import { readFileSync } from 'node:fs'; import { createHash } from 'node:crypto';
let passed = 0, failed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error('FAIL', m); process.exitCode = 1; } };
const read = f => readFileSync(new URL('../../../' + f, import.meta.url), 'utf8');
const pitch = read('pitch.html'), hq = read('hq.html'), charts = read('vefra-charts.js'), css = read('vefra.css'), index = read('index.html');
const script = s => s.slice(s.lastIndexOf('<script>') + 8, s.lastIndexOf('</script>'));
const text = pitch.slice(pitch.indexOf('<body>'), pitch.indexOf('<script')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

// Nothing private, no way into HQ
ok(!/hq\.html|engine\.html|control-key|data\/todo/.test(pitch), 'the pitch page has no link or key into HQ');
const asks = [...script(pitch).matchAll(/fetch\(([^)]+)\)/g)].map(m => m[1]);
ok(asks.length === 1 && asks[0] === "API + '/pulse'", 'it asks the engine for one thing, /pulse (' + asks.join(', ') + ')');
ok(!/IT-Supplies|Coes|Argos|Currys|Amazon/.test(text), 'no shop is named: none has agreed to be in a pitch');
// Honest about the stage
ok(/hasn’t launched to the public yet, so there are no sales to show/.test(text), 'it says Vefra hasn’t launched');
ok(!/visitor|customers|users love|trusted by|guarantee|#1|number one|fastest/i.test(text), 'no traction or praise that isn’t there');
const prices = text.match(/£[\d.,]+/g) || [];
ok(prices.length === 3 && /An example, not real offers/.test(text), 'the only prices are the three in the drawn example, and it says they are an example (' + prices.join(' ') + ')');
ok(!/\b(per month|a month|%)\b/.test(text.replace(/\d+%/g, '%')) && /paid plan comes later/.test(text), 'no price for shops: the terms are still drafts');
// Numbers: each one has a dated value in the page, and only ever changes to one that came
const inPage = new Set([...pitch.matchAll(/data-n="(\w+)"[^>]*>([^<]+)</g)].map(m => m[1])), set = new Set([...script(pitch).matchAll(/put\('(\w+)'/g)].map(m => m[1]));
ok([...inPage].every(k => set.has(k)) && [...set].every(k => inPage.has(k)), 'every live number has a place, and every place is kept live');
ok(/The numbers on this page are from 1 January 2027\./.test(pitch), 'if the engine doesn’t answer, the page says how old its numbers are');
// People trying the phone on the pitch page are not counted as shoppers
ok(/const FRAMED = window\.top !== window\.self;/.test(index) && /if\(DEMO \|\| FRAMED \|\| !CONFIG\.API_URL\) return;/.test(index), 'searches inside the pitch page’s phone are not logged as visitors');
ok(/<iframe src="\.\/"/.test(pitch), 'the phone shows the live site, without running a search by itself');

// HQ: every section has a menu link and a place, and the first page has its charts
const views = [...hq.match(/const VIEWS=\[([^\]]+)\]/)[1].matchAll(/'(\w+)'/g)].map(m => m[1]), links = [...hq.slice(hq.indexOf('<nav'), hq.indexOf('</nav>')).matchAll(/href="#(\w+)"/g)].map(m => m[1]);
ok(views.length === 12 && views.every(v => links.includes(v) && hq.includes(`id="v-${v}"`)) && links.length === views.length, 'all 12 sections are in the menu and keep their address');
for (const id of ['ov-head', 'ov-sub', 'c-hours', 'tiles', 'c-grow', 'c-speed', 'c-visits', 'c-rules', 'ov-needs']) ok(hq.includes(`id="${id}"`), 'the first page has ' + id);
ok(/none failed/.test(hq) && /broken=\(\(H&&H\.checks\)\|\|\[\]\)\.some/.test(hq), 'HQ never says "none failed" under a headline that says something is broken');
ok(/replace\(\/NoLag\(\?!Bot\)\/g,'Vefra'\)/.test(hq), 'notes written before the rename read with today’s name');
for (const [f, s] of [['hq.html', hq], ['pitch.html', pitch]]) { let e = null; try { new Function(script(s)); } catch (x) { e = x.message; } ok(!e, f + ' script parses' + (e ? ': ' + e : '')); }

// The chart kit
ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(charts), 'words from the database go into charts as text, never as HTML');
globalThis.window = {}; globalThis.addEventListener = () => {}; (0, eval)(charts); const { steps, short, num } = globalThis.window.VefraCharts;
for (let i = 1; i <= 400; i++) { const max = Math.round(1.05 ** i * 1.3), s = steps(max, 4); if (!(s[0] === 0 && s[s.length - 1] >= max && s.length >= 2 && s.length <= 6 && s.every((v, k) => !k || v > s[k - 1]) && s.every(v => v % 1 === 0))) { ok(false, `axis for ${max}: ${s}`); break; } if (i === 400) ok(true); }
ok(steps(216220, 4).join() === '0,50000,100000,150000,200000,250000' && steps(1, 3).join() === '0,1' && steps(0, 3).join() === '0,1', 'axes start at zero with round, whole steps');
ok(short(250000) === '250K' && short(2500) === '2,500' && short(1.5e6) === '1.5M' && num(216220) === '216,220', 'numbers read the same way everywhere');

// GitHub Pages lets a browser keep a file for 10 minutes, so right after a change HQ could run with the old styles or charts (seen on JP's
// screen on 1 Jan 2027). Each link carries its file's own fingerprint: change the file and the link must change too.
for (const f of ['vefra.css', 'vefra-charts.js']) { const v = createHash('sha256').update(readFileSync(new URL('../../../' + f, import.meta.url))).digest('hex').slice(0, 8);
  for (const [n, s] of [['hq.html', hq], ['pitch.html', pitch]]) ok(s.includes(`"${f}?v=${v}"`), `${n} must link ${f}?v=${v} (the file changed, so its link has to)`); }

// The 24-hour board fits the box it is in, not the window: on 1 Jan 2027 a 1,000px window (the menu takes 216 of them) squeezed the
// squares to slivers and ran the hours into each other, though 1,440px and phone sizes had both looked right.
ok(/\.board\{[^}]*container-type:inline-size/.test(css) && /@container \(max-width:900px\)\{\.bo\{grid-template-columns:minmax\(0,1fr\) auto\}/.test(css), 'the board stacks by its own width');
ok(/\.o2\{container-type:inline-size\}@container \(max-width:640px\)\{\.tiles/.test(hq), 'the four growth tiles go two by two when six figures would not fit');

// Colours: measured, not guessed (WCAG AA: 4.5 for text, 3 for marks)
const L = h => { const r = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4); return .2126 * r[0] + .7152 * r[1] + .0722 * r[2]; };
const C = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const vars = block => Object.fromEntries([...block.matchAll(/--([\w-]+):(#[0-9A-Fa-f]{6})/g)].map(m => [m[1], m[2]]));
const light = vars(css.slice(css.indexOf(':root{'), css.indexOf('/* HQ follows'))), dark = { ...light, ...vars(css.slice(css.indexOf('html.auto{'), css.indexOf('/* Anything inside .night'))) };
for (const [n, t] of [['light', light], ['dark', dark]]) for (const [a, b, min] of [['ink', 'bg', 7], ['ink', 'card', 7], ['muted', 'bg', 4.5], ['muted', 'card', 4.5], ['accent', 'card', 4.5], ['accent', 'bg', 4.5], ['accent', 'accent-t', 4.5], ['ok', 'ok-t', 4.5], ['warn', 'warn-t', 4.5], ['bad', 'bad-t', 4.5], ['ivory', 'night', 7], ['stone', 'night', 4.5], ['mid', 'card', 3]])
  ok(C(t[a], t[b]) >= min, `${n}: ${a} on ${b} is ${C(t[a], t[b]).toFixed(1)}:1, needs ${min}:1`);
ok(C('#FFFFFF', light.fill) >= 4.5 && C('#FFFFFF', dark.fill) >= 4.5, 'white on a button');

console.log(`${passed} passed, ${failed} failed`);
