-- Daily totals rolled up nightly from Workers Analytics Engine (ADR-0007).
-- Analytics Engine keeps event detail for 3 months; these tables keep the
-- daily history permanently. Plain SQL rows, exportable at any time.

CREATE TABLE IF NOT EXISTS daily_totals (
  day         TEXT PRIMARY KEY,      -- YYYY-MM-DD, UTC
  views       INTEGER NOT NULL,      -- page views
  visitors    INTEGER NOT NULL,      -- distinct daily visitor ids
  leaves      INTEGER NOT NULL,      -- page-hide beacons (engagement sample)
  avg_scroll  REAL,                  -- % of page scrolled, mean
  avg_engaged REAL,                  -- seconds visible + active, mean
  clicks      INTEGER NOT NULL,      -- tracked clicks
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_pages (
  day         TEXT NOT NULL,
  path        TEXT NOT NULL,
  slug        TEXT NOT NULL DEFAULT '',
  section     TEXT NOT NULL DEFAULT '',
  author      TEXT NOT NULL DEFAULT '',
  views       INTEGER NOT NULL,
  visitors    INTEGER NOT NULL,
  avg_scroll  REAL,
  avg_engaged REAL,
  PRIMARY KEY (day, path)
);
CREATE INDEX IF NOT EXISTS daily_pages_slug ON daily_pages (slug, day);

-- dim: country | device | browser | section | author | channel | source |
--      referrer | utm_source | utm_medium | utm_campaign
CREATE TABLE IF NOT EXISTS daily_dims (
  day      TEXT NOT NULL,
  dim      TEXT NOT NULL,
  value    TEXT NOT NULL,
  views    INTEGER NOT NULL,
  visitors INTEGER NOT NULL,
  PRIMARY KEY (day, dim, value)
);

CREATE TABLE IF NOT EXISTS daily_clicks (
  day    TEXT NOT NULL,
  target TEXT NOT NULL,             -- e.g. share:whatsapp, home:lead, out:bbc.com
  clicks INTEGER NOT NULL,
  PRIMARY KEY (day, target)
);
