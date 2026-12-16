"""Direct BookMyShow district-wide concurrent scraper (zero seats.movie dependency)."""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import random
import re
import time
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx
from bs4 import BeautifulSoup

from clean_showscout_data import clean_theatre_name, normalize_and_verify_logos
from engine.time_utils import today_ist_str, to_ist_iso
from models import SourceHealthReport, utc_now_iso
from seats_parsers import (
    _normalize_cbfc,
    _normalize_likes_and_rating,
    _normalize_movie_status,
)
from imdb_enricher import _format_votes, enrich_movies_with_imdb
from tmdb_enricher import enrich_movies_with_tmdb

from .base import AdapterResult

_WEB_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "en-US,en;q=0.9",
}

_EXPLORE_HEADERS = {
    **_WEB_HEADERS,
    "x-bms-id": "1.0",
    "x-app-code": "WEB",
    "x-platform": "WEB",
    "x-platform-code": "DESKTOP-WEB",
}

# Known Ernakulam towns/cities mapped to ShowScout canonical city_slugs and representative coords
ERNAKULAM_TOWN_RULES: list[tuple[re.Pattern[str], str, str, tuple[float, float]]] = [
    (re.compile(r"\bperumbavoor\b", re.I), "perumbavoor", "Perumbavoor", (10.1151, 76.4770)),
    (re.compile(r"\bangamaly\b|\bkariyad\b|\bnedumbassery\b|\bmanjapra\b|\bmookkannoor\b", re.I), "angamaly", "Angamaly", (10.1960, 76.3860)),
    (re.compile(r"\bkalady\b", re.I), "angamaly", "Angamaly", (10.1960, 76.3860)),
    (re.compile(r"\baluva\b", re.I), "aluva", "Aluva", (10.1004, 76.3570)),
    (re.compile(r"\bkothamangalam\b", re.I), "kothamangalam", "Kothamangalam", (10.0602, 76.6350)),
    (re.compile(r"\bmuvattupuzha\b", re.I), "muvattupuzha", "Muvattupuzha", (9.9894, 76.5790)),
    (re.compile(r"\bpiravom\b", re.I), "piravom", "Piravom", (9.8732, 76.4910)),
    (re.compile(r"\bkoothattukulam\b", re.I), "koothattukulam", "Koothattukulam", (9.8617, 76.5944)),
    (re.compile(r"\bnorth\s*parav[uo]r\b|\bputhenvelikkara\b|\bvarapuzha\b|\bcherai\b|\bnarakkal\b", re.I), "north-paravur", "North Paravur", (10.1446, 76.2273)),
    (re.compile(r"\bth?ripp?unithura\b", re.I), "thrippunithura", "Thrippunithura", (9.9487, 76.3464)),
    (re.compile(r"\bmaradu\b", re.I), "maradu", "Maradu", (9.9390, 76.3220)),
    (re.compile(r"\bkalamassery\b", re.I), "kalamassery", "Kalamassery", (10.0531, 76.3528)),
    (re.compile(r"\bthrikkakara\b|\bkakkanad\b", re.I), "thrikkakara", "Thrikkakara", (10.0258, 76.3324)),
    (re.compile(r"\beloor\b", re.I), "eloor", "Eloor", (10.0750, 76.2830)),
    (re.compile(r"\bpattimattom\b", re.I), "perumbavoor", "Perumbavoor", (10.1151, 76.4770)),
]

_EXCLUDED_NON_ERNAKULAM_RE = re.compile(
    r"\b(?:kollam|thrissur|chalakudy|irinjalakuda|kodungallur|amballur|mundakayam|thalayolaparambu|"
    r"attingal|trivandrum|thiruvananthapuram|kottayam|idukki|alappuzha|kozhikode|palakkad|"
    r"malappuram|kannur|kasaragod|wayanad|pathanamthitta)\b",
    re.I,
)

_PIN_682_683_RE = re.compile(r"^68[23]\d{3}$")

_KERALA_CITY_ALIASES: dict[str, str] = {
    "thiruvananthapuram": "trivandrum",
    "tvm": "trivandrum",
    "calicut": "kozhikode",
    "cochin": "kochi",
    "alleppey": "alappuzha",
    "trichur": "thrissur",
    "palghat": "palakkad",
    "cannanore": "kannur",
    "quilon": "kollam",
    "tellicherry": "thalassery",
    "badagara": "vadakara",
    "thodupuzha": "thodupuzha",
    "manjeri": "manjeri",
    "perinthalmanna": "perinthalmanna",
    "tirur": "tirur",
    "ponnani": "ponnani",
    "guruvayoor": "guruvayur",
    "tripunithura": "thrippunithura",
    "paravur": "north-paravur",
}

_KERALA_PIN3_TO_CITY: dict[str, str] = {
    "695": "trivandrum",
    "691": "kollam",
    "690": "kayamkulam",
    "689": "pathanamthitta",
    "688": "alappuzha",
    "686": "kottayam",
    "685": "idukki",
    "683": "aluva",
    "682": "kochi",
    "680": "thrissur",
    "679": "shoranur",
    "678": "palakkad",
    "676": "tirur",
    "673": "kozhikode",
    "671": "kasaragod",
    "670": "kannur",
}


