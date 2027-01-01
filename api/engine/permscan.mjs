// Permission scan (Sandbox research, run by hand from GitHub Actions): for every shop in shop_routes, may Vefra read its product
// pages automatically? It reads only the pages where a shop states its rules, never a product, search or price page:
//   1. robots.txt: may a bot open product pages (/products/..., /product/..., /p/...)?
//   2. the home page: does the site turn automated visitors away (403/429/503 or a bot-check page)? If it does, Vefra stops there:
//      it never tries to get round a block.
//   3. the shop's terms of use (linked from its home page, or Shopify's standard /policies/terms-of-service): does any sentence
//      forbid scraping, crawling, robots or automated collection, or limit the site to personal, non-commercial use?
//      Up to three such pages are read and the strictest answer counts. A page only counts if it reads like terms.
// green = robots allows product pages AND the site lets Vefra in AND the terms say nothing against it.
// red = any of the three says no.  amber = the terms couldn't be read, or only limit the site to personal use.
// "recheck" (typed in the workflow's box) asks again every shop that isn't red, and saves only the answers that changed.
// Results go to lab_cache ('permscan|<shop id>' and 'permscan|summary') and one lab_log line, for JP's decision in HQ.
import { rulesFor, allowed, BOT } from '../lab/experiments/shop-permissions.js';

const env = process.env;
const UA = `${BOT}/0.1 (+https://www.jpfsystems.co/; permission check: reads robots.txt and terms pages only)`;
const PRODUCT_PATHS = ['/products/example-item', '/product/example-item', '/p/example-item'];

// ---------- pure helpers (tested in api/engine/test/permscan.test.mjs) ----------
export const textOf = html => String(html || '').replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, '’').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

const BAN = /(scrap(e|er|ers|ing)|crawl(er|ers|ing)?|spider(s|ing)?|robots?\b|\bbots?\b|data[- ]?mining|harvest(ing)?|automated (means|systems?|software|tools?|process(es)?|devices?|access|programs?|scripts?|queries)|extract(ion|ing)? (of )?(data|content|information))/i;
const NEG = /(\bnot\b|prohibit|forbid|must not|may not|shall not|agree not|without (our|the|any)? ?(prior )?(express )?(written )?(consent|permission|authori[sz]ation)|unauthori[sz]ed|is restricted|are restricted)/i;
const PERSONAL = /(personal,? non-?commercial|non-?commercial (personal )?use only|for your personal use only|solely for (your )?(own )?personal)/i;

// Does a sentence keep the website's content for private use? Until 2 Jan 2027 only three set phrases counted ("personal,
// non-commercial", "non-commercial use only", "for your personal use only"), so the clauses most UK shops copy from a template
// were missed: "You must not use any part of the content on our site for commercial purposes without a licence", "We only
// provide our site for domestic and private use", "No part of this site may be stored in any other website". A price
// comparison is a commercial use, so those shops are asked first. Sentences about using the goods you buy don't count.
const SITE = /\b(web ?site|site|web ?pages?|pages|contents?|materials?|information|images?|photographs?|data|text)\b/i;
const GOODS = /\b(use|using|used|buy|bought|purchase[ds]?|resell|supply|supplied|sell|sold) (of )?(the |any |our |these |such )?(products?|goods|items?)\b|\b(products?|goods|items?) (are|is|for|supplied|sold|purchased|you|only|must|may)\b/i;
const COMMERCIAL = /\b(commercial|business)( or (business|commercial))? (purposes?|use|exploitation|gain|ventures?)\b/i;
const LIMITED = /\b(not|no|never|without|only|solely|prohibited|forbidden|strictly)\b/i;
const PRIVATE_USE = /\b(personal|private|individual|domestic)\b[^.;]{0,30}\bnon-?commercial\b|\bnon-?commercial\b[^.;]{0,30}\b(personal|private|domestic)\b|\b(provide|use|using|access|view|browse|download|print)\b[^.;]{0,40}\b(web ?site|site|contents?|materials?)\b[^.;]{0,40}\b(domestic|private|personal)\b(?! (data|information|details))[^.;]{0,25}\b(use|purposes?)\b/i;
const STORED = /\b(stored?|storing|included?) (in|on) (any|another) (other )?(web ?site|site)\b|\bretrieval system\b|\bsystematic(ally)?\b[^.;]{0,80}\b(extract|download|retriev|stor|collect|cop|re-?us|re-?utili)/i;
export function keepsContent(s) {
  if (PERSONAL.test(s) || (STORED.test(s) && LIMITED.test(s))) return true;
  if (!SITE.test(s) || GOODS.test(s)) return false;
  return PRIVATE_USE.test(s) || (COMMERCIAL.test(s) && LIMITED.test(s));
}

