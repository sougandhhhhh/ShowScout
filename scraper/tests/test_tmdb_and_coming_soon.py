"""Offline tests for TMDB cast/crew billing order and Coming Soon Kerala curation."""

from __future__ import annotations

import json
from pathlib import Path

from run_kerala_scrape import _is_valid_kerala_coming_soon_movie, _parse_likes_score
from tmdb_enricher import _build_cast_crew_from_credits

FIXTURES = Path(__file__).resolve().parent.parent / "fixtures"


def test_tmdb_cast_billing_order_and_last_two_crew() -> None:
    credits = json.loads((FIXTURES / "tmdb_credits_sample.json").read_text(encoding="utf-8"))
    cc = _build_cast_crew_from_credits(credits)
    assert len(cc) == 10
    # First 8 must be cast in exact TMDB billing order (female leads preserved at #2 and #4)
    assert [m["kind"] for m in cc[:8]] == ["cast"] * 8
    assert cc[0]["name"] == "Lead Actor"
    assert cc[1]["name"] == "Lead Actress"
    assert cc[3]["name"] == "Actress Four"
    assert cc[6]["name"] == "Actress Seven"
    # Last 2 slots must be Director and Producer
    assert cc[8] == {
        "name": "Main Director",
        "role": "Director",
        "kind": "crew",
        "profile_url": "https://image.tmdb.org/t/p/w185/d1.jpg",
    }
    assert cc[9] == {
        "name": "Main Producer",
        "role": "Producer",
        "kind": "crew",
        "profile_url": "https://image.tmdb.org/t/p/w185/p1.jpg",
    }


def test_coming_soon_filters_events_and_irrelevant_regionals() -> None:
    assert _is_valid_kerala_coming_soon_movie(
        {"title": "Athimanoharam", "languages": ["Malayalam"]}
    ) is True
    assert _is_valid_kerala_coming_soon_movie(
        {"title": "Avengers: Doomsday", "languages": ["English", "Tamil"]}
    ) is True
    assert _is_valid_kerala_coming_soon_movie(
        {"title": "Red Lorry Film Festival 2027", "languages": ["English"]}
    ) is False
    assert _is_valid_kerala_coming_soon_movie(
        {"title": "BTS World Tour 'Arirang' in Jakarta: Live Viewing", "languages": ["Korean"]}
    ) is False
    assert _is_valid_kerala_coming_soon_movie(
        {"title": "Shey Toh Aajo Bojhena", "languages": ["Bengali"]}
    ) is False


def test_likes_score_parsing() -> None:
    assert _parse_likes_score("1.5M+") == 1_500_000
    assert _parse_likes_score("36.4K+") == 36_400
    assert _parse_likes_score("230K+ Likes") == 230_000
    assert _parse_likes_score(None) == 0
