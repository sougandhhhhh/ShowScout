"""Offline unit tests for BMS & District adapters, Scrapy pipeline, and IST helpers."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path

import pytest
from scrapy.exceptions import DropItem

from adapters.bms import BookMyShowAdapter
from adapters.district import DistrictAdapter
from engine.scrapy_pipeline import ShowScoutValidationPipeline
from engine.time_utils import IST, is_future_show_ist, to_ist_iso

FIXTURES = Path(__file__).resolve().parent.parent / "fixtures"


def test_bms_fixture_adapter() -> None:
    adapter = BookMyShowAdapter(mode="fixture")
    res = adapter.run_isolated(today_str="2026-12-14", fixture_path=FIXTURES / "bms_kochi_sample.json")
    assert res.health.healthy is True
    assert len(res.theatres) == 1
    assert len(res.movies) == 1
    assert len(res.showtimes) == 1
    show = res.showtimes[0]
    assert show["start_at"] == "2026-12-24T18:30:00+05:30"
    assert show["prices"] == {"bms": 220}
    assert show["status"] == {"bms": "available"}


def test_district_html_fixture_adapter() -> None:
    adapter = DistrictAdapter(mode="fixture")
    res = adapter.run_isolated(today_str="2026-12-14", fixture_path=FIXTURES / "district_kochi_sample.html")
    assert res.health.healthy is True
    assert len(res.theatres) == 1
    assert res.theatres[0]["source_ids"] == {"district": "1025902"}
    assert res.showtimes[0]["prices"] == {"district": 200}
    assert res.showtimes[0]["status"] == {"district": "fast_filling"}


def test_source_failure_isolation() -> None:
    adapter = DistrictAdapter(mode="live", api_key="")
    res = adapter.run_isolated(today_str="2026-12-14")
    assert res.health.healthy is False
    assert res.health.error and "DISTRICT_API_KEY" in res.health.error
    assert res.showtimes == []


def test_ist_time_helpers() -> None:
    iso = to_ist_iso("2026-12-24", "06:30 PM")
    assert iso == "2026-12-24T18:30:00+05:30"
    ref = datetime(2026, 12, 24, 18, 0, tzinfo=IST)
    assert is_future_show_ist(iso, ref=ref) is True
    ref_after = datetime(2026, 12, 24, 19, 0, tzinfo=IST)
    assert is_future_show_ist(iso, ref=ref_after) is False


def test_scrapy_validation_pipeline_dedup() -> None:
    pipe = ShowScoutValidationPipeline()
    pipe.open_spider(None)  # type: ignore[arg-type]
    item = {"kind": "movie", "dedup_key": "et123", "title": "Athimanoharam"}
    assert pipe.process_item(item, None) == item  # type: ignore[arg-type]
    with pytest.raises(DropItem):
        pipe.process_item(item, None)  # type: ignore[arg-type]
    with pytest.raises(DropItem):
        pipe.process_item({"title": "missing keys"}, None)  # type: ignore[arg-type]