// What the terms say about automated reading: forbids (with the sentence), limits (personal, non-commercial use only), silent or unknown.
export function termsVerdict(text) {
  const t = String(text || '');
  if (t.length < 1500) return { verdict: 'unknown', quote: '' };
  const sentences = t.split(/(?<=[.;!?])\s+/);
  // A ban can sit in a list under one heading ("you are prohibited from using the site: ... (j) to spider, crawl, or scrape;"),
  // so the sentence naming scraping counts when it, or the 1,200 characters before it, says it isn't allowed.
  let at = 0;
  for (const s of sentences) {
    const pos = t.indexOf(s, at); at = pos < 0 ? at : pos + s.length;
    if (s.length < 700 && BAN.test(s) && (NEG.test(s) || NEG.test(t.slice(Math.max(0, pos - 1200), pos)))) return { verdict: 'forbids', quote: s.slice(0, 300) };
  }
  const lim = sentences.find(s => s.length < 700 && keepsContent(s));
  if (lim) return { verdict: 'limits', quote: lim.slice(0, 300) };
  return { verdict: 'silent', quote: '' };
}

// A shop's home address. On 1 Jan 2027, 320 of the 2,210 shops in the list were saved without "https://" ("asos.com", "apple.com"):
// new URL() threw on each, the scan saved "Invalid URL" and they were counted as unclear though nobody had ever asked them.
export const originOf = site => { const s = String(site || '').trim(); return new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s).origin; };

// Names of a terms page, matched as whole words in the link's address and label. Until 1 Jan 2027 the words were looked for
// anywhere, so "blankeT-AND-Cushions", "parenT-AND-Child", "skin-conditions" and "shop-by-foot-conditions" counted as terms.
// About 40 shops were green that day after the scan had read a category, product or blog page, which never mentions bots
// (Wool Couture, Little Lifters, Dermacia Pharmacy, The Fitville), or terms about something else (Barnardo's gift aid, Pure
// Electric's Klarna page, British Garden Centres' family card).
const words = s => { let t = String(s || ''); try { t = decodeURIComponent(t); } catch { /* a stray % */ } return ' ' + t.toLowerCase().replace(/&amp;/g, '&').replace(/[^a-z0-9&]+/g, ' ').trim() + ' '; };
const TERMS_NAME = / (terms?|terms?(and|&)?conditions?|t ?s? ?(&|and|n)? ?c ?s?|conditions of (use|website|service|trade|trading|business)|website use|acceptable use|user agreement|legal) |^ conditions $/;
// Terms about one offer, card or scheme never stand for the website's own, even when they say "terms of use": the first re-check
// on 1 Jan 2027 judged Run4It on its gift card's terms of use, Meroda on Black Friday's and Not On The High Street on a campaign's.
const NEVER_TERMS = / (gift|vouchers?|cards?|klarna|clearpay|loyalty|rewards?|club|competitions?|giveaways?|prizes?|promotions?|promotional|campaigns?|black friday|christmas|easter|affiliates?|referrals?|sim|ugc|slavery|jobs?|careers?|mobile|sms|accessibility|suppliers?|hire|rental) /;
const OTHER_TERMS = / (cookies?|privacy|delivery|returns?|shipping|sale|credit|finance|trade|business|subscriptions?|warranty|guarantee|offers?|members?|membership|payments?) /;
const WEBSITE_TERMS = / (terms of (use|service|website)|website terms|website use|(terms|conditions) of (trade|trading|business)|conditions of use) /;
export function namesTerms(path, label = '') {
  const p = words(path), l = words(label);
  if (!TERMS_NAME.test(p) && !TERMS_NAME.test(l)) return false;
  if (NEVER_TERMS.test(p) || NEVER_TERMS.test(l)) return false;
  return WEBSITE_TERMS.test(p) || WEBSITE_TERMS.test(l) || !(OTHER_TERMS.test(p) || OTHER_TERMS.test(l));
}

