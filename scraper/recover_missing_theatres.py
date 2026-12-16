"""Recover missing Kerala theatres from BMS and District.in and merge into showscout_data.json."""

from __future__ import annotations

import asyncio
import hashlib
import json
import re
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

import httpx

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))

from adapters.bms_district import (
    _WEB_HEADERS,
    _classify_kerala_city,
    _extract_initial_state,
    _load_canonical_kerala_refs,
    _parse_audio_tags,
    _slugify,
)
from adapters.district_kerala import (
    _extract_next_data,
    _normalize_district_amenities,
    _parse_district_status,
)
from clean_showscout_data import clean_theatre_name
from engine.time_utils import IST, to_ist_iso
from models import utc_now_iso
from seats_parsers import _normalize_cbfc, haversine_meters, theatre_name_similarity
from tmdb_enricher import _norm_title

from datetime import datetime as _dt, timedelta as _td

_START_IST = _dt.now(IST).date()
DATES = tuple((_START_IST + _td(days=i)).strftime("%Y-%m-%d") for i in range(7))

EXTRA_BMS_TARGETS: list[tuple[str, str, str]] = [
    ("MCTD", "trivandrum", "mt-cineplex-4k-dolby-atmos-pothencode"),
    ("SICS", "trivandrum", "sri-muruganyamunafull-ac-4k-3d-panachamoodu"),
    ("CRPR", "kollam", "chellam-theatre-4k-laser-dolby-atmos-puthoor"),
    ("DCSP", "kollam", "devi-cinemas-4k-dolby-atmos-perumpuzha-kundara"),
    ("SCKM", "kollam", "skm-cinemax-4k-3d-rgb-laser-atmos-kalluvathukkal"),
    ("GWEK", "kottayam", "goodwill-cinemas-4k-rgb-laser-atmos-3d-kallara"),
    ("GGCS", "pathanamthitta", "gavi-galaxi-cinemas-seethathodu"),
    ("VBCZ", "alappuzha", "vb-cinemas-ambalapuzha-3d-2k-rgb-laser-dolby-atmos"),
]

EXTRA_DISTRICT_CIDS: list[str] = [
    "1092992",
    "1102329",
    "1102476",
    "1102477",
    "1102648",
    "1102649",
    "51501",
    "1966",
]

# Authoritative city overrides for recovered theatres when BMS/District city string is broad
CITY_OVERRIDE_BY_ID: dict[str, str] = {
    "ASLC": "trivandrum",
    "MCTD": "nedumangad",
    "SICS": "neyyattinkara",
    "VCHA": "attingal",
    "CRPR": "kottarakkara",
    "DCSP": "kollam",
    "SCKM": "kollam",
    "CCTV": "thiruvalla",
    "GGCS": "pathanamthitta",
    "VBCZ": "alappuzha",
    "GWEK": "kottayam",
    "HGSM": "muvattupuzha",
    "DCGO": "guruvayur",
    "KSTT": "thrissur",
    "CNCV": "palakkad",
    "DRVC": "palakkad",
    "LCSO": "ottapalam",
    "JTEO": "ottapalam",
    "PICP": "perinthalmanna",
    "LRCM": "manjeri",
    "SNMY": "mananthavady",
    "SISP": "payyanur",
    "VKTK": "kanhangad",
    "1092992": "punalur",
    "1102329": "mattannur",
    "1102476": "palakkad",
    "1102477": "palakkad",
    "1102648": "kanhangad",
    "1102649": "kanhangad",
    "51501": "palakkad",
    "1966": "edappal",
}


def _parse_time_24_to_12(t24: str) -> str:
    try:
        hh, mm = map(int, t24.split(":")[:2])
        ampm = "AM" if hh < 12 else "PM"
        h12 = hh % 12 or 12
        return f"{h12:02d}:{mm:02d} {ampm}"
    except Exception:
        return t24


