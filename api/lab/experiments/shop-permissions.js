// Experiment: which UK shops allow automated price reading? (Stage 1 of an in-house price reader, research only.)
// For each shop it reads, live, the shop's robots.txt (its published rules for bots) and checks whether a bot may open the shop's
// search and product pages. It combines that with what the shop's own terms of use say (researched by hand or by the R&D run, each
// with its source page). It never opens a product, search or price page: only robots.txt.
//   green = robots.txt allows it AND the terms don't forbid it; red = either forbids it; amber = not known yet.
// The research run extends SHOPS (about 50 UK shops with same-day or next-day delivery) and fills in terms with sources.
// Changed in the 02:35 R&D run, 18 Dec: NoLag's rule 1 (CLAUDE.md) says code never reads the Amazon, eBay, Argos, John Lewis or
// Boots websites, "not even in the Sandbox" — yet this experiment fetched their robots.txt every 12 hours (the 02:17 trial on
// 18 Dec still listed all five as read). Those five are now marked neverRead: the lab no longer opens their sites at all and
// uses the answer its last read recorded (lab_runs, 02:17 UTC 18 Dec) instead, labelled as recorded. Only Currys is read live.
import { cleanText } from './lib.js';

export const BOT = 'NoLagBot';
export const SHOPS = [
  { id: 'amazon', name: 'Amazon UK', site: 'https://www.amazon.co.uk', paths: ['/s?k=air+fryer', '/dp/B0EXAMPLE1'], recorded: { robots: 'allows', checked: '2026-12-18' }, neverRead: true,
    route: 'Amazon Creators API (after 10 sales in 30 days); links with the NoLag tag today',
    terms: { verdict: 'forbids', note: 'Conditions of Use exclude data mining, robots and collecting product listings or prices (Amazon.com version; UK page to confirm).', url: 'https://conductatlas.com/platform/amazon/amazon-conditions-of-use/license-and-access-restrictions/', checked: '2026-12-05' } },
  { id: 'ebay', name: 'eBay UK', site: 'https://www.ebay.co.uk', paths: ['/sch/i.html?_nkw=air+fryer', '/itm/123456789012'], recorded: { robots: 'blocks', checked: '2026-12-18' }, neverRead: true,
    route: 'eBay Browse API (live on NoLag)',
    terms: { verdict: 'forbids', note: 'User Agreement (Jan 2026) bans robots, scrapers and LLM-driven bots without eBay’s permission.', url: 'https://www.theregister.com/2026/01/22/ebay_updates_legalese_to_ban/', checked: '2026-12-05' } },
  { id: 'argos', name: 'Argos', site: 'https://www.argos.co.uk', paths: ['/search/air-fryer/', '/product/1234567/'], recorded: { robots: 'unreachable', checked: '2026-12-18' }, neverRead: true,
    route: 'CJ affiliate network (waiting for Argos to accept NoLag)',
    terms: { verdict: 'forbids', note: 'Website for personal, non-commercial use; the Argos and Habitat terms (both run by Argos Limited) forbid scraping.', url: 'https://www.habitat.co.uk/terms-and-conditions', checked: '2026-12-05' } },
  { id: 'currys', name: 'Currys', site: 'https://www.currys.co.uk', paths: ['/search?q=air+fryer', '/products/example-10299058.html'],
    // Researched in the 04:35 R&D run, 18 Dec: Currys has refused NoLag's robots.txt read on every trial since 17 Dec, and its
    // Awin programme terms say "Currys will provide a daily datafeed with the most accurate pricing available everyday through
    // the AWin interface" (https://ui.awin.com/merchant-profile-terms/1599, a stored copy, date unknown). So the official route
    // is the Awin feed, not reading the site. The services page (https://www.currys.co.uk/services/service-information.html)
    // says nothing about bots; the website terms page (https://www.currys.co.uk/terms-conditions.html) could not be read yet.
    route: 'Awin affiliate programme: Currys says it gives affiliates a daily product feed with prices through Awin',
    terms: { verdict: 'unknown', note: 'Services page says nothing about bots; the website terms page (terms-conditions.html) has not been read yet.', url: 'https://ui.awin.com/merchant-profile-terms/1599', checked: '2026-12-18' } },
  { id: 'johnlewis', name: 'John Lewis', site: 'https://www.johnlewis.com', paths: ['/search?search-term=air+fryer'], recorded: { robots: 'blocks', checked: '2026-12-18' }, neverRead: true,
    route: 'Not checked yet', terms: { verdict: 'unknown', note: 'Website terms not checked yet.', url: '', checked: null } },
  { id: 'boots', name: 'Boots', site: 'https://www.boots.com', paths: ['/sitesearch?searchTerm=air+fryer'], recorded: { robots: 'unreachable', checked: '2026-12-18' }, neverRead: true,
    route: 'Awin affiliate programme (Boots.com is on Awin)',
    terms: { verdict: 'unknown', note: 'Website terms not checked yet.', url: '', checked: null } },
];

