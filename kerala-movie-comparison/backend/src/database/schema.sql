-- Kerala Movie Comparison Platform - SQLite schema
-- Designed to be portable to PostgreSQL: surrogate integer keys, no SQLite-only
-- types, ISO-8601 text timestamps, and explicit foreign keys.

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS platforms (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  code         TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  adapter      TEXT NOT NULL DEFAULT 'json',
  is_active    INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS districts (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  name   TEXT NOT NULL UNIQUE,
  slug   TEXT NOT NULL UNIQUE,
  state  TEXT NOT NULL DEFAULT 'Kerala'
);

CREATE TABLE IF NOT EXISTS cities (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,
  slug         TEXT NOT NULL,
  district_id  INTEGER NOT NULL REFERENCES districts(id) ON DELETE RESTRICT,
  state        TEXT NOT NULL DEFAULT 'Kerala',
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (name, district_id)
);

CREATE INDEX IF NOT EXISTS idx_cities_district ON cities(district_id);
CREATE INDEX IF NOT EXISTS idx_cities_slug ON cities(slug);

CREATE TABLE IF NOT EXISTS movies (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  name             TEXT NOT NULL,
  normalized_name  TEXT NOT NULL,
  language         TEXT,
  canonical_key    TEXT UNIQUE,
  raw_titles_json  TEXT NOT NULL DEFAULT '[]',
  release_year     INTEGER,
  tmdb_id          INTEGER,
  poster_url       TEXT,
  synopsis         TEXT,
  genres_json      TEXT NOT NULL DEFAULT '[]',
  certification    TEXT,
  runtime_minutes  INTEGER,
  cast_json        TEXT NOT NULL DEFAULT '[]',
  last_seen        TEXT,
  is_active        INTEGER NOT NULL DEFAULT 1,
  first_seen_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_movies_normalized ON movies(normalized_name);
CREATE INDEX IF NOT EXISTS idx_movies_language ON movies(language);

CREATE TABLE IF NOT EXISTS movie_aliases (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  movie_id            INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  platform_id         INTEGER NOT NULL REFERENCES platforms(id) ON DELETE CASCADE,
  external_id         TEXT,
  raw_name            TEXT NOT NULL,
  normalized_name     TEXT NOT NULL,
  suggested_movie_id  INTEGER REFERENCES movies(id) ON DELETE SET NULL,
  match_method        TEXT NOT NULL DEFAULT 'new',
  confidence          REAL NOT NULL DEFAULT 1 CHECK (confidence >= 0 AND confidence <= 1),
  confirmed           INTEGER NOT NULL DEFAULT 1 CHECK (confirmed IN (0, 1)),
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The same title can be two different movies when the language differs, so the
-- alias key is scoped to the canonical movie instead of the raw title.
CREATE UNIQUE INDEX IF NOT EXISTS idx_movie_aliases_unique
  ON movie_aliases(platform_id, normalized_name, movie_id);

CREATE INDEX IF NOT EXISTS idx_movie_aliases_movie ON movie_aliases(movie_id);
CREATE INDEX IF NOT EXISTS idx_movie_aliases_platform_ext ON movie_aliases(platform_id, external_id);
CREATE INDEX IF NOT EXISTS idx_movie_aliases_suggestion ON movie_aliases(suggested_movie_id);

CREATE TABLE IF NOT EXISTS theatres (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  name                TEXT NOT NULL,
  normalized_name     TEXT NOT NULL,
  city_id             INTEGER NOT NULL REFERENCES cities(id) ON DELETE RESTRICT,
  district_id         INTEGER NOT NULL REFERENCES districts(id) ON DELETE RESTRICT,
  address             TEXT,
  pin                 TEXT,
  lat                 REAL,
  lng                 REAL,
  district_confidence TEXT,
  source_hub          TEXT,
  source_hubs_json    TEXT NOT NULL DEFAULT '[]',
  source_url          TEXT,
  screens_count       INTEGER,
  screens_json        TEXT NOT NULL DEFAULT '[]',
  formats_json        TEXT NOT NULL DEFAULT '[]',
  session_dates_json  TEXT NOT NULL DEFAULT '[]',
  last_seen           TEXT,
  chain               TEXT,
  is_active           INTEGER NOT NULL DEFAULT 1,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (normalized_name, city_id)
);

CREATE INDEX IF NOT EXISTS idx_theatres_normalized ON theatres(normalized_name);
CREATE INDEX IF NOT EXISTS idx_theatres_city ON theatres(city_id);
CREATE INDEX IF NOT EXISTS idx_theatres_district ON theatres(district_id);

CREATE TABLE IF NOT EXISTS theatre_aliases (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  theatre_id           INTEGER NOT NULL REFERENCES theatres(id) ON DELETE CASCADE,
  platform_id          INTEGER NOT NULL REFERENCES platforms(id) ON DELETE CASCADE,
  external_id          TEXT,
  raw_name             TEXT NOT NULL,
  normalized_name      TEXT NOT NULL,
  city_id              INTEGER REFERENCES cities(id) ON DELETE SET NULL,
  suggested_theatre_id INTEGER REFERENCES theatres(id) ON DELETE SET NULL,
  match_method         TEXT NOT NULL DEFAULT 'new',
  confidence           REAL NOT NULL DEFAULT 1 CHECK (confidence >= 0 AND confidence <= 1),
  confirmed            INTEGER NOT NULL DEFAULT 1 CHECK (confirmed IN (0, 1)),
  created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Same platform name may legitimately exist in different cities, so the alias
-- uniqueness key includes the city instead of the raw display name.
CREATE UNIQUE INDEX IF NOT EXISTS idx_theatre_aliases_unique
  ON theatre_aliases(platform_id, normalized_name, IFNULL(city_id, 0));

CREATE INDEX IF NOT EXISTS idx_theatre_aliases_theatre ON theatre_aliases(theatre_id);
CREATE INDEX IF NOT EXISTS idx_theatre_aliases_platform_ext ON theatre_aliases(platform_id, external_id);
CREATE INDEX IF NOT EXISTS idx_theatre_aliases_suggestion ON theatre_aliases(suggested_theatre_id);

CREATE TABLE IF NOT EXISTS collection_runs (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  platform_id      INTEGER NOT NULL REFERENCES platforms(id) ON DELETE CASCADE,
  trigger          TEXT NOT NULL DEFAULT 'schedule' CHECK (trigger IN ('schedule', 'manual', 'startup')),
  status           TEXT NOT NULL DEFAULT 'running'
                   CHECK (status IN ('running', 'success', 'partial', 'failed', 'duplicate')),
  data_mode        TEXT NOT NULL DEFAULT 'demo' CHECK (data_mode IN ('demo', 'live')),
  started_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  finished_at      TEXT,
  duration_ms      INTEGER,
  records_fetched  INTEGER NOT NULL DEFAULT 0,
  records_inserted INTEGER NOT NULL DEFAULT 0,
  records_updated  INTEGER NOT NULL DEFAULT 0,
  records_skipped  INTEGER NOT NULL DEFAULT 0,
  records_failed   INTEGER NOT NULL DEFAULT 0,
  snapshot_hash    TEXT,
  error_summary    TEXT,
  -- Free-text provenance, e.g. "Manual CSV import"; null for automated runs.
  note             TEXT,
  hubs_json        TEXT,
  counts_json      TEXT,
  warnings_json    TEXT,
  report_json      TEXT,
  gates_passed     INTEGER
);

CREATE INDEX IF NOT EXISTS idx_runs_platform_started ON collection_runs(platform_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_runs_status ON collection_runs(status);
-- A successful snapshot is ingested (and its price observations recorded) only once.
CREATE UNIQUE INDEX IF NOT EXISTS idx_runs_unique_snapshot
  ON collection_runs(platform_id, snapshot_hash)
  WHERE snapshot_hash IS NOT NULL AND status IN ('success', 'partial');

CREATE TABLE IF NOT EXISTS collection_errors (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id      INTEGER REFERENCES collection_runs(id) ON DELETE CASCADE,
  platform_id INTEGER NOT NULL REFERENCES platforms(id) ON DELETE CASCADE,
  stage       TEXT NOT NULL,
  message     TEXT NOT NULL,
  detail      TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_errors_run ON collection_errors(run_id);
CREATE INDEX IF NOT EXISTS idx_errors_platform ON collection_errors(platform_id, created_at DESC);

CREATE TABLE IF NOT EXISTS showtimes (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  platform_id        INTEGER NOT NULL REFERENCES platforms(id) ON DELETE CASCADE,
  movie_id           INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  theatre_id         INTEGER NOT NULL REFERENCES theatres(id) ON DELETE CASCADE,
  city_id            INTEGER NOT NULL REFERENCES cities(id) ON DELETE RESTRICT,
  district_id        INTEGER NOT NULL REFERENCES districts(id) ON DELETE RESTRICT,
  show_date          TEXT NOT NULL,
  show_time          TEXT NOT NULL,
  language           TEXT,
  format             TEXT,
  format_raw         TEXT,
  format_slug        TEXT,
  screen             TEXT,
  price              REAL,
  currency           TEXT NOT NULL DEFAULT 'INR',
  seat_availability  TEXT,
  booking_url        TEXT,
  external_show_id   TEXT,
  provider           TEXT,
  source_type        TEXT,
  source_updated_at  TEXT,
  external_movie_id  TEXT,
  external_theatre_id TEXT,
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'stale')),
  fetched_at         TEXT,
  first_seen_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_seen_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_run_id        INTEGER REFERENCES collection_runs(id) ON DELETE SET NULL
);

-- Natural key: a platform cannot list the same seat slot twice. IFNULL keeps
-- unspecified language/format rows comparable (SQLite treats NULLs as distinct).
CREATE UNIQUE INDEX IF NOT EXISTS idx_showtimes_natural_key ON showtimes(
  platform_id, theatre_id, movie_id, show_date, show_time,
  IFNULL(language, ''), IFNULL(format, '')
);
CREATE INDEX IF NOT EXISTS idx_showtimes_date ON showtimes(show_date);
CREATE INDEX IF NOT EXISTS idx_showtimes_movie_date ON showtimes(movie_id, show_date);
CREATE INDEX IF NOT EXISTS idx_showtimes_theatre_date ON showtimes(theatre_id, show_date);
CREATE INDEX IF NOT EXISTS idx_showtimes_district_date ON showtimes(district_id, show_date);
CREATE INDEX IF NOT EXISTS idx_showtimes_city ON showtimes(city_id);
CREATE INDEX IF NOT EXISTS idx_showtimes_platform ON showtimes(platform_id);
CREATE INDEX IF NOT EXISTS idx_showtimes_price ON showtimes(price);

CREATE TABLE IF NOT EXISTS price_history (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  showtime_id  INTEGER NOT NULL REFERENCES showtimes(id) ON DELETE CASCADE,
  run_id       INTEGER REFERENCES collection_runs(id) ON DELETE SET NULL,
  price        REAL NOT NULL,
  observed_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (showtime_id, run_id)
);

CREATE INDEX IF NOT EXISTS idx_price_history_showtime ON price_history(showtime_id, observed_at DESC);
CREATE INDEX IF NOT EXISTS idx_price_history_observed ON price_history(observed_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS bms_movie_registry (
  event_code       TEXT PRIMARY KEY,
  movie_id         INTEGER REFERENCES movies(id) ON DELETE SET NULL,
  title            TEXT NOT NULL,
  slug             TEXT,
  language         TEXT,
  formats_json     TEXT NOT NULL DEFAULT '[]',
  discovery_source TEXT NOT NULL DEFAULT 'unknown',
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed', 'expired')),
  first_seen_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_seen_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS bms_theatre_registry (
  external_theatre_id TEXT PRIMARY KEY,
  theatre_id          INTEGER REFERENCES theatres(id) ON DELETE SET NULL,
  raw_name            TEXT NOT NULL,
  city                TEXT,
  district            TEXT,
  district_slug       TEXT,
  location_raw        TEXT,
  discovery_source    TEXT NOT NULL DEFAULT 'unknown',
  status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'missing')),
  first_seen_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_seen_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_bms_theatre_district ON bms_theatre_registry(district_slug, status);

CREATE TABLE IF NOT EXISTS bms_district_coverage (
  district_slug       TEXT PRIMARY KEY,
  district_name       TEXT NOT NULL,
  city_slug           TEXT NOT NULL,
  region_codes_json   TEXT NOT NULL DEFAULT '[]',
  configured          INTEGER NOT NULL DEFAULT 1,
  status              TEXT NOT NULL DEFAULT 'not_tested'
                      CHECK (status IN ('operational', 'partially_operational', 'no_data', 'source_unavailable', 'not_tested')),
  movies_discovered   INTEGER NOT NULL DEFAULT 0,
  theatres_discovered INTEGER NOT NULL DEFAULT 0,
  showtimes_collected INTEGER NOT NULL DEFAULT 0,
  last_attempt_at     TEXT,
  last_success_at     TEXT,
  source_updated_at   TEXT,
  last_error          TEXT,
  run_id              INTEGER REFERENCES collection_runs(id) ON DELETE SET NULL
);
