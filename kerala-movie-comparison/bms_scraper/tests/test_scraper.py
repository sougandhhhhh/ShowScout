"""
24+ Mandatory Regression & Integration Tests for ShowScout BMS 14-District Scraper (Section 16).
"""
from __future__ import annotations

import json
import sqlite3
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
import requests

from bms_scraper.config.districts import (
    DEFAULT_KERALA_DISTRICTS,
    load_district_configs,
    resolve_district_by_key,
    validate_venue_belongs_to_district,
)
from bms_scraper.config.settings import ScraperSettings
from bms_scraper.core.error_handler import FetchStatus
from bms_scraper.core.parser import (
    BASE_URL,
    extract_initial_state,
    extract_screen_and_sound,
    kerala_today_iso,
    kerala_tomorrow_iso,
    parse_explore_movies,
    parse_movie_details,
    parse_showtimes,
    parse_venue_details,
    resolve_target_dates,
)
from bms_scraper.core.rate_limiter import RateLimiter
from bms_scraper.core.request_manager import RequestManager
from bms_scraper.core.retry_manager import RetryPolicy
from bms_scraper.core.session_manager import DistrictSessionManager
from bms_scraper.discovery.movie_discovery import discover_movies_for_district
from bms_scraper.discovery.showtime_discovery import collect_movie_showtimes_for_district
from bms_scraper.extractors.showtime_extractor import validate_and_build_showtime
from bms_scraper.extractors.theatre_extractor import extract_and_validate_theatre
from bms_scraper.monitoring.scraper_health import compute_scraper_health
from bms_scraper.scheduler.collection_jobs import BmsCollectionRunner
from bms_scraper.scheduler.scheduler import BmsBackgroundScheduler
from bms_scraper.storage.database import connect_sqlite
from bms_scraper.storage.repositories import ScraperRepository


def _html_state(state: dict, extra_body: str = "") -> str:
    return f"<html><head><title>BMS</title></head><body><script>window.__INITIAL_STATE__ = {json.dumps(state)};</script>{extra_body}</body></html>"


def _make_explore_state(movies: list[tuple[str, str, str]]) -> dict:
    cards = [
        {
            "id": code,
            "ctaUrl": f"/movies/kochi/{slug}/{code}",
            "image": {"url": f"https://assets-in.bmscdn.com/iedb/movies/{code}.jpg"},
            "text": [
                {"components": [{"text": title}]},
                {"components": [{"text": "UA"}]},
                {"components": [{"text": "Malayalam, English"}]},
            ],
        }
        for code, slug, title in movies
    ]
    return {"exploreApi": {"queries": {"q1": {"data": {"listings": [{"cards": cards}]}}}}}


def _make_showtime_state(
    *,
    show_date: str = "2099-12-20",
    venues: list[dict] | None = None,
    lang_map: dict | None = None,
    bookable_dates: list[str] | None = None,
) -> dict:
    v_items = venues or [
        {
            "additionalData": {"venueCode": "PVRL", "venueName": "PVR: LuLu Mall, Kochi", "isMTicketAvailable": True},
            "showtimesSections": [
                {
                    "title": "IMAX 2D",
                    "showtimes": [
                        {
                            "showTime": "06:30 PM",
                            "screenAttr": "IMAX 2D",
                            "priceList": [{"price": 220}, {"price": 450}],
                            "additionalData": {"availStatus": "3", "sessionId": "101"},
                        },
                        {
                            "showTime": "09:45 PM",
                            "screenAttr": "Dolby Atmos",
                            "priceList": [{"price": 240}, {"price": 480}],
                            "additionalData": {"availStatus": "2", "sessionId": "102"},
                        },
                    ],
                }
            ],
        },
        {
            "additionalData": {"venueCode": "SHEN", "venueName": "Shenoys: Kochi", "isMTicketAvailable": True},
            "showtimesSections": [
                {
                    "title": "2D",
                    "showtimes": [
                        {
                            "showTime": "04:00 PM",
                            "screenAttr": "2D",
                            "priceList": [{"price": 170}],
                            "additionalData": {"availStatus": "3", "sessionId": "201"},
                        }
                    ],
                }
            ],
        },
    ]

    widgets_fmt = []
    for lang, codes in (lang_map or {}).items():
        widgets_fmt.append({
            "text": lang,
            "data": [{"cta": {"additionalData": {"eventCode": c, "language": lang}}} for c in codes],
        })

    date_chips = [
        {"id": d.replace("-", ""), "styleId": "date-default"}
        for d in (bookable_dates or [show_date])
    ]

    return {
        "showtimesFunctionalApi": {
            "queries": {
                "fetchPrimaryDynamic-1": {
                    "data": {
                        "data": {
                            "metadata": {"analytics": {"show_date": show_date}},
                            "topStickyWidgets": [
                                {"type": "horizontal-block-list", "data": date_chips},
                                {"type": "horizontal-text-list", "data": [{"leftText": {"data": [{"components": [{"text": "Malayalam • 2D"}]}]}}]},
                            ],
                            "bottomSheetData": {"format-selector": {"widgets": widgets_fmt}},
                            "showtimeWidgets": [{"type": "groupList", "data": [{"type": "venueGroup", "data": v_items}]}],
                        }
                    }
                }
            }
        }
    }


