"""Background scheduler for recurring movie discovery, showtime refresh, theatre refresh, and daily reconciliation."""
from __future__ import annotations

import threading
import time
from typing import Callable, Dict, Optional

from ..config.settings import ScraperSettings
from ..core.parser import kerala_today_iso, kerala_tomorrow_iso
from .collection_jobs import BmsCollectionRunner


class BmsBackgroundScheduler:
    def __init__(self, settings: ScraperSettings, runner: BmsCollectionRunner) -> None:
        self.settings = settings
        self.runner = runner
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._last_ist_date: str = kerala_today_iso()
        self._last_run: Dict[str, float] = {
            "movies": 0.0,
            "showtimes": 0.0,
            "tomorrow": 0.0,
            "theatres": 0.0,
            "full": 0.0,
        }

    def run_pending_cycle(self, now_monotonic: Optional[float] = None, current_ist_date: Optional[str] = None) -> list[str]:
        now = time.monotonic() if now_monotonic is None else now_monotonic
        ist_today = current_ist_date or kerala_today_iso()
        executed: list[str] = []

        # Midnight IST rollover: expire yesterday's showtimes & force today/tomorrow refresh
        if ist_today != self._last_ist_date:
            self.runner.repo.expire_past_bms_showtimes(ist_today)
            self._last_ist_date = ist_today
            self._last_run["showtimes"] = 0.0
            self._last_run["tomorrow"] = 0.0

        if (now - self._last_run["full"]) >= self.settings.reconcile_interval_min * 60:
            self.runner.run_collection(mode="full", target_dates=[kerala_today_iso(), kerala_tomorrow_iso()])
            self._last_run["full"] = now
            self._last_run["movies"] = now
            self._last_run["showtimes"] = now
            self._last_run["tomorrow"] = now
            self._last_run["theatres"] = now
            executed.append("full")
            return executed

        if (now - self._last_run["movies"]) >= self.settings.movie_discovery_interval_min * 60:
            self.runner.run_collection(mode="movies")
            self._last_run["movies"] = now
            executed.append("movies")

        if (now - self._last_run["showtimes"]) >= self.settings.showtime_refresh_interval_min * 60:
            self.runner.run_collection(mode="showtimes", target_dates=[kerala_today_iso()])
            self._last_run["showtimes"] = now
            executed.append("showtimes")

        if (now - self._last_run["tomorrow"]) >= 30 * 60:
            self.runner.run_collection(mode="showtimes", target_dates=[kerala_tomorrow_iso()])
            self._last_run["tomorrow"] = now
            executed.append("tomorrow")

        if (now - self._last_run["theatres"]) >= self.settings.theatre_refresh_interval_min * 60:
            self.runner.run_collection(mode="theatres")
            self._last_run["theatres"] = now
            executed.append("theatres")

        return executed

    def start(self, *, run_immediately: bool = True) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()

        def _loop() -> None:
            if not run_immediately:
                now = time.monotonic()
                for k in self._last_run:
                    self._last_run[k] = now
            while not self._stop_event.is_set():
                try:
                    self.run_pending_cycle()
                except Exception:
                    pass
                self._stop_event.wait(timeout=30.0)

        self._thread = threading.Thread(target=_loop, name="bms-scheduler", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        self.runner.stop()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=5.0)