// Does a page read like terms (a contract)? Two of these signs or more. Without this, a page that says nothing about bots
// because it isn't terms at all would count as "the terms say nothing against it".
const SIGNS = [
  /\b(these|the following) (web ?site |site |general |standard )?(terms|conditions)\b/i,
  /\b(governing law|governed by|(laws?|courts?) of (england|scotland|northern ireland|wales|the united kingdom|the uk)|english (law|courts?)|jurisdiction)\b/i,
  /\bliab(le|ility)\b/i,
  /\bintellectual property\b/i,
  /\bby (using|accessing|visiting|browsing) (this|our|the) (web ?site|site|store)\b|\bagree to be bound\b/i,
  /\b(reserve the right|binding (contract|agreement)|contract (between|with|is formed|will be formed)|accept(ance of)? your order|consumer rights act|force majeure|indemnif)/i,
];
export const readsLikeTerms = text => SIGNS.filter(re => re.test(String(text || ''))).length >= 2;

// The answer from all the terms pages read: the strictest one wins, and its page is the one recorded. Before 1 Jan 2027 the
// last page read won, so "personal use only" on one page was lost when a later page said nothing.
const STRICT = { unknown: 0, silent: 1, limits: 2, forbids: 3 };
export function termsAnswer(pages) {
  let best = { verdict: 'unknown', quote: '', url: '' };
  for (const { url, text } of pages) {
    const v = termsVerdict(text);
    if (v.verdict === 'silent' && !readsLikeTerms(text)) continue;
    if (STRICT[v.verdict] > STRICT[best.verdict]) best = { ...v, url };
  }
  return best;
}

// Links on the home page that lead to the site's terms of use (same site only), best first.
export function termsLinks(html, base) {
  const out = [], seen = new Set(), host = new URL(base).hostname.replace(/^www\./, '');
  const re = /<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi; let m;
  while ((m = re.exec(String(html || '')))) {
    const href = m[1], label = textOf(m[2]).toLowerCase();
    if (!namesTerms(href.replace(/^https?:\/\/[^/]+/i, '').replace(/\?.*$/, ''), label)) continue;
    let u; try { u = new URL(href, base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, '') !== host) continue;
    u.hash = ''; const k = u.toString(); if (seen.has(k)) continue; seen.add(k);
    const score = /terms of (use|service|website)|website terms|terms-of-(use|service)|website-use/i.test(href + ' ' + label) ? 2 : 1;
    out.push({ url: k, score });
  }
  if (/cdn\.shopify\.com|Shopify\.theme|myshopify\.com/i.test(String(html || ''))) out.push({ url: new URL('/policies/terms-of-service', base).toString(), score: 1 });
  return out.sort((a, b) => b.score - a.score).map(x => x.url).filter((u, i, a) => a.indexOf(u) === i).slice(0, 3);
}

// Does this answer look like the site turning an automated visitor away? blockedBy says how, for an honest note:
// on 28 Dec the tracker's note for travellingwithpets read "the shop turned Vefra away (answer 200)", which looks like a
// contradiction in HQ — the shop had served a bot-check page with status 200, so the note now says so.
export const blockedBy = (status, html) => [401, 403, 429, 503].includes(status) ? `answer ${status}`
  : /cf-chl|challenge-platform|just a moment\.\.\.|attention required|captcha|access denied|px-captcha|datadome|incapsula|request unsuccessful/i.test(String(html || '').slice(0, 30000))
    ? `a bot-check page, answer ${status}` : null;
export const blocked = (status, html) => blockedBy(status, html) !== null;

// The verdict for one shop.
export function overall({ robots, block, terms }) {
  if (block || robots === 'blocks' || terms === 'forbids') return 'red';
  if (robots === 'allows' && terms === 'silent') return 'green';
  return 'amber';
}

