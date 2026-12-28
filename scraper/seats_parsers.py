"""Deterministic parsers and canonical deduplication for ShowScout (seats.movie)."""

from __future__ import annotations

import hashlib
import json
import math
import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher
from typing import Any, Optional
from urllib.parse import urlparse

from bs4 import BeautifulSoup

from models import (
    CbfcRating,
    MovieStatus,
    ShowScoutCity,
    ShowScoutMovie,
    ShowScoutShowtime,
    ShowScoutTheatre,
    ShowStatusValue,
    utc_now_iso,
)

BASE_URL = "https://seats.movie"
IST = timezone(timedelta(hours=5, minutes=30))

# Map seats.movie slugs to canonical lowercase-kebab-case ShowScout city_slugs
CANONICAL_CITY_SLUG: dict[str, str] = {
    "thiruvananthapuram-trivandrum": "trivandrum",
}

KERALA_CITY_TO_DISTRICT: dict[str, str] = {
    "thiruvananthapuram-trivandrum": "Thiruvananthapuram",
    "trivandrum": "Thiruvananthapuram",
    "attingal": "Thiruvananthapuram",
    "nedumangad": "Thiruvananthapuram",
    "neyyattinkara": "Thiruvananthapuram",
    "varkala": "Thiruvananthapuram",
    "kazhakkoottam": "Thiruvananthapuram",
    "kilimanoor": "Thiruvananthapuram",
    "kollam": "Kollam",
    "anchal": "Kollam",
    "kadakkal": "Kollam",
    "karunagappally": "Kollam",
    "kottarakkara": "Kollam",
    "kottiyam": "Kollam",
    "oachira": "Kollam",
    "paravur": "Kollam",
    "pathanapuram": "Kollam",
    "punalur": "Kollam",
    "adoor": "Pathanamthitta",
    "konni": "Pathanamthitta",
    "pandalam": "Pathanamthitta",
    "pathanamthitta": "Pathanamthitta",
    "ranni": "Pathanamthitta",
    "thiruvalla": "Pathanamthitta",
    "alappuzha": "Alappuzha",
    "chengannur": "Alappuzha",
    "cherthala": "Alappuzha",
    "haripad": "Alappuzha",
    "kattanam": "Alappuzha",
    "kayamkulam": "Alappuzha",
    "mannar": "Alappuzha",
    "mavelikkara": "Alappuzha",
    "nooranad": "Alappuzha",
    "changanassery": "Kottayam",
    "erattupetta": "Kottayam",
    "ettumanoor": "Kottayam",
    "kanjirappally": "Kottayam",
    "karukachal": "Kottayam",
    "kottayam": "Kottayam",
    "kuravilangad": "Kottayam",
    "mundakayam": "Kottayam",
    "pala": "Kottayam",
    "ponkunnam": "Kottayam",
    "thalayolaparambu": "Kottayam",
    "vaikom": "Kottayam",
    "adimali": "Idukki",
    "idukki": "Idukki",
    "kattappana": "Idukki",
    "kumily": "Idukki",
    "munnar": "Idukki",
    "nedumkandam": "Idukki",
    "thodupuzha": "Idukki",
    "kochi": "Ernakulam",
    "ernakulam": "Ernakulam",
    "aluva": "Ernakulam",
    "angamaly": "Ernakulam",
    "eloor": "Ernakulam",
    "kalady": "Ernakulam",
    "kalamassery": "Ernakulam",
    "koothattukulam": "Ernakulam",
    "kothamangalam": "Ernakulam",
    "maradu": "Ernakulam",
    "muvattupuzha": "Ernakulam",
    "nedumbassery": "Ernakulam",
    "north-paravur": "Ernakulam",
    "palluruthy": "Ernakulam",
    "perumbavoor": "Ernakulam",
    "piravom": "Ernakulam",
    "thrikkakara": "Ernakulam",
    "thrippunithura": "Ernakulam",
    "thrissur": "Thrissur",
    "chalakudy": "Thrissur",
    "chavakkad": "Thrissur",
    "guruvayur": "Thrissur",
    "irinjalakuda": "Thrissur",
    "kodungallur": "Thrissur",
    "kunnamkulam": "Thrissur",
    "mala": "Thrissur",
    "pazhayannur": "Thrissur",
    "wadakkanchery": "Thrissur",
    "alathur": "Palakkad",
    "cherpulassery": "Palakkad",
    "chittur-thathamangalam": "Palakkad",
    "kollengode": "Palakkad",
    "koppam": "Palakkad",
    "mannarkkad": "Palakkad",
    "ottapalam": "Palakkad",
    "palakkad": "Palakkad",
    "pattambi": "Palakkad",
    "shoranur": "Palakkad",
    "vadakkencherry": "Palakkad",
    "changaramkulam": "Malappuram",
    "edappal": "Malappuram",
    "kondotty": "Malappuram",
    "kottakkal": "Malappuram",
    "malappuram": "Malappuram",
    "manjeri": "Malappuram",
    "melattur": "Malappuram",
    "nilambur": "Malappuram",
    "pandikkad": "Malappuram",
    "parappanangadi": "Malappuram",
    "perinthalmanna": "Malappuram",
    "ponnani": "Malappuram",
    "tanur": "Malappuram",
    "tirur": "Malappuram",
    "tirurangadi": "Malappuram",
    "valanchery": "Malappuram",
    "wandoor": "Malappuram",
    "kozhikode": "Kozhikode",
    "feroke": "Kozhikode",
    "koduvally": "Kozhikode",
    "koyilandy": "Kozhikode",
    "kunnamangalam": "Kozhikode",
    "mukkam": "Kozhikode",
    "payyoli": "Kozhikode",
    "perambra": "Kozhikode",
    "ramanattukara": "Kozhikode",
    "thamarassery": "Kozhikode",
    "vadakara": "Kozhikode",
    "wayanad": "Wayanad",
    "kalpetta": "Wayanad",
    "mananthavady": "Wayanad",
    "sulthan-bathery": "Wayanad",
    "pulpally": "Wayanad",
    "kannur": "Kannur",
    "anthoor": "Kannur",
    "cherupuzha": "Kannur",
    "iritty": "Kannur",
    "koothuparamba": "Kannur",
    "mattannur": "Kannur",
    "panoor": "Kannur",
    "payyanur": "Kannur",
    "peravoor": "Kannur",
    "sreekandapuram": "Kannur",
    "taliparamba": "Kannur",
    "thalassery": "Kannur",
    "cheruvathur": "Kasaragod",
    "kanhangad": "Kasaragod",
    "kasaragod": "Kasaragod",
    "nileshwar": "Kasaragod",
}

