"""
Structured parser for BookMyShow SSR HTML, window.__INITIAL_STATE__, ld+json,
showtimesSections / venue-card widgets, date chips, movie details & venue GPS details.
"""
from __future__ import annotations

import base64
import json
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional
from bs4 import BeautifulSoup

BASE_URL = "https://in.bookmyshow.com"
IST_TZ = timezone(timedelta(hours=5, minutes=30))

AVAILABILITY_LABELS = {
    "0": "SOLD OUT",
    "1": "ALMOST FULL",
    "2": "FILLING FAST",
    "3": "AVAILABLE",
    "AVAILABLE": "AVAILABLE",
    "SOLD OUT": "SOLD OUT",
}


def kerala_today_iso() -> str:
    return datetime.now(IST_TZ).strftime("%Y-%m-%d")


def kerala_tomorrow_iso() -> str:
    return (datetime.now(IST_TZ) + timedelta(days=1)).strftime("%Y-%m-%d")


def resolve_target_dates(raw_dates: Optional[List[str]]) -> List[str]:
    """Resolves 'today', 'tomorrow', or ISO/YYYYMMDD strings using Asia/Kolkata timezone."""
    if not raw_dates:
        return [kerala_today_iso(), kerala_tomorrow_iso()]
    resolved: List[str] = []
    for item in raw_dates:
        token = str(item or "").strip().lower()
        if not token:
            continue
        if token == "today":
            iso = kerala_today_iso()
        elif token == "tomorrow":
            iso = kerala_tomorrow_iso()
        else:
            iso = normalize_date_str(token)
        if iso and iso not in resolved:
            resolved.append(iso)
    return resolved or [kerala_today_iso(), kerala_tomorrow_iso()]


_PURE_FORMAT_OR_SOUND_RE = re.compile(
    r"^(?:2d|3d|4dx|imax(?:\s*3d)?|2k|4k(?:\s*laser|\s*rgb)?|rgb(?:\s*laser)?|dolby(?:\s*atmos|\s*7\.1|\s*5\.1|\s*digital)?|atmos(?:\s*64c?)?|dts[:\s]*x|auro\s*11\.1|7\.1|5\.1|laser|\s|/|-)+$",
    re.I,
)
_SOUND_EXTRACT_PATTERNS = (
    (re.compile(r"dolby\s*atmos|atmos", re.I), "Dolby Atmos"),
    (re.compile(r"dts[:\s]*x", re.I), "DTS:X"),
    (re.compile(r"auro\s*11\.1", re.I), "Auro 11.1"),
    (re.compile(r"(?:dolby\s*)?7\.1", re.I), "Dolby 7.1"),
    (re.compile(r"(?:dolby\s*)?5\.1", re.I), "Dolby 5.1"),
)


def extract_screen_and_sound(
    raw_screen: Optional[str],
    raw_format: Optional[str],
    theatre_name: Optional[str] = None,
) -> tuple[Optional[str], Optional[str], str]:
    """
    Distinguishes actual auditorium/screen identity from movie/sound formats and theatre name.
    Returns (clean_screen, sound_format, screen_information_status).
    Never uses pure format tokens like '3D', 'IMAX', or 'Dolby Atmos' as a screen number.
    """
    combined_for_sound = f"{raw_screen or ''} {raw_format or ''}".strip()
    sound_format: Optional[str] = None
    for pat, label in _SOUND_EXTRACT_PATTERNS:
        if pat.search(combined_for_sound):
            sound_format = label
            break

    cand = re.sub(r"\s+", " ", str(raw_screen or "").strip())
    if not cand:
        return None, sound_format, "unavailable"

    if _PURE_FORMAT_OR_SOUND_RE.fullmatch(cand):
        return None, sound_format, "unavailable"

    if theatre_name and cand.lower() == re.sub(r"\s+", " ", theatre_name.strip()).lower():
        return None, sound_format, "unavailable"

    return cand, sound_format, "available"