async def fetch_bms_theatre(
    client: httpx.AsyncClient,
    sem: asyncio.Semaphore,
    vc: str,
    region: str,
    slug: str,
    canonical_cities: dict[str, Any],
    known_venue_cities: dict[str, str],
) -> tuple[dict[str, Any] | None, list[dict[str, Any]], list[dict[str, Any]]]:
    theatre: dict[str, Any] | None = None
    movies: list[dict[str, Any]] = []
    shows: list[dict[str, Any]] = []
    screens_seen: set[str] = set()

    for target_date in DATES:
        date_code = target_date.replace("-", "")
        url = f"https://in.bookmyshow.com/cinemas/{region}/{slug}/buytickets/{vc}/{date_code}"
        async with sem:
            await asyncio.sleep(0.12)
            try:
                resp = await client.get(url, headers=_WEB_HEADERS)
            except Exception:
                continue
        if resp.status_code != 200:
            continue

        st = _extract_initial_state(resp.text)
        queries = (st.get("venueShowtimesFunctionalApi") or {}).get("queries") or {}
        showcase = queries.get(f"getVenueShowcaseDetails-{vc}", {}).get("data", {}).get("data") or {}
        sdt = (
            queries.get(f"getShowtimesByVenue-{vc}-{date_code}", {})
            .get("data", {})
            .get("showDetailsTransformed")
            or {}
        )

        if theatre is None:
            raw_name = (
                str(showcase.get("venueName") or "").strip()
                or str(sdt.get("VenueName") or "").strip()
                or slug.replace("-", " ").title()
            )
            addr = str(showcase.get("venueAddress") or "").strip() or None
            lat = None
            lng = None
            try:
                if showcase.get("latitude") and showcase.get("longitude"):
                    lat = round(float(showcase["latitude"]), 6)
                    lng = round(float(showcase["longitude"]), 6)
            except (TypeError, ValueError):
                pass
            amenities: list[str] = []
            for fac in (showcase.get("venueFacilities") or {}).get("facilities") or []:
                ft = str(fac.get("text") or "").strip()
                low = ft.lower()
                tag = (
                    "Cancellation Available"
                    if "cancellation" in low
                    else "Food & Beverages"
                    if low in ("f&b", "food")
                    else "M-Ticket"
                    if "mticket" in low
                    else ft
                )
                if tag and tag not in amenities:
                    amenities.append(tag)
            cleaned_name, merged_amenities, _ = clean_theatre_name(raw_name, amenities)
            c_slug = CITY_OVERRIDE_BY_ID.get(vc) or _classify_kerala_city(
                vc,
                {"City": region.replace("-", " ").title(), "VenueAddress": addr or ""},
                canonical_cities,
                known_venue_cities,
            )
            theatre = {
                "theatre_id": vc,
                "name": cleaned_name,
                "raw_names": [raw_name],
                "primary_city_slug": c_slug,
                "address": addr,
                "latitude": lat,
                "longitude": lng,
                "screen_count": 1,
                "amenities": merged_amenities,
                "logo_url": None,
                "local_logo_path": None,
                "source_ids": {"bms": vc},
            }

        if str(sdt.get("Date") or date_code) != date_code:
            continue

        for ev in sdt.get("Event") or []:
            base_title = str(ev.get("EventTitle") or "").strip()
            if not base_title:
                continue
            dur_raw = str(ev.get("EventDuration") or "").strip()
            runtime_min = int(dur_raw) if dur_raw.isdigit() and int(dur_raw) > 0 else None
            cbfc = _normalize_cbfc(ev.get("EventCensor"))
            raw_g = ev.get("EventGenre")
            if isinstance(raw_g, dict):
                genres = [str(g).strip().title() for g in raw_g.keys() if g and g != "GenreMeta"]
            elif isinstance(raw_g, str):
                genres = [str(g).strip().title() for g in re.split(r"[|,]", raw_g) if g.strip()]
            else:
                genres = []

            child_events = ev.get("ChildEvents") or []
            if not child_events:
                continue
            default_ce = next((c for c in child_events if c.get("Event_strIsDefault") == "Y"), child_events[0])
            canon_ec = str(default_ce.get("EventCode") or "").strip().upper()
            mslug = _slugify(base_title)
            movie_id = f"{mslug}-{canon_ec.lower()}" if mslug and canon_ec else _slugify(base_title)
            img_code = str(default_ce.get("EventImageCode") or "").strip()
            poster = (
                f"https://assets-in.bmscdn.com/iedb/movies/images/mobile/thumbnail/xlarge/{img_code}.jpg"
                if img_code
                else None
            )
            langs: list[str] = []

            for ce in child_events:
                ce_code = str(ce.get("EventCode") or canon_ec).strip().upper()
                lang = str(ce.get("EventLanguage") or "Malayalam").strip().title()
                if lang and lang not in langs:
                    langs.append(lang)
                dim = str(ce.get("EventDimension") or "2D").strip().upper()
                for sh in ce.get("ShowTimes") or []:
                    st_disp = str(sh.get("ShowTime") or sh.get("ShowTimeDisplay") or "").strip()
                    sdt_code = str(sh.get("ShowDateTime") or "").strip()
                    if len(sdt_code) >= 12 and sdt_code[:12].isdigit():
                        start_at = f"{sdt_code[:4]}-{sdt_code[4:6]}-{sdt_code[6:8]}T{sdt_code[8:10]}:{sdt_code[10:12]}:00+05:30"
                        if not st_disp:
                            st_disp = _parse_time_24_to_12(f"{sdt_code[8:10]}:{sdt_code[10:12]}")
                    else:
                        continue
                    if not st_disp:
                        continue
                    sid = str(sh.get("SessionId") or "").strip()
                    scr_name = str(sh.get("ScreenName") or "").strip() or None
                    if scr_name:
                        screens_seen.add(scr_name)
                    attrs = str(sh.get("Attributes") or "")
                    tags = _parse_audio_tags(f"{attrs} {scr_name or ''}")
                    cats = sh.get("Categories") or []
                    prices_list: list[int] = []
                    avail_any = False
                    for cat in cats:
                        try:
                            p = int(round(float(cat.get("CurPrice") or 0)))
                            if p > 0:
                                prices_list.append(p)
                        except (TypeError, ValueError):
                            pass
                        if str(cat.get("SeatsAvail") or "").upper() in ("Y", "A", "1"):
                            avail_any = True
                    pmin = min(prices_list) if prices_list else None
                    pmax = max(prices_list) if prices_list else None
                    b_url = (
                        f"https://in.bookmyshow.com/movies/{region}/seat-layout/{ce_code}/{vc}/{sid}/{date_code}"
                        if sid
                        else url
                    )
                    show_key = hashlib.sha1(f"bms|{vc}|{movie_id}|{start_at}|{sid}".encode()).hexdigest()
                    shows.append(
                        {
                            "show_id": show_key,
                            "date": target_date,
                            "show_time": st_disp,
                            "start_at": start_at,
                            "theatre_id": vc,
                            "movie_id": movie_id,
                            "language": lang,
                            "screen_format": dim or "2D",
                            "audio_projection_tags": tags,
                            "screen_name": scr_name,
                            "prices": {"bms": pmin} if pmin else {},
                            "price_min": pmin,
                            "price_max": pmax,
                            "status": {"bms": "available" if avail_any else "sold_out"},
                            "booking_urls": {"bms": b_url},
                            "scraped_at": utc_now_iso(),
                        }
                    )
            movies.append(
                {
                    "movie_id": movie_id,
                    "title": base_title,
                    "languages": langs or ["Malayalam"],
                    "genres": genres[:4],
                    "cbfc_rating": cbfc,
                    "runtime_minutes": runtime_min,
                    "release_date": None,
                    "status": "now_showing",
                    "review_rating": None,
                    "likes_text": None,
                    "synopsis": None,
                    "poster_url": poster,
                    "tmdb_id": None,
                    "cast_crew": None,
                }
            )

    if theatre and screens_seen:
        theatre["screen_count"] = max(1, len(screens_seen))
    return theatre, movies, shows


