"""Scraper runtime configuration (env-configurable, zero hardcoded credentials)."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict

PACKAGE_ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_DB_PATH = PACKAGE_ROOT.parent / "data" / "database" / "kerala-movies.sqlite"
DEFAULT_REPORTS_DIR = PACKAGE_ROOT.parent / "data" / "reports"


@dataclass
class ScraperSettings:
    base_url: str = "https://in.bookmyshow.com"
    db_path: Path = field(default_factory=lambda: Path(os.getenv("DB_FILE", str(DEFAULT_DB_PATH))))
    reports_dir: Path = field(default_factory=lambda: Path(os.getenv("REPORTS_DIR", str(DEFAULT_REPORTS_DIR))))
    request_timeout_sec: int = int(os.getenv("BMS_REQUEST_TIMEOUT_SEC", "15"))
    min_delay_sec: float = float(os.getenv("BMS_RATE_DELAY_SEC", "0.45"))
    jitter_sec: float = float(os.getenv("BMS_RATE_JITTER_SEC", "0.15"))
    max_retries: int = int(os.getenv("BMS_MAX_RETRIES", "2"))
    retry_base_delay_sec: float = float(os.getenv("BMS_RETRY_BASE_DELAY_SEC", "1.5"))
    max_concurrency: int = max(1, min(6, int(os.getenv("BMS_CONCURRENCY", "3"))))
    max_movies_per_district: int = int(os.getenv("BMS_MAX_MOVIES_PER_DISTRICT", "20"))
    max_dates_per_movie: int = int(os.getenv("BMS_MAX_DATES_PER_MOVIE", "2"))
    enrich_movie_details: bool = os.getenv("BMS_ENRICH_MOVIE_DETAILS", "1") == "1"
    enrich_venue_details: bool = os.getenv("BMS_ENRICH_VENUE_DETAILS", "1") == "1"
    # Scheduler intervals (minutes)
    movie_discovery_interval_min: int = max(5, int(os.getenv("BMS_SCHED_MOVIES_MIN", "30")))
    showtime_refresh_interval_min: int = max(5, int(os.getenv("BMS_SCHED_SHOWTIMES_MIN", "15")))
    theatre_refresh_interval_min: int = max(60, int(os.getenv("BMS_SCHED_THEATRES_MIN", "1440")))
    reconcile_interval_min: int = max(120, int(os.getenv("BMS_SCHED_RECONCILE_MIN", "1440")))

    default_headers: Dict[str, str] = field(
        default_factory=lambda: {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/124.0.0.0 Safari/537.36"
            ),
            "Accept-Language": "en-IN,en-US;q=0.9,en;q=0.8",
            "Accept": (
                "text/html,application/xhtml+xml,application/xml;q=0.9,"
                "image/avif,image/webp,image/apng,*/*;q=0.8"
            ),
            "Sec-Ch-Ua": '"Chromium";v="124", "Google Chrome";v="124"',
            "Sec-Ch-Ua-Mobile": "?0",
            "Sec-Ch-Ua-Platform": '"Windows"',
            "Upgrade-Insecure-Requests": "1",
        }
    )


def load_settings() -> ScraperSettings:
    return ScraperSettings()
