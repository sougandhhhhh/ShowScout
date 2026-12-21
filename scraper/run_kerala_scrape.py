"""CLI entry point for the ShowScout Kerala seats.movie extraction pipeline."""

from __future__ import annotations

import argparse
import asyncio
import base64
import json
import re
import sys
import time
from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING, Any, AsyncIterator

if TYPE_CHECKING:
    from crawl4ai import AsyncWebCrawler

from models import ShowScoutPayload, ShowScoutShowtime, ShowScoutTheatre, utc_now_iso
from seats_discovery import (
    RequestAudit,
    crawl_with_dispatcher,
    discover_city_theatres,
    discover_kerala_cities,
)
from seats_parsers import (
    BASE_URL,
    IST,
    _normalize_cbfc,
    _normalize_likes_and_rating,
    build_canonical_cities,
    deduplicate_theatres,
    extract_city_payload,
    extract_venue_showtimes_payload,
    merge_movies_and_relink_showtimes,
    parse_showtimes_for_venue,
)
from tmdb_enricher import enrich_movies_with_tmdb, fetch_coming_soon_movies_from_tmdb
from validate_showscout import validate_and_report


def _default_dates_ist(days: int = 2) -> list[str]:
    now_ist = datetime.now(IST).date()
    return [(now_ist + timedelta(days=offset)).strftime("%Y-%m-%d") for offset in range(max(1, days))]


@asynccontextmanager
async def _maybe_crawler(use_browser: bool, browser_cfg: Any) -> AsyncIterator[Any]:
    """Yield a fresh AsyncWebCrawler when --browser is enabled, or None for direct httpx."""
    if not use_browser:
        yield None
        return
    from crawl4ai import AsyncWebCrawler

    async with AsyncWebCrawler(config=browser_cfg) as crawler:
        yield crawler


async def _fetch_urls(
    urls: list[str],
    *,
    use_browser: bool,
    browser_cfg: Any,
    run_cfg: Any,
    audit: RequestAudit,
    dispatcher: Any,
    concurrency: int,
    max_retries: int = 3,
    batch_recycle_size: int = 120,
) -> dict[str, Any]:
    """Fetch URLs via direct httpx, or recycle Chromium browser instances per batch when --browser is set."""
    if not urls:
        return {}
    if not use_browser:
        return await crawl_with_dispatcher(
            None,
            urls,
            run_cfg,
            audit,
            dispatcher=dispatcher,
            concurrency=concurrency,
            max_retries=max_retries,
        )

    from crawl4ai import AsyncWebCrawler

    combined: dict[str, Any] = {}
    for start in range(0, len(urls), batch_recycle_size):
        chunk = urls[start : start + batch_recycle_size]
        async with AsyncWebCrawler(config=browser_cfg) as crawler:
            part = await crawl_with_dispatcher(
                crawler,
                chunk,
                run_cfg,
                audit,
                dispatcher=dispatcher,
                concurrency=concurrency,
                max_retries=max_retries,
            )
            combined.update(part)
    return combined


def _collect_shows_for_date(
    *,
    target_date: str,
    crawled: dict[str, Any],
    url_to_theatre: dict[str, ShowScoutTheatre],
    now_ist: datetime,
    all_showtimes: list[ShowScoutShowtime],
    show_title_hints: dict[str, str],
    theatre_screens: dict[str, int],
    confirmed_date_theatres: set[str],
    shows_by_theatre_date: dict[tuple[str, str], int],
    mismatched_urls: list[tuple[str, ShowScoutTheatre]],
    failed_urls: list[tuple[str, ShowScoutTheatre]],
) -> None:
    target_code = target_date.replace("-", "")
    for target_url, t in url_to_theatre.items():
        res = crawled.get(target_url)
        if not res or not getattr(res, "success", False) or not getattr(res, "html", ""):
            failed_urls.append((target_url, t))
            continue

        showtimes_data, _, _ = extract_venue_showtimes_payload(res.html)
        if not showtimes_data:
            failed_urls.append((target_url, t))
            continue

        payload_date_code = str(showtimes_data.get("date_code") or "")
        if payload_date_code and payload_date_code != target_code:
            mismatched_urls.append((target_url, t))
            continue

        confirmed_date_theatres.add(t.theatre_id)
        shows, title_hints, sc_count = parse_showtimes_for_venue(
            showtimes_data,
            t,
            target_date=target_date,
            now_ist=now_ist,
        )
        all_showtimes.extend(shows)
        show_title_hints.update(title_hints)
        shows_by_theatre_date[(t.theatre_id, target_date)] = (
            shows_by_theatre_date.get((t.theatre_id, target_date), 0) + len(shows)
        )
        if sc_count is not None:
            theatre_screens[t.theatre_id] = max(theatre_screens.get(t.theatre_id, 0), sc_count)


