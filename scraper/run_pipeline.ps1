$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$Python = Join-Path $Root ".venv\Scripts\python.exe"
$Staged = "showscout_data.staged.json"
$Final  = "showscout_data.json"
$LastGood = "showscout_data.last_good.json"

function Run-Step {
    param([string]$Label, [string[]]$Args)
    Write-Host "`n=== $Label ===" -ForegroundColor Cyan
    & $Python @Args
    if ($LASTEXITCODE -ne 0) {
        Write-Host "FAILED at step: $Label (exit code $LASTEXITCODE). Leaving $Final untouched." -ForegroundColor Red
        exit $LASTEXITCODE
    }
}

Run-Step "1/4 Scrape today + tomorrow to staged file" @("-u", "run_kerala_scrape.py", "--out", $Staged)
Run-Step "2/4 Clean names, fuzzy-merge showtimes, download logos" @("-u", "clean_showscout_data.py", "--input", $Staged)
Run-Step "3/4 Validate schema and references" @("validate_showscout.py", $Staged)
Run-Step "4/4 Sanity check against last_good" @("sanity_check_showscout.py", $Staged)

Move-Item -Force $Staged $Final
Copy-Item -Force $Final $LastGood
Write-Host "`nSUCCESS: Promoted $Staged -> $Final and updated $LastGood." -ForegroundColor Green