def normalize_date_str(raw: Optional[str]) -> Optional[str]:
    clean = str(raw or "").strip()
    if not clean:
        return None
    m_compact = re.fullmatch(r"(\d{4})(\d{2})(\d{2})", clean)
    if m_compact:
        return f"{m_compact.group(1)}-{m_compact.group(2)}-{m_compact.group(3)}"
    m_iso = re.match(r"^(\d{4})-(\d{2})-(\d{2})", clean)
    if m_iso:
        return f"{m_iso.group(1)}-{m_iso.group(2)}-{m_iso.group(3)}"
    return None


def normalize_time_24h(raw: Optional[str]) -> Optional[str]:
    text = str(raw or "").strip()
    if not text:
        return None
    m12 = re.match(r"^(\d{1,2}):(\d{2})\s*(AM|PM)$", text, re.I)
    if m12:
        h = int(m12.group(1))
        m = m12.group(2)
        mer = m12.group(3).upper()
        if mer == "PM" and h != 12:
            h += 12
        elif mer == "AM" and h == 12:
            h = 0
        return f"{h:02d}:{m}"
    m24 = re.match(r"^([01]?\d|2[0-3]):(\d{2})", text)
    if m24:
        return f"{int(m24.group(1)):02d}:{m24.group(2)}"
    mcode = re.fullmatch(r"(\d{2})(\d{2})", text)
    if mcode and 0 <= int(mcode.group(1)) <= 23 and 0 <= int(mcode.group(2)) <= 59:
        return f"{mcode.group(1)}:{mcode.group(2)}"
    return None


def normalize_availability(raw: Optional[str]) -> str:
    val = str(raw or "").strip()
    if not val:
        return "AVAILABLE"
    return AVAILABILITY_LABELS.get(val.upper(), val)


def extract_initial_state(html: str) -> Optional[Dict[str, Any]]:
    if not html:
        return None
    idx = -1
    for marker in ("window.__INITIAL_STATE__ =", "window.__INITIAL_STATE__="):
        pos = html.find(marker)
        if pos != -1:
            idx = pos + len(marker)
            break
    if idx == -1:
        matches = re.findall(r"window\.__INITIAL_STATE__\s*=\s*(\{.*?\});", html, re.S)
        for m in matches:
            try:
                return json.loads(m)
            except Exception:
                continue
        return None

    start = html.find("{", idx)
    if start == -1:
        return None
    try:
        decoder = json.JSONDecoder()
        data, _ = decoder.raw_decode(html[start:])
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def _bms_slug_from_url(url: str, fallback: str) -> str:
    parts = [p for p in str(url or "").strip("/").split("/") if p]
    if len(parts) >= 2 and parts[-1].upper().startswith("ET"):
        return parts[-2]
    return fallback.lower()


