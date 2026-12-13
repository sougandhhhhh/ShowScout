"""TMDB lookup and enrichment with on-disk caching and strict title+year matching."""

from __future__ import annotations

import json
import os
import re
import time
from datetime import datetime, timedelta
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlparse

import httpx
from dotenv import load_dotenv

load_dotenv()

TMDB_HOST = "api.themoviedb.org"
TMDB_SEARCH_URL = "https://api.themoviedb.org/3/search/movie"
TMDB_DISCOVER_URL = "https://api.themoviedb.org/3/discover/movie"
TMDB_UPCOMING_URL = "https://api.themoviedb.org/3/movie/upcoming"
TMDB_DETAILS_URL = "https://api.themoviedb.org/3/movie/{tmdb_id}"
TMDB_CREDITS_URL = "https://api.themoviedb.org/3/movie/{tmdb_id}/credits"
TMDB_POSTER_BASE = "https://image.tmdb.org/t/p/w500"
TMDB_PROFILE_BASE = "https://image.tmdb.org/t/p/w185"
DEFAULT_CACHE_PATH = Path("output/tmdb_cache.json")

_EVENT_TITLE_RE = re.compile(
    r"\b(?:film\s+festival|festival|live\s+viewing|world\s+tour|concert|stand[-\s]?up|"
    r"symphony|orchestra|ballet|opera|awards\s+show|comedy\s+tour|live\s+show)\b",
    re.I,
)

_CACHED_TMDB_DOH_IP: Optional[str] = None
_DOH_CLIENT: Optional[httpx.Client] = None


def _resolve_tmdb_doh_ip() -> Optional[str]:
    """Resolve api.themoviedb.org via DNS-over-HTTPS when ISP DNS sinkholes it."""
    global _CACHED_TMDB_DOH_IP
    if _CACHED_TMDB_DOH_IP:
        return _CACHED_TMDB_DOH_IP
    for doh_url in (
        f"https://dns.google/resolve?name={TMDB_HOST}&type=A",
        f"https://cloudflare-dns.com/dns-query?name={TMDB_HOST}&type=A",
    ):
        try:
            r = httpx.get(doh_url, headers={"Accept": "application/dns-json"}, timeout=6.0)
            if r.status_code != 200:
                continue
            for ans in r.json().get("Answer") or []:
                if ans.get("type") == 1 and ans.get("data"):
                    _CACHED_TMDB_DOH_IP = str(ans["data"]).strip()
                    return _CACHED_TMDB_DOH_IP
        except Exception:
            continue
    return None


def _tmdb_get(client: httpx.Client, url: str, *, params: dict[str, Any]) -> httpx.Response:
    """GET a TMDB endpoint, falling back to DoH IP + SNI if ISP DNS blocks api.themoviedb.org."""
    global _DOH_CLIENT
    try:
        if _CACHED_TMDB_DOH_IP is None:
            return client.get(url, params=params)
    except (httpx.ConnectTimeout, httpx.ConnectError):
        pass

    doh_ip = _resolve_tmdb_doh_ip()
    if not doh_ip:
        return client.get(url, params=params)

    if _DOH_CLIENT is None or _DOH_CLIENT.is_closed:
        _DOH_CLIENT = httpx.Client(verify=False, timeout=12.0)

    parsed = urlparse(url)
    ip_url = f"https://{doh_ip}{parsed.path}"
    req = _DOH_CLIENT.build_request(
        "GET",
        ip_url,
        params=params,
        headers={"Host": TMDB_HOST},
        extensions={"sni_hostname": TMDB_HOST},
    )
    return _DOH_CLIENT.send(req)

TMDB_LANG_NAMES: dict[str, str] = {
    "ml": "Malayalam",
    "ta": "Tamil",
    "hi": "Hindi",
    "te": "Telugu",
    "kn": "Kannada",
    "en": "English",
}


def _norm_title(title: str) -> str:
    # Strip parenthetical tags like (1993), (Tamil), etc.
    cleaned = re.sub(r"\([^)]*\)", "", title or "")
    return re.sub(r"[^a-z0-9]+", " ", cleaned.lower()).strip()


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