BROAD_METRO_SLUGS = {
    "kochi", "ernakulam", "trivandrum", "thrissur", "kozhikode",
    "malappuram", "palakkad", "kollam", "kottayam", "alappuzha",
    "kannur", "wayanad", "idukki", "kasaragod",
}

CITY_ALIASES: list[tuple[str, str]] = [
    (r"\bcalicut\b|\bkozhikode\b", "kozhikode"),
    (r"\btrivandrum\b|\bthiruvananthapuram\b", "trivandrum"),
    (r"\bcochin\b|\bkochi\b", "kochi"),
    (r"\bernakulam\b", "ernakulam"),
    (r"\btrichur\b|\bthrissur\b", "thrissur"),
    (r"\balleppey\b|\balappuzha\b", "alappuzha"),
    (r"\bpalghat\b|\bpalakkad\b", "palakkad"),
    (r"\bquilon\b|\bkollam\b", "kollam"),
    (r"\bcannanore\b|\bkannur\b", "kannur"),
    (r"\btellicherry\b|\bthalassery\b", "thalassery"),
    (r"\bbadagara\b|\bvadakara\b", "vadakara"),
]

PINCODE_PREFIX_TO_DISTRICT: dict[str, str] = {
    "695": "Thiruvananthapuram",
    "691": "Kollam",
    "689": "Pathanamthitta",
    "688": "Alappuzha",
    "690": "Alappuzha",
    "686": "Kottayam",
    "685": "Idukki",
    "682": "Ernakulam",
    "683": "Ernakulam",
    "680": "Thrissur",
    "678": "Palakkad",
    "676": "Malappuram",
    "670": "Kannur",
    "671": "Kasaragod",
}

DISTRICT_DEFAULT_CITY: dict[str, str] = {
    "Thiruvananthapuram": "trivandrum",
    "Kollam": "kollam",
    "Pathanamthitta": "pathanamthitta",
    "Alappuzha": "alappuzha",
    "Kottayam": "kottayam",
    "Idukki": "idukki",
    "Ernakulam": "kochi",
    "Thrissur": "thrissur",
    "Palakkad": "palakkad",
    "Malappuram": "malappuram",
    "Kozhikode": "kozhikode",
    "Wayanad": "wayanad",
    "Kannur": "kannur",
    "Kasaragod": "kasaragod",
}

TAG_PATTERNS: list[tuple[str, str]] = [
    (r"dolby\s*atmos", "Dolby Atmos"),
    (r"dolby\s*cinema", "Dolby Cinema"),
    (r"dolby\s*7\.1", "Dolby 7.1"),
    (r"rgb\s*laser", "RGB Laser"),
    (r"4k\s*laser|laser\s*4k", "4K Laser"),
    (r"real\s*laser", "Real Laser"),
    (r"\b4k\b", "4K"),
    (r"\b4dx\b", "4DX"),
    (r"\bimax\b", "IMAX"),
    (r"infinity\s*vision|inf\s*vsn", "Infinity Vision"),
    (r"led\s*hdr", "LED HDR"),
    (r"upgraded\s*sound", "Upgraded Sound"),
    (r"recliner", "Recliner"),
]


def canonical_city_slug(slug: str) -> str:
    s = (slug or "").strip().lower()
    return CANONICAL_CITY_SLUG.get(s, s)


def canonical_city_name(slug: str, raw_name: Optional[str] = None) -> str:
    cslug = canonical_city_slug(slug)
    if cslug == "trivandrum":
        return "Thiruvananthapuram"
    if raw_name and raw_name.strip():
        return raw_name.strip()
    return cslug.replace("-", " ").title()


def infer_district(city_slug: str, city_name: Optional[str] = None) -> str:
    cslug = canonical_city_slug(city_slug)
    if cslug in KERALA_CITY_TO_DISTRICT:
        return KERALA_CITY_TO_DISTRICT[cslug]
    if city_name:
        key = city_name.strip().lower().split("(")[0].strip().replace(" ", "-")
        if key in KERALA_CITY_TO_DISTRICT:
            return KERALA_CITY_TO_DISTRICT[key]
    return "Ernakulam"


def decode_nuxt_data(html: str) -> dict[str, Any]:
    """Extract and dereference Nuxt 3's __NUXT_DATA__ JSON payload from SSR HTML."""
    soup = BeautifulSoup(html, "lxml")
    script = soup.find("script", id="__NUXT_DATA__")
    if not script or not script.text:
        return {}

    arr = json.loads(script.text)
    memo: dict[int, Any] = {}

    def resolve(idx: Any) -> Any:
        if not isinstance(idx, int):
            return idx
        if idx in memo:
            return memo[idx]
        if idx < 0 or idx >= len(arr):
            return None
        val = arr[idx]
        if isinstance(val, list):
            if len(val) >= 2 and val[0] in ("ShallowReactive", "Reactive", "Ref", "ShallowRef"):
                res = resolve(val[1])
                memo[idx] = res
                return res
            if len(val) == 1 and val[0] in ("Set", "Map"):
                return []
            if len(val) >= 2 and val[0] == "Set":
                res = [resolve(x) for x in val[1:]]
                memo[idx] = res
                return res
            res_list: list[Any] = []
            memo[idx] = res_list
            for item in val:
                res_list.append(resolve(item))
            return res_list
        if isinstance(val, dict):
            res_dict: dict[str, Any] = {}
            memo[idx] = res_dict
            for k, v in val.items():
                res_dict[k] = resolve(v)
            return res_dict
        memo[idx] = val
        return val

    decoded = resolve(0)
    return decoded if isinstance(decoded, dict) else {}


def extract_city_payload(html: str, city_slug: str) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    data = decode_nuxt_data(html).get("data", {})
    city_info = data.get(f"/api/city/{city_slug}?") or data.get(f"/api/city/{city_slug}") or {}
    movies_block = data.get(f"/api/movies?city={city_slug}") or {}
    movies_raw = movies_block.get("data") or []
    return city_info, movies_raw


