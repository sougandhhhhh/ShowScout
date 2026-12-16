"""TMDB lookup and enrichment with on-disk caching and strict title+year matching."""

from __future__ import annotations

import json
import os
import random
import re
import time
from datetime import date, datetime, timedelta
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlparse

import httpx
from dotenv import load_dotenv

from engine.time_utils import today_ist_str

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
DEFAULT_ALIASES_PATH = Path(__file__).resolve().parent / "title_aliases.json"

_FILLER_WORDS = frozenset({
    "chapter", "part", "beyond", "the", "shadows", "of", "and", "in", "on",
    "to", "for", "a", "an", "vol", "volume", "episode", "story", "chronicles",
    "saga", "returns", "rise", "beginning", "begins", "origins", "legend",
    "tale", "tales",
})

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
_LANG_NAME_TO_CODE: dict[str, str] = {v.lower(): k for k, v in TMDB_LANG_NAMES.items()}


def _norm_title(title: str) -> str:
    # Strip trailing/embedded year tags like (1993), [2001] and language tags like (Tamil)
    cleaned = re.sub(r"\([^)]*\)|\[[^\]]*\]", "", title or "")
    return re.sub(r"[^a-z0-9]+", " ", cleaned.lower()).strip()


def _strip_subtitle(title: str) -> str:
    """Strip parenthetical tags and any subtitle after the first colon or spaced dash."""
    cleaned = re.sub(r"\([^)]*\)", "", title or "").strip()
    parts = re.split(r"\s*:\s*|\s+[-–—]\s+|[-–—]\s+", cleaned, maxsplit=1)
    return parts[0].strip() if parts and parts[0].strip() else cleaned


def _significant_words(title: str) -> list[str]:
    """Normalize title and drop common filler words for fuzzy title matching."""
    norm = _norm_title(title)
    return [w for w in norm.split() if w and w not in _FILLER_WORDS]


def _extract_india_release_date(det: dict[str, Any]) -> Optional[str]:
    """Return India theatrical release date (YYYY-MM-DD) from TMDB release_dates, if any."""
    rd = det.get("release_dates") or {}
    for entry in rd.get("results") or []:
        if entry.get("iso_3166_1") != "IN":
            continue
        dates: list[tuple[int, str]] = []
        for rel in entry.get("release_dates") or []:
            d = (rel.get("release_date") or "")[:10]
            if len(d) == 10 and d[4] == "-" and d[:4].isdigit():
                try:
                    typ = int(rel.get("type") or 99)
                except (TypeError, ValueError):
                    typ = 99
                dates.append((typ, d))
        if dates:
            # Prefer theatrical (type 3); otherwise earliest listed release
            for typ, d in dates:
                if typ == 3:
                    return d
            return sorted(d for _, d in dates)[0]
    return None


def _effective_release_date(det: dict[str, Any]) -> Optional[str]:
    return _extract_india_release_date(det) or (det.get("release_date") or "").strip()[:10] or None


