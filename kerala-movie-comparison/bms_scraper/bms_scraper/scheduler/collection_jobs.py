"""
Concurrent per-district collection jobs orchestrating:
District discovery -> Isolated-session Movie discovery -> Movie metadata enrichment ->
Multi-date/format/language Showtime collection -> Theatre GPS enrichment ->
Validation & SQLite persistence -> Report generation.
"""
from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional

from ..config.districts import DistrictConfig
from ..config.settings import ScraperSettings
from ..core.parser import kerala_today_iso, kerala_tomorrow_iso, resolve_target_dates
from ..core.rate_limiter import RateLimiter
from ..core.request_manager import RequestManager
from ..core.retry_manager import RetryPolicy
from ..core.session_manager import DistrictSessionManager
from ..discovery.district_discovery import discover_kerala_districts
from ..discovery.movie_discovery import discover_movies_for_district
from ..discovery.showtime_discovery import collect_movie_showtimes_for_district
from ..discovery.theatre_discovery import enrich_discovered_theatres
from ..extractors.movie_extractor import enrich_movie_from_bms
from ..monitoring.collection_report import build_collection_report, write_report_files
from ..monitoring.logging import get_logger, log_event
from ..monitoring.scraper_health import compute_scraper_health
from ..storage.repositories import ScraperRepository


