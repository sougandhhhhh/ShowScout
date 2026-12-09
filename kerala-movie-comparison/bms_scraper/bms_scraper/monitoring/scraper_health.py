"""SQLite-backed operational monitoring & telemetry aggregator."""
from __future__ import annotations

import sqlite3
from typing import Any, Dict, List

from ..config.districts import DEFAULT_KERALA_DISTRICTS


def compute_scraper_health(conn: sqlite3.Connection) -> Dict[str, Any]:
    bms_row = conn.execute("SELECT id FROM platforms WHERE code = 'bms'").fetchone()
    bms_id = int(bms_row["id"]) if bms_row else 1

    cov_rows = conn.execute(
        """SELECT district_slug, district_name, city_slug, region_codes_json, configured, status,
                  movies_discovered, theatres_discovered, showtimes_collected,
                  last_attempt_at, last_success_at, source_updated_at, last_error
           FROM bms_district_coverage"""
    ).fetchall()
    cov_map = {r["district_slug"]: dict(r) for r in cov_rows}

    db_counts = conn.execute(
        """SELECT d.slug AS district_slug,
                  COUNT(DISTINCT s.movie_id) AS db_movies,
                  COUNT(DISTINCT s.theatre_id) AS db_theatres,
                  SUM(CASE WHEN s.status = 'active' THEN 1 ELSE 0 END) AS db_active_showtimes,
                  SUM(CASE WHEN s.status = 'stale' THEN 1 ELSE 0 END) AS db_stale_showtimes,
                  MAX(s.fetched_at) AS latest_fetched_at
           FROM districts d
           LEFT JOIN showtimes s ON s.district_id = d.id AND s.platform_id = ?
           GROUP BY d.slug""",
        (bms_id,),
    ).fetchall()
    db_map = {r["district_slug"]: dict(r) for r in db_counts}

    districts: List[Dict[str, Any]] = []
    for cfg in DEFAULT_KERALA_DISTRICTS:
        c = cov_map.get(cfg.district_slug, {})
        d = db_map.get(cfg.district_slug, {})
        active_st = int(d.get("db_active_showtimes") or 0)
        status = c.get("status") or "not_tested"
        if status == "operational" and active_st == 0 and int(c.get("showtimes_collected") or 0) == 0:
            status = "no_data"
        districts.append({
            "district": cfg.district,
            "districtSlug": cfg.district_slug,
            "bmsSlug": cfg.bms_slug,
            "city": cfg.city,
            "regionCode": cfg.region_code,
            "status": status,
            "moviesDiscovered": max(int(d.get("db_movies") or 0), int(c.get("movies_discovered") or 0)),
            "theatresDiscovered": max(int(d.get("db_theatres") or 0), int(c.get("theatres_discovered") or 0)),
            "showtimesCollected": active_st or int(c.get("showtimes_collected") or 0),
            "staleShowtimes": int(d.get("db_stale_showtimes") or 0),
            "lastAttemptAt": c.get("last_attempt_at"),
            "lastSuccessAt": c.get("last_success_at") or d.get("latest_fetched_at"),
            "sourceUpdatedAt": c.get("source_updated_at"),
            "lastError": c.get("last_error"),
        })

    movies_active = int(conn.execute("SELECT COUNT(*) FROM bms_movie_registry WHERE status = 'active'").fetchone()[0])
    metadata_enriched = int(conn.execute("SELECT COUNT(*) FROM movie_metadata WHERE poster_url IS NOT NULL OR synopsis IS NOT NULL").fetchone()[0])
    theatres_active = int(conn.execute("SELECT COUNT(*) FROM bms_theatre_registry WHERE status = 'active'").fetchone()[0])
    theatres_with_coords = int(
        conn.execute(
            """SELECT COUNT(*) FROM theatres t
               JOIN bms_theatre_registry r ON r.theatre_id = t.id
               WHERE t.lat IS NOT NULL AND t.lng IS NOT NULL"""
        ).fetchone()[0]
    )
    showtimes_active = int(conn.execute("SELECT COUNT(*) FROM showtimes WHERE platform_id = ? AND status = 'active'", (bms_id,)).fetchone()[0])
    showtimes_stale = int(conn.execute("SELECT COUNT(*) FROM showtimes WHERE platform_id = ? AND status = 'stale'", (bms_id,)).fetchone()[0])

    current_job = conn.execute("SELECT * FROM scraper_jobs ORDER BY id DESC LIMIT 1").fetchone()
    last_success_job = conn.execute(
        "SELECT * FROM scraper_jobs WHERE status IN ('completed', 'partial') AND showtimes_count > 0 ORDER BY id DESC LIMIT 1"
    ).fetchone()
    agg = conn.execute(
        """SELECT COALESCE(SUM(requests_ok), 0) AS ok,
                  COALESCE(SUM(requests_failed), 0) AS fail,
                  COALESCE(SUM(retries), 0) AS retries,
                  COALESCE(SUM(blocked_count), 0) AS blocked,
                  COALESCE(SUM(parse_errors), 0) AS parse_errs
           FROM scraper_jobs WHERE id = (SELECT MAX(id) FROM scraper_jobs)"""
    ).fetchone()
    recent_jobs = [dict(r) for r in conn.execute("SELECT * FROM scraper_jobs ORDER BY id DESC LIMIT 10").fetchall()]
    recent_errors = [dict(r) for r in conn.execute("SELECT * FROM scraper_errors ORDER BY id DESC LIMIT 25").fetchall()]

    return {
        "provider": "bookmyshow",
        "totalConfiguredDistricts": len(DEFAULT_KERALA_DISTRICTS),
        "operationalDistrictsCount": sum(1 for d in districts if d["status"] == "operational"),
        "partialDistrictsCount": sum(1 for d in districts if d["status"] == "partially_operational"),
        "unavailableDistrictsCount": sum(1 for d in districts if d["status"] == "source_unavailable"),
        "noDataDistrictsCount": sum(1 for d in districts if d["status"] == "no_data"),
        "notTestedDistrictsCount": sum(1 for d in districts if d["status"] == "not_tested"),
        "incompleteDistricts": [d["districtSlug"] for d in districts if d["status"] != "operational"],
        "discoveredMoviesCount": movies_active,
        "enrichedMetadataCount": metadata_enriched,
        "discoveredTheatresCount": theatres_active,
        "theatresWithCoordsCount": theatres_with_coords,
        "collectedShowtimesCount": showtimes_active,
        "staleShowtimesCount": showtimes_stale,
        "lastSuccessfulSyncAt": last_success_job["finished_at"] if last_success_job else None,
        "currentJob": dict(current_job) if current_job else None,
        "successfulRequests": int(agg["ok"]) if agg else 0,
        "failedRequests": int(agg["fail"]) if agg else 0,
        "retries": int(agg["retries"]) if agg else 0,
        "blockedRequests": int(agg["blocked"]) if agg else 0,
        "parseErrors": int(agg["parse_errs"]) if agg else 0,
        "lastError": (recent_errors[0]["message"] if recent_errors else (current_job["last_error"] if current_job else None)),
        "recentJobs": recent_jobs,
        "recentErrors": recent_errors,
        "districts": districts,
    }