def _fake_session_factory(route_handler):
    class FakeResp:
        def __init__(self, status_code: int, text: str, url: str):
            self.status_code = status_code
            self.text = text
            self.url = url

    class FakeSession:
        def __init__(self):
            self.headers = {}
            self.cookies = requests.cookies.RequestsCookieJar()
            self.closed = False

        def get(self, url: str, timeout: int = 15, allow_redirects: bool = True):
            return route_handler(self, url)

        def close(self):
            self.closed = True

    return lambda: FakeSession()


# 1 & 4: All 14 district mappings + Idukki/Trivandrum slugs
def test_01_04_all_14_districts_and_idukki_triv_mappings():
    configs = load_district_configs()
    assert len(configs) == 14
    by_slug = {c.district_slug: c.bms_slug for c in configs}
    assert by_slug == {
        "thiruvananthapuram": "triv",
        "kollam": "kollam",
        "pathanamthitta": "pathanamthitta",
        "alappuzha": "alappuzha",
        "kottayam": "kottayam",
        "idukki": "thodupuzha",
        "ernakulam": "kochi",
        "thrissur": "thrissur",
        "palakkad": "palakkad",
        "malappuram": "malappuram",
        "kozhikode": "kozhikode",
        "wayanad": "wayanad",
        "kannur": "kannur",
        "kasaragod": "kasaragod",
    }
    assert resolve_district_by_key("idukki").bms_slug == "thodupuzha"
    assert resolve_district_by_key("thiruvananthapuram").bms_slug == "triv"


# 2: Session isolation between Kochi and Trivandrum (prevents cookie bleed bug)
def test_02_session_isolation_kochi_to_trivandrum_no_cookie_bleed():
    kochi = resolve_district_by_key("kochi")
    triv = resolve_district_by_key("triv")
    observed_cookies_on_triv = []

    def handler(sess, url):
        if "kochi" in url:
            sess.cookies.set("Rgn", "KOCH")
            return SimpleNamespace(status_code=200, url=url, text=_html_state(_make_showtime_state()))
        observed_cookies_on_triv.append(dict(sess.cookies))
        # Simulate contaminated server bug returning Kochi theatre ONLY if Rgn=KOCH leaked!
        if sess.cookies.get("Rgn") == "KOCH":
            return SimpleNamespace(status_code=200, url=url, text=_html_state(_make_showtime_state()))
        triv_venues = [
            {
                "additionalData": {"venueCode": "TGNT", "venueName": "New Theatre: Trivandrum"},
                "showtimesSections": [{"title": "2D", "showtimes": [{"showTime": "06:30 PM", "priceList": [{"price": 200}], "additionalData": {"availStatus": "3"}}]}],
            }
        ]
        return SimpleNamespace(status_code=200, url=url, text=_html_state(_make_showtime_state(venues=triv_venues)))

    sm = DistrictSessionManager({"User-Agent": "Test"}, session_factory=_fake_session_factory(handler))
    rm = RequestManager(sm, RateLimiter(0, 0), RetryPolicy(0, 0))

    kochi_res = collect_movie_showtimes_for_district(rm, kochi, "ET00526481", "Test Movie", max_dates=1, allow_past_dates=True)
    triv_res = collect_movie_showtimes_for_district(rm, triv, "ET00526481", "Test Movie", max_dates=1, allow_past_dates=True)

    assert len(kochi_res.theatres) == 2
    assert "TGNT" in triv_res.theatres
    assert "PVRL" not in triv_res.theatres
    assert observed_cookies_on_triv == [{}]