class BmsCollectionRunner:
    def __init__(
        self,
        settings: ScraperSettings,
        repo: ScraperRepository,
        *,
        session_manager: Optional[DistrictSessionManager] = None,
    ) -> None:
        self.settings = settings
        self.repo = repo
        self.log = get_logger("bms_scraper")
        self.sessions = session_manager or DistrictSessionManager(settings.default_headers)
        self.rate_limiter = RateLimiter(settings.min_delay_sec, settings.jitter_sec)
        self.retry_policy = RetryPolicy(settings.max_retries, settings.retry_base_delay_sec)
        self.request_manager = RequestManager(
            self.sessions,
            self.rate_limiter,
            self.retry_policy,
            timeout_sec=settings.request_timeout_sec,
        )
        self._enriched_movies_cache: Dict[str, Dict[str, Any]] = {}
        self._enrich_lock = threading.Lock()
        self._run_lock = threading.Lock()

    def stop(self) -> None:
        self.request_manager.stop()
        self.sessions.close_all()

    def _enrich_movie_once(self, district: DistrictConfig, movie: Dict[str, Any]) -> Dict[str, Any]:
        code = movie["event_code"].upper()
        with self._enrich_lock:
            if code in self._enriched_movies_cache:
                return self._enriched_movies_cache[code]
        if not self.settings.enrich_movie_details:
            return movie
        enriched, err = enrich_movie_from_bms(self.request_manager, district, movie)
        with self._enrich_lock:
            self._enriched_movies_cache[code] = enriched
        return enriched

    def run_district_worker(
        self,
        district: DistrictConfig,
        *,
        job_id: int,
        mode: str = "full",
        target_dates: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """Executes end-to-end collection for a single district in isolation."""
        attempt_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")
        before_stats = {
            "ok": self.request_manager.stats.successful_requests,
            "fail": self.request_manager.stats.failed_requests,
            "retries": self.request_manager.stats.retries,
            "blocked": self.request_manager.stats.blocked_requests,
        }

        # 1. Movie discovery inside this district's isolated session
        mv_disc = discover_movies_for_district(
            self.request_manager,
            district,
            include_upcoming=False,
            limit=self.settings.max_movies_per_district,
        )
        if mv_disc.error:
            self.repo.record_error(
                job_id=job_id,
                district_slug=district.district_slug,
                stage="movie_discovery",
                error_type=mv_disc.status,
                url=mv_disc.url,
                message=mv_disc.error,
            )

        discovered_movies = mv_disc.movies
        if mv_disc.status in ("blocked", "rate_limited", "timeout", "network_error", "http_error", "parse_error"):
            db_status = "source_unavailable"
            self.repo.persist_district_collection(
                district=district,
                movies=[],
                theatres=[],
                showtimes=[],
                district_status=db_status,
                last_attempt_at=attempt_at,
                last_success_at=None,
                last_error=mv_disc.error,
                run_id=None,
            )
            return {
                "district": district.district,
                "districtSlug": district.district_slug,
                "bmsSlug": district.bms_slug,
                "movieDiscoveryStatus": f"FAILED ({mv_disc.status})",
                "moviesDiscovered": 0,
                "theatresDiscovered": 0,
                "showtimesCollected": 0,
                "requestsOk": max(0, self.request_manager.stats.successful_requests - before_stats["ok"]),
                "requestsFailed": max(1, self.request_manager.stats.failed_requests - before_stats["fail"]),
                "retries": max(0, self.request_manager.stats.retries - before_stats["retries"]),
                "blocked": max(0, self.request_manager.stats.blocked_requests - before_stats["blocked"]),
                "metadataStatus": "SKIPPED",
                "dbStatus": "PRESERVED_PRIOR",
                "completeness": "FAILED",
                "lastAttemptAt": attempt_at,
                "lastSuccessAt": None,
                "lastError": mv_disc.error,
            }

        # 2. Enrich movie metadata (deduplicated globally across all 14 districts)
        enriched_movies: List[Dict[str, Any]] = []
        enriched_meta_count = 0
        for m in discovered_movies:
            em = self._enrich_movie_once(district, m)
            if em.get("poster_url") or em.get("synopsis"):
                enriched_meta_count += 1
            enriched_movies.append(em)

        all_showtimes = []
        all_theatres: Dict[str, Dict[str, Any]] = {}
        showtime_errors: List[Dict[str, str]] = []
        partial_movie_failures = 0

        if mode != "movies":
            for m in enriched_movies:
                st_res = collect_movie_showtimes_for_district(
                    self.request_manager,
                    district,
                    m["event_code"],
                    m.get("title") or m["event_code"],
                    target_dates=target_dates,
                    max_dates=self.settings.max_dates_per_movie,
                    fetch_all_languages=True,
                )
                for err in st_res.errors:
                    self.repo.record_error(
                        job_id=job_id,
                        district_slug=district.district_slug,
                        stage=err.get("stage", "showtimes"),
                        error_type=err.get("error_type", "error"),
                        url=err.get("url"),
                        message=err.get("message", "Unknown showtime error"),
                    )
                    showtime_errors.append(err)

                if st_res.status in ("blocked", "rate_limited", "timeout", "error", "parse_error", "partial"):
                    partial_movie_failures += 1
                    if st_res.status == "blocked":
                        break

                all_showtimes.extend(st_res.showtimes)
                for tid, tobj in st_res.theatres.items():
                    if tid not in all_theatres:
                        all_theatres[tid] = tobj
                    else:
                        all_theatres[tid]["formats"] = sorted(
                            set((all_theatres[tid].get("formats") or []) + (tobj.get("formats") or []))
                        )

        # 3. Enrich discovered theatres with address / lat / lng / facilities
        if self.settings.enrich_venue_details and all_theatres and mode in ("full", "theatres"):
            existing_coords = {
                r["external_id"]
                for r in self.repo.conn.execute(
                    """SELECT ta.external_id FROM theatre_aliases ta
                       JOIN theatres t ON t.id = ta.theatre_id
                       WHERE ta.external_id IS NOT NULL AND t.lat IS NOT NULL AND t.lng IS NOT NULL"""
                ).fetchall()
            }
            all_theatres, th_errs = enrich_discovered_theatres(
                self.request_manager,
                district,
                all_theatres,
                existing_coords_codes=existing_coords,
                max_enrich=12,
            )
            for terr in th_errs:
                self.repo.record_error(
                    job_id=job_id,
                    district_slug=district.district_slug,
                    stage=terr["stage"],
                    error_type=terr["error_type"],
                    url=terr.get("url"),
                    message=terr["message"],
                )

        # 4. Determine honest operational + completeness status
        if mode == "movies":
            db_status = "operational" if enriched_movies else "no_data"
            completeness = "VERIFIED" if enriched_movies else "PARTIAL"
        elif all_showtimes and partial_movie_failures == 0:
            db_status = "operational"
            completeness = "VERIFIED"
        elif all_showtimes or all_theatres:
            db_status = "partially_operational"
            completeness = "PARTIAL"
        elif showtime_errors and any(e.get("error_type") == "http_403" for e in showtime_errors):
            db_status = "source_unavailable"
            completeness = "FAILED"
        elif partial_movie_failures > 0:
            db_status = "source_unavailable"
            completeness = "FAILED"
        else:
            db_status = "no_data"
            completeness = "PARTIAL"

        last_err_msg = showtime_errors[-1]["message"] if showtime_errors else mv_disc.error
        last_success_at = attempt_at if (all_showtimes or (mode == "movies" and enriched_movies)) else None

        today_iso = kerala_today_iso()
        tomorrow_iso = kerala_tomorrow_iso()
        today_count = sum(1 for s in all_showtimes if s.show_date == today_iso)
        tomorrow_count = sum(1 for s in all_showtimes if s.show_date == tomorrow_iso)
        with_screen_count = sum(1 for s in all_showtimes if s.screen_information_status == "available")
        with_pricing_count = sum(1 for s in all_showtimes if s.price_min is not None)
        parse_errs_count = sum(1 for e in showtime_errors if e.get("error_type") == "parse_error")
        if all_showtimes and with_screen_count == len(all_showtimes):
            screen_info_status = "available"
        elif with_screen_count > 0:
            screen_info_status = "partially_available"
        else:
            screen_info_status = "unavailable"

        self.repo.persist_district_collection(
            district=district,
            movies=enriched_movies,
            theatres=list(all_theatres.values()),
            showtimes=all_showtimes,
            district_status=db_status,
            last_attempt_at=attempt_at,
            last_success_at=last_success_at,
            last_error=last_err_msg,
            run_id=None,
        )

        return {
            "district": district.district,
            "districtSlug": district.district_slug,
            "bmsSlug": district.bms_slug,
            "status": db_status,
            "movieDiscoveryStatus": "SUCCESS" if enriched_movies else "EMPTY",
            "moviesDiscovered": len(enriched_movies),
            "theatresDiscovered": len(all_theatres),
            "showtimesCollected": len(all_showtimes),
            "todayShowtimes": today_count,
            "tomorrowShowtimes": tomorrow_count,
            "withScreenCount": with_screen_count,
            "withPricingCount": with_pricing_count,
            "screenInformationStatus": screen_info_status,
            "parseErrors": parse_errs_count,
            "requestsOk": max(0, self.request_manager.stats.successful_requests - before_stats["ok"]),
            "requestsFailed": max(0, self.request_manager.stats.failed_requests - before_stats["fail"]),
            "retries": max(0, self.request_manager.stats.retries - before_stats["retries"]),
            "blocked": max(0, self.request_manager.stats.blocked_requests - before_stats["blocked"]),
            "metadataStatus": f"{enriched_meta_count}/{len(enriched_movies)} enriched",
            "dbStatus": "SUCCESS",
            "completeness": completeness,
            "lastAttemptAt": attempt_at,
            "lastSuccessAt": last_success_at,
            "lastError": last_err_msg,
        }

    def run_collection(
        self,
        *,
        mode: str = "full",
        districts: Optional[Iterable[str]] = None,
        target_dates: Optional[List[str]] = None,
        concurrency: Optional[int] = None,
    ) -> Dict[str, Any]:
        if not self._run_lock.acquire(blocking=False):
            return {"status": "skipped", "reason": "Collection already in progress"}

        started_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")
        recovered = self.repo.recover_interrupted_jobs()
        self.request_manager.reset_stats()
        self._enriched_movies_cache.clear()
        resolved_dates = resolve_target_dates(target_dates) if target_dates is not None else [kerala_today_iso(), kerala_tomorrow_iso()]
        district_list = discover_kerala_districts(districts)
        job_id = self.repo.start_job(mode, district_list[0].district_slug if len(district_list) == 1 else "all")
        log_event(self.log, "info", "bms.job.start", job_id=job_id, mode=mode, districts=len(district_list), recovered=recovered)

        workers = min(len(district_list), max(1, concurrency or self.settings.max_concurrency))
        outcomes: List[Dict[str, Any]] = []

        try:
            with ThreadPoolExecutor(max_workers=workers) as pool:
                futures = {
                    pool.submit(
                        self.run_district_worker,
                        d,
                        job_id=job_id,
                        mode=mode,
                        target_dates=resolved_dates,
                    ): d
                    for d in district_list
                }
                for fut in as_completed(futures):
                    d = futures[fut]
                    try:
                        outcome = fut.result()
                        outcomes.append(outcome)
                        log_event(
                            self.log,
                            "info",
                            "bms.district.done",
                            district=d.district_slug,
                            status=outcome.get("completeness"),
                            movies=outcome.get("moviesDiscovered", 0),
                            theatres=outcome.get("theatresDiscovered", 0),
                            showtimes=outcome.get("showtimesCollected", 0),
                        )
                    except Exception as exc:
                        self.repo.record_error(
                            job_id=job_id,
                            district_slug=d.district_slug,
                            stage="worker",
                            error_type="exception",
                            message=str(exc),
                        )
                        outcomes.append({
                            "district": d.district,
                            "districtSlug": d.district_slug,
                            "bmsSlug": d.bms_slug,
                            "status": "source_unavailable",
                            "movieDiscoveryStatus": "FAILED",
                            "moviesDiscovered": 0,
                            "theatresDiscovered": 0,
                            "showtimesCollected": 0,
                            "requestsOk": 0,
                            "requestsFailed": 1,
                            "retries": 0,
                            "blocked": 0,
                            "metadataStatus": "FAILED",
                            "dbStatus": "PRESERVED_PRIOR",
                            "completeness": "FAILED",
                            "lastError": str(exc),
                        })

            # Order deterministically matching canonical Kerala district sequence
            order = {d.district_slug: idx for idx, d in enumerate(district_list)}
            outcomes.sort(key=lambda o: order.get(o["districtSlug"], 99))

            expired = self.repo.expire_past_bms_showtimes(kerala_today_iso())
            finished_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")

            total_shows = sum(o["showtimesCollected"] for o in outcomes)
            total_theatres = sum(o["theatresDiscovered"] for o in outcomes)
            stats_dict = {
                "successfulRequests": self.request_manager.stats.successful_requests,
                "failedRequests": self.request_manager.stats.failed_requests,
                "retries": self.request_manager.stats.retries,
                "blockedRequests": self.request_manager.stats.blocked_requests,
                "timeouts": self.request_manager.stats.timeouts,
            }

            if total_shows > 0 and all(o["completeness"] == "VERIFIED" for o in outcomes):
                job_status = "completed"
            elif total_shows > 0 or (mode == "movies" and len(self._enriched_movies_cache) > 0):
                job_status = "partial"
            else:
                job_status = "failed"

            last_err = next((o.get("lastError") for o in outcomes if o.get("lastError")), None)
            self.repo.finish_job(
                job_id,
                status=job_status,
                movies_count=len(self._enriched_movies_cache),
                theatres_count=total_theatres,
                showtimes_count=total_shows,
                requests_ok=stats_dict["successfulRequests"],
                requests_failed=stats_dict["failedRequests"],
                retries=stats_dict["retries"],
                blocked_count=stats_dict["blockedRequests"],
                last_error=last_err,
                checkpoint={"completedDistricts": [o["districtSlug"] for o in outcomes], "expiredMarked": expired},
            )

            report = build_collection_report(
                job_id=job_id,
                started_at=started_at,
                finished_at=finished_at,
                district_outcomes=outcomes,
                request_stats=stats_dict,
                global_movies_count=len(self._enriched_movies_cache),
                enriched_movies_count=sum(
                    1 for m in self._enriched_movies_cache.values() if m.get("poster_url") or m.get("synopsis")
                ),
            )
            write_report_files(report, self.settings.reports_dir)
            health = compute_scraper_health(self.repo.conn)
            log_event(
                self.log,
                "info",
                "bms.job.done",
                job_id=job_id,
                status=job_status,
                showtimes=total_shows,
                theatres=total_theatres,
                movies=len(self._enriched_movies_cache),
                expired=expired,
            )
            return {"status": job_status, "jobId": job_id, "expiredMarked": expired, "report": report, "health": health}
        finally:
            self._run_lock.release()
