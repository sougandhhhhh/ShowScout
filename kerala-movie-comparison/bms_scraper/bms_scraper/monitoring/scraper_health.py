"""SQLite-backed operational monitoring & telemetry aggregator."""
from __future__ import annotations

import sqlite3
from typing import Any, Dict, List

from ..config.districts import DEFAULT_KERALA_DISTRICTS, resolve_district_by_key
from ..core.parser import kerala_today_iso, kerala_tomorrow_iso, resolve_target_dates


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

    today_iso = conn.execute("SELECT strftime('%Y-%m-%d', 'now', '+5 hours', '+30 minutes')").fetchone()[0]
    tomorrow_iso = conn.execute("SELECT strftime('%Y-%m-%d', 'now', '+5 hours', '+30 minutes', '+1 day')").fetchone()[0]
    db_counts = conn.execute(
        """SELECT d.slug AS district_slug,
                  COUNT(DISTINCT s.movie_id) AS db_movies,
                  COUNT(DISTINCT s.theatre_id) AS db_theatres,
                  SUM(CASE WHEN s.status = 'active' THEN 1 ELSE 0 END) AS db_active_showtimes,
                  SUM(CASE WHEN s.status = 'active' AND s.show_date = ? THEN 1 ELSE 0 END) AS db_today_showtimes,
                  SUM(CASE WHEN s.status = 'active' AND s.show_date = ? THEN 1 ELSE 0 END) AS db_tomorrow_showtimes,
                  SUM(CASE WHEN s.status = 'active' AND s.screen IS NOT NULL THEN 1 ELSE 0 END) AS db_with_screen,
                  SUM(CASE WHEN s.status = 'stale' THEN 1 ELSE 0 END) AS db_stale_showtimes,
                  MAX(s.fetched_at) AS latest_fetched_at
           FROM districts d
           LEFT JOIN showtimes s ON s.district_id = d.id AND s.platform_id = ?
           GROUP BY d.slug""",
        (today_iso, tomorrow_iso, bms_id),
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
        with_scr = int(d.get("db_with_screen") or 0)
        tot_act = active_st or int(c.get("showtimes_collected") or 0)
        scr_status = (
            "available"
            if tot_act > 0 and with_scr == tot_act
            else ("partially_available" if with_scr > 0 else "unavailable")
        )
        districts.append({
            "district": cfg.district,
            "districtSlug": cfg.district_slug,
            "bmsSlug": cfg.bms_slug,
            "city": cfg.city,
            "regionCode": cfg.region_code,
            "status": status,
            "moviesDiscovered": max(int(d.get("db_movies") or 0), int(c.get("movies_discovered") or 0)),
            "theatresDiscovered": max(int(d.get("db_theatres") or 0), int(c.get("theatres_discovered") or 0)),
            "showtimesCollected": tot_act,
            "todayShowtimes": int(d.get("db_today_showtimes") or 0),
            "tomorrowShowtimes": int(d.get("db_tomorrow_showtimes") or 0),
            "withScreenCount": with_scr,
            "screenInformationStatus": scr_status,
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
    showtimes_today = int(conn.execute("SELECT COUNT(*) FROM showtimes WHERE platform_id = ? AND status = 'active' AND show_date = ?", (bms_id, today_iso)).fetchone()[0])
    showtimes_tomorrow = int(conn.execute("SELECT COUNT(*) FROM showtimes WHERE platform_id = ? AND status = 'active' AND show_date = ?", (bms_id, tomorrow_iso)).fetchone()[0])
    showtimes_with_screen = int(conn.execute("SELECT COUNT(*) FROM showtimes WHERE platform_id = ? AND status = 'active' AND screen IS NOT NULL", (bms_id,)).fetchone()[0])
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
        "todayShowtimesCount": showtimes_today,
        "tomorrowShowtimesCount": showtimes_tomorrow,
        "withScreenCount": showtimes_with_screen,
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


def browse_district_showtimes(
    conn: sqlite3.Connection,
    district_key: str,
    target_date: str | None = None,
) -> Dict[str, Any]:
    """Returns SQLite-backed live BMS theatres, movies & showtimes (with screen metadata) for a district."""
    cfg = resolve_district_by_key(district_key)
    bms_row = conn.execute("SELECT id FROM platforms WHERE code = 'bms'").fetchone()
    bms_id = int(bms_row["id"]) if bms_row else 1

    today_iso = kerala_today_iso()
    tomorrow_iso = kerala_tomorrow_iso()
    date_filter = resolve_target_dates([target_date])[0] if target_date else None

    sql = """
        SELECT s.id, s.show_date, s.show_time, s.language, s.format, s.format_raw,
               s.screen, s.sound_format, COALESCE(s.screen_information_status, CASE WHEN s.screen IS NOT NULL THEN 'available' ELSE 'unavailable' END) AS screen_info_status,
               s.price, s.price_max, s.currency, s.seat_availability, s.booking_url,
               s.external_movie_id, s.external_theatre_id, s.fetched_at, s.source_updated_at,
               m.id AS movie_db_id, m.name AS movie_title, m.poster_url, m.certification,
               t.id AS theatre_db_id, t.name AS theatre_name, t.address AS theatre_address,
               c.name AS city_name
        FROM showtimes s
        JOIN districts d ON d.id = s.district_id
        JOIN movies m ON m.id = s.movie_id
        JOIN theatres t ON t.id = s.theatre_id
        JOIN cities c ON c.id = s.city_id
        WHERE s.platform_id = ? AND d.slug = ? AND s.status = 'active' AND s.show_date >= ?
    """
    params: list[Any] = [bms_id, cfg.district_slug, today_iso]
    if date_filter:
        sql += " AND s.show_date = ?"
        params.append(date_filter)
    sql += " ORDER BY s.show_date ASC, t.name ASC, m.name ASC, s.show_time ASC"

    rows = conn.execute(sql, params).fetchall()
    theatres_map: Dict[str, Dict[str, Any]] = {}
    movies_map: Dict[str, Dict[str, Any]] = {}
    showtimes_out: List[Dict[str, Any]] = []
    latest_ts: str | None = None

    for r in rows:
        fetched = r["fetched_at"] or r["source_updated_at"]
        if fetched and (latest_ts is None or fetched > latest_ts):
            latest_ts = fetched
        tid = r["external_theatre_id"] or f"T-{r['theatre_db_id']}"
        mid = r["external_movie_id"] or f"M-{r['movie_db_id']}"
        if tid not in theatres_map:
            theatres_map[tid] = {
                "id": tid,
                "name": r["theatre_name"],
                "address": r["theatre_address"],
                "city": r["city_name"],
                "district": cfg.district,
                "districtSlug": cfg.district_slug,
                "source": "bookmyshow",
            }
        if mid not in movies_map:
            movies_map[mid] = {
                "id": mid,
                "title": r["movie_title"],
                "posterUrl": r["poster_url"],
                "certification": r["certification"],
            }
        showtimes_out.append({
            "id": r["id"],
            "movieId": mid,
            "movieTitle": r["movie_title"],
            "theatreId": tid,
            "theatreName": r["theatre_name"],
            "showDate": r["show_date"],
            "showTime": r["show_time"],
            "language": r["language"],
            "format": r["format"],
            "formatRaw": r["format_raw"],
            "screen": r["screen"],
            "soundFormat": r["sound_format"],
            "screenInformationStatus": r["screen_info_status"],
            "price": r["price"],
            "priceMax": r["price_max"],
            "currency": r["currency"] or "INR",
            "seatAvailability": r["seat_availability"],
            "bookingUrl": r["booking_url"],
            "source": "bookmyshow",
            "fetchedAt": fetched,
        })

    with_scr = sum(1 for s in showtimes_out if s["screenInformationStatus"] == "available")
    overall_scr_status = (
        "available" if showtimes_out and with_scr == len(showtimes_out)
        else ("partially_available" if with_scr > 0 else "unavailable")
    )

    return {
        "source": "bookmyshow",
        "district": cfg.district,
        "districtSlug": cfg.district_slug,
        "bmsSlug": cfg.bms_slug,
        "todayDate": today_iso,
        "tomorrowDate": tomorrow_iso,
        "selectedDate": date_filter,
        "lastUpdatedAt": latest_ts,
        "screenInformationStatus": overall_scr_status,
        "withScreenCount": with_scr,
        "theatres": list(theatres_map.values()),
        "movies": list(movies_map.values()),
        "showtimes": showtimes_out,
    }
