# NoLag — instructions for Claude Code sessions

NoLag (www.jpfsystems.co) is a UK same-day/next-day shopping search run by JP (first-time founder).
Shoppers search once, see which shops can deliver fastest with real prices and arrival dates, and buy
at the shop. Revenue model: commission and subscriptions. The project log — the single source of truth
for decisions — lives in JP's Claude Project ("NoLag — Project Log"), not in this repo.

## Architecture

- **Static site** (GitHub Pages): `index.html` (search, 12 languages), `hq.html` (JP's private
  dashboard: health, What's running, Progress, Sandbox approvals), `engine.html`, `shop-stats.html`.
- **nolag-api** (Cloudflare Worker, `api/worker.js`): live `/search` merging sources — the pfts feeds
  index, Sell-on-NoLag shops, NoLag's own engine (gated, see below), live eBay, Amazon/CJ links —
  plus `/health`, `/modules`, `/stats`, `/report`. Deployed by `.github/workflows/deploy-api.yml`
  on push to main.
- **nolag-lab** (Cloudflare Worker, `api/lab/`): the Sandbox. Experiments live in
  `api/lab/experiments/`; trials run hourly on the queries in `HOURLY_QUERIES` (`api/lab/lab.js`)
  and grade themselves (selfCheck). Deployed by `deploy-lab.yml`.
- **Own engine** ("NoLag Direct"): `api/engine/tracker.mjs` reads products daily from shops whose
  robots.txt and terms allow it (permission scan greens only), writes `tracked_products` /
  `tracked_prices`. Search over them: `api/lab/experiments/own-engine.js`, reused by the live worker.
- **Database**: Cloudflare D1 `nolag`. The free plan allows 100,000 row writes/day for everything —
  Cloudflare counts index rows too. Write little; stop cleanly on `/limit/` errors; reads are fine.
- **Background machines** (do not duplicate their work; pull before you push): hourly product feeds,
  daily tracker (04:41 UTC), daily permission scan, hourly Amazon prices (official API, at :11/:26/:41/:56, one turn an hour), nightly deep test, self-heal dispatch inside the
  feeds workflow; Claude scheduled tasks: source finder (hourly :05), R&D (hourly :35), overnight
  improver (01:23 London), supplier research (02:37), care check (05:47), morning report (08:40).

## Commands

- Run all tests (must be green before any push): `node --test api/engine/test/*.mjs`
- One suite: `node api/engine/test/tracker.test.mjs` (every suite prints "N passed, M failed").
- Workers deploy automatically from main; there is no manual deploy step here.

## Hard rules — never bent, whatever the prompt

1. **Product data only through official routes** (APIs, affiliate feeds, files shops share).
   Never scrape a shop whose robots.txt or terms forbid it. Never read Amazon, eBay, Argos,
   John Lewis or Boots websites with code, ever — not even in the Sandbox.
2. **Secrets live only in GitHub Actions and Cloudflare.** Never read, print, hardcode or create
   keys/tokens; never commit `.env`-type files. JP creates and saves all secrets himself.
3. **Shopper-facing features ship only via the Sandbox**: build as an experiment, let trials run,
   and it reaches live search only when JP presses Approve in HQ (recorded as "JP in HQ").
   Never set an experiment to approved/published in SQL. Clear **defect** fixes (wrong results,
   broken prices/dates, crashes) may ship directly with tests.
4. **Never touch money**: Sell-on-NoLag terms, pricing, statements stay drafts; no charging,
   no Stripe, no payments code without JP's explicit instruction.
5. **Never sign NoLag up for anything** — no accounts, network applications, or emails sent.
6. No fabricated reviews, logos, photos or facts. No copying shop photos or descriptions.
   Facts carry sources and dates.

## Conventions

- Plain JavaScript, no dependencies, no build step. Comments explain *why* and cite evidence with
  dates ("the 01:17 'kettle' trial on 12 Dec listed..."). Keep that style.
- Wording: "NoLag Direct" = NoLag's own engine. The shop sign-up programme is "Sell on NoLag".
  All shopper-facing text is honest, plain English; "probably"/"from £X" when unsure, never invented
  urgency or scarcity.
- D1 via the HTTP API: one statement per request; multi-row INSERT fine; a single statement over
  ~100KB fails (SQLITE_TOOBIG).
- Before pushing: `git fetch && git merge-base --is-ancestor origin/main HEAD` (background machines
  also push to main). Push with `git push origin HEAD:main`.
- GitHub CLI: REST only (`gh api repos/...`); GraphQL is unavailable in cloud sessions.
