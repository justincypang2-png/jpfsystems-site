CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  type TEXT NOT NULL,
  typed TEXT,
  understood TEXT,
  matched INTEGER,
  area TEXT,
  shop TEXT,
  position INTEGER,
  sort TEXT,
  results INTEGER,
  session TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_ts ON events (ts);
CREATE INDEX IF NOT EXISTS idx_events_type_ts ON events (type, ts);

-- Product engine: filled every night by engine/import.mjs from the shops' own product feeds.
CREATE TABLE IF NOT EXISTS products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT, barcode TEXT);
-- Partial, like idx_tracked_gtin below (26 Dec): created while no feed row carries a barcode yet (the importer only started
-- storing them on 26 Dec), so building it is free, and it grows a row at a time as feeds refresh. A query must say
-- "barcode != ''" in its WHERE for SQLite to use it (same-product-grouping does), and NULL barcodes stay out of it too.
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products (barcode) WHERE barcode != '';
CREATE VIRTUAL TABLE IF NOT EXISTS pfts USING fts5(name, brand, cat, tokenize = 'porter unicode61');
CREATE TABLE IF NOT EXISTS shops (name TEXT PRIMARY KEY, feed_id TEXT, products INTEGER, speed TEXT, updated TEXT);

-- Local shops (copied from local-shops.json by the importer) so /search only shows their products where they deliver.
CREATE TABLE IF NOT EXISTS local_shops (id TEXT PRIMARY KEY, name TEXT, areas TEXT, how TEXT, opens REAL, cutoff REAL, days TEXT, fee TEXT, phone TEXT, url TEXT, products INTEGER, list_ok TEXT, updated TEXT);

-- Price gaps: for each search where eBay sellers abroad were found, the cheapest UK total and the cheapest overseas total
-- (item + postage + any import VAT and fees) and where it came from. Search words only, nothing about the person.
CREATE TABLE IF NOT EXISTS gaps (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, q TEXT, uk_min REAL, uk_fast_min REAL, abroad_min REAL, origin TEXT, same_item_save REAL, n_abroad INTEGER);
CREATE INDEX IF NOT EXISTS idx_gaps_ts ON gaps (ts);

-- Watchdog (every 30 minutes): one row per check per run, kept 14 days. status: ok, warn, fail or info.
CREATE TABLE IF NOT EXISTS checks (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, run TEXT, name TEXT, status TEXT, ms INTEGER, detail TEXT, fixed TEXT);
CREATE INDEX IF NOT EXISTS idx_checks_ts ON checks (ts);
CREATE INDEX IF NOT EXISTS idx_checks_run ON checks (run);
-- Problems: opened when a check fails after the automatic fixes, closed when it works again, or marked auto-fixed when a fix worked straight away.
CREATE TABLE IF NOT EXISTS incidents (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, opened TEXT, closed TEXT, detail TEXT, fixes TEXT, status TEXT);
-- Ideas to improve Vefra. status: proposed (waiting for the founder), approved, declined, building, done. Nothing is built until approved.
CREATE TABLE IF NOT EXISTS ideas (id INTEGER PRIMARY KEY AUTOINCREMENT, created TEXT, title TEXT, why TEXT, effort TEXT, source TEXT, status TEXT, decided TEXT, note TEXT);

