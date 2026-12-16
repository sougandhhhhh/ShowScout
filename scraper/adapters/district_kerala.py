"""Direct District by Zomato (district.in) 14-district Kerala concurrent scraper (zero seats.movie dependency)."""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import random
import re
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

import httpx
from bs4 import BeautifulSoup

from clean_showscout_data import clean_theatre_name, normalize_and_verify_logos
from engine.time_utils import today_ist_str, to_ist_iso
from models import SourceHealthReport, utc_now_iso
from seats_parsers import _normalize_cbfc
from imdb_enricher import enrich_movies_with_imdb
from seats_parsers import _normalize_movie_status
from tmdb_enricher import enrich_movies_with_tmdb

from .base import AdapterResult
from .bms_district import (
    _classify_kerala_city,
    _load_canonical_kerala_refs,
    _parse_audio_tags,
    _slugify,
)

_WEB_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "en-US,en;q=0.9",
}

_DISTRICT_DISCOVERY_SLUGS = (
    "kochi", "thiruvananthapuram", "trivandrum", "kozhikode", "thrissur",
    "kottayam", "kollam", "palakkad", "kannur", "alappuzha", "malappuram",
    "idukki", "kasaragod", "pathanamthitta", "wayanad", "aluva", "angamaly",
    "perumbavoor", "muvattupuzha", "thodupuzha", "kattappana", "kayamkulam",
    "cherthala", "chengannur", "thiruvalla", "punalur", "anchal", "attingal",
    "irinjalakuda", "kodungallur", "chalakudy", "guruvayur", "ottapalam",
    "pattambi", "vadakkencherry", "manjeri", "tirur", "perinthalmanna", "edappal",
    "thalassery", "payyanur", "mattannur", "vadakara", "balussery", "pala",
    "kanhangad", "sulthan-bathery", "mananthavady",
)


def _load_known_district_ids() -> tuple[dict[str, str], dict[str, str]]:
    """Return (district_cid -> showscout_theatre_id, district_cid -> city_slug) from showscout_data.json."""
    root = Path(__file__).resolve().parent.parent.parent
    cid_to_tid: dict[str, str] = {}
    cid_to_city: dict[str, str] = {}
    for cand in (
        root / "showscout_data.json",
        root / "scraper" / "showscout_data.json",
        root / "scraper" / "showscout_data.last_good.json",
    ):
        if cand.exists():
            try:
                data = json.loads(cand.read_text(encoding="utf-8"))
                for t in data.get("theatres") or []:
                    did = str((t.get("source_ids") or {}).get("district") or "").strip()
                    if did.isdigit():
                        cid_to_tid[did] = str(t.get("theatre_id") or did)
                        if t.get("primary_city_slug"):
                            cid_to_city[did] = str(t["primary_city_slug"])
                if cid_to_tid:
                    return cid_to_tid, cid_to_city
            except Exception:
                continue
    return cid_to_tid, cid_to_city


def _extract_next_data(html: str) -> dict[str, Any]:
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    if m:
        try:
            return json.loads(m.group(1))
        except Exception:
            pass
    soup = BeautifulSoup(html, "lxml")
    script = soup.find("script", id="__NEXT_DATA__")
    if script and script.string:
        try:
            return json.loads(script.string)
        except Exception:
            return {}


