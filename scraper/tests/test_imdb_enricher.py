"""Offline tests for IMDb rating priority and cast/crew fallback."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from imdb_enricher import enrich_movies_with_imdb


@dataclass
class _FakeHit:
    imdb_id: str
    label: str
    year: int
    title_type: str = "feature"


@dataclass
class _FakeCredit:
    name: str
    category: str
    characters: list[str]


@dataclass
class _FakeDetail:
    average_rating: float | None
    num_votes: int | None
    credits: list[_FakeCredit]


def test_imdb_rating_priority_and_unreleased_likes_only(tmp_path: Path, monkeypatch) -> None:
    def _fake_search(q: str):
        if "Cosmic Samson" in q:
            return [_FakeHit("tt39139918", "Cosmic Samson", 2026)]
        return []

    def _fake_detail(tid: str):
        if tid == "tt39139918":
            return _FakeDetail(
                average_rating=7.3,
                num_votes=105,
                credits=[
                    _FakeCredit("Abhijith Joseph", "director", []),
                    _FakeCredit("Sandeep Pradeep", "cast", ["Cosmic Samson"]),
                ],
            )
        return _FakeDetail(None, None, [])

    monkeypatch.setattr("pyimdb.search_titles", _fake_search)
    monkeypatch.setattr("pyimdb.get_title_detail", _fake_detail)

    tmdb_cast = [{"name": "TMDB Lead", "role": "Hero", "kind": "cast", "profile_url": "https://tmdb/1.jpg"}]
    movies = [
        {
            "title": "Cosmic Samson",
            "status": "now_showing",
            "release_date": "2026-11-27",
            "review_rating": "8.2/10",
            "likes_text": None,
            "cast_crew": list(tmdb_cast),
        },
        {
            "title": "Local Indie Film",
            "status": "now_showing",
            "release_date": "2026-12-10",
            "review_rating": "8.9/10",
            "likes_text": None,
            "cast_crew": [],
        },
        {
            "title": "Athimanoharam",
            "status": "coming_soon",
            "release_date": "2026-12-24",
            "review_rating": "9.0/10",
            "likes_text": "38.5K+",
            "cast_crew": [],
        },
    ]

    rating_applied, cast_fallback = enrich_movies_with_imdb(
        movies,
        today_str="2026-12-15",
        cache_path=tmp_path / "imdb_cache.json",
    )

    assert rating_applied == 1
    assert cast_fallback == 0
    # 1. Cosmic Samson: IMDb 7.3/10(100+) takes 1st priority over BMS 8.2/10; TMDB cast preserved
    assert movies[0]["review_rating"] == "imdb:7.3/10(100+)"
    assert movies[0]["cast_crew"] == tmdb_cast
    # 2. Local Indie Film: no IMDb rating -> keeps BMS 8.9/10(<10)
    assert movies[1]["review_rating"] == "bms:8.9/10(<10)"
    # 3. Unreleased coming_soon: review_rating cleared, BMS likes_text preserved
    assert movies[2]["review_rating"] is None
    assert movies[2]["likes_text"] == "38.5K+"


def test_imdb_cast_crew_fallback_when_tmdb_empty(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setattr(
        "pyimdb.search_titles",
        lambda q: [_FakeHit("tt9999999", "Reason Chapter One", 2026)],
    )
    monkeypatch.setattr(
        "pyimdb.get_title_detail",
        lambda tid: _FakeDetail(
            average_rating=6.8,
            num_votes=42,
            credits=[
                _FakeCredit("Dir Name", "director", []),
                _FakeCredit("Actor A", "cast", ["Lead"]),
                _FakeCredit("Actor B", "cast", ["Sidekick"]),
            ],
        ),
    )

    movies = [
        {
            "title": "Reason Chapter One",
            "status": "now_showing",
            "release_date": "2026-12-11",
            "review_rating": "6.1/10",
            "cast_crew": [],
        }
    ]
    rating_applied, cast_fallback = enrich_movies_with_imdb(
        movies,
        today_str="2026-12-15",
        cache_path=tmp_path / "imdb_cache.json",
    )
    assert (rating_applied, cast_fallback) == (1, 1)
    assert movies[0]["review_rating"] == "imdb:6.8/10(40+)"
    assert [c["name"] for c in movies[0]["cast_crew"]] == ["Actor A", "Actor B", "Dir Name"]
    assert movies[0]["cast_crew"][-1]["kind"] == "crew"


def test_district_4th_priority_cast_fallback_and_photo_fill() -> None:
    from adapters.district_kerala import _extract_district_cast_crew_from_next_data
    from merge_kerala_sources import safe_dedupe_movies

    nd = {
        "props": {
            "pageProps": {
                "data": {
                    "serverState": {
                        "mdpV2MovieData": {
                            "237240": {
                                "movie": {
                                    "cast_info": [
                                        {
                                            "cast_name": "Jayasurya",
                                            "cast_image": "https://cdn.district.in/jaya.jpg",
                                        },
                                        {
                                            "cast_name": "Nyla Usha",
                                            "cast_image": "https://cdn.district.in/nyla.jpg",
                                        },
                                    ]
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    dist_cc = _extract_district_cast_crew_from_next_data(nd, 237240)
    assert len(dist_cc) == 2
    assert dist_cc[0] == {
        "name": "Jayasurya",
        "role": "Actor",
        "kind": "cast",
        "profile_url": "https://cdn.district.in/jaya.jpg",
    }

    # Case 1: BMS cast_crew is empty -> District fills it
    # Case 2: BMS cast_crew has no photos -> District fills/replaces with photos
    bms_empty = {
        "movie_id": "indie-et001",
        "title": "Indie Film",
        "languages": ["Malayalam"],
        "genres": [],
        "runtime_minutes": 120,
        "cast_crew": [],
    }
    dist_has_cast = {
        "movie_id": "indie-dist1",
        "title": "Indie Film",
        "languages": ["Malayalam"],
        "genres": [],
        "runtime_minutes": 120,
        "cast_crew": dist_cc,
    }
    bms_no_photos = {
        "movie_id": "nophoto-et002",
        "title": "No Photo Film",
        "languages": ["Malayalam"],
        "genres": [],
        "runtime_minutes": 115,
        "cast_crew": [{"name": "Unknown BMS", "role": "Actor", "kind": "cast", "profile_url": None}],
    }
    dist_with_photos = {
        "movie_id": "nophoto-dist2",
        "title": "No Photo Film",
        "languages": ["Malayalam"],
        "genres": [],
        "runtime_minutes": 115,
        "cast_crew": dist_cc,
    }

    merged, _ = safe_dedupe_movies([bms_empty, bms_no_photos, dist_has_cast, dist_with_photos], [])
    by_id = {m["movie_id"]: m for m in merged}
    assert by_id["indie-et001"]["cast_crew"] == dist_cc
    assert by_id["nophoto-et002"]["cast_crew"] == dist_cc


def test_imdb_resolves_via_tmdb_external_ids_when_search_misses(tmp_path: Path, monkeypatch) -> None:
    from imdb_enricher import enrich_movies_with_imdb

    class _FakeResp:
        status_code = 200
        def json(self):
            return {"imdb_id": "tt0482389"}

    monkeypatch.setattr("imdb_enricher._tmdb_get", lambda client, url, params=None: _FakeResp())
    monkeypatch.setattr("pyimdb.search_titles", lambda q: [])
    monkeypatch.setattr(
        "pyimdb.get_title_detail",
        lambda tid: _FakeDetail(average_rating=7.8, num_votes=2993, credits=[]) if tid == "tt0482389" else None,
    )

    movies = [
        {
            "title": "Gentleman (Tamil)",
            "status": "re_release",
            "release_date": "1993-07-13",
            "tmdb_id": 66530,
            "review_rating": "bms:9.4/10",
            "cast_crew": [{"name": "Arjun", "role": "Actor", "kind": "cast", "profile_url": None}],
        }
    ]
    rating_applied, _ = enrich_movies_with_imdb(
        movies,
        today_str="2026-12-15",
        cache_path=tmp_path / "imdb_cache.json",
        tmdb_api_key="dummy-key",
    )
    assert rating_applied == 1
    assert movies[0]["review_rating"] == "imdb:7.8/10(2k+)"


def test_imdb_rejects_tv_miniseries_and_wrong_year(tmp_path: Path, monkeypatch) -> None:
    from imdb_enricher import enrich_movies_with_imdb

    class _TvHit:
        imdb_id = "tt0185906"
        label = "Band of Brothers"
        year = 2001
        title_type = "tvMiniSeries"

    class _TvDetail(_FakeDetail):
        title_type = "tvMiniSeries"
        start_year = 2001

    monkeypatch.setattr("pyimdb.search_titles", lambda q: [_TvHit()])
    monkeypatch.setattr(
        "pyimdb.get_title_detail",
        lambda tid: _TvDetail(average_rating=9.4, num_votes=615779, credits=[]),
    )

    movies = [
        {
            "title": "Band of Brothers",
            "status": "now_showing",
            "release_date": "2026-12-11",
            "review_rating": "8.5/10",
            "cast_crew": [{"name": "Actor", "role": "Actor", "kind": "cast", "profile_url": None}],
        }
    ]
    rating_applied, _ = enrich_movies_with_imdb(
        movies,
        today_str="2026-12-15",
        cache_path=tmp_path / "imdb_cache.json",
        tmdb_api_key="",
    )
    assert rating_applied == 0
    assert movies[0]["review_rating"] == "bms:8.5/10(<10)"


def test_bms_and_imdb_votes_round_down_consistently(tmp_path: Path, monkeypatch) -> None:
    from imdb_enricher import _format_votes, enrich_movies_with_imdb

    assert _format_votes(419) == "400+"
    assert _format_votes("490+") == "400+"
    assert _format_votes("220+") == "200+"
    assert _format_votes("49.2k") == "49k+"
    assert _format_votes("49.2K+") == "49k+"
    assert _format_votes(26) == "20+"
    assert _format_votes(7) == "<10"
    assert _format_votes(1_500_000) == "1.5M+"

    monkeypatch.setattr("pyimdb.search_titles", lambda q: [])
    movies = [
        {"title": "Pathira Kurukkan", "status": "now_showing", "release_date": "2026-12-11", "review_rating": "8.9/10(490+)", "cast_crew": []},
        {"title": "Pinnale", "status": "now_showing", "release_date": "2026-12-11", "review_rating": "bms:9/10(220+)", "cast_crew": []},
        {"title": "Old Cached", "status": "now_showing", "release_date": "2026-12-11", "review_rating": "bms:8.1/10(49.2k)", "cast_crew": []},
    ]
    enrich_movies_with_imdb(
        movies,
        today_str="2026-12-15",
        cache_path=tmp_path / "imdb_cache.json",
        tmdb_api_key="",
    )
    assert movies[0]["review_rating"] == "bms:8.9/10(400+)"
    assert movies[1]["review_rating"] == "bms:9/10(200+)"
    assert movies[2]["review_rating"] == "bms:8.1/10(49k+)"


def test_safe_dedupe_movies_preserves_release_date() -> None:
    from merge_kerala_sources import safe_dedupe_movies

    movies = [
        {"movie_id": "ramayana-dist1", "title": "Ramayana", "languages": ["Malayalam"], "genres": [], "release_date": None},
        {"movie_id": "ramayana-et1", "title": "Ramayana", "languages": ["Malayalam"], "genres": ["Action"], "release_date": "2026-11-05"},
    ]
    merged, _ = safe_dedupe_movies(movies, [])
    assert len(merged) == 1
    assert merged[0]["release_date"] == "2026-11-05"