def _is_confident_match(
    query_title: str,
    query_year: Optional[int],
    query_date: str,
    candidate: dict[str, Any],
) -> bool:
    q_norm = _norm_title(query_title)
    if not q_norm:
        return False

    c_title = _norm_title(candidate.get("title") or "")
    c_orig = _norm_title(candidate.get("original_title") or "")
    c_date = candidate.get("release_date") or ""
    c_year = int(c_date[:4]) if len(c_date) >= 4 and c_date[:4].isdigit() else None

    if query_year is not None and c_year is not None and abs(query_year - c_year) > 1:
        return False

    if q_norm in (c_title, c_orig):
        return True

    # Strip short prefix like "AOT - "
    q_short = re.sub(r"^[a-z0-9]{2,5}\s*[-:]\s*", "", query_title, flags=re.I)
    q_short_norm = _norm_title(q_short)
    if q_short_norm and q_short_norm in (c_title, c_orig):
        return True

    best_sim = max(
        SequenceMatcher(None, q_norm, c_title).ratio() if c_title else 0.0,
        SequenceMatcher(None, q_norm, c_orig).ratio() if c_orig else 0.0,
    )
    if query_date and c_date and query_date == c_date:
        return best_sim >= 0.55 or (c_title.startswith(q_norm) or q_norm.startswith(c_title))

    if query_year is not None and c_year is not None and abs(query_year - c_year) <= 1:
        return best_sim >= 0.88

    return False


def _build_cast_crew_from_credits(data: dict[str, Any]) -> list[dict[str, Any]]:
    # 1. Compulsory crew: Director(s) and Producer(s)
    crew_people: list[dict[str, Any]] = []
    seen_crew: set[tuple[str, str]] = set()
    for target_job in ("director", "producer"):
        for member in data.get("crew") or []:
            job = (member.get("job") or "").strip()
            if job.lower() == target_job:
                name = (member.get("name") or "").strip()
                if name and (name, job) not in seen_crew:
                    seen_crew.add((name, job))
                    crew_people.append(
                        {
                            "name": name,
                            "role": job,
                            "kind": "crew",
                            "profile_url": (
                                f"{TMDB_PROFILE_BASE}{member['profile_path']}"
                                if member.get("profile_path")
                                else None
                            ),
                        }
                    )
                    if target_job == "producer" and sum(1 for c in crew_people if c["role"].lower() == "producer") >= 2:
                        break

    # Cap compulsory crew to leave room for cast, max 10 total
    crew_people = crew_people[:4]
    cast_slots = max(0, 10 - len(crew_people))

    # 2. Cast: Actors (gender == 2) first, then Heroines (gender == 1), then others, preserving TMDB billing order
    raw_cast = [m for m in (data.get("cast") or []) if (m.get("name") or "").strip()]
    top_cast = raw_cast[: max(cast_slots + 6, 16)]
    actors = [m for m in top_cast if m.get("gender") == 2]
    heroines = [m for m in top_cast if m.get("gender") == 1]
    others = [m for m in top_cast if m.get("gender") not in (1, 2)]
    ordered_cast = (actors + heroines + others)[:cast_slots]

    cast_people: list[dict[str, Any]] = []
    seen_cast: set[str] = set()
    for member in ordered_cast:
        name = (member.get("name") or "").strip()
        if not name or name in seen_cast:
            continue
        seen_cast.add(name)
        role = (member.get("character") or "Cast").strip() or "Cast"
        cast_people.append(
            {
                "name": name,
                "role": role,
                "kind": "cast",
                "profile_url": (
                    f"{TMDB_PROFILE_BASE}{member['profile_path']}"
                    if member.get("profile_path")
                    else None
                ),
            }
        )

    return (cast_people + crew_people)[:10]


def _fetch_credits(client: httpx.Client, api_key: str, tmdb_id: int) -> list[dict[str, Any]]:
    try:
        resp = _tmdb_get(
            client,
            TMDB_CREDITS_URL.format(tmdb_id=tmdb_id),
            params={"api_key": api_key},
        )
        if resp.status_code == 429:
            time.sleep(2.0)
            resp = _tmdb_get(client, TMDB_CREDITS_URL.format(tmdb_id=tmdb_id), params={"api_key": api_key})
        resp.raise_for_status()
        data = resp.json()
    except Exception:
        return []

    return _build_cast_crew_from_credits(data)