async def _run_rescrape_missing(
    args: argparse.Namespace,
    target_dates: list[str],
    *,
    use_browser: bool,
    browser_cfg: Any,
    run_cfg: Any,
    dispatcher: Any,
    concurrency: int,
    audit: RequestAudit,
    t0: float,
) -> int:
    """Discover Kerala venue URLs, re-scrape only missing theatre/date combinations, and merge into existing JSON."""
    src_path = Path(args.rescrape_missing_from)
    if not src_path.exists():
        print(f"ERROR: Source JSON not found: {src_path}", file=sys.stderr)
        return 1

    existing = json.loads(src_path.read_text(encoding="utf-8"))
    existing_theatres = existing.get("theatres") or []
    existing_movies = existing.get("movies") or []
    existing_showtimes = existing.get("showtimes") or []

    present_pairs: set[tuple[str, str]] = {
        (s.get("theatre_id") or "", s.get("date") or "")
        for s in existing_showtimes
        if s.get("theatre_id") and s.get("date")
    }

    only_cities = (
        [c.strip().lower() for c in args.cities.split(",") if c.strip()]
        if args.cities
        else None
    )

    async with _maybe_crawler(use_browser, browser_cfg) as crawler:
        discovered_cities, movies_raw_by_city = await discover_kerala_cities(
            crawler,
            run_cfg,
            audit,
            only_cities=only_cities,
            dispatcher=dispatcher,
            concurrency=concurrency,
        )
        city_by_slug = {c.city_slug: c for c in discovered_cities}

    async with _maybe_crawler(use_browser, browser_cfg) as crawler:
        venues_by_city = await discover_city_theatres(
            crawler,
            run_cfg,
            discovered_cities,
            audit,
            dispatcher=dispatcher,
            concurrency=concurrency,
        )

    raw_entries: list[tuple[dict[str, Any], str, str, str | None]] = []
    for slug, (venues_raw, code_to_url) in venues_by_city.items():
        city_obj = city_by_slug[slug]
        for v in venues_raw:
            code = str(v.get("venue_code") or "").strip().upper()
            url = code_to_url.get(code)
            raw_entries.append((v, slug, city_obj.city_name, url))

    discovered_theatres, theatre_urls, _, _ = deduplicate_theatres(raw_entries)

    # Map existing theatre IDs & source IDs to discovered theatre objects so repointing works cleanly
    by_tid: dict[str, ShowScoutTheatre] = {t.theatre_id: t for t in discovered_theatres}
    by_src_id: dict[tuple[str, str], ShowScoutTheatre] = {}
    for dt in discovered_theatres:
        for src_k, src_v in (dt.source_ids or {}).items():
            if src_v:
                by_src_id[(src_k, str(src_v))] = dt

    matched_targets: list[tuple[str, ShowScoutTheatre]] = []
    for et in existing_theatres:
        etid = et.get("theatre_id") or ""
        dt = by_tid.get(etid)
        if dt is None:
            for src_k, src_v in (et.get("source_ids") or {}).items():
                if (src_k, str(src_v)) in by_src_id:
                    dt = by_src_id[(src_k, str(src_v))]
                    break
        if dt is not None:
            matched_targets.append((etid, dt))

    now_ist = datetime.now(IST)
    today_ist_str = now_ist.strftime("%Y-%m-%d")
    new_showtimes: list[ShowScoutShowtime] = []
    show_title_hints: dict[str, str] = {}
    recovered_counts: dict[str, int] = {}

    for target_date in target_dates:
        target_code = target_date.replace("-", "")
        url_to_target: dict[str, tuple[str, ShowScoutTheatre]] = {}
        missing_urls: list[str] = []
        missing_theatres = 0
        for etid, dt in matched_targets:
            if (etid, target_date) in present_pairs:
                continue
            missing_theatres += 1
            for raw_u in theatre_urls.get(dt.theatre_id, []):
                base = raw_u.split("?")[0]
                u_dash = f"{base}?date={target_date}"
                if u_dash not in url_to_target:
                    url_to_target[u_dash] = (etid, dt)
                    missing_urls.append(u_dash)

        print(
            f"\n[rescrape-missing] {target_date}: {missing_theatres} missing theatres -> fetching {len(missing_urls)} URLs...",
            flush=True,
        )
        if not missing_urls:
            continue

        crawled = await _fetch_urls(
            missing_urls,
            use_browser=use_browser,
            browser_cfg=browser_cfg,
            run_cfg=run_cfg,
            audit=audit,
            dispatcher=dispatcher,
            concurrency=concurrency,
        )

        # Retry any URLs that returned a mismatched date_code or failed using ?date=YYYYMMDD
        alt_urls: dict[str, tuple[str, ShowScoutTheatre]] = {}
        parsed_by_etid: dict[str, list[ShowScoutShowtime]] = defaultdict(list)

        for target_url, (etid, dt) in url_to_target.items():
            res = crawled.get(target_url)
            ok_date = False
            if res and getattr(res, "success", False) and getattr(res, "html", ""):
                showtimes_data, _, _ = extract_venue_showtimes_payload(res.html)
                payload_date_code = str(showtimes_data.get("date_code") or "") if showtimes_data else ""
                if showtimes_data and (not payload_date_code or payload_date_code == target_code):
                    ok_date = True
                    shows, hints, _ = parse_showtimes_for_venue(
                        showtimes_data,
                        dt,
                        target_date=target_date,
                        now_ist=now_ist,
                    )
                    for sh in shows:
                        sh.theatre_id = etid
                    parsed_by_etid[etid].extend(shows)
                    show_title_hints.update(hints)
            if not ok_date:
                base = target_url.split("?")[0]
                alt_u = f"{base}?date={target_code}"
                alt_urls[alt_u] = (etid, dt)

        if alt_urls:
            print(
                f"  [rescrape-missing] retrying {len(alt_urls)} fallback ?date={target_code} URLs...",
                flush=True,
            )
            alt_crawled = await _fetch_urls(
                list(alt_urls.keys()),
                use_browser=use_browser,
                browser_cfg=browser_cfg,
                run_cfg=run_cfg,
                audit=audit,
                dispatcher=dispatcher,
                concurrency=max(2, min(3, concurrency)),
            )
            for alt_u, (etid, dt) in alt_urls.items():
                res = alt_crawled.get(alt_u)
                if not res or not getattr(res, "success", False) or not getattr(res, "html", ""):
                    continue
                showtimes_data, _, _ = extract_venue_showtimes_payload(res.html)
                if not showtimes_data:
                    continue
                shows, hints, _ = parse_showtimes_for_venue(
                    showtimes_data,
                    dt,
                    target_date=target_date,
                    now_ist=now_ist,
                )
                for sh in shows:
                    sh.theatre_id = etid
                parsed_by_etid[etid].extend(shows)
                show_title_hints.update(hints)

        added_shows = 0
        added_venues = 0
        for etid, shows in parsed_by_etid.items():
            if shows:
                added_venues += 1
                added_shows += len(shows)
                new_showtimes.extend(shows)
        recovered_counts[target_date] = added_shows
        print(
            f"  [rescrape-missing] {target_date}: recovered {added_shows} shows across {added_venues} missing theatres",
            flush=True,
        )

    # Relink newly scraped showtimes to canonical movies
    merged_movies, linked_new_showtimes = merge_movies_and_relink_showtimes(
        movies_raw_by_city,
        new_showtimes,
        show_title_hints,
        today_ist_str,
    )
    movie_dicts_new = [m.model_dump(mode="json") for m in merged_movies]
    existing_mids = {m.get("movie_id") for m in existing_movies if m.get("movie_id")}

    # Map normalized movie title -> existing movie_id when possible so IDs stay consistent
    existing_by_norm_title = {
        re.sub(r"[^a-z0-9]+", "-", (m.get("title") or "").lower()).strip("-"): m.get("movie_id")
        for m in existing_movies
        if m.get("movie_id")
    }
    new_movie_lookup = {m["movie_id"]: m for m in movie_dicts_new}
    mid_remap: dict[str, str] = {}
    extra_movies_to_add: list[dict[str, Any]] = []

    needed_mids = {s.movie_id for s in linked_new_showtimes}
    for mid in needed_mids:
        if mid in existing_mids:
            continue
        m_obj = new_movie_lookup.get(mid)
        nt = re.sub(r"[^a-z0-9]+", "-", ((m_obj or {}).get("title") or "").lower()).strip("-")
        if nt and nt in existing_by_norm_title:
            mid_remap[mid] = existing_by_norm_title[nt]
        elif m_obj is not None:
            extra_movies_to_add.append(m_obj)
            existing_mids.add(mid)

    if extra_movies_to_add:
        enrich_movies_with_tmdb(extra_movies_to_add, api_key=args.tmdb_key)
        existing_movies.extend(extra_movies_to_add)

    # Merge existing showtimes + new showtimes (keeping future shows only, deduping by show_id)
    merged_by_sid: dict[str, dict[str, Any]] = {}
    for s in existing_showtimes:
        try:
            if datetime.fromisoformat(s["start_at"]) < now_ist:
                continue
        except Exception:
            pass
        sid = s.get("show_id")
        if sid:
            merged_by_sid[sid] = s

    for sh in linked_new_showtimes:
        d_sh = sh.model_dump(mode="json")
        if d_sh["movie_id"] in mid_remap:
            d_sh["movie_id"] = mid_remap[d_sh["movie_id"]]
        merged_by_sid[d_sh["show_id"]] = d_sh

    existing["generated_at"] = utc_now_iso()
    existing["movies"] = existing_movies
    existing["showtimes"] = list(merged_by_sid.values())

    elapsed = time.monotonic() - t0
    print(f"\n=== RESCRAPE MISSING SUMMARY ({elapsed:.1f}s) ===")
    print(f"Recovered counts: {recovered_counts}, total active showtimes: {len(existing['showtimes'])}")

    out_path = Path(args.out)
    tmp_path = out_path.with_suffix(".json.tmp")
    tmp_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path.write_text(json.dumps(existing, indent=2, ensure_ascii=False), encoding="utf-8")

    ok = validate_and_report(existing)
    if not ok:
        print(f"\nERROR: Validation failed. {out_path} NOT overwritten (staged at {tmp_path}).", file=sys.stderr)
        return 1

    tmp_path.replace(out_path)
    print(f"\nSaved validated patched output to {out_path} ({out_path.stat().st_size / 1024:.1f} KB)")
    return 0