def _load_canonical_kerala_refs() -> tuple[dict[str, dict[str, Any]], dict[str, str]]:
    """Load canonical 81 Kerala cities and existing BMS venue -> city_slug map from showscout_data.json."""
    root = Path(__file__).resolve().parent.parent.parent
    for cand in (
        root / "showscout_data.json",
        root / "scraper" / "showscout_data.json",
        root / "scraper" / "showscout_data.last_good.json",
    ):
        if cand.exists():
            try:
                data = json.loads(cand.read_text(encoding="utf-8"))
                cities = {
                    c["city_slug"]: c
                    for c in (data.get("cities") or [])
                    if c.get("city_slug") and c.get("district")
                }
                venue_city = {}
                for t in data.get("theatres") or []:
                    bms_id = str((t.get("source_ids") or {}).get("bms") or "").strip().upper()
                    if bms_id and t.get("primary_city_slug"):
                        venue_city[bms_id] = t["primary_city_slug"]
                    tid = str(t.get("theatre_id") or "").strip().upper()
                    if tid and t.get("primary_city_slug") and tid not in venue_city:
                        venue_city[tid] = t["primary_city_slug"]
                if cities:
                    return cities, venue_city
            except Exception:
                continue
    return {}, {}


def _is_kerala_bms_venue(v: dict[str, Any]) -> bool:
    state = str(v.get("State") or "").strip().lower()
    if state != "kerala":
        return False
    pc = str(v.get("PostalCode") or "").strip()
    if pc.startswith("68255"):  # Lakshadweep
        return False
    lat_raw, lng_raw = v.get("VenueLatitude"), v.get("VenueLongitude")
    if lat_raw and lng_raw:
        try:
            lat, lng = float(lat_raw), float(lng_raw)
            if not (8.1 <= lat <= 12.9 and 74.7 <= lng <= 77.6):
                return False
        except ValueError:
            pass
    return True


def _classify_kerala_city(
    vc: str,
    v: dict[str, Any],
    canonical_cities: dict[str, dict[str, Any]],
    known_venue_cities: dict[str, str],
) -> str:
    if vc in known_venue_cities and known_venue_cities[vc] in canonical_cities:
        return known_venue_cities[vc]

    vcity = str(v.get("City") or "").strip()
    vname = str(v.get("VenueName") or "").strip()
    vaddr = str(v.get("VenueAddress") or "").strip()

    # 1. Exact city slug / alias match
    for txt in (vcity,):
        slug = _slugify(txt)
        if slug in canonical_cities:
            return slug
        if slug in _KERALA_CITY_ALIASES and _KERALA_CITY_ALIASES[slug] in canonical_cities:
            return _KERALA_CITY_ALIASES[slug]

    # 2. Substring match on venue name / address against canonical city names (longest first)
    blob = f" {vcity} {vname} {vaddr} ".lower()
    for cslug, cobj in sorted(canonical_cities.items(), key=lambda kv: len(kv[1]["city_name"]), reverse=True):
        cname_low = cobj["city_name"].lower()
        if re.search(rf"\b{re.escape(cname_low)}\b", blob):
            return cslug
    for alias, target in _KERALA_CITY_ALIASES.items():
        if target in canonical_cities and re.search(rf"\b{re.escape(alias)}\b", blob):
            return target

    # 3. Nearest canonical city by coordinates inside Kerala
    lat_raw, lng_raw = v.get("VenueLatitude"), v.get("VenueLongitude")
    if lat_raw and lng_raw and canonical_cities:
        try:
            lat, lng = float(lat_raw), float(lng_raw)
            best_slug = min(
                canonical_cities.keys(),
                key=lambda s: (
                    (lat - float(canonical_cities[s].get("latitude") or 10.0)) ** 2
                    + (lng - float(canonical_cities[s].get("longitude") or 76.3)) ** 2
                ),
            )
            return best_slug
        except ValueError:
            pass

    # 4. PIN code prefix fallback
    pc = str(v.get("PostalCode") or "").strip()
    if len(pc) >= 3 and pc[:3] in _KERALA_PIN3_TO_CITY and _KERALA_PIN3_TO_CITY[pc[:3]] in canonical_cities:
        return _KERALA_PIN3_TO_CITY[pc[:3]]

    return "kochi" if "kochi" in canonical_cities else next(iter(canonical_cities), "kochi")


def _extract_initial_state(html: str) -> dict[str, Any]:
    m = re.search(r"window\.__INITIAL_STATE__\s*=\s*(\{.*\})\s*;?\s*</script>", html)
    if not m:
        m = re.search(r"window\.__INITIAL_STATE__\s*=\s*(\{.*?\});?\s*</script>", html, re.S)
    if not m:
        return {}
    try:
        return json.loads(m.group(1))
    except Exception:
        return {}


def _is_ernakulam_bms_venue(v: dict[str, Any]) -> bool:
    state = str(v.get("State") or "").strip().lower()
    pc = str(v.get("PostalCode") or "").strip()
    if state and state != "kerala" and not pc.startswith("68"):
        return False
    city = str(v.get("City") or "").strip()
    addr = str(v.get("VenueAddress") or "").strip()
    name = str(v.get("VenueName") or "").strip()

    # Check explicit non-Ernakulam district cities first (prevents Paravur-Kollam / Amballur-Thrissur false match)
    if _EXCLUDED_NON_ERNAKULAM_RE.search(city):
        return False
    if pc and not _PIN_682_683_RE.match(pc) and pc not in {"686661", "686662", "686664", "686666", "680018"}:
        # 686661=Muvattupuzha, 686662=Koothattukulam, 686664=Piravom, 686666=Kothamangalam
        # Note: BMS sets 680018 for Savita/Sangeeta Kochi
        return False
    if _EXCLUDED_NON_ERNAKULAM_RE.search(addr) and not _PIN_682_683_RE.match(pc):
        return False

    if pc in {"686661", "686662", "686664", "686666", "680018"} or _PIN_682_683_RE.match(pc):
        return True
    blob = f"{city} {name} {addr}"
    return any(pat.search(blob) for pat, _, _, _ in ERNAKULAM_TOWN_RULES) or city.lower() in {"kochi", "ernakulam"}


