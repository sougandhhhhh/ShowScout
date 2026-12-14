# ShowScout Scraper Engine — Implementation Progress

## Phase Status Overview
- [x] **Phase 1 — Repository & Database Audit**
- [x] **Phase 2 — Dependency Setup (`scraper/.venv`)**
- [x] **Phase 3 — Scraper Foundation (Models, IST Helpers, Disk Storage/Cache, Crawlee/Scrapy/Playwright/HTTPX Roles)**
- [x] **Phase 4 — Independent BookMyShow (`bms`) & District (`district`) Adapters + Fixtures**
- [x] **Phase 5 — TMDB & Coming Soon Pipeline Verification**
- [x] **Phase 6 — Data Cleaning, Validation & Sanity Gates**
- [x] **Phase 7 — Pipeline & Database Seeding Integration (`data/showscout.db`)**
- [x] **Phase 8 — Offline `pytest` Suite, `typecheck`/`lint`, and `scraper/README.md`**

---

## Phase 1: Repository & Database Audit (Completed)
- **App & DB Stack**: Astro 7 (`output: 'server'`, `@astrojs/vercel`), Drizzle ORM + LibSQL/SQLite (`data/showscout.db`), seeded by `scripts/seed.ts` (`pnpm db:seed`).
- **Existing Schema (`src/db/schema.ts`)**: `site_meta`, `cities`, `theatres`, `movies`, `screens`, `shows`, `booking_sources`, `show_prices`. Preserved untouched.
- **Protected Config (`AGENTS.md`)**: Google Search Console verification tag in `src/layouts/BaseLayout.astro` preserved untouched.
- **V1 Scraper Audit (`scraper/`)**:
  - Reusable modules: `models.py`, `seats_discovery.py`, `seats_parsers.py`, `clean_showscout_data.py`, `tmdb_enricher.py`, `run_kerala_scrape.py`, `validate_showscout.py`, `sanity_check_showscout.py`, `run_pipeline.ps1`, `storage.py`.
  - Installed in `scraper/.venv`: `playwright 1.65.3`, `beautifulsoup4 4.15.0`, `lxml 6.2.1`, `httpx 0.29.0`, `pydantic 2.14.4`, `python-dotenv 1.2.4`, `crawl4ai 0.9.6`.
  - Gaps identified:
    1. `scrapy`, `crawlee`, `pytest` not yet installed in `scraper/.venv`.
    2. `ShowScoutMovie` in `scraper/models.py` missing `cast_crew` field.
    3. Missing `scraper/.env.example` documenting env placeholders.
    4. Missing independent `scraper/adapters/` (`base.py`, `bms.py`, `district.py`, `tmdb.py`) with isolated error handling & health status.
    5. Missing Scrapy spider/pipeline & Crawlee queue integration.
    6. Missing offline `scraper/fixtures/` and `scraper/tests/` (`pytest`).
    7. `scraper/README.md` needs full architecture, tool roles, install, run, and test docs.

---

## Phase 2: Dependency Setup (Completed)
- Installed `scrapy==2.20.0`, `crawlee==1.11.6`, and `pytest==9.2.0` into `scraper/.venv`.
- Verified imports & versions: `playwright==1.65.3`, `scrapy==2.20.0`, `crawlee==1.11.6`, `beautifulsoup4==4.15.0`, `lxml==6.2.1`, `httpx==0.29.0`, `pydantic==2.14.4`, `python-dotenv==1.2.4`, `pytest==9.2.0`, `crawl4ai==0.9.6`.
- Created `scraper/requirements.txt` and `scraper/.env.example`.

## Phase 3: Scraper Foundation (Completed)
- Updated `scraper/models.py`: added `CastCrewMember`, `cast_crew` on `ShowScoutMovie`, `SourceHealthReport`, and `SyncRunSummary`.
- Created `scraper/engine/time_utils.py` (`IST` `+05:30` parsing/formatting), `scraper/engine/state_store.py` (disk-backed `output/sync_status.json` health/history tracking), `scraper/engine/crawlee_orchestrator.py` (Crawlee `BeautifulSoupCrawler` with disk storage), and `scraper/engine/scrapy_pipeline.py` (Scrapy validation/dedup pipeline + spider).
- Verified imports and assertions: `Phase 3 foundation imports & assertions PASSED`.

## Phase 4: Independent BMS & District Adapters (Completed)
- Created `scraper/adapters/base.py` (`BaseSourceAdapter`, `AdapterResult`, `run_isolated`, shared `normalize_fixture_payload`).
- Created `scraper/adapters/bms.py` (`BookMyShowAdapter`), `scraper/adapters/district.py` (`DistrictAdapter` supporting JSON + `__NEXT_DATA__` HTML via BeautifulSoup), and `scraper/adapters/tmdb.py` (`TmdbAdapter`).
- Created offline fixtures in `scraper/fixtures/` (`bms_kochi_sample.json`, `district_kochi_sample.html`, `tmdb_credits_sample.json`).
- Verified fixture parsing & failure isolation: `Phase 4 adapters & isolation PASSED`.

## Phase 5 & 6: TMDB, Coming Soon, Cleaning, Validation & Sanity Gates (Completed)
- Verified `validate_showscout.py`: PASSED (`81` cities, `332` theatres, `43` movies / `39` TMDB matched, `3751` showtimes: `2464` BMS-only, `739` District-only, `548` both, `0` broken refs, `0` duplicate IDs, `0` out-of-bounds Kerala coordinates, `0.0%` null prices).
- Verified `sanity_check_showscout.py`: `SANITY CHECK PASSED`.

## Phase 7: Pipeline & Database Seeding Integration (Completed)
- Verified `pnpm db:seed -- --dry-run`: PASSED (`Would remove 0 theatre(s) and 0 showtime(s)`).
- Upgraded `scraper/run_pipeline.ps1` with optional `-SeedDb` switch to promote JSON to repo root and run `pnpm db:seed`.

## Phase 8: Offline Tests & Documentation (Completed)
- Created `scraper/tests/test_adapters_and_parsers.py`, `scraper/tests/test_tmdb_and_coming_soon.py`, and `scraper/tests/test_validation_and_state.py`.
- Ran `pytest -v tests`: **10 passed in 2.75s** (100% offline using `scraper/fixtures/`).
- Updated `scraper/README.md` with full architecture, tool roles, install, execution, seeding, and test commands.

## Test Results & Errors
- `pytest -v tests`: 10/10 PASSED.
- `validate_showscout.py`: PASSED (`81` cities, `332` theatres, `43` movies, `3751` showtimes, `0` broken refs).
- `sanity_check_showscout.py`: PASSED (`0.0%` null prices).
- `pnpm db:seed -- --dry-run`: PASSED.
