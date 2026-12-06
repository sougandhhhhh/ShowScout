-- Add auditable provenance without changing theatre IDs or show relationships.
PRAGMA foreign_keys = ON;

ALTER TABLE theatres ADD COLUMN location_source TEXT;
ALTER TABLE theatres ADD COLUMN location_verification_status TEXT NOT NULL DEFAULT 'unverified'
  CHECK (location_verification_status IN ('unverified', 'needs_review', 'verified'));
ALTER TABLE theatres ADD COLUMN last_location_verified_at TEXT;