_COMING_SOON_KERALA_LANGS = {"Malayalam", "English", "Hindi", "Tamil"}
_COMING_SOON_EVENT_RE = re.compile(
    r"\b(?:film\s+festival|festival|live\s+viewing|world\s+tour|concert|stand[-\s]?up|"
    r"symphony|orchestra|ballet|opera|awards\s+show|comedy\s+tour|live\s+show|"
    r"fan\s+meet|screening\s+event|music\s+tour|arena\s+tour)\b",
    re.I,
)
_COMING_SOON_NON_MOVIE_GENRES = {
    "musical concert",
    "concert",
    "live event",
    "comedy show",
    "stand up",
    "stand-up",
    "sports",
}
_BMS_UPCOMING_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "x-bms-id": "1.0",
    "x-app-code": "WEB",
    "x-platform": "WEB",
    "x-platform-code": "DESKTOP-WEB",
    "x-region-code": "KOCH",
    "x-region-slug": "kochi",
}


def _parse_likes_score(likes_txt: str | None) -> int:
    m = re.search(r"([\d.,]+)\s*([KkMm]?)\+?", str(likes_txt or ""))
    if not m:
        return 0
    val = float(m.group(1).replace(",", ""))
    suf = m.group(2).upper()
    if suf == "M":
        val *= 1_000_000
    elif suf == "K":
        val *= 1_000
    return int(val)


def _norm_cs_title(title: str | None) -> str:
    cleaned = re.sub(r"\([^)]*\)", "", str(title or ""))
    return re.sub(r"[^a-z0-9]+", " ", cleaned.lower()).strip()


def _is_valid_kerala_coming_soon_movie(movie: dict[str, Any]) -> bool:
    title = str(movie.get("title") or "").strip()
    if not title or _COMING_SOON_EVENT_RE.search(title):
        return False
    genres = {str(g).strip().lower() for g in (movie.get("genres") or []) if g}
    if genres & _COMING_SOON_NON_MOVIE_GENRES:
        return False
    langs = {str(l).strip().title() for l in (movie.get("languages") or []) if l}
    if not langs or not (langs & _COMING_SOON_KERALA_LANGS):
        return False
    return True


def _decode_bms_card_release_date(img_url: str | None) -> str | None:
    m_ie = re.search(r"ie-([A-Za-z0-9_=]+)", str(img_url or ""))
    if not m_ie:
        return None
    try:
        raw_b64 = m_ie.group(1)
        raw_b64 += "=" * (-len(raw_b64) % 4)
        decoded = base64.b64decode(raw_b64).decode("utf-8", "ignore").strip()
        for fmt in ("%d, %b %Y", "%d %b %Y"):
            try:
                return datetime.strptime(decoded, fmt).strftime("%Y-%m-%d")
            except Exception:
                continue
    except Exception:
        return None
    return None


def _clean_bms_poster_url(img_url: str | None) -> str | None:
    if not img_url or not str(img_url).startswith("https://"):
        return None
    fname = str(img_url).rsplit("/", 1)[-1].split("?")[0]
    if fname and re.search(r"-portrait\.(?:jpg|jpeg|png|webp)$", fname, re.I):
        return f"https://assets-in.bmscdn.com/discovery-catalog/events/tr:w-400,h-600,bg-CCCCCC/{fname}"
    return str(img_url)


