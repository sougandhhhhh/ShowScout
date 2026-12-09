"""
SQLite repositories implementing transactional upserts, deduplication,
movie_metadata, movie_theatres, showtimes, scraper_jobs, and interrupted-job recovery.
Preserves all existing District records cleanly.
"""
from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional

from ..config.districts import DistrictConfig
from ..extractors.showtime_extractor import ValidatedShowtime
from .database import db_write_lock
from .deduplication import normalize_name, normalize_slug


def _utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


class ScraperRepository:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self.conn = conn

    def bms_platform_id(self) -> int:
        row = self.conn.execute("SELECT id FROM platforms WHERE code = 'bms'").fetchone()
        if not row:
            raise RuntimeError("Missing 'bms' row in platforms table")
        return int(row["id"])

    def recover_interrupted_jobs(self) -> int:
        now = _utc_now()
        with db_write_lock():
            cur = self.conn.execute(
                """UPDATE scraper_jobs
                   SET status = 'interrupted',
                       finished_at = ?,
                       last_error = COALESCE(last_error, 'Process terminated before completion; eligible for resume.')
                   WHERE status = 'running'""",
                (now,),
            )
            cur2 = self.conn.execute(
                """UPDATE collection_runs
                   SET status = 'failed',
                       finished_at = ?,
                       error_summary = 'Interrupted scraper run recovered on startup.'
                   WHERE platform_id = ? AND status = 'running'""",
                (now, self.bms_platform_id()),
            )
            self.conn.commit()
            return int(cur.rowcount or 0) + int(cur2.rowcount or 0)

    def start_job(self, job_type: str, district_slug: Optional[str] = None) -> int:
        now = _utc_now()
        with db_write_lock():
            cur = self.conn.execute(
                "INSERT INTO scraper_jobs (job_type, district_slug, status, started_at) VALUES (?, ?, 'running', ?)",
                (job_type, district_slug, now),
            )
            self.conn.commit()
            return int(cur.lastrowid)

    def finish_job(
        self,
        job_id: int,
        *,
        status: str,
        movies_count: int = 0,
        theatres_count: int = 0,
        showtimes_count: int = 0,
        requests_ok: int = 0,
        requests_failed: int = 0,
        retries: int = 0,
        blocked_count: int = 0,
        parse_errors: int = 0,
        last_error: Optional[str] = None,
        checkpoint: Optional[Dict[str, Any]] = None,
    ) -> None:
        now = _utc_now()
        with db_write_lock():
            self.conn.execute(
                """UPDATE scraper_jobs
                   SET status = ?, finished_at = ?, movies_count = ?, theatres_count = ?, showtimes_count = ?,
                       requests_ok = ?, requests_failed = ?, retries = ?, blocked_count = ?, parse_errors = ?,
                       last_error = ?, checkpoint_json = ?
                   WHERE id = ?""",
                (
                    status,
                    now,
                    movies_count,
                    theatres_count,
                    showtimes_count,
                    requests_ok,
                    requests_failed,
                    retries,
                    blocked_count,
                    parse_errors,
                    last_error[:500] if last_error else None,
                    json.dumps(checkpoint) if checkpoint is not None else None,
                    job_id,
                ),
            )
            self.conn.commit()

    def record_error(
        self,
        *,
        job_id: Optional[int],
        district_slug: Optional[str],
        stage: str,
        error_type: str,
        message: str,
        url: Optional[str] = None,
    ) -> None:
        with db_write_lock():
            self.conn.execute(
                """INSERT INTO scraper_errors (job_id, district_slug, stage, error_type, url, message)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (job_id, district_slug, stage, error_type, (url or "")[:1000] or None, message[:1000]),
            )
            self.conn.commit()

    def _get_or_create_city(self, district_slug: str, city_name: str) -> tuple[int, int]:
        dist_row = self.conn.execute(
            "SELECT id, name FROM districts WHERE slug = ?", (district_slug,)
        ).fetchone()
        if not dist_row:
            raise ValueError(f"District missing from districts table: {district_slug}")
        district_id = int(dist_row["id"])
        clean_city = city_name.strip() or dist_row["name"]
        row = self.conn.execute(
            "SELECT id FROM cities WHERE district_id = ? AND LOWER(name) = LOWER(?)",
            (district_id, clean_city),
        ).fetchone()
        if row:
            return int(row["id"]), district_id
        slug = normalize_slug(clean_city)
        cur = self.conn.execute(
            "INSERT OR IGNORE INTO cities (name, slug, district_id, state) VALUES (?, ?, ?, 'Kerala')",
            (clean_city, slug, district_id),
        )
        if cur.lastrowid:
            return int(cur.lastrowid), district_id
        row2 = self.conn.execute(
            "SELECT id FROM cities WHERE district_id = ? AND LOWER(name) = LOWER(?)",
            (district_id, clean_city),
        ).fetchone()
        return int(row2["id"]), district_id

    def upsert_movie(self, movie_data: Dict[str, Any], bms_platform_id: int, now_iso: Optional[str] = None) -> int:
        now = now_iso or _utc_now()
        code = movie_data["event_code"].upper()
        title = (movie_data.get("title") or code).strip()
        norm = normalize_name(title)
        langs = movie_data.get("languages") or []
        primary_lang = langs[0] if langs else None

        # Check existing BMS alias by external_id first (stable BMS movie ID deduplication)
        alias = self.conn.execute(
            "SELECT movie_id FROM movie_aliases WHERE platform_id = ? AND external_id = ?",
            (bms_platform_id, code),
        ).fetchone()
        if alias:
            movie_id = int(alias["movie_id"])
            self.conn.execute(
                """UPDATE movies
                   SET poster_url = COALESCE(NULLIF(?, ''), poster_url),
                       synopsis = COALESCE(NULLIF(?, ''), synopsis),
                       certification = COALESCE(NULLIF(?, ''), certification),
                       last_seen = ?,
                       is_active = 1,
                       updated_at = ?
                   WHERE id = ?""",
                (
                    movie_data.get("poster_url"),
                    movie_data.get("synopsis"),
                    movie_data.get("censor_rating"),
                    now,
                    now,
                    movie_id,
                ),
            )
        else:
            existing_mv = self.conn.execute(
                "SELECT id FROM movies WHERE normalized_name = ? AND (IFNULL(language, '') = IFNULL(?, '') OR language IS NULL) LIMIT 1",
                (norm, primary_lang),
            ).fetchone()
            if existing_mv:
                movie_id = int(existing_mv["id"])
            else:
                canonical_key = f"{norm}::{(primary_lang or '').lower()}"
                cur = self.conn.execute(
                    """INSERT OR IGNORE INTO movies
                       (name, normalized_name, language, canonical_key, raw_titles_json, poster_url, synopsis, genres_json, certification, cast_json, last_seen, first_seen_at, updated_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        title,
                        norm,
                        primary_lang,
                        canonical_key,
                        json.dumps([title]),
                        movie_data.get("poster_url"),
                        movie_data.get("synopsis"),
                        json.dumps(movie_data.get("genres") or []),
                        movie_data.get("censor_rating"),
                        json.dumps(movie_data.get("cast") or []),
                        now,
                        now,
                        now,
                    ),
                )
                if cur.lastrowid:
                    movie_id = int(cur.lastrowid)
                else:
                    movie_id = int(
                        self.conn.execute(
                            "SELECT id FROM movies WHERE canonical_key = ? OR normalized_name = ? LIMIT 1",
                            (canonical_key, norm),
                        ).fetchone()["id"]
                    )
            self.conn.execute(
                """INSERT OR IGNORE INTO movie_aliases
                   (movie_id, platform_id, external_id, raw_name, normalized_name, match_method, confidence, confirmed, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, 'bms_event_code', 1.0, 1, ?, ?)""",
                (movie_id, bms_platform_id, code, title, norm, now, now),
            )

        self.conn.execute(
            """INSERT INTO bms_movie_registry
               (event_code, movie_id, title, slug, language, formats_json, discovery_source, status, first_seen_at, last_seen_at)
               VALUES (?, ?, ?, ?, ?, ?, 'bms_scraper_v2', 'active', ?, ?)
               ON CONFLICT(event_code) DO UPDATE SET
                 movie_id = excluded.movie_id,
                 title = COALESCE(NULLIF(excluded.title, ''), bms_movie_registry.title),
                 language = COALESCE(excluded.language, bms_movie_registry.language),
                 status = 'active',
                 last_seen_at = excluded.last_seen_at""",
            (code, movie_id, title, movie_data.get("slug") or "", primary_lang, json.dumps(movie_data.get("formats") or []), now, now),
        )

        self.conn.execute(
            """INSERT INTO movie_metadata
               (event_code, movie_id, title, original_title, synopsis, poster_url, banner_url,
                release_date, duration, censor_rating, rating_score, rating_votes,
                genres_json, languages_json, cast_json, crew_json, trailers_json, detail_url, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(event_code) DO UPDATE SET
                 movie_id = excluded.movie_id,
                 title = COALESCE(NULLIF(excluded.title, ''), movie_metadata.title),
                 original_title = COALESCE(excluded.original_title, movie_metadata.original_title),
                 synopsis = COALESCE(excluded.synopsis, movie_metadata.synopsis),
                 poster_url = COALESCE(excluded.poster_url, movie_metadata.poster_url),
                 banner_url = COALESCE(excluded.banner_url, movie_metadata.banner_url),
                 release_date = COALESCE(excluded.release_date, movie_metadata.release_date),
                 duration = COALESCE(excluded.duration, movie_metadata.duration),
                 censor_rating = COALESCE(excluded.censor_rating, movie_metadata.censor_rating),
                 rating_score = COALESCE(excluded.rating_score, movie_metadata.rating_score),
                 rating_votes = COALESCE(excluded.rating_votes, movie_metadata.rating_votes),
                 genres_json = CASE WHEN excluded.genres_json <> '[]' THEN excluded.genres_json ELSE movie_metadata.genres_json END,
                 languages_json = CASE WHEN excluded.languages_json <> '[]' THEN excluded.languages_json ELSE movie_metadata.languages_json END,
                 cast_json = CASE WHEN excluded.cast_json <> '[]' THEN excluded.cast_json ELSE movie_metadata.cast_json END,
                 crew_json = CASE WHEN excluded.crew_json <> '[]' THEN excluded.crew_json ELSE movie_metadata.crew_json END,
                 trailers_json = CASE WHEN excluded.trailers_json <> '[]' THEN excluded.trailers_json ELSE movie_metadata.trailers_json END,
                 detail_url = COALESCE(excluded.detail_url, movie_metadata.detail_url),
                 updated_at = excluded.updated_at""",
            (
                code,
                movie_id,
                title,
                movie_data.get("original_title"),
                movie_data.get("synopsis"),
                movie_data.get("poster_url"),
                movie_data.get("banner_url"),
                movie_data.get("release_date"),
                movie_data.get("duration"),
                movie_data.get("censor_rating"),
                movie_data.get("rating_score"),
                movie_data.get("rating_votes"),
                json.dumps(movie_data.get("genres") or []),
                json.dumps(langs),
                json.dumps(movie_data.get("cast") or []),
                json.dumps(movie_data.get("crew") or []),
                json.dumps(movie_data.get("trailers") or []),
                movie_data.get("detail_url"),
                now,
            ),
        )
        return movie_id

    def upsert_theatre(self, theatre_data: Dict[str, Any], bms_platform_id: int, now_iso: Optional[str] = None) -> tuple[int, int, int]:
        now = now_iso or _utc_now()
        code = theatre_data["external_theatre_id"].upper()
        name = theatre_data["name"].strip()
        norm = normalize_name(name)
        city_id, district_id = self._get_or_create_city(theatre_data["district_slug"], theatre_data["city"])

        alias = self.conn.execute(
            "SELECT theatre_id FROM theatre_aliases WHERE platform_id = ? AND external_id = ?",
            (bms_platform_id, code),
        ).fetchone()
        if alias:
            theatre_id = int(alias["theatre_id"])
            self.conn.execute(
                """UPDATE theatres
                   SET address = COALESCE(NULLIF(?, ''), address),
                       lat = COALESCE(?, lat),
                       lng = COALESCE(?, lng),
                       formats_json = CASE WHEN ? <> '[]' THEN ? ELSE formats_json END,
                       facilities_json = CASE WHEN ? <> '[]' THEN ? ELSE facilities_json END,
                       detail_url = COALESCE(NULLIF(?, ''), detail_url),
                       last_seen = ?,
                       updated_at = ?
                   WHERE id = ?""",
                (
                    theatre_data.get("address"),
                    theatre_data.get("latitude"),
                    theatre_data.get("longitude"),
                    json.dumps(theatre_data.get("formats") or []),
                    json.dumps(theatre_data.get("formats") or []),
                    json.dumps(theatre_data.get("facilities") or []),
                    json.dumps(theatre_data.get("facilities") or []),
                    theatre_data.get("detail_url"),
                    now,
                    now,
                    theatre_id,
                ),
            )
        else:
            existing_th = self.conn.execute(
                "SELECT id FROM theatres WHERE normalized_name = ? AND city_id = ? LIMIT 1",
                (norm, city_id),
            ).fetchone()
            if existing_th:
                theatre_id = int(existing_th["id"])
            else:
                cur = self.conn.execute(
                    """INSERT OR IGNORE INTO theatres
                       (name, normalized_name, city_id, district_id, address, lat, lng,
                        district_confidence, source_url, formats_json, facilities_json, detail_url, last_seen, created_at, updated_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, 'verified_bms_district', ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        name,
                        norm,
                        city_id,
                        district_id,
                        theatre_data.get("address"),
                        theatre_data.get("latitude"),
                        theatre_data.get("longitude"),
                        theatre_data.get("detail_url"),
                        json.dumps(theatre_data.get("formats") or []),
                        json.dumps(theatre_data.get("facilities") or []),
                        theatre_data.get("detail_url"),
                        now,
                        now,
                        now,
                    ),
                )
                if cur.lastrowid:
                    theatre_id = int(cur.lastrowid)
                else:
                    theatre_id = int(
                        self.conn.execute(
                            "SELECT id FROM theatres WHERE normalized_name = ? AND city_id = ? LIMIT 1",
                            (norm, city_id),
                        ).fetchone()["id"]
                    )

            self.conn.execute(
                """INSERT OR IGNORE INTO theatre_aliases
                   (theatre_id, platform_id, external_id, raw_name, normalized_name, city_id, match_method, confidence, confirmed, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, 'bms_venue_code', 1.0, 1, ?, ?)""",
                (theatre_id, bms_platform_id, code, name, norm, city_id, now, now),
            )

        self.conn.execute(
            """INSERT INTO bms_theatre_registry
               (external_theatre_id, theatre_id, raw_name, city, district, district_slug, location_raw, discovery_source, status, first_seen_at, last_seen_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'bms_scraper_v2', 'active', ?, ?)
               ON CONFLICT(external_theatre_id) DO UPDATE SET
                 theatre_id = excluded.theatre_id,
                 raw_name = excluded.raw_name,
                 city = COALESCE(excluded.city, bms_theatre_registry.city),
                 status = 'active',
                 last_seen_at = excluded.last_seen_at""",
            (
                code,
                theatre_id,
                name,
                theatre_data["city"],
                theatre_data["district"],
                theatre_data["district_slug"],
                theatre_data.get("address") or theatre_data["city"],
                now,
                now,
            ),
        )
        return theatre_id, city_id, district_id

    def persist_district_collection(
        self,
        *,
        district: DistrictConfig,
        movies: Iterable[Dict[str, Any]],
        theatres: Iterable[Dict[str, Any]],
        showtimes: Iterable[ValidatedShowtime],
        district_status: str,
        last_attempt_at: str,
        last_success_at: Optional[str],
        last_error: Optional[str],
        run_id: Optional[int] = None,
    ) -> Dict[str, int]:
        """Atomically persists one district's movies, theatres, movie_theatres & showtimes."""
        bms_id = self.bms_platform_id()
        now = _utc_now()
        counts = {"inserted": 0, "updated": 0, "skipped": 0}
        movie_ids_by_code: Dict[str, int] = {}
        theatre_ids_by_code: Dict[str, tuple[int, int, int]] = {}

        with db_write_lock():
            for mv in movies:
                mid = self.upsert_movie(mv, bms_id, now)
                movie_ids_by_code[mv["event_code"].upper()] = mid

            for th in theatres:
                tids = self.upsert_theatre(th, bms_id, now)
                theatre_ids_by_code[th["external_theatre_id"].upper()] = tids

            for sh in showtimes:
                if sh.external_movie_id not in movie_ids_by_code:
                    movie_ids_by_code[sh.external_movie_id] = self.upsert_movie(
                        {"event_code": sh.external_movie_id, "title": sh.movie_title, "languages": [sh.language]},
                        bms_id,
                        now,
                    )
                if sh.external_theatre_id not in theatre_ids_by_code:
                    theatre_ids_by_code[sh.external_theatre_id] = self.upsert_theatre(
                        {
                            "external_theatre_id": sh.external_theatre_id,
                            "name": sh.theatre_name,
                            "city": sh.city,
                            "district": sh.district,
                            "district_slug": sh.district_slug,
                        },
                        bms_id,
                        now,
                    )

                mid = movie_ids_by_code[sh.external_movie_id]
                tid, cid, did = theatre_ids_by_code[sh.external_theatre_id]

                self.conn.execute(
                    """INSERT INTO movie_theatres (movie_id, theatre_id, district_id, platform_id, first_seen_at, last_seen_at)
                       VALUES (?, ?, ?, ?, ?, ?)
                       ON CONFLICT(movie_id, theatre_id, platform_id) DO UPDATE SET last_seen_at = excluded.last_seen_at""",
                    (mid, tid, did, bms_id, now, now),
                )

                existing = self.conn.execute(
                    """SELECT id, price, price_max, seat_availability, booking_url, source_updated_at, status
                       FROM showtimes
                       WHERE platform_id = ? AND theatre_id = ? AND movie_id = ? AND show_date = ? AND show_time = ?
                         AND IFNULL(language, '') = IFNULL(?, '') AND IFNULL(format, '') = IFNULL(?, '')
                         AND IFNULL(screen, '') = IFNULL(?, '')""",
                    (bms_id, tid, mid, sh.show_date, sh.show_time, sh.language, sh.format, sh.screen),
                ).fetchone()

                if not existing:
                    cur = self.conn.execute(
                        """INSERT INTO showtimes
                           (platform_id, movie_id, theatre_id, city_id, district_id, show_date, show_time,
                            language, format, format_raw, screen, sound_format, screen_information_status,
                            price, price_max, currency, seat_availability,
                            booking_url, external_show_id, provider, source_type, source_updated_at,
                            external_movie_id, external_theatre_id, status, fetched_at, first_seen_at, last_seen_at, last_run_id)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'bookmyshow', 'bms_scraper_v2', ?, ?, ?, 'active', ?, ?, ?, ?)""",
                        (
                            bms_id,
                            mid,
                            tid,
                            cid,
                            did,
                            sh.show_date,
                            sh.show_time,
                            sh.language,
                            sh.format,
                            sh.format_raw,
                            sh.screen,
                            sh.sound_format,
                            sh.screen_information_status,
                            sh.price_min,
                            sh.price_max,
                            sh.currency,
                            sh.seat_availability,
                            sh.booking_url,
                            sh.external_show_id,
                            sh.fetched_at,
                            sh.external_movie_id,
                            sh.external_theatre_id,
                            sh.fetched_at,
                            now,
                            now,
                            run_id,
                        ),
                    )
                    counts["inserted"] += 1
                    if sh.price_min is not None and run_id is not None:
                        self.conn.execute(
                            "INSERT OR IGNORE INTO price_history (showtime_id, run_id, price, observed_at) VALUES (?, ?, ?, ?)",
                            (int(cur.lastrowid), run_id, sh.price_min, now),
                        )
                else:
                    # Never overwrite a newer valid record with older data
                    prev_ts = existing["source_updated_at"] or ""
                    if prev_ts and sh.fetched_at < prev_ts:
                        counts["skipped"] += 1
                        continue
                    changed = (
                        existing["price"] != sh.price_min
                        or existing["price_max"] != sh.price_max
                        or existing["seat_availability"] != sh.seat_availability
                        or existing["status"] == "stale"
                    )
                    self.conn.execute(
                        """UPDATE showtimes
                           SET price = ?, price_max = ?, seat_availability = ?, booking_url = ?,
                               external_show_id = COALESCE(?, external_show_id),
                               screen = COALESCE(?, screen),
                               sound_format = COALESCE(?, sound_format),
                               screen_information_status = ?,
                               provider = 'bookmyshow',
                               source_type = 'bms_scraper_v2',
                               source_updated_at = ?,
                               external_movie_id = ?,
                               external_theatre_id = ?,
                               status = 'active',
                               fetched_at = ?,
                               last_seen_at = ?,
                               last_run_id = COALESCE(?, last_run_id)
                           WHERE id = ?""",
                        (
                            sh.price_min,
                            sh.price_max,
                            sh.seat_availability,
                            sh.booking_url,
                            sh.external_show_id,
                            sh.screen,
                            sh.sound_format,
                            sh.screen_information_status,
                            sh.fetched_at,
                            sh.external_movie_id,
                            sh.external_theatre_id,
                            sh.fetched_at,
                            now,
                            run_id,
                            int(existing["id"]),
                        ),
                    )
                    if changed:
                        counts["updated"] += 1
                        if sh.price_min is not None and run_id is not None:
                            self.conn.execute(
                                "INSERT OR IGNORE INTO price_history (showtime_id, run_id, price, observed_at) VALUES (?, ?, ?, ?)",
                                (int(existing["id"]), run_id, sh.price_min, now),
                            )
                    else:
                        counts["skipped"] += 1

            showtime_list = list(showtimes)
            uniq_movies = len({s.external_movie_id for s in showtime_list}) or len(list(movies))
            uniq_theatres = len({s.external_theatre_id for s in showtime_list}) or len(list(theatres))
            self.conn.execute(
                """UPDATE bms_district_coverage
                   SET status = ?,
                       movies_discovered = CASE WHEN ? > 0 THEN ? ELSE movies_discovered END,
                       theatres_discovered = CASE WHEN ? > 0 THEN ? ELSE theatres_discovered END,
                       showtimes_collected = CASE WHEN ? > 0 THEN ? ELSE showtimes_collected END,
                       last_attempt_at = ?,
                       last_success_at = COALESCE(?, last_success_at),
                       source_updated_at = COALESCE(?, source_updated_at),
                       last_error = ?
                   WHERE district_slug = ?""",
                (
                    district_status,
                    uniq_movies,
                    uniq_movies,
                    uniq_theatres,
                    uniq_theatres,
                    len(showtime_list),
                    len(showtime_list),
                    last_attempt_at,
                    last_success_at,
                    last_success_at,
                    last_error,
                    district.district_slug,
                ),
            )
            self.conn.commit()

        return counts

    def expire_past_bms_showtimes(self, today_iso: str) -> int:
        bms_id = self.bms_platform_id()
        with db_write_lock():
            cur = self.conn.execute(
                "UPDATE showtimes SET status = 'stale' WHERE platform_id = ? AND status = 'active' AND show_date < ?",
                (bms_id, today_iso),
            )
            self.conn.commit()
            return int(cur.rowcount or 0)