def extract_venues_payload(html: str, city_slug: str) -> tuple[list[dict[str, Any]], dict[str, str]]:
    data = decode_nuxt_data(html).get("data", {})
    venues_block = data.get(f"/api/venues?city={city_slug}") or {}
    venues_raw = venues_block.get("data") or []

    soup = BeautifulSoup(html, "lxml")
    code_to_url: dict[str, str] = {}
    prefix = f"/{city_slug}/cinemas/"
    for a in soup.find_all("a", href=True):
        href = a["href"]
        if href.startswith(prefix):
            slug = href[len(prefix):].strip("/")
            if slug and "-" in slug:
                code = slug.rsplit("-", 1)[-1].upper()
                code_to_url[code] = f"{BASE_URL}{href}"
            elif slug:
                code_to_url[slug.upper()] = f"{BASE_URL}{href}"

    return venues_raw, code_to_url


def extract_venue_showtimes_payload(html: str) -> tuple[dict[str, Any], list[dict[str, Any]], dict[str, Any]]:
    data = decode_nuxt_data(html).get("data", {})
    showtimes_block: dict[str, Any] = {}
    movies_raw: list[dict[str, Any]] = []
    for k, v in data.items():
        if "/showtimes" in k and isinstance(v, dict):
            showtimes_block = v
        elif k.startswith("/api/movies?") and isinstance(v, dict):
            movies_raw = v.get("data") or []

    return (
        showtimes_block.get("data") or {},
        movies_raw,
        showtimes_block.get("meta") or {},
    )


def extract_pincode(postal_code: Optional[str], address: Optional[str]) -> Optional[str]:
    if postal_code and re.fullmatch(r"\d{6}", str(postal_code).strip()):
        return str(postal_code).strip()
    if address:
        m = re.search(r"\b(6[789]\d{4})\b", address)
        if m:
            return m.group(1)
        m2 = re.search(r"\b(\d{6})\b", address)
        if m2:
            return m2.group(1)
    return None


def _normalize_venue_name(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (name or "").lower()).strip()


def haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _valid_kerala_coords(lat: Any, lng: Any) -> tuple[Optional[float], Optional[float]]:
    if isinstance(lat, (int, float)) and isinstance(lng, (int, float)):
        if 8.2 <= float(lat) <= 12.8 and 74.8 <= float(lng) <= 77.5:
            return round(float(lat), 6), round(float(lng), 6)
    return None, None


def _district_from_pincode(pincode: Optional[str]) -> Optional[str]:
    if not pincode or len(pincode) < 3:
        return None
    if pincode.startswith("673"):
        if pincode[:5] in {"67312", "67359"} or pincode in {
            "673576", "673577", "673578", "673579", "673580", "673581",
            "673591", "673592", "673593", "673595", "673596",
        }:
            return "Wayanad"
        if pincode[:4] == "6736":
            return "Malappuram"
        return "Kozhikode"
    return PINCODE_PREFIX_TO_DISTRICT.get(pincode[:3])


def choose_primary_city_and_district(
    listed_cities: list[str],
    address: Optional[str],
    raw_city: Optional[str],
    venue_name: str,
    pincode: Optional[str],
) -> tuple[str, str]:
    canon_listed = [canonical_city_slug(c) for c in listed_cities]
    addr_text = f"{address or ''} {raw_city or ''} {venue_name}".lower()
    pin_district = _district_from_pincode(pincode)

    matched_slugs: list[str] = []
    for pat, slug in CITY_ALIASES:
        if re.search(pat, addr_text, re.I) and slug not in matched_slugs:
            matched_slugs.append(slug)

    for slug in KERALA_CITY_TO_DISTRICT:
        cslug = canonical_city_slug(slug)
        token = cslug.replace("-", " ")
        if re.search(rf"\b{re.escape(token)}\b", addr_text, re.I) and cslug not in matched_slugs:
            matched_slugs.append(cslug)

    if pin_district and matched_slugs:
        pin_consistent = [s for s in matched_slugs if KERALA_CITY_TO_DISTRICT.get(s) == pin_district]
        if pin_consistent:
            matched_slugs = pin_consistent

    if matched_slugs:
        non_broad = [s for s in matched_slugs if s not in BROAD_METRO_SLUGS]
        chosen = non_broad[0] if non_broad else matched_slugs[0]
        return chosen, KERALA_CITY_TO_DISTRICT.get(chosen) or pin_district or "Ernakulam"

    if pin_district:
        same_dist_listed = [s for s in canon_listed if KERALA_CITY_TO_DISTRICT.get(s) == pin_district]
        if same_dist_listed:
            non_broad = [s for s in same_dist_listed if s not in BROAD_METRO_SLUGS]
            chosen = non_broad[0] if non_broad else same_dist_listed[0]
            return chosen, pin_district
        return DISTRICT_DEFAULT_CITY.get(pin_district, canon_listed[0]), pin_district

    non_broad = [s for s in canon_listed if s not in BROAD_METRO_SLUGS]
    chosen = non_broad[0] if non_broad else canon_listed[0]
    return chosen, KERALA_CITY_TO_DISTRICT.get(chosen) or "Ernakulam"


def parse_audio_projection_tags(*texts: Optional[str]) -> list[str]:
    combined = " ".join(t for t in texts if t)
    tags: list[str] = []
    for pat, label in TAG_PATTERNS:
        if re.search(pat, combined, re.I) and label not in tags:
            tags.append(label)
    return tags


CHAIN_PATTERNS: list[tuple[str, str]] = [
    (r"\bpvr\b", "pvr"),
    (r"\binox\b", "inox"),
    (r"\bcinepolis\b|\bcinépolis\b", "cinepolis"),
    (r"\baashirvad\b", "aashirvad"),
    (r"\bevm\b", "evm"),
    (r"\bvanitha\b", "vanitha"),
    (r"\bpalaxi\b", "palaxi"),
    (r"\bmiraj\b", "miraj"),
    (r"\bcarnival\b", "carnival"),
    (r"\baries\s*plex\b", "aries_plex"),
    (r"\bshenoys\b", "shenoys"),
    (r"\bkairali\b", "kairali"),
    (r"\bsreedhar\b", "sreedhar"),
    (r"\bpadma\b", "padma"),
    (r"\bkavitha\b", "kavitha"),
    (r"\bg\s*tracks\b|\bg-tracks\b", "g_tracks"),
    (r"\bragam\b", "ragam"),
    (r"\bmagic\s*frames\b", "magic_frames"),
    (r"\bsree\s*padmanabha\b", "sree_padmanabha"),
]