def parse_explore_movies(state_data: Optional[Dict[str, Any]], html: str, bms_slug: str) -> List[Dict[str, Any]]:
    movies: List[Dict[str, Any]] = []
    seen: set[str] = set()

    if state_data:
        queries = (state_data.get("exploreApi") or {}).get("queries") or {}
        for q_val in queries.values():
            if not isinstance(q_val, dict):
                continue
            listings = (q_val.get("data") or {}).get("listings") or []
            for listing in listings:
                if not isinstance(listing, dict):
                    continue
                for card in listing.get("cards") or []:
                    if not isinstance(card, dict):
                        continue
                    cta_url = str(card.get("ctaUrl") or "")
                    code_match = re.search(r"(ET\d{4,})", cta_url) or re.search(r"(ET\d{4,})", str(card.get("id") or ""))
                    if not code_match:
                        continue
                    code = code_match.group(1).upper()
                    if code in seen:
                        continue

                    text_items = card.get("text") or []
                    title = ""
                    censor = None
                    langs: List[str] = []
                    for t_idx, item in enumerate(text_items):
                        comps = (item or {}).get("components") or []
                        t_val = " ".join(c.get("text", "") for c in comps if isinstance(c, dict)).strip()
                        if t_idx == 0 and t_val:
                            title = t_val
                        elif t_idx == 1 and t_val:
                            censor = t_val
                        elif t_idx == 2 and t_val:
                            langs = [l.strip() for l in t_val.split(",") if l.strip()]

                    if not title:
                        continue

                    poster_url = (card.get("image") or {}).get("url") if isinstance(card.get("image"), dict) else None
                    rating_score = None
                    rating_votes = None
                    if poster_url and "ie-" in poster_url:
                        ie_match = re.search(r"ie-([A-Za-z0-9+/=]+)", poster_url)
                        if ie_match:
                            try:
                                dec = base64.b64decode(ie_match.group(1)).decode("utf-8", errors="ignore")
                                if "/" in dec:
                                    rating_score = float(dec.split("/")[0])
                                elif "K" in dec or "%" in dec:
                                    rating_votes = dec
                            except Exception:
                                pass

                    detail_url = cta_url if cta_url.startswith("http") else f"{BASE_URL}{cta_url}" if cta_url else f"{BASE_URL}/movies/{bms_slug}/movie/{code}"
                    seen.add(code)
                    movies.append({
                        "event_code": code,
                        "title": title,
                        "slug": _bms_slug_from_url(cta_url, code),
                        "censor_rating": censor,
                        "languages": langs,
                        "genres": [],
                        "poster_url": poster_url,
                        "rating_score": rating_score,
                        "rating_votes": rating_votes,
                        "detail_url": detail_url,
                        "buy_tickets_url": f"{BASE_URL}/buytickets/showtimes-{bms_slug}/movie-{bms_slug}-{code}-MT",
                    })

    # ld+json ItemList fallback when SSR omits full exploreApi cards
    if html and len(movies) < 20:
        soup = BeautifulSoup(html, "html.parser")
        for script in soup.find_all("script", {"type": "application/ld+json"}):
            raw_json = script.string or script.text
            if not raw_json:
                continue
            try:
                data = json.loads(raw_json)
            except Exception:
                continue
            if not isinstance(data, dict) or data.get("@type") != "ItemList":
                continue
            for item_elem in data.get("itemListElement") or []:
                if not isinstance(item_elem, dict):
                    continue
                item = item_elem.get("item") if isinstance(item_elem.get("item"), dict) else item_elem
                url = str(item.get("url") or item_elem.get("url") or "")
                name = str(item.get("name") or item_elem.get("name") or "").strip()
                m_code = re.search(r"(ET\d{4,})", url)
                if not m_code or not name:
                    continue
                code = m_code.group(1).upper()
                if code in seen:
                    continue
                seen.add(code)
                full_url = url if url.startswith("http") else f"{BASE_URL}{url}"
                movies.append({
                    "event_code": code,
                    "title": name,
                    "slug": _bms_slug_from_url(url, code),
                    "censor_rating": None,
                    "languages": [],
                    "genres": [],
                    "poster_url": None,
                    "rating_score": None,
                    "rating_votes": None,
                    "detail_url": full_url,
                    "buy_tickets_url": f"{BASE_URL}/buytickets/showtimes-{bms_slug}/movie-{bms_slug}-{code}-MT",
                })

    # Secondary regex scan for anchor tags with /ET\d+ inside explore HTML when both above return few
    if html and not movies:
        for m in re.finditer(r'href="([^"]*?/movies/[^"]*?/(ET\d{4,}))"', html, re.I):
            url, code = m.group(1), m.group(2).upper()
            if code in seen:
                continue
            seen.add(code)
            slug = _bms_slug_from_url(url, code)
            movies.append({
                "event_code": code,
                "title": " ".join(w.capitalize() for w in slug.split("-")),
                "slug": slug,
                "censor_rating": None,
                "languages": [],
                "genres": [],
                "poster_url": None,
                "rating_score": None,
                "rating_votes": None,
                "detail_url": url if url.startswith("http") else f"{BASE_URL}{url}",
                "buy_tickets_url": f"{BASE_URL}/buytickets/showtimes-{bms_slug}/movie-{bms_slug}-{code}-MT",
            })

    return movies