# 3: Concurrent session isolation across threads + venue mismatch detector
def test_03_concurrent_session_isolation_and_venue_district_validator():
    sm = DistrictSessionManager({"User-Agent": "Test"})
    results = {}

    def worker(d):
        ctx = sm.get_context(d)
        ctx.session.cookies.set("region", d.bms_slug)
        time.sleep(0.02)
        results[d.district_slug] = (id(ctx.session), ctx.session.cookies.get("region"))

    with ThreadPoolExecutor(max_workers=6) as pool:
        for d in DEFAULT_KERALA_DISTRICTS[:6]:
            pool.submit(worker, d)

    session_ids = {v[0] for v in results.values()}
    assert len(session_ids) == 6
    for slug, (_sid, cookie_val) in results.items():
        d = resolve_district_by_key(slug)
        assert cookie_val == d.bms_slug

    # Even if corrupted HTML returned a Kochi venue for Trivandrum, validator catches & rejects it!
    triv = resolve_district_by_key("triv")
    ok, reason = validate_venue_belongs_to_district("Shenoys: Kochi", "MG Road, Ernakulam", triv)
    assert ok is False
    assert "Ernakulam" in reason

    # South Paravur (Kollam) and North Paravur (Ernakulam) share town name "Paravur" and must both be accepted for their respective district
    kollam = resolve_district_by_key("kollam")
    kochi = resolve_district_by_key("kochi")
    ok_kollam, _ = validate_venue_belongs_to_district("Ashok Cine House: Paravur", None, kollam)
    ok_kochi, _ = validate_venue_belongs_to_district("Surya Cinema: Paravur", None, kochi)
    ok_kochi_oo, _ = validate_venue_belongs_to_district("Shafaz Laser & Grand 4K Theatre North Paravoor", None, kochi)
    assert ok_kollam is True
    assert ok_kochi is True
    assert ok_kochi_oo is True


# 5 & 6: Dynamic movie discovery & metadata extraction
def test_05_06_movie_discovery_and_detail_extraction():
    explore_html = _html_state(_make_explore_state([("ET00912345", "kadal-kadha", "Kadal Kadha"), ("ET00912346", "test-two", "Test Two")]))
    detail_state = {
        "synopsisMoviesApi": {
            "queries": {
                "syn-1": {
                    "data": {
                        "seo": {"metaMovies": {"title": "Kadal Kadha - Movie | BMS", "description": "Coastal drama"}},
                        "bannerWidget": {
                            "bannerImageUrl": "https://cdn.example/banner.jpg",
                            "duration": "2h 18m",
                            "releaseDate": "2026-12-01",
                            "censor": "UA",
                            "ratings": {"score": 8.4, "votes": "12K"},
                            "multimedia": {
                                "objectData": {
                                    "imageUrl": "https://cdn.example/poster.jpg",
                                    "meta": {"languages": [{"description": "Malayalam"}], "videos": [{"title": "Trailer", "videoUrl": "https://youtu.be/abc"}]},
                                }
                            },
                        },
                        "widgets": [{"id": "cast-widget", "data": [{"title": "Actor A", "subtitle": "Lead"}]}],
                    }
                }
            }
        }
    }
    kochi = resolve_district_by_key("kochi")
    rm = RequestManager(
        DistrictSessionManager({"User-Agent": "Test"}, session_factory=_fake_session_factory(lambda s, u: SimpleNamespace(status_code=200, url=u, text=explore_html))),
        RateLimiter(0, 0),
        RetryPolicy(0, 0),
    )
    disc = discover_movies_for_district(rm, kochi)
    assert disc.status == "ok_data"
    assert [m["event_code"] for m in disc.movies] == ["ET00912345", "ET00912346"]

    det = parse_movie_details(detail_state, "ET00912345")
    assert det["title"] == "Kadal Kadha"
    assert det["poster_url"] == "https://cdn.example/poster.jpg"
    assert det["duration"] == "2h 18m"
    assert det["rating_score"] == 8.4
    assert det["cast"][0]["name"] == "Actor A"