THEATRE_STOPWORDS: set[str] = {
    # Road / highway / location words
    "nh", "sh", "road", "rd", "street", "st", "highway", "bypass", "junction", "jn",
    "near", "opp", "opposite", "floor", "flr", "complex", "building", "plaza", "centre",
    "center", "india", "kerala",
    # Filler / venue words
    "cinemas", "cinema", "multiplex", "theatre", "theatres", "theater", "theaters",
    "mall", "talkies", "cineplex", "cineplexx", "cine", "house", "movie", "movies",
    "film", "city", "entertainment",
    # Tech words
    "4k", "3d", "2d", "dolby", "atmos", "7", "1", "laser", "rgb", "imax", "4dx",
    "led", "hdr", "ac", "a", "c", "full", "triple", "beam", "real", "upgraded", "sound",
    "sony", "projection", "360", "surround", "mm", "70mm", "70",
}
for _slug in list(KERALA_CITY_TO_DISTRICT.keys()):
    for _part in _slug.split("-"):
        if len(_part) >= 3:
            THEATRE_STOPWORDS.add(_part)
THEATRE_STOPWORDS.update({"calicut", "cochin", "trivandrum", "trichur", "alleppey", "palghat", "quilon", "cannanore"})


def detect_chain(raw_chain: Optional[str], name: str) -> Optional[str]:
    text = f"{raw_chain or ''} {name}"
    for pat, label in CHAIN_PATTERNS:
        if re.search(pat, text, re.I):
            return label
    return None


def normalize_theatre_tokens(name: str) -> list[str]:
    cleaned = re.sub(r"[^a-z0-9]+", " ", (name or "").lower()).strip()
    tokens = [t for t in cleaned.split() if t and t not in THEATRE_STOPWORDS]
    return tokens


def theatre_name_similarity(name_a: str, name_b: str) -> float:
    tok_a = normalize_theatre_tokens(name_a)
    tok_b = normalize_theatre_tokens(name_b)
    if not tok_a or not tok_b:
        str_a = re.sub(r"[^a-z0-9]+", " ", (name_a or "").lower()).strip()
        str_b = re.sub(r"[^a-z0-9]+", " ", (name_b or "").lower()).strip()
        return SequenceMatcher(None, str_a, str_b).ratio()

    str_a = " ".join(tok_a)
    str_b = " ".join(tok_b)
    seq_ratio = SequenceMatcher(None, str_a, str_b).ratio()

    set_a, set_b = set(tok_a), set(tok_b)
    inter = len(set_a & set_b)
    # Token overlap (min-denominator) only if both share at least 2 tokens or 100% of shorter
    overlap = inter / min(len(set_a), len(set_b)) if min(len(set_a), len(set_b)) > 0 else 0.0
    jaccard = inter / len(set_a | set_b) if (set_a | set_b) else 0.0
    return max(seq_ratio, jaccard, overlap if inter >= 2 else 0.0)


def _extract_source_ids_from_raw(raw: dict[str, Any]) -> dict[str, str]:
    out: dict[str, str] = {}
    codes = raw.get("codes") or {}
    if isinstance(codes, dict):
        if codes.get("bookmyshow"):
            out["bms"] = str(codes["bookmyshow"]).strip()
        if codes.get("district"):
            out["district"] = str(codes["district"]).strip()
    src = str(raw.get("source") or "").lower()
    vcode = str(raw.get("venue_code") or "").strip()
    if vcode:
        if "bookmyshow" in src or (not vcode.isdigit() and len(vcode) <= 6):
            out.setdefault("bms", vcode)
        elif "district" in src or vcode.isdigit():
            out.setdefault("district", vcode)
    return out