def parse_movie_details(state_data: Optional[Dict[str, Any]], movie_code: str) -> Dict[str, Any]:
    out: Dict[str, Any] = {
        "event_code": movie_code.upper(),
        "title": None,
        "original_title": None,
        "synopsis": None,
        "duration": None,
        "release_date": None,
        "censor_rating": None,
        "rating_score": None,
        "rating_votes": None,
        "languages": [],
        "genres": [],
        "poster_url": None,
        "banner_url": None,
        "trailers": [],
        "cast": [],
        "crew": [],
    }
    if not state_data:
        return out

    syn_queries = (state_data.get("synopsisMoviesApi") or {}).get("queries") or {}
    langs: set[str] = set()
    genres: set[str] = set()

    for q_val in syn_queries.values():
        if not isinstance(q_val, dict):
            continue
        q_data = q_val.get("data") or {}
        if not isinstance(q_data, dict):
            continue

        seo_movies = (q_data.get("seo") or {}).get("metaMovies") or {}
        if seo_movies:
            if not out["title"] and seo_movies.get("title"):
                out["title"] = str(seo_movies["title"]).split("- Movie")[0].split("|")[0].strip()
            if not out["synopsis"] and seo_movies.get("description"):
                out["synopsis"] = str(seo_movies["description"]).strip()

        bw = q_data.get("bannerWidget") or {}
        if isinstance(bw, dict):
            if not out["banner_url"] and bw.get("bannerImageUrl"):
                out["banner_url"] = bw["bannerImageUrl"]
            if not out["original_title"] and bw.get("pageTitle"):
                out["original_title"] = str(bw["pageTitle"]).strip()
            if not out["duration"] and bw.get("duration"):
                out["duration"] = str(bw["duration"]).strip()
            if not out["release_date"] and bw.get("releaseDate"):
                out["release_date"] = str(bw["releaseDate"]).strip()
            if not out["censor_rating"] and bw.get("censor"):
                out["censor_rating"] = str(bw["censor"]).strip()
            if isinstance(bw.get("genre"), list):
                for g in bw["genre"]:
                    if isinstance(g, dict) and g.get("text"):
                        genres.add(str(g["text"]).strip())
                    elif isinstance(g, str) and g.strip():
                        genres.add(g.strip())

            obj_data = ((bw.get("multimedia") or {}).get("objectData") or {})
            if isinstance(obj_data, dict):
                if not out["poster_url"] and obj_data.get("imageUrl"):
                    out["poster_url"] = obj_data["imageUrl"]
                meta = obj_data.get("meta") or {}
                if isinstance(meta, dict):
                    for l_obj in meta.get("languages") or []:
                        if isinstance(l_obj, dict) and l_obj.get("description"):
                            langs.add(str(l_obj["description"]).strip())
                    for v_obj in meta.get("videos") or []:
                        if isinstance(v_obj, dict) and (v_obj.get("videoUrl") or v_obj.get("url")):
                            out["trailers"].append({
                                "title": v_obj.get("title", "Trailer"),
                                "url": v_obj.get("videoUrl") or v_obj.get("url"),
                            })
            # Scan ratings / metadata pills in bannerWidget
            ratings_obj = bw.get("ratings") or {}
            if isinstance(ratings_obj, dict):
                if ratings_obj.get("score") and out["rating_score"] is None:
                    try:
                        out["rating_score"] = float(ratings_obj["score"])
                    except Exception:
                        pass
                if ratings_obj.get("votes") and not out["rating_votes"]:
                    out["rating_votes"] = str(ratings_obj["votes"])

        for w in q_data.get("widgets") or []:
            if not isinstance(w, dict):
                continue
            w_id = str(w.get("id") or "").lower()
            w_data = w.get("data")
            if ("cast" in w_id or "crew" in w_id) and isinstance(w_data, list):
                target_list = out["cast"] if "cast" in w_id else out["crew"]
                for member in w_data:
                    if isinstance(member, dict):
                        cname = member.get("title") or member.get("name")
                        if cname:
                            target_list.append({
                                "name": str(cname).strip(),
                                "role": member.get("subtitle") or member.get("role"),
                            })
            elif ("synopsis" in w_id or "about" in w_id) and isinstance(w_data, str) and w_data.strip():
                out["synopsis"] = w_data.strip()

    if not out["title"]:
        seo_title = ((state_data.get("seo") or {}).get("meta") or {}).get("title")
        if seo_title:
            out["title"] = str(seo_title).split("-")[0].strip()

    out["languages"] = sorted(langs)
    out["genres"] = sorted(genres)
    return out