def enrich_movies_with_tmdb(
    movies: list[dict[str, Any]],
    *,
    api_key: Optional[str] = None,
    cache_path: Path = DEFAULT_CACHE_PATH,
) -> tuple[int, int]:
    """Enrich movie dicts in-place with tmdb_id, synopsis, and poster_url.

    Returns:
        (matched_count, unmatched_count)
    """
    key = api_key or os.getenv("TMDB_API_KEY")
    cache = _load_cache(cache_path)
    matched = 0
    unmatched = 0
    dirty = False

    client = httpx.Client(timeout=12.0) if key else None
    try:
        for m in movies:
            title = (m.get("title") or "").strip()
            rel_date = m.get("release_date") or ""
            rel_year = int(rel_date[:4]) if len(rel_date) >= 4 and rel_date[:4].isdigit() else None
            cache_key = f"{_norm_title(title)}|{rel_year or ''}"

            entry = cache.get(cache_key)
            # Re-check previously unmatched entries or matched entries missing cast_crew
            needs_lookup = (
                entry is None
                or entry.get("tmdb_id") is None
                or "cast_crew" not in entry
            )
            if needs_lookup and client and key and title:
                if entry and entry.get("tmdb_id") is not None:
                    entry["cast_crew"] = _fetch_credits(client, key, int(entry["tmdb_id"]))
                    cache[cache_key] = entry
                    dirty = True
                    time.sleep(0.1)
                else:
                    search_q = re.sub(r"\([^)]*\)", "", title).strip()
                    params: dict[str, Any] = {
                        "api_key": key,
                        "query": search_q,
                        "include_adult": "false",
                    }
                    if rel_year:
                        params["year"] = rel_year

                    try:
                        resp = _tmdb_get(client, TMDB_SEARCH_URL, params=params)
                        if resp.status_code == 429:
                            time.sleep(2.0)
                            resp = _tmdb_get(client, TMDB_SEARCH_URL, params=params)
                        resp.raise_for_status()
                        results = resp.json().get("results") or []

                        if not results and "year" in params:
                            params.pop("year")
                            resp = _tmdb_get(client, TMDB_SEARCH_URL, params=params)
                            resp.raise_for_status()
                            results = resp.json().get("results") or []

                        if not results:
                            short_q = re.sub(r"^[a-z0-9]{2,5}\s*[-:]\s*", "", search_q, flags=re.I).strip()
                            if short_q and short_q != search_q:
                                p2 = {"api_key": key, "query": short_q, "include_adult": "false"}
                                if rel_year:
                                    p2["year"] = rel_year
                                results = _tmdb_get(client, TMDB_SEARCH_URL, params=p2).json().get("results") or []

                        confident = [r for r in results if _is_confident_match(title, rel_year, rel_date, r)]
                        if len(confident) == 1 or (
                            len(confident) > 1
                            and (
                                confident[0].get("popularity", 0) > confident[1].get("popularity", 0) * 1.5
                                or (rel_date and confident[0].get("release_date") == rel_date)
                            )
                        ):
                            best = confident[0]
                            tid = best.get("id")
                            entry = {
                                "tmdb_id": tid,
                                "synopsis": (best.get("overview") or "").strip() or None,
                                "poster_url": (
                                    f"{TMDB_POSTER_BASE}{best['poster_path']}"
                                    if best.get("poster_path")
                                    else None
                                ),
                                "cast_crew": _fetch_credits(client, key, int(tid)) if tid else [],
                            }
                        else:
                            entry = {"tmdb_id": None, "synopsis": None, "poster_url": None, "cast_crew": []}
                    except Exception:
                        entry = {"tmdb_id": None, "synopsis": None, "poster_url": None, "cast_crew": []}

                    cache[cache_key] = entry
                    dirty = True
                    time.sleep(0.15)

            if entry and entry.get("tmdb_id") is not None:
                m["tmdb_id"] = entry["tmdb_id"]
                m["cast_crew"] = entry.get("cast_crew") or []
                if not m.get("synopsis") and entry.get("synopsis"):
                    m["synopsis"] = entry["synopsis"]
                if not m.get("poster_url") and entry.get("poster_url"):
                    m["poster_url"] = entry["poster_url"]
                matched += 1
            else:
                m["tmdb_id"] = None
                m["cast_crew"] = []
                unmatched += 1
    finally:
        if client:
            client.close()
        if dirty:
            _save_cache(cache_path, cache)

    return matched, unmatched


def _extract_in_cbfc(release_dates_payload: dict[str, Any]) -> Optional[str]:
    for entry in release_dates_payload.get("results") or []:
        if entry.get("iso_3166_1") == "IN":
            for rel in entry.get("release_dates") or []:
                cert = (rel.get("certification") or "").strip().upper()
                if cert in ("U", "UA", "A"):
                    return cert
                if "U/A" in cert or "UA" in cert:
                    return "UA"
    return None