def deduplicate_theatres(
    raw_entries: list[tuple[dict[str, Any], str, str, Optional[str]]],
) -> tuple[list[ShowScoutTheatre], dict[str, list[str]], dict[str, dict[str, Any]], dict[str, Any]]:
    """Merge BMS and District listings into ONE canonical ShowScoutTheatre per physical venue.

    Returns:
        (theatres, theatre_source_urls_map, theatre_meta, dedup_stats)
    """
    groups: list[dict[str, Any]] = []
    by_code: dict[str, dict[str, Any]] = {}
    by_name_pin: dict[tuple[str, str], dict[str, Any]] = {}
    auto_merged_pairs: list[dict[str, Any]] = []

    for raw, cslug, cname, vurl in raw_entries:
        code = str(raw.get("venue_code") or "").strip().upper()
        name = str(raw.get("name") or "").strip()
        norm_name = _normalize_venue_name(name)
        pin = extract_pincode(raw.get("postal_code"), raw.get("address"))
        lat, lng = _valid_kerala_coords(raw.get("lat"), raw.get("lng"))
        chain = detect_chain(raw.get("chain"), name)
        src_ids = _extract_source_ids_from_raw(raw)

        target_group: Optional[dict[str, Any]] = None
        merge_reason: Optional[str] = None
        merge_dist: Optional[float] = None
        merge_sim: Optional[float] = None

        if code and code in by_code:
            target_group = by_code[code]
        elif norm_name and pin and (norm_name, pin) in by_name_pin:
            target_group = by_name_pin[(norm_name, pin)]
        else:
            for g in groups:
                sim = theatre_name_similarity(name, g["rep_name"])
                dist_m: Optional[float] = None
                if lat is not None and lng is not None and g["lat"] is not None and g["lng"] is not None:
                    dist_m = haversine_meters(lat, lng, g["lat"], g["lng"])

                # Rule A: similar normalized names (>= 0.85) AND distance <= 200 m
                if dist_m is not None and dist_m <= 200.0 and sim >= 0.85:
                    target_group = g
                    merge_reason = "name_sim+geo<=200m"
                    merge_dist = dist_m
                    merge_sim = sim
                    break

                # Rule B: same non-independent chain + same pincode + similar name (>= 0.70), never across >250m
                if (dist_m is None or dist_m <= 250.0) and chain and chain == g["chain"] and pin and pin == g["pin"] and sim >= 0.70:
                    target_group = g
                    merge_reason = "chain+pincode+name_sim"
                    merge_dist = dist_m
                    merge_sim = sim
                    break

        if target_group is None:
            target_group = {
                "code": code or hashlib.sha1(f"{norm_name}|{pin or ''}".encode()).hexdigest()[:10],
                "rep_name": name,
                "norm_name": norm_name,
                "chain": chain,
                "pin": pin,
                "lat": lat,
                "lng": lng,
                "source_ids": dict(src_ids),
                "entries": [],
            }
            groups.append(target_group)
        else:
            if merge_reason:
                auto_merged_pairs.append(
                    {
                        "id_a": target_group["code"],
                        "name_a": target_group["rep_name"],
                        "id_b": code,
                        "name_b": name,
                        "distance_m": round(merge_dist, 1) if merge_dist is not None else None,
                        "similarity": round(merge_sim, 3) if merge_sim is not None else None,
                        "reason": merge_reason,
                    }
                )
            target_group["source_ids"].update(src_ids)
            # Prefer BMS alphanumeric venue_code as canonical theatre_id when merging BMS + District
            if "bms" in src_ids and target_group["code"].isdigit() and not src_ids["bms"].isdigit():
                target_group["code"] = src_ids["bms"].upper()
                target_group["rep_name"] = name

        if code:
            by_code[code] = target_group
        if norm_name and pin:
            by_name_pin[(norm_name, pin)] = target_group

        target_group["entries"].append((raw, canonical_city_slug(cslug), cname, vurl))

    canonical: list[ShowScoutTheatre] = []
    theatre_urls: dict[str, list[str]] = {}
    theatre_meta: dict[str, dict[str, Any]] = {}

    for g in groups:
        entries = g["entries"]
        listed_cities = sorted({cslug for _, cslug, _, _ in entries})
        url_map = {cslug: vurl for _, cslug, _, vurl in entries if vurl}
        # Collect one unique URL per distinct venue_code in this merged group
        urls_by_vcode: dict[str, str] = {}
        for raw, cslug, _, vurl in entries:
            if vurl:
                vc = str(raw.get("venue_code") or cslug).strip().upper()
                if vc not in urls_by_vcode or cslug == listed_cities[0]:
                    urls_by_vcode[vc] = vurl

        best_raw = max(entries, key=lambda e: len(e[0].get("formats") or []))[0]
        name = g["rep_name"] or str(best_raw.get("name") or "").strip()
        address = next((e[0].get("address") for e in entries if e[0].get("address")), None)
        if address is not None:
            address = address.strip() or None
        pin = extract_pincode(best_raw.get("postal_code"), address)

        primary_slug, district = choose_primary_city_and_district(
            listed_cities, address, best_raw.get("city"), name, pin
        )

        all_amenities: set[str] = set()
        all_sources: set[str] = set()
        logo_url: Optional[str] = None
        for raw, _, _, _ in entries:
            if not logo_url and raw.get("logo_url"):
                cand_logo = str(raw["logo_url"]).strip()
                if cand_logo.startswith("http"):
                    logo_url = cand_logo
            for a in raw.get("amenities") or []:
                if a:
                    all_amenities.add(str(a).strip())
            if raw.get("m_ticket"):
                all_amenities.add("M-ticket")
            if raw.get("food_sales"):
                all_amenities.add("Food")
            if raw.get("cancellation"):
                all_amenities.add("Cancellation")
            for tag in parse_audio_projection_tags(name, " ".join(raw.get("formats") or [])):
                all_amenities.add(tag)
            for s in raw.get("sources") or []:
                if s:
                    norm_s = "bms" if "bookmyshow" in str(s).lower() else ("district" if "district" in str(s).lower() else str(s).lower())
                    all_sources.add(norm_s)

        tid = g["code"]
        canonical.append(
            ShowScoutTheatre(
                theatre_id=tid,
                name=name,
                primary_city_slug=primary_slug,
                address=address,
                latitude=g["lat"],
                longitude=g["lng"],
                screen_count=None,
                amenities=sorted(all_amenities),
                logo_url=logo_url,
                source_ids=g["source_ids"],
            )
        )
        unique_urls = list(dict.fromkeys(urls_by_vcode.values()))
        if not unique_urls:
            unique_urls = [url_map.get(primary_slug) or f"{BASE_URL}/{primary_slug}/cinemas"]
        theatre_urls[tid] = unique_urls
        theatre_meta[tid] = {"district": district, "sources": sorted(all_sources)}

    stats: dict[str, Any] = {
        "raw_entries": len(raw_entries),
        "unique_theatres": len(canonical),
        "duplicates_merged": len(raw_entries) - len(canonical),
        "auto_merged_pairs": auto_merged_pairs,
    }
    return canonical, theatre_urls, theatre_meta, stats


def _classify_source(url: Optional[str], fallback_sources: list[str]) -> str:
    if url:
        host = urlparse(url).netloc.lower()
        if "bookmyshow" in host:
            return "bms"
        if "district.in" in host:
            return "district"
    for s in fallback_sources:
        sl = s.lower()
        if "bookmyshow" in sl or sl == "bms":
            return "bms"
        if "district" in sl:
            return "district"
    return "bms"


def _normalize_show_status(raw_avail: Optional[str]) -> ShowStatusValue:
    s = (raw_avail or "").strip().lower()
    if s in ("sold_out", "soldout", "unavailable"):
        return "sold_out"
    if s in ("filling_fast", "fast_filling", "almost_full", "few_left"):
        return "fast_filling"
    return "available"


def _parse_12h_ist(time_str: str, date_str: str) -> tuple[str, str]:
    """Return (formatted '06:30 PM', ISO-8601 start_at '+05:30') handling post-midnight shows."""
    m = re.match(r"^\s*(\d{1,2}):(\d{2})\s*(AM|PM)\s*$", time_str or "", re.I)
    base_date = datetime.strptime(date_str, "%Y-%m-%d").date()
    if not m:
        return (time_str or "12:00 PM").strip(), f"{date_str}T12:00:00+05:30"

    hh, mm, ampm = int(m.group(1)), int(m.group(2)), m.group(3).upper()
    fmt_12h = f"{hh:02d}:{mm:02d} {ampm}"
    hh24 = hh
    if ampm == "PM" and hh != 12:
        hh24 += 12
    elif ampm == "AM" and hh == 12:
        hh24 = 0

    # Post-midnight (00:00 - 03:59) belongs to previous day's listing, actual start_at is next calendar day
    actual_date = base_date + timedelta(days=1) if hh24 < 4 else base_date
    dt = datetime(actual_date.year, actual_date.month, actual_date.day, hh24, mm, 0, tzinfo=IST)
    return fmt_12h, dt.isoformat()