def extract_language_variant_codes(state_data: Optional[Dict[str, Any]]) -> Dict[str, List[str]]:
    """Extracts language -> list of ET codes from format-selector widgets."""
    lang_map: Dict[str, List[str]] = {}
    if not state_data:
        return lang_map
    queries = (state_data.get("showtimesFunctionalApi") or {}).get("queries") or {}
    for qk, qv in queries.items():
        if "fetchPrimaryDynamic" not in qk or not isinstance(qv, dict):
            continue
        q_data = ((qv.get("data") or {}).get("data") or {})
        if not isinstance(q_data, dict):
            continue
        fmt_sel = ((q_data.get("bottomSheetData") or {}).get("format-selector") or {})
        for w in fmt_sel.get("widgets") or []:
            if not isinstance(w, dict):
                continue
            lang = str(w.get("text") or "").strip()
            for chip in w.get("data") or []:
                if not isinstance(chip, dict):
                    continue
                add = (chip.get("cta") or {}).get("additionalData") or {}
                code = add.get("eventCode") or add.get("refEventCode")
                if code and str(code).upper().startswith("ET"):
                    item_lang = str(add.get("language") or lang).strip().lower() or "default"
                    lang_map.setdefault(item_lang, [])
                    cu = str(code).upper()
                    if cu not in lang_map[item_lang]:
                        lang_map[item_lang].append(cu)
        for meta in fmt_sel.get("metaData") or []:
            if isinstance(meta, dict) and meta.get("eventCode") and str(meta["eventCode"]).upper().startswith("ET"):
                lkey = str(meta.get("language") or "default").strip().lower()
                cu = str(meta["eventCode"]).upper()
                lang_map.setdefault(lkey, [])
                if cu not in lang_map[lkey]:
                    lang_map[lkey].append(cu)
    return lang_map


def extract_bookable_dates(state_data: Optional[Dict[str, Any]]) -> List[Dict[str, str]]:
    """Extracts all date chips exposed in BMS showtime page (YYYYMMDD + ISO date + status)."""
    out: List[Dict[str, str]] = []
    seen: set[str] = set()
    if not state_data:
        return out
    queries = (state_data.get("showtimesFunctionalApi") or {}).get("queries") or {}
    for qk, qv in queries.items():
        if "fetchPrimaryDynamic" not in qk or not isinstance(qv, dict):
            continue
        q_data = ((qv.get("data") or {}).get("data") or {})
        for w in q_data.get("topStickyWidgets") or []:
            if not isinstance(w, dict) or w.get("type") != "horizontal-block-list":
                continue
            for chip in w.get("data") or []:
                if not isinstance(chip, dict):
                    continue
                dc = str(chip.get("id") or "").strip()
                iso = normalize_date_str(dc)
                if not iso or dc in seen:
                    continue
                style = str(chip.get("styleId") or "")
                status = "NOT_OPEN" if "disabled" in style else "BOOKABLE"
                seen.add(dc)
                out.append({"date_code": dc, "iso_date": iso, "status": status})
    return out


@dataclass
class ParsedShowtimeSlot:
    show_time: str
    time_24h: str
    show_date: str
    format: str
    language: Optional[str]
    price_min: Optional[float]
    price_max: Optional[float]
    availability: str
    is_m_ticket: bool
    external_show_id: Optional[str] = None
    screen: Optional[str] = None
    sound_format: Optional[str] = None
    screen_information_status: str = "unavailable"


@dataclass
class ParsedVenueShowtimes:
    venue_code: str
    venue_name: str
    is_m_ticket: bool
    slots: List[ParsedShowtimeSlot] = field(default_factory=list)


