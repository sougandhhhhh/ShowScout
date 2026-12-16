"""Offline tests for TMDB cast/crew billing order and Coming Soon Kerala curation."""

from __future__ import annotations

import json
from pathlib import Path

from run_kerala_scrape import _is_valid_kerala_coming_soon_movie, _parse_likes_score
from tmdb_enricher import (
    _build_cast_crew_from_credits,
    _entry_is_valid_for_movie,
    _fuzzy_match_candidates,
    _is_confident_match,
    _significant_words,
    _strip_subtitle,
    enrich_movies_with_tmdb,
)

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


def test_subtitle_strip_and_significant_words() -> None:
    assert _strip_subtitle("Mayan - Beyond The Shadows") == "Mayan"
    assert _strip_subtitle("Mayan: Chapter 1") == "Mayan"
    assert _significant_words("Mayan - Beyond The Shadows") == ["mayan"]
    assert _significant_words("Mayan: Chapter 1") == ["mayan", "1"]


def test_fuzzy_match_subtitle_variant_picks_closest_date_and_checks_lang() -> None:
    candidates = [
        {
            "id": 999999,
            "title": "Mayan: Chapter 1",
            "original_title": "Mayan",
            "release_date": "2026-12-01",
            "original_language": "ta",  # Wrong primary language
            "popularity": 50.0,
        },
        {
            "id": 888888,
            "title": "Mayan",
            "original_title": "Mayan",
            "release_date": "2026-09-01",  # > 31 days away
            "original_language": "ml",
            "popularity": 80.0,
        },
        {
            "id": 1654912,
            "title": "Mayan: Chapter 1",
            "original_title": "Mayan: Chapter 1",
            "release_date": "2026-12-04",  # 1 day from 2026-12-03, ml
            "original_language": "ml",
            "popularity": 5.0,
        },
        {
            "id": 777777,
            "title": "Mayan: Part 2",
            "original_title": "Mayan: Part 2",
            "release_date": "2026-12-20",  # 17 days away, ml
            "original_language": "ml",
            "popularity": 10.0,
        },
    ]
    hits = _fuzzy_match_candidates(
        "Mayan - Beyond The Shadows",
        "2026-12-03",
        ["Malayalam"],
        candidates,
    )
    assert [c["id"] for c in hits] == [1654912, 777777]


def test_title_alias_override_and_unmatched_logging(tmp_path: Path, monkeypatch, capsys) -> None:
    aliases_file = tmp_path / "title_aliases.json"
    aliases_file.write_text(json.dumps({"Mayan - Beyond The Shadows": 1654912}), encoding="utf-8")
    cache_file = tmp_path / "tmdb_cache.json"

    class _FakeResp:
        def __init__(self, status_code: int, payload: dict) -> None:
            self.status_code = status_code
            self._payload = payload

        def raise_for_status(self) -> None:
            if self.status_code >= 400:
                raise RuntimeError(f"HTTP {self.status_code}")

        def json(self) -> dict:
            return self._payload

    def _fake_tmdb_get(client, url: str, *, params: dict):
        if "/movie/1654912" in url:
            return _FakeResp(
                200,
                {
                    "id": 1654912,
                    "overview": "Malayalam thriller",
                    "poster_path": "/mayan.jpg",
                    "credits": {
                        "cast": [{"name": "Actor One", "character": "Lead", "order": 0, "profile_path": "/a1.jpg"}],
                        "crew": [{"name": "Dir One", "job": "Director", "profile_path": "/d1.jpg"}],
                    },
                },
            )
        return _FakeResp(200, {"results": []})

    monkeypatch.setattr("tmdb_enricher._tmdb_get", _fake_tmdb_get)

    movies = [
        {"title": "Mayan - Beyond The Shadows", "release_date": "2026-12-03", "languages": ["Malayalam"]},
        {"title": "Magic Magic Moment", "release_date": "2026-12-11", "languages": ["Malayalam"]},
    ]
    matched, unmatched = enrich_movies_with_tmdb(
        movies,
        api_key="dummy-key",
        cache_path=cache_file,
        aliases_path=aliases_file,
    )
    assert (matched, unmatched) == (1, 1)
    assert movies[0]["tmdb_id"] == 1654912
    assert len(movies[0]["cast_crew"]) == 2
    assert movies[1]["tmdb_id"] is None
    assert movies[1]["cast_crew"] == []
    out = capsys.readouterr().out
    assert 'unmatched_tmdb=["Magic Magic Moment"]' in out


def test_confident_match_rejects_wrong_language_same_title() -> None:
    russian = {
        "id": 1252019,
        "title": "Ramayana",
        "original_title": "Ramayana",
        "release_date": "1976-06-06",
        "original_language": "ru",
    }
    correct = {
        "id": 656908,
        "title": "Ramayana",
        "original_title": "Ramayana",
        "release_date": "2026-12-17",
        "original_language": "hi",
    }
    assert _is_confident_match("Ramayana", 2026, "2026-12-17", russian, ["Malayalam", "Hindi"]) is False
    assert _is_confident_match("Ramayana", 2026, "2026-12-17", correct, ["Malayalam", "Hindi"]) is True
    korean = {
        "id": 848198,
        "title": "Gentleman",
        "release_date": "2022-12-28",
        "original_language": "ko",
    }
    assert _is_confident_match("Gentleman (Tamil)", None, "2026-12-17", korean, ["Tamil"]) is False