def _classify_ernakulam_city(v: dict[str, Any]) -> tuple[str, str, tuple[float, float]]:
    city = str(v.get("City") or "").strip()
    name = str(v.get("VenueName") or "").strip()
    addr = str(v.get("VenueAddress") or "").strip()
    # Match city first, then name, then address so specific town beats "Kochi, Kerala" tail
    for text in (city, name, addr):
        if text.lower() in {"kochi", "ernakulam"}:
            continue
        for pat, slug, label, coords in ERNAKULAM_TOWN_RULES:
            if pat.search(text):
                return slug, label, coords
    return "kochi", "Kochi", (9.931233, 76.267304)


def _slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")


def _parse_bms_avail_status(avail_status: Any) -> str:
    st = str(avail_status or "").strip()
    if st in ("0", "4"):
        return "sold_out"
    if st == "2":
        return "fast_filling"
    return "available"


def _parse_audio_tags(attrs: str | None) -> list[str]:
    if not attrs:
        return []
    out: list[str] = []
    up = attrs.upper()
    for token, norm in [
        ("DOLBY ATMOS", "Dolby Atmos"),
        ("ATMOS", "Dolby Atmos"),
        ("DOLBY 7.1", "Dolby 7.1"),
        ("4K LASER", "4K Laser"),
        ("RGB LASER", "RGB Laser"),
        ("LASER", "Laser"),
        ("4K", "4K"),
        ("4DX", "4DX"),
        ("IMAX", "IMAX"),
        ("LUXE", "Luxe"),
        ("INSIGNIA", "Insignia"),
        ("SCREENX", "ScreenX"),
    ]:
        if token in up and norm not in out:
            out.append(norm)
    return out


def _parse_lang_from_child_event(event_name: str, base_title: str) -> str:
    known = ("Malayalam", "Hindi", "Tamil", "Telugu", "English", "Kannada", "Japanese", "Korean", "Bengali")
    tail = event_name.replace(base_title, "").strip(" -•|")
    for k in known:
        if re.search(rf"\b{k}\b", tail, re.I) or re.search(rf"\b{k}\b", event_name, re.I):
            return k
    return "Malayalam"


def _parse_bms_release_date(raw_date: str | None) -> str | None:
    if not raw_date:
        return None


def _extract_bms_cast_crew_from_html(html: str) -> list[dict[str, Any]]:
    """3rd-priority fallback: extract Cast (up to 8) and Director/Producer (last 2) from BMS movie HTML."""
    soup = BeautifulSoup(html, "lxml")
    artist_imgs = list(
        dict.fromkeys(re.findall(r"https://assets-in\.bmscdn\.com/iedb/artist/[^\"'\\\s]+", html))
    )

    def _find_photo(name: str, href: str) -> str | None:
        if href and href != "#" and "/person/" in href:
            pid = href.rstrip("/").rsplit("/", 1)[-1]
            if pid.isdigit():
                hit = next((u for u in artist_imgs if f"-{pid}-" in u), None)
                if hit:
                    return hit
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
        if slug:
            return next((u for u in artist_imgs if f"/{slug}-" in u.lower()), None)
        return None

    cast_items: list[dict[str, Any]] = []
    crew_items: list[dict[str, Any]] = []
    seen_cast: set[str] = set()
    seen_crew: set[tuple[str, str]] = set()

    for heading in soup.find_all(["h2", "h3", "h4"]):
        sec_title = heading.get_text(" ", strip=True)
        if sec_title not in ("Cast", "Crew"):
            continue
        sec = heading.find_parent("section") or (heading.find_parent("div") and heading.find_parent("div").find_parent("div"))
        if not sec:
            continue
        for a in sec.find_all("a", href=True):
            parts = list(a.stripped_strings)
            if not parts:
                continue
            person_name = parts[0].strip()
            if not person_name:
                continue
            role = parts[1].strip() if len(parts) > 1 else ("Actor" if sec_title == "Cast" else "Crew")
            photo = _find_photo(person_name, str(a.get("href") or ""))
            if sec_title == "Cast":
                if person_name not in seen_cast:
                    seen_cast.add(person_name)
                    cast_items.append(
                        {"name": person_name, "role": role, "kind": "cast", "profile_url": photo}
                    )
            else:
                r_low = role.lower()
                if "director" in r_low and "music" not in r_low and "art" not in r_low and "cinemat" not in r_low:
                    norm_role = "Director"
                elif r_low == "producer" or r_low.startswith("producer"):
                    norm_role = "Producer"
                else:
                    continue
                if (person_name, norm_role) not in seen_crew:
                    seen_crew.add((person_name, norm_role))
                    crew_items.append(
                        {"name": person_name, "role": norm_role, "kind": "crew", "profile_url": photo}
                    )

    final_crew: list[dict[str, Any]] = []
    for target in ("Director", "Producer"):
        hit = next((c for c in crew_items if c["role"] == target), None)
        if hit:
            final_crew.append(hit)
    final_crew = final_crew[:2]
    cast_slots = max(0, 10 - len(final_crew))
    return (cast_items[:cast_slots] + final_crew)[:10]
    s = str(raw_date).strip()
    if re.match(r"^\d{4}-\d{2}-\d{2}", s):
        return s[:10]
    for fmt in ("%b %d, %Y", "%d %b, %Y", "%d %b %Y"):
        try:
            return datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def _extract_bms_cast_crew_from_html(html: str) -> list[dict[str, Any]]:
    """3rd-priority fallback: extract Cast (up to 8) and Director/Producer (last 2) from BMS movie HTML."""
    soup = BeautifulSoup(html, "lxml")
    artist_imgs = list(
        dict.fromkeys(re.findall(r"https://assets-in\.bmscdn\.com/iedb/artist/[^\"'\\\s]+", html))
    )

    def _find_photo(name: str, href: str) -> str | None:
        if href and href != "#" and "/person/" in href:
            pid = href.rstrip("/").rsplit("/", 1)[-1]
            if pid.isdigit():
                hit = next((u for u in artist_imgs if f"-{pid}-" in u), None)
                if hit:
                    return hit
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
        if slug:
            return next((u for u in artist_imgs if f"/{slug}-" in u.lower()), None)
        return None

    cast_items: list[dict[str, Any]] = []
    crew_items: list[dict[str, Any]] = []
    seen_cast: set[str] = set()
    seen_crew: set[tuple[str, str]] = set()

    for heading in soup.find_all(["h2", "h3", "h4"]):
        sec_title = heading.get_text(" ", strip=True)
        if sec_title not in ("Cast", "Crew"):
            continue
        sec = heading.find_parent("section") or (heading.find_parent("div") and heading.find_parent("div").find_parent("div"))
        if not sec:
            continue
        for a in sec.find_all("a", href=True):
            parts = list(a.stripped_strings)
            if not parts:
                continue
            person_name = parts[0].strip()
            if not person_name:
                continue
            role = parts[1].strip() if len(parts) > 1 else ("Actor" if sec_title == "Cast" else "Crew")
            photo = _find_photo(person_name, str(a.get("href") or ""))
            if sec_title == "Cast":
                if person_name not in seen_cast:
                    seen_cast.add(person_name)
                    cast_items.append(
                        {"name": person_name, "role": role, "kind": "cast", "profile_url": photo}
                    )
            else:
                r_low = role.lower()
                if "director" in r_low and "music" not in r_low and "art" not in r_low and "cinemat" not in r_low:
                    norm_role = "Director"
                elif r_low == "producer" or r_low.startswith("producer"):
                    norm_role = "Producer"
                else:
                    continue
                if (person_name, norm_role) not in seen_crew:
                    seen_crew.add((person_name, norm_role))
                    crew_items.append(
                        {"name": person_name, "role": norm_role, "kind": "crew", "profile_url": photo}
                    )

    final_crew: list[dict[str, Any]] = []
    for target in ("Director", "Producer"):
        hit = next((c for c in crew_items if c["role"] == target), None)
        if hit:
            final_crew.append(hit)
    final_crew = final_crew[:2]
    cast_slots = max(0, 10 - len(final_crew))
    return (cast_items[:cast_slots] + final_crew)[:10]


