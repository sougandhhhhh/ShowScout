"""Repair wrong TMDB/IMDb matches in the current dataset and caches.

Fixes currently known poisoned matches:
- Ramayana -> TMDB 656908 (was 1252019, a 1976 Russian film)
- Gentleman (Tamil) -> TMDB 66530 (was 848198, a 2022 Korean film)
"""

from __future__ import annotations

import json
import sqlite3
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parent
DATA_FILE = ROOT.parent / "showscout_data.json"
DB_FILE = ROOT.parent / "data" / "showscout.db"
TMDB_CACHE = ROOT / "output" / "tmdb_cache.json"
IMDB_CACHE = ROOT / "output" / "imdb_cache.json"

from dotenv import load_dotenv  # noqa: E402

load_dotenv(ROOT / ".env")

from imdb_enricher import _format_votes  # noqa: E402
from tmdb_enricher import _tmdb_get  # noqa: E402
import os  # noqa: E402


def _fetch_meta(tmdb_id: int, fallback: dict) -> dict:
    key = os.getenv("TMDB_API_KEY")
    if key:
        with httpx.Client(timeout=httpx.Timeout(12.0, connect=2.5)) as client:
            for attempt in range(1, 4):
                try:
                    r = _tmdb_get(
                        client,
                        f"https://api.themoviedb.org/3/movie/{tmdb_id}",
                        params={"api_key": key},
                    )
                    if r.status_code == 200:
                        d = r.json()
                        return {
                            "title": (d.get("title") or "").strip() or fallback.get("title"),
                            "original_title": (d.get("original_title") or "").strip() or fallback.get("original_title"),
                            "release_date": (d.get("release_date") or "").strip() or fallback.get("release_date"),
                            "original_language": (d.get("original_language") or "").strip().lower()
                            or fallback.get("original_language"),
                        }
                except Exception:
                    time.sleep(1.5 * attempt)
    return fallback


def main() -> None:
    tmdb_cache = json.loads(TMDB_CACHE.read_text(encoding="utf-8"))
    imdb_cache = json.loads(IMDB_CACHE.read_text(encoding="utf-8"))

    correct_ramayana = tmdb_cache.get("ramayana|2026") or {}
    correct_gentleman = tmdb_cache.get("gentleman|1993") or {}
    assert correct_ramayana.get("tmdb_id") == 656908, "missing correct Ramayana cache entry"
    assert correct_gentleman.get("tmdb_id") == 66530, "missing correct Gentleman cache entry"

    # 1. Clean poisoned yearless cache entries
    for bad_key in ("ramayana|", "gentleman|"):
        if bad_key in tmdb_cache:
            print(f"removing poisoned TMDB cache key: {bad_key} (id={tmdb_cache[bad_key].get('tmdb_id')})")
            del tmdb_cache[bad_key]

    # 2. Add metadata so cached entries are self-validating
    ram_meta = _fetch_meta(
        656908,
        {"title": "Ramayana", "original_title": "Ramayana", "release_date": None, "original_language": "hi"},
    )
    gen_meta = _fetch_meta(
        66530,
        {"title": "Gentleman", "original_title": "Gentleman", "release_date": "1993-07-13", "original_language": "ta"},
    )
    correct_ramayana.update(ram_meta)
    correct_gentleman.update(gen_meta)
    tmdb_cache["ramayana|2026"] = correct_ramayana
    tmdb_cache["gentleman|1993"] = correct_gentleman
    # Cache entry for the exact BMS title with no year (alias lookup also works)
    tmdb_cache["gentleman tamil|"] = dict(correct_gentleman)

    TMDB_CACHE.write_text(json.dumps(tmdb_cache, indent=2, ensure_ascii=False), encoding="utf-8")

    fixes = {
        "ramayana-et00523989": {
            "tmdb_id": 656908,
            "cast_crew": correct_ramayana.get("cast_crew") or [],
            "imdb_key": "tmdb:656908",
        },
        "gentleman-tamil-et00118035": {
            "tmdb_id": 66530,
            "cast_crew": correct_gentleman.get("cast_crew") or [],
            "imdb_key": "tmdb:66530",
        },
    }

    def patch_movies(movies: list[dict]) -> int:
        changed = 0
        for m in movies:
            fx = fixes.get(m.get("movie_id"))
            if not fx:
                continue
            entry = imdb_cache.get(fx["imdb_key"]) or {}
            base = str(entry.get("rating") or "").split("(", 1)[0].strip()
            votes = entry.get("votes")
            rating = f"{base}({_format_votes(votes)})" if base and votes is not None else base or None
            m["tmdb_id"] = fx["tmdb_id"]
            m["cast_crew"] = fx["cast_crew"]
            if rating:
                m["review_rating"] = rating
            changed += 1
            print(f"patched {m.get('title')}: tmdb_id={fx['tmdb_id']} rating={rating} cast={len(fx['cast_crew'])}")
        return changed

    # 3. Patch dataset files
    targets = [
        DATA_FILE,
        ROOT / "showscout_data.json",
        ROOT / "showscout_data.last_good.json",
        ROOT / "output" / "kerala_bms_district_2026-12-17.json",
    ]
    for path in targets:
        if not path.exists():
            continue
        d = json.loads(path.read_text(encoding="utf-8"))
        if patch_movies(d.get("movies") or []):
            path.write_text(json.dumps(d, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            print(f"wrote {path}")

    # 4. Patch DB
    if DB_FILE.exists():
        con = sqlite3.connect(DB_FILE)
        cur = con.cursor()
        for movie_id, fx in fixes.items():
            entry = imdb_cache.get(fx["imdb_key"]) or {}
            base = str(entry.get("rating") or "").split("(", 1)[0].strip()
            votes = entry.get("votes")
            rating = f"{base}({_format_votes(votes)})" if base and votes is not None else base or None
            cur.execute(
                "UPDATE movies SET tmdb_id = ?, cast_crew = ?, rating = ? WHERE external_id = ?",
                (fx["tmdb_id"], json.dumps(fx["cast_crew"], ensure_ascii=False), rating, movie_id),
            )
            print(f"db updated {movie_id}: rows={cur.rowcount}")
        con.commit()
        con.close()


if __name__ == "__main__":
    main()