async def fetch_district_theatre(
    client: httpx.AsyncClient,
    sem: asyncio.Semaphore,
    cid: str,
    canonical_cities: dict[str, Any],
    known_venue_cities: dict[str, str],
) -> tuple[dict[str, Any] | None, list[dict[str, Any]], list[dict[str, Any]]]:
    theatre: dict[str, Any] | None = None
    movies: list[dict[str, Any]] = []
    shows: list[dict[str, Any]] = []
    screens_seen: set[str] = set()

    for target_date in DATES:
        url = f"https://www.district.in/movies/cinema-CD{cid}?fromdate={target_date}"
        async with sem:
            await asyncio.sleep(0.12)
            try:
                resp = await client.get(url, headers=_WEB_HEADERS)
            except Exception:
                continue
        if resp.status_code != 200:
            continue
        nd = _extract_next_data(resp.text)
        cs_map = (
            nd.get("props", {})
            .get("pageProps", {})
            .get("initialState", {})
            .get("movies", {})
            .get("cinemaSessions", {})
        )
        cs = cs_map.get(f"{cid}{target_date}")
        if not cs and isinstance(cs_map, dict):
            for v in cs_map.values():
                if isinstance(v, dict) and str((v.get("meta") or {}).get("cinema", {}).get("id") or "") == cid:
                    cs = v
                    break
        if not cs:
            continue
        meta = cs.get("meta") or {}
        cinfo = meta.get("cinema") or {}
        if theatre is None and cinfo:
            raw_name = str(cinfo.get("name") or f"Cinema {cid}").strip()
            addr = str(cinfo.get("address") or "").strip() or None
            lat = cinfo.get("lat")
            lon = cinfo.get("lon")
            try:
                lat = round(float(lat), 6) if lat else None
                lon = round(float(lon), 6) if lon else None
            except (TypeError, ValueError):
                lat = lon = None
            amenities = _normalize_district_amenities(cinfo.get("amenities"), cinfo.get("m_tkt"))
            cleaned_name, merged_amenities, _ = clean_theatre_name(raw_name, amenities)
            c_slug = CITY_OVERRIDE_BY_ID.get(cid) or _classify_kerala_city(
                cid,
                {"City": str(cinfo.get("city_name") or ""), "VenueAddress": addr or ""},
                canonical_cities,
                known_venue_cities,
            )
            logo_url = str(cinfo.get("cinema_logo") or "").strip() or None
            local_logo = None
            if logo_url:
                logo_file = ROOT / "public" / "logos" / f"{cid}.png"
                try:
                    lr = await client.get(logo_url, headers=_WEB_HEADERS)
                    if lr.status_code == 200 and len(lr.content) > 200:
                        logo_file.parent.mkdir(parents=True, exist_ok=True)
                        logo_file.write_bytes(lr.content)
                        local_logo = f"logos/{cid}.png"
                except Exception:
                    pass
            theatre = {
                "theatre_id": cid,
                "name": cleaned_name,
                "raw_names": [raw_name],
                "primary_city_slug": c_slug,
                "address": addr,
                "latitude": lat,
                "longitude": lon,
                "screen_count": 1,
                "amenities": merged_amenities,
                "logo_url": logo_url,
                "local_logo_path": local_logo,
                "source_ids": {"district": cid},
            }

        movies_meta = {str(m.get("id")): m for m in (meta.get("movies") or []) if m.get("id")}
        for m in movies_meta.values():
            title = str(m.get("name") or "").strip()
            if not title:
                continue
            mid_num = str(m.get("id") or "")
            mslug = _slugify(title)
            movie_id = f"{mslug}-cd{mid_num.lower()}" if mid_num else mslug
            lang = str(m.get("language") or "Malayalam").strip().title()
            dim = str(m.get("dimension") or "2D").strip().upper()
            cbfc = _normalize_cbfc(m.get("censor"))
            dur = m.get("duration")
            runtime_min = int(dur) if isinstance(dur, (int, float)) and dur > 0 else None
            poster = str(m.get("app_cover_image") or m.get("cover_image") or "").strip() or None
            movies.append(
                {
                    "movie_id": movie_id,
                    "title": title,
                    "languages": [lang],
                    "genres": [str(g).strip().title() for g in (m.get("genre") or []) if g][:4],
                    "cbfc_rating": cbfc,
                    "runtime_minutes": runtime_min,
                    "release_date": None,
                    "status": "now_showing",
                    "review_rating": None,
                    "likes_text": None,
                    "synopsis": None,
                    "poster_url": poster,
                    "tmdb_id": None,
                    "cast_crew": None,
                }
            )

        for s in (cs.get("pageData") or {}).get("sessions") or []:
            mid_num = str(s.get("mid") or "")
            mmeta = movies_meta.get(mid_num) or {}
            title = str(mmeta.get("name") or "").strip()
            if not title:
                continue
            mslug = _slugify(title)
            movie_id = f"{mslug}-cd{mid_num.lower()}" if mid_num else mslug
            lang = str(mmeta.get("language") or "Malayalam").strip().title()
            dim = str(mmeta.get("dimension") or "2D").strip().upper()
            start_at = str(s.get("showTimeISO") or "").strip() or to_ist_iso(str(s.get("showTime") or ""))
            if not start_at or not start_at.startswith(target_date):
                continue
            st_disp = str(s.get("showTimeText") or "").strip() or _parse_time_24_to_12(start_at[11:16])
            scr_name = str(s.get("audi") or "").strip() or None
            if scr_name:
                screens_seen.add(scr_name)
            areas = s.get("areas") or []
            prices = [int(round(float(a["price"]))) for a in areas if a.get("price")]
            pmin = min(prices) if prices else None
            pmax = max(prices) if prices else None
            sid = str(s.get("sid") or "").strip()
            cid_sess = str(s.get("cid") or cid).strip()
            content_id = str(s.get("fid") or s.get("mcd") or mid_num).strip()
            b_url = f"https://www.district.in/movies/seat-layout/{sid}?fromdate={target_date}&cinemaid={cid_sess}&sid={sid}&contentid={content_id}" if sid else url
            status_val = _parse_district_status(s.get("status_color"), s.get("avail"))
            show_key = hashlib.sha1(f"dist|{cid}|{movie_id}|{start_at}|{sid}".encode()).hexdigest()
            shows.append(
                {
                    "show_id": show_key,
                    "date": target_date,
                    "show_time": st_disp,
                    "start_at": start_at,
                    "theatre_id": cid,
                    "movie_id": movie_id,
                    "language": lang,
                    "screen_format": dim or "2D",
                    "audio_projection_tags": _parse_audio_tags(scr_name or ""),
                    "screen_name": scr_name,
                    "prices": {"district": pmin} if pmin else {},
                    "price_min": pmin,
                    "price_max": pmax,
                    "status": {"district": status_val},
                    "booking_urls": {"district": b_url},
                    "scraped_at": utc_now_iso(),
                }
            )

    if theatre and screens_seen:
        theatre["screen_count"] = max(1, len(screens_seen))
    return theatre, movies, shows