def fetch_coming_soon_movies_from_tmdb(
    existing_movies: list[dict[str, Any]],
    today_str: str,
    *,
    target_count: int = 10,
    api_key: Optional[str] = None,
) -> tuple[list[dict[str, Any]], Optional[str]]:
    """Fetch upcoming releases (up to target_count total coming_soon movies) directly from TMDB.

    Returns:
        (new_coming_soon_movie_dicts, error_message_if_blocked)
    """
    existing_coming = [m for m in existing_movies if m.get("status") == "coming_soon"]
    needed = max(0, target_count - len(existing_coming))
    if needed == 0:
        return [], None

    key = api_key or os.getenv("TMDB_API_KEY")
    if not key:
        return [], "TMDB_API_KEY is not configured."

    existing_tmdb_ids = {int(m["tmdb_id"]) for m in existing_movies if m.get("tmdb_id") is not None}
    existing_titles = {_norm_title(m.get("title") or "") for m in existing_movies if m.get("title")}

    try:
        today_dt = datetime.strptime(today_str, "%Y-%m-%d").date()
    except Exception:
        today_dt = datetime.utcnow().date()
    start_date = (today_dt + timedelta(days=1)).strftime("%Y-%m-%d")
    end_date = (today_dt + timedelta(days=180)).strftime("%Y-%m-%d")

    candidates: list[dict[str, Any]] = []
    seen_cands: set[int] = set()

    try:
        with httpx.Client(timeout=12.0) as client:
            for lang in ("ml", "en", "hi", "ta", "te"):
                resp = _tmdb_get(
                    client,
                    TMDB_DISCOVER_URL,
                    params={
                        "api_key": key,
                        "region": "IN",
                        "with_original_language": lang,
                        "primary_release_date.gte": start_date,
                        "primary_release_date.lte": end_date,
                        "sort_by": "popularity.desc",
                        "include_adult": "false",
                    },
                )
                resp.raise_for_status()
                for item in resp.json().get("results") or []:
                    tid = item.get("id")
                    if not tid or tid in seen_cands:
                        continue
                    seen_cands.add(int(tid))
                    candidates.append(item)

            up_resp = _tmdb_get(
                client,
                TMDB_UPCOMING_URL,
                params={"api_key": key, "region": "IN"},
            )
            if up_resp.status_code == 200:
                for item in up_resp.json().get("results") or []:
                    tid = item.get("id")
                    if not tid or tid in seen_cands:
                        continue
                    seen_cands.add(int(tid))
                    candidates.append(item)

            candidates.sort(key=lambda x: float(x.get("popularity") or 0.0), reverse=True)

            added: list[dict[str, Any]] = []
            for item in candidates:
                if len(added) >= needed:
                    break
                tid = int(item["id"])
                title = (item.get("title") or "").strip()
                rel_date = (item.get("release_date") or "").strip()
                poster_path = item.get("poster_path")
                if not title or _EVENT_TITLE_RE.search(title) or not poster_path or not rel_date or rel_date <= today_str:
                    continue
                if tid in existing_tmdb_ids or _norm_title(title) in existing_titles:
                    continue

                det_resp = _tmdb_get(
                    client,
                    TMDB_DETAILS_URL.format(tmdb_id=tid),
                    params={"api_key": key, "append_to_response": "credits,release_dates"},
                )
                if det_resp.status_code != 200:
                    continue
                det = det_resp.json()
                slug_base = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-") or "movie"
                orig_lang_code = (det.get("original_language") or "").strip().lower()
                langs = [TMDB_LANG_NAMES.get(orig_lang_code, "English")]
                for sl in det.get("spoken_languages") or []:
                    eng_name = (sl.get("english_name") or "").strip()
                    if eng_name in TMDB_LANG_NAMES.values() and eng_name not in langs:
                        langs.append(eng_name)

                genres = [g["name"] for g in (det.get("genres") or []) if g.get("name")]
                runtime = det.get("runtime")
                runtime_min = int(runtime) if isinstance(runtime, int) and runtime > 0 else None
                cast_crew = _build_cast_crew_from_credits(det.get("credits") or {})

                added.append(
                    {
                        "movie_id": f"{slug_base}-tmdb{tid}",
                        "title": title,
                        "languages": langs[:4],
                        "genres": genres[:4],
                        "cbfc_rating": _extract_in_cbfc(det.get("release_dates") or {}),
                        "runtime_minutes": runtime_min,
                        "release_date": rel_date,
                        "status": "coming_soon",
                        "review_rating": None,
                        "likes_text": None,
                        "synopsis": (det.get("overview") or "").strip() or None,
                        "poster_url": f"{TMDB_POSTER_BASE}{poster_path}",
                        "tmdb_id": tid,
                        "cast_crew": cast_crew,
                    }
                )
                existing_tmdb_ids.add(tid)
                existing_titles.add(_norm_title(title))
                time.sleep(0.1)

            return added, None
    except Exception as exc:
        return [], f"TMDB API request failed: {exc}"
