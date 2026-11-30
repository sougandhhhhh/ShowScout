-- Migration 002: Add screen column to shows and unique constraints
-- Adds the screen field so the same movie/theatre/time on different screens
-- can coexist. Enforces unique (theatre_id, screen, starts_at).
-- No existing data is deleted or reset.

PRAGMA foreign_keys = ON;

-- SQLite 3.35+ supports ALTER TABLE ADD COLUMN
ALTER TABLE shows ADD COLUMN screen TEXT NOT NULL DEFAULT 'Screen 1';

-- Unique constraint via index (SQLite ALTER TABLE cannot add constraints directly)
CREATE UNIQUE INDEX IF NOT EXISTS idx_shows_theatre_screen_time_unique
  ON shows(theatre_id, screen, starts_at);

-- Also ensure cities are referenced; theatres can link to a city via region.
-- A city_id column on theatres is intentionally left for a later migration
-- so no existing theatre data is rewritten.