def _parse_iso_date(date_str: str | None) -> Optional[date]:
    s = (date_str or "").strip()
    if len(s) < 10:
        return None
    try:
        return datetime.strptime(s[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


def _movie_lang_codes(languages: list[str] | None) -> list[str]:
    codes: list[str] = []
    for lang in languages or []:
        code = _LANG_NAME_TO_CODE.get((lang or "").strip().lower())
        if code and code not in codes:
            codes.append(code)
    return codes


def _load_title_aliases(aliases_path: Path) -> dict[str, int]:
    """Load manual title -> tmdb_id overrides, keyed by normalized title."""
    if not aliases_path.exists():
        return {}
    try:
        raw = json.loads(aliases_path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return {}
        out: dict[str, int] = {}
        for k, v in raw.items():
            nk = _norm_title(str(k))
            if nk and isinstance(v, int):
                out[nk] = v
        return out
    except Exception:
        return {}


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
    languages: list[str] | None = None,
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

    # Reject same-title foreign films when movie languages are known
    # (e.g. Russian "Ramayana" 1976 or Korean "Gentleman" 2022).
    expected_codes = set(_movie_lang_codes(languages))
    c_lang = (candidate.get("original_language") or "").strip().lower()
    if expected_codes and c_lang and c_lang not in expected_codes:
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


def _fuzzy_match_candidates(
    query_title: str,
    query_date: str,
    languages: list[str] | None,
    results: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Match on (a) first 1-2 significant words (subtitle-stripped), (b) +/-1 month release date,
    and (c) primary original_language match. Sorted by closest release date, then popularity.
    """
    q_dt = _parse_iso_date(query_date)
    if q_dt is None:
        return []

    q_sig = _significant_words(_strip_subtitle(query_title)) or _significant_words(query_title)
    if not q_sig:
        return []
    q_prefix = q_sig[:2]

    expected_codes = set(_movie_lang_codes(languages))

    matched: list[tuple[int, float, dict[str, Any]]] = []
    for cand in results:
        c_dt = _parse_iso_date(cand.get("release_date"))
        if c_dt is None:
            continue
        day_diff = abs((q_dt - c_dt).days)
        if day_diff > 31:
            continue

        cand_lang = (cand.get("original_language") or "").strip().lower()
        if expected_codes and cand_lang and cand_lang not in expected_codes:
            continue

        title_hit = False
        for raw_ct in (cand.get("title") or "", cand.get("original_title") or ""):
            if not raw_ct:
                continue
            c_sig = _significant_words(_strip_subtitle(raw_ct)) or _significant_words(raw_ct)
            if c_sig and c_sig[:2] == q_prefix:
                title_hit = True
                break
        if not title_hit:
            continue

        matched.append((day_diff, -float(cand.get("popularity") or 0.0), cand))

    matched.sort(key=lambda item: (item[0], item[1]))
    return [item[2] for item in matched]


def _build_cast_crew_from_credits(data: dict[str, Any]) -> list[dict[str, Any]]:
    # 1. Last 2 slots allotted for Director and Producer (1 Director + 1 Producer when available)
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
                    break

    crew_people = crew_people[:2]
    cast_slots = max(0, 10 - len(crew_people))

    # 2. Cast: preserve exact TMDB billing order (do not reorder by gender)
    raw_cast = [m for m in (data.get("cast") or []) if (m.get("name") or "").strip()]
    raw_cast.sort(key=lambda m: m.get("order", 9999))

    cast_people: list[dict[str, Any]] = []
    seen_cast: set[str] = set()
    for member in raw_cast:
        if len(cast_people) >= cast_slots:
            break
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


def _fetch_movie_entry_by_id(client: httpx.Client, api_key: str, tmdb_id: int) -> dict[str, Any]:
    """Fetch TMDB movie details and credits by explicit TMDB ID."""
    try:
        resp = _tmdb_get(
            client,
            TMDB_DETAILS_URL.format(tmdb_id=tmdb_id),
            params={"api_key": api_key, "append_to_response": "credits,release_dates"},
        )
        if resp.status_code == 429:
            time.sleep(2.0)
            resp = _tmdb_get(
                client,
                TMDB_DETAILS_URL.format(tmdb_id=tmdb_id),
                params={"api_key": api_key, "append_to_response": "credits,release_dates"},
            )
        resp.raise_for_status()
        det = resp.json()
        return {
            "tmdb_id": int(det.get("id") or tmdb_id),
            "title": (det.get("title") or "").strip() or None,
            "original_title": (det.get("original_title") or "").strip() or None,
            "release_date": _effective_release_date(det),
            "original_language": (det.get("original_language") or "").strip().lower() or None,
            "synopsis": (det.get("overview") or "").strip() or None,
            "poster_url": (
                f"{TMDB_POSTER_BASE}{det['poster_path']}"
                if det.get("poster_path")
                else None
            ),
            "cast_crew": _build_cast_crew_from_credits(det.get("credits") or {}),
        }
    except Exception:
        return {"tmdb_id": None, "synopsis": None, "poster_url": None, "cast_crew": []}


def _entry_is_valid_for_movie(entry: dict[str, Any] | None, movie: dict[str, Any]) -> bool:
    """Validate a cached TMDB entry against the movie's title and languages.

    Legacy entries without metadata are treated as invalid so they are
    re-verified against TMDB instead of being trusted forever.
    """
    if not entry or entry.get("tmdb_id") is None:
        return False
    has_title = bool(entry.get("title") or entry.get("original_title"))
    has_lang = bool(entry.get("original_language"))
    has_date = bool(entry.get("release_date"))
    if not (has_title or has_lang or has_date):
        return False

    expected_codes = set(_movie_lang_codes(movie.get("languages")))
    e_lang = (entry.get("original_language") or "").strip().lower()
    if expected_codes and e_lang and e_lang not in expected_codes:
        return False

    if has_title:
        q_norm = _norm_title(movie.get("title") or "")
        q_base = _norm_title(_strip_subtitle(movie.get("title") or ""))
        cand_norms = {
            n for n in (_norm_title(entry.get("title") or ""), _norm_title(entry.get("original_title") or "")) if n
        }
        if q_norm and cand_norms and q_norm not in cand_norms and q_base not in cand_norms:
            best_sim = max(SequenceMatcher(None, q_norm, c).ratio() for c in cand_norms)
            if best_sim < 0.6:
                return False
    return True


def _search_tmdb_results(
    client: httpx.Client,
    api_key: str,
    query: str,
    rel_year: Optional[int],
) -> list[dict[str, Any]]:
    params: dict[str, Any] = {
        "api_key": api_key,
        "query": query,
        "include_adult": "false",
    }
    if rel_year:
        params["year"] = rel_year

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

    return results


def enrich_movies_with_tmdb(
    movies: list[dict[str, Any]],
    *,
    api_key: Optional[str] = None,
    cache_path: Path = DEFAULT_CACHE_PATH,
    aliases_path: Path = DEFAULT_ALIASES_PATH,
) -> tuple[int, int]:
    """Enrich movie dicts in-place with tmdb_id, synopsis, and cast_crew.

    Returns:
        (matched_count, unmatched_count)
    """
    key = api_key or os.getenv("TMDB_API_KEY")
    cache = _load_cache(cache_path)
    aliases = _load_title_aliases(aliases_path)
    matched = 0
    unmatched = 0
    unmatched_titles: list[str] = []
    dirty = False

    client = httpx.Client(timeout=httpx.Timeout(12.0, connect=2.5)) if key else None
    try:
        for m in movies:
            title = (m.get("title") or "").strip()
            rel_date = m.get("release_date") or ""
            rel_year = int(rel_date[:4]) if len(rel_date) >= 4 and rel_date[:4].isdigit() else None
            norm_t = _norm_title(title)
            cache_key = f"{norm_t}|{rel_year or ''}"
            alias_id = aliases.get(norm_t)

            entry = cache.get(cache_key)
            entry_valid = _entry_is_valid_for_movie(entry, m)
            if alias_id is not None:
                needs_lookup = (
                    entry is None
                    or entry.get("tmdb_id") != alias_id
                    or "cast_crew" not in entry
                )
            else:
                # Re-check unmatched entries, missing cast_crew, or invalid/stale matches
                needs_lookup = (
                    entry is None
                    or entry.get("tmdb_id") is None
                    or "cast_crew" not in entry
                    or not entry_valid
                )

            if needs_lookup and client and key and title:
                if alias_id is not None:
                    entry = _fetch_movie_entry_by_id(client, key, alias_id)
                    if entry.get("tmdb_id") is not None:
                        print(f"[TMDB alias override] {title!r} -> id={alias_id}")
                    cache[cache_key] = entry
                    dirty = True
                    time.sleep(0.1)
                elif entry and entry.get("tmdb_id") is not None and entry_valid:
                    entry["cast_crew"] = _fetch_credits(client, key, int(entry["tmdb_id"]))
                    cache[cache_key] = entry
                    dirty = True
                    time.sleep(0.1)
                else:
                    ym = re.search(r"[\(\[]\s*(19\d{2}|20\d{2})\s*[\)\]]", title)
                    title_year = int(ym.group(1)) if ym else None
                    query_year = title_year or rel_year
                    search_q = re.sub(r"\([^)]*\)|\[[^\]]*\]", "", title).strip()
                    try:
                        results = _search_tmdb_results(client, key, search_q, query_year)

                        if not results:
                            short_q = re.sub(r"^[a-z0-9]{2,5}\s*[-:]\s*", "", search_q, flags=re.I).strip()
                            if short_q and short_q != search_q:
                                results = _search_tmdb_results(client, key, short_q, query_year)

                        langs = m.get("languages")
                        confident = [r for r in results if _is_confident_match(title, query_year, rel_date, r, langs)]
                        if not confident:
                            base_q = _strip_subtitle(search_q)
                            if base_q and _norm_title(base_q) != _norm_title(search_q):
                                extra_results = _search_tmdb_results(client, key, base_q, query_year)
                                seen_ids = {r.get("id") for r in results if r.get("id") is not None}
                                for er in extra_results:
                                    if er.get("id") not in seen_ids:
                                        results.append(er)
                                        seen_ids.add(er.get("id"))
                                confident = [r for r in results if _is_confident_match(title, query_year, rel_date, r, langs)]

                        best: Optional[dict[str, Any]] = None
                        if len(confident) == 1 or (
                            len(confident) > 1
                            and (
                                confident[0].get("popularity", 0) > confident[1].get("popularity", 0) * 1.5
                                or (rel_date and confident[0].get("release_date") == rel_date)
                            )
                        ):
                            best = confident[0]
                        else:
                            fuzzy = _fuzzy_match_candidates(title, rel_date, m.get("languages"), results)
                            if fuzzy:
                                best = fuzzy[0]
                                print(
                                    f"[TMDB fuzzy match - verify] {title!r} ({rel_date}) -> "
                                    f"{best.get('title')!r} (id={best.get('id')}, "
                                    f"release_date={best.get('release_date')}, "
                                    f"lang={best.get('original_language')})"
                                )

                        if best is not None:
                            tid = best.get("id")
                            detailed = _fetch_movie_entry_by_id(client, key, int(tid)) if tid else {}
                            if detailed.get("tmdb_id") is not None:
                                entry = detailed
                                if not entry.get("release_date"):
                                    entry["release_date"] = (best.get("release_date") or "").strip() or None
                            else:
                                entry = {
                                    "tmdb_id": tid,
                                    "title": (best.get("title") or "").strip() or None,
                                    "original_title": (best.get("original_title") or "").strip() or None,
                                    "release_date": (best.get("release_date") or "").strip() or None,
                                    "original_language": (best.get("original_language") or "").strip().lower() or None,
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
                # Use the real (India) release date from TMDB instead of scrape/target dates.
                # Coming-soon movies keep their curated release date unless it is missing.
                entry_rel = (entry.get("release_date") or "").strip()
                if entry_rel and len(entry_rel) >= 10:
                    if not m.get("release_date") or m.get("status") != "coming_soon":
                        m["release_date"] = entry_rel
                # Old films playing again (e.g. 1980 classic) must be marked re_release
                if (
                    len(entry_rel) >= 4
                    and entry_rel[:4].isdigit()
                    and m.get("status") != "coming_soon"
                    and int(entry_rel[:4]) < int(today_ist_str()[:4]) - 1
                ):
                    m["status"] = "re_release"
                matched += 1
            else:
                m["tmdb_id"] = None
                m["cast_crew"] = []
                unmatched += 1
                if title:
                    unmatched_titles.append(title)
    finally:
        if client:
            client.close()
        if dirty:
            _save_cache(cache_path, cache)

    if movies:
        print(
            f"[TMDB summary] matched={matched}, unmatched={unmatched}, "
            f"unmatched_tmdb={json.dumps(unmatched_titles, ensure_ascii=False)}"
        )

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
        with httpx.Client(timeout=httpx.Timeout(12.0, connect=2.5)) as client:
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
                det_rel = _extract_india_release_date(det)
                if det_rel:
                    rel_date = det_rel
                    if rel_date <= today_str:
                        continue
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
