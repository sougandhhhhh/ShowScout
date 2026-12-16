"""Safe BMS + District merge pipeline for ShowScout Kerala datasets."""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
import sys
from collections import Counter, defaultdict
from datetime import datetime
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any, Optional

from clean_showscout_data import LOCALITY_TOKENS, TECH_STRIP_PATTERNS
from engine.time_utils import today_ist_str
from imdb_enricher import enrich_movies_with_imdb
from seats_parsers import _normalize_movie_status, haversine_meters
from tmdb_enricher import _norm_title

# Verified Kerala coordinates for cities that previously had NULL lat/lng
CITY_COORD_BACKFILL: dict[str, tuple[float, float]] = {
    "ernakulam": (9.9816, 76.2999),
    "idukki": (9.8494, 76.9809),
    "munnar": (10.0889, 77.0595),
    "mukkam": (11.3216, 75.9953),
    "parappanangadi": (11.0528, 75.8548),
    "payyoli": (11.5194, 75.6214),
    "ponnani": (10.7677, 75.9259),
    "tanur": (10.9773, 75.8658),
    "wayanad": (11.6854, 76.1320),
}

# Sister halls, VIP vs Regular tiers, and distinct nearby screens that must NEVER merge
SISTER_VENUE_WHITELIST: set[frozenset[str]] = {
    frozenset({"SCKO", "SCKI"}),
    frozenset({"SCKO", "SETK"}),
    frozenset({"SCKI", "SETK"}),
    frozenset({"ASPD", "NATP"}),
    frozenset({"ASPD", "ATPK"}),
    frozenset({"NATP", "ATPK"}),
    frozenset({"PCPK", "PRDY"}),
    frozenset({"CCTA", "CNCT"}),
    frozenset({"TGSN", "SSVL"}),
    frozenset({"VRSA", "VARS"}),
    frozenset({"VSTG", "GTCK"}),
    frozenset({"SPTT", "SPMT"}),
    frozenset({"CPCK", "CPSK"}),
    frozenset({"KDCN", "1102478"}),
}

_CHAIN_NOISE_PATTERNS: list[str] = [
    r"\bdream\s*big\b",
    r"\bmagic\s*frames\b",
    r"\bnaxa\b",
    r"\b7\.1\b",
    r"\b5\.1\b",
    r"\bcinemas?\b",
    r"\btheatres?\b",
    r"\bmovies?\b",
    r"\bmultiplex\b",
    r"\bmall\b",
]

_ROAD_CLAUSE_RE = re.compile(
    r"(?:,\s*)?(?:[a-z0-9&'.]+\s*[-–/]\s*)*[a-z0-9&'.]+\s+(?:road|rd|highway|hwy|bypass|main\s+road|state\s+highway|national\s+highway)\b[^,]*",
    re.I,
)
_LANDMARK_CLAUSE_RE = re.compile(
    r"(?:,\s*)?\b(?:near|opp\.?|opposite|behind|beside|next\s+to|adjacent\s+to|in\s+front\s+of)\b[^,]*",
    re.I,
)
_KERALA_PIN_RE = re.compile(r"\b(6[789]\d{4})\b")

# Authoritative 6-digit Kerala PIN -> district overrides (border zones + exact pins)
EXACT_PIN_TO_DISTRICT: dict[str, str] = {
    "679563": "Thrissur",      # Kunnamkulam
    "680582": "Thrissur",      # Wadakkanchery
    "680590": "Thrissur",      # Wadakkanchery / Mullurkara
    "678683": "Palakkad",      # Vadakkencherry
    "679106": "Thrissur",      # Mayannur / Chelakkara
    "679101": "Palakkad",      # Ottapalam
    "679322": "Malappuram",    # Perinthalmanna
    "690518": "Kollam",        # Karunagappally
    "690583": "Kollam",        # Oachira
    "690502": "Alappuzha",     # Kayamkulam
    "690514": "Alappuzha",     # Haripad
    "671313": "Kasaragod",     # Cheruvathur
    "670307": "Kannur",        # Payyanur
    "673602": "Kozhikode",     # Mukkam
    "673631": "Kozhikode",     # Feroke / Cheruvannur
    "673638": "Malappuram",    # Kondotty
    "673579": "Wayanad",       # Pulpally
    "673592": "Wayanad",       # Sulthan Bathery
    "673121": "Wayanad",       # Kalpetta
    "673123": "Wayanad",       # Kalpetta / Madiyur
    "673645": "Wayanad",       # Mananthavady
    "670645": "Wayanad",       # Mananthavady (670xxx prefix overlaps Kannur)
    "686605": "Kottayam",      # Thalayolaparambu
    "686661": "Ernakulam",     # Muvattupuzha
    "686662": "Ernakulam",     # Koothattukulam
    "686664": "Ernakulam",     # Piravom
    "686666": "Ernakulam",     # Kothamangalam
    "686673": "Ernakulam",     # Muvattupuzha / Velloorkunnam
    "680018": "Ernakulam",     # BMS typo for 682018 (Sarita/Savita/Sangeeta Ernakulam)
    "689695": "Kollam",        # Pathanapuram
    "689121": "Alappuzha",     # Chengannur
}

PIN_RANGE_TO_DISTRICT: list[tuple[int, int, str]] = [
    (679575, 679591, "Malappuram"),  # Edappal, Ponnani, Biyyam, Changaramkulam
    (679321, 679333, "Malappuram"),  # Angadipuram, Perinthalmanna, Melattur, Pookkottumpadam
    (679350, 679357, "Malappuram"),  # Wandoor / Nilambur east Malappuram belt
    (673121, 673123, "Wayanad"),     # Kalpetta belt
    (673575, 673598, "Wayanad"),     # Sulthan Bathery / Pulpally / Vythiri belt
]

PIN3_TO_DISTRICT: dict[str, str] = {
    "695": "Thiruvananthapuram",
    "691": "Kollam",
    "690": "Alappuzha",
    "689": "Pathanamthitta",
    "688": "Alappuzha",
    "686": "Kottayam",
    "685": "Idukki",
    "683": "Ernakulam",
    "682": "Ernakulam",
    "680": "Thrissur",
    "679": "Palakkad",
    "678": "Palakkad",
    "676": "Malappuram",
    "673": "Kozhikode",
    "671": "Kasaragod",
    "670": "Kannur",
}

