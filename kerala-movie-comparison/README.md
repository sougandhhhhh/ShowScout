# Kerala Movie Data Comparison Platform

Compares movie listings, theatres, showtimes and ticket prices between **BookMyShow** and **District by Zomato** across all 14 districts of Kerala, and presents the result in a dark, responsive React dashboard.

> **Current source status.** District: collected live from its public, server-rendered cinema pages (allowed by its `robots.txt`); a full Kerala run yields a few hundred showtimes with prices, formats and seat counts. BookMyShow: answers automated requests with an HTTP 403 bot challenge, so the collector records that and stops — BookMyShow rows come in through the manual import (`/sources` page). DEMO fixtures in `data/feeds/` remain available and are labelled `DEMO DATA` everywhere. Nothing is ever invented: unavailable values are stored as `NULL` and shown as “—”.

---

## Contents

- [Stack](#stack)
- [Quick start](#quick-start)
- [Project structure](#project-structure)
- [How the data pipeline works](#how-the-data-pipeline-works)
- [Data model](#data-model)
- [Matching engine](#matching-engine)
- [Comparison engine](#comparison-engine)
- [Live collection: District](#live-collection-district)
- [Manual import for BookMyShow](#manual-import-for-bookmyshow)
- [Connecting authorized sources](#connecting-authorized-sources)
- [Scheduling](#scheduling)
- [API reference](#api-reference)
- [Exports](#exports)
- [Security](#security)
- [Tests](#tests)
- [Production deployment](#production-deployment)
- [Limitations and what needs authorized access](#limitations-and-what-needs-authorized-access)

---

## Stack

| Layer | Technology |
| --- | --- |
| Backend | Node.js 20+, Express 4, JavaScript ES modules |
| Collection | Crawlee, Playwright, Cheerio, native `fetch` |
| Database | SQLite via `better-sqlite3` (WAL, foreign keys, transactions) |
| Scheduling | `node-cron`, timezone `Asia/Kolkata` |
| Validation | Zod (shared schemas in `shared/schemas`) |
| Exports | CSV (built-in) and XLSX (`exceljs`) |
| Frontend | React 19, Vite 6, Tailwind CSS 4, Recharts, Lucide, React Router |

---

## Quick start

Requirements: Node.js 20 or newer (tested on Node 24), npm 10+.

### 1. Backend

```bash
cd kerala-movie-comparison/backend
npm install
cp .env.example .env          # optional: defaults work out of the box
npm run migrate               # create the SQLite schema + Kerala geography
npm run seed                  # ingest the fictional demo fixtures
npm run dev                   # API on http://127.0.0.1:4000
```

The API prints the bound URL. Health check: <http://127.0.0.1:4000/api/health>.

On first boot the server also auto-seeds demo data when the `showtimes` table is empty (`AUTO_SEED_DEMO=true`), so `npm run dev` alone is enough.

To collect real District showtimes instead:

```bash
npm run reset -- --yes            # clear demo rows (keeps geography + settings)
npm run collect -- --platform district
```

`backend/.env` in this workspace is already set to `DATA_MODE=live`, `DISTRICT_METHOD=live`, `AUTO_SEED_DEMO=false`, `BMS_METHOD=live` (which reports the BookMyShow block instead of inventing rows).

### 2. Frontend

In a second terminal:

```bash
cd kerala-movie-comparison/frontend
npm install
npm run dev                   # dashboard on http://127.0.0.1:8080
```

Open <http://127.0.0.1:8080>. Vite proxies `/api` to `http://127.0.0.1:4000`, so no CORS setup is needed in development.

> **Why port 8080?** On this Windows machine ports 5173–5181 fall inside an OS port exclusion (`EACCES`). The Vite config defaults to 8080; override with `VITE_DEV_PORT`. Likewise the API uses `KERALA_API_PORT` (default 4000) because a shell-wide `PORT` is often set by other tools.

### 3. Production build

```bash
cd kerala-movie-comparison/frontend
npm run build                 # static output in frontend/dist
```

---

## Project structure

```
kerala-movie-comparison/
├── backend/
│   ├── src/
│   │   ├── config/            # env config + kerala.json (14 districts, 57 cities)
│   │   ├── connectors/
│   │   │   ├── base.js        # adapter contract: retrieve → validate → normalize
│   │   │   ├── bms/           # BookMyShow config, validate, normalize, connector
│   │   │   └── district/      # District config, validate, normalize, connector
│   │   ├── crawlers/          # districtLive (live District), bmsLive (probe), robots,
│   │   │                      #   demo fixtures, JSON feed, Cheerio, Playwright, Crawlee
│   │   ├── cli/               # collect.js (manual run), reset.js (clear demo data)
│   │   ├── database/          # schema.sql, connection, migrate, seed, backup
│   │   ├── models/            # geography resolution + show normalization
│   │   ├── services/          # settings, matching, ingestion, collection, aliases, import
│   │   ├── comparison/        # theatres, movies, showtimes, prices, differences
│   │   ├── scheduler/         # node-cron schedule, pause/resume, interval control
│   │   ├── routes/            # REST endpoints
│   │   ├── middleware/        # errors, admin auth, rate limit, request logging
│   │   ├── exports/           # dataset builders + CSV/XLSX serializers
│   │   ├── lib/               # logger, normalization, HTTP retry/timeout
│   │   └── server.js
│   └── tests/                 # 67 node:test cases
├── frontend/
│   └── src/{pages,components,layouts,hooks,services,styles}
├── shared/schemas/            # Zod contracts shared by the pipeline
├── data/
│   ├── feeds/                 # fictional demo fixtures (DEMO DATA)
│   ├── database/              # SQLite database (git-ignored)
│   └── backups/               # database backups (git-ignored)
└── README.md
```

---

## How the data pipeline works

```
connector.retrieveRaw()      demo fixture | authorized JSON feed | Cheerio HTML |
        │                    Playwright render | Crawlee crawl
        ▼
validate (Zod)               per-row validation; bad rows become collection_errors
        ▼
normalize                    geography resolution, name cleanup, time/format/language
        ▼
match                        movie/theatre aliases + fuzzy score
        ▼
ingest (transaction)         upsert showtimes, append price_history, never delete history
        ▼
collection_runs              counts, status, snapshot hash, duration, errors
```

- A **failed retrieval** aborts only that platform's run and is recorded as `failed`.
- Partial rows produce a `partial` run, never `success`.
- The same snapshot hash for a platform is ingested **once**; later runs are logged as `duplicate` and write no new history.
- Overlapping runs are prevented in-process per platform and for the whole cycle.

---

## Data model

| Table | Purpose |
| --- | --- |
| `platforms` | `bms`, `district` (adapter/method tracked) |
| `districts` | 14 Kerala districts, seeded from `config/kerala.json` |
| `cities` | city ↔ district mapping (city and district always stored separately) |
| `movies` | canonical movie (normalized name + language) |
| `movie_aliases` | platform listing → canonical movie, with confidence/manual flag |
| `theatres` | canonical theatre (normalized name + city) |
| `theatre_aliases` | platform listing → canonical theatre, confidence, suggestions |
| `showtimes` | one row per platform/movie/theatre/date/time/language/format slot |
| `price_history` | append-only price observations per showtime per run |
| `collection_runs` | per-platform run status, counts, timings, snapshot hash |
| `collection_errors` | row-level retrieval/validation/ingestion errors |
| `settings` | runtime settings (interval, pause, thresholds, connector methods) |

Key rules:

- Showtime natural key: `(platform, theatre, movie, date, time, language, format)` — a new collection updates price/availability in place instead of duplicating rows.
- Historical showtime rows are never deleted. A show that disappears from the feed is simply not refreshed (`last_seen_at` stops advancing).
- Prices are appended to `price_history` only when the value changes.

Schema is plain SQL with integer surrogate keys and ISO timestamps, so a later PostgreSQL migration is mechanical.

---

## Matching engine

`backend/src/services/matching.js` resolves each platform listing to a canonical record:

1. **External id** (when the authorized feed supplies one) — authoritative within a platform.
2. **Exact normalized name** — normalize case, punctuation, diacritics, `&` → `and`, generic words (`cinemas`, `theatre`, `multiplex`, …) removed for scoring.
3. **Fuzzy match** — 60% token Jaccard + 40% normalized Levenshtein:
   - `score >= MATCH_AUTO_MERGE_THRESHOLD` (default **0.92**) → merge.
   - `MATCH_SUGGESTION_THRESHOLD` (0.55) … auto threshold → **suggestion only**. The listing stays on its own canonical record until a human confirms it in **Settings → Alias management**.
   - below the suggestion threshold → separate record (platform-only).
4. Theatres only match **inside the same city**; movies only within the **same language**.

Manual confirmation (`POST /api/aliases/confirm`) re-points that theatre's/movie's showtimes to the target and removes a now-empty duplicate canonical row. Nothing is merged automatically below the threshold.

---

## Comparison engine

| Endpoint | Logic |
| --- | --- |
| `/api/theatres/comparison` | canonical theatres grouped by platform presence, match confidence, pending suggestions |
| `/api/movies` | movies with per-platform theatre/showtime counts and city coverage |
| `/api/showtimes/comparison` | FULL OUTER JOIN of BMS and District slots on movie+theatre+date+time+language+format |
| `/api/prices/comparison` | matched slots with absolute/percentage difference, cheapest platform, city and movie aggregates, comparability warning |
| `/api/platform-differences` | BMS-only / District-only theatres, movies, showtime counts, plus "same theatre, different showtimes" groups |

A slot is comparable only when **format and language also match** — 2D vs 3D or Malayalam vs Hindi is never treated as the same ticket. Price comparisons always carry a warning that listed prices may exclude convenience fees, taxes and different seat categories.

---

## Connecting authorized sources

Each platform has an independent connector. Select its retrieval method via environment variables **or** the Settings page (`PUT /api/settings` with `connectorBmsMethod` / `connectorDistrictMethod`).

| Method | Requirement |
| --- | --- |
| `live` | reads the provider's public pages (`district` supported; `bms` reports the bot challenge) |
| `demo` | local fictional fixtures |
| `json` | `BMS_FEED_URL` (or `BMS_FEED_FILE`) with an authorized JSON export |
| `html` | `BMS_HTML_URL` **and** `BMS_HTML_SELECTOR` (Cheerio) |
| `browser` | `BMS_BROWSER_URL`, `BMS_HTML_SELECTOR`, optional `BMS_BROWSER_WAIT_SELECTOR` (Playwright) |
| `crawlee` | `BMS_CRAWL_URLS` (comma separated) + selector |

The same variables exist with the `DISTRICT_` prefix.

**Never guess endpoints or selectors.** The code refuses to run an `html`/`browser` method without an explicit selector, and no URL is hardcoded. Only use sources you are authorized to access; the connectors send a descriptive user agent and respect the configured rate limit (`*_RATE_LIMIT_MS`), request timeout and retry budget. There is no CAPTCHA solving, stealth patching, authentication bypass or rate-limit evasion.

## Live collection: District

District publishes its city, cinema and session data as server-rendered HTML with a `__NEXT_DATA__` JSON payload. `robots.txt` allows those paths for `*` (it disallows query strings and checkout/profile paths, which this collector never requests). The connector (`backend/src/crawlers/districtLive.js`) works like this:

1. For each Kerala city (`kochi`, `trivandrum`, `kozhikode`, `thrissur`, `kannur`, `kollam`, `alappuzha`, `malappuram`), read `/movies/cinemas-in-<city>` and collect the listed cinema ids.
2. Resolve each cinema's public slug from District's cinema sitemap (`cdn.district.in/sitemap/sitemap-cinema-detail-pages.xml`).
3. Read one cinema page per cinema and convert `arrangedSessions` into rows: movie, language, screen format, date, show time (IST), the lowest published seat-class price, and `available/total` seats.

Each request goes through `loadRobots()` (cached one hour) and `RateLimiter` (`DISTRICT_LIVE_DELAY_MS`, default 1200 ms), sends one honest user agent, and never retries a block. Sessions outside `DISTRICT_DATE_WINDOW_DAYS` are dropped. The run is recorded in `collection_runs` like any other snapshot, with duplicate-snapshot detection, price history and partial-failure isolation intact.

```bash
cd backend
npm run collect -- --platform district            # all configured cities, live
npm run collect -- --platform district --cities kochi --max-cinemas 3 --delay 800
npm run collect -- --platform bms                 # reports the challenge, writes no rows
```

Flags overlay the environment for that run only: `--cities`, `--max-cinemas`, `--days`, `--delay`, `--method`.

Coverage note: District only publishes hubs for those eight Kerala cities. The other six districts stay mapped and selectable; their cinema data needs another source.

To switch from demo fixtures to live data:

```bash
npm run reset -- --yes        # clears demo showtimes/theatres/runs, keeps geography + settings
# backend/.env: DATA_MODE=live, AUTO_SEED_DEMO=false, DISTRICT_METHOD=live
npm run collect -- --platform district
```

## Manual import for BookMyShow

BookMyShow returns HTTP 403 with a bot challenge to non-browser clients. The collector reports that (`GET /api/sources`, collection history) and stops; it does not solve the challenge, rotate proxies, impersonate a browser or drive a signed-in session. For those figures, the **Sources & import** page accepts rows an operator copies from a normal browsing session.

CSV columns (`movie, language, theatre, city, district, date, time, price, format, availability, url`):

```csv
movie,language,theatre,city,district,date,time,price,format,availability,url
AOT,Malayalam,PVR Lulu Mall,Kochi,Ernakulam,05/12/2026,6:30 PM,₹210,2D,96/120,
```

Dates accept `YYYY-MM-DD` or `DD/MM/YYYY`, times `18:30` or `6:30 PM`, prices `210` or `₹210`; district is inferred from the city when omitted. JSON uses the same feed contract as below, or a flat array of rows. `POST /api/import/preview` validates and reports every rejected row without writing; `POST /api/import/commit` ingests through the normal pipeline and records a run with `note = "Manual CSV import"` so the provenance stays visible in the history.

### JSON feed contract

```json
{
  "platform": "bms",
  "source": "authorized-feed-v1",
  "collectedAt": "2026-12-02T09:00:00+05:30",
  "items": [
    {
      "movie": "Movie name",
      "movieId": "provider-movie-id",
      "theatre": "Theatre name",
      "theatreId": "provider-theatre-id",
      "city": "Kochi",
      "district": "Ernakulam",
      "language": "Malayalam",
      "format": "2D",
      "date": "2026-12-02",
      "showtimes": [
        { "time": "18:30", "price": 220, "availability": "Available", "bookingUrl": "https://…" }
      ]
    }
  ]
}
```

A flat one-row-per-show shape (`"time"`/`"price"` on the item) is accepted too, so an existing authorized export usually needs no transformation. Extra field names are mapped per connector (`config.js` → `fieldAliases`). The demo fixtures additionally accept `dates: ["TODAY", "TODAY+1"]`, expanded at read time so demo showtimes are always current.

### HTML DOM contract

Static or rendered pages must expose documented rows and fields, for example:

```html
<li class="show-row">
  <span data-field="movie">Movie</span>
  <span data-field="theatre">Theatre</span>
  <span data-field="city">Kochi</span>
  <span data-field="district">Ernakulam</span>
  <span data-field="language">Malayalam</span>
  <span data-field="format">2D</span>
  <span data-field="date">2026-12-02</span>
  <span data-field="time">18:30</span>
  <span data-field="price">₹220</span>
  <a data-field="bookingUrl" href="https://…">Book</a>
</li>
```

`BMS_HTML_SELECTOR` is the row selector (e.g. `.show-row`).

### Playwright / Crawlee install

Both are optional dependencies: the API runs without browser binaries in demo/json mode.

```bash
cd backend
npm install playwright crawlee
npx playwright install chromium
```

Without them, selecting `browser`/`crawlee` fails visibly in the collection history with an install hint — it never falls back to fabricated data.

---

## Scheduling

- Cron expression: `0 */2 * * *`, timezone `Asia/Kolkata` (default).
- Interval is configurable 1–24 hours (`PUT /api/settings` or the Settings page); changing it rewrites the cron expression.
- Pause / resume: `POST /api/collection/pause` and `/resume`, or the Settings/History pages. Paused state persists in the database.
- Manual trigger: `POST /api/collection/run` (optionally `{ "platform": "bms" }`).
- Overlap prevention: per-platform and whole-cycle locks; a second trigger returns a `skipped` result.
- Retries: outbound retrieval retries with exponential backoff and jitter for retryable statuses (408/425/429/5xx) and network errors.
- Abandoned runs (`running` older than `COLLECTION_STALE_MINUTES`) are marked `failed` on startup.
- Both platforms run sequentially, each isolated: one failing never blocks the other.

---

## API reference

All endpoints are under `/api`. List endpoints accept `page`, `pageSize` (≤ 200), `sort`, `order`, `search`, `district`, `city`, `platform`, `language`, `date` (`upcoming` | `today` | `YYYY-MM-DD` | `all`), `movie`, `theatre` and dataset-specific status filters.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | health, data mode, scheduler state |
| GET | `/api/meta` | districts/cities, languages, formats, datasets, data notice |
| GET | `/api/dashboard/summary` | totals, splits, coverage charts, last updates, recent runs |
| GET | `/api/movies` | movie comparison |
| GET | `/api/theatres` | theatre table |
| GET | `/api/theatres/comparison` | theatre table + totals + city coverage |
| GET | `/api/showtimes` | raw captured showtimes |
| GET | `/api/showtimes/comparison` | paired slots + status counts |
| GET | `/api/showtimes/mismatches` | same theatre/movie/date with no identical time |
| GET | `/api/prices/comparison` | pair prices, summary, by city, by movie |
| GET | `/api/platform-differences` | exclusive theatres/movies/showtimes |
| GET | `/api/collection/history` | runs with errors, status counts, scheduler |
| GET | `/api/collection/status` | scheduler + last cycle |
| POST | `/api/collection/run` | manual run (**admin**) |
| POST | `/api/collection/pause` | pause schedule (**admin**) |
| POST | `/api/collection/resume` | resume schedule (**admin**) |
| GET | `/api/sources` | per-platform availability probe, robots summary, last run, import template |
| POST | `/api/import/preview` | validate CSV/JSON rows and report rejections without writing (**admin**) |
| POST | `/api/import/commit` | ingest validated rows as a manual run (**admin**) |
| GET | `/api/settings` | settings, connector state, geography (**no secrets**) |
| PUT | `/api/settings` | interval, pause, thresholds, connector methods (**admin**) |
| POST | `/api/settings/cities` | add a city mapping (**admin**) |
| GET | `/api/aliases` | theatre/movie aliases (`kind`, `pending`) |
| GET | `/api/aliases/candidates` | canonical records for manual linking |
| POST | `/api/aliases` | link a platform name to a canonical record (**admin**) |
| POST | `/api/aliases/confirm` | confirm merge or keep separate (**admin**) |
| DELETE | `/api/aliases/:id` | delete an alias (**admin**) |
| GET | `/api/export/:dataset` | `movies`, `theatres`, `showtimes`, `showtime-comparison`, `prices`, `differences`, `history`; `format=csv\|xlsx` |

Errors use a consistent body: `{ "error": "validation_error", "message": "...", "details": [...] }`.

---

## Exports

Every data page has **CSV** and **Excel** buttons. The export URL reuses the current filters, so what you download matches what you see. CSV is UTF-8 with BOM (Malayalam text opens correctly in Excel); XLSX is generated with a frozen, filterable header row.

---

## Security

- `ADMIN_API_KEY` protects all writes (collection controls, settings, alias confirmation). Without it, admin calls are accepted **only from loopback in non-production**, and `/api/settings` reports that state.
- The admin key can be entered in Settings (stored in `sessionStorage` only) and is sent as `X-Admin-Key`.
- CORS allowlist via `ALLOWED_ORIGINS`; request body limit 1 MB; per-IP rate limit (300 req/min default).
- All SQL values are bound parameters; `ORDER BY` is whitelisted. No SQL string interpolation of user input.
- URLs are validated to `http(s)` only before fetching; booking links are rendered with `rel="noreferrer nofollow"`.
- Feed/API credentials stay server-side in `backend/.env` and are never serialized to the frontend (settings only expose *whether* a source is configured).
- The rate limiter is in-memory (single-process); put a shared limiter in front for multi-instance deployments.

---

## Tests

```bash
cd backend
npm test
```

67 tests cover: feed validation, movie/theatre normalization and fuzzy scoring, alias auto-merge vs suggestion behaviour, city-scoped theatre matching, language-separated movies, ingestion counters, duplicate-row collapsing, price history, invalid Kerala locations, showtime pairing (including format/language non-equivalence), price math, mismatch groups, platform differences, dashboard summary, snapshot dedupe, independent platform failure handling, stale-run recovery, cron/next-run math, pause/resume/interval, API responses (pagination, validation, exports, 404, admin trigger), District page parsing (cinema listing, session payload, IST times, lowest seat-class price, date window), robots.txt matching, BookMyShow challenge detection, CSV reading, import normalization (local dates, rupee prices, 12-hour times) and import ingestion with provenance.

Frontend build check: `cd frontend && npm run build`.

---

## Production deployment

1. **Environment**: create `backend/.env` from `.env.example`; set at minimum
   `NODE_ENV=production`, `ADMIN_API_KEY=<strong random value>`, `ALLOWED_ORIGINS=https://your-dashboard.example`, `DATA_MODE=live`, and the authorized connector variables.
2. **Database**: point `DB_PATH` at persistent storage (the SQLite file plus its `-wal`/`-shm` siblings). Run `npm run migrate` once, then start the API.
3. **Backups**: `npm run backup` (online backup API, keeps `DB_BACKUP_RETENTION` newest files). Schedule it with cron/systemd timer; enable `DB_BACKUP_ON_START=true` to also back up on graceful shutdown.
4. **Process**: run `node src/server.js` under systemd/PM2 with restart-on-failure. The scheduler lives in-process, so run exactly **one** instance unless you move scheduling out.
5. **Frontend**: `npm run build`, serve `frontend/dist` from any static host with SPA fallback (`/index.html`), and proxy `/api` to the backend (or set `VITE_API_BASE_URL` at build time).
6. **TLS**: terminate HTTPS at the proxy and forward `X-Forwarded-*`; keep the API on loopback where possible.

---

## Limitations and what needs authorized access

Honest status of the delivered system:

**Works today**

- Complete Express/SQLite backend, comparison engine, scheduler, exports and 9-page dashboard.
- District live collection: 8 Kerala cities, every listed cinema, sessions with prices, formats and seat counts.
- BookMyShow connector interface, manual CSV/JSON import, ingestion, matching (auto + manual confirmation), price history, deduplication, per-platform failure isolation, collection history and admin controls.
- Fictional demo data so every workflow can be exercised without any network access.

**Blocked at the source**

- **BookMyShow automated collection.** `in.bookmyshow.com` answers non-browser clients with HTTP 403 and a bot challenge. Solving it, rotating proxies or impersonating a browser would defeat an access control the provider is enforcing, so the collector reports the block instead. Use the manual import for BookMyShow figures, or supply a licensed partner API / authorized export and set `BMS_FEED_URL` (or the HTML/browser contract).

**Not covered**

- District publishes Kerala hubs only for Kochi, Thiruvananthapuram (trivandrum), Kozhikode, Thrissur, Kannur, Kollam, Alappuzha and Malappuram. Pathanamthitta, Kottayam, Idukki, Wayanad, Palakkad and Kasaragod remain mapped but need another source.
- A cinema page lists one row per movie/date/format/language; two audi screens showing the same film at the same time collapse into one row (the platform key has no audi column).
- Listed prices are the lowest published seat class per show and exclude convenience fees, taxes and premium seat categories.
- **Seat availability and multiple price categories.** Rendered only when your source provides them; the schema keeps a single listed price per slot plus an availability label. Per-category pricing (Recliner, Balcony…) would need a `price_categories` extension once a feed exposes it.
- **Cancelled/moved shows.** A show missing from a feed is treated as "not refreshed", not cancelled, because the cancellation semantics of an authorized feed are unknown. Confirm the feed contract before adding cancellation inference.
- **Fee-inclusive totals.** Listed prices are compared as published; convenience fees/taxes are unknown, and the UI warns about this on every price view.
- **Playwright/Crawlee in production.** They are optional dependencies; install browsers (`npx playwright install chromium`) on the host that runs live browser collection.
- **Multi-instance scheduling.** `node-cron` runs inside the API process; a horizontally scaled deployment needs one scheduler instance or an external scheduler calling `POST /api/collection/run`.
- **PostgreSQL migration.** The schema avoids SQLite-only features, but the driver layer (`better-sqlite3` calls, `IFNULL`, `FULL OUTER JOIN`) would need a query-builder/dialect pass; it is not implemented.
