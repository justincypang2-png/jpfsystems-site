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
CREATE TABLE IF NOT EXISTS products (rid INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, shop TEXT, name TEXT, brand TEXT, cat TEXT, price REAL, was REAL, img TEXT, url TEXT, stock TEXT, speed TEXT, cutoff REAL, arrive TEXT, dfee TEXT, h TEXT, updated TEXT);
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
-- Ideas to improve NoLag. status: proposed (waiting for the founder), approved, declined, building, done. Nothing is built until approved.
CREATE TABLE IF NOT EXISTS ideas (id INTEGER PRIMARY KEY AUTOINCREMENT, created TEXT, title TEXT, why TEXT, effort TEXT, source TEXT, status TEXT, decided TEXT, note TEXT);