def _fetch_coming_soon_from_bms_kochi(today_str: str) -> list[dict[str, Any]]:
    """Fetch upcoming movies listed for Kochi on BookMyShow Discover API."""
    import httpx

    base = "https://in.bookmyshow.com/api/explore/v1/discover/upcoming-movies-kochi"
    by_code: dict[str, dict[str, Any]] = {}

    def _ingest_cards(cards: list[dict[str, Any]], *, force_malayalam: bool = False) -> None:
        for c in cards:
            an = c.get("analytics") or {}
            if (an.get("product") or "").lower() not in ("", "movies"):
                continue
            code = str(an.get("event_code") or "").strip().upper()
            title = str(an.get("title") or "").strip()
            if not code or not title or _COMING_SOON_EVENT_RE.search(title):
                continue

            lang_raw = str(an.get("language") or "").strip().title()
            langs: list[str] = ["Malayalam"] if force_malayalam else []
            if lang_raw and lang_raw not in langs and lang_raw != "Multi-Language":
                langs.append(lang_raw)

            texts = [
                str(comp.get("text") or "").strip()
                for blk in (c.get("text") or [])
                for comp in (blk.get("components") or [])
                if comp.get("type") == "text"
            ]
            likes_raw = next((t for t in texts if "like" in t.lower()), "")
            _, likes_txt = _normalize_likes_and_rating(likes_raw)
            if not likes_txt:
                m_num = re.search(r"(\d+(?:\.\d+)?[KkMm]?\+?)\s*Likes?", likes_raw, re.I)
                likes_txt = m_num.group(1) if m_num else None

            raw_genres = str(an.get("genre") or "")
            genres = [g.strip().title() for g in raw_genres.split("|") if g.strip()]
            if not genres and len(texts) > 1 and "like" not in texts[1].lower():
                genres = [g.strip().title() for g in texts[1].split("/") if g.strip()]

            img_url = (c.get("image") or {}).get("url")
            rel_date = _decode_bms_card_release_date(img_url)
            if not rel_date or rel_date <= today_str:
                continue

            cta = str(c.get("ctaUrl") or "")
            slug_match = re.search(r"/movies/[^/]+/([^/]+)/ET", cta, re.I)
            mslug = slug_match.group(1).lower() if slug_match else re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
            mid = f"{mslug}-{code.lower()}" if mslug else code.lower()

            if code in by_code:
                existing = by_code[code]
                for l in langs:
                    if l not in existing["languages"]:
                        existing["languages"].append(l)
                if _parse_likes_score(likes_txt) > _parse_likes_score(existing.get("likes_text")):
                    existing["likes_text"] = likes_txt
                continue

            by_code[code] = {
                "movie_id": mid,
                "title": title,
                "languages": langs or ["Malayalam"],
                "genres": genres[:4],
                "cbfc_rating": None,
                "runtime_minutes": None,
                "release_date": rel_date,
                "status": "coming_soon",
                "review_rating": None,
                "likes_text": likes_txt,
                "synopsis": None,
                "poster_url": _clean_bms_poster_url(img_url),
                "tmdb_id": None,
                "cast_crew": [],
            }

    try:
        with httpx.Client(timeout=12.0, follow_redirects=True, headers=_BMS_UPCOMING_HEADERS) as client:
            scroll_id = ""
            for page in range(1, 11):
                url = base if page == 1 else f"{base}?pageId={page}&scrollId={scroll_id}"
                resp = client.get(url)
                if resp.status_code != 200:
                    break
                payload = resp.json()
                scroll_id = str(payload.get("scrollId") or "")
                cards = [
                    card
                    for listing in (payload.get("listings") or [])
                    for card in (listing.get("cards") or [])
                    if (card.get("analytics") or {}).get("event_code")
                ]
                if not cards:
                    break
                _ingest_cards(cards)

            # Also pull Malayalam-filtered list so Malayalam/Malayalam-dubbed releases are always tagged
            ml_resp = client.get(f"{base}?languages=malayalam")
            if ml_resp.status_code == 200:
                ml_payload = ml_resp.json()
                ml_cards = [
                    card
                    for listing in (ml_payload.get("listings") or [])
                    for card in (listing.get("cards") or [])
                    if (card.get("analytics") or {}).get("event_code")
                ]
                _ingest_cards(ml_cards, force_malayalam=True)
    except Exception:
        return []

    return [m for m in by_code.values() if _is_valid_kerala_coming_soon_movie(m)]