def parse_showtimes_for_venue(
    showtimes_data: dict[str, Any],
    theatre: ShowScoutTheatre,
    target_date: str,
    *,
    now_ist: Optional[datetime] = None,
) -> tuple[list[ShowScoutShowtime], dict[str, str], Optional[int]]:
    """Parse showtimes for target_date, dropping past shows and merging BMS+District."""
    target_code = target_date.replace("-", "")
    payload_date_code = str(showtimes_data.get("date_code") or "")
    events = showtimes_data.get("events") or []
    venue_raw = showtimes_data.get("venue") or {}
    venue_sources = list(venue_raw.get("sources") or [])
    if showtimes_data.get("source"):
        venue_sources.append(showtimes_data["source"])

    now_ref = now_ist or datetime.now(IST)
    screens_seen: set[str] = set()
    merged: dict[tuple[str, str, str, str, str], ShowScoutShowtime] = {}
    movie_title_map: dict[str, str] = {}

    for ev in events:
        movie_title = str(ev.get("title") or "").strip()
        for var in ev.get("variants") or []:
            event_code = str(var.get("event_code") or "").strip()
            slug = str(var.get("slug") or "").strip()
            raw_mid = f"{slug}-{event_code.lower()}" if slug and event_code else (slug or event_code)
            if raw_mid:
                movie_title_map[raw_mid] = movie_title

            language = (var.get("language") or "Unknown").strip()
            dimension = (var.get("dimension") or "2D").strip()

            for sh in var.get("shows") or []:
                sh_date_code = str(sh.get("date_code") or payload_date_code)
                if sh_date_code != target_code:
                    continue

                fmt_time, start_at = _parse_12h_ist(str(sh.get("time") or ""), target_date)
                try:
                    start_dt = datetime.fromisoformat(start_at)
                    if start_dt < now_ref:
                        continue
                except Exception:
                    pass

                screen_name = (sh.get("screen_name") or "").strip() or None
                if screen_name:
                    screens_seen.add(screen_name)

                attributes = (sh.get("attributes") or "").strip()
                tags = parse_audio_projection_tags(attributes, screen_name, theatre.name)
                booking_url = sh.get("booking_url")
                src = _classify_source(booking_url, venue_sources)
                st_val = _normalize_show_status(sh.get("availability"))

                p_min_raw = sh.get("min_price")
                price_int = int(round(float(p_min_raw))) if isinstance(p_min_raw, (int, float)) else None

                merge_key = (theatre.theatre_id, raw_mid, target_date, fmt_time, screen_name or "")
                if merge_key in merged:
                    ex = merged[merge_key]
                    if price_int is not None:
                        ex.prices[src] = price_int
                    ex.status[src] = st_val
                    if booking_url:
                        ex.booking_urls[src] = booking_url
                    if ex.prices:
                        ex.price_min = min(ex.prices.values())
                        ex.price_max = max(ex.prices.values())
                    continue

                sid_input = f"{theatre.theatre_id}|{raw_mid}|{target_date}|{fmt_time}|{screen_name or ''}"
                show_id = hashlib.sha1(sid_input.encode("utf-8")).hexdigest()

                prices: dict[str, int] = {}
                if price_int is not None:
                    prices[src] = price_int

                booking_urls: dict[str, str] = {}
                if booking_url:
                    booking_urls[src] = booking_url

                merged[merge_key] = ShowScoutShowtime(
                    show_id=show_id,
                    date=target_date,
                    show_time=fmt_time,
                    start_at=start_at,
                    theatre_id=theatre.theatre_id,
                    movie_id=raw_mid,
                    language=language,
                    screen_format=dimension,
                    audio_projection_tags=tags,
                    screen_name=screen_name,
                    prices=prices,
                    price_min=min(prices.values()) if prices else None,
                    price_max=max(prices.values()) if prices else None,
                    status={src: st_val},
                    booking_urls=booking_urls,
                    scraped_at=utc_now_iso(),
                )

    screen_count = len(screens_seen) if screens_seen else None
    return list(merged.values()), movie_title_map, screen_count


def _normalize_cbfc(raw_cert: Optional[str]) -> Optional[CbfcRating]:
    if not raw_cert:
        return None
    s = str(raw_cert).strip().upper()
    if s == "U":
        return "U"
    if s == "A":
        return "A"
    if "UA" in s or "U/A" in s:
        return "UA"
    return None


def _normalize_likes_and_rating(rating_text: Optional[str]) -> tuple[Optional[str], Optional[str]]:
    if not rating_text or not str(rating_text).strip():
        return None, None
    txt = str(rating_text).strip()
    m_score = re.search(r"(\d+(?:\.\d+)?)\s*/\s*10", txt)
    if m_score:
        return f"{m_score.group(1)}/10", None
    m_likes = re.search(r"(\d+(?:\.\d+)?[KkMm]?\+?)\s*Likes?", txt, re.I)
    if m_likes:
        return None, m_likes.group(1)
    return None, None


_BRACKET_YEAR_RE = re.compile(r"[\(\[]\s*(19\d{2}|20\d{2})\s*[\)\]]")


def _bracket_year(title: Optional[str]) -> Optional[int]:
    m = _BRACKET_YEAR_RE.search(title or "")
    return int(m.group(1)) if m else None


def _normalize_movie_status(
    release_date: Optional[str],
    today_str: str,
    *,
    title: Optional[str] = None,
    tmdb_release_date: Optional[str] = None,
) -> MovieStatus:
    if release_date and re.fullmatch(r"\d{4}-\d{2}-\d{2}", release_date):
        if release_date > today_str:
            return "coming_soon"
    cur_year = int(today_str[:4])
    original_years: list[int] = []
    ty = _bracket_year(title)
    if ty is not None:
        original_years.append(ty)
    for d in (tmdb_release_date, release_date):
        if d and re.fullmatch(r"\d{4}-\d{2}-\d{2}", d):
            original_years.append(int(d[:4]))
    # Old-film re-releases (e.g. Sankarabharanam 1980, Annamalai 1992)
    if original_years and min(original_years) < cur_year - 1:
        return "re_release"
    return "now_showing"