async def main() -> None:
    data_path = ROOT / "showscout_data.json"
    data = json.loads(data_path.read_text(encoding="utf-8"))

    existing_theatres = {t["theatre_id"]: t for t in data["theatres"]}
    existing_codes = set(existing_theatres.keys())
    for t in data["theatres"]:
        for v in (t.get("source_ids") or {}).values():
            if v:
                existing_codes.add(str(v).upper())

    # Preserve PAN Cinemas Nucleus Mall logo fix
    if "PCNM" in existing_theatres:
        existing_theatres["PCNM"]["logo_url"] = (
            "https://cdn.district.in/movies-assets/images/cinema/PAN-3a019e70-04e2-11f0-917d-f983151501af.png"
        )
        existing_theatres["PCNM"]["local_logo_path"] = "logos/1049288.png"

    discovered = json.loads((ROOT / "scraper/output/bms_discovered_codes.json").read_text(encoding="utf-8"))
    theatres_with_shows = {s["theatre_id"] for s in data["showtimes"]}
    bms_targets: list[tuple[str, str, str]] = []
    seen_vc: set[str] = set()
    for item in discovered.values():
        vc = item["code"].upper()
        if (vc not in existing_codes or vc not in theatres_with_shows) and vc not in seen_vc:
            bms_targets.append((vc, item["region"], item["slug"]))
            seen_vc.add(vc)
    for vc, reg, slug in EXTRA_BMS_TARGETS:
        if (vc not in existing_codes or vc not in theatres_with_shows) and vc not in seen_vc:
            bms_targets.append((vc, reg, slug))
            seen_vc.add(vc)

    dist_targets = [cid for cid in EXTRA_DISTRICT_CIDS if cid not in existing_codes or cid not in theatres_with_shows]

    canonical_cities, known_venue_cities = _load_canonical_kerala_refs()
    sem = asyncio.Semaphore(6)
    recovered_theatres: list[dict[str, Any]] = []
    recovered_movies: list[dict[str, Any]] = []
    recovered_shows: list[dict[str, Any]] = []

    async with httpx.AsyncClient(timeout=18.0, follow_redirects=True) as client:
        bms_res = await asyncio.gather(
            *(fetch_bms_theatre(client, sem, vc, reg, slug, canonical_cities, known_venue_cities) for vc, reg, slug in bms_targets)
        )
        dist_res = await asyncio.gather(
            *(fetch_district_theatre(client, sem, cid, canonical_cities, known_venue_cities) for cid in dist_targets)
        )

    for t, ms, ss in [*bms_res, *dist_res]:
        if t:
            recovered_theatres.append(t)
            recovered_movies.extend(ms)
            recovered_shows.extend(ss)

    # Remap recovered theatres that duplicate an existing venue (same coords < 100m or same normalized name)
    remapped_tid: dict[str, str] = {}
    kept_recovered_theatres: list[dict[str, Any]] = []
    for t in recovered_theatres:
        tid = t["theatre_id"]
        if tid in existing_theatres:
            remapped_tid[tid] = tid
            continue
        dup_id = None
        t_lat, t_lng = t.get("latitude"), t.get("longitude")
        t_norm = re.sub(r"[^a-z0-9]+", " ", (t.get("name") or "").lower()).strip()
        for e in existing_theatres.values():
            e_norm = re.sub(r"[^a-z0-9]+", " ", (e.get("name") or "").lower()).strip()
            if t_norm and t_norm == e_norm:
                dup_id = e["theatre_id"]
                break
            e_lat, e_lng = e.get("latitude"), e.get("longitude")
            if None not in (t_lat, t_lng, e_lat, e_lng):
                try:
                    dist_m = haversine_meters(float(t_lat), float(t_lng), float(e_lat), float(e_lng))
                    if dist_m <= 5.0:
                        dup_id = e["theatre_id"]
                        break
                    if dist_m <= 150.0 and theatre_name_similarity(t.get("name") or "", e.get("name") or "") >= 0.90:
                        dup_id = e["theatre_id"]
                        break
                except (TypeError, ValueError):
                    pass
        if dup_id:
            remapped_tid[tid] = dup_id
            continue
        remapped_tid[tid] = tid
        kept_recovered_theatres.append(t)

    for s in recovered_shows:
        s["theatre_id"] = remapped_tid.get(s["theatre_id"], s["theatre_id"])
    recovered_theatres = kept_recovered_theatres

    # Link recovered movies to existing movies by normalized title so we reuse IMDb/TMDB metadata
    norm_to_existing_mid: dict[str, str] = {}
    existing_movies_by_id = {m["movie_id"]: m for m in data["movies"]}
    for m in data["movies"]:
        norm_to_existing_mid[_norm_title(m["title"])] = m["movie_id"]

    remapped_mid: dict[str, str] = {}
    for m in recovered_movies:
        nk = _norm_title(m["title"])
        if m["movie_id"] in existing_movies_by_id:
            remapped_mid[m["movie_id"]] = m["movie_id"]
        elif nk in norm_to_existing_mid:
            remapped_mid[m["movie_id"]] = norm_to_existing_mid[nk]
        else:
            existing_movies_by_id[m["movie_id"]] = m
            norm_to_existing_mid[nk] = m["movie_id"]
            remapped_mid[m["movie_id"]] = m["movie_id"]

    existing_show_keys = {
        (s["theatre_id"], s["movie_id"], s["start_at"]) for s in data["showtimes"]
    }
    added_shows = 0
    for s in recovered_shows:
        s["movie_id"] = remapped_mid.get(s["movie_id"], s["movie_id"])
        k = (s["theatre_id"], s["movie_id"], s["start_at"])
        if k not in existing_show_keys:
            existing_show_keys.add(k)
            data["showtimes"].append(s)
            added_shows += 1

    added_theatres = 0
    for t in recovered_theatres:
        if t["theatre_id"] not in existing_theatres:
            existing_theatres[t["theatre_id"]] = t
            data["theatres"].append(t)
            added_theatres += 1

    data["movies"] = list(existing_movies_by_id.values())
    data_path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")

    by_city: dict[str, list[str]] = defaultdict(list)
    for t in recovered_theatres:
        by_city[t["primary_city_slug"]].append(f"{t['name']} [{t['theatre_id']}]")
    print(f"Recovered {added_theatres} theatres and {added_shows} showtimes across {len(by_city)} towns:")
    for c, names in sorted(by_city.items()):
        print(f"  {c}: {', '.join(names)}")


if __name__ == "__main__":
    asyncio.run(main())
