# ShowScout Kerala Scraper & Pipeline

Modular Crawl4AI pipeline for scraping Kerala movie showtimes (`seats.movie` — BookMyShow + District), enriching with TMDB metadata, downloading theatre logos, and validating `showscout_data.json`.

## Manual Run

Run the full guarded pipeline (scrapes to a staged file, cleans, validates, sanity-checks against `showscout_data.last_good.json`, and promotes to `showscout_data.json` only if every gate passes):

```powershell
powershell -ExecutionPolicy Bypass -File .\run_pipeline.ps1
```

If any step fails, the script exits immediately and leaves the previous `showscout_data.json` untouched.

## Scheduling Every 4 Hours (Windows Task Scheduler)

To run automatically every 4 hours on Windows without blocking your terminal:

1. Open **Task Scheduler** (`taskschd.msc`) → **Create Task...**
2. **General**: Name it `ShowScout Kerala Scraper`, select *Run whether user is logged on or not* (optional).
3. **Triggers**: **New...** → *Daily* → Check **Repeat task every:** `4 hours` for a duration of `Indefinitely`.
4. **Actions**: **New...** → *Start a program*:
   - **Program/script**: `powershell.exe`
   - **Add arguments**: `-NoProfile -ExecutionPolicy Bypass -File "C:\Users\kpsou\OneDrive\Desktop\scraper\run_pipeline.ps1"`
   - **Start in**: `C:\Users\kpsou\OneDrive\Desktop\scraper`

Or register via PowerShell (`schtasks`):

```powershell
schtasks /Create /TN "ShowScout Kerala Scraper" /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -File \"C:\Users\kpsou\OneDrive\Desktop\scraper\run_pipeline.ps1\"" /SC HOURLY /MO 4 /F
```