def _extract_prices_from_slot(slot: Dict[str, Any]) -> tuple[Optional[float], Optional[float], Optional[str]]:
    prices: List[float] = []
    cats_raw: List[str] = []

    for p in slot.get("priceList") or []:
        if isinstance(p, dict) and p.get("price") is not None:
            try:
                v = float(p["price"])
                if v > 0:
                    prices.append(v)
            except Exception:
                pass

    add_cat = (slot.get("additionalData") or {}).get("categories") or []
    for c in add_cat:
        if isinstance(c, dict):
            raw_p = str(c.get("curPrice") or c.get("price") or "").replace(",", "")
            m = re.search(r"[\d]+(?:\.\d+)?", raw_p)
            if m:
                v = float(m.group(0))
                if v > 0:
                    prices.append(v)
            if c.get("availStatus") is not None:
                cats_raw.append(str(c["availStatus"]))

    if not prices:
        widgets = (
            (slot.get("customGestureCTA") or {})
            .get("additionalData", {})
            .get("bottomSheetData", {})
            .get("widgets", [])
        )
        for w in widgets or []:
            if isinstance(w, dict) and w.get("layoutId") == "seat-category-type-available":
                cost_str = str((w.get("variableData") or {}).get("seatCost") or "").replace(",", "")
                m = re.search(r"[\d]+(?:\.\d+)?", cost_str)
                if m:
                    v = float(m.group(0))
                    if v > 0:
                        prices.append(v)

    avail = None
    if cats_raw:
        if all(c == "0" for c in cats_raw):
            avail = "0"
        elif any(c == "3" for c in cats_raw):
            avail = "3"
        else:
            avail = cats_raw[0]

    if prices:
        return min(prices), max(prices), avail
    return None, None, avail


