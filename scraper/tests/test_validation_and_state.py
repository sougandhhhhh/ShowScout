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


def test_location_validation_swaps_duplicates_and_verified_coords() -> None:
    from merge_kerala_sources import fix_cities_and_physical_locations, resolve_district_from_pin

    assert resolve_district_from_pin("670645") == "Wayanad"
    assert resolve_district_from_pin("686673") == "Ernakulam"
    assert resolve_district_from_pin("679332") == "Malappuram"
    assert resolve_district_from_pin("673123") == "Wayanad"
    assert resolve_district_from_pin("679591") == "Malappuram"

    cities = [
        {"city_slug": "ponnani", "city_name": "Ponnani", "district": "Malappuram", "latitude": 10.7677, "longitude": 75.9259},
        {"city_slug": "mananthavady", "city_name": "Mananthavady", "district": "Wayanad", "latitude": 11.8014, "longitude": 76.0044},
    ]
    theatres = [
        {
            "theatre_id": "MRSS",
            "name": "Mars Cinemas Changaramkulam",
            "primary_city_slug": "guruvayur",
            "address": "Kunnamkulam Road, Changaramkulam, Kerala 679591, India",
            "latitude": 10.7363,
            "longitude": 76.029,
        },
        {
            "theatre_id": "VATM",
            "name": "Veena Varna Theatre",
            "primary_city_slug": "iritty",
            "address": "Valliyoorkavu Road, Mananthavady, Kerala 670645, India",
            "latitude": 11.80218,
            "longitude": 76.00805,
        },
    ]
    fix_cities_and_physical_locations(cities, theatres)
    assert (theatres[0]["latitude"], theatres[0]["longitude"]) == (10.733824, 76.038574)
    assert theatres[0]["primary_city_slug"] == "ponnani"
    assert theatres[1]["primary_city_slug"] == "mananthavady"

    # Swapped coordinates must fail validate_and_report
    swapped_payload = {
        "generated_at": "2026-12-15T10:00:00+00:00",
        "cities": cities,
        "theatres": [
            {
                "theatre_id": "BAD1",
                "name": "Swapped Hall",
                "primary_city_slug": "ponnani",
                "address": "Ponnani, Kerala 679577",
                "latitude": 76.038574,
                "longitude": 10.733824,
            }
        ],
        "movies": [],
        "showtimes": [],
    }
    assert validate_and_report(swapped_payload) is False


def test_city_resolution_prefers_local_town_over_district_hq() -> None:
    from merge_kerala_sources import fix_cities_and_physical_locations

    cities = [
        {"city_slug": "alappuzha", "city_name": "Alappuzha", "district": "Alappuzha", "latitude": 9.4981, "longitude": 76.3388},
        {"city_slug": "cherthala", "city_name": "Cherthala", "district": "Alappuzha", "latitude": 9.6868, "longitude": 76.3361},
        {"city_slug": "chengannur", "city_name": "Chengannur", "district": "Alappuzha", "latitude": 9.3183, "longitude": 76.6122},
        {"city_slug": "kozhikode", "city_name": "Kozhikode", "district": "Kozhikode", "latitude": 11.2588, "longitude": 75.7804},
        {"city_slug": "kochi", "city_name": "Kochi", "district": "Ernakulam", "latitude": 9.9312, "longitude": 76.2673},
        {"city_slug": "piravom", "city_name": "Piravom", "district": "Ernakulam", "latitude": 9.8732, "longitude": 76.4914},
    ]
    theatres = [
        {
            "theatre_id": "KSTC",
            "name": "Cherthala Kairali Sree Theatre",
            "primary_city_slug": "alappuzha",
            "address": "Cherthala Road, Kodathikavala, Cherthala, Alappuzha, Kerala 688524, India",
            "latitude": 9.6889,
            "longitude": 76.3428,
        },
        {
            "theatre_id": "CCSN",
            "name": "C Cinemas",
            "primary_city_slug": "chengannur",
            "address": "MC Road, Chengannur, Kerala 689121, India",
            "latitude": 9.318376,
            "longitude": 76.611101,
        },
        {
            "theatre_id": "1054725",
            "name": "Magic Frames Apsara",
            "primary_city_slug": "kozhikode",
            "address": "Railway Station Link Road, Kozhikode, Kerala 673001, India",
            "latitude": 11.248182,
            "longitude": 75.785297,
        },
        {
            "theatre_id": "DSCC",
            "name": "Dharsana Cinema Complex",
            "primary_city_slug": "kochi",
            "address": "Kaduthuruthy Road, Kochi, Kerala 686664, India",
            "latitude": 9.8691,
            "longitude": 76.4897,
        },
    ]
    fix_cities_and_physical_locations(cities, theatres)
    by_id = {t["theatre_id"]: t for t in theatres}
    assert by_id["KSTC"]["primary_city_slug"] == "cherthala"
    assert by_id["CCSN"]["primary_city_slug"] == "chengannur"
    assert by_id["DSCC"]["primary_city_slug"] == "piravom"
    assert (by_id["CCSN"]["latitude"], by_id["CCSN"]["longitude"]) == (9.319532, 76.612576)
    assert (by_id["1054725"]["latitude"], by_id["1054725"]["longitude"]) == (11.247005, 75.78371)