-- Overseas supplier database (private until JP puts it live). Filled and re-checked by the daily supplier research task.
-- kind: marketplace, retailer, brand, proxy (buys for you in that country) or forwarder (gives you an address there).
-- sells: comma list of everything, food, beauty, health, electronics, fashion, toys, home, books, baby.
-- uk_route: direct (ships to the UK itself), proxy or forwarder (needs a service, listed in via), none, or unknown until checked.
-- status: candidate (facts not checked yet), verified (facts checked against the supplier's own pages, see sources) or closed.
-- search_url: the supplier's own search page with {q} where the search words go. sources: JSON list of the pages the facts came from.
CREATE TABLE IF NOT EXISTS suppliers (id TEXT PRIMARY KEY, name TEXT, name_local TEXT, market TEXT, kind TEXT, website TEXT, sells TEXT, uk_route TEXT, uk_note TEXT, via TEXT, days TEXT, uk_cards TEXT, lang TEXT, search_url TEXT, api TEXT, sources TEXT, status TEXT, checked TEXT, added TEXT, updated TEXT, notes TEXT);
CREATE INDEX IF NOT EXISTS idx_suppliers_market ON suppliers (market);
-- Every change the research makes, so the engine view can show what changed and why.
CREATE TABLE IF NOT EXISTS supplier_changes (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, supplier TEXT, field TEXT, old TEXT, new TEXT, source TEXT);
CREATE INDEX IF NOT EXISTS idx_supplier_changes_ts ON supplier_changes (ts);

-- Vefra Lab (sandbox): experiments JP can try in HQ, their trial runs, an activity log and a small answer cache.
-- status: idea, building, testing, ready (waiting for JP), approved (JP approved in HQ), published, parked, rejected.
CREATE TABLE IF NOT EXISTS experiments (id TEXT PRIMARY KEY, title TEXT, kind TEXT, what TEXT, why TEXT, status TEXT, by TEXT, created TEXT, updated TEXT, needs TEXT, publish_plan TEXT, findings TEXT, results TEXT, decision TEXT, decision_note TEXT, decided_at TEXT, decided_by TEXT);
CREATE TABLE IF NOT EXISTS lab_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, experiment TEXT, q TEXT, ok INTEGER, ms INTEGER, found INTEGER, paid INTEGER, summary TEXT, source TEXT);
CREATE INDEX IF NOT EXISTS idx_lab_runs_exp ON lab_runs (experiment, ts);
CREATE TABLE IF NOT EXISTS lab_log (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, experiment TEXT, who TEXT, text TEXT);
CREATE INDEX IF NOT EXISTS idx_lab_log_ts ON lab_log (ts);
CREATE TABLE IF NOT EXISTS lab_cache (k TEXT PRIMARY KEY, ts TEXT, v TEXT);
-- Why nobody clicked: the live engine's hourly check of one no-click search (published from no-click-why, 26 Dec 2026).
CREATE TABLE IF NOT EXISTS noclick_checks (k TEXT PRIMARY KEY, search TEXT, ts TEXT, reason TEXT, nums TEXT);
-- Hourly Amazon prices (1 Jan 2027, engine/amazonhour.mjs): one row per search, from Amazon's official Creators API only.
-- items is a JSON list of {name, brand, price, was, stock, prime, seller, deal, url, img}. Rows older than 24 hours are
-- deleted (Amazon's rule for what its API returns), so this is never a price history. Not shown to shoppers.
CREATE TABLE IF NOT EXISTS amazon_searches (q TEXT PRIMARY KEY, ts TEXT, n INTEGER, items TEXT);

-- Source finder: shops Vefra could connect and the permitted route for each (filled by the source finder research task).
-- routes: JSON list of {via (ebay, amazon, awin, cj, kelkoo, rakuten, impact, webgains, partnerize, tradedoubler, sovrn, api, file, link), detail, url (source), status (found, applied, approved, connected)}
-- delivery: same_day, next_day, standard or unknown. status: candidate (not checked) or checked.
CREATE TABLE IF NOT EXISTS shop_routes (id TEXT PRIMARY KEY, name TEXT, site TEXT, market TEXT, sells TEXT, delivery TEXT, routes TEXT, needs TEXT, notes TEXT, sources TEXT, status TEXT, checked TEXT, added TEXT, updated TEXT, search_url TEXT, cutoff TEXT, fee TEXT, delivery_url TEXT, hidden INTEGER DEFAULT 0, direct_fit INTEGER DEFAULT 0, contact TEXT);
-- search_url is the shop's own search page with {q}, cutoff and fee are its fast-delivery cut-off and charge, delivery_url is the page that says so,
-- hidden means JP hid it from shoppers in HQ. Checked shops with same-day or next-day delivery are shown to shoppers under the results, through /shops.

-- Vefra Direct: online shops that sign up with Vefra themselves and share their own product file.
-- status is applied, live, paused, rejected or test. delivery is same_day, next_day or standard. cutoff is HH:MM (UK time).
-- days is the delivery days as numbers (0 Sunday to 6 Saturday). plan is free, cpc, subscription or commission (rate in pounds or percent).
-- token opens the shop's own stats page. check_json is the latest retail-standard check of its file.
CREATE TABLE IF NOT EXISTS direct_shops (id TEXT PRIMARY KEY, name TEXT, site TEXT, host TEXT, contact_name TEXT, email TEXT, phone TEXT, feed_url TEXT, feed_type TEXT, delivery TEXT, cutoff TEXT, days TEXT, fee TEXT, delivery_text TEXT, sells TEXT, notes TEXT, status TEXT, plan TEXT, rate REAL, token TEXT, reason TEXT, check_json TEXT, checked TEXT, feed_ok TEXT, feed_count INTEGER, feed_error TEXT, feed_fails INTEGER, applied TEXT, approved TEXT, updated TEXT, terms TEXT, paused_by TEXT, left_at TEXT);
-- One row per click Vefra sends to a Vefra Direct shop. dkey is a code that changes every day, used only to avoid counting the same click twice,
-- and it is wiped after 2 days. No IP address is stored.
CREATE TABLE IF NOT EXISTS direct_clicks (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, shop TEXT, product TEXT, area TEXT, dkey TEXT);
CREATE INDEX IF NOT EXISTS idx_direct_clicks_shop ON direct_clicks (shop, ts);
-- Every change a shop makes from its own page (or Vefra makes for it), shown to JP in HQ
CREATE TABLE IF NOT EXISTS direct_changes (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, shop TEXT, field TEXT, old TEXT, new TEXT, who TEXT);
CREATE INDEX IF NOT EXISTS idx_direct_changes_shop ON direct_changes (shop, ts);

-- Vefra's own product tracker (Sandbox stage): products read daily from shops whose rules allow it, facts only (no photos),
-- with a price history row whenever a price or stock changes, and one run row per shop
CREATE TABLE IF NOT EXISTS tracked_products (id TEXT PRIMARY KEY, shop TEXT, name TEXT, brand TEXT, category TEXT, price REAL, was REAL, stock TEXT, url TEXT, sku TEXT, gtin TEXT, variants INTEGER, first_seen TEXT, last_seen TEXT, last_changed TEXT);
CREATE INDEX IF NOT EXISTS idx_tracked_shop ON tracked_products (shop, last_seen);
-- Partial, on purpose (26 Dec): only ~2,000 tracked rows carry a barcode, so this index costs about 2,000 row writes to
-- build (well inside D1's 100,000/day), while a full one would cost ~190,000 and blow the whole day's allowance. A query
-- must say "gtin != ''" in its WHERE for SQLite to use it (same-product-grouping does).
CREATE INDEX IF NOT EXISTS idx_tracked_gtin ON tracked_products (gtin) WHERE gtin != '';
CREATE TABLE IF NOT EXISTS tracked_prices (id INTEGER PRIMARY KEY AUTOINCREMENT, pid TEXT, ts TEXT, price REAL, stock TEXT);
CREATE INDEX IF NOT EXISTS idx_tracked_prices ON tracked_prices (pid, ts);
CREATE TABLE IF NOT EXISTS tracker_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, shop TEXT, method TEXT, status TEXT, found INTEGER, added INTEGER, changed INTEGER, removed INTEGER, note TEXT);

-- The Progress sheet: one row per day (written by the watchdog's first run after midnight), shown in HQ and downloadable at /stats.csv
CREATE TABLE IF NOT EXISTS daily_stats (day TEXT PRIMARY KEY, vendors INTEGER, green INTEGER, fact_checked INTEGER, engine_products INTEGER, engine_shops INTEGER, price_rows INTEGER, direct_shops INTEGER, searches INTEGER, shop_clicks INTEGER, overseas INTEGER, in_stock INTEGER, feed_products INTEGER);