# Border-town locality alias map constrained to (district, alias_token) -> target city_slug
BORDER_TOWN_ALIASES: dict[tuple[str, str], str] = {
    # Alappuzha
    ("Alappuzha", "kattanam"): "kayamkulam",
    ("Alappuzha", "eramalloor"): "cherthala",
    ("Alappuzha", "eramallur"): "cherthala",
    ("Alappuzha", "ezhupunna"): "cherthala",
    # Malappuram
    ("Malappuram", "changaramkulam"): "ponnani",
    ("Malappuram", "edappal"): "ponnani",
    ("Malappuram", "edapal"): "ponnani",
    ("Malappuram", "biyyam"): "ponnani",
    ("Malappuram", "ponnani"): "ponnani",
    ("Malappuram", "pandikkad"): "manjeri",
    ("Malappuram", "melattur"): "perinthalmanna",
    ("Malappuram", "angadipuram"): "perinthalmanna",
    ("Malappuram", "perinthalmanna"): "perinthalmanna",
    ("Malappuram", "parappanangadi"): "parappanangadi",
    ("Malappuram", "chemmad"): "parappanangadi",
    ("Malappuram", "valanchery"): "valanchery",
    ("Malappuram", "valancherry"): "valanchery",
    ("Malappuram", "tirur"): "tirur",
    ("Malappuram", "tanur"): "tanur",
    ("Malappuram", "pookkottumpadam"): "nilambur",
    ("Malappuram", "nilambur"): "nilambur",
    ("Malappuram", "kondotty"): "kondotty",
    ("Malappuram", "kodur"): "kottakkal",
    # Palakkad
    ("Palakkad", "vadakkencherry"): "ottapalam",
    ("Palakkad", "vadakkenchery"): "ottapalam",
    ("Palakkad", "vadakkanchery"): "ottapalam",
    ("Palakkad", "alathur"): "palakkad",
    ("Palakkad", "nenmara"): "palakkad",
    ("Palakkad", "kollengode"): "palakkad",
    ("Palakkad", "kozhinjampara"): "palakkad",
    ("Palakkad", "kottayi"): "palakkad",
    ("Palakkad", "kalladikode"): "mannarkkad",
    # Thrissur
    ("Thrissur", "wadakkanchery"): "thrissur",
    ("Thrissur", "wadakkancherry"): "thrissur",
    ("Thrissur", "mayannur"): "thrissur",
    ("Thrissur", "chelakkara"): "thrissur",
    ("Thrissur", "amballur"): "thrissur",
    ("Thrissur", "pudukkad"): "thrissur",
    ("Thrissur", "thriprayar"): "thrissur",
    ("Thrissur", "vadanappally"): "thrissur",
    ("Thrissur", "kanjany"): "thrissur",
    ("Thrissur", "choondal"): "kunnamkulam",
    ("Thrissur", "perumpilavu"): "kunnamkulam",
    ("Thrissur", "kecheri"): "kunnamkulam",
    ("Thrissur", "kechery"): "kunnamkulam",
    ("Thrissur", "mala"): "chalakudy",
    ("Thrissur", "ashtamichira"): "chalakudy",
    ("Thrissur", "kodakara"): "chalakudy",
    ("Thrissur", "chalakudy"): "chalakudy",
    # Kozhikode
    ("Kozhikode", "feroke"): "feroke",
    ("Kozhikode", "cheruvannur"): "kozhikode",
    ("Kozhikode", "kadalundi"): "kozhikode",
    ("Kozhikode", "mukkam"): "mukkam",
    ("Kozhikode", "agastiamuzhi"): "mukkam",
    ("Kozhikode", "kakkattil"): "perambra",
    ("Kozhikode", "thottilpalam"): "perambra",
    ("Kozhikode", "kallachi"): "vadakara",
    ("Kozhikode", "nadapuram"): "vadakara",
    ("Kozhikode", "edacheri"): "vadakara",
    # Kollam
    ("Kollam", "karunagapally"): "kollam",
    ("Kollam", "karunagappally"): "kollam",
    ("Kollam", "oachira"): "kollam",
    ("Kollam", "kottiyam"): "kollam",
    ("Kollam", "parippally"): "kollam",
    ("Kollam", "oyoor"): "kottarakkara",
    ("Kollam", "kadakkal"): "punalur",
    ("Kollam", "nallila"): "kollam",
    ("Kollam", "anchal"): "punalur",
    ("Kollam", "pathanapuram"): "punalur",
    # Kasaragod
    ("Kasaragod", "cheruvathur"): "kanhangad",
    ("Kasaragod", "parappa"): "kanhangad",
    ("Kasaragod", "mulleria"): "kasaragod",
    ("Kasaragod", "karmamthody"): "kasaragod",
    # Kottayam
    ("Kottayam", "thalayolaparambu"): "kottayam",
    ("Kottayam", "kuravilangad"): "ettumanoor",
    ("Kottayam", "kumarakom"): "kottayam",
    ("Kottayam", "karukachal"): "changanassery",
    ("Kottayam", "pallickathodu"): "kottayam",
    ("Kottayam", "ponkunnam"): "erattupetta",
    ("Kottayam", "mundakayam"): "erattupetta",
    # Ernakulam
    ("Ernakulam", "kalady"): "angamaly",
    ("Ernakulam", "manjapra"): "angamaly",
    ("Ernakulam", "kurumassery"): "angamaly",
    ("Ernakulam", "mookkannoor"): "angamaly",
    ("Ernakulam", "varapuzha"): "north-paravur",
    ("Ernakulam", "narakkal"): "north-paravur",
    ("Ernakulam", "cherai"): "north-paravur",
    ("Ernakulam", "kakkanad"): "kochi",
    ("Ernakulam", "tripunithura"): "kochi",
    ("Ernakulam", "thripunithura"): "kochi",
    ("Ernakulam", "edappally"): "kochi",
    ("Ernakulam", "pattimattom"): "perumbavoor",
    ("Ernakulam", "arakkunnam"): "piravom",
    # Kannur
    ("Kannur", "kuthuparamba"): "thalassery",
    ("Kannur", "chakkarakkal"): "kannur",
    ("Kannur", "peravoor"): "iritty",
    ("Kannur", "kanichar"): "iritty",
    ("Kannur", "ulikkal"): "iritty",
    ("Kannur", "alakode"): "taliparamba",
    # Wayanad
    ("Wayanad", "pulpally"): "sulthan-bathery",
    ("Wayanad", "madiyur"): "kalpetta",
    ("Wayanad", "kalpetta"): "kalpetta",
    ("Wayanad", "mananthavady"): "mananthavady",
    # Idukki
    ("Idukki", "adimali"): "munnar",
    ("Idukki", "marayur"): "munnar",
    ("Idukki", "nedumkandam"): "kattappana",
    ("Idukki", "kumily"): "kattappana",
    ("Idukki", "rajakumari"): "kattappana",
}


