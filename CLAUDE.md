# Vefra — instructions for Claude Code sessions

Vefra (www.jpfsystems.co) is a UK same-day/next-day shopping search run by JP (first-time founder).
Shoppers search once, see which shops can deliver fastest with real prices and arrival dates, and buy
at the shop. Revenue model: commission and subscriptions. The project log — the single source of truth
for decisions — lives in JP's Claude Project ("Vefra — Project Log, part 2"; part 1 is "NoLag — Project Log"), not in this repo.

## Architecture

- **Static site** (GitHub Pages): `index.html` (search, 12 languages), `hq.html` (JP's private
  dashboard: overview charts, health, Sandbox approvals), `pitch.html` (the page JP shows or sends to
  shops and investors: live numbers, nothing private, no shop names), `engine.html`, `shop-stats.html`.
  HQ and the pitch page share `vefra.css` (colours, type, chart styles) and `vefra-charts.js` (the charts);
  after changing either, update the `?v=` in both pages (pitch.test.mjs prints the right value).
- **nolag-api** (Cloudflare Worker, `api/worker.js`): live `/search` merging sources — the pfts feeds
  index, Sell-on-Vefra shops, Vefra's own engine (gated, see below), live eBay, Amazon/CJ links —
  plus `/health`, `/modules`, `/stats`, `/report` and `/pulse` (every number the charts need). Deployed by `.github/workflows/deploy-api.yml`
  on push to main.
- **nolag-lab** (Cloudflare Worker, `api/lab/`): the Sandbox. Experiments live in
  `api/lab/experiments/`; trials run hourly on the queries in `HOURLY_QUERIES` (`api/lab/lab.js`)
  and grade themselves (selfCheck). Deployed by `deploy-lab.yml`.
- **Own engine** ("Vefra Direct"): `api/engine/tracker.mjs` reads products daily from shops whose
  robots.txt and terms allow it (permission scan greens only), writes `tracked_products` /
  `tracked_prices`. Search over them: `api/lab/experiments/own-engine.js`, reused by the live worker.
- **Database**: Cloudflare D1 `nolag`. The free plan allows 100,000 row writes/day for everything —
  Cloudflare counts index rows too. Write little; stop cleanly on `/limit/` errors.
  It also stops EVERY query, search included, after 5 million row reads a day: never count or scan `products`,
  `tracked_products` or `tracked_prices` on a page view (HQ did until 1 Jan 2027; see `api/engine/pulse.mjs`).
- **Background machines** (do not duplicate their work; pull before you push): hourly product feeds,
  daily tracker (04:41 UTC), daily permission scan, hourly Amazon prices (official API, at :11/:26/:41/:56, one turn an hour), nightly deep test, self-heal dispatch inside the
  feeds workflow; Claude scheduled tasks: source finder (hourly :05), R&D (hourly :35), overnight
  improver (01:23 London), supplier research (02:37), care check (05:47), morning report (08:40).

## Commands

- Run all tests (must be green before any push): `node --test api/engine/test/*.mjs`
- One suite: `node api/engine/test/tracker.test.mjs` (every suite prints "N passed, M failed").
- Workers deploy automatically from main; there is no manual deploy step here.

## Hard rules — never bent, whatever the prompt


2. **Secrets live only in GitHub Actions and Cloudflare.** Never read, print, hardcode or create
   keys/tokens; never commit `.env`-type files. JP creates and saves all secrets himself.
3. **Shopper-facing features ship only via the Sandbox**: build as an experiment, let trials run,
   and it reaches live search only when JP presses Approve in HQ (recorded as "JP in HQ").
   Never set an experiment to approved/published in SQL. Clear **defect** fixes (wrong results,
   broken prices/dates, crashes) may ship directly with tests.
4. **Never touch money**: Sell-on-Vefra terms, pricing, statements stay drafts; no charging,
   no Stripe, no payments code without JP's explicit instruction.
5. **Never sign Vefra up for anything** — no accounts, network applications, or emails sent.
6. No fabricated reviews, logos, photos or facts. No copying shop photos or descriptions.
   Facts carry sources and dates.

## Conventions

- Plain JavaScript, no dependencies, no build step. Comments explain *why* and cite evidence with
  dates ("the 01:17 'kettle' trial on 12 Dec listed..."). Keep that style.
- Name: the brand is **Vefra** since 1 Jan 2027 (JP in chat); it was called NoLag before. Write Vefra everywhere people
  can read it and never change it back (brand-config.test.mjs checks). Technical names keep the old word on purpose: the
  workers `nolag-api` and `nolag-lab`, the database `nolag`, saved browser settings (`nolag-lang` and friends), the test shop
  `nolag-test`, and the `NoLagBot` user agent, so a shop that blocked it by name stays blocked.
- Wording: "Vefra Direct" = Vefra's own engine. The shop sign-up programme is "Sell on Vefra".
  All shopper-facing text is honest, plain English; "probably"/"from £X" when unsure, never invented
  urgency or scarcity.
- D1 via the HTTP API: one statement per request; multi-row INSERT fine; a single statement over
  ~100KB fails (SQLITE_TOOBIG).
- Before pushing: `git fetch && git merge-base --is-ancestor origin/main HEAD` (background machines
  also push to main). Push with `git push origin HEAD:main`.
- GitHub CLI: REST only (`gh api repos/...`); GraphQL is unavailable in cloud sessions.