async def _collect_bms_scope_async(
    *,
    target_date: str,
    scope: str = "ernakulam",
    enrich_tmdb: bool = True,
    download_logos: bool = True,
    include_coming_soon: bool = True,
    concurrency: int = 4,
) -> tuple[AdapterResult, list[dict[str, Any]]]:
    date_code = target_date.replace("-", "")
    limits = httpx.Limits(max_connections=12, max_keepalive_connections=8)
    t_total_start = time.perf_counter()
    prof: dict[str, float] = defaultdict(float)
    req_counts: dict[str, int] = defaultdict(int)

    canonical_cities, known_venue_cities = _load_canonical_kerala_refs() if scope == "kerala" else ({}, {})
    cities_map: dict[str, dict[str, Any]] = dict(canonical_cities) if scope == "kerala" else {}
    theatres_by_code: dict[str, dict[str, Any]] = {}
    movies_by_group: dict[str, dict[str, Any]] = {}
    showtimes: list[dict[str, Any]] = []
    seen_show_ids: set[str] = set()
    screens_per_theatre: dict[str, set[str]] = defaultdict(set)

    seed_slugs = (
        (
            "trivandrum", "attingal", "nedumangad", "neyyattinkara", "varkala",
            "kollam", "punalur", "karunagappally", "kottarakkara",
            "pathanamthitta", "thiruvalla", "adoor",
            "alappuzha", "cherthala", "kayamkulam", "chengannur",
            "kottayam", "pala", "changanassery",
            "idukki", "thodupuzha", "kattappana",
            "kochi", "aluva", "angamaly", "muvattupuzha", "perumbavoor",
            "thrissur", "chalakudy", "irinjalakuda", "kodungallur", "guruvayur", "kunnamkulam",
            "palakkad", "ottapalam", "pattambi", "mannarkkad",
            "malappuram", "manjeri", "perinthalmanna", "tirur", "kottakkal", "ponnani",
            "kozhikode", "vadakara", "koyilandy", "mukkam",
            "wayanad", "kalpetta", "sulthan-bathery", "mananthavady",
            "kannur", "thalassery", "payyanur", "taliparamba",
            "kasaragod", "kanhangad",
        )
        if scope == "kerala"
        else ("aluva", "kochi", "angamaly")
    )
    discover_regions = (
        (("kochi", "KOCH"), ("trivandrum", "TRIV"), ("kozhikode", "KOZH"), ("thrissur", "THRS"), ("ernakulam", "ERNK"))
        if scope == "kerala"
        else (("kochi", "KOCH"), ("ernakulam", "ERNK"), ("angamaly", "ANGA"))
    )

    async with httpx.AsyncClient(timeout=18.0, follow_redirects=True, limits=limits) as client:
        # 1 & 2. Fetch BMS cinema catalog + Discover movies cards concurrently (safe bounded concurrency)
        venue_raw_map: dict[str, dict[str, Any]] = {}
        discover_meta: dict[str, dict[str, Any]] = {}
        sem = asyncio.Semaphore(concurrency)

        async def _fetch_seed(seed_slug: str) -> None:
            async with sem:
                await asyncio.sleep(random.uniform(0.08, 0.25))
                t0 = time.perf_counter()
                resp = await client.get(f"https://in.bookmyshow.com/{seed_slug}/cinemas", headers=_WEB_HEADERS)
                prof["bms_net_seed"] += time.perf_counter() - t0
                req_counts["bms_seed"] += 1
            if resp.status_code != 200:
                return
            tp = time.perf_counter()
            st = _extract_initial_state(resp.text)
            prof["html_parse"] += time.perf_counter() - tp
            vq = (st.get("fetchVenuesListingApi") or {}).get("queries") or {}
            for qv in vq.values():
                for v in ((qv.get("data") or {}).get("venues")) or []:
                    vc = str(v.get("VenueCode") or "").strip().upper()
                    if not vc:
                        continue
                    ok_venue = _is_kerala_bms_venue(v) if scope == "kerala" else _is_ernakulam_bms_venue(v)
                    if ok_venue:
                        venue_raw_map[vc] = v
            if scope == "kerala":
                for m in re.finditer(
                    r'https://in\.bookmyshow\.com/cinemas/([^/"\']+)/([^/"\']+)/([A-Z0-9]{4})',
                    resp.text,
                ):
                    reg, vslug, vc = m.group(1), m.group(2), m.group(3).upper()
                    if vc not in venue_raw_map:
                        venue_raw_map[vc] = {
                            "VenueCode": vc,
                            "VenueName": vslug.replace("-", " ").title(),
                            "City": reg.replace("-", " ").title(),
                            "State": "Kerala",
                            "_bms_region": reg,
                            "_bms_slug": vslug,
                        }

        async def _fetch_discover(r_slug: str, r_code: str) -> None:
            eh = {**_EXPLORE_HEADERS, "x-region-slug": r_slug, "x-region-code": r_code}
            async with sem:
                await asyncio.sleep(random.uniform(0.08, 0.25))
                t0 = time.perf_counter()
                r_disc = await client.get(f"https://in.bookmyshow.com/api/explore/v1/discover/movies-{r_slug}", headers=eh)
                prof["bms_net_discover"] += time.perf_counter() - t0
                req_counts["bms_discover"] += 1
            if r_disc.status_code != 200:
                return
            for listing in (r_disc.json().get("listings") or []):
                for card in listing.get("cards") or []:
                    an = card.get("analytics") or {}
                    ec = str(an.get("event_code") or "").strip().upper()
                    if not ec:
                        continue
                    texts = [
                        str(comp.get("text") or "").strip()
                        for blk in (card.get("text") or [])
                        for comp in (blk.get("components") or [])
                        if comp.get("type") == "text"
                    ]
                    rating_raw = next((t for t in texts if "like" in t.lower() or "/10" in t), "")
                    rev_r, likes_r = _normalize_likes_and_rating(rating_raw)
                    img_u = (card.get("image") or {}).get("url")
                    if img_u and re.search(r"-portrait\.(?:jpg|jpeg|png|webp)$", img_u, re.I):
                        fname = img_u.rsplit("/", 1)[-1].split("?")[0]
                        img_u = f"https://assets-in.bmscdn.com/discovery-catalog/events/tr:w-400,h-600,bg-CCCCCC/{fname}"
                    cta_u = str(card.get("ctaUrl") or "")
                    slug_m = re.search(r"/movies/[^/]+/([^/]+)/ET", cta_u, re.I)
                    discover_meta[ec] = {
                        "title": str(an.get("title") or "").strip(),
                        "slug": slug_m.group(1).lower() if slug_m else _slugify(str(an.get("title") or "")),
                        "genres": [g.strip().title() for g in str(an.get("genre") or "").split("|") if g.strip()],
                        "languages": [str(an.get("language") or "Malayalam").strip().title()],
                        "review_rating": rev_r,
                        "likes_text": likes_r,
                        "poster_url": img_u,
                    }

        t_sd = time.perf_counter()
        await asyncio.gather(
            *(_fetch_seed(s) for s in seed_slugs),
            *(_fetch_discover(rs, rc) for rs, rc in discover_regions),
        )
        prof["bms_wall_seed_discover"] = time.perf_counter() - t_sd

        # Build initial theatre & city entries
        venue_city_bms_slug: dict[str, str] = {}
        for vc, v in sorted(venue_raw_map.items()):
            vname = str(v.get("VenueName") or "").strip()
            vcity = str(v.get("City") or "Kochi").strip()
            venue_city_bms_slug[vc] = _slugify(vcity) or "kochi"

            if scope == "kerala":
                c_slug = _classify_kerala_city(vc, v, cities_map, known_venue_cities)
            else:
                c_slug, c_name, default_coords = _classify_ernakulam_city(v)
                if c_slug not in cities_map:
                    cities_map[c_slug] = {
                        "city_slug": c_slug,
                        "city_name": c_name,
                        "district": "Ernakulam",
                        "latitude": default_coords[0],
                        "longitude": default_coords[1],
                    }

            lat = float(v["VenueLatitude"]) if v.get("VenueLatitude") else None
            lng = float(v["VenueLongitude"]) if v.get("VenueLongitude") else None
            amenities: list[str] = []
            if v.get("FoodSales") == "Y":
                amenities.append("Food & Beverages")
            if v.get("MTicket") == "Y":
                amenities.append("M-Ticket")
            if "WC" in str(v.get("VenueLegends") or ""):
                amenities.append("Wheelchair Accessible")

            cleaned_name, merged_amenities, _ = clean_theatre_name(vname, amenities)
            theatres_by_code[vc] = {
                "theatre_id": vc,
                "name": cleaned_name,
                "raw_names": [vname],
                "primary_city_slug": c_slug,
                "address": str(v.get("VenueAddress") or "").strip() or None,
                "latitude": lat,
                "longitude": lng,
                "screen_count": 1,
                "amenities": merged_amenities,
                "logo_url": None,
                "local_logo_path": None,
                "source_ids": {"bms": vc},
            }

        # Always keep canonical 'kochi' city entry
        if "kochi" not in cities_map:
            cities_map["kochi"] = {
                "city_slug": "kochi",
                "city_name": "Kochi",
                "district": "Ernakulam",
                "latitude": 9.931233,
                "longitude": 76.267304,
            }

        # 3. Scrape every Ernakulam cinema's buytickets page concurrently for target_date

        async def _fetch_venue(vc: str, v: dict[str, Any]) -> None:
            vname = str(v.get("VenueName") or "")
            vslug = str(v.get("_bms_slug") or _slugify(vname))
            bms_cslug = str(v.get("_bms_region") or venue_city_bms_slug.get(vc, "kochi"))
            url = f"https://in.bookmyshow.com/cinemas/{bms_cslug}/{vslug}/buytickets/{vc}/{date_code}"
            async with sem:
                await asyncio.sleep(random.uniform(0.12, 0.35))
                t0 = time.perf_counter()
                resp = await client.get(url, headers=_WEB_HEADERS)
                prof["bms_net_venues_sum"] += time.perf_counter() - t0
                req_counts["bms_venues"] += 1
            if resp.status_code != 200:
                return
            tp = time.perf_counter()
            st = _extract_initial_state(resp.text)
            prof["html_parse"] += time.perf_counter() - tp
            queries = (st.get("venueShowtimesFunctionalApi") or {}).get("queries") or {}

            # Venue showcase details (facilities, precise coords, cancellation)
            showcase = queries.get(f"getVenueShowcaseDetails-{vc}", {}).get("data", {}).get("data") or {}
            if showcase:
                if showcase.get("venueAddress"):
                    theatres_by_code[vc]["address"] = str(showcase["venueAddress"]).strip()
                if showcase.get("latitude") and showcase.get("longitude"):
                    try:
                        theatres_by_code[vc]["latitude"] = round(float(showcase["latitude"]), 6)
                        theatres_by_code[vc]["longitude"] = round(float(showcase["longitude"]), 6)
                    except ValueError:
                        pass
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
                    if tag and tag not in theatres_by_code[vc]["amenities"]:
                        theatres_by_code[vc]["amenities"].append(tag)

            # Venue showtimes payload for date_code
            sdt = (
                queries.get(f"getShowtimesByVenue-{vc}-{date_code}", {})
                .get("data", {})
                .get("showDetailsTransformed")
                or {}
            )
            if str(sdt.get("Date") or date_code) != date_code:
                return

            for ev in sdt.get("Event") or []:
                base_title = str(ev.get("EventTitle") or "").strip()
                if not base_title:
                    continue
                ev_group = str(ev.get("EventGroup") or "").strip().upper()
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

                # Determine canonical group key so dubbed/3D variants stay unified
                default_ce = next((c for c in child_events if c.get("Event_strIsDefault") == "Y"), child_events[0])
                canon_ec = str(default_ce.get("EventCode") or "").strip().upper()
                gkey = ev_group or canon_ec or _slugify(base_title)
                mslug = _slugify(base_title)
                movie_id = f"{mslug}-{canon_ec.lower()}" if mslug and canon_ec else _slugify(base_title)

                if gkey not in movies_by_group:
                    dm = next(
                        (
                            discover_meta[str(c.get("EventCode") or "").upper()]
                            for c in child_events
                            if str(c.get("EventCode") or "").upper() in discover_meta
                        ),
                        {},
                    )
                    img_code = str(default_ce.get("EventImageCode") or "").strip()
                    poster = dm.get("poster_url") or (
                        f"https://assets-in.bmscdn.com/iedb/movies/images/mobile/thumbnail/xlarge/{img_code}.jpg"
                        if img_code
                        else None
                    )
                    movies_by_group[gkey] = {
                        "movie_id": movie_id,
                        "title": base_title,
                        "languages": [],
                        "genres": genres[:4],
                        "cbfc_rating": cbfc,
                        "runtime_minutes": runtime_min,
                        "release_date": None,
                        "status": "now_showing",
                        "review_rating": dm.get("review_rating"),
                        "likes_text": dm.get("likes_text"),
                        "synopsis": (str(ev.get("EventSynopsis") or "").strip() or None),
                        "poster_url": poster,
                        "tmdb_id": None,
                        "cast_crew": [],
                        "_event_code": canon_ec,
                        "_slug": mslug,
                    }

                m_entry = movies_by_group[gkey]
                for g in genres[:4]:
                    if g not in m_entry["genres"]:
                        m_entry["genres"].append(g)

                for ce in child_events:
                    ce_code = str(ce.get("EventCode") or canon_ec).strip().upper()
                    ce_name = str(ce.get("EventName") or base_title)
                    lang = _parse_lang_from_child_event(ce_name, base_title)
                    if lang not in m_entry["languages"]:
                        m_entry["languages"].append(lang)
                    dim = str(ce.get("EventDimension") or "2D").strip() or "2D"

                    for sh in ce.get("ShowTimes") or []:
                        sh_dt = str(sh.get("ShowDateTime") or "")
                        if sh_dt and not sh_dt.startswith(date_code):
                            continue
                        show_time = str(sh.get("ShowTime") or "").strip()
                        start_at = to_ist_iso(target_date, show_time)
                        if not show_time or not start_at:
                            continue

                        screen_name = str(sh.get("ScreenName") or "").strip() or "Screen 1"
                        screens_per_theatre[vc].add(screen_name)
                        attrs = str(sh.get("Attributes") or "").strip()
                        proj_tags = _parse_audio_tags(attrs)
                        for tag in proj_tags:
                            if tag not in theatres_by_code[vc]["amenities"]:
                                theatres_by_code[vc]["amenities"].append(tag)

                        # Extract min & max ticket prices across available Categories + MinPrice
                        cat_prices: list[int] = []
                        for cat in sh.get("Categories") or []:
                            cp = cat.get("CurPrice")
                            if cp is not None:
                                try:
                                    val = int(round(float(str(cp).replace(",", ""))))
                                    if val > 0:
                                        cat_prices.append(val)
                                except ValueError:
                                    pass
                        if not cat_prices and sh.get("MinPrice") is not None:
                            try:
                                val = int(round(float(str(sh["MinPrice"]).replace(",", ""))))
                                if val > 0:
                                    cat_prices.append(val)
                            except ValueError:
                                pass

                        p_min = min(cat_prices) if cat_prices else None
                        p_max = max(cat_prices) if cat_prices else None
                        avail = _parse_bms_avail_status(sh.get("AvailStatus"))
                        session_id = str(sh.get("SessionId") or "").strip()
                        booking_url = (
                            f"https://in.bookmyshow.com/movies/{bms_cslug}/seat-layout/{ce_code}/{vc}/{session_id}/{date_code}"
                            if session_id
                            else url
                        )

                        sid_in = f"{vc}|{m_entry['movie_id']}|{target_date}|{show_time}|{screen_name}"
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
                                "theatre_id": vc,
                                "movie_id": m_entry["movie_id"],
                                "language": lang,
                                "screen_format": dim,
                                "audio_projection_tags": proj_tags,
                                "screen_name": screen_name,
                                "prices": {"bms": p_min} if p_min is not None else {},
                                "price_min": p_min,
                                "price_max": p_max,
                                "status": {"bms": avail},
                                "booking_urls": {"bms": booking_url},
                                "scraped_at": utc_now_iso(),
                            }
                        )

        t_v_wall = time.perf_counter()
        await asyncio.gather(*(_fetch_venue(vc, v) for vc, v in venue_raw_map.items()))
        prof["bms_wall_venues"] = time.perf_counter() - t_v_wall

        # Update accurate screen_count per venue
        for vc, sset in screens_per_theatre.items():
            if vc in theatres_by_code and len(sset) > 0:
                theatres_by_code[vc]["screen_count"] = len(sset)

        # 4. Fetch BMS movie synopsis/metadata (releaseDate, review_rating, censor) concurrently
        async def _fetch_movie_meta(m_entry: dict[str, Any]) -> None:
            ec = m_entry.get("_event_code")
            mslug = m_entry.get("_slug")
            if not ec or not mslug:
                return
            async with sem:
                await asyncio.sleep(random.uniform(0.12, 0.35))
                t0 = time.perf_counter()
                resp = await client.get(f"https://in.bookmyshow.com/movies/kochi/{mslug}/{ec}", headers=_WEB_HEADERS)
                prof["bms_net_movies_sum"] += time.perf_counter() - t0
                req_counts["bms_movies"] += 1
            if resp.status_code != 200:
                return
            tp = time.perf_counter()
            st = _extract_initial_state(resp.text)
            prof["html_parse"] += time.perf_counter() - tp
            sq = (st.get("synopsisMoviesApi") or {}).get("queries") or {}
            for qk, qv in sq.items():
                d = qv.get("data") or {}
                meta = d.get("meta") or {}
                if "InitDynamic" in qk and isinstance(meta.get("event"), dict):
                    ev_m = meta["event"]
                    if not m_entry.get("cbfc_rating"):
                        m_entry["cbfc_rating"] = _normalize_cbfc(ev_m.get("eventCensor"))
                    rd = _parse_bms_release_date(ev_m.get("releaseDate"))
                    if rd and not m_entry.get("release_date"):
                        m_entry["release_date"] = rd
                    bw_img = (
                        ((d.get("bannerWidget") or {}).get("multimedia") or {}).get("objectData") or {}
                    ).get("imageUrl")
                    if bw_img and not m_entry.get("poster_url"):
                        m_entry["poster_url"] = bw_img
                if "Secondary" in qk:
                    rd2 = _parse_bms_release_date(meta.get("releaseDate"))
                    if rd2:
                        m_entry["release_date"] = rd2
                    agg = ((meta.get("ratings") or {}).get("aggregatedRatingString") or "").strip()
                    if agg and not m_entry.get("review_rating"):
                        v_match = re.search(r"([\d.,]+\s*[KkMm]?\+?)\s*Votes?", resp.text, re.I)
                        if v_match:
                            v_clean = re.sub(r"\s+", "", v_match.group(1)).replace("K", "k")
                            v_fmt = _format_votes(v_clean) or "<10"
                            m_entry["review_rating"] = f"{agg}({v_fmt})"
                        else:
                            m_entry["review_rating"] = f"{agg}(<10)"
            if not m_entry.get("_bms_cast_crew"):
                bms_cc = _extract_bms_cast_crew_from_html(resp.text)
                if bms_cc:
                    m_entry["_bms_cast_crew"] = bms_cc
            if not m_entry.get("review_rating") and not m_entry.get("likes_text"):
                m_lv = re.search(r"([\d.,]+\s*[KkMm]?\+?)\s*(?:Likes?|Votes?|are interested)", resp.text, re.I)
                if m_lv:
                    m_entry["likes_text"] = re.sub(r"\s+", "", m_lv.group(1))

        t_m_wall = time.perf_counter()
        await asyncio.gather(*(_fetch_movie_meta(m) for m in movies_by_group.values()))
        prof["bms_wall_movies"] = time.perf_counter() - t_m_wall

        # Also check any Discover cards (e.g. Avengers: Doomsday / Dune: Part Three) not yet playing today for Coming Soon
        active_ecs = {m.get("_event_code") for m in movies_by_group.values() if m.get("_event_code")}
        extra_coming_candidates: list[dict[str, Any]] = []
        for ec, dm in discover_meta.items():
            if ec in active_ecs or not dm.get("slug"):
                continue
            extra_coming_candidates.append(
                {
                    "movie_id": f"{dm['slug']}-{ec.lower()}",
                    "title": dm["title"],
                    "languages": dm.get("languages") or ["English"],
                    "genres": (dm.get("genres") or [])[:4],
                    "cbfc_rating": None,
                    "runtime_minutes": None,
                    "release_date": None,
                    "status": "coming_soon",
                    "review_rating": None,
                    "likes_text": dm.get("likes_text"),
                    "synopsis": None,
                    "poster_url": dm.get("poster_url"),
                    "tmdb_id": None,
                    "cast_crew": [],
                    "_event_code": ec,
                    "_slug": dm["slug"],
                }
            )
        if extra_coming_candidates:
            t_ec_wall = time.perf_counter()
            await asyncio.gather(*(_fetch_movie_meta(m) for m in extra_coming_candidates))
            prof["bms_wall_extra_coming"] = time.perf_counter() - t_ec_wall

    # Build final cleaned movie list + status normalization
    movies_list: list[dict[str, Any]] = []
    seen_movie_ids: set[str] = set()
    for m_entry in movies_by_group.values():
        m_entry.pop("_event_code", None)
        m_entry.pop("_slug", None)
        if not m_entry["languages"]:
            m_entry["languages"] = ["Malayalam"]
        m_entry["status"] = _normalize_movie_status(
            m_entry.get("release_date"), target_date, title=m_entry.get("title")
        )
        seen_movie_ids.add(m_entry["movie_id"])
        movies_list.append(m_entry)

    # 5. Enrich Cast & Crew: 1st TMDB -> 2nd IMDb -> 3rd BMS fallback.
    if enrich_tmdb and movies_list:
        t0 = time.perf_counter()
        enrich_movies_with_tmdb(movies_list, api_key=os.getenv("TMDB_API_KEY"))
        prof["tmdb_enrich"] = time.perf_counter() - t0
        enrich_movies_with_imdb(movies_list, today_str=target_date)

    # 3rd-priority cast/crew fallback: BMS only when both TMDB and IMDb returned empty
    for m_entry in movies_list:
        bms_cc = m_entry.pop("_bms_cast_crew", None)
        if not m_entry.get("cast_crew") and bms_cc:
            m_entry["cast_crew"] = bms_cc

    # Merge upcoming Discover movies whose release_date > target_date (e.g. Avengers: Doomsday, Dune: Part Three)
    for ext in extra_coming_candidates:
        ext.pop("_bms_cast_crew", None)
        ext.pop("_event_code", None)
        ext.pop("_slug", None)
        rd = ext.get("release_date") or ""
        if rd > target_date and ext["movie_id"] not in seen_movie_ids:
            ext["status"] = "coming_soon"
            movies_list.append(ext)
            seen_movie_ids.add(ext["movie_id"])

    # 6. Include top 5 Kerala Coming Soon movies if requested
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

    theatres_list = sorted(theatres_by_code.values(), key=lambda t: t["name"])
    # 7. Populate local_logo_path from existing public/logos or downloaded BMS logos
    if download_logos and theatres_list:
        t0 = time.perf_counter()
        public_logos = Path(__file__).resolve().parent.parent.parent / "public" / "logos"
        local_logos = Path(__file__).resolve().parent.parent / "logos"
        logo_dir = public_logos if public_logos.exists() else local_logos
        # Preserve any already-downloaded {theatre_id}.png first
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
        f"[PROFILE BMS {scope.title()}] "
        + f"total={prof['total_wall']:.2f}s | "
        + f"seed={prof['bms_net_seed']:.2f}s ({req_counts['bms_seed']} reqs) | "
        + f"discover={prof['bms_net_discover']:.2f}s ({req_counts['bms_discover']} reqs) | "
        + f"venues_wall={prof['bms_wall_venues']:.2f}s ({req_counts['bms_venues']} reqs, sum_io={prof['bms_net_venues_sum']:.2f}s) | "
        + f"movies_wall={prof['bms_wall_movies']:.2f}s ({req_counts['bms_movies']} reqs, sum_io={prof['bms_net_movies_sum']:.2f}s) | "
        + f"extra_coming_wall={prof['bms_wall_extra_coming']:.2f}s | "
        + f"html_parse={prof['html_parse']:.2f}s | "
        + f"tmdb_enrich={prof['tmdb_enrich']:.2f}s | "
        + f"coming_soon={prof['coming_soon']:.2f}s | "
        + f"logos={prof['logos']:.2f}s"
    )

    cities_list = sorted(cities_map.values(), key=lambda c: c["city_name"])
    result = AdapterResult(
        source="bms",
        theatres=theatres_list,
        movies=movies_list,
        showtimes=showtimes,
        health=SourceHealthReport(
            source="bms",
            mode="live",
            healthy=True,
            records_collected=len(theatres_list) + len(movies_list) + len(showtimes),
        ),
    )
    return result, cities_list


