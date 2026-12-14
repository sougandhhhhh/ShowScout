param(
    [string]$Dates = "",
    [int]$Days = 2,
    [switch]$RescrapeMissing,
    [switch]$SeedDb
)

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$Python = Join-Path $Root ".venv\Scripts\python.exe"
$Staged = "showscout_data.staged.json"
$Final  = "showscout_data.json"
$LastGood = "showscout_data.last_good.json"

function Run-Step {
    param([string]$Label, [string[]]$StepArgs)
    Write-Host "`n=== $Label ===" -ForegroundColor Cyan
    & $Python @StepArgs
    if ($LASTEXITCODE -ne 0) {
        Write-Host "FAILED at step: $Label (exit code $LASTEXITCODE). Leaving $Final untouched." -ForegroundColor Red
        exit $LASTEXITCODE
    }
}

$ScrapeArgs = @("-u", "run_kerala_scrape.py", "--out", $Staged, "--days", "$Days")
if ($Dates) {
    $ScrapeArgs += @("--dates", $Dates)
}
if ($RescrapeMissing) {
    $ScrapeArgs += @("--rescrape-missing-from", $Final)
}

Run-Step "1/4 Scrape showtimes to staged file" $ScrapeArgs
Run-Step "2/4 Clean names, fuzzy-merge showtimes, download logos" @("-u", "clean_showscout_data.py", "--input", $Staged)
Run-Step "3/4 Validate schema and references" @("validate_showscout.py", $Staged)
Run-Step "4/4 Sanity check against last_good" @("sanity_check_showscout.py", $Staged)

Move-Item -Force $Staged $Final
Copy-Item -Force $Final $LastGood
Write-Host "`nSUCCESS: Promoted $Staged -> $Final and updated $LastGood." -ForegroundColor Green

if ($SeedDb) {
    $RepoRoot = Split-Path -Parent $Root
    Copy-Item -Force $Final (Join-Path $RepoRoot "showscout_data.json")
    Set-Location $RepoRoot
    Write-Host "`n=== 5/5 Seeding ShowScout SQLite/Turso DB ===" -ForegroundColor Cyan
    pnpm db:seed
    if ($LASTEXITCODE -ne 0) {
        Write-Host "FAILED at step: pnpm db:seed (exit code $LASTEXITCODE)." -ForegroundColor Red
        exit $LASTEXITCODE
    }
}