// robots.txt rules for one bot: the group naming the bot if there is one, otherwise the "*" group (standard practice, RFC 9309).
export function rulesFor(txt, bot = BOT) {
  const groups = []; let cur = null, lastWasAgent = false;
  for (const raw of String(txt || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim(); if (!line) continue;
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/); if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') { if (!lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(v.toLowerCase()); lastWasAgent = true; continue; }
    lastWasAgent = false;
    if (cur && (k === 'allow' || k === 'disallow')) cur.rules.push({ allow: k === 'allow', path: v });
  }
  const mine = groups.filter(g => g.agents.includes(bot.toLowerCase()));
  const any = groups.filter(g => g.agents.includes('*'));
  return (mine.length ? mine : any).flatMap(g => g.rules);
}
// Is this path allowed? Longest matching rule wins; on a tie Allow wins; an empty Disallow allows everything.
export function allowed(rules, path) {
  let best = null;
  for (const r of rules) {
    if (!r.path) continue;
    if (ruleMatches(r.path, path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return !best || best.allow;
}
// Does one robots.txt rule match the start of a path? * is any run of characters, a final $ means "the path ends here".
// Matched piece by piece with indexOf (leftmost fit for each piece is always safe), so the time grows only with the
// rule's length. Why not a regex: the old version turned every * into .*, and a rule with a run of stars backtracks
// exponentially — 12 stars took 3.4 s on "/products/example-item" (1 Jan test), 20 would take hours, and the regex
// blocks Node completely, so every worker stops and no timeout can fire. The permission scan was killed at its
// 90-minute limit with no output on 31 Dec 10:49, 31 Dec 13:16 and 1 Jan 01:34 (even with 8 workers, which should
// finish in ~17 min), so HQ's permission answers stayed on 30 Dec data.
export function ruleMatches(rule, path) {
  let r = String(rule), end = false;
  if (r.endsWith('$')) { end = true; r = r.slice(0, -1); }
  const parts = r.split('*');
  if (!path.startsWith(parts[0])) return false;
  if (parts.length === 1) return end ? path === parts[0] : true;
  let at = parts[0].length;
  for (let i = 1; i < parts.length - 1; i++) {
    if (!parts[i]) continue;
    const k = path.indexOf(parts[i], at); if (k < 0) return false; at = k + parts[i].length;
  }
  const last = parts[parts.length - 1];
  if (!end) return path.indexOf(last, at) >= 0;
  return path.length - last.length >= at && path.endsWith(last);
}
// What the shop says to bots in its robots.txt comments (eBay, for example, writes its bot policy there). Short, for the source column.
const notesIn = txt => String(txt || '').split(/\r?\n/).filter(l => /^\s*#/.test(l) && /scrap|automated|robot|crawl|agent|AI\b|LLM/i.test(l))
  .map(l => cleanText(l.replace(/^\s*#+\s*/, ''), 160)).filter(Boolean).slice(0, 2);

export const SCAN_MAX_AGE = 8 * 24 * 3600e3;
// Combine the weekly scan with this file's checks: where the terms researched here forbid it, or the live robots.txt check above
// blocks the search pages, that wins over the scan (which only looks for a terms page from the home page and only at product pages).
// Since 16 Dec the summary names only green shops and lists amber/red as bare ids (amberIds, redIds) to stay under
// the database's statement size; older summaries listed every shop in `shops`. Both shapes are read.
export function mergeScan(summary, checked = []) {
  if (!summary) return null;
  const all = (Array.isArray(summary.shops) ? summary.shops : [])
    .concat((summary.greenIds || []).map(id => ({ id, name: id, overall: 'green' })),
      (summary.amberIds || []).map(id => ({ id, overall: 'amber' })), (summary.redIds || []).map(id => ({ id, overall: 'red' })));
  if (!all.length) return null;
  const mine = Object.fromEntries(checked.map(s => [s.id, s]));
  const corrected = [];
  const out = all.map(x => {
    const m = mine[x.id];
    if (m && m.overall === 'red' && x.overall !== 'red') { corrected.push(x.name || m.name || x.id); return { ...x, overall: 'red' }; }
    return x;
  });
  const by = c => out.filter(x => x.overall === c);
  return { checked: out.length, green: by('green').map(x => x.name), amber: by('amber').length, red: by('red').length, corrected,
    date: String(summary.ts || '').slice(0, 10) };
}

export default {
  id: 'shop-permissions',
  async run({ cacheGet, cachePut }) {
    const shops = await Promise.all(SHOPS.map(async s => {
      // Never read these sites with code (rule 1): report what was recorded, and say so.
      if (s.neverRead) {
        const robots = (s.recorded && s.recorded.robots) || 'unreachable';
        const overall = robots === 'blocks' || s.terms.verdict === 'forbids' ? 'red' : 'amber';
        return { id: s.id, name: s.name, site: s.site, robots, recorded: true, recordedOn: s.recorded && s.recorded.checked, robotsStatus: null,
          paths: s.paths.map(p => ({ path: p, ok: robots !== 'blocks' })), robotsNotes: [], terms: s.terms, route: s.route, overall };
      }
      const ck = 'robots|' + s.site;
      let got = await cacheGet(ck, 12 * 3600e3);
      if (!got) {
        try {
          const r = await fetch(s.site + '/robots.txt', { headers: { 'User-Agent': BOT + '/0.1 (+https://www.jpfsystems.co/)' }, redirect: 'follow' });
          got = { status: r.status, txt: r.ok ? (await r.text()).slice(0, 200000) : '' };
        } catch (e) { got = { status: 0, txt: '', error: cleanText(e.message, 120) }; }
        if (got.status) await cachePut(ck, got);
      }
      // 404: no robots.txt, so robots allows everything. Any other failure: we can't tell.
      const reachable = got.status === 200 || got.status === 404;
      const rules = got.status === 200 ? rulesFor(got.txt) : [];
      const paths = s.paths.map(p => ({ path: p, ok: allowed(rules, p) }));
      const robots = !reachable ? 'unreachable' : paths.every(p => p.ok) ? 'allows' : 'blocks';
      const overall = robots === 'blocks' || s.terms.verdict === 'forbids' ? 'red' : robots === 'allows' && s.terms.verdict === 'allows' ? 'green' : 'amber';
      return { id: s.id, name: s.name, site: s.site, robots, robotsStatus: got.status, paths, robotsNotes: got.status === 200 ? notesIn(got.txt) : [],
        terms: s.terms, route: s.route, overall };
    }));
    const n = c => shops.filter(s => s.overall === c).length;
    // The weekly permission scan (api/engine/permscan.mjs) covers every shop the source finder knows; combine it with the checks above.
    const scan = mergeScan(await cacheGet('permscan|summary', SCAN_MAX_AGE), shops);
    return {
      ok: shops.some(s => s.recorded || s.robots !== 'unreachable'), shops, scan,
      summary: { found: scan ? scan.green.length : n('green'), green: n('green'), amber: n('amber'), red: n('red'), checked: shops.length,
        shops: shops.map(s => `${s.id}:${s.overall}(robots ${s.robots}${s.recorded ? ' as recorded' : s.robots === 'unreachable' && s.robotsStatus ? ' ' + s.robotsStatus : ''}, terms ${s.terms.verdict})`).join('; '),
        readLive: shops.filter(s => !s.recorded).length,
        ...(scan ? { scanChecked: scan.checked, scanGreen: scan.green.length, scanAmber: scan.amber, scanRed: scan.red, scanCorrected: scan.corrected.length,
          scanDate: scan.date, greenShops: scan.green.join(', ').slice(0, 400) } : { scanChecked: 0 }) },
      verdict: `Of ${shops.length} UK shops checked, ${n('green')} allow automated price reading, ${n('red')} forbid it and ${n('amber')} are not clear yet.` +
        (shops.some(s => !s.recorded && s.robots === 'unreachable') ? ` ${shops.filter(s => !s.recorded && s.robots === 'unreachable').map(s => s.name + (s.robotsStatus ? ` (answer ${s.robotsStatus})` : '')).join(', ')} didn’t let the Sandbox read their robots.txt` +
          // Improved 18 Dec (04:35 R&D run): the hourly trials only repeated "Currys didn't let the Sandbox read their robots.txt",
          // which leaves JP nowhere to go. Name the official route instead, so a refusal points at the feed, not at trying harder.
          shops.filter(s => !s.recorded && s.robots === 'unreachable' && /affiliate|feed|api/i.test(s.route)).map(s => `; the official way to get ${s.name}’s prices is its ${s.route.replace(/:.*$/, '')}`).join('') + '.' : '') +
        (shops.some(s => s.recorded) ? ` ${shops.filter(s => s.recorded).map(s => s.name).join(', ')}: NoLag never reads these sites with code, so this uses what was recorded on ${shops.find(s => s.recorded).recordedOn}.` : '') +
        (scan ? ` The weekly scan of ${scan.checked} shops (${scan.date}) found ${scan.green.length} whose robots.txt allows it and whose terms don’t mention it, ${scan.red} that forbid it and ${scan.amber} not clear` +
          (scan.corrected.length ? `, after correcting ${scan.corrected.join(', ')} with what the checks above found` : '') + '. “Terms don’t mention it” is not the same as permission.'
          : ' The weekly scan of all known shops hasn’t run in the last 8 days.'),
    };
  },
};