def strip_road_and_landmark_clauses(text: str) -> str:
    """Strip road/highway/bypass/near/opp clauses so road names don't hijack locality matching."""
    s = _ROAD_CLAUSE_RE.sub(" ", text or "")
    s = _LANDMARK_CLAUSE_RE.sub(" ", s)
    s = re.sub(r"\s*,\s*,+", ", ", s)
    return re.sub(r"\s+", " ", s).strip(" ,:-")


def resolve_district_from_pin(pin: str | None) -> Optional[str]:
    if not pin or len(pin) != 6 or not pin.isdigit():
        return None
    if pin in EXACT_PIN_TO_DISTRICT:
        return EXACT_PIN_TO_DISTRICT[pin]
    p_int = int(pin)
    for lo, hi, dist in PIN_RANGE_TO_DISTRICT:
        if lo <= p_int <= hi:
            return dist
    return PIN3_TO_DISTRICT.get(pin[:3])

_VIP_TIER_RE = re.compile(r"\b(?:vip|luxe|gold|insignia|imax|4dx|director'?s?\s*cut|onyx|ice)\b", re.I)


def clean_venue_display_name(name: str) -> str:
    """Strip trailing/orphaned separators like ', | |' from venue names."""
    s = re.sub(r"[\s,|/\-]+$", "", (name or "").strip())
    s = re.sub(r"\s*\|\s*\|+", "", s)
    return re.sub(r"\s+", " ", s).strip(" ,|:-")


def normalize_venue_for_dedupe(name: str) -> str:
    """Normalize venue name by stripping chain/tech/locality noise for cross-source matching."""
    s = re.sub(r"\([^)]*\)", " ", name or "")
    for pat in TECH_STRIP_PATTERNS + _CHAIN_NOISE_PATTERNS:
        s = re.sub(pat, " ", s, flags=re.I)
    s = re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()
    tokens = [t for t in s.split() if t and t not in LOCALITY_TOKENS and t not in {"kerala", "india", "road", "rd", "main"}]
    return " ".join(tokens)