def parse_showtimes(
    state_data: Optional[Dict[str, Any]],
    *,
    requested_date: str,
    default_language: Optional[str] = None,
) -> List[ParsedVenueShowtimes]:
    """
    Parses ALL venues and ALL showtimes from BMS SSR `showtimesFunctionalApi`
    (supporting both `showtimesSections` and direct `showtimes` card shapes).
    """
    venues: List[ParsedVenueShowtimes] = []
    if not state_data:
        return venues

    queries = (state_data.get("showtimesFunctionalApi") or {}).get("queries") or {}
    for q_key, q_val in queries.items():
        if "fetchPrimaryDynamic" not in q_key or not isinstance(q_val, dict):
            continue
        q_data = ((q_val.get("data") or {}).get("data") or {})
        if not isinstance(q_data, dict):
            continue

        meta_date = normalize_date_str((q_data.get("metadata") or {}).get("analytics", {}).get("show_date"))
        resolved_date = meta_date or normalize_date_str(requested_date) or kerala_today_iso()

        # Language hint from sticky header if available
        header_lang = default_language
        for tw in q_data.get("topStickyWidgets") or []:
            if isinstance(tw, dict) and tw.get("type") == "horizontal-text-list":
                for it in tw.get("data") or []:
                    for r in (it.get("leftText") or {}).get("data") or []:
                        for comp in r.get("components") or []:
                            txt = str((comp or {}).get("text") or "")
                            if "•" in txt:
                                header_lang = txt.split("•")[0].strip()

        for widget in q_data.get("showtimeWidgets") or []:
            if not isinstance(widget, dict):
                continue
            for group in widget.get("data") or []:
                if not isinstance(group, dict):
                    continue
                cards = group.get("data") if isinstance(group.get("data"), list) else [group]
                for v_item in cards:
                    if not isinstance(v_item, dict):
                        continue
                    add_data = v_item.get("additionalData") or {}
                    venue_code = str(add_data.get("venueCode") or "").strip().upper()
                    venue_name = str(add_data.get("venueName") or "").strip()
                    is_m_ticket = bool(add_data.get("isMTicketAvailable", True))

                    if not venue_name and "header" in v_item:
                        for hc in ((v_item.get("header") or {}).get("data") or {}).get("components") or []:
                            if hc.get("type") == "text":
                                for sub_c in (hc.get("data") or {}).get("data") or []:
                                    for comp in (sub_c or {}).get("components") or []:
                                        if comp.get("text"):
                                            venue_name = str(comp["text"]).strip()
                                            break
                    if not venue_name:
                        continue

                    slots: List[ParsedShowtimeSlot] = []

                    def _handle_slot(slot: Dict[str, Any], sec_title: Optional[str] = None) -> None:
                        s_add = slot.get("additionalData") or {}
                        raw_time = slot.get("showTime") or slot.get("title") or s_add.get("showTime")
                        t24 = normalize_time_24h(raw_time)
                        if not raw_time or not t24:
                            return
                        slot_date = normalize_date_str(s_add.get("showDateCode") or s_add.get("dateCode")) or resolved_date
                        fmt = str(
                            slot.get("screenAttr")
                            or s_add.get("attributes")
                            or sec_title
                            or "2D"
                        ).strip() or "2D"
                        pmin, pmax, cat_avail = _extract_prices_from_slot(slot)
                        raw_avail = slot.get("availability") or s_add.get("availStatus") or cat_avail or "AVAILABLE"
                        raw_screen = str(s_add.get("audi") or s_add.get("screenName") or "").strip() or None
                        clean_screen, sound_fmt, screen_status = extract_screen_and_sound(raw_screen, fmt, venue_name)
                        slots.append(
                            ParsedShowtimeSlot(
                                show_time=str(raw_time).strip(),
                                time_24h=t24,
                                show_date=slot_date,
                                format=fmt,
                                language=header_lang,
                                price_min=pmin,
                                price_max=pmax,
                                availability=normalize_availability(str(raw_avail)),
                                is_m_ticket=is_m_ticket,
                                external_show_id=str(s_add["sessionId"]) if s_add.get("sessionId") else None,
                                screen=clean_screen,
                                sound_format=sound_fmt,
                                screen_information_status=screen_status,
                            )
                        )

                    # Pattern A: showtimesSections[] (used by modern SSR buytickets HTML)
                    for sec in v_item.get("showtimesSections") or []:
                        if isinstance(sec, dict):
                            sec_title = sec.get("title")
                            for slot in sec.get("showtimes") or []:
                                if isinstance(slot, dict):
                                    _handle_slot(slot, sec_title=sec_title)

                    # Pattern B: direct venue-card showtimes[]
                    for slot in v_item.get("showtimes") or []:
                        if isinstance(slot, dict):
                            _handle_slot(slot)

                    if slots:
                        venues.append(
                            ParsedVenueShowtimes(
                                venue_code=venue_code or f"V_{abs(hash(venue_name)) % 100000:05d}",
                                venue_name=venue_name,
                                is_m_ticket=is_m_ticket,
                                slots=slots,
                            )
                        )

    return venues


def parse_venue_details(state_data: Optional[Dict[str, Any]], venue_code: str) -> Optional[Dict[str, Any]]:
    if not state_data:
        return None
    queries = (state_data.get("venueShowtimesFunctionalApi") or {}).get("queries") or {}
    for q_key, q_val in queries.items():
        if "getVenueShowcaseDetails" not in q_key or not isinstance(q_val, dict):
            continue
        q_data = (q_val.get("data") or {}).get("data") or {}
        if not isinstance(q_data, dict) or not q_data.get("venueName"):
            continue
        lat = None
        lng = None
        try:
            if q_data.get("latitude"):
                lat = float(q_data["latitude"])
        except Exception:
            pass
        try:
            if q_data.get("longitude"):
                lng = float(q_data["longitude"])
        except Exception:
            pass
        facilities = [
            str(f["text"]).strip()
            for f in (q_data.get("venueFacilities") or {}).get("facilities") or []
            if isinstance(f, dict) and f.get("text")
        ]
        return {
            "venue_code": str(q_data.get("venueCode") or venue_code).strip().upper(),
            "venue_name": str(q_data["venueName"]).strip(),
            "address": str(q_data.get("venueAddress") or "").strip() or None,
            "latitude": lat,
            "longitude": lng,
            "facilities": facilities,
        }
    return None