def _normalize_movie_title(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (title or "").lower()).strip("-")


def merge_movies_and_relink_showtimes(
    movies_raw_by_city: dict[str, list[dict[str, Any]]],
    showtimes: list[ShowScoutShowtime],
    show_title_hints: dict[str, str],
    today_str: str,
) -> tuple[list[ShowScoutMovie], list[ShowScoutShowtime]]:
    """Deduplicate movies globally (title+language+year), relink showtimes, and merge BMS+District shows."""
    grouped: dict[str, dict[str, Any]] = {}
    code_to_group: dict[str, str] = {}
    title_year_to_group: dict[tuple[str, str], str] = {}
    title_lang_to_group: dict[tuple[str, str], str] = {}

    for _, m_list in movies_raw_by_city.items():
        for raw in m_list:
            code = str(raw.get("event_code") or "").strip()
            mslug = str(raw.get("slug") or "").strip()
            title = str(raw.get("title") or "").strip()
            nt = _normalize_movie_title(title)
            rel_date = str(raw.get("release_date") or "").strip()
            rel_year = rel_date[:4] if len(rel_date) >= 4 and rel_date[:4].isdigit() else ""
            langs_raw = [str(l).strip().lower() for l in (raw.get("languages") or []) if l]
            if not langs_raw and raw.get("primary_language"):
                langs_raw = [str(raw["primary_language"]).strip().lower()]

            raw_mid = f"{mslug}-{code.lower()}" if mslug and code else (mslug or code or nt)
            if not raw_mid:
                continue

            codes_dict = raw.get("codes") or {}
            all_codes = {c.upper() for c in [code, *(codes_dict.values() if isinstance(codes_dict, dict) else [])] if c}

            gkey: Optional[str] = None
            for c in all_codes:
                if c in code_to_group:
                    gkey = code_to_group[c]
                    break
            if gkey is None and nt and rel_year and (nt, rel_year) in title_year_to_group:
                gkey = title_year_to_group[(nt, rel_year)]
            if gkey is None and nt:
                for l in langs_raw:
                    if (nt, l) in title_lang_to_group:
                        gkey = title_lang_to_group[(nt, l)]
                        break

            if gkey is None:
                gkey = raw_mid
                grouped[gkey] = {
                    "raw": dict(raw),
                    "languages": set(),
                    "genres": set(),
                    "aliases": set(),
                }

            g = grouped[gkey]
            g["aliases"].add(raw_mid)
            for c in all_codes:
                code_to_group[c] = gkey
                g["aliases"].add(c)
                g["aliases"].add(c.lower())
            if nt and rel_year:
                title_year_to_group[(nt, rel_year)] = gkey
            if nt:
                for l in langs_raw:
                    title_lang_to_group[(nt, l)] = gkey

            if (code.upper().startswith("ET") and mslug) and not (
                str(g["raw"].get("event_code") or "").upper().startswith("ET") and g["raw"].get("slug")
            ):
                g["raw"]["event_code"] = code
                g["raw"]["slug"] = mslug

            for l in raw.get("languages") or []:
                if l:
                    g["languages"].add(str(l).strip())
            if raw.get("primary_language"):
                g["languages"].add(str(raw["primary_language"]).strip())
            for gen in raw.get("genres") or []:
                if gen:
                    g["genres"].add(str(gen).strip())
            for field in ("certificate", "rating_text", "runtime_minutes", "release_date", "description", "poster_url"):
                if not g["raw"].get(field) and raw.get(field):
                    g["raw"][field] = raw[field]

    alias_map: dict[str, str] = {}
    canonical_ids: dict[str, str] = {}
    for gkey, g in grouped.items():
        raw = g["raw"]
        c_code = str(raw.get("event_code") or "").strip()
        c_slug = str(raw.get("slug") or "").strip()
        canon_id = f"{c_slug}-{c_code.lower()}" if c_slug and c_code else (c_slug or c_code or gkey)
        canonical_ids[gkey] = canon_id
        for a in g["aliases"]:
            alias_map[a] = canon_id
        nt = _normalize_movie_title(str(raw.get("title") or ""))
        if nt:
            alias_map[nt] = canon_id

    # Relink showtimes.movie_id first
    for s in showtimes:
        hint_nt = _normalize_movie_title(show_title_hints.get(s.movie_id, ""))
        canon = alias_map.get(s.movie_id) or alias_map.get(hint_nt) or s.movie_id
        if canon not in canonical_ids.values():
            title = show_title_hints.get(s.movie_id) or s.movie_id
            grouped[canon] = {
                "raw": {"title": title, "release_date": None},
                "languages": {s.language} if s.language else set(),
                "genres": set(),
                "aliases": {canon},
            }
            canonical_ids[canon] = canon
        s.movie_id = canon

    # Cross-source showtime merge by (theatre_id, movie_id, date, show_time, language)
    merged_buckets: dict[tuple[str, str, str, str, str], list[ShowScoutShowtime]] = defaultdict(list)
    for s in showtimes:
        mkey = (s.theatre_id, s.movie_id, s.date, s.show_time, (s.language or "").strip().lower())
        merged_buckets[mkey].append(s)

    merged_showtimes: list[ShowScoutShowtime] = []
    for _, bucket in merged_buckets.items():
        # Split bucket into price-compatible sub-clusters (<= ₹50 gap) so simultaneous
        # screenings on different tiers/screens (e.g. LUXE ₹600 vs Regular ₹240) never
        # get merged into a single bad show.
        sub_clusters: list[list[ShowScoutShowtime]] = []
        for item in bucket:
            item_prices = [int(v) for v in item.prices.values() if v is not None]
            placed = False
            for cl in sub_clusters:
                cl_prices = [int(v) for x in cl for v in x.prices.values() if v is not None]
                if item_prices and cl_prices:
                    all_p = item_prices + cl_prices
                    if max(all_p) - min(all_p) > 50:
                        continue
                cl.append(item)
                placed = True
                break
            if not placed:
                sub_clusters.append([item])

        multi_cluster = len(sub_clusters) > 1
        for cl_idx, cl in enumerate(sub_clusters):
            # Prefer BMS entry as base if present
            bms_items = [x for x in cl if "bms" in x.booking_urls or "bms" in x.status or "bms" in x.prices]
            base = bms_items[0] if bms_items else cl[0]

            all_screens = {x.screen_name for x in cl if x.screen_name}
            same_screen = len(all_screens) == 1
            chosen_screen = base.screen_name or (next(iter(all_screens)) if all_screens else None)

            prices: dict[str, int] = {}
            status: dict[str, ShowStatusValue] = {}
            booking_urls: dict[str, str] = {}
            tags: list[str] = []
            for x in cl:
                prices.update(x.prices)
                status.update(x.status)
                booking_urls.update(x.booking_urls)
                for tg in x.audio_projection_tags:
                    if tg not in tags:
                        tags.append(tg)

            screen_for_id = chosen_screen if (same_screen and chosen_screen) else ""
            if multi_cluster:
                src_tag = "+".join(sorted(set(prices.keys()) | set(booking_urls.keys())))
                sid_input = f"{base.theatre_id}|{base.movie_id}|{base.date}|{base.show_time}|{screen_for_id}|{src_tag}|{cl_idx}"
            else:
                sid_input = f"{base.theatre_id}|{base.movie_id}|{base.date}|{base.show_time}|{screen_for_id}"
            show_id = hashlib.sha1(sid_input.encode("utf-8")).hexdigest()

            merged_showtimes.append(
                ShowScoutShowtime(
                    show_id=show_id,
                    date=base.date,
                    show_time=base.show_time,
                    start_at=base.start_at,
                    theatre_id=base.theatre_id,
                    movie_id=base.movie_id,
                    language=base.language,
                    screen_format=base.screen_format,
                    audio_projection_tags=tags,
                    screen_name=chosen_screen,
                    prices=prices,
                    price_min=min(prices.values()) if prices else None,
                    price_max=max(prices.values()) if prices else None,
                    status=status,
                    booking_urls=booking_urls,
                    scraped_at=base.scraped_at,
                )
            )

    movies: list[ShowScoutMovie] = []
    for gkey, g in grouped.items():
        raw = g["raw"]
        canon_id = canonical_ids[gkey]
        rev_rating, likes_txt = _normalize_likes_and_rating(raw.get("rating_text"))
        poster = raw.get("poster_url") or None
        if poster and not str(poster).startswith("https://"):
            poster = None
        rel_date = raw.get("release_date") or None
        synopsis = (raw.get("description") or "").strip() or None

        movies.append(
            ShowScoutMovie(
                movie_id=canon_id,
                title=str(raw.get("title") or "").strip(),
                languages=sorted(g["languages"]),
                genres=sorted(g["genres"]),
                cbfc_rating=_normalize_cbfc(raw.get("certificate")),
                runtime_minutes=raw.get("runtime_minutes"),
                release_date=rel_date,
                status=_normalize_movie_status(rel_date, today_str),
                review_rating=rev_rating,
                likes_text=likes_txt,
                synopsis=synopsis,
                poster_url=poster,
                tmdb_id=None,
            )
        )
    return movies, merged_showtimes


