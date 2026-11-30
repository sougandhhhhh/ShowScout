# ShowScout — Movie-First Ingestion Build

This document describes the movie-first browsing flow (City → Movie → Theatre → Show → Seat Category → Price) added to ShowScout, replacing the originally requested PHP/MySQL `bot.py` + `save.php` architecture with this repo's existing Node/TypeScript/Hono/D1 stack.

## Stack

This project is **not PHP/MySQL**. It is Node.js / TypeScript / React 19 / Hono, with Cloudflare D1 (SQLite) as the database. The build adapts the requested PHP/MySQL concepts to this stack.

No paid services are required. Free-tier options:
- Frontend: Cloudflare Pages (static)
- API: Cloudflare Workers
- Database: Cloudflare D1 (free tier)
- CI: GitHub Actions (free for public repos)
- Scheduling: GitHub Actions `schedule` cron

## Files Changed

### New files

| File | Purpose |
|------|---------|
| `packages/db/migrations/001_create_cities.sql` | Adds `cities` table (City → entry point) |
| `packages/db/migrations/002_add_screen_to_shows.sql` | Adds `screen` column to `shows`, unique `(theatre_id, screen, starts_at)` |
| `packages/db/extra.sql` | Unique movie title per city, unique theatre name per city, unique show per theatre/screen/time |
| `packages/db/types.ts` | TypeScript `Env` interface for D1 bindings |
| `apps/api/src/routes/ingest.ts` | Ingestion API (`/api/v1/ingest`) — replaces `save.php`. Validates bearer API key, upserts cities/movies/theatres/shows/prices, skips bad rows without aborting the batch |
| `apps/api/src/routes/catalog.ts` | Movie-first catalog API (`/api/v1/catalog/cities`, `/cities/:slug/movies`, `/cities/:slug/movies/:movieSlug/theatres`, `/shows/:id`) |
| `apps/api/src/routes/routes.test.ts` | Tests for ingest and catalog routes |
| `scripts/ingest.ts` | Scheduled fetcher — replaces `bot.py`. Fetches JSON feed, validates per-row, posts in batches of 200 to the ingest API |
| `.github/workflows/update.yml` | GitHub Actions daily cron (02:00 UTC) — replaces `update.yml`. Runs `scripts/ingest.ts` with GitHub Secrets |

### Modified files

| File | Change |
|------|--------|
| `apps/api/src/index.ts` | Added `Env` generic, mounted `/ingest` and `/catalog` routes |
| `src/api.ts` | Added `getCities`, `getCityMovies`, `getCityMovieTheatres`, `getShow` client functions |
| `src/main.jsx` | Added `CitiesPage`, `CityMoviesPage`, `CityMovieTheatresPage`, `ShowDetailPage` components and route handling for `/cities`, `/cities/:slug`, `/cities/:slug/movies/:slug`, `/shows/:id` |
| `tsconfig.json` | Added `@cloudflare/workers-types` for `D1Database` |
| `package.json` (devDeps) | Added `@cloudflare/workers-types` |

## Data model (City → Movie → Theatre → Show → Seat Category → Price)

```
cities (id, name, slug, state, district, lat, lng, is_active, ...)
  └── theatres (id, name, slug, address, region_id, ...)
        └── shows (id, movie_id, theatre_id, starts_at, screen, language, format, status, ...)
              └── show_prices (id, show_id, category, price_paise, total_paise, ...)
              └── movies (id, title, slug, ...)  ← referenced by shows.movie_id
```

Unique constraints:
- `cities.name` unique, `cities.slug` unique
- `movies.title` unique (per `extra.sql`) — remakes with the same title are distinct rows by `id`; stable provider `movie_id` is used when available
- `theatres.name` unique (per `extra.sql`)
- `shows(theatre_id, screen, starts_at)` unique — same screen/time can't double-book

## Data rules

- No scraping of BookMyShow, District, or any other site.
- No CAPTCHA bypass, no rate-limit evasion.
- Feed fields: `city, theatre, movie, starts_at, language, format, screen, category, price, booking_url?`, plus optional `movie_id, theatre_id, show_id` for stable ID handling.
- Times are India time, `YYYY-MM-DD HH:MM:SS`.
- Feed is treated as **changes only, not a full snapshot** unless confirmed. Missing records are never treated as cancelled.
- Batches of 200. One batch is not a snapshot.
- Failed, empty, partial, or invalid fetches **never delete or hide existing data**.

## Security

- `INGESTION_API_KEY` required on `save.php`-equivalent (`/api/v1/ingest`). Provided via GitHub Secret, never in code or logs.
- Prepared statements for all DB writes.
- `save.php`-equivalent requires `Authorization: Bearer <key>`.
- Config (`INGESTION_API_KEY`) lives in GitHub Secrets / Wrangler secrets, not in the repo.
- No passwords or API keys in source.

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure GitHub Secrets (for scheduled ingestion)