# 7, 8, 9, 10, 11, 12: Theatre extraction, multi-venue, multi-showtimes, explicit date, pricing
def test_07_to_12_venue_details_multi_venue_multi_showtime_explicit_date_pricing():
    venue_detail_state = {
        "venueShowtimesFunctionalApi": {
            "queries": {
                "getVenueShowcaseDetails-CPCK": {
                    "data": {
                        "data": {
                            "venueCode": "CPCK",
                            "venueName": "Cinepolis: Centre Square, Kochi",
                            "venueAddress": "MG Road, Ernakulam, Kochi 682035",
                            "latitude": "9.977988",
                            "longitude": "76.283278",
                            "venueFacilities": {"facilities": [{"text": "Parking Facility"}, {"text": "Food Court"}]},
                        }
                    }
                }
            }
        }
    }
    vd = parse_venue_details(venue_detail_state, "CPCK")
    assert vd["latitude"] == pytest.approx(9.977988)
    assert vd["facilities"] == ["Parking Facility", "Food Court"]

    th_obj, _ = extract_and_validate_theatre("CPCK", "Cinepolis: Centre Square, Kochi", resolve_district_by_key("kochi"), latitude=vd["latitude"], longitude=vd["longitude"])
    assert th_obj["city"] == "Kochi"

    requested_urls = []

    def handler(sess, url):
        requested_urls.append(url)
        if "20991221" in url:
            st = _make_showtime_state(show_date="2099-12-21", bookable_dates=["20991220", "20991221"])
        else:
            st = _make_showtime_state(show_date="2099-12-20", bookable_dates=["20991220", "20991221"])
        return SimpleNamespace(status_code=200, url=url, text=_html_state(st))

    rm = RequestManager(DistrictSessionManager({"User-Agent": "Test"}, session_factory=_fake_session_factory(handler)), RateLimiter(0, 0), RetryPolicy(0, 0))
    res = collect_movie_showtimes_for_district(rm, resolve_district_by_key("kochi"), "ET00912345", "Test Film", max_dates=2, allow_past_dates=True)

    assert len(res.theatres) == 2  # Multiple venues
    assert len(res.showtimes) == 6  # 3 slots/day * 2 bookable dates
    assert any("20991221" in u for u in requested_urls)
    dates_seen = {s.show_date for s in res.showtimes}
    assert dates_seen == {"2099-12-20", "2099-12-21"}
    imax_slot = next(s for s in res.showtimes if s.show_time == "18:30" and s.show_date == "2099-12-20")
    assert imax_slot.price_min == 220.0
    assert imax_slot.price_max == 450.0