def test_invalid_cached_entry_triggers_refresh_and_language_filter(tmp_path: Path, monkeypatch) -> None:
    class _Resp:
        def __init__(self, payload):
            self.status_code = 200
            self._payload = payload

        def raise_for_status(self):
            pass

        def json(self):
            return self._payload

    def _fake_tmdb_get(client, url, *, params):
        if "/search/movie" in url:
            return _Resp(
                {
                    "results": [
                        {
                            "id": 1252019,
                            "title": "Ramayana",
                            "original_title": "Ramayana",
                            "release_date": "1976-06-06",
                            "original_language": "ru",
                            "overview": "wrong",
                            "poster_path": "/wrong.jpg",
                            "popularity": 99.0,
                        },
                        {
                            "id": 656908,
                            "title": "Ramayana",
                            "original_title": "Ramayana",
                            "release_date": "2026-12-17",
                            "original_language": "hi",
                            "overview": "right",
                            "poster_path": "/right.jpg",
                            "popularity": 50.0,
                        },
                    ]
                }
            )
        if "/movie/656908" in url:
            return _Resp(
                {
                    "id": 656908,
                    "title": "Ramayana",
                    "original_title": "Ramayana",
                    "release_date": "2026-11-05",
                    "original_language": "hi",
                    "overview": "right",
                    "poster_path": "/right.jpg",
                    "credits": {
                        "cast": [{"name": "Ranbir Kapoor", "character": "Rama", "order": 0, "profile_path": "/r.jpg"}],
                        "crew": [{"name": "Nitesh Tiwari", "job": "Director", "profile_path": "/n.jpg"}],
                    },
                }
            )
        return _Resp({})

    import tmdb_enricher

    monkeypatch.setattr(tmdb_enricher, "_tmdb_get", _fake_tmdb_get)
    aliases_file = tmp_path / "aliases.json"
    aliases_file.write_text("{}", encoding="utf-8")
    cache_file = tmp_path / "tmdb_cache.json"
    cache_file.write_text(
        json.dumps(
            {
                "ramayana|2026": {
                    "tmdb_id": 1252019,
                    "title": "Ramayana",
                    "original_language": "ru",
                    "release_date": "1976-06-06",
                    "synopsis": "wrong",
                    "poster_url": None,
                    "cast_crew": [],
                }
            }
        ),
        encoding="utf-8",
    )
    movies = [
        {
            "title": "Ramayana",
            "release_date": "2026-12-17",
            "languages": ["Malayalam", "Hindi"],
            "tmdb_id": None,
            "cast_crew": [],
        }
    ]
    matched, unmatched = enrich_movies_with_tmdb(
        movies,
        api_key="dummy-key",
        cache_path=cache_file,
        aliases_path=aliases_file,
    )
    assert (matched, unmatched) == (1, 0)
    assert movies[0]["tmdb_id"] == 656908
    assert movies[0]["cast_crew"][0]["name"] == "Ranbir Kapoor"
    assert movies[0]["release_date"] == "2026-11-05"


def test_cache_entry_requires_metadata_and_language_match() -> None:
    movie = {"title": "Ramayana", "languages": ["Malayalam", "Hindi"]}
    legacy = {"tmdb_id": 656908, "synopsis": "x", "poster_url": None, "cast_crew": []}
    assert _entry_is_valid_for_movie(legacy, movie) is False
    wrong = {
        "tmdb_id": 1252019,
        "title": "Ramayana",
        "release_date": "1976-06-06",
        "original_language": "ru",
        "cast_crew": [],
    }
    assert _entry_is_valid_for_movie(wrong, movie) is False
    good = {
        "tmdb_id": 656908,
        "title": "Ramayana",
        "release_date": "2026-12-17",
        "original_language": "hi",
        "cast_crew": [],
    }
    assert _entry_is_valid_for_movie(good, movie) is True


def test_old_films_get_re_release_status() -> None:
    from seats_parsers import _normalize_movie_status

    assert _normalize_movie_status("2026-12-17", "2026-12-17", title="Sankarabharanam (1980)") == "re_release"
    assert _normalize_movie_status("2026-12-17", "2026-12-17", title="Annamalai (1992)") == "re_release"
    assert (
        _normalize_movie_status(
            "2026-12-17", "2026-12-17", title="Sankarabharanam", tmdb_release_date="1980-02-02"
        )
        == "re_release"
    )
    assert _normalize_movie_status("2026-12-17", "2026-12-17", title="New Film") == "now_showing"
    assert _normalize_movie_status("2026-12-24", "2026-12-17", title="Coming Film") == "coming_soon"


def test_enrich_marks_old_tmdb_film_as_re_release(tmp_path: Path, monkeypatch) -> None:
    tmdb_enricher = __import__("tmdb_enricher")
    monkeypatch.setattr(tmdb_enricher, "_tmdb_get", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("no net")))
    aliases_file = tmp_path / "aliases.json"
    aliases_file.write_text("{}", encoding="utf-8")
    cache_file = tmp_path / "cache.json"
    cache_file.write_text(
        json.dumps(
            {
                "old classic|2026": {
                    "tmdb_id": 30088,
                    "title": "Old Classic",
                    "original_title": "Old Classic",
                    "release_date": "1980-02-02",
                    "original_language": "ml",
                    "synopsis": None,
                    "poster_url": None,
                    "cast_crew": [],
                }
            }
        ),
        encoding="utf-8",
    )
    movies = [
        {
            "title": "Old Classic",
            "release_date": "2026-12-17",
            "languages": ["Malayalam"],
            "status": "now_showing",
            "tmdb_id": None,
            "cast_crew": [],
        }
    ]
    tmdb_enricher.enrich_movies_with_tmdb(
        movies, api_key="dummy-key", cache_path=cache_file, aliases_path=aliases_file
    )
    assert movies[0]["tmdb_id"] == 30088
    assert movies[0]["status"] == "re_release"
    assert movies[0]["release_date"] == "1980-02-02"