In your repository settings → Secrets and variables → Actions, add:

| Secret | Description |
|--------|-------------|
| `FEED_URL` | HTTPS URL of your authorised JSON feed |
| `INGESTION_API_KEY` | Bearer token for the ingest API (generate a strong random string) |
| `API_BASE_URL` | (optional) Base URL of your deployed API, default `http://localhost:8787` |
| `FEED_SOURCE` | (optional) Source label, default `scheduled-feed` |

For local development, create a `.env` file (not committed):

```
INGESTION_API_KEY=your-random-key-here
FEED_URL=https://your-feed.example.com/feed.json
API_BASE_URL=http://localhost:8787
```

### 3. Run locally

Terminal 1 — API server:
```bash
npm run dev:api
```
Verifies at `http://localhost:8787/api/v1/health`.

Terminal 2 — Frontend:
```bash
npm run dev
```

Terminal 3 — Test ingestion with fake data:
```bash
INGESTION_API_KEY=your-random-key-here API_BASE_URL=http://localhost:8787 npx tsx scripts/ingest.ts
```
(The fetcher reads `FEED_URL`; without it, it logs a fetch failure and exits without modifying data.)

### 4. Apply database migrations

D1 migrations are applied via Wrangler after creating a D1 database and binding it in `wrangler.toml`:

```bash
# Create D1 database (free tier)
npx wrangler d1 create showscout

# Add the [[d1_databases]] binding to wranglertoml with the returned database_id

# Apply migrations
npx wrangler d1 migrations apply showscout --file=packages/db/migrations/001_create_cities.sql
npx wrangler d1 migrations apply showscout --file=packages/db/migrations/002_add_screen_to_shows.sql
npx wrangler d1 migrations apply showscout --file=packages/db/extra.sql
```

### 5. Deploy

Frontend: `npm run build` → deploy `dist` to Cloudflare Pages.
API: `npx wrangler deploy` after configuring D1 bindings and secrets:
```bash
npx wrangler secret put INGESTION_API_KEY
```

## Testing

Run all tests:
```bash
npm run test
```

Typecheck:
```bash
npm run typecheck
```

### What is tested

- Ingest API rejects missing/invalid bearer token (401)
- Ingest API accepts a valid feed batch and returns accepted/skipped counts
- Ingest API skips bad rows (empty theatre, invalid time) without failing the batch — other rows still ingest
- Ingest API rejects malformed feed body (400)
- Catalog lists cities
- Catalog returns empty data for unknown movie
- Existing API tests (health, compare, operator auth, validation, not-found)

### What is NOT tested / unfinished

- **Cancellation handling**: Not implemented. The feed format for cancelled/moved/removed shows is unknown. Per the data rules, this step is left unfinished until the feed's cancellation reporting is confirmed. No missing record is treated as cancelled.
- **D1 persistence in tests**: Tests use a mock D1; real D1 integration is untested.
- **Frontend tests**: React components are not unit-tested.
- **End-to-end scheduled run**: GitHub Actions workflow is untested against a live feed.
- **Duplicate movie remakes**: Same-title movies are distinct rows by `id`, using stable `movie_id` when provided. Uniqueness by `(city, title)` is enforced via `extra.sql`, but cross-city same-title handling is untested.
- **Seat availability**: `show_prices` stores category/price; `seat_availability` table exists in schema but is not populated by the ingest path.

## Feed format example

```json
{
  "city": "Kochi",
  "source": "authorised-feed-v1",
  "items": [
    {
      "city": "Kochi",
      "theatre": "PVR Lulu Mall",
      "movie": "Rekhachithram",
      "movie_id": "mov-rekhachithram",
      "theatre_id": "thr-pvr-lulu",
      "show_id": "show-pvr-screen1-20261201183000",
      "starts_at": "2026-12-01 18:30:00",
      "language": "Malayalam",
      "format": "4K RGB Laser",
      "screen": "Screen 1",
      "category": "Standard",
      "price": 220,
      "booking_url": "https://example.com/book"
    }
  ]
}
```

## What still needs your input

1. **Feed URL and format**: Share your authorised feed URL so `FEED_URL` can be configured and the fetcher adapted if field names differ.
2. **Cancellation reporting**: How does your feed indicate cancelled, moved, or removed shows? Is it a full snapshot or delta-only? This determines whether missing records should be marked cancelled.
3. **Hosting provider**: You indicated "[provider name, or 'not chosen yet']" — Cloudflare Pages + Workers + D1 is the free option integrated in this repo. Confirm or choose a different provider.
4. **Deploy decision**: I have not deployed, pushed, or touched any live database. Let me know when to proceed.