def _extract_district_cast_crew_from_next_data(
    nd: dict[str, Any], content_id: str | int | None = None
) -> list[dict[str, Any]]:
    """4th-priority fallback: extract cast_info from District movie page __NEXT_DATA__."""
    props = nd.get("props") or {}
    pp = props.get("pageProps") or {}
    server_state = (pp.get("data") or {}).get("serverState") or {}
    init_state = pp.get("initialState") or {}

    movie_obj: dict[str, Any] = {}
    cid_str = str(content_id).strip() if content_id is not None else ""
    for container in (
        server_state.get("mdpV2MovieData") or {},
        (init_state.get("mdpV2") or {}).get("movieData") or {},
    ):
        if not isinstance(container, dict):
            continue
        if cid_str and isinstance(container.get(cid_str), dict):
            movie_obj = (container[cid_str].get("movie") or {})
            if movie_obj:
                break
        for val in container.values():
            if isinstance(val, dict) and isinstance(val.get("movie"), dict):
                movie_obj = val["movie"]
                break
        if movie_obj:
            break

    if not movie_obj:
        for sess_map in (
            server_state.get("movieSessions") or {},
            (init_state.get("movies") or {}).get("movieSessions") or {},
        ):
            if isinstance(sess_map, dict):
                for val in sess_map.values():
                    if isinstance(val, dict):
                        mv = (val.get("meta") or {}).get("movie") or {}
                        if mv:
                            movie_obj = mv
                            break
            if movie_obj:
                break

    raw_cast = movie_obj.get("cast_info") or []
    if not isinstance(raw_cast, list):
        return []

    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw_cast:
        if not isinstance(item, dict):
            continue
        name = str(item.get("cast_name") or item.get("name") or "").strip()
        if not name or name.lower() in seen:
            continue
        seen.add(name.lower())
        img = str(item.get("cast_image") or item.get("image") or "").strip() or None
        out.append(
            {
                "name": name,
                "role": "Actor",
                "kind": "cast",
                "profile_url": img,
            }
        )
        if len(out) >= 10:
            break
    return out
    return {}


def _extract_district_cast_crew_from_next_data(
    nd: dict[str, Any], content_id: str | int | None = None
) -> list[dict[str, Any]]:
    """4th-priority fallback: extract cast_info from District movie page __NEXT_DATA__."""
    props = nd.get("props") or {}
    pp = props.get("pageProps") or {}
    server_state = (pp.get("data") or {}).get("serverState") or {}
    init_state = pp.get("initialState") or {}

    movie_obj: dict[str, Any] = {}
    cid_str = str(content_id).strip() if content_id is not None else ""
    for container in (
        server_state.get("mdpV2MovieData") or {},
        (init_state.get("mdpV2") or {}).get("movieData") or {},
    ):
        if not isinstance(container, dict):
            continue
        if cid_str and isinstance(container.get(cid_str), dict):
            movie_obj = (container[cid_str].get("movie") or {})
            if movie_obj:
                break
        for val in container.values():
            if isinstance(val, dict) and isinstance(val.get("movie"), dict):
                movie_obj = val["movie"]
                break
        if movie_obj:
            break

    if not movie_obj:
        for sess_map in (
            server_state.get("movieSessions") or {},
            (init_state.get("movies") or {}).get("movieSessions") or {},
        ):
            if isinstance(sess_map, dict):
                for val in sess_map.values():
                    if isinstance(val, dict):
                        mv = (val.get("meta") or {}).get("movie") or {}
                        if mv:
                            movie_obj = mv
                            break
            if movie_obj:
                break

    raw_cast = movie_obj.get("cast_info") or []
    if not isinstance(raw_cast, list):
        return []

    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw_cast:
        if not isinstance(item, dict):
            continue
        name = str(item.get("cast_name") or item.get("name") or "").strip()
        if not name or name.lower() in seen:
            continue
        seen.add(name.lower())
        img = str(item.get("cast_image") or item.get("image") or "").strip() or None
        out.append(
            {
                "name": name,
                "role": "Actor",
                "kind": "cast",
                "profile_url": img,
            }
        )
        if len(out) >= 10:
            break
    return out


def _parse_district_status(status_color: Any, avail: Any) -> str:
    if isinstance(avail, int) and avail <= 0:
        return "sold_out"
    sc = str(status_color or "").strip().upper()
    if sc == "R":
        return "sold_out"
    if sc in ("Y", "O", "A"):
        return "fast_filling"
    return "available"


def _normalize_district_amenities(raw_amenities: Any, m_tkt: Any) -> list[str]:
    out: list[str] = []
    if m_tkt in (1, "1", True, "Y"):
        out.append("M-Ticket")
    items = raw_amenities if isinstance(raw_amenities, list) else []
    for item in items:
        txt = (
            str(item.get("label") or item.get("name") or item.get("text") or "").strip()
            if isinstance(item, dict)
            else str(item).strip()
        )
        if not txt:
            continue
        low = txt.lower()
        if "cancel" in low:
            tag = "Cancellation Available"
        elif "food" in low or "f&b" in low or "bever" in low:
            tag = "Food & Beverages"
        elif "wheel" in low:
            tag = "Wheelchair Accessible"
        elif "parking" in low:
            tag = "Parking"
        elif "m-ticket" in low or "mticket" in low:
            tag = "M-Ticket"
        else:
            tag = txt
        if tag not in out:
            out.append(tag)
    return out