# 13, 14, 15, 24: Duplicate detection, SQLite persistence, District preservation, non-destructive recovery, invalid rejection
def test_13_14_15_24_db_persistence_dedup_recovery_and_validation():
    conn = connect_sqlite(":memory:")
    repo = ScraperRepository(conn)
    kochi = resolve_district_by_key("kochi")

    # Seed existing District by Zomato record that must NEVER be overwritten or deleted
    dist_id = int(conn.execute("SELECT id FROM platforms WHERE code = 'district'").fetchone()["id"])
    bms_id = repo.bms_platform_id()
    cid, did = repo._get_or_create_city("ernakulam", "Kochi")
    conn.execute("INSERT INTO movies (name, normalized_name, canonical_key) VALUES ('Existing District Film', 'existing district film', 'existing::ml')")
    d_mid = int(conn.execute("SELECT last_insert_rowid()").fetchone()[0])
    conn.execute("INSERT INTO theatres (name, normalized_name, city_id, district_id) VALUES ('Existing Cinema', 'existing cinema', ?, ?)", (cid, did))
    d_tid = int(conn.execute("SELECT last_insert_rowid()").fetchone()[0])
    conn.execute(
        "INSERT INTO showtimes (platform_id, movie_id, theatre_id, city_id, district_id, show_date, show_time, price, status) VALUES (?, ?, ?, ?, ?, '2099-12-25', '18:00', 190, 'active')",
        (dist_id, d_mid, d_tid, cid, did),
    )
    conn.commit()

    sh, err = validate_and_build_showtime(
        event_code="ET00912345",
        movie_title="New BMS Film",
        venue_code="PVRL",
        venue_name="PVR: LuLu Mall, Kochi",
        city="Kochi",
        district=kochi,
        show_date="2099-12-20",
        show_time="19:30",
        format_raw="2D",
        language="Malayalam",
        price_min=250.0,
        price_max=400.0,
        availability="AVAILABLE",
        booking_url="https://in.bookmyshow.com/buytickets/test",
        external_show_id="s1",
        screen=None,
        fetched_at="2026-12-09T10:00:00Z",
    )
    assert err is None and sh is not None

    movie_meta = {"event_code": "ET00912345", "title": "New BMS Film", "languages": ["Malayalam"], "poster_url": "https://cdn.example/p.jpg"}
    theatre_meta = {"external_theatre_id": "PVRL", "name": "PVR: LuLu Mall, Kochi", "city": "Kochi", "district": "Ernakulam", "district_slug": "ernakulam", "latitude": 10.02, "longitude": 76.3}

    c1 = repo.persist_district_collection(
        district=kochi, movies=[movie_meta], theatres=[theatre_meta], showtimes=[sh],
        district_status="operational", last_attempt_at="2026-12-09T10:00:00Z", last_success_at="2026-12-09T10:00:00Z", last_error=None,
    )
    assert c1["inserted"] == 1

    # Duplicate on re-ingest is skipped cleanly
    c2 = repo.persist_district_collection(
        district=kochi, movies=[movie_meta], theatres=[theatre_meta], showtimes=[sh],
        district_status="operational", last_attempt_at="2026-12-09T10:05:00Z", last_success_at="2026-12-09T10:05:00Z", last_error=None,
    )
    assert c2["inserted"] == 0 and c2["skipped"] == 1

    # Failed subsequent run never erases valid BMS rows or District rows
    repo.persist_district_collection(
        district=kochi, movies=[], theatres=[], showtimes=[],
        district_status="source_unavailable", last_attempt_at="2026-12-09T10:15:00Z", last_success_at=None, last_error="HTTP 403",
    )
    assert conn.execute("SELECT COUNT(*) FROM showtimes WHERE platform_id = ? AND status = 'active'", (bms_id,)).fetchone()[0] == 1
    assert conn.execute("SELECT COUNT(*) FROM showtimes WHERE platform_id = ? AND status = 'active'", (dist_id,)).fetchone()[0] == 1
    assert conn.execute("SELECT COUNT(*) FROM movie_theatres").fetchone()[0] == 1
    assert conn.execute("SELECT poster_url FROM movie_metadata WHERE event_code = 'ET00912345'").fetchone()[0] == "https://cdn.example/p.jpg"

    # Invalid data rejection
    bad1, b_err1 = validate_and_build_showtime(
        event_code="TMDB-123", movie_title="X", venue_code="V1", venue_name="Cine", city="Kochi", district=kochi,
        show_date="2099-12-20", show_time="19:30", format_raw="2D", language="Malayalam", price_min=None, price_max=None,
        availability=None, booking_url="https://in.bookmyshow.com", external_show_id=None, screen=None, fetched_at="2026-12-09T10:00:00Z",
    )
    assert bad1 is None and "event_code" in b_err1

    bad2, b_err2 = validate_and_build_showtime(
        event_code="ET00912345", movie_title="X", venue_code="V1", venue_name="Cine", city="Kochi", district=kochi,
        show_date="2020-01-01", show_time="19:30", format_raw="2D", language="Malayalam", price_min=None, price_max=None,
        availability=None, booking_url="https://in.bookmyshow.com", external_show_id=None, screen=None, fetched_at="2026-12-09T10:00:00Z",
    )
    assert bad2 is None and "Stale past show date" in b_err2