def collect_ernakulam_bms_today(
    *,
    target_date: str | None = None,
    enrich_tmdb: bool = True,
    download_logos: bool = True,
    include_coming_soon: bool = True,
) -> tuple[AdapterResult, list[dict[str, Any]]]:
    """Run full Ernakulam district BMS-only scrape synchronously and return (AdapterResult, cities)."""
    date_iso = target_date or today_ist_str()
    return asyncio.run(
        _collect_bms_scope_async(
            target_date=date_iso,
            scope="ernakulam",
            enrich_tmdb=enrich_tmdb,
            download_logos=download_logos,
            include_coming_soon=include_coming_soon,
        )
    )


def collect_kerala_bms_today(
    *,
    target_date: str | None = None,
    enrich_tmdb: bool = True,
    download_logos: bool = True,
    include_coming_soon: bool = True,
) -> tuple[AdapterResult, list[dict[str, Any]]]:
    """Run full 14-district Kerala BMS-only scrape synchronously and return (AdapterResult, cities)."""
    date_iso = target_date or today_ist_str()
    return asyncio.run(
        _collect_bms_scope_async(
            target_date=date_iso,
            scope="kerala",
            enrich_tmdb=enrich_tmdb,
            download_logos=download_logos,
            include_coming_soon=include_coming_soon,
        )
    )