async def _collect_kerala_district_async(
    *,
    target_date: str,
    enrich_tmdb: bool = True,
    download_logos: bool = True,
    include_coming_soon: bool = True,
    concurrency: int = 4,
) -> tuple[AdapterResult, list[dict[str, Any]]]:
    t_total_start = time.perf_counter()
    prof: dict[str, float] = defaultdict(float)
    req_counts: dict[str, int] = defaultdict(int)

    canonical_cities, _ = _load_canonical_kerala_refs()
    cid_to_tid, cid_to_city = _load_known_district_ids()
    # Explicit Cinepolis Centre Square Mall mapping: 119 = VIP (CPSK), 122 = Regular (CPCK)
    cid_to_tid["119"] = "CPSK"
    cid_to_tid["122"] = "CPCK"
    cid_to_city["119"] = "kochi"
    cid_to_city["122"] = "kochi"
    cities_map: dict[str, dict[str, Any]] = dict(canonical_cities)

    discovered_cids: set[str] = set(cid_to_tid.keys())
    theatres_by_id: dict[str, dict[str, Any]] = {}
    movies_by_key: dict[str, dict[str, Any]] = {}
    showtimes: list[dict[str, Any]] = []
    seen_show_ids: set[str] = set()
    screens_per_theatre: dict[str, set[str]] = defaultdict(set)

    limits = httpx.Limits(max_connections=12, max_keepalive_connections=8)
    sem = asyncio.Semaphore(concurrency)

    async with httpx.AsyncClient(timeout=18.0, follow_redirects=True, limits=limits) as client:
        # 1. Discover any new District cinema IDs across Kerala city pages
        async def _discover_city(slug: str) -> None:
            async with sem:
                await asyncio.sleep(random.uniform(0.08, 0.22))
                t0 = time.perf_counter()
                try:
                    resp = await client.get(
                        f"https://www.district.in/movies/cinemas-in-{slug}",
                        headers=_WEB_HEADERS,
                    )
                except Exception:
                    return
                prof["dist_net_discover"] += time.perf_counter() - t0
                req_counts["dist_discover"] += 1
            if resp.status_code != 200:
                return
            for cid in re.findall(r"-CD(\d+)", resp.text):
                discovered_cids.add(cid)

        t_disc = time.perf_counter()
        await asyncio.gather(*(_discover_city(s) for s in _DISTRICT_DISCOVERY_SLUGS))
        prof["dist_wall_discover"] = time.perf_counter() - t_disc

        # 2. Fetch each District cinema's showtimes & metadata for target_date
        async def _fetch_cinema(cid: str) -> None:
            url = f"https://www.district.in/movies/cinema-CD{cid}?fromdate={target_date}"
            async with sem:
                await asyncio.sleep(random.uniform(0.10, 0.28))
                t0 = time.perf_counter()
                try:
                    resp = await client.get(url, headers=_WEB_HEADERS)
                except Exception:
                    return
                prof["dist_net_venues_sum"] += time.perf_counter() - t0
                req_counts["dist_venues"] += 1
            if resp.status_code != 200:
                return

            tp = time.perf_counter()
            nd = _extract_next_data(resp.text)
            prof["html_parse"] += time.perf_counter() - tp

            cs_map = (
                nd.get("props", {})
                .get("pageProps", {})
                .get("initialState", {})
                .get("movies", {})
                .get("cinemaSessions", {})
            )
            cs = cs_map.get(f"{cid}{target_date}")
            if not cs and isinstance(cs_map, dict) and cs_map:
                # Fallback if District keyed it slightly differently
                cs = next(iter(cs_map.values()), None)
            if not isinstance(cs, dict):
                return

            meta = cs.get("meta") or {}
            cinema = meta.get("cinema") or {}
            if not cinema:
                return

            state = str(cinema.get("state") or "").strip().lower()
            if state and state != "kerala":
                return

            lat_raw, lng_raw = cinema.get("lat"), cinema.get("lon")
            try:
                lat = round(float(lat_raw), 6) if lat_raw is not None else None
                lng = round(float(lng_raw), 6) if lng_raw is not None else None
            except (TypeError, ValueError):
                lat, lng = None, None
            if lat is not None and lng is not None and not (8.1 <= lat <= 12.9 and 74.7 <= lng <= 77.6):
                return

            tid = cid_to_tid.get(cid) or str(cid)
            raw_name = str(cinema.get("name") or cinema.get("label") or "").strip()
            if not raw_name:
                return

            v_pseudo = {
                "City": cinema.get("city") or "",
                "VenueName": raw_name,
                "VenueAddress": cinema.get("address") or "",
                "VenueLatitude": lat,
                "VenueLongitude": lng,
            }
            c_slug = cid_to_city.get(cid) or _classify_kerala_city(tid, v_pseudo, cities_map, {})
            if c_slug not in cities_map:
                c_slug = "kochi"

            amenities = _normalize_district_amenities(meta.get("amenities"), cinema.get("mTkt"))
            cleaned_name, merged_amenities, _ = clean_theatre_name(raw_name, amenities)

            if tid not in theatres_by_id:
                theatres_by_id[tid] = {
                    "theatre_id": tid,
                    "name": cleaned_name,
                    "raw_names": [raw_name],
                    "primary_city_slug": c_slug,
                    "address": str(cinema.get("address") or "").strip() or None,
                    "latitude": lat,
                    "longitude": lng,
                    "screen_count": 1,
                    "amenities": merged_amenities,
                    "logo_url": str(cinema.get("cinemaLogoUrl") or "").strip() or None,
                    "local_logo_path": None,
                    "source_ids": {"district": str(cid)},
                }

            # Index District movie metadata from meta.movies
            local_movie_meta: dict[str, dict[str, Any]] = {}
            for mv in meta.get("movies") or []:
                mid_code = str(mv.get("id") or "").strip().upper()
                frmt_id = str(mv.get("frmtId") or "").strip()
                title = str(mv.get("label") or mv.get("name") or "").strip()
                if not title:
                    continue
                if mid_code:
                    local_movie_meta[mid_code] = mv
                if frmt_id:
                    local_movie_meta[frmt_id] = mv

            sessions = (cs.get("pageData") or {}).get("sessions") or []
            for sh in sessions:
                s_date = str(sh.get("showDate") or "").strip()
                if s_date and s_date != target_date:
                    continue
                show_time = str(sh.get("showTimeText") or "").strip()
                start_at = str(sh.get("showTimeISO") or "").strip() or to_ist_iso(target_date, show_time)
                if not show_time or not start_at:
                    continue

                mid_code = str(sh.get("mid") or "").strip().upper()
                mcd = str(sh.get("mcd") or sh.get("fid") or "").strip()
                mv_info = local_movie_meta.get(mid_code) or local_movie_meta.get(mcd) or {}
                title = str(mv_info.get("label") or mv_info.get("name") or "").strip()
                if not title:
                    continue

                mslug = _slugify(title)
                lang = str(sh.get("lang") or mv_info.get("lang") or "Malayalam").strip().title()
                scrn_fmt = str(sh.get("scrnFmt") or mv_info.get("scrnFmt") or "2D").strip() or "2D"
                dur_raw = mv_info.get("duration")
                runtime_min = int(dur_raw) if isinstance(dur_raw, int) and dur_raw > 0 else None
                cbfc = _normalize_cbfc(mv_info.get("censor"))
                content_id = mv_info.get("contentId")

                mkey = mslug or mid_code or mcd
                movie_id = f"{mslug}-dist{content_id}" if (mslug and content_id) else f"{mslug}-{mid_code.lower() or mcd}"

                if mkey not in movies_by_key:
                    movies_by_key[mkey] = {
                        "movie_id": movie_id,
                        "title": title,
                        "languages": [lang] if lang else ["Malayalam"],
                        "genres": [],
                        "cbfc_rating": cbfc,
                        "runtime_minutes": runtime_min,
                        "release_date": target_date,
                        "status": _normalize_movie_status(target_date, target_date, title=title),
                        "review_rating": None,
                        "likes_text": None,
                        "synopsis": None,
                        "poster_url": str(mv_info.get("appImgPath") or "").strip() or None,
                        "tmdb_id": None,
                        "cast_crew": [],
                        "_district_content_id": content_id,
                        "_district_slug": mslug,
                    }
                m_entry = movies_by_key[mkey]
                if not m_entry.get("_district_content_id") and content_id:
                    m_entry["_district_content_id"] = content_id
                if not m_entry.get("_district_slug") and mslug:
                    m_entry["_district_slug"] = mslug
                if lang and lang not in m_entry["languages"]:
                    m_entry["languages"].append(lang)
                if not m_entry.get("cbfc_rating") and cbfc:
                    m_entry["cbfc_rating"] = cbfc
                if not m_entry.get("runtime_minutes") and runtime_min:
                    m_entry["runtime_minutes"] = runtime_min

                screen_name = str(sh.get("audi") or "").strip() or "Screen 1"
                screens_per_theatre[tid].add(screen_name)

                raw_tags = " ".join(str(x) for x in (sh.get("tags") or []))
                proj_tags = _parse_audio_tags(f"{raw_tags} {screen_name} {scrn_fmt}")
                for tag in proj_tags:
                    if tag not in theatres_by_id[tid]["amenities"]:
                        theatres_by_id[tid]["amenities"].append(tag)

                prices_list: list[int] = []
                for area in sh.get("areas") or []:
                    pr = area.get("price")
                    if pr is not None:
                        try:
                            val = int(round(float(pr)))
                            if val > 0:
                                prices_list.append(val)
                        except (TypeError, ValueError):
                            pass
                p_min = min(prices_list) if prices_list else None
                p_max = max(prices_list) if prices_list else None

                avail = _parse_district_status(sh.get("statusColor"), sh.get("avail"))
                sid_num = str(sh.get("sid") or "").strip()
                if mcd and sid_num:
                    booking_url = (
                        f"https://www.district.in/movies/seat-layout/{mcd}"
                        f"?fromdate={target_date}&cinemaid={cid}&sid={sid_num}"
                        + (f"&contentid={content_id}" if content_id else "")
                    )
                else:
                    booking_url = url

                sid_in = f"{tid}|{m_entry['movie_id']}|{target_date}|{show_time}|{screen_name}"
                show_id = hashlib.sha1(sid_in.encode("utf-8")).hexdigest()
                if show_id in seen_show_ids:
                    continue
                seen_show_ids.add(show_id)

                showtimes.append(
                    {
                        "show_id": show_id,
                        "date": target_date,
                        "show_time": show_time,
                        "start_at": start_at,
                        "theatre_id": tid,
                        "movie_id": m_entry["movie_id"],
                        "language": lang,
                        "screen_format": scrn_fmt,
                        "audio_projection_tags": proj_tags,
                        "screen_name": screen_name,
                        "prices": {"district": p_min} if p_min is not None else {},
                        "price_min": p_min,
                        "price_max": p_max,
                        "status": {"district": avail},
                        "booking_urls": {"district": booking_url},
                        "scraped_at": utc_now_iso(),
                    }
                )

        t_venues = time.perf_counter()
        await asyncio.gather(*(_fetch_cinema(cid) for cid in sorted(discovered_cids)))
        prof["dist_wall_venues"] = time.perf_counter() - t_venues

    # Update accurate screen_count per venue
    for tid, sset in screens_per_theatre.items():
        if tid in theatres_by_id and len(sset) > 0:
            theatres_by_id[tid]["screen_count"] = len(sset)

    movies_list = list(movies_by_key.values())
    if enrich_tmdb and movies_list:
        t0 = time.perf_counter()
        enrich_movies_with_tmdb(movies_list, api_key=os.getenv("TMDB_API_KEY"))
        prof["tmdb_enrich"] = time.perf_counter() - t0
        enrich_movies_with_imdb(movies_list, today_str=target_date)

    # 4th-priority cast fallback: District movie page cast_info for movies still missing cast_crew
    need_dist_cast = [
        m for m in movies_list if not m.get("cast_crew") and m.get("_district_content_id") and m.get("_district_slug")
    ]
    if need_dist_cast:
        async with httpx.AsyncClient(timeout=18.0, follow_redirects=True, limits=limits) as dist_client:
            async def _fetch_dist_cast(m_entry: dict[str, Any]) -> None:
                cid = m_entry.get("_district_content_id")
                slug = m_entry.get("_district_slug")
                url = f"https://www.district.in/movies/{slug}-movie-tickets-in-kochi-MV{cid}"
                async with sem:
                    await asyncio.sleep(random.uniform(0.08, 0.20))
                    try:
                        resp = await dist_client.get(url, headers=_WEB_HEADERS)
                    except Exception:
                        return
                if resp.status_code != 200:
                    return
                cc = _extract_district_cast_crew_from_next_data(_extract_next_data(resp.text), cid)
                if cc:
                    m_entry["cast_crew"] = cc

            await asyncio.gather(*(_fetch_dist_cast(m) for m in need_dist_cast))

    for m_entry in movies_list:
        m_entry.pop("_district_content_id", None)
        m_entry.pop("_district_slug", None)

    if include_coming_soon:
        from run_kerala_scrape import _ensure_coming_soon_movies

        t0 = time.perf_counter()
        show_mids = {s["movie_id"] for s in showtimes}
        _ensure_coming_soon_movies(
            movies_list,
            target_date,
            limit=5,
            tmdb_key=os.getenv("TMDB_API_KEY"),
            showtime_movie_ids=show_mids,
        )
        prof["coming_soon"] = time.perf_counter() - t0

    theatres_list = sorted(theatres_by_id.values(), key=lambda t: t["name"])
    if download_logos and theatres_list:
        t0 = time.perf_counter()
        public_logos = Path(__file__).resolve().parent.parent.parent / "public" / "logos"
        local_logos = Path(__file__).resolve().parent.parent / "logos"
        logo_dir = public_logos if public_logos.exists() else local_logos
        for t in theatres_list:
            tid = t["theatre_id"]
            if (logo_dir / f"{tid}.png").exists():
                t["local_logo_path"] = f"logos/{tid}.png"
            elif (logo_dir / f"{tid}.jpg").exists():
                t["local_logo_path"] = f"logos/{tid}.jpg"
        normalize_and_verify_logos(theatres_list, logos_dir=logo_dir)
        prof["logos"] = time.perf_counter() - t0

    prof["total_wall"] = time.perf_counter() - t_total_start
    print(
        f"[PROFILE District Kerala] "
        + f"total={prof['total_wall']:.2f}s | "
        + f"discover_wall={prof['dist_wall_discover']:.2f}s ({req_counts['dist_discover']} reqs) | "
        + f"venues_wall={prof['dist_wall_venues']:.2f}s ({req_counts['dist_venues']} reqs, sum_io={prof['dist_net_venues_sum']:.2f}s) | "
        + f"html_parse={prof['html_parse']:.2f}s | "
        + f"tmdb_enrich={prof['tmdb_enrich']:.2f}s | "
        + f"coming_soon={prof['coming_soon']:.2f}s | "
        + f"logos={prof['logos']:.2f}s"
    )

    cities_list = sorted(cities_map.values(), key=lambda c: c["city_name"])
    result = AdapterResult(
        source="district",
        theatres=theatres_list,
        movies=movies_list,
        showtimes=showtimes,
        health=SourceHealthReport(
            source="district",
            mode="live",
            healthy=True,
            records_collected=len(theatres_list) + len(movies_list) + len(showtimes),
        ),
    )
    return result, cities_list


def collect_kerala_district_today(
    *,
    target_date: str | None = None,
    enrich_tmdb: bool = True,
    download_logos: bool = True,
    include_coming_soon: bool = True,
) -> tuple[AdapterResult, list[dict[str, Any]]]:
    """Run full 14-district Kerala District-by-Zomato-only scrape synchronously."""
    date_iso = target_date or today_ist_str()
    return asyncio.run(
        _collect_kerala_district_async(
            target_date=date_iso,
            enrich_tmdb=enrich_tmdb,
            download_logos=download_logos,
            include_coming_soon=include_coming_soon,
        )
    )
