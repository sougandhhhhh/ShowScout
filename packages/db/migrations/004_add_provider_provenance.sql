-- Add provider & upstream provenance columns to existing shows table without duplicating movie/theatre tables.
PRAGMA foreign_keys = ON;

ALTER TABLE shows ADD COLUMN provider TEXT;
ALTER TABLE shows ADD COLUMN source_type TEXT;
ALTER TABLE shows ADD COLUMN source_updated_at TEXT;
ALTER TABLE shows ADD COLUMN fetched_at TEXT;
ALTER TABLE shows ADD COLUMN external_movie_id TEXT;
ALTER TABLE shows ADD COLUMN external_theatre_id TEXT;

CREATE INDEX IF NOT EXISTS idx_shows_provider ON shows(provider, last_updated_at);
CREATE INDEX IF NOT EXISTS idx_shows_external_refs ON shows(provider, external_movie_id, external_theatre_id);