# 16, 17, 18, 19, 20: Retry, HTTP 403, HTTP 429, Timeout, Empty-result differentiation
def test_16_to_20_error_handling_403_429_timeout_retry_and_empty_diff():
    kochi = resolve_district_by_key("kochi")
    attempts = {"count": 0}

    def retry_then_ok(sess, url):
        attempts["count"] += 1
        if attempts["count"] == 1:
            return SimpleNamespace(status_code=502, url=url, text="Bad Gateway")
        return SimpleNamespace(status_code=200, url=url, text=_html_state(_make_explore_state([])))

    rm_retry = RequestManager(DistrictSessionManager({"User-Agent": "Test"}, session_factory=_fake_session_factory(retry_then_ok)), RateLimiter(0, 0), RetryPolicy(2, 0))
    res_empty = discover_movies_for_district(rm_retry, kochi)
    assert res_empty.status == "ok_empty"  # HTTP 200 with 0 movies -> ok_empty cleanly!
    assert attempts["count"] == 2
    assert rm_retry.stats.retries == 1

    # HTTP 403: ZERO retries!
    h403_calls = {"n": 0}
    def h403(sess, url):
        h403_calls["n"] += 1
        return SimpleNamespace(status_code=403, url=url, text="<html>Just a moment...</html>")

    rm_403 = RequestManager(DistrictSessionManager({"User-Agent": "Test"}, session_factory=_fake_session_factory(h403)), RateLimiter(0, 0), RetryPolicy(3, 0))
    r403 = discover_movies_for_district(rm_403, kochi)
    assert r403.status == "blocked"
    assert h403_calls["n"] == 1

    # HTTP 429: Bounded retry then explicit rate_limited status
    rm_429 = RequestManager(DistrictSessionManager({"User-Agent": "Test"}, session_factory=_fake_session_factory(lambda s, u: SimpleNamespace(status_code=429, url=u, text="Too many"))), RateLimiter(0, 0), RetryPolicy(1, 0))
    r429 = discover_movies_for_district(rm_429, kochi)
    assert r429.status == "rate_limited"
    assert rm_429.stats.retries == 1

    # Timeout: Bounded retry then explicit timeout status
    def timeout_fn(sess, url):
        raise requests.Timeout("timed out")
    rm_to = RequestManager(DistrictSessionManager({"User-Agent": "Test"}, session_factory=_fake_session_factory(timeout_fn)), RateLimiter(0, 0), RetryPolicy(1, 0))
    rto = discover_movies_for_district(rm_to, kochi)
    assert rto.status == "timeout"


# 21, 22, 23: Interrupted-job recovery, scheduler execution, partial district failure isolation
def test_21_22_23_interrupted_recovery_scheduler_and_partial_district_failure(tmp_path):
    conn = connect_sqlite(":memory:")
    repo = ScraperRepository(conn)
    stalled_id = repo.start_job("full", "all")
    recovered = repo.recover_interrupted_jobs()
    assert recovered >= 1
    assert conn.execute("SELECT status FROM scraper_jobs WHERE id = ?", (stalled_id,)).fetchone()["status"] == "interrupted"

    def partial_handler(sess, url):
        if "explore/movies-triv" in url:
            return SimpleNamespace(status_code=403, url=url, text="Just a moment")
        if "explore/movies-kochi" in url:
            return SimpleNamespace(status_code=200, url=url, text=_html_state(_make_explore_state([("ET00912345", "kadal-kadha", "Kadal Kadha")])))
        if "showtimes-kochi" in url:
            return SimpleNamespace(status_code=200, url=url, text=_html_state(_make_showtime_state()))
        return SimpleNamespace(status_code=200, url=url, text="<html></html>")

    settings = ScraperSettings(min_delay_sec=0, jitter_sec=0, max_retries=0, enrich_movie_details=False, enrich_venue_details=False, max_dates_per_movie=1, reports_dir=tmp_path)
    sm = DistrictSessionManager(settings.default_headers, session_factory=_fake_session_factory(partial_handler))
    runner = BmsCollectionRunner(settings, repo, session_manager=sm)
    runner.rate_limiter = RateLimiter(0, 0)
    runner.retry_policy = RetryPolicy(0, 0)
    runner.request_manager = RequestManager(sm, runner.rate_limiter, runner.retry_policy)

    # Mock write_report_files destination inside temp dir or disable file side effects by overriding reports_dir
    out = runner.run_collection(mode="full", districts=["triv", "kochi"], concurrency=2)
    assert out["status"] == "partial"  # Trivandrum failed 403, Kochi completed cleanly!
    kochi_rep = next(d for d in out["report"]["districts"] if d["districtSlug"] == "ernakulam")
    triv_rep = next(d for d in out["report"]["districts"] if d["districtSlug"] == "thiruvananthapuram")
    assert kochi_rep["completeness"] == "VERIFIED"
    assert kochi_rep["showtimesCollected"] == 3
    assert triv_rep["completeness"] == "FAILED"

    health = compute_scraper_health(conn)
    assert health["operationalDistrictsCount"] == 1
    assert health["unavailableDistrictsCount"] == 1

    # Scheduler triggers full cycle cleanly with today + tomorrow dates
    sched = BmsBackgroundScheduler(settings, runner)
    sched.runner = MagicMock()
    ran = sched.run_pending_cycle(now_monotonic=settings.reconcile_interval_min * 60 + 10)
    assert ran == ["full"]
    sched.runner.run_collection.assert_called_once_with(
        mode="full",
        target_dates=[kerala_today_iso(), kerala_tomorrow_iso()],
    )


