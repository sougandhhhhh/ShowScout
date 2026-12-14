# ShowScout Kerala Scraper Engine

Modular Python data-collection and validation pipeline for ShowScout, outputting `showscout_data.json` for ingestion into ShowScout's **LibSQL / SQLite (`data/showscout.db`) + Drizzle ORM** database via `scripts/seed.ts`.

## Architecture & Tool Roles

| Tool | Role in ShowScout |
| --- | --- |
| **HTTPX** (`httpx==0.29.0`) | Async/sync API & SSR HTTP requests (BookMyShow Discover, `seats.movie`, TMDB with DoH+SNI fallback) |
| **BeautifulSoup4 + lxml** (`beautifulsoup4==4.15.0`, `lxml==6.2.1`) | Fast HTML/JSON-LD/`__NEXT_DATA__`/`__NUXT_DATA__` parsing |
| **Playwright** (`playwright==1.65.3` + `crawl4ai==0.9.6`) | Headless Chromium fallback with batch recycling for JS-rendered pages |
| **Crawlee** (`crawlee==1.11.6`) | Disk-backed crawl queue & retry orchestration (`engine/crawlee_orchestrator.py`) |
| **Scrapy** (`scrapy==2.20.0`) | Structured item validation & deduplication pipeline (`engine/scrapy_pipeline.py`) |
| **Drizzle ORM + LibSQL** (`data/showscout.db`) | Permanent database storage seeded via `pnpm db:seed` (`scripts/seed.ts`) |
| **Disk State & Cache** (`scraper/output/`) | TMDB disk cache (`tmdb_cache.json`), sync health (`sync_status.json`), rollback (`showscout_data.last_good.json`) |

## Directory Structure

- `adapters/` — Independent, failure-isolated source adapters (`bms.py`, `district.py`, `tmdb.py`, `base.py`)
- `engine/` — IST timezone helpers (`time_utils.py`), disk state store (`state_store.py`), Crawlee orchestrator, Scrapy pipeline
- `fixtures/` — Offline HTML & JSON test fixtures (`bms_kochi_sample.json`, `district_kochi_sample.html`, `tmdb_credits_sample.json`)
- `tests/` — Offline `pytest` suite (`10` tests, zero live network required)
- `models.py` — Pydantic v2 contracts (`ShowScoutPayload`, `SourceHealthReport`, `SyncRunSummary`)
- `run_kerala_scrape.py`, `seats_discovery.py`, `seats_parsers.py`, `clean_showscout_data.py`, `tmdb_enricher.py` — Core Kerala scraping, deduplication, TMDB enrichment, and Coming Soon curation
- `validate_showscout.py`, `sanity_check_showscout.py` — Hard reference/schema validation & publish sanity gate

## Environment Setup

Copy `scraper/.env.example` to `scraper/.env`:

```powershell
Copy-Item scraper\.env.example scraper\.env
```

Install Python dependencies into `scraper/.venv`:

```powershell
uv pip install --python scraper\.venv\Scripts\python.exe -r scraper\requirements.txt
& "scraper\.venv\Scripts\playwright.exe" install chromium
```

## Running the Pipeline

Full guarded scrape (stages -> cleans -> validates -> sanity-checks -> promotes `showscout_data.json`):

```powershell
powershell -ExecutionPolicy Bypass -File .\scraper\run_pipeline.ps1
```

To also copy `showscout_data.json` to the repo root and seed `data/showscout.db`:

```powershell
powershell -ExecutionPolicy Bypass -File .\scraper\run_pipeline.ps1 -SeedDb
```

Refresh only Coming Soon (top 5 most-liked, newly upcoming Kerala movies):

```powershell
Push-Location scraper
& ".\.venv\Scripts\python.exe" -u run_kerala_scrape.py --sync-coming-soon --out ..\showscout_data.json
Pop-Location
```

Seed database manually (preview with `--dry-run` first):

```powershell
pnpm db:seed -- --dry-run
pnpm db:seed
```

## Testing

```powershell
Push-Location scraper; & ".\.venv\Scripts\python.exe" -m pytest -v tests; Pop-Location
pnpm typecheck
pnpm lint
```
