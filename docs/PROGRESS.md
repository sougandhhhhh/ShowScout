# Delivery progress

## Production status (`showscoutindia.vercel.app`)

- [x] Shared Zod contracts (`packages/shared`) including `now_showing`, `advance_booking`, `upcoming`, and `ended` states.
- [x] Compare API rejects unknown movies, applies date/language/format/max-price filters, and returns value scores.
- [x] Provider adapters for BookMyShow (`kerala-live-snapshot.json` / `node:sqlite`), District by Zomato (`district-snapshot.json`), TMDB, OpenStreetMap Overpass, and GeoNames + Nominatim location intelligence.
- [x] Live `/api/kerala/*` endpoints (`districts`, `movies`, `theatres`, `showtimes`, `today`, `tomorrow`, `health`) and `/api/v1/locations/*` endpoints (`search`, `theatres/nearby`, `/:locationId/{nearby,theatres,showtimes}`).
- [x] Route-level SPA pages (`/`, `/kerala`, `/movies`, `/movies/:slug`, `/theatres`, `/theatres/:slug`, `/cities/:slug`, `/showtimes`, `/formats`, `/formats/:slug`, `/data-transparency`, `/about`, `/privacy`, `/terms`, `/admin`) with live API wiring and loading skeletons.
- [x] Build-time SEO page generator (`scripts/generate-seo-pages.mjs`) with automatic snapshot fallback so static HTML routes always include real catalogue links.
- [ ] Persistent serverless storage for operator sessions, claims, and rate-limit counters (currently in-memory per serverless isolate on Vercel; D1/Postgres persistence remains staged).

## Phase 0 — Foundation

- [x] Vite React public web experience
- [x] Workspace packages for shared contracts, scoring, and providers
- [x] Strict TypeScript configuration (`npm run typecheck`)
- [x] Deterministic demo fallback dataset and seed command
- [x] Hono API with health, movies, theatres, compare, formats, locations, and Kerala endpoints
- [x] CI, PWA, contrast checks (`npm run contrast`), and Vercel deployment (`vercel.json`)

## Phase 1 — Core data and API

- [x] Shared Zod schemas and value scoring/sort engine
- [x] All 14 Kerala districts supported with BookMyShow + District by Zomato snapshot/SQLite persistence
- [x] GeoNames 6,398-location Kerala registry + Nominatim refinement + Haversine nearby theatre search
- [x] Operator signup/login/session boundary (PBKDF2) and CSV import validation boundary
- [ ] Persistent D1/Postgres migration for serverless operator sessions, alerts, and rate-limit buckets

## Phase 2 — Public web & SEO

- [x] Home, Kerala Live Dashboard, Movies, Theatres, Compare, Map, and Show detail pages
- [x] Separate Picture (`Format`) and Sound (`Sound`) columns and guides
- [x] Advance Booking detection for unreleased films with open showtimes
- [x] Source/freshness transparency UI (`/data-transparency`)
- [x] Theme toggle (`#F3F6F5` light / `#101B1C` dark), responsive mobile layout, and keyboard search
