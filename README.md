# ShowScout

ShowScout is a Kerala-first cinema comparison experience: one movie, every nearby theatre, every price.

## Run locally

```bash
npm install
npm run dev
```

Then open the local Vite URL shown in the terminal. A production build can be created with `npm run build` and previewed with `npm run preview`.

In a second terminal, run `npm run dev:api` to start the Hono API on port 8787. Verify it with `http://localhost:8787/api/v1/health`. Use `npm run seed` to print a deterministic Kochi demo-data summary.

## What is working in this first release

- Premium, responsive homepage and comparison experience for Kochi.
- Movie rail with active movie selection.
- Search by theatre or area.
- Date, language, format, availability and verified-data filter controls.
- Best value, lowest price, nearest and earliest sorting controls.
- Cards, table-style control and interactive map-style view.
- Theatre cards with distance, ETA, ratings, formats, seat state, source and freshness.
- Show detail drawer with seat categories, screen/audio metadata and outbound booking disclosure.
- Theme toggle, favourite state, toasts, responsive mobile layout and demo-data transparency badge.

The current UI intentionally uses clearly labelled demo data. Live provider adapters, operator portal, authenticated API, persistent storage and real outbound booking integrations are the next product phase.

See [docs/PROGRESS.md](docs/PROGRESS.md) for the complete implemented/deferred checklist and [docs/API.md](docs/API.md) for the public API surface.

## Architecture and deployment

The Vite React frontend uses shared Zod contracts from `packages/shared`, demo/provider adapters from `packages/providers`, and scoring from `packages/scoring`. The Hono API is exported for both the Node development server (`apps/api/src/dev.ts`) and Cloudflare Workers (`apps/api/src/worker.ts`).

Live URL: [showscoutindia.vercel.app](https://showscoutindia.vercel.app). The SEO build reads `VITE_SITE_URL` as the canonical site origin, defaulting to the production URL above.

| Variable | Purpose |
| --- | --- |
| `VITE_API_BASE_URL` | Browser API base URL |
| `VITE_SITE_URL` | Public canonical origin used for metadata, robots and sitemap generation |
| `SHOWSCOUT_DATA_API_URL` | Optional absolute API origin used during build to render current movie catalogue links; only non-demo API records are included |
| `VITE_GOOGLE_SITE_VERIFICATION` | Optional Google Search Console HTML-tag verification value; set it in Vercel and redeploy after verification setup |
| `ALLOWED_ORIGINS` | Comma-separated API CORS allowlist |
| `TMDB_API_KEY` | Optional TMDB bearer credential |

Run `npm run build` for the frontend and `npm run build:api` for the API. The frontend build generates crawlable route HTML, `robots.txt`, `sitemap.xml` and a custom 404 page. Deploy `dist` to a static host and deploy the API with `wrangler deploy` after configuring the CORS allowlist and D1 bindings.

## Google Search Console

Add `https://showscoutindia.vercel.app/` as a URL-prefix property in Google Search Console. Copy its HTML-tag verification value into the Vercel environment variable `VITE_GOOGLE_SITE_VERIFICATION` and redeploy. Then submit `https://showscoutindia.vercel.app/sitemap.xml` and request indexing for the main public pages.

## Kerala movie comparison platform

A separate, self-contained application lives in [`kerala-movie-comparison/`](kerala-movie-comparison/README.md). It compares BookMyShow and District by Zomato listings across all 14 Kerala districts, with an Express + SQLite backend, a node-cron scheduler, Crawlee/Playwright/Cheerio connectors, a matching and comparison engine, CSV/XLSX exports and an eight-page React dashboard (fictional demo data by default). It has its own `backend/` and `frontend/` packages and shares no dependencies with the ShowScout app above.