def test_25_screen_extraction_two_day_ist_rollover_and_booking_url():
    # Reject format/sound strings from being labeled as auditorium names
    scr1, snd1, st1 = extract_screen_and_sound("3D", "3D", "PVR: Lulu, Kochi")
    assert scr1 is None and st1 == "unavailable"

    scr2, snd2, st2 = extract_screen_and_sound("DOLBY ATMOS", "4K DOLBY ATMOS", "Ariesplex")
    assert scr2 is None and snd2 == "Dolby Atmos" and st2 == "unavailable"

    scr3, snd3, st3 = extract_screen_and_sound("SCREEN 2 2K ATMOS", "2K", "Vanitha Cineplex")
    assert scr3 == "SCREEN 2 2K ATMOS" and snd3 == "Dolby Atmos" and st3 == "available"

    # Two-day IST date resolution
    dates = resolve_target_dates(["today", "tomorrow"])
    assert dates == [kerala_today_iso(), kerala_tomorrow_iso()]
    assert dates[0] != dates[1]

    # Booking URL validation rejects unsafe schemes
    kochi = resolve_district_by_key("kochi")
    bad_show, bad_err = validate_and_build_showtime(
        event_code="ET00526481",
        movie_title="Test",
        venue_code="PVRL",
        venue_name="PVR Lulu",
        city="Kochi",
        district=kochi,
        show_date=dates[0],
        show_time="10:30 AM",
        format_raw="3D",
        language="Malayalam",
        price_min=200.0,
        price_max=200.0,
        availability="AVAILABLE",
        booking_url="javascript:alert(1)",
        external_show_id="123",
        screen="IMAX",
        fetched_at="2026-12-09T10:00:00Z",
        allow_past_dates=True,
    )
    assert bad_show is None and "Invalid booking URL" in (bad_err or "")

    # Midnight IST rollover expires past showtimes & triggers refresh
    conn = connect_sqlite(":memory:")
    repo = ScraperRepository(conn)
    settings = ScraperSettings(min_delay_sec=0, jitter_sec=0)
    sched = BmsBackgroundScheduler(settings, BmsCollectionRunner(settings, repo))
    sched.runner = MagicMock()
    sched._last_run["full"] = 10_000.0
    sched._last_run["movies"] = 10_000.0
    sched._last_run["theatres"] = 10_000.0
    ran_rollover = sched.run_pending_cycle(now_monotonic=10_010.0, current_ist_date="2099-01-02")
    assert "showtimes" in ran_rollover and "tomorrow" in ran_rollover
    sched.runner.repo.expire_past_bms_showtimes.assert_called_once_with("2099-01-02")
