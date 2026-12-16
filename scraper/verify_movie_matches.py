"""Verify every movie's TMDB/IMDb match against live TMDB metadata.

Catches wrong title/year/language matches (for example, "Ramayana" linked to
an unrelated foreign film) before data is published.

Usage:
    python verify_movie_matches.py ../showscout_data.json
Exit code 0 = all good, 1 = one or more suspicious matches.
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any, Optional

import httpx
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from engine.time_utils import today_ist_str
from tmdb_enricher import (
    _LANG_NAME_TO_CODE,
    _effective_release_date,
    _load_title_aliases,
    _norm_title,
    _strip_subtitle,
    _tmdb_get,
)

load_dotenv(ROOT / ".env")


def _lang_codes(languages: list[str] | None) -> set[str]:
    return {
        _LANG_NAME_TO_CODE[(l or "").strip().lower()]
        for l in (languages or [])
        if (l or "").strip().lower() in _LANG_NAME_TO_CODE
    }


def _year(s: Optional[str]) -> Optional[int]:
    s = (s or "").strip()
    if len(s) >= 4 and s[:4].isdigit():
        return int(s[:4])
    return None


def _title_sim(movie_title: str, tmdb_title: str, tmdb_orig: str) -> float:
    q = _norm_title(movie_title)
    cands = [_norm_title(tmdb_title or ""), _norm_title(tmdb_orig or "")]
    if not q:
        return 0.0
    # Compare against full title and subtitle-stripped base
    base = _norm_title(_strip_subtitle(movie_title))
    best = 0.0
    for c in cands:
        if not c:
            continue
        if c == q or c == base:
            return 1.0
        best = max(best, SequenceMatcher(None, q, c).ratio(), SequenceMatcher(None, base, c).ratio())
    return best


def _fetch_details(client: httpx.Client, api_key: str, tmdb_id: int) -> Optional[dict[str, Any]]:
    for attempt in range(1, 4):
        try:
            resp = _tmdb_get(
                client,
                f"https://api.themoviedb.org/3/movie/{int(tmdb_id)}",
                params={"api_key": api_key, "append_to_response": "external_ids,spoken_languages,release_dates"},
            )
            if resp.status_code == 200:
                return resp.json()
        except Exception:  # noqa: BLE001
            time.sleep(1.2 * attempt)
    print(f"  [warn] TMDB fetch failed for {tmdb_id}")
    return None


def verify_movies(data: dict[str, Any], *, api_key: Optional[str] = None) -> list[dict[str, Any]]:
    key = api_key or os.getenv("TMDB_API_KEY")
    movies = data.get("movies") or []
    issues: list[dict[str, Any]] = []
    if not key:
        print("ERROR: TMDB_API_KEY missing; cannot verify movie matches.")
        return [{"title": "*", "reason": "missing_tmdb_api_key"}]
    aliases = _load_title_aliases(ROOT / "title_aliases.json")
    cur_year = int(today_ist_str()[:4])

    imdb_cache: dict[str, Any] = {}
    cache_path = ROOT / "output" / "imdb_cache.json"
    if cache_path.exists():
        try:
            imdb_cache = json.loads(cache_path.read_text(encoding="utf-8"))
        except Exception:
            imdb_cache = {}

    with httpx.Client(timeout=httpx.Timeout(12.0, connect=2.5)) as client:
        for m in movies:
            title = (m.get("title") or "").strip()
            tid = m.get("tmdb_id")
            if tid is None:
                continue
            det = _fetch_details(client, key, int(tid))
            if det is None:
                issues.append({"title": title, "tmdb_id": tid, "reason": "tmdb_fetch_failed"})
                continue

            tmdb_title = det.get("title") or ""
            orig = det.get("original_title") or ""
            c_year = _year(det.get("release_date"))
            m_year = _year(m.get("release_date"))
            tm = re.search(r"[\(\[]\s*(19\d{2}|20\d{2})\s*[\)\]]", title)
            title_year = int(tm.group(1)) if tm else None
            expected_year = title_year or m_year
            orig_lang = (det.get("original_language") or "").strip().lower()
            movie_langs = _lang_codes(m.get("languages"))
            spoken_codes = set()
            for sl in det.get("spoken_languages") or []:
                code = _LANG_NAME_TO_CODE.get((sl.get("english_name") or "").strip().lower())
                if code:
                    spoken_codes.add(code)

            sim = _title_sim(title, tmdb_title, orig)
            alias_id = aliases.get(_norm_title(title))
            aliased = alias_id is not None and int(alias_id) == int(tid)
            reasons: list[str] = []
            warnings: list[str] = []
            if sim < 0.6 and not aliased:
                reasons.append(f"title_mismatch(sim={sim:.2f}, tmdb={tmdb_title!r})")
            if movie_langs and orig_lang and orig_lang not in movie_langs and orig_lang not in spoken_codes:
                reasons.append(f"language_mismatch(tmdb={orig_lang}, movie={sorted(movie_langs)})")
            if expected_year is not None and c_year is not None and abs(expected_year - c_year) > 1:
                # Same-title older film can be a re-release (e.g. K3G, Sankarabharanam).
                warnings.append(f"year_mismatch(movie={expected_year}, tmdb={c_year})")

            status = (m.get("status") or "").strip()
            # Release date must match TMDB's real (India) release date, not the scrape date.
            tmdb_eff = _effective_release_date(det)
            m_rel = (m.get("release_date") or "").strip()
            if tmdb_eff and sim >= 0.6 and (not movie_langs or orig_lang in movie_langs or orig_lang in spoken_codes):
                if status != "coming_soon" or not m_rel:
                    if m_rel != tmdb_eff:
                        reasons.append(f"release_date_mismatch(movie={m_rel or None}, tmdb={tmdb_eff})")

            # Old films playing now must be in the Re-release section.
            if status == "now_showing":
                if c_year is not None and c_year < cur_year - 1 and sim >= 0.9 and not aliased and orig_lang in (movie_langs or {orig_lang}):
                    reasons.append(f"status_mismatch(should be re_release, tmdb_year={c_year})")
                elif title_year is not None and title_year < cur_year - 1:
                    reasons.append(f"status_mismatch(should be re_release, title_year={title_year})")

            ext_imdb = (det.get("external_ids") or {}).get("imdb_id")
            cached = imdb_cache.get(f"tmdb:{int(tid)}") or {}
            if ext_imdb and cached.get("imdb_id") and cached["imdb_id"] != ext_imdb:
                reasons.append(f"imdb_id_mismatch(tmdb={ext_imdb}, cache={cached['imdb_id']})")

            if reasons or warnings:
                item = {
                    "title": title,
                    "movie_id": m.get("movie_id"),
                    "tmdb_id": tid,
                    "tmdb_title": tmdb_title,
                    "tmdb_release": det.get("release_date"),
                    "tmdb_lang": orig_lang,
                }
                if reasons:
                    item["reasons"] = reasons
                if warnings:
                    item["warnings"] = warnings
                issues.append(item)
    return issues


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    data_path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / "showscout_data.json"
    data = json.loads(data_path.read_text(encoding="utf-8"))
    issues = verify_movies(data)
    print(json.dumps(issues, ensure_ascii=False, indent=2))
    failures = [i for i in issues if i.get("reasons") or i.get("reason")]
    if failures:
        print(f"\nMATCH VERIFICATION FAILED: {len(failures)} issue(s)")
        return 1
    print("\nMATCH VERIFICATION PASSED: all TMDB/IMDb matches look consistent.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