def _fetch_coming_soon_from_seats_metros(
    existing_movies: list[dict[str, Any]],
    today_str: str,
    *,
    target_count: int = 5,
    tmdb_key: str | None = None,
) -> list[dict[str, Any]]:
    """Fallback: gather upcoming Kerala-relevant movies (> today_str) from seats.movie metros sorted by likes."""
    import httpx

    existing_cs = [m for m in existing_movies if m.get("status") == "coming_soon"]
    needed = max(0, target_count - len(existing_cs))
    if needed == 0:
        return []

    existing_ids = {m.get("movie_id") for m in existing_movies if m.get("movie_id")}
    existing_titles = {_norm_cs_title(m.get("title") or "") for m in existing_movies}
    candidates: list[dict[str, Any]] = []

    with httpx.Client(timeout=12.0, follow_redirects=True) as client:
        for slug in ("kochi", "chennai", "bengaluru", "mumbai", "national-capital-region-ncr", "hyderabad"):
            try:
                resp = client.get(f"{BASE_URL}/{slug}")
                if resp.status_code != 200:
                    continue
                _, raw_list = extract_city_payload(resp.text, slug)
            except Exception:
                continue
            for raw in raw_list:
                rel_date = str(raw.get("release_date") or "").strip()
                title = str(raw.get("title") or "").strip()
                if not title or not rel_date or rel_date <= today_str or _COMING_SOON_EVENT_RE.search(title):
                    continue
                langs = [str(x).strip().title() for x in (raw.get("languages") or []) if x]
                if not (set(langs) & _COMING_SOON_KERALA_LANGS):
                    continue
                code = str(raw.get("event_code") or "").strip()
                mslug = str(raw.get("slug") or "").strip()
                mid = f"{mslug}-{code.lower()}" if mslug and code else (mslug or code or re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-"))
                nt = _norm_cs_title(title)
                if mid in existing_ids or nt in existing_titles:
                    continue
                existing_ids.add(mid)
                existing_titles.add(nt)
                rev_rating, likes_txt = _normalize_likes_and_rating(raw.get("rating_text"))
                poster = _clean_bms_poster_url(raw.get("poster_url"))
                genres = [str(x).strip() for x in (raw.get("genres") or []) if x]
                candidates.append(
                    {
                        "movie_id": mid,
                        "title": title,
                        "languages": langs,
                        "genres": genres,
                        "cbfc_rating": _normalize_cbfc(raw.get("certificate")),
                        "runtime_minutes": raw.get("duration_minutes") or None,
                        "release_date": rel_date,
                        "status": "coming_soon",
                        "review_rating": rev_rating,
                        "likes_text": likes_txt,
                        "synopsis": (raw.get("description") or "").strip() or None,
                        "poster_url": poster,
                        "tmdb_id": None,
                        "cast_crew": [],
                    }
                )

    candidates.sort(
        key=lambda m: (
            _parse_likes_score(m.get("likes_text")),
            m.get("release_date") or "9999-12-31",
        ),
        reverse=True,
    )
    selected = candidates[:needed]
    if selected:
        enrich_movies_with_tmdb(selected, api_key=tmdb_key)
    return selected


def _ensure_coming_soon_movies(
    movies_list: list[dict[str, Any]],
    today_ist_str: str,
    *,
    limit: int,
    tmdb_key: str | None,
    showtime_movie_ids: set[str] | None = None,
) -> tuple[int, str | None]:
    """Curate up to `limit` top most-liked, newly upcoming Kerala-relevant movies (never events/non-relevant regionals)."""
    if limit <= 0:
        return 0, None

    pinned_ids = showtime_movie_ids or set()
    non_coming = [m for m in movies_list if m.get("status") != "coming_soon"]
    existing_non_cs_ids = {m.get("movie_id") for m in non_coming if m.get("movie_id")}
    existing_non_cs_titles = {_norm_cs_title(m.get("title") or "") for m in non_coming}

    try:
        today_dt = datetime.strptime(today_ist_str, "%Y-%m-%d").date()
    except Exception:
        today_dt = datetime.now(IST).date()

    # Keep valid Kerala-relevant coming_soon movies (and anything referenced by live showtimes)
    pool_by_title: dict[str, dict[str, Any]] = {}
    pinned_cs: list[dict[str, Any]] = []
    for m in movies_list:
        if m.get("status") != "coming_soon":
            continue
        mid = str(m.get("movie_id") or "")
        nt = _norm_cs_title(m.get("title") or "")
        if mid in pinned_ids:
            pinned_cs.append(m)
            if nt:
                pool_by_title[nt] = m
        elif _is_valid_kerala_coming_soon_movie(m) and (m.get("release_date") or "") > today_ist_str and nt:
            pool_by_title[nt] = m

    # Merge fresh BMS Kochi upcoming movies (primary source for Indian likes + Kerala releases)
    bms_cands = _fetch_coming_soon_from_bms_kochi(today_ist_str)
    for cand in bms_cands:
        mid = str(cand.get("movie_id") or "")
        nt = _norm_cs_title(cand.get("title") or "")
        if not nt or mid in existing_non_cs_ids or nt in existing_non_cs_titles:
            continue
        if nt in pool_by_title:
            cur = pool_by_title[nt]
            for l in cand.get("languages") or []:
                if l not in (cur.get("languages") or []):
                    cur.setdefault("languages", []).append(l)
            if _parse_likes_score(cand.get("likes_text")) > _parse_likes_score(cur.get("likes_text")):
                cur["likes_text"] = cand["likes_text"]
        else:
            pool_by_title[nt] = cand

    def _window_rank(cand: dict[str, Any]) -> tuple[int, int, str]:
        rel = str(cand.get("release_date") or "")
        days_out = 999
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", rel):
            try:
                days_out = (datetime.strptime(rel, "%Y-%m-%d").date() - today_dt).days
            except Exception:
                pass
        # Tier 0: newly releasing in next 35 days; Tier 1: <= 90 days; Tier 2: later
        tier = 0 if 1 <= days_out <= 35 else (1 if 1 <= days_out <= 90 else 2)
        return (tier, -_parse_likes_score(cand.get("likes_text")), rel or "9999-12-31")

    ranked = sorted(pool_by_title.values(), key=_window_rank)

    selected: list[dict[str, Any]] = []
    seen_sel_ids: set[str] = set()
    for m in pinned_cs:
        mid = str(m.get("movie_id") or "")
        if mid and mid not in seen_sel_ids:
            seen_sel_ids.add(mid)
            selected.append(m)

    for cand in ranked:
        if len(selected) >= limit:
            break
        mid = str(cand.get("movie_id") or "")
        if mid and mid not in seen_sel_ids:
            seen_sel_ids.add(mid)
            selected.append(cand)

    # Ensure top Malayalam upcoming release (within 45 days & >= 5K likes) is represented if displaced
    if len(selected) >= limit and not any("Malayalam" in (m.get("languages") or []) for m in selected):
        ml_cands = [
            c
            for c in ranked
            if "Malayalam" in (c.get("languages") or [])
            and _parse_likes_score(c.get("likes_text")) >= 5000
            and str(c.get("movie_id") or "") not in seen_sel_ids
        ]
        if ml_cands:
            for idx in range(len(selected) - 1, -1, -1):
                if str(selected[idx].get("movie_id") or "") not in pinned_ids:
                    seen_sel_ids.discard(str(selected[idx].get("movie_id") or ""))
                    selected[idx] = ml_cands[0]
                    seen_sel_ids.add(str(ml_cands[0].get("movie_id") or ""))
                    break

    cs_err: str | None = None
    # If BMS + existing still didn't reach `limit`, fill from TMDB / seats.movie metros
    if len(selected) < limit:
        temp_movies = non_coming + selected
        added_tmdb, cs_err = fetch_coming_soon_movies_from_tmdb(
            temp_movies,
            today_ist_str,
            target_count=limit,
            api_key=tmdb_key,
        )
        for m in added_tmdb:
            if len(selected) < limit and _is_valid_kerala_coming_soon_movie(m):
                selected.append(m)

    if len(selected) < limit:
        fb_cs = _fetch_coming_soon_from_seats_metros(
            non_coming + selected,
            today_ist_str,
            target_count=limit,
            tmdb_key=tmdb_key,
        )
        selected.extend(fb_cs[: max(0, limit - len(selected))])

    # Enrich all curated coming_soon movies via TMDB (cast_crew, synopsis, poster fallback)
    if selected:
        enrich_movies_with_tmdb(selected, api_key=tmdb_key)

    movies_list[:] = non_coming + selected
    return len(selected), cs_err


async def run_pipeline(args: argparse.Namespace) -> int:
    t0 = time.monotonic()
    target_dates = (
        [d.strip() for d in args.dates.split(",") if d.strip()]
        if args.dates
        else _default_dates_ist(args.days)
    )
    today_ist_str = datetime.now(IST).strftime("%Y-%m-%d")

    use_browser = bool(args.browser)
    concurrency = args.concurrency if args.concurrency is not None else (3 if use_browser else 6)

    if use_browser:
        from crawl4ai import CacheMode
        from crawler_config import build_browser_config, build_dispatcher, build_run_config

        cache_mode = CacheMode.BYPASS if args.fresh else CacheMode.ENABLED
        browser_cfg = build_browser_config(
            headless=True,
            verbose=False,
            enable_stealth=True,
            light_mode=True,
            text_mode=True,
            avoid_ads=True,
        )
        run_cfg = build_run_config(
            cache_mode=cache_mode,
            check_robots_txt=True,
            capture_network_requests=True,
            verbose=False,
        )
        dispatcher = build_dispatcher(max_session_permit=concurrency)
    else:
        browser_cfg = None
        run_cfg = None
        dispatcher = None
    audit = RequestAudit()

    if args.sync_coming_soon:
        src_path = Path(args.rescrape_missing_from or args.out)
        if not src_path.exists():
            print(f"ERROR: Target JSON not found: {src_path}", file=sys.stderr)
            return 1
        data = json.loads(src_path.read_text(encoding="utf-8"))
        movies_list = data.get("movies") or []
        show_mids = {str(s.get("movie_id") or "") for s in (data.get("showtimes") or []) if s.get("movie_id")}
        added_cnt, cs_err = _ensure_coming_soon_movies(
            movies_list,
            today_ist_str,
            limit=args.coming_soon_limit,
            tmdb_key=args.tmdb_key,
            showtime_movie_ids=show_mids,
        )
        if cs_err:
            print(f"[tmdb] Coming soon note: {cs_err}", file=sys.stderr)
        data["movies"] = movies_list
        out_path = Path(args.out)
        tmp_path = out_path.with_suffix(".json.tmp")
        tmp_path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
        if not validate_and_report(data):
            print("ERROR: Validation failed after adding coming_soon movies.", file=sys.stderr)
            return 1
        tmp_path.replace(out_path)
        cs_total = sum(1 for m in movies_list if m.get("status") == "coming_soon")
        print(f"Added {added_cnt} coming_soon movies (total={cs_total}) -> {out_path}")
        return 0

    if args.rescrape_missing_from:
        return await _run_rescrape_missing(
            args,
            target_dates,
            use_browser=use_browser,
            browser_cfg=browser_cfg,
            run_cfg=run_cfg,
            dispatcher=dispatcher,
            concurrency=concurrency,
            audit=audit,
            t0=t0,
        )

    only_cities = (
        [c.strip().lower() for c in args.cities.split(",") if c.strip()]
        if args.cities
        else None
    )

    all_showtimes: list[ShowScoutShowtime] = []
    show_title_hints: dict[str, str] = {}

    mode_label = "browser(recycled)" if use_browser else "httpx(direct)"
    print(f"[scraper] Mode={mode_label}, concurrency={concurrency}, dates={target_dates}", flush=True)

    # Phase 1A: Discover Kerala cities & movie listings
    async with _maybe_crawler(use_browser, browser_cfg) as crawler:
        discovered_cities, movies_raw_by_city = await discover_kerala_cities(
            crawler,
            run_cfg,
            audit,
            only_cities=only_cities,
            dispatcher=dispatcher,
            concurrency=concurrency,
        )
    if not discovered_cities:
        print("No matching Kerala cities found on seats.movie.", file=sys.stderr)
        return 1

    city_by_slug = {c.city_slug: c for c in discovered_cities}

    # Phase 1B: Discover theatres per active city (fresh browser if --browser)
    async with _maybe_crawler(use_browser, browser_cfg) as crawler:
        venues_by_city = await discover_city_theatres(
            crawler,
            run_cfg,
            discovered_cities,
            audit,
            dispatcher=dispatcher,
            concurrency=concurrency,
        )

    raw_entries: list[tuple[dict[str, Any], str, str, str | None]] = []
    for slug, (venues_raw, code_to_url) in venues_by_city.items():
        city_obj = city_by_slug[slug]
        for v in venues_raw:
            code = str(v.get("venue_code") or "").strip().upper()
            url = code_to_url.get(code)
            raw_entries.append((v, slug, city_obj.city_name, url))

    theatres, theatre_urls, _, dedup_stats = deduplicate_theatres(raw_entries)
    audit.pages_skipped_dedup += dedup_stats["duplicates_merged"]

    # Phase 2: Crawl each unique theatre once per target date (recycled per date in --browser mode)
    theatre_screens: dict[str, int] = {}
    now_ist = datetime.now(IST)
    shows_by_theatre_date: dict[tuple[str, str], int] = {}
    confirmed_by_date: dict[str, set[str]] = {d: set() for d in target_dates}

    if not args.skip_showtimes and theatres:
        for target_date in target_dates:
            url_to_theatre: dict[str, ShowScoutTheatre] = {}
            crawl_urls: list[str] = []
            for t in theatres:
                for raw_u in theatre_urls[t.theatre_id]:
                    base = raw_u.split("?")[0]
                    target_url = f"{base}?date={target_date}"
                    if target_url not in url_to_theatre:
                        url_to_theatre[target_url] = t
                        crawl_urls.append(target_url)

            print(
                f"\n[phase 2] Fetching {target_date} showtimes ({len(crawl_urls)} venue URLs for {len(theatres)} unique theatres)...",
                flush=True,
            )
            crawled = await _fetch_urls(
                crawl_urls,
                use_browser=use_browser,
                browser_cfg=browser_cfg,
                run_cfg=run_cfg,
                audit=audit,
                dispatcher=dispatcher,
                concurrency=concurrency,
            )

            mismatched_urls: list[tuple[str, ShowScoutTheatre]] = []
            failed_urls: list[tuple[str, ShowScoutTheatre]] = []
            _collect_shows_for_date(
                target_date=target_date,
                crawled=crawled,
                url_to_theatre=url_to_theatre,
                now_ist=now_ist,
                all_showtimes=all_showtimes,
                show_title_hints=show_title_hints,
                theatre_screens=theatre_screens,
                confirmed_date_theatres=confirmed_by_date[target_date],
                shows_by_theatre_date=shows_by_theatre_date,
                mismatched_urls=mismatched_urls,
                failed_urls=failed_urls,
            )

            # Retry failed or date_code-mismatched URLs automatically with ?date=YYYYMMDD
            retry_targets = mismatched_urls + failed_urls
            if retry_targets:
                target_code = target_date.replace("-", "")
                retry_map: dict[str, ShowScoutTheatre] = {}
                for orig_u, t in retry_targets:
                    base = orig_u.split("?")[0]
                    alt_u = f"{base}?date={target_code}"
                    retry_map[alt_u] = t
                print(
                    f"  [phase 2 recovery] retrying {len(retry_map)} failed/mismatched URLs for {target_date}...",
                    flush=True,
                )
                retried = await _fetch_urls(
                    list(retry_map.keys()),
                    use_browser=use_browser,
                    browser_cfg=browser_cfg,
                    run_cfg=run_cfg,
                    audit=audit,
                    dispatcher=dispatcher,
                    concurrency=max(2, min(3, concurrency)),
                )
                _collect_shows_for_date(
                    target_date=target_date,
                    crawled=retried,
                    url_to_theatre=retry_map,
                    now_ist=now_ist,
                    all_showtimes=all_showtimes,
                    show_title_hints=show_title_hints,
                    theatre_screens=theatre_screens,
                    confirmed_date_theatres=confirmed_by_date[target_date],
                    shows_by_theatre_date=shows_by_theatre_date,
                    mismatched_urls=[],
                    failed_urls=[],
                )

        # Phase 2B: Re-scrape any theatre that has shows on at least one date yet 0 shows & unconfirmed on another date
        theatres_with_any_shows = {tid for (tid, _d), cnt in shows_by_theatre_date.items() if cnt > 0}
        for target_date in target_dates:
            missing_theatres = [
                t
                for t in theatres
                if t.theatre_id in theatres_with_any_shows
                and shows_by_theatre_date.get((t.theatre_id, target_date), 0) == 0
                and t.theatre_id not in confirmed_by_date[target_date]
            ]
            if not missing_theatres:
                continue
            target_code = target_date.replace("-", "")
            missing_map: dict[str, ShowScoutTheatre] = {}
            for t in missing_theatres:
                for raw_u in theatre_urls[t.theatre_id]:
                    base = raw_u.split("?")[0]
                    missing_map[f"{base}?date={target_code}"] = t
            print(
                f"\n[phase 2B] Re-scraping {len(missing_theatres)} unconfirmed missing venues for {target_date}...",
                flush=True,
            )
            retried = await _fetch_urls(
                list(missing_map.keys()),
                use_browser=use_browser,
                browser_cfg=browser_cfg,
                run_cfg=run_cfg,
                audit=audit,
                dispatcher=dispatcher,
                concurrency=max(2, min(3, concurrency)),
            )
            _collect_shows_for_date(
                target_date=target_date,
                crawled=retried,
                url_to_theatre=missing_map,
                now_ist=now_ist,
                all_showtimes=all_showtimes,
                show_title_hints=show_title_hints,
                theatre_screens=theatre_screens,
                confirmed_date_theatres=confirmed_by_date[target_date],
                shows_by_theatre_date=shows_by_theatre_date,
                mismatched_urls=[],
                failed_urls=[],
            )

    for t in theatres:
        if t.theatre_id in theatre_screens and theatre_screens[t.theatre_id] >= 1:
            t.screen_count = theatre_screens[t.theatre_id]

    # Phase 3: Deduplicate movies globally & merge cross-source showtimes
    movies, all_showtimes = merge_movies_and_relink_showtimes(
        movies_raw_by_city,
        all_showtimes,
        show_title_hints,
        today_ist_str,
    )

    cities = build_canonical_cities(
        [(c.city_slug, c.city_name) for c in discovered_cities],
        theatres,
    )

    # Phase 4: TMDB enrichment (title + release year, disk cached) + top upcoming coming_soon movies
    movie_dicts = [m.model_dump(mode="json") for m in movies]
    tmdb_matched, tmdb_unmatched = enrich_movies_with_tmdb(movie_dicts, api_key=args.tmdb_key)
    show_mids = {s.movie_id for s in all_showtimes}
    added_cnt, cs_err = _ensure_coming_soon_movies(
        movie_dicts,
        today_ist_str,
        limit=args.coming_soon_limit,
        tmdb_key=args.tmdb_key,
        showtime_movie_ids=show_mids,
    )
    if cs_err:
        print(f"[tmdb] Coming soon note: {cs_err}", file=sys.stderr)
    if added_cnt:
        print(f"[coming_soon] Added {added_cnt} coming_soon movies", flush=True)

    payload = ShowScoutPayload(
        generated_at=utc_now_iso(),
        cities=cities,
        theatres=theatres,
        movies=[],
        showtimes=all_showtimes,
    )
    payload_dict = payload.model_dump(mode="json")
    payload_dict["movies"] = movie_dicts

    from merge_kerala_sources import fix_cities_and_physical_locations

    payload_dict["cities"] = fix_cities_and_physical_locations(
        payload_dict["cities"], payload_dict["theatres"]
    )

    # Print Request Audit
    elapsed = time.monotonic() - t0
    avg_reqs = (audit.total_http_requests / audit.pages_requested) if audit.pages_requested else 0.0

    # Record per-(theatre_id, date) scrape manifest so publishing replaces only succeeded pairs
    succeeded_pairs: list[list[str]] = []
    failed_pairs: list[list[str]] = []
    for d in target_dates:
        confirmed = confirmed_by_date.get(d, set())
        for t in theatres:
            tid = t.theatre_id
            if tid in confirmed or shows_by_theatre_date.get((tid, d), 0) > 0:
                succeeded_pairs.append([tid, d])
            else:
                failed_pairs.append([tid, d])
    payload_dict["scrape_manifest"] = {
        "dates": target_dates,
        "today_ist": today_ist_str,
        "succeeded_pairs": succeeded_pairs,
        "failed_pairs": failed_pairs,
        "elapsed_seconds": round(elapsed, 1),
        "blocked_403_429": audit.blocked_403_429,
        "failed_url_count": len(audit.failed_urls),
    }

    date_counts = defaultdict(int)
    for s in all_showtimes:
        date_counts[s.date] += 1
    print("\n=== REQUEST AUDIT ===")
    print(f"Target dates: {target_dates} -> showtimes by date: {dict(sorted(date_counts.items()))}")
    print(f"Pages requested: {audit.pages_requested} (succeeded={audit.pages_succeeded}), skipped_dedup={audit.pages_skipped_dedup}")
    print(f"Total HTTP requests: {audit.total_http_requests} (avg {avg_reqs:.1f}/page), seats.movie hits={audit.seats_movie_hits}")
    print(f"403/429 responses: {audit.blocked_403_429}, failed URLs: {len(audit.failed_urls)}, runtime: {elapsed:.1f}s")
    print(f"TMDB enrichment: {tmdb_matched} matched, {tmdb_unmatched} unmatched")

    # Phase 5: Validate before overwriting showscout_data.json (unless --skip-validate is set)
    out_path = Path(args.out)
    tmp_path = out_path.with_suffix(".json.tmp")
    tmp_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path.write_text(json.dumps(payload_dict, indent=2, ensure_ascii=False), encoding="utf-8")

    if not args.skip_validate:
        ok = validate_and_report(payload_dict, auto_merged_pairs=dedup_stats.get("auto_merged_pairs"))

        # Guard against wrong TMDB/IMDb matches (e.g. same-title foreign film)
        from verify_movie_matches import verify_movies

        match_issues = verify_movies(payload_dict)
        match_failures = [i for i in match_issues if i.get("reasons") or i.get("reason")]
        if match_issues:
            print("Movie match verification:", json.dumps(match_issues, ensure_ascii=False))
        if match_failures:
            print(f"ERROR: {len(match_failures)} movie TMDB/IMDb match issue(s)", file=sys.stderr)
            ok = False
        if not ok:
            print(f"\nERROR: Validation failed. Previous {out_path} was NOT overwritten (staged at {tmp_path}).", file=sys.stderr)
            return 1

        tmp_path.replace(out_path)
        print(f"\nSaved validated output to {out_path} ({out_path.stat().st_size / 1024:.1f} KB)")
    else:
        tmp_path.replace(out_path)
        print(f"\nSaved unvalidated output to {out_path} ({out_path.stat().st_size / 1024:.1f} KB) (--skip-validate)")
    return 0


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="ShowScout Kerala seats.movie scraper (outputs showscout_data.json)"
    )
    parser.add_argument(
        "--cities",
        type=str,
        default=None,
        help="Optional comma-separated Kerala city slugs (default: all Kerala)",
    )
    parser.add_argument(
        "--dates",
        type=str,
        default=None,
        help="Comma-separated YYYY-MM-DD dates (default: today,tomorrow IST)",
    )
    parser.add_argument(
        "--days",
        type=int,
        default=2,
        help="Number of days starting today IST when --dates is omitted (default: 2)",
    )
    parser.add_argument(
        "--skip-showtimes",
        action="store_true",
        help="Skip individual theatre showtime pages",
    )
    parser.add_argument(
        "--fresh",
        action="store_true",
        help="Bypass Crawl4AI cache for a live scrape",
    )
    parser.add_argument(
        "--browser",
        action="store_true",
        help="Use Crawl4AI headless Chromium (recycled per phase/date) instead of direct httpx",
    )
    parser.add_argument(
        "--concurrency",
        type=int,
        default=None,
        help="Max concurrent requests (default: 6 for httpx, 3 for --browser)",
    )
    parser.add_argument(
        "--rescrape-missing-from",
        type=str,
        default=None,
        help="Existing showscout_data.json path: re-scrape only missing theatre/date URLs and merge",
    )
    parser.add_argument(
        "--coming-soon-limit",
        type=int,
        default=5,
        help="Ensure at least N coming_soon movies (TMDB + seats.movie fallback; default: 5, 0 to disable)",
    )
    parser.add_argument(
        "--sync-coming-soon",
        action="store_true",
        help="Only fetch TMDB coming_soon movies into --out JSON without re-scraping theatres",
    )
    parser.add_argument(
        "--tmdb-key",
        type=str,
        default=None,
        help="TMDB API key (defaults to TMDB_API_KEY in .env / environment)",
    )
    parser.add_argument(
        "--out",
        type=str,
        default="showscout_data.json",
        help="Output JSON file path (default: showscout_data.json)",
    )
    parser.add_argument(
        "--skip-validate",
        action="store_true",
        help="Write output JSON without failing on the pre-clean validation gate (use when clean + validate run next)",
    )
    return parser


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    args = build_arg_parser().parse_args()
    return asyncio.run(run_pipeline(args))


if __name__ == "__main__":
    raise SystemExit(main())
