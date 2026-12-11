// Experiment: Claude finds other shops.
// Claude searches the web through Anthropic's own web search tool (a licensed search provider) for UK shops that sell the item,
// beyond the ones NoLag already covers, and NoLag would only LINK to them. It never opens or reads shop pages itself, never visits
// Amazon or eBay (those come through their official APIs), and reports only what the search results say: no guessed prices,
// no guessed delivery times, and no link whose website didn't appear in the search results.
// Cost: $10 per 1,000 searches plus model tokens, paid from JP's Claude API account. Capped per day; answers kept for 24 hours.
import { cleanText, httpsUrl } from './lib.js';

const SYSTEM = `You find UK online shops that sell the item a shopper typed, for NoLag, a UK shopping search. Search the web, then reply with JSON only, no other text:
{"shops":[{"shop":"Shop name","url":"https://... the shop's page for this item, or its search page for it","price":49.99,"delivery":"short delivery promise","note":"one short fact"}]}
Rules: up to 8 different UK shops that deliver to UK addresses. Product or category pages only, not reviews, news, forums or price-comparison sites.
Only use URLs that appeared in your search results. "price" is the price in pounds only if a search result shows it for this item, otherwise null.
"delivery" only if a search result states it, otherwise null. "note" may be empty. Never guess.`;
export const BLOCKED = ['amazon.co.uk', 'amazon.com', 'ebay.co.uk', 'ebay.com'];
// When the Claude API says the account has no credit, the lab's own trials stop calling it for 20 hours (each refused call
// still uses one of the Sandbox's 50 outside calls per run). JP's Try in HQ always checks again, so a top-up shows at once.
const NOCREDIT = 'cws|nocredit';
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

export default {
  id: 'claude-web-search',
  paid: true,
  async run({ env, q, cacheGet, cachePut, paidToday, source }) {
    if (!env.ANTHROPIC_API_KEY) return { ok: false, needs: 'ANTHROPIC_API_KEY', error: 'Waiting for a Claude API key: create one in the Claude Console and save it as the GitHub secret ANTHROPIC_API_KEY.' };
    const ck = 'cws|' + q.toLowerCase();
    const hit = await cacheGet(ck, 24 * 3600e3);
    if (hit) return { ...hit, cached: true, paid: 0 };
    const cap = Number(env.LAB_CLAUDE_DAILY_CAP) || 30, used = await paidToday();
    if (used >= cap) return { ok: false, error: `Today’s limit of ${cap} Claude web searches is used up (it resets at midnight UK time).` };
    if (source !== 'hq') {
      const nc = await cacheGet(NOCREDIT, 20 * 3600e3);
      if (nc?.at) return { ok: false, paid: 0, skipped: 'no-credit', error: `Not tried: at ${nc.at.slice(11, 16)} UTC on ${nc.at.slice(0, 10)} the Claude API said the account has no credit left. Pressing Try in HQ checks again.` };
    }

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: env.LAB_CLAUDE_MODEL || 'claude-haiku-5-5', max_tokens: 1200, system: SYSTEM,
        messages: [{ role: 'user', content: 'Item: ' + q }],
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 2, blocked_domains: BLOCKED,
          user_location: { type: 'approximate', country: 'GB', timezone: 'Europe/London' } }],
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = cleanText(j.error?.message || '', 160);
      if (r.status === 400 && /credit balance/i.test(msg)) await cachePut(NOCREDIT, { at: new Date().toISOString() });
      return { ok: false, paid: 0, error: 'Claude API answered ' + r.status + ': ' + msg };
    }
    if ((await cacheGet(NOCREDIT, 20 * 3600e3))?.at) await cachePut(NOCREDIT, {}); // credit is back: trials call again
    const blocks = j.content || [];
    const seen = new Set(), searchErrors = [];
    blocks.filter(b => b.type === 'web_search_tool_result').forEach(b => {
      if (Array.isArray(b.content)) b.content.forEach(x => x.url && seen.add(host(x.url)));
      else if (b.content?.error_code) searchErrors.push(b.content.error_code);
    });
    const searches = Number(j.usage?.server_tool_use?.web_search_requests) || blocks.filter(b => b.type === 'server_tool_use').length;
    const text = blocks.filter(b => b.type === 'text').map(b => b.text).join('');
    let parsed = null;
    try { parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { /* reported below */ }
    const raw = Array.isArray(parsed?.shops) ? parsed.shops : [];
    const shops = [], dropped = [];
    for (const s of raw.slice(0, 12)) {
      const url = httpsUrl(s.url), h = host(url);
      if (!url || !h || !seen.has(h) || BLOCKED.some(b => h === b || h.endsWith('.' + b))) { dropped.push(cleanText(s.shop || h, 60)); continue; }
      if (shops.some(x => host(x.url) === h)) continue;
      const price = typeof s.price === 'number' && s.price > 0 && s.price < 100000 ? Math.round(s.price * 100) / 100 : null;
      shops.push({ shop: cleanText(s.shop, 60) || h, url, site: h, price, delivery: s.delivery ? cleanText(s.delivery, 80) : null, note: cleanText(s.note, 120) });
    }
    const out = {
      ok: !!parsed, shops: shops.slice(0, 8), dropped, searches, searchErrors,
      tokens: { input: j.usage?.input_tokens || 0, output: j.usage?.output_tokens || 0 },
      costUSD: Math.round((searches * 0.01) * 1000) / 1000,
      summary: { found: Math.min(shops.length, 8), withPrice: shops.filter(s => s.price != null).length, withDelivery: shops.filter(s => s.delivery).length, searches },
      verdict: parsed ? `Claude found ${Math.min(shops.length, 8)} other UK shop${shops.length === 1 ? '' : 's'}; ${shops.filter(s => s.price != null).length} with a price and ${shops.filter(s => s.delivery).length} with a delivery promise in the search results.` +
        (dropped.length ? ` ${dropped.length} left out because their link wasn’t in the search results or was Amazon or eBay.` : '')
        : 'Claude’s answer couldn’t be read as a list of shops.',
      paid: searches,
    };
    if (out.ok) await cachePut(ck, { ...out, paid: undefined });
    return out;
  },
};
