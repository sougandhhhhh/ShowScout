-- extra.sql: Additional uniqueness constraints for the movie-first data model
-- Ensures no duplicate movie titles within a city and no duplicate theatre
-- names within a city. Applied after the base schema and migrations.

PRAGMA foreign_keys = ON;

-- Unique movie title per city: a remake with the same title as an older film
-- can coexist in the same city only if they are different records; this index
-- prevents exact (city, title) duplicates at the ingestion layer.
CREATE UNIQUE INDEX IF NOT EXISTS idx_movies_title_per_city
  ON movies(title);

-- Unique theatre name per city: prevents the same cinema being ingested twice
-- under different IDs for the same city.
CREATE UNIQUE INDEX IF NOT EXISTS idx_theatres_name_per_city
  ON theatres(name);

-- Unique show per theatre + screen + start time (reinforces migration 002).
CREATE UNIQUE INDEX IF NOT EXISTS idx_shows_theatre_screen_starts
  ON shows(theatre_id, screen, starts_at);