# Fallback coordinates for Kerala towns discovered with 0 geocoded venues
CITY_FALLBACK_COORDS: dict[str, tuple[float, float]] = {
    "changaramkulam": (10.7405, 76.0209),
    "kanjirappally": (9.5597, 76.7871),
    "melattur": (11.0630, 76.2718),
    "nedumkandam": (9.8390, 77.1558),
    "nooranad": (9.1856, 76.6184),
    "palluruthy": (9.9144, 76.2775),
    "pandikkad": (11.0968, 76.2248),
    "peravoor": (11.8944, 75.7417),
    "ponkunnam": (9.5675, 76.7570),
    "ranni": (9.3863, 76.7834),
}

DISTRICT_FALLBACK_COORDS: dict[str, tuple[float, float]] = {
    "Thiruvananthapuram": (8.5241, 76.9366),
    "Kollam": (8.8932, 76.6141),
    "Pathanamthitta": (9.2648, 76.7870),
    "Alappuzha": (9.4981, 76.3388),
    "Kottayam": (9.5916, 76.5222),
    "Idukki": (9.9189, 77.1025),
    "Ernakulam": (9.9816, 76.2999),
    "Thrissur": (10.5276, 76.2144),
    "Palakkad": (10.7867, 76.6548),
    "Malappuram": (11.0510, 76.0711),
    "Kozhikode": (11.2588, 75.7804),
    "Wayanad": (11.6854, 76.1320),
    "Kannur": (11.8745, 75.3704),
    "Kasaragod": (12.4996, 74.9869),
}


def build_canonical_cities(
    discovered_cities: list[tuple[str, str]],
    theatres: list[ShowScoutTheatre],
) -> list[ShowScoutCity]:
    """Ensure every theatre.primary_city_slug exists in cities[] with canonical slug & centroid."""
    city_names: dict[str, str] = {}
    for raw_slug, raw_name in discovered_cities:
        cslug = canonical_city_slug(raw_slug)
        city_names[cslug] = canonical_city_name(cslug, raw_name)

    for t in theatres:
        cslug = canonical_city_slug(t.primary_city_slug)
        t.primary_city_slug = cslug
        if cslug not in city_names:
            city_names[cslug] = canonical_city_name(cslug)

    lats: dict[str, list[float]] = defaultdict(list)
    lngs: dict[str, list[float]] = defaultdict(list)
    for t in theatres:
        if t.latitude is not None and t.longitude is not None:
            lats[t.primary_city_slug].append(t.latitude)
            lngs[t.primary_city_slug].append(t.longitude)

    cities: list[ShowScoutCity] = []
    for cslug in sorted(city_names):
        c_lats = lats.get(cslug, [])
        c_lngs = lngs.get(cslug, [])
        district = infer_district(cslug, city_names[cslug])
        if c_lats and c_lngs:
            lat = round(sum(c_lats) / len(c_lats), 6)
            lng = round(sum(c_lngs) / len(c_lngs), 6)
        elif cslug in CITY_FALLBACK_COORDS:
            lat, lng = CITY_FALLBACK_COORDS[cslug]
        else:
            lat, lng = DISTRICT_FALLBACK_COORDS.get(district, (10.8505, 76.2711))
        cities.append(
            ShowScoutCity(
                city_slug=cslug,
                city_name=city_names[cslug],
                district=district,
                latitude=lat,
                longitude=lng,
            )
        )
    return cities
