"""SQLite database connection & non-destructive schema migration for ShowScout."""
from __future__ import annotations

import json
import sqlite3
import threading
from pathlib import Path
from typing import Union

from ..config.districts import DEFAULT_KERALA_DISTRICTS, DistrictConfig

_DB_WRITE_LOCK = threading.Lock()


def connect_sqlite(db_path: Union[str, Path]) -> sqlite3.Connection:
    path_str = str(db_path)
    if path_str != ":memory:":
        Path(path_str).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path_str, check_same_thread=False, timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA busy_timeout = 10000;")
    ensure_schema(conn)
    return conn


def _ensure_column(conn: sqlite3.Connection, table: str, col: str, definition: str) -> None:
    cols = {r["name"] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if col not in cols:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {definition}")


def ensure_schema(conn: sqlite3.Connection, districts: tuple[DistrictConfig, ...] = DEFAULT_KERALA_DISTRICTS) -> None:
    """Safely creates missing scraper tables/columns without altering existing data."""
    # Core tables (only created if running standalone against a fresh :memory: or test DB)
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS platforms (
          id         INTEGER PRIMARY KEY AUTOINCREMENT,
          code       TEXT NOT NULL UNIQUE,
          name       TEXT NOT NULL,
          adapter    TEXT NOT NULL DEFAULT 'live',
          is_active  INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );

        CREATE TABLE IF NOT EXISTS districts (
          id    INTEGER PRIMARY KEY AUTOINCREMENT,
          name  TEXT NOT NULL UNIQUE,
          slug  TEXT NOT NULL UNIQUE,
          state TEXT NOT NULL DEFAULT 'Kerala'
        );

        CREATE TABLE IF NOT EXISTS cities (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          name        TEXT NOT NULL,
          slug        TEXT NOT NULL,
          district_id INTEGER NOT NULL REFERENCES districts(id) ON DELETE RESTRICT,
          state       TEXT NOT NULL DEFAULT 'Kerala',
          created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          UNIQUE (name, district_id)
        );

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

        CREATE TABLE IF NOT EXISTS movie_aliases (
          id                 INTEGER PRIMARY KEY AUTOINCREMENT,
          movie_id           INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
          platform_id        INTEGER NOT NULL REFERENCES platforms(id) ON DELETE CASCADE,
          external_id        TEXT,
          raw_name           TEXT NOT NULL,
          normalized_name    TEXT NOT NULL,
          suggested_movie_id INTEGER REFERENCES movies(id) ON DELETE SET NULL,
          match_method       TEXT NOT NULL DEFAULT 'new',
          confidence         REAL NOT NULL DEFAULT 1,
          confirmed          INTEGER NOT NULL DEFAULT 1,
          created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_movie_aliases_unique
          ON movie_aliases(platform_id, normalized_name, movie_id);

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
          facilities_json     TEXT NOT NULL DEFAULT '[]',
          detail_url          TEXT,
          session_dates_json  TEXT NOT NULL DEFAULT '[]',
          last_seen           TEXT,
          chain               TEXT,
          is_active           INTEGER NOT NULL DEFAULT 1,
          created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          UNIQUE (normalized_name, city_id)
        );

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
          confidence           REAL NOT NULL DEFAULT 1,
          confirmed            INTEGER NOT NULL DEFAULT 1,
          created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          updated_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_theatre_aliases_unique
          ON theatre_aliases(platform_id, normalized_name, IFNULL(city_id, 0));

        CREATE TABLE IF NOT EXISTS collection_runs (
          id               INTEGER PRIMARY KEY AUTOINCREMENT,
          platform_id      INTEGER NOT NULL REFERENCES platforms(id) ON DELETE CASCADE,
          trigger          TEXT NOT NULL DEFAULT 'schedule',
          status           TEXT NOT NULL DEFAULT 'running',
          data_mode        TEXT NOT NULL DEFAULT 'live',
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
          note             TEXT
        );

        CREATE TABLE IF NOT EXISTS collection_errors (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          run_id      INTEGER REFERENCES collection_runs(id) ON DELETE CASCADE,
          platform_id INTEGER NOT NULL REFERENCES platforms(id) ON DELETE CASCADE,
          stage       TEXT NOT NULL,
          message     TEXT NOT NULL,
          detail      TEXT,
          created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );

        CREATE TABLE IF NOT EXISTS showtimes (
          id                  INTEGER PRIMARY KEY AUTOINCREMENT,
          platform_id         INTEGER NOT NULL REFERENCES platforms(id) ON DELETE CASCADE,
          movie_id            INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
          theatre_id          INTEGER NOT NULL REFERENCES theatres(id) ON DELETE CASCADE,
          city_id             INTEGER NOT NULL REFERENCES cities(id) ON DELETE RESTRICT,
          district_id         INTEGER NOT NULL REFERENCES districts(id) ON DELETE RESTRICT,
          show_date           TEXT NOT NULL,
          show_time           TEXT NOT NULL,
          language            TEXT,
          format              TEXT,
          format_raw          TEXT,
          format_slug         TEXT,
          screen              TEXT,
          price               REAL,
          price_max           REAL,
          currency            TEXT NOT NULL DEFAULT 'INR',
          seat_availability   TEXT,
          booking_url         TEXT,
          external_show_id    TEXT,
          provider            TEXT,
          source_type         TEXT,
          source_updated_at   TEXT,
          external_movie_id   TEXT,
          external_theatre_id TEXT,
          status              TEXT NOT NULL DEFAULT 'active',
          fetched_at          TEXT,
          first_seen_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          last_seen_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          last_run_id         INTEGER REFERENCES collection_runs(id) ON DELETE SET NULL
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_showtimes_natural_key ON showtimes(
          platform_id, theatre_id, movie_id, show_date, show_time,
          IFNULL(language, ''), IFNULL(format, ''), IFNULL(screen, '')
        );

        CREATE TABLE IF NOT EXISTS price_history (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          showtime_id INTEGER NOT NULL REFERENCES showtimes(id) ON DELETE CASCADE,
          run_id      INTEGER REFERENCES collection_runs(id) ON DELETE SET NULL,
          price       REAL NOT NULL,
          observed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          UNIQUE (showtime_id, run_id)
        );

        CREATE TABLE IF NOT EXISTS bms_movie_registry (
          event_code       TEXT PRIMARY KEY,
          movie_id         INTEGER REFERENCES movies(id) ON DELETE SET NULL,
          title            TEXT NOT NULL,
          slug             TEXT,
          language         TEXT,
          formats_json     TEXT NOT NULL DEFAULT '[]',
          discovery_source TEXT NOT NULL DEFAULT 'bms_scraper_v2',
          status           TEXT NOT NULL DEFAULT 'active',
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
          discovery_source    TEXT NOT NULL DEFAULT 'bms_scraper_v2',
          status              TEXT NOT NULL DEFAULT 'active',
          first_seen_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          last_seen_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );

        CREATE TABLE IF NOT EXISTS bms_district_coverage (
          district_slug       TEXT PRIMARY KEY,
          district_name       TEXT NOT NULL,
          city_slug           TEXT NOT NULL,
          region_codes_json   TEXT NOT NULL DEFAULT '[]',
          configured          INTEGER NOT NULL DEFAULT 1,
          status              TEXT NOT NULL DEFAULT 'not_tested',
          movies_discovered   INTEGER NOT NULL DEFAULT 0,
          theatres_discovered INTEGER NOT NULL DEFAULT 0,
          showtimes_collected INTEGER NOT NULL DEFAULT 0,
          last_attempt_at     TEXT,
          last_success_at     TEXT,
          source_updated_at   TEXT,
          last_error          TEXT,
          run_id              INTEGER
        );

        -- New dedicated modular scraper entities (Section 11)
        CREATE TABLE IF NOT EXISTS movie_theatres (
          id            INTEGER PRIMARY KEY AUTOINCREMENT,
          movie_id      INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
          theatre_id    INTEGER NOT NULL REFERENCES theatres(id) ON DELETE CASCADE,
          district_id   INTEGER NOT NULL REFERENCES districts(id) ON DELETE RESTRICT,
          platform_id   INTEGER NOT NULL REFERENCES platforms(id) ON DELETE CASCADE,
          first_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          last_seen_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          UNIQUE (movie_id, theatre_id, platform_id)
        );

        CREATE TABLE IF NOT EXISTS movie_metadata (
          event_code     TEXT PRIMARY KEY,
          movie_id       INTEGER REFERENCES movies(id) ON DELETE SET NULL,
          title          TEXT NOT NULL,
          original_title TEXT,
          synopsis       TEXT,
          poster_url     TEXT,
          banner_url     TEXT,
          release_date   TEXT,
          duration       TEXT,
          censor_rating  TEXT,
          rating_score   REAL,
          rating_votes   TEXT,
          genres_json    TEXT NOT NULL DEFAULT '[]',
          languages_json TEXT NOT NULL DEFAULT '[]',
          cast_json      TEXT NOT NULL DEFAULT '[]',
          crew_json      TEXT NOT NULL DEFAULT '[]',
          trailers_json  TEXT NOT NULL DEFAULT '[]',
          detail_url     TEXT,
          updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );

        CREATE TABLE IF NOT EXISTS scraper_jobs (
          id              INTEGER PRIMARY KEY AUTOINCREMENT,
          job_type        TEXT NOT NULL,
          district_slug   TEXT,
          status          TEXT NOT NULL DEFAULT 'running',
          started_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          finished_at     TEXT,
          movies_count    INTEGER NOT NULL DEFAULT 0,
          theatres_count  INTEGER NOT NULL DEFAULT 0,
          showtimes_count INTEGER NOT NULL DEFAULT 0,
          requests_ok     INTEGER NOT NULL DEFAULT 0,
          requests_failed INTEGER NOT NULL DEFAULT 0,
          retries         INTEGER NOT NULL DEFAULT 0,
          blocked_count   INTEGER NOT NULL DEFAULT 0,
          parse_errors    INTEGER NOT NULL DEFAULT 0,
          last_error      TEXT,
          checkpoint_json TEXT
        );

        CREATE TABLE IF NOT EXISTS scraper_errors (
          id            INTEGER PRIMARY KEY AUTOINCREMENT,
          job_id        INTEGER REFERENCES scraper_jobs(id) ON DELETE CASCADE,
          district_slug TEXT,
          stage         TEXT NOT NULL,
          error_type    TEXT NOT NULL,
          url           TEXT,
          message       TEXT NOT NULL,
          created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );

        CREATE INDEX IF NOT EXISTS idx_scraper_errors_job ON scraper_errors(job_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_movie_theatres_dist ON movie_theatres(district_id, platform_id);
        """
    )

    _ensure_column(conn, "showtimes", "price_max", "REAL")
    _ensure_column(conn, "showtimes", "sound_format", "TEXT")
    _ensure_column(conn, "showtimes", "screen_information_status", "TEXT DEFAULT 'unavailable'")
    _ensure_column(conn, "theatres", "facilities_json", "TEXT NOT NULL DEFAULT '[]'")
    _ensure_column(conn, "theatres", "detail_url", "TEXT")

    # Upgrade legacy unique index without IFNULL(screen, '') safely and non-destructively
    idx_row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_showtimes_natural_key'"
    ).fetchone()
    if idx_row and idx_row[0] and "screen" not in idx_row[0].lower():
        conn.execute("DROP INDEX IF EXISTS idx_showtimes_natural_key")
        conn.execute(
            """CREATE UNIQUE INDEX IF NOT EXISTS idx_showtimes_natural_key ON showtimes(
                 platform_id, theatre_id, movie_id, show_date, show_time,
                 IFNULL(language, ''), IFNULL(format, ''), IFNULL(screen, '')
               )"""
        )

    # Ensure platforms & 14 districts exist without touching existing rows
    conn.execute(
        "INSERT OR IGNORE INTO platforms (code, name, adapter) VALUES ('bms', 'BookMyShow', 'live')"
    )
    conn.execute(
        "INSERT OR IGNORE INTO platforms (code, name, adapter) VALUES ('district', 'District by Zomato', 'live')"
    )

    for d in districts:
        conn.execute(
            "INSERT OR IGNORE INTO districts (name, slug, state) VALUES (?, ?, 'Kerala')",
            (d.district, d.district_slug),
        )
        conn.execute(
            """INSERT INTO bms_district_coverage (district_slug, district_name, city_slug, region_codes_json, configured, status)
               VALUES (?, ?, ?, ?, 1, 'not_tested')
               ON CONFLICT(district_slug) DO UPDATE SET
                 district_name = excluded.district_name,
                 city_slug = excluded.city_slug,
                 region_codes_json = excluded.region_codes_json""",
            (d.district_slug, d.district, d.bms_slug, json.dumps([d.region_code])),
        )
    conn.commit()


def db_write_lock() -> threading.Lock:
    return _DB_WRITE_LOCK
