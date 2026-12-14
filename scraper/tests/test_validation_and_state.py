"""Offline tests for validation gates and disk-backed sync state store."""

from __future__ import annotations

from pathlib import Path

from engine.state_store import get_source_health, record_sync_run
from models import SourceHealthReport, SyncRunSummary
from validate_showscout import validate_and_report


def test_validate_and_report_detects_broken_ref() -> None:
    good_payload = {
        "generated_at": "2026-12-14T10:00:00+00:00",
        "cities": [
            {
                "city_slug": "kochi",
                "city_name": "Kochi",
                "district": "Ernakulam",
                "latitude": 9.931233,
                "longitude": 76.267304,
            }
        ],
        "theatres": [
            {
                "theatre_id": "PVMF",
                "name": "PVR: Lulu, Kochi",
                "primary_city_slug": "kochi",
                "address": "Edappally, Kochi",
                "latitude": 10.0261,
                "longitude": 76.3083,
            }
        ],
        "movies": [
            {
                "movie_id": "athimanoharam-et00524933",
                "title": "Athimanoharam",
                "languages": ["Malayalam"],
                "status": "coming_soon",
                "poster_url": "https://assets-in.bmscdn.com/test.jpg",
            }
        ],
        "showtimes": [],
    }
    assert validate_and_report(good_payload) is True

    bad_payload = dict(good_payload)
    bad_payload["showtimes"] = [
        {
            "show_id": "abc123",
            "date": "2026-12-24",
            "show_time": "06:30 PM",
            "start_at": "2026-12-24T18:30:00+05:30",
            "theatre_id": "MISSING_THEATRE",
            "movie_id": "athimanoharam-et00524933",
            "language": "Malayalam",
            "screen_format": "2D",
            "scraped_at": "2026-12-14T10:00:00+00:00",
        }
    ]
    assert validate_and_report(bad_payload) is False


def test_state_store_roundtrip(tmp_path: Path) -> None:
    state_file = tmp_path / "sync_status.json"
    summary = SyncRunSummary(
        run_id="run-1",
        started_at="2026-12-14T10:00:00+00:00",
        finished_at="2026-12-14T10:01:00+00:00",
        duration_seconds=60.0,
        total_cities=81,
        total_theatres=332,
        total_movies=43,
        total_showtimes=3751,
        sources=[
            SourceHealthReport(
                source="bms",
                mode="live",
                healthy=True,
                records_collected=2464,
                last_success_at="2026-12-14T10:01:00+00:00",
            )
        ],
    )
    record_sync_run(summary, path=state_file)
    health = get_source_health("bms", path=state_file)
    assert health is not None
    assert health.healthy is True
    assert health.records_collected == 2464
