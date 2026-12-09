# ShowScout

ShowScout is a Kerala-first cinema comparison platform covering all 14 districts of Kerala: one movie, every nearby theatre, every price.

Live URL: [showscoutindia.vercel.app](https://showscoutindia.vercel.app)

## Run locally

```bash
npm install
npm run dev
```

In a second terminal, start the Hono API on port `8787`:

```bash
npm run dev:api
```

Verify the API at `http://localhost:8787/api/v1/health` and `http://localhost:8787/api/kerala/health`. Use `npm run seed` to print a deterministic Kochi demo-data summary.

## Implemented capabilities

- **All 14 Kerala districts** with BookMyShow and District by Zomato showtime, theatre, format, sound, and pricing comparison (`/kerala`, `/cities/:slug`, `/movies`, `/theatres`, `/showtimes`).
- **Advance Booking vs Now Showing**: Unreleased movies with open showtimes are labelled **Advance Booking** (`Releases DD-MM-YY`) instead of Now Showing.
- **Kerala location intelligence**: GeoNames-backed 6,398-place registry + OpenStreetMap Nominatim lookup, accent/alias matching, district disambiguation (e.g. `Pala -> Pala, Kottayam`), and verified-coordinate nearby theatre discovery across district borders with Haversine distance sorting and radius expansion (`5 -> 15 -> 30 -> 50 km`).
- **Format & sound taxonomy**: Separate picture (`IMAX`, `Dolby Vision`, `EPIQ`, `4DX`, `4K RGB Laser`, `Laser 3D`, `2K Digital`) and sound (`Dolby Atmos`, `DTS:X`, `Auro 11.1`, `Dolby 7.1`, `Dolby 5.1`) guides and filters.
- **Data transparency & freshness**: Every listing attributes its source (`BookMyShow`, `District by Zomato`, `OpenStreetMap`, `TMDB`, or `Demo`) and last-updated timestamp (`/data-transparency`).

See [docs/PROGRESS.md](docs/PROGRESS.md) for implementation status and [docs/API.md](docs/API.md) for the API reference.

## Architecture and deployment

- **Frontend**: React 19 + Vite SPA (`src/main.jsx`, `src/components/`) using shared Zod contracts (`packages/shared`), provider adapters (`packages/providers`), and value scoring (`packages/scoring`).
- **API**: Hono (`apps/api/src/index.ts`) bundled to `server/api-app.js` via `npm run build:api:function` and exposed on Vercel via `api/v1/[...route].ts`, `api/v1/catalog/[...route].ts`, and `api/kerala/[...route].ts` (`vercel.json` rewrites `/api/v1/*` and `/api/kerala/*`). A Cloudflare Workers entry also exists at `apps/api/src/worker.ts` (`wrangler.toml`).
- **Data snapshots**: In Node environments with `kerala-movie-comparison/data/database/kerala-movies.sqlite`, `/api/kerala/*` queries live SQLite directly via `node:sqlite`. On stateless Vercel serverless functions, it serves bundled snapshots (`packages/providers/src/data/kerala-live-snapshot.json` and `district-snapshot.json`, refreshed via `npm run snapshot:kerala`).
- **SEO build**: `npm run build` runs `vite build` followed by `scripts/generate-seo-pages.mjs` (using live API data with automatic snapshot fallback) to generate crawlable HTML, `robots.txt`, and `sitemap.xml` in `dist/`.

| Variable | Purpose |
| --- | --- |
| `VITE_API_BASE_URL` | Browser API base URL (defaults to `/api/v1`) |
| `VITE_SITE_URL` | Public canonical origin used for metadata, `robots.txt`, and `sitemap.xml` |
| `SHOWSCOUT_DATA_API_URL` | Optional API origin used during `npm run build` for SEO generation |
| `VITE_GOOGLE_SITE_VERIFICATION` | Optional Google Search Console verification meta tag value |
| `ALLOWED_ORIGINS` | Comma-separated API CORS allowlist |
| `TMDB_API_KEY` | Optional TMDB credential for poster, rating, and trailer enrichment |
| `LOCATION_SEARCH_RADII_KM` | Optional comma-separated nearby search radius steps in km (default `5,15,30,50`) |
| `ADMIN_SECRET` | Admin secret for protected operator verification and BMS monitor endpoints |

## Kerala scraper & comparison suite

The live data collectors live in [`kerala-movie-comparison/`](kerala-movie-comparison/README.md):
- `kerala-movie-comparison/bms_scraper/`: Python 14-district BookMyShow collector and IST scheduler.
- `kerala-movie-comparison/backend/`: Node + Express + SQLite District by Zomato collector and comparison API.
