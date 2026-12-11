@echo off
setlocal
cd /d "%~dp0"

set "PORT=4321"
set "URL=http://localhost:%PORT%"

echo Starting ShowScout dev server at %URL% ...
start "ShowScout Dev Server" cmd /k "pnpm dev --port %PORT%"

echo Waiting for server to start...
powershell -NoProfile -Command "$deadline = (Get-Date).AddSeconds(30); while ((Get-Date) -lt $deadline) { try { $r = Invoke-WebRequest -Uri '%URL%' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -ge 200) { break } } catch { Start-Sleep -Milliseconds 500 } }"

start "" "%URL%"
echo Opened %URL% in your browser.
കോഴിക്കോട് — 27 തിയേറ്ററുകൾ