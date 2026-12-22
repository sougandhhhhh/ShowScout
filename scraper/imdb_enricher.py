"""IMDb lookup and enrichment via pyimdb with on-disk caching.

Priority rules:
- Unreleased / coming_soon movies: never set review_rating (keep BMS likes_text only).
- Released movies: IMDb rating (1st priority) -> BMS review_rating (2nd priority).
- Cast & crew: TMDB (1st priority) -> IMDb via pyimdb (2nd priority fallback).
"""

from __future__ import annotations

import json
import os
import re
import time
from pathlib import Path
from typing import Any, Optional

import httpx
import pyimdb

from engine.time_utils import today_ist_str
from tmdb_enricher import _movie_lang_codes, _norm_title, _strip_subtitle, _tmdb_get

DEFAULT_IMDB_CACHE_PATH = Path(__file__).resolve().parent / "output" / "imdb_cache.json"


def _format_votes(votes: Any) -> str:
    if votes is None:
        return ""
    if isinstance(votes, (int, float)):
        n = int(votes)
    else:
        s = str(votes).strip()
        if not s:
            return ""
        if re.fullmatch(r"<\d+", s):
            return s
        m = re.fullmatch(r"([\d.,]+)\s*([kKmM])?\+?", s)
        if not m:
            return ""
        try:
            num_part = float(m.group(1).replace(",", ""))
        except ValueError:
            return ""
        unit = (m.group(2) or "").lower()
        mult = 1_000_000 if unit == "m" else 1_000 if unit == "k" else 1
        n = int(num_part * mult)
    if n <= 0:
        return ""
    if n >= 1_000_000:
        whole_tenths = n // 100_000
        return (f"{whole_tenths / 10:.1f}M+" if whole_tenths % 10 else f"{whole_tenths // 10}M+")
    if n >= 1_000:
        return f"{n // 1_000}k+"
    if n >= 100:
        return f"{(n // 100) * 100}+"
    if n >= 10:
        return f"{(n // 10) * 10}+"
    return "<10"


def _format_imdb_rating(avg: Any, votes: Any) -> Optional[str]:
    if avg is None:
        return None
    base = f"imdb:{float(avg):.1f}/10"
    v = _format_votes(votes)
    return f"{base}({v})" if v else base


def _load_cache(cache_path: Path) -> dict[str, Any]:
    if cache_path.exists():
        try:
            return json.loads(cache_path.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def _save_cache(cache_path: Path, cache: dict[str, Any]) -> None:
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps(cache, indent=2, ensure_ascii=False), encoding="utf-8")


def _extract_year(movie: dict[str, Any]) -> Optional[int]:
    title = movie.get("title") or ""
    ym = re.search(r"[\(\[]\s*(19\d{2}|20\d{2})\s*[\)\]]", title)
    if ym:
        return int(ym.group(1))
    rd = (movie.get("release_date") or "").strip()
    if len(rd) >= 4 and rd[:4].isdigit():
        return int(rd[:4])
    return None


def _is_released(movie: dict[str, Any], today_str: str) -> bool:
    if movie.get("status") == "coming_soon":
        return False
    rd = (movie.get("release_date") or "").strip()
    if rd and rd > today_str:
        return False
    return True


def _pick_best_imdb_hit(title: str, target_year: Optional[int], hits: list[Any]) -> Optional[Any]:
    clean_title = re.sub(r"\([^)]*\)|\[[^\]]*\]", "", title or "").strip() or title
    q_norm = _norm_title(clean_title)
    q_base = _norm_title(_strip_subtitle(clean_title))
    movie_hits = [
        h for h in hits
        if getattr(h, "title_type", "") in ("feature", "tvMovie", "movie", "")
        or str(getattr(h, "kind", "")).endswith("MOVIE")
    ]

    best_hit = None
    best_score = -1
    for h in movie_hits:
        h_label = _norm_title(getattr(h, "label", "") or "")
        h_year = getattr(h, "year", None)
        if target_year is not None and h_year is not None and abs(int(target_year) - int(h_year)) > 1:
            continue
        score = 0
        if h_label == q_norm:
            score += 100
        elif q_base and (h_label == q_base or h_label.startswith(q_base) or q_base.startswith(h_label)):
            score += 70
        else:
            continue
        if target_year is not None and h_year is not None:
            score += 20 if int(target_year) == int(h_year) else 5
        if score > best_score:
            best_score = score
            best_hit = h
    return best_hit


def _build_cast_crew_from_imdb(detail: Any) -> list[dict[str, Any]]:
    credits = getattr(detail, "credits", None) or []
    cast_people: list[dict[str, Any]] = []
    crew_people: list[dict[str, Any]] = []
    seen_cast: set[str] = set()
    seen_crew: set[tuple[str, str]] = set()

    for c in credits:
        name = (getattr(c, "name", "") or "").strip()
        cat = (getattr(c, "category", "") or "").strip().lower()
        chars = getattr(c, "characters", None) or []
        if not name:
            continue
        if cat == "director" and len(crew_people) < 2:
            if (name, "Director") not in seen_crew:
                seen_crew.add((name, "Director"))
                crew_people.append({"name": name, "role": "Director", "kind": "crew", "profile_url": None})
        elif cat in ("writer", "producer") and len(crew_people) < 2:
            role = "Producer" if cat == "producer" else "Writer"
            if (name, role) not in seen_crew:
                seen_crew.add((name, role))
                crew_people.append({"name": name, "role": role, "kind": "crew", "profile_url": None})
        elif cat in ("cast", "actor", "actress") and name not in seen_cast:
            seen_cast.add(name)
            role = (chars[0] if chars else "Cast").strip() or "Cast"
            cast_people.append({"name": name, "role": role, "kind": "cast", "profile_url": None})

    crew_people = crew_people[:2]
    cast_slots = max(0, 10 - len(crew_people))
    return (cast_people[:cast_slots] + crew_people)[:10]


def enrich_movies_with_imdb(
    movies: list[dict[str, Any]],
    *,
    today_str: Optional[str] = None,
    cache_path: Path = DEFAULT_IMDB_CACHE_PATH,
    tmdb_api_key: Optional[str] = None,
) -> tuple[int, int]:
    """Enrich movies in-place with IMDb rating (1st priority for released movies)
    and IMDb cast/crew (2nd priority fallback when TMDB cast_crew is empty).

    Resolves exact ``imdb_id`` via TMDB ``/movie/{tmdb_id}/external_ids`` first when
    ``tmdb_id`` and ``TMDB_API_KEY`` are available, falling back to ``pyimdb.search_titles``.

    Returns:
        (imdb_rating_applied_count, imdb_cast_fallback_count)
    """
    ref_today = today_str or today_ist_str()
    api_key = tmdb_api_key if tmdb_api_key is not None else os.getenv("TMDB_API_KEY")
    cache = _load_cache(cache_path)
    dirty = False
    rating_applied = 0
    cast_fallback = 0

    with httpx.Client(timeout=12.0) as tmdb_client:
        for m in movies:
            title = (m.get("title") or "").strip()
            if not title:
                continue

            # Unreleased / coming_soon movies: never show review ratings, keep BMS likes_text only
            if not _is_released(m, ref_today):
                m["review_rating"] = None
                continue

            tmdb_id = m.get("tmdb_id")
            target_year = _extract_year(m)
            cache_key = f"tmdb:{int(tmdb_id)}" if tmdb_id else f"{_norm_title(title)}|{target_year or ''}"
            entry = cache.get(cache_key)

            # Fall back to legacy title-keyed entries (with or without year) if current key missed or lacked a rating
            if not entry or not entry.get("rating"):
                for alt_key in (
                    f"{_norm_title(title)}|{target_year or ''}",
                    f"{_norm_title(title)}|",
                ):
                    if alt_key == cache_key:
                        continue
                    alt = cache.get(alt_key)
                    if alt and alt.get("rating"):
                        entry = alt
                        break
                    if not entry and alt and alt.get("imdb_id"):
                        entry = alt

            # Re-check released movies whose cached entry is missing a rating (newly released films gain votes quickly)
            known_imdb_id: Optional[str] = entry.get("imdb_id") if isinstance(entry, dict) else None
            needs_refresh = entry is None or (not entry.get("rating"))

            if needs_refresh:
                imdb_id: Optional[str] = known_imdb_id
                try:
                    # 1. Exact imdb_id lookup via TMDB external_ids (avoids title search misses)
                    if not imdb_id and tmdb_id and api_key:
                        try:
                            resp = _tmdb_get(
                                tmdb_client,
                                f"https://api.themoviedb.org/3/movie/{int(tmdb_id)}",
                                params={"api_key": api_key, "append_to_response": "external_ids"},
                            )
                            if resp.status_code == 200:
                                det = resp.json() or {}
                                # Guard: do not trust a TMDB id whose language contradicts the movie.
                                expected = set(_movie_lang_codes(m.get("languages")))
                                det_lang = (det.get("original_language") or "").strip().lower()
                                det_title = (det.get("title") or det.get("original_title") or "").strip()
                                mismatch = bool(expected and det_lang and det_lang not in expected)
                                if not mismatch and det_title and det.get("id") is not None:
                                    q_norm = _norm_title(title)
                                    d_norm = _norm_title(det.get("title") or "")
                                    d_orig = _norm_title(det.get("original_title") or "")
                                    if q_norm and q_norm not in (d_norm, d_orig):
                                        from difflib import SequenceMatcher
                                        sim = max(
                                            SequenceMatcher(None, q_norm, d_norm).ratio() if d_norm else 0.0,
                                            SequenceMatcher(None, q_norm, d_orig).ratio() if d_orig else 0.0,
                                        )
                                        if sim < 0.6:
                                            mismatch = True
                                if mismatch:
                                    imdb_id = None
                                else:
                                    ext = det.get("external_ids") or det
                                    imdb_id = (ext.get("imdb_id") if isinstance(ext, dict) else None) or None
                        except Exception:
                            imdb_id = None

                    # 2. Fallback: title search via pyimdb (tries full title, prefix before -/:, and suffix after -/:)
                    if not imdb_id:
                        clean_q = re.sub(r"\([^)]*\)|\[[^\]]*\]", "", title).strip() or title
                        match_year = None if m.get("status") == "re_release" else target_year
                        candidates_q = [clean_q]
                        base_q = _strip_subtitle(clean_q)
                        if base_q and _norm_title(base_q) != _norm_title(clean_q):
                            candidates_q.append(base_q)
                        for sep in (" - ", " – ", ": "):
                            if sep in clean_q:
                                after = clean_q.split(sep, 1)[1].strip()
                                if len(after) >= 3 and _norm_title(after) not in {_norm_title(c) for c in candidates_q}:
                                    candidates_q.append(after)
                        for cand in candidates_q:
                            hits = pyimdb.search_titles(cand)
                            hit = _pick_best_imdb_hit(cand, match_year, hits)
                            if hit and getattr(hit, "imdb_id", None):
                                imdb_id = hit.imdb_id
                                break

                    if imdb_id:
                        detail = pyimdb.get_title_detail(imdb_id)
                        d_type = (getattr(detail, "title_type", None) or "").strip()
                        d_year = getattr(detail, "start_year", None)
                        type_ok = d_type in ("", "movie", "feature", "tvMovie")
                        year_ok = (
                            m.get("status") == "re_release"
                            or target_year is None
                            or d_year is None
                            or abs(int(target_year) - int(d_year)) <= 1
                        )
                        if type_ok and year_ok:
                            avg = getattr(detail, "average_rating", None)
                            votes = getattr(detail, "num_votes", None)
                            entry = {
                                "imdb_id": imdb_id,
                                "rating": _format_imdb_rating(avg, votes),
                                "votes": int(votes) if votes is not None else None,
                                "cast_crew": _build_cast_crew_from_imdb(detail),
                            }
                        else:
                            entry = {"imdb_id": None, "rating": None, "votes": None, "cast_crew": []}
                    else:
                        entry = {"imdb_id": None, "rating": None, "votes": None, "cast_crew": []}
                except Exception:
                    entry = {"imdb_id": None, "rating": None, "votes": None, "cast_crew": []}

                cache[cache_key] = entry
                dirty = True
                time.sleep(0.15)

            # 1st priority rating: IMDb rating if available, else keep BMS review_rating tagged as bms:
            if entry.get("rating"):
                raw_r = str(entry["rating"])
                if not raw_r.startswith("imdb:"):
                    raw_r = f"imdb:{raw_r}"
                base_r = raw_r.split("(", 1)[0].strip()
                if entry.get("votes") is not None:
                    v_fmt = _format_votes(entry.get("votes"))
                    raw_r = f"{base_r}({v_fmt})" if v_fmt else base_r
                m["review_rating"] = raw_r
                rating_applied += 1
            elif m.get("review_rating"):
                raw_bms = str(m["review_rating"]).strip()
                if not raw_bms.startswith(("imdb:", "bms:")):
                    raw_bms = f"bms:{raw_bms}"
                vm = re.match(r"^(.*?\b\d+(?:\.\d+)?/10)\s*\(([^)]+)\)\s*$", raw_bms)
                if vm:
                    v_fmt = _format_votes(vm.group(2))
                    raw_bms = f"{vm.group(1)}({v_fmt})" if v_fmt else vm.group(1)
                elif "(" not in raw_bms and "/10" in raw_bms:
                    raw_bms = f"{raw_bms}(<10)"
                m["review_rating"] = raw_bms

            # 2nd priority cast/crew fallback: only if TMDB cast_crew is empty
            if not m.get("cast_crew") and entry.get("cast_crew"):
                m["cast_crew"] = entry["cast_crew"]
                cast_fallback += 1

    if dirty:
        _save_cache(cache_path, cache)

    if movies:
        print(f"[IMDb summary] imdb_rating_applied={rating_applied}, imdb_cast_fallback={cast_fallback}")

    return rating_applied, cast_fallback

