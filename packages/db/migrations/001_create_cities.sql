-- Migration 001: Add cities table (movie-first browsing foundation)
-- Cities are the top level of the City → Movie → Theatre → Show → Seat → Price flow.
-- No existing data is touched; this only adds a new table.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS cities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL DEFAULT 'Kerala',
  district TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL DEFAULT 'demo',
  last_updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cities_slug ON cities(slug);
CREATE INDEX IF NOT EXISTS idx_cities_active ON cities(is_active);
