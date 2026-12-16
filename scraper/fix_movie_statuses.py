"""Refresh TMDB metadata in cache and correct re-release statuses in current data.

Detects old films (original release >= 2 years before current year) from TMDB
metadata or year tags in titles, and sets status to "re_release".
"""

from __future__ import annotations

import json
import os
import sqlite3
import time
from pathlib import Path

import httpx
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent
DATA_FILE = ROOT.parent / "showscout_data.json"
DB_FILE = ROOT.parent / "data" / "showscout.db"
TMDB_CACHE = ROOT / "output" / "tmdb_cache.json"

load_dotenv(ROOT / ".env")

from engine.time_utils import today_ist_str  # noqa: E402
from seats_parsers import _normalize_movie_status  # noqa: E402
from tmdb_enricher import _effective_release_date, _tmdb_get  # noqa: E402


def _fetch_meta(client: httpx.Client, api_key: str, tmdb_id: int) -> dict | None:
    for attempt in range(1, 4):
        try:
            r = _tmdb_get(
                client,
                f"https://api.themoviedb.org/3/movie/{tmdb_id}",
                params={"api_key": api_key, "append_to_response": "release_dates"},
            )
            if r.status_code == 200:
                d = r.json()
                return {
                    "title": (d.get("title") or "").strip() or None,
                    "original_title": (d.get("original_title") or "").strip() or None,
                    "release_date": _effective_release_date(d),
                    "original_language": (d.get("original_language") or "").strip().lower() or None,
                }
        except Exception:
            time.sleep(1.2 * attempt)
    return None


def main() -> None:
    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    tmdb_cache = json.loads(TMDB_CACHE.read_text(encoding="utf-8"))
    key = os.getenv("TMDB_API_KEY")
    today = today_ist_str()

    tmdb_ids = sorted({int(m["tmdb_id"]) for m in data.get("movies") or [] if m.get("tmdb_id") is not None})
    meta_by_id: dict[int, dict] = {}
    if key:
        with httpx.Client(timeout=httpx.Timeout(12.0, connect=2.5)) as client:
            for tid in tmdb_ids:
                meta = _fetch_meta(client, key, tid)
                if meta:
                    meta_by_id[tid] = meta
                else:
                    print(f"[warn] TMDB metadata fetch failed for {tid}")
    else:
        print("[warn] TMDB_API_KEY missing; using existing cache metadata only")

    # Backfill metadata into every cache entry that holds these TMDB ids
    updated_cache = 0
    for k, entry in tmdb_cache.items():
        if not isinstance(entry, dict):
            continue
        tid = entry.get("tmdb_id")
        if tid is None:
            continue
        meta = meta_by_id.get(int(tid))
        if not meta:
            continue
        for fld, val in meta.items():
            if val and entry.get(fld) != val:
                entry[fld] = val
                updated_cache += 1
    TMDB_CACHE.write_text(json.dumps(tmdb_cache, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"tmdb_cache metadata updated fields: {updated_cache}")

    def tmdb_rel_date(movie: dict) -> str | None:
        tid = movie.get("tmdb_id")
        if tid is None:
            return None
        meta = meta_by_id.get(int(tid))
        if meta and meta.get("release_date"):
            return meta["release_date"]
        for entry in tmdb_cache.values():
            if isinstance(entry, dict) and entry.get("tmdb_id") == tid and entry.get("release_date"):
                return entry["release_date"]
        return None

    def patch_movies(movies: list[dict], active_ids: set[str]) -> list[str]:
        changed: list[str] = []
        for m in movies:
            status = m.get("status")
            tmdb_rel = tmdb_rel_date(m)
            # Movies with active showtimes must never be coming_soon
            if status == "coming_soon" and m.get("movie_id") in active_ids:
                m["status"] = "now_showing"
                changed.append(f"{m.get('title')}: coming_soon -> now_showing")
                status = "now_showing"
            # Fix wrong scrape/target release dates with TMDB's real (India) release date
            if tmdb_rel:
                if not m.get("release_date") or status != "coming_soon":
                    if m.get("release_date") != tmdb_rel:
                        old_rel = m.get("release_date")
                        m["release_date"] = tmdb_rel
                        changed.append(f"{m.get('title')}: release_date {old_rel} -> {tmdb_rel}")
            if status == "coming_soon":
                continue
            old_film = (
                _normalize_movie_status(
                    None,
                    today,
                    title=m.get("title"),
                    tmdb_release_date=tmdb_rel,
                )
                == "re_release"
            )
            if old_film and status != "re_release":
                m["status"] = "re_release"
                changed.append(f"{m.get('title')}: {status} -> re_release")
        return changed

    targets = [
        DATA_FILE,
        ROOT / "showscout_data.json",
        ROOT / "showscout_data.last_good.json",
        ROOT / "output" / "kerala_bms_district_2026-12-17.json",
    ]
    re_release_titles: list[str] = []
    db_movie_updates: dict[str, tuple[str | None, str | None]] = {}
    for path in targets:
        if not path.exists():
            continue
        d = json.loads(path.read_text(encoding="utf-8"))
        active_ids = {s.get("movie_id") for s in d.get("showtimes") or [] if s.get("movie_id")}
        changed = patch_movies(d.get("movies") or [], active_ids)
        if changed:
            path.write_text(json.dumps(d, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            print(f"{path.name}: " + "; ".join(changed))
        if path == DATA_FILE:
            re_release_titles = [m["movie_id"] for m in d.get("movies") or [] if m.get("status") == "re_release"]
            for m in d.get("movies") or []:
                db_movie_updates[m["movie_id"]] = (m.get("status"), m.get("release_date"))

    if DB_FILE.exists():
        con = sqlite3.connect(DB_FILE)
        cur = con.cursor()
        cur.execute("UPDATE movies SET status = 'now_showing' WHERE status = 're_release'")
        # Active movies with shows must not stay coming_soon
        cur.execute(
            "UPDATE movies SET status = 'now_showing' WHERE status = 'coming_soon' AND id IN (SELECT movie_id FROM shows)"
        )
        for movie_id in re_release_titles:
            cur.execute("UPDATE movies SET status = 're_release' WHERE external_id = ?", (movie_id,))
        for movie_id, (st, rel) in db_movie_updates.items():
            cur.execute(
                "UPDATE movies SET status = ?, release_date = ? WHERE external_id = ?",
                (st, rel, movie_id),
            )
        con.commit()
        rows = cur.execute("SELECT title, status FROM movies WHERE status = 're_release'").fetchall()
        con.close()
        print(f"db re_release movies: {rows}")


if __name__ == "__main__":
    main()