def venue_token_similarity(name_a: str, name_b: str) -> float:
    na = normalize_venue_for_dedupe(name_a)
    nb = normalize_venue_for_dedupe(name_b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    if na in nb or nb in na:
        shorter, longer = (na, nb) if len(na) <= len(nb) else (nb, na)
        if len(shorter) >= 4:
            return 0.92
    ta, tb = set(na.split()), set(nb.split())
    jacc = len(ta & tb) / max(1, len(ta | tb))
    seq = SequenceMatcher(None, na, nb).ratio()
    return max(jacc, seq)


def extract_numeric_sid(booking_url: str | None) -> Optional[str]:
    """Extract numeric session ID from BMS or District booking URL."""
    u = (booking_url or "").strip()
    if not u:
        return None
    # BMS: /seat-layout/{ET_CODE}/{VC}/{SID}/{YYYYMMDD}
    m_bms = re.search(r"/seat-layout/[^/]+/[^/]+/(\d+)/\d{8}", u)
    if m_bms:
        return m_bms.group(1)
    # District: ?...&sid=14802 or sid=35586__1797352200__1386__2421185
    m_dist = re.search(r"[?&]sid=([^&]+)", u)
    if m_dist:
        raw_sid = m_dist.group(1).strip()
        if raw_sid.isdigit():
            return raw_sid
        if "__" in raw_sid:
            tail = raw_sid.rsplit("__", 1)[-1].strip()
            if tail.isdigit():
                return tail
    return None


def _screen_tier(screen_name: str | None, screen_format: str | None, prices: dict[str, int] | None = None) -> str:
    blob = f"{screen_name or ''} {screen_format or ''}"
    m = _VIP_TIER_RE.search(blob)
    if m:
        tok = m.group(0).lower()
        if "vip" in tok or "luxe" in tok or "gold" in tok or "insignia" in tok:
            return "vip"
        return tok
    if prices:
        vals = [v for v in prices.values() if isinstance(v, (int, float)) and v > 0]
        if vals and max(vals) >= 350:
            return "vip_price"
    return "standard"


def _remap_cinepolis_119_122(
    bms_theatres: list[dict[str, Any]],
    dist_theatres: list[dict[str, Any]],
    dist_showtimes: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Fix Cinepolis Centre Square Mall: District 119 -> CPSK (VIP), District 122 -> CPCK (Regular)."""
    bms_ids = {t["theatre_id"] for t in bms_theatres}
    if "CPSK" not in bms_ids or "CPCK" not in bms_ids:
        return dist_theatres, dist_showtimes

    remapped_theatres: list[dict[str, Any]] = []
    for t in dist_theatres:
        copy_t = dict(t)
        did = str((copy_t.get("source_ids") or {}).get("district") or "")
        if did == "119":
            copy_t["theatre_id"] = "CPSK"
        elif did == "122":
            copy_t["theatre_id"] = "CPCK"
        remapped_theatres.append(copy_t)

    remapped_shows: list[dict[str, Any]] = []
    for s in dist_showtimes:
        copy_s = dict(s)
        burl = (copy_s.get("booking_urls") or {}).get("district") or ""
        if "cinemaid=119" in burl:
            copy_s["theatre_id"] = "CPSK"
        elif "cinemaid=122" in burl:
            copy_s["theatre_id"] = "CPCK"
        remapped_shows.append(copy_s)

    return remapped_theatres, remapped_shows


def _count_showtime_overlap(
    tid_a: str,
    tid_b: str,
    showtimes: list[dict[str, Any]],
) -> int:
    times_a = {(s["date"], s["show_time"]) for s in showtimes if s["theatre_id"] == tid_a}
    times_b = {(s["date"], s["show_time"]) for s in showtimes if s["theatre_id"] == tid_b}
    return len(times_a & times_b)


def safe_dedupe_cross_source_theatres(
    theatres: list[dict[str, Any]],
    showtimes: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """Merge confirmed cross-source BMS <-> District theatre duplicates with an audit table."""
    # First merge exact shared theatre_id records (already mapped cross-source)
    by_tid: dict[str, dict[str, Any]] = {}
    for t in theatres:
        tid = t["theatre_id"]
        if tid not in by_tid:
            ct = dict(t)
            ct["name"] = clean_venue_display_name(ct.get("name") or "")
            ct["raw_names"] = list(t.get("raw_names") or [])
            ct["amenities"] = list(t.get("amenities") or [])
            ct["source_ids"] = dict(t.get("source_ids") or {})
            by_tid[tid] = ct
        else:
            tgt = by_tid[tid]
            tgt["source_ids"].update(t.get("source_ids") or {})
            for rn in t.get("raw_names") or []:
                if rn not in tgt["raw_names"]:
                    tgt["raw_names"].append(rn)
            for am in t.get("amenities") or []:
                if am not in tgt["amenities"]:
                    tgt["amenities"].append(am)
            if not tgt.get("logo_url") and t.get("logo_url"):
                tgt["logo_url"] = t["logo_url"]
            if not tgt.get("local_logo_path") and t.get("local_logo_path"):
                tgt["local_logo_path"] = t["local_logo_path"]
            tgt["screen_count"] = max(int(tgt.get("screen_count") or 1), int(t.get("screen_count") or 1))

    items = list(by_tid.values())
    bms_only = [t for t in items if set((t.get("source_ids") or {}).keys()) == {"bms"}]
    dist_only = [t for t in items if set((t.get("source_ids") or {}).keys()) == {"district"}]

    audit_rows: list[dict[str, Any]] = []
    # Match each BMS-only with closest valid District-only within 250m
    candidates: list[tuple[float, float, dict[str, Any], dict[str, Any]]] = []
    for tb in bms_only:
        lat1, lng1 = tb.get("latitude"), tb.get("longitude")
        if lat1 is None or lng1 is None:
            continue
        for td in dist_only:
            lat2, lng2 = td.get("latitude"), td.get("longitude")
            if lat2 is None or lng2 is None:
                continue
            dist_m = haversine_meters(lat1, lng1, lat2, lng2)
            if dist_m > 250.0:
                continue
            pair_key = frozenset({tb["theatre_id"], td["theatre_id"]})
            sim = venue_token_similarity(tb["name"], td["name"])
            if pair_key in SISTER_VENUE_WHITELIST:
                audit_rows.append(
                    {
                        "source_a": tb["theatre_id"],
                        "source_b": td["theatre_id"],
                        "distance_m": round(dist_m, 1),
                        "norm_a": normalize_venue_for_dedupe(tb["name"]),
                        "norm_b": normalize_venue_for_dedupe(td["name"]),
                        "showtime_overlap": _count_showtime_overlap(tb["theatre_id"], td["theatre_id"], showtimes),
                        "decision": "SKIPPED_SEPARATE_VENUE (whitelisted)",
                    }
                )
                continue
            if sim >= 0.70:
                candidates.append((-sim, dist_m, tb, td))

    candidates.sort(key=lambda x: (x[0], x[1]))
    used_bms: set[str] = set()
    used_dist: set[str] = set()
    repoint_map: dict[str, str] = {}
    show_counts = Counter(s["theatre_id"] for s in showtimes)

    for neg_sim, dist_m, tb, td in candidates:
        bid, did = tb["theatre_id"], td["theatre_id"]
        if bid in used_bms or did in used_dist:
            continue
        used_bms.add(bid)
        used_dist.add(did)
        overlap = _count_showtime_overlap(bid, did, showtimes)
        repoint_map[did] = bid

        # Migrate all metadata non-destructively into BMS canonical record
        tb["source_ids"].update(td.get("source_ids") or {})
        for rn in td.get("raw_names") or [td["name"]]:
            if rn not in tb["raw_names"]:
                tb["raw_names"].append(rn)
        if td["name"] not in tb["raw_names"]:
            tb["raw_names"].append(td["name"])
        tb["amenities"] = sorted(set(tb.get("amenities") or []) | set(td.get("amenities") or []))
        if not tb.get("local_logo_path") and td.get("local_logo_path"):
            tb["local_logo_path"] = td["local_logo_path"]
        if not tb.get("logo_url") and td.get("logo_url"):
            tb["logo_url"] = td["logo_url"]
        tb["screen_count"] = max(int(tb.get("screen_count") or 1), int(td.get("screen_count") or 1))

        audit_rows.append(
            {
                "source_a": bid,
                "source_b": did,
                "distance_m": round(dist_m, 1),
                "norm_a": normalize_venue_for_dedupe(tb["name"]),
                "norm_b": normalize_venue_for_dedupe(td["name"]),
                "showtime_overlap": overlap,
                "decision": "MERGED",
                "shows_repointed": show_counts.get(did, 0),
            }
        )

    dropped_ids = set(repoint_map.keys())
    final_theatres = [t for t in items if t["theatre_id"] not in dropped_ids]
    for s in showtimes:
        if s["theatre_id"] in repoint_map:
            s["theatre_id"] = repoint_map[s["theatre_id"]]

    return final_theatres, showtimes, audit_rows


def _load_verified_coords() -> dict[str, dict[str, Any]]:
    path = Path(__file__).resolve().parent / "verified_theatre_coords.json"
    if not path.exists():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        return raw.get("theatres") or {}
    except Exception:
        return {}


def apply_verified_theatre_coords(theatres: list[dict[str, Any]]) -> list[tuple[str, str, float | None, float | None, float, float, str]]:
    """Apply verified physical cinema coordinates from verified_theatre_coords.json."""
    verified_coords = _load_verified_coords()
    coord_updates: list[tuple[str, str, float | None, float | None, float, float, str]] = []
    for t in theatres:
        tid = t.get("theatre_id") or ""
        if tid in verified_coords:
            vc = verified_coords[tid]
            vlat = float(vc["latitude"])
            vlng = float(vc["longitude"])
            olat, olng = t.get("latitude"), t.get("longitude")
            if olat is None or olng is None or haversine_meters(float(olat), float(olng), vlat, vlng) > 2.0:
                coord_updates.append((tid, t.get("name") or "", olat, olng, vlat, vlng, vc.get("source") or "verified"))
                t["latitude"] = vlat
                t["longitude"] = vlng
    if coord_updates:
        print(f"\n[VERIFIED COORDINATE UPDATES] ({len(coord_updates)} theatres updated):")
        for tid, tname, olat, olng, vlat, vlng, src in coord_updates:
            print(f"  {tid:8s} | {tname[:38]:38s} | ({olat}, {olng}) -> ({vlat}, {vlng}) [{src}]")
    return coord_updates


def fix_cities_and_physical_locations(
    cities: list[dict[str, Any]],
    theatres: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Backfill missing city coords, apply verified OSM theatre coords, normalize city names, and run 4-step resolution."""
    apply_verified_theatre_coords(theatres)

    cities_by_slug: dict[str, dict[str, Any]] = {}
    for c in cities:
        cc = dict(c)
        slug = cc["city_slug"]
        if cc.get("city_name", "").isupper():
            cc["city_name"] = cc["city_name"].title()
        if (cc.get("latitude") is None or cc.get("longitude") is None) and slug in CITY_COORD_BACKFILL:
            cc["latitude"], cc["longitude"] = CITY_COORD_BACKFILL[slug]
        cities_by_slug[slug] = cc

    geo_cities = [c for c in cities_by_slug.values() if c.get("latitude") is not None and c.get("longitude") is not None]
    all_districts = sorted({c["district"] for c in cities_by_slug.values() if c.get("district")})

    changed_venues: list[tuple[str, str, str, str, str, str]] = []
    for t in theatres:
        t["name"] = clean_venue_display_name(t.get("name") or "")
        old_slug = t.get("primary_city_slug") or ""
        old_dist = (cities_by_slug.get(old_slug) or {}).get("district") or ""

        raw_addr = t.get("address") or ""
        # Step 1: Strip road/highway/landmark clauses before text matching
        clean_locality_text = strip_road_and_landmark_clauses(f"{t['name']}, {raw_addr}")
        clean_low = clean_locality_text.lower()

        # Step 2: Determine authoritative Kerala district (PIN -> explicit district -> coords)
        pin_m = _KERALA_PIN_RE.search(raw_addr)
        resolved_district = resolve_district_from_pin(pin_m.group(1) if pin_m else None)

        if not resolved_district:
            for dname in all_districts:
                if re.search(rf"\b{re.escape(dname.lower())}\b", clean_low):
                    resolved_district = dname
                    break
            if not resolved_district and re.search(r"\btrivandrum\b", clean_low):
                resolved_district = "Thiruvananthapuram"

        lat, lng = t.get("latitude"), t.get("longitude")
        if not resolved_district and lat is not None and lng is not None and geo_cities:
            nearest_any = min(
                geo_cities,
                key=lambda c: haversine_meters(lat, lng, c["latitude"], c["longitude"]),
            )
            resolved_district = nearest_any["district"]

        # Step 3: Collect candidate cities + border-town aliases within resolved_district and pick closest
        district_cities = [c for c in cities_by_slug.values() if c.get("district") == resolved_district] if resolved_district else list(cities_by_slug.values())
        candidate_slugs: list[str] = []

        # 3a. Exact city names in clean_locality_text
        for c in sorted(district_cities, key=lambda x: len(x["city_name"]), reverse=True):
            cname_low = c["city_name"].lower()
            if re.search(rf"\b{re.escape(cname_low)}\b", clean_low):
                if c["city_slug"] not in candidate_slugs:
                    candidate_slugs.append(c["city_slug"])

        # 3b. Statewide border-town aliases constrained to resolved_district
        if resolved_district:
            for (dist_key, alias_tok), target_slug in sorted(
                BORDER_TOWN_ALIASES.items(),
                key=lambda kv: len(kv[0][1]),
                reverse=True,
            ):
                if dist_key != resolved_district or target_slug not in cities_by_slug:
                    continue
                if re.search(rf"\b{re.escape(alias_tok)}\b", clean_low):
                    if target_slug not in candidate_slugs:
                        candidate_slugs.append(target_slug)

        # 3c. Explicit PIN -> city overrides for border towns where district HQ appears in address
        if pin_m and pin_m.group(1) == "686664" and "piravom" in cities_by_slug:
            if "piravom" not in candidate_slugs:
                candidate_slugs.append("piravom")

        matched_slug: Optional[str] = None
        if candidate_slugs:
            if lat is not None and lng is not None:
                geo_cands = [
                    cities_by_slug[s]
                    for s in candidate_slugs
                    if cities_by_slug[s].get("latitude") is not None and cities_by_slug[s].get("longitude") is not None
                ]
                if geo_cands:
                    matched_slug = min(
                        geo_cands,
                        key=lambda c: haversine_meters(lat, lng, c["latitude"], c["longitude"]),
                    )["city_slug"]
            if not matched_slug:
                non_hq = [s for s in candidate_slugs if s != (resolved_district or "").lower()]
                matched_slug = non_hq[0] if non_hq else candidate_slugs[0]

        # Step 4: Nearest in-district city fallback by Haversine distance
        if not matched_slug and lat is not None and lng is not None:
            geo_in_dist = [c for c in district_cities if c.get("latitude") is not None and c.get("longitude") is not None]
            pool = geo_in_dist or geo_cities
            if pool:
                nearest_in_dist = min(
                    pool,
                    key=lambda c: haversine_meters(lat, lng, c["latitude"], c["longitude"]),
                )
                matched_slug = nearest_in_dist["city_slug"]

        if matched_slug and matched_slug in cities_by_slug:
            t["primary_city_slug"] = matched_slug

        new_slug = t.get("primary_city_slug") or ""
        new_dist = (cities_by_slug.get(new_slug) or {}).get("district") or ""
        if new_slug != old_slug or new_dist != old_dist:
            changed_venues.append((t["theatre_id"], t["name"], old_slug, old_dist, new_slug, new_dist))

    if changed_venues:
        print(f"\n[PHYSICAL LOCATION UPDATES] ({len(changed_venues)} theatres updated):")
        for tid, tname, os_, od, ns, nd in changed_venues:
            print(f"  {tid:8s} | {tname[:38]:38s} | {os_} ({od}) -> {ns} ({nd})")

    public_logos = Path(__file__).resolve().parent.parent / "public" / "logos"
    for t in theatres:
        tid = t.get("theatre_id") or ""
        if not t.get("local_logo_path") and tid:
            for ext in ("png", "jpg", "webp"):
                if (public_logos / f"{tid}.{ext}").exists():
                    t["local_logo_path"] = f"logos/{tid}.{ext}"
                    break

    return sorted(cities_by_slug.values(), key=lambda x: x["city_name"])


def safe_dedupe_movies(
    movies: list[dict[str, Any]],
    showtimes: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Deduplicate movies safely and promote coming_soon movies that have active showtimes."""
    merged: list[dict[str, Any]] = []
    relink: dict[str, str] = {}
    by_tmdb: dict[int, dict[str, Any]] = {}

    def _prefix_token(title: str) -> str:
        head = re.split(r"\s*[-:]\s*", title or "", maxsplit=1)[0]
        return _norm_title(head)

    ref_today = today_ist_str()
    for m in movies:
        tid = m.get("tmdb_id")
        target: Optional[dict[str, Any]] = by_tmdb.get(int(tid)) if tid is not None else None
        m_title = m.get("title") or ""

        if target is None:
            m_norm = _norm_title(m_title)
            m_pref = _prefix_token(m_title)
            m_langs = {l.lower() for l in (m.get("languages") or [])}
            m_rt = m.get("runtime_minutes")
            for cand in merged:
                c_title = cand.get("title") or ""
                c_norm = _norm_title(c_title)
                c_pref = _prefix_token(c_title)
                title_ok = (m_norm and m_norm == c_norm) or (
                    m_pref and c_pref and m_pref == c_pref and (m_norm == m_pref or c_norm == c_pref)
                )
                if not title_ok:
                    continue
                c_langs = {l.lower() for l in (cand.get("languages") or [])}
                if m_langs and c_langs and not (m_langs & c_langs):
                    continue
                c_rt = cand.get("runtime_minutes")
                if m_rt is not None and c_rt is not None and abs(int(m_rt) - int(c_rt)) > 5:
                    continue
                target = cand
                break

        if target is None:
            cm = dict(m)
            cm["languages"] = list(m.get("languages") or [])
            cm["genres"] = list(m.get("genres") or [])
            if cm.get("status") != "coming_soon":
                norm_status = _normalize_movie_status(
                    cm.get("release_date"), ref_today, title=cm.get("title")
                )
                if norm_status == "re_release" or cm.get("status") == "re_release":
                    cm["status"] = "re_release"
            merged.append(cm)
            if tid is not None:
                by_tmdb[int(tid)] = cm
            relink[m["movie_id"]] = cm["movie_id"]
        else:
            relink[m["movie_id"]] = target["movie_id"]
            if target.get("status") != "coming_soon":
                if (
                    m.get("status") == "re_release"
                    or _normalize_movie_status(None, ref_today, title=m_title) == "re_release"
                    or _normalize_movie_status(None, ref_today, title=(target.get("title") or "")) == "re_release"
                    or _normalize_movie_status(
                        target.get("release_date"), ref_today, title=(target.get("title") or "")
                    ) == "re_release"
                ):
                    target["status"] = "re_release"
            for lg in m.get("languages") or []:
                if lg not in target["languages"]:
                    target["languages"].append(lg)
            for gn in m.get("genres") or []:
                if gn not in target["genres"]:
                    target["genres"].append(gn)
            for fld in ("cbfc_rating", "runtime_minutes", "release_date", "review_rating", "likes_text", "synopsis", "poster_url", "tmdb_id"):
                if not target.get(fld) and m.get(fld):
                    target[fld] = m[fld]
            # Priority: 1. TMDB -> 2. IMDb -> 3. BMS -> 4. District (if empty or BMS has no photos)
            t_cc = target.get("cast_crew") or []
            m_cc = m.get("cast_crew") or []
            if not t_cc and m_cc:
                target["cast_crew"] = m_cc
            elif t_cc and m_cc:
                m_photos = {
                    re.sub(r"\s+", " ", str(c.get("name") or "").strip().lower()): c.get("profile_url")
                    for c in m_cc
                    if c.get("name") and c.get("profile_url")
                }
                if m_photos:
                    updated_cc = []
                    for c in t_cc:
                        c_copy = dict(c)
                        if not c_copy.get("profile_url"):
                            key = re.sub(r"\s+", " ", str(c_copy.get("name") or "").strip().lower())
                            if key in m_photos:
                                c_copy["profile_url"] = m_photos[key]
                        updated_cc.append(c_copy)
                    if not any(c.get("profile_url") for c in updated_cc):
                        target["cast_crew"] = m_cc
                    else:
                        target["cast_crew"] = updated_cc

    for s in showtimes:
        s["movie_id"] = relink.get(s["movie_id"], s["movie_id"])

    active_mids = {s["movie_id"] for s in showtimes}
    for m in merged:
        if m.get("status") == "coming_soon" and m["movie_id"] in active_mids:
            m["status"] = "now_showing"

    return merged, showtimes


def merge_showtimes_strict(
    showtimes: list[dict[str, Any]],
    tolerance_seconds: int = 300,
) -> tuple[list[dict[str, Any]], int]:
    """Merge BMS + District showtimes without colliding distinct VIP/Luxe vs standard tiers."""
    buckets: dict[tuple[str, str, str], list[dict[str, Any]]] = defaultdict(list)
    for s in showtimes:
        buckets[(s["theatre_id"], s["movie_id"], s["date"])].append(s)

    merged_out: list[dict[str, Any]] = []
    merged_count = 0

    for (tid, _, _), items in buckets.items():
        # Detect if this theatre uses shared numeric SIDs across BMS & District
        bms_sids_t = {
            extract_numeric_sid((x.get("booking_urls") or {}).get("bms"))
            for x in items
            if (x.get("booking_urls") or {}).get("bms")
        } - {None}
        dist_sids_t = {
            extract_numeric_sid((x.get("booking_urls") or {}).get("district"))
            for x in items
            if (x.get("booking_urls") or {}).get("district")
        } - {None}
        shared_sid_venue = bool(bms_sids_t & dist_sids_t)

        items.sort(key=lambda x: x["start_at"])
        clusters: list[list[dict[str, Any]]] = []

        for item in items:
            item_srcs = set((item.get("booking_urls") or {}).keys()) | set((item.get("status") or {}).keys())
            item_sids = {extract_numeric_sid(u) for u in (item.get("booking_urls") or {}).values()} - {None}
            item_tier = _screen_tier(item.get("screen_name"), item.get("screen_format"), item.get("prices"))
            item_price = item.get("price_min")
            item_lang = (item.get("language") or "").strip().lower()
            item_fmt = (item.get("screen_format") or "").strip().lower()

            try:
                dt = datetime.fromisoformat(item["start_at"])
            except Exception:
                clusters.append([item])
                continue

            placed = False
            for cl in clusters:
                rep = cl[0]
                rep_srcs = set((rep.get("booking_urls") or {}).keys()) | set((rep.get("status") or {}).keys())
                if item_srcs & rep_srcs:
                    continue

                rep_sids = {extract_numeric_sid(u) for u in (rep.get("booking_urls") or {}).values()} - {None}
                # Priority 1: Exact numeric session ID match
                if item_sids and rep_sids and (item_sids & rep_sids):
                    cl.append(item)
                    merged_count += 1
                    placed = True
                    break

                # If this venue uses shared numeric SIDs and both shows have different SIDs, never collide them
                if shared_sid_venue and item_sids and rep_sids:
                    continue

                # If both have different numeric SIDs AND large price diff (> ₹50), never merge
                rep_price = rep.get("price_min")
                if item_price is not None and rep_price is not None:
                    diff_p = abs(int(item_price) - int(rep_price))
                    max_p = max(int(item_price), int(rep_price), 1)
                    if diff_p > 50 and (diff_p / max_p) > 0.25:
                        continue
                    if diff_p > 50:
                        continue

                rep_tier = _screen_tier(rep.get("screen_name"), rep.get("screen_format"), rep.get("prices"))
                if item_tier != rep_tier:
                    continue

                rep_lang = (rep.get("language") or "").strip().lower()
                rep_fmt = (rep.get("screen_format") or "").strip().lower()
                if item_lang != rep_lang or item_fmt != rep_fmt:
                    continue

                try:
                    rep_dt = datetime.fromisoformat(rep["start_at"])
                except Exception:
                    continue
                if abs((dt - rep_dt).total_seconds()) <= tolerance_seconds:
                    cl.append(item)
                    merged_count += 1
                    placed = True
                    break

            if not placed:
                clusters.append([item])

        # Track show_id collisions within same bucket so distinct tiers never overwrite
        used_sids_in_bucket: set[str] = set()
        for cl in clusters:
            if len(cl) == 1:
                base = dict(cl[0])
            else:
                bms_items = [x for x in cl if "bms" in (x.get("booking_urls") or {}) or "bms" in (x.get("status") or {})]
                base = dict(bms_items[0] if bms_items else cl[0])
                prices: dict[str, int] = {}
                status: dict[str, str] = {}
                booking_urls: dict[str, str] = {}
                tags: list[str] = []
                p_mins: list[int] = []
                p_maxs: list[int] = []
                for x in cl:
                    prices.update(x.get("prices") or {})
                    status.update(x.get("status") or {})
                    booking_urls.update(x.get("booking_urls") or {})
                    if x.get("price_min") is not None:
                        p_mins.append(int(x["price_min"]))
                    if x.get("price_max") is not None:
                        p_maxs.append(int(x["price_max"]))
                    for tg in x.get("audio_projection_tags") or []:
                        if tg not in tags:
                            tags.append(tg)
                base["prices"] = prices
                base["price_min"] = min(p_mins) if p_mins else (min(prices.values()) if prices else None)
                base["price_max"] = max(p_maxs) if p_maxs else (max(prices.values()) if prices else None)
                base["status"] = status
                base["booking_urls"] = booking_urls
                base["audio_projection_tags"] = tags

            scr = base.get("screen_name") or ""
            sid_num = next(
                (extract_numeric_sid(u) for u in (base.get("booking_urls") or {}).values() if extract_numeric_sid(u)),
                "",
            )
            sid_input = f"{base['theatre_id']}|{base['movie_id']}|{base['date']}|{base['show_time']}|{scr}"
            cand_id = hashlib.sha1(sid_input.encode("utf-8")).hexdigest()
            if cand_id in used_sids_in_bucket:
                cand_id = hashlib.sha1(f"{sid_input}|{sid_num}|{base.get('price_min')}".encode("utf-8")).hexdigest()
            used_sids_in_bucket.add(cand_id)
            base["show_id"] = cand_id
            merged_out.append(base)

    return merged_out, merged_count


def export_to_sqlite_and_sql(payload: dict[str, Any], db_path: Path, sql_path: Path) -> None:
    if db_path.exists():
        db_path.unlink()
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.executescript(
        """
PRAGMA foreign_keys = ON;
CREATE TABLE site_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE cities (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, name_ml TEXT, district TEXT NOT NULL, latitude REAL, longitude REAL);
CREATE TABLE theatres (id INTEGER PRIMARY KEY AUTOINCREMENT, external_id TEXT UNIQUE, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, name_ml TEXT, city_id INTEGER NOT NULL REFERENCES cities(id) ON DELETE CASCADE, address TEXT NOT NULL, address_ml TEXT, lat REAL, lng REAL, screens_count INTEGER NOT NULL DEFAULT 1, amenities TEXT NOT NULL DEFAULT '[]', logo_url TEXT, local_logo_path TEXT, source_ids TEXT, raw_names TEXT);
CREATE INDEX idx_theatres_city_id ON theatres(city_id);
CREATE TABLE movies (id INTEGER PRIMARY KEY AUTOINCREMENT, external_id TEXT UNIQUE, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, title_ml TEXT, tmdb_id INTEGER, poster_url TEXT, runtime_min INTEGER, certificate TEXT, status TEXT NOT NULL DEFAULT 'now_showing', release_date TEXT, languages TEXT NOT NULL DEFAULT '[]', genres TEXT NOT NULL DEFAULT '[]', rating TEXT, synopsis TEXT, cast_crew TEXT);
CREATE TABLE screens (id INTEGER PRIMARY KEY AUTOINCREMENT, theatre_id INTEGER NOT NULL REFERENCES theatres(id) ON DELETE CASCADE, name TEXT NOT NULL, formats TEXT NOT NULL DEFAULT '[]');
CREATE TABLE shows (id INTEGER PRIMARY KEY AUTOINCREMENT, show_hash TEXT UNIQUE, movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE, screen_id INTEGER NOT NULL REFERENCES screens(id) ON DELETE CASCADE, starts_at TEXT NOT NULL, start_ts INTEGER, language TEXT NOT NULL, format TEXT NOT NULL, price_min INTEGER, price_max INTEGER, prices TEXT, status TEXT, booking_urls TEXT, updated_at TEXT NOT NULL);
CREATE INDEX idx_shows_starts_at ON shows(starts_at);
CREATE INDEX idx_shows_start_ts ON shows(start_ts);
CREATE INDEX idx_shows_movie_id ON shows(movie_id);
CREATE TABLE booking_sources (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, base_url TEXT NOT NULL);
CREATE TABLE show_prices (id INTEGER PRIMARY KEY AUTOINCREMENT, show_id INTEGER NOT NULL REFERENCES shows(id) ON DELETE CASCADE, source_id INTEGER NOT NULL REFERENCES booking_sources(id) ON DELETE CASCADE, price_inr INTEGER NOT NULL, status TEXT DEFAULT 'available', booking_url TEXT NOT NULL, fetched_at TEXT NOT NULL);
CREATE INDEX idx_show_prices_show_id ON show_prices(show_id);
"""
    )

    def slugify(s: str) -> str:
        return re.sub(r"[^a-z0-9]+", "-", (s or "").lower()).strip("-") or "item"

    cur.execute(
        "INSERT INTO site_meta (key, value, updated_at) VALUES (?, ?, ?)",
        ("generated_at", payload["generated_at"], payload["generated_at"]),
    )
    cur.execute("INSERT INTO booking_sources (slug, name, base_url) VALUES (?, ?, ?)", ("bms", "BookMyShow", "https://in.bookmyshow.com"))
    bms_src_id = cur.lastrowid
    cur.execute("INSERT INTO booking_sources (slug, name, base_url) VALUES (?, ?, ?)", ("district", "District", "https://www.district.in"))
    dist_src_id = cur.lastrowid
    src_map = {"bms": bms_src_id, "district": dist_src_id}

    city_id_map: dict[str, int] = {}
    for c in payload["cities"]:
        cur.execute(
            "INSERT INTO cities (slug, name, district, latitude, longitude) VALUES (?, ?, ?, ?, ?)",
            (c["city_slug"], c["city_name"], c["district"], c.get("latitude"), c.get("longitude")),
        )
        city_id_map[c["city_slug"]] = cur.lastrowid

    theatre_id_map: dict[str, int] = {}
    used_tslugs: set[str] = set()
    for t in payload["theatres"]:
        tslug = f"{slugify(t['name'])}-{slugify(t['theatre_id'])}"
        while tslug in used_tslugs:
            tslug += "-x"
        used_tslugs.add(tslug)
        cur.execute(
            "INSERT INTO theatres (external_id, slug, name, city_id, address, lat, lng, screens_count, amenities, logo_url, local_logo_path, source_ids, raw_names) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                t["theatre_id"],
                tslug,
                t["name"],
                city_id_map[t["primary_city_slug"]],
                t.get("address") or "",
                t.get("latitude"),
                t.get("longitude"),
                t.get("screen_count") or 1,
                json.dumps(t.get("amenities") or [], ensure_ascii=False),
                t.get("logo_url"),
                t.get("local_logo_path"),
                json.dumps(t.get("source_ids") or {}, ensure_ascii=False),
                json.dumps(t.get("raw_names") or [], ensure_ascii=False),
            ),
        )
        theatre_id_map[t["theatre_id"]] = cur.lastrowid

    movie_id_map: dict[str, int] = {}
    used_mslugs: set[str] = set()
    for m in payload["movies"]:
        mslug = m["movie_id"]
        while mslug in used_mslugs:
            mslug += "-x"
        used_mslugs.add(mslug)
        cur.execute(
            "INSERT INTO movies (external_id, slug, title, tmdb_id, poster_url, runtime_min, certificate, status, release_date, languages, genres, rating, synopsis, cast_crew) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                m["movie_id"],
                mslug,
                m["title"],
                m.get("tmdb_id"),
                m.get("poster_url"),
                m.get("runtime_minutes"),
                m.get("cbfc_rating"),
                m.get("status") or "now_showing",
                m.get("release_date"),
                json.dumps(m.get("languages") or [], ensure_ascii=False),
                json.dumps(m.get("genres") or [], ensure_ascii=False),
                m.get("review_rating") or m.get("likes_text"),
                m.get("synopsis"),
                json.dumps(m.get("cast_crew") or [], ensure_ascii=False),
            ),
        )
        movie_id_map[m["movie_id"]] = cur.lastrowid

    screen_id_map: dict[tuple[int, str], int] = {}
    for s in payload["showtimes"]:
        tid = theatre_id_map[s["theatre_id"]]
        sname = s.get("screen_name") or "Screen 1"
        key = (tid, sname)
        if key not in screen_id_map:
            cur.execute(
                "INSERT INTO screens (theatre_id, name, formats) VALUES (?, ?, ?)",
                (tid, sname, json.dumps([s.get("screen_format") or "2D"])),
            )
            screen_id_map[key] = cur.lastrowid

    for s in payload["showtimes"]:
        tid = theatre_id_map[s["theatre_id"]]
        mid = movie_id_map[s["movie_id"]]
        scid = screen_id_map[(tid, s.get("screen_name") or "Screen 1")]
        start_ts = int(datetime.fromisoformat(s["start_at"]).timestamp())
        cur.execute(
            "INSERT INTO shows (show_hash, movie_id, screen_id, starts_at, start_ts, language, format, price_min, price_max, prices, status, booking_urls, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                s["show_id"],
                mid,
                scid,
                s["start_at"],
                start_ts,
                s["language"],
                s["screen_format"],
                s.get("price_min"),
                s.get("price_max"),
                json.dumps(s.get("prices") or {}, ensure_ascii=False),
                json.dumps(s.get("status") or {}, ensure_ascii=False),
                json.dumps(s.get("booking_urls") or {}, ensure_ascii=False),
                s["scraped_at"],
            ),
        )
        show_row_id = cur.lastrowid
        for src_slug, price in (s.get("prices") or {}).items():
            if src_slug in src_map:
                burl = (s.get("booking_urls") or {}).get(src_slug, "")
                st = (s.get("status") or {}).get(src_slug, "available")
                cur.execute(
                    "INSERT INTO show_prices (show_id, source_id, price_inr, status, booking_url, fetched_at) VALUES (?, ?, ?, ?, ?, ?)",
                    (show_row_id, src_map[src_slug], price, st, burl, s["scraped_at"]),
                )

    conn.commit()
    with sql_path.open("w", encoding="utf-8") as f:
        for line in conn.iterdump():
            f.write(f"{line}\n")
    conn.close()


def merge_kerala_sources(
    bms_path: Path,
    dist_path: Path,
    out_json_path: Path,
    out_db_path: Path,
    out_sql_path: Path,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    bms = json.loads(bms_path.read_text(encoding="utf-8"))
    dist = json.loads(dist_path.read_text(encoding="utf-8"))

    cities_map = {c["city_slug"]: c for c in bms["cities"]}
    for c in dist["cities"]:
        cities_map.setdefault(c["city_slug"], c)

    dist_theatres, dist_showtimes = _remap_cinepolis_119_122(
        bms["theatres"], dist["theatres"], dist["showtimes"]
    )
    theatres_raw = bms["theatres"] + dist_theatres
    movies_raw = bms["movies"] + dist["movies"]
    showtimes_raw = bms["showtimes"] + dist_showtimes

    theatres, showtimes, audit_rows = safe_dedupe_cross_source_theatres(theatres_raw, showtimes_raw)
    cities = fix_cities_and_physical_locations(list(cities_map.values()), theatres)
    movies, showtimes = safe_dedupe_movies(movies_raw, showtimes)
    enrich_movies_with_imdb(movies)
    showtimes, merged_show_count = merge_showtimes_strict(showtimes)

    payload = {
        "generated_at": bms["generated_at"],
        "cities": cities,
        "theatres": theatres,
        "movies": movies,
        "showtimes": showtimes,
    }
    out_json_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    export_to_sqlite_and_sql(payload, out_db_path, out_sql_path)

    print("\n" + "=" * 78)
    print(f"MERGE AUDIT TABLE ({len(audit_rows)} candidate pairs, {merged_show_count} shows merged)")
    print("=" * 78)
    for row in audit_rows:
        print(
            f"  {row['source_a']:8s} <-> {row['source_b']:8s} | {row['distance_m']:5.1f}m | "
            f"overlap={row['showtime_overlap']:2d} | {row['decision']} | "
            f"{row['norm_a']!r} vs {row['norm_b']!r}"
        )

    return payload, audit_rows


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    from validate_showscout import validate_and_report

    out_dir = Path(__file__).resolve().parent / "output"
    payload, audit = merge_kerala_sources(
        out_dir / "bms_kerala_2026-12-15.json",
        out_dir / "district_kerala_2026-12-15.json",
        out_dir / "kerala_bms_district_2026-12-15.json",
        out_dir / "kerala_bms_district_2026-12-15.sqlite",
        out_dir / "kerala_bms_district_2026-12-15.sql",
    )
    ok = validate_and_report(payload)
    sys.exit(0 if ok else 1)