// ---------- the scan ----------
const lit = v => v == null || v === '' ? 'NULL' : "'" + String(v).replace(/'/g, "''") + "'";
async function d1(sql) {
  if (env.LOCAL_DB) { const { DatabaseSync } = await import('node:sqlite'); const db = new DatabaseSync(env.LOCAL_DB); return /^\s*select/i.test(sql) ? db.prepare(sql).all() : (db.exec(sql), []); }
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/d1/database/${env.D1_DATABASE_ID}/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ sql }),
    signal: AbortSignal.timeout(60000) });  // a stuck database call must fail, not hold the scan until the workflow kills it
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.success) throw new Error('D1: ' + JSON.stringify(j.errors || res.status).slice(0, 300));
  return (j.result || []).at(-1)?.results || [];
}
// How much of a page is read. It was 600,000 bytes until 1 Jan 2027, and that hid whole terms pages: of 200 green shops
// looked at that day, 138 had a page longer than that (Shopify puts its menus first), so the scan had read a menu, found nothing
// about bots and marked the shop green. Links in a long home page's footer were cut too.
export const PAGE_BYTES = 8e6;
async function get(url, ms = 15000) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,text/plain;q=0.9,*/*;q=0.5', 'Accept-Language': 'en-GB' }, redirect: 'follow', signal: AbortSignal.timeout(ms) });
    const buf = await r.arrayBuffer(); return { status: r.status, url: r.url, text: Buffer.from(buf.slice(0, PAGE_BYTES)).toString('utf8') };
  } catch (e) { return { status: 0, url, text: '', error: String(e.message || e).slice(0, 120) }; }
}
const pause = ms => new Promise(r => setTimeout(r, ms));

export async function scanShop(s) {
  const base = originOf(s.site);
  const rb = await get(base + '/robots.txt'); await pause(800);
  const rules = rb.status === 200 ? rulesFor(rb.text) : [];
  const robots = rb.status === 200 || rb.status === 404 ? (PRODUCT_PATHS.every(p => allowed(rules, p)) ? 'allows' : 'blocks') : 'unknown';
  const aiBlocked = rb.status === 200 && /user-agent:\s*(gptbot|claudebot|ccbot|anthropic-ai|google-extended)[\s\S]{0,200}?disallow:\s*\/\s*$/im.test(rb.text);
  const home = await get(base + '/'); await pause(800);
  const block = blocked(home.status, home.text);
  const pages = [];
  if (!block && home.status === 200) {
    for (const u of termsLinks(home.text, home.url || base)) {
      const t = await get(u); await pause(800);
      if (t.status !== 200 || blocked(t.status, t.text)) continue;
      pages.push({ url: t.url || u, text: textOf(t.text) });
      if (termsAnswer(pages).verdict === 'forbids') break;
    }
  }
  const terms = termsAnswer(pages);
  const res = { id: s.id, name: s.name, site: s.site, directFit: !!s.direct_fit, robots, robotsStatus: rb.status, aiBlocked,
    homeStatus: home.status, block, terms: terms.verdict, termsUrl: terms.url, quote: terms.quote, overall: overall({ robots, block, terms: terms.verdict }),
    checked: new Date().toISOString() };
  return res;
}

// The 'permscan|summary' row. Each shop's full detail (quote, terms page, statuses) lives in its own permscan|<id> row.
// Only green shops keep a name here (the Sandbox lists them); amber and red are bare id lists. Why: with one
// {id, name, overall, directFit} entry per shop the row reached 98 KB at 1,267 shops on 15 Dec, and the 03:14 scan on
// 16 Dec (1,346 shops) failed with SQLITE_TOOBIG, so no summary was saved. This shape is under half that size; if the
// list ever grows past the budget anyway, green shops are listed by id too rather than the whole scan failing.
export const SUMMARY_BUDGET = 90000;
export function summaryOf(out, ts = new Date().toISOString()) {
  const n = c => out.filter(x => x.overall === c).length;
  const ids = c => out.filter(x => x.overall === c).map(x => x.id);
  const s = { ts, checked: out.length, green: n('green'), amber: n('amber'), red: n('red'),
    blockedSites: out.filter(x => x.block).length, robotsBlocks: out.filter(x => x.robots === 'blocks').length,
    termsForbid: out.filter(x => x.terms === 'forbids').length, termsLimit: out.filter(x => x.terms === 'limits').length,
    termsSilent: out.filter(x => x.terms === 'silent').length, termsUnknown: out.filter(x => x.terms === 'unknown').length,
    shops: out.filter(x => x.overall === 'green').map(x => ({ id: x.id, name: x.name, overall: 'green' })),
    amberIds: ids('amber'), redIds: ids('red') };
  if (JSON.stringify(s).length > SUMMARY_BUDGET) { delete s.shops; s.greenIds = ids('green'); }
  return s;
}

// How many shops are scanned at once. Each shop is handled start-to-finish by one worker (robots, home, terms, with
// 800 ms pauses between its own pages), so a shop's site never sees parallel requests from Vefra whatever this number
// is; workers only spread across *different* shops. 3 workers took 44 min for 2,112 shops on 30 Dec, but the 13:16
// scheduled scan on 31 Dec (2,179 shops, a slow day of near-timeout hosts) hit the workflow's 90-minute limit and was
// cancelled with nothing saved — HQ showed 30 Dec data all of 31 Dec. 8 workers cover that worst measured pace
// (90 min × 3 workers ÷ 2,179 shops ≈ 7.4 s/shop) for 3,000+ shops inside the limit.
export const WORKERS = 8;
// Time budget: stop starting new shops after this long, so the save (and the log) always happens before the
// workflow's 90-minute kill. Shops not reached keep their previous permscan|<id> row, so a short scan loses nothing;
// the summary says how many were reached. The 31 Dec and 1 Jan kills saved nothing and printed nothing.
export const BUDGET_MS = 70 * 60e3;
// Rows saved per database call. One INSERT per shop meant ~2,200 calls in a row at the end; a multi-row INSERT cuts
// that to a few dozen. The byte cap keeps each statement well under D1's ~100 KB limit (SQLITE_TOOBIG).
export const SAVE_BYTES = 80000;
export function saveBatches(rows, maxBytes = SAVE_BYTES) {
  const out = []; let cur = [], size = 0;
  for (const r of rows) {
    const v = `(${lit(r.k)}, ${lit(r.ts)}, ${lit(r.v)})`;
    if (cur.length && size + v.length > maxBytes) { out.push(cur); cur = []; size = 0; }
    cur.push(v); size += v.length + 2;
  }
  if (cur.length) out.push(cur);
  return out.map(b => `INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES ${b.join(', ')}`);
}
export async function scanAll(shops, { scan = scanShop, workers = WORKERS, budgetMs = BUDGET_MS, log = console.log, now = Date.now } = {}) {
  const out = []; let i = 0; const t0 = now(); let stopped = false;
  const worker = async () => {
    while (i < shops.length) {
      if (now() - t0 > budgetMs) { stopped = true; return; }
      const s = shops[i++];
      try { out.push(await scan(s)); } catch (e) { out.push({ id: s.id, name: s.name, overall: 'amber', error: String(e.message).slice(0, 120) }); }
      if (out.length % 200 === 0) log(`${out.length} of ${shops.length} shops scanned, ${Math.round((now() - t0) / 60e3)} min`);
    }
  };
  await Promise.all(Array.from({ length: workers }, worker));
  return { out, stopped, total: shops.length };
}
// For the summary of a scan cut short: shops it didn't reach keep the colour the last summary gave them (so a green
// shop doesn't drop out of the Sandbox's list just because today's scan ran out of time). Summary only: their own
// permscan|<id> rows aren't rewritten.
export function withPrevious(out, shops, prev) {
  const seen = new Set(out.map(x => x.id)), was = new Map();
  if (prev) {
    for (const x of prev.shops || []) was.set(x.id, x.overall);
    for (const id of prev.greenIds || []) was.set(id, 'green');
    for (const id of prev.amberIds || []) was.set(id, 'amber');
    for (const id of prev.redIds || []) was.set(id, 'red');
  }
  const rest = shops.filter(s => !seen.has(s.id) && was.has(s.id)).map(s => ({ id: s.id, name: s.name, overall: was.get(s.id), carried: true }));
  return out.concat(rest);
}
// A re-check between two daily scans, for when the scan's own rules change: it asks every shop that isn't red (a no stays a no
// until the daily scan), and saves only the answers that changed. The free database plan allows 100,000 saves a day for
// everything, and a full scan spends about 4,400 of them.
export const wantsRecheck = v => !v || !!v.error || !v.checked || v.overall !== 'red';
export const sameAnswer = (a, b) => !!a && !!b && [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => k === 'checked' || k === 'quote' || (a[k] ?? null) === (b[k] ?? null));
export async function recheck(all, opts = {}, want = wantsRecheck) {
  const old = new Map((await d1("SELECT v FROM lab_cache WHERE k LIKE 'permscan|%' AND k != 'permscan|summary'")).map(r => { try { const v = JSON.parse(r.v); return [v.id, v]; } catch { return ['', null]; } }));
  const shops = all.filter(s => want(old.get(s.id)));
  console.log(`Re-checking ${shops.length} of ${all.length} shops`);
  const { out } = await scanAll(shops, opts);
  // A shop that merely didn't answer this time keeps the answer it had; the daily scan asks again.
  const changed = out.filter(x => !sameAnswer(old.get(x.id), x) && !(old.get(x.id)?.checked && (x.error || !x.homeStatus)));
  const now = new Map(changed.map(x => [x.id, x])), listed = new Set(all.map(s => s.id));
  const every = [...listed].map(id => now.get(id) || old.get(id)).filter(Boolean).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const summary = summaryOf(every), was = c => [...old.values()].filter(x => x && x.overall === c).length;
  const moves = {}; for (const x of changed) { const o = old.get(x.id), k = `${!o ? 'new' : o.error ? 'never asked' : o.overall} -> ${x.overall}`; moves[k] = (moves[k] || 0) + 1; }
  console.log(JSON.stringify(moves)); // counts only: this log is public (see main)
  const stmts = saveBatches(changed.map(x => ({ k: 'permscan|' + x.id, ts: x.checked || summary.ts, v: JSON.stringify(x) })));
  stmts.push(`INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES ('permscan|summary', ${lit(summary.ts)}, ${lit(JSON.stringify(summary))})`);
  stmts.push(`INSERT INTO lab_log (ts, experiment, who, text) VALUES (${lit(summary.ts)}, 'shop-permissions', 'Claude', ${lit(`Permission re-check of ${out.length} shops, ${changed.length} answers changed: ${summary.green} allow automated reading (was ${was('green')}), ${summary.red} forbid it (was ${was('red')}), ${summary.amber} unclear (was ${was('amber')}).`)})`);
  for (const s of stmts) await d1(s);
  console.log(JSON.stringify({ ...summary, shops: undefined, greenIds: undefined, amberIds: undefined, redIds: undefined }, null, 1));
}
export async function main() {
  const shops = await d1('SELECT id, name, site, direct_fit FROM shop_routes WHERE site IS NOT NULL ORDER BY direct_fit DESC, name');
  if (env.SCAN_ONLY === 'recheck') return recheck(shops);
  if (env.SCAN_ONLY === 'green') return recheck(shops, {}, v => v?.overall === 'green'); // when a rule got stricter, only a yes can change
  console.log(`Scanning ${shops.length} shops with ${WORKERS} workers`);
  const { out, stopped, total } = await scanAll(shops);
  out.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  let prev = null;
  if (stopped) { try { prev = JSON.parse((await d1("SELECT v FROM lab_cache WHERE k = 'permscan|summary'"))[0]?.v || 'null'); } catch { prev = null; } }
  const summary = summaryOf(stopped ? withPrevious(out, shops, prev) : out);
  if (stopped) { summary.partial = true; summary.of = total; console.log(`Time budget reached: saving ${out.length} of ${total} shops; the rest keep their last answer`); }
  const stmts = saveBatches(out.map(x => ({ k: 'permscan|' + x.id, ts: x.checked || summary.ts, v: JSON.stringify(x) })));
  stmts.push(`INSERT OR REPLACE INTO lab_cache (k, ts, v) VALUES ('permscan|summary', ${lit(summary.ts)}, ${lit(JSON.stringify(summary))})`);
  stmts.push(`INSERT INTO lab_log (ts, experiment, who, text) VALUES (${lit(summary.ts)}, 'shop-permissions', 'Claude', ${lit(`Permission scan of ${out.length}${stopped ? ' of ' + total : ''} shops: ${summary.green} allow automated reading, ${summary.red} forbid it, ${summary.amber} unclear (${summary.blockedSites} turn bots away, ${summary.robotsBlocks} block product pages in robots.txt, ${summary.termsForbid} forbid it in their terms).`)})`);
  for (const s of stmts) await d1(s);
  console.log(JSON.stringify({ ...summary, shops: undefined, greenIds: undefined, amberIds: undefined, redIds: undefined }, null, 1));
  // No shop names here: the repository is public, so anyone can read its Actions logs, and the shop list is JP's. Until
  // 1 Jan 2027 every shop was printed. The details are in the database (lab_cache, 'permscan|<shop id>').
}

if (process.argv[1] && process.argv[1].endsWith('permscan.mjs')) main().catch(e => { console.error(e); process.exit(1); });
