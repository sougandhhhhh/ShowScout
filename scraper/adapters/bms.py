"""Independent BookMyShow (bms) source adapter with fixture and direct live Kochi support."""

from __future__ import annotations

import hashlib
import json
import os
import re
from pathlib import Path
from typing import Any, Literal

import httpx

from clean_showscout_data import clean_theatre_name
from engine.time_utils import today_ist_str, to_ist_iso
from models import SourceHealthReport, utc_now_iso
from seats_parsers import _normalize_likes_and_rating, _normalize_movie_status
from tmdb_enricher import enrich_movies_with_tmdb

from .base import AdapterResult, BaseSourceAdapter, normalize_fixture_payload

_BMS_WEB_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "en-US,en;q=0.9",
}

_BMS_EXPLORE_HEADERS = {
    **_BMS_WEB_HEADERS,
    "x-bms-id": "1.0",
    "x-app-code": "WEB",
    "x-platform": "WEB",
    "x-platform-code": "DESKTOP-WEB",
}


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


def _parse_runtime_minutes(subtitle: str | None) -> int | None:
    if not subtitle:
        return None
    hrs = re.search(r"(\d+)\s*h", subtitle, re.I)
    mins = re.search(r"(\d+)\s*m", subtitle, re.I)
    total = (int(hrs.group(1)) * 60 if hrs else 0) + (int(mins.group(1)) if mins else 0)
    return total if total > 0 else None


def _parse_bms_avail_status(avail_status: str | None, style_id: str | None) -> str:
    st = str(avail_status or "").strip()
    style = str(style_id or "").lower()
    if "grey" in style or "sold" in style or st in ("0", "4"):
        return "sold_out"
    if "yellow" in style or "orange" in style or "fast" in style or st == "2":
        return "fast_filling"
    return "available"


def _parse_bms_seat_prices(widgets: list[dict[str, Any]]) -> tuple[list[int], str | None, str | None]:
    prices: list[int] = []
    lang: str | None = None
    fmt: str | None = None
    for w in widgets or []:
        vd = w.get("variableData") or {}
        if w.get("layoutId") == "format-container" and vd.get("format"):
            parts = [p.strip() for p in re.split(r"[•·|]", str(vd["format"])) if p.strip()]
            if len(parts) >= 1:
                lang = parts[0]
            if len(parts) >= 2:
                fmt = parts[1]
        if w.get("layoutId", "").startswith("seat-category-type") and vd.get("seatCost"):
            m_cost = re.search(r"(\d+(?:\.\d+)?)", str(vd["seatCost"]).replace(",", ""))
            if m_cost and "sold" not in str(vd.get("seatAvalibility") or "").lower():
                prices.append(int(round(float(m_cost.group(1)))))
    return prices, lang, fmt


class BookMyShowAdapter(BaseSourceAdapter):
    """Isolated BookMyShow adapter producing ShowScout-compatible dicts."""

    source_name = "bms"

    def __init__(
        self,
        *,
        mode: Literal["live", "fixture", "disabled"] = "fixture",
        api_key: str | None = None,
        region_code: str | None = None,
    ) -> None:
        super().__init__(mode=mode)
        self.api_key = api_key if api_key is not None else os.getenv("BMS_API_KEY", "").strip()
        self.region_code = region_code or os.getenv("BMS_REGION_CODE", "KOCH").strip() or "KOCH"

    def health_check(self) -> tuple[bool, str]:
        if self.mode == "fixture":
            return True, "fixture mode ready"
        if self.mode == "disabled":
            return True, "disabled"
        if self.api_key:
            return True, f"partner key configured (region={self.region_code})"
        return True, f"direct BMS web/discover mode ready (region={self.region_code})"

    def collect_from_fixture(self, fixture_path: Path, *, today_str: str) -> AdapterResult:
        raw = json.loads(fixture_path.read_text(encoding="utf-8"))
        return normalize_fixture_payload(raw, source_name=self.source_name, today_str=today_str)

    def collect_city_today(
        self,
        *,
        city_slug: str = "kochi",
        region_code: str = "KOCH",
        target_date: str | None = None,
        enrich_tmdb: bool = True,
    ) -> AdapterResult:
        """Scrape all today's movies, theatres, and showtimes directly from BookMyShow for one city."""
        date_iso = target_date or today_ist_str()
        date_code = date_iso.replace("-", "")
        explore_headers = {
            **_BMS_EXPLORE_HEADERS,
            "x-region-code": region_code,
            "x-region-slug": city_slug,
        }

        theatres_by_code: dict[str, dict[str, Any]] = {}
        movies_by_code: dict[str, dict[str, Any]] = {}
        showtimes: list[dict[str, Any]] = []
        seen_show_ids: set[str] = set()

        with httpx.Client(timeout=15.0, follow_redirects=True) as client:
            # 1. Fetch all cinemas in city directly from BMS
            cinemas_resp = client.get(f"https://in.bookmyshow.com/{city_slug}/cinemas", headers=_BMS_WEB_HEADERS)
            if cinemas_resp.status_code == 200:
                c_state = _extract_initial_state(cinemas_resp.text)
                v_queries = (c_state.get("fetchVenuesListingApi") or {}).get("queries") or {}
                for qv in v_queries.values():
                    for v in (qv.get("data") or {}).get("venues") or []:
                        vcode = str(v.get("VenueCode") or "").strip().upper()
                        vname = str(v.get("VenueName") or "").strip()
                        if not vcode or not vname:
                            continue
                        lat = float(v["VenueLatitude"]) if v.get("VenueLatitude") else None
                        lng = float(v["VenueLongitude"]) if v.get("VenueLongitude") else None
                        amenities = []
                        if v.get("FoodSales") == "Y":
                            amenities.append("Food & Beverages")
                        if v.get("MTicket") == "Y":
                            amenities.append("M-Ticket")
                        cleaned_name, merged_amenities, _ = clean_theatre_name(vname, amenities)
                        theatres_by_code[vcode] = {
                            "theatre_id": vcode,
                            "name": cleaned_name,
                            "raw_names": [vname],
                            "primary_city_slug": city_slug,
                            "address": str(v.get("VenueAddress") or "").strip() or None,
                            "latitude": lat,
                            "longitude": lng,
                            "screen_count": 1,
                            "amenities": merged_amenities,
                            "logo_url": None,
                            "local_logo_path": None,
                            "source_ids": {"bms": vcode},
                        }

            # 2. Fetch all now-showing movies in city from BMS Discover API
            movie_cards: list[dict[str, Any]] = []
            seen_codes: set[str] = set()
            scroll_id = ""
            for page in range(1, 5):
                url = f"https://in.bookmyshow.com/api/explore/v1/discover/movies-{city_slug}"
                if page > 1:
                    url += f"?pageId={page}&scrollId={scroll_id}"
                m_resp = client.get(url, headers=explore_headers)
                if m_resp.status_code != 200:
                    break
                m_payload = m_resp.json()
                scroll_id = str(m_payload.get("scrollId") or "")
                cards = [
                    c
                    for listing in (m_payload.get("listings") or [])
                    for c in (listing.get("cards") or [])
                    if (c.get("analytics") or {}).get("event_code")
                ]
                if not cards:
                    break
                added_here = 0
                for card in cards:
                    ec = str(card["analytics"]["event_code"]).strip().upper()
                    if ec not in seen_codes:
                        seen_codes.add(ec)
                        movie_cards.append(card)
                        added_here += 1
                if added_here == 0:
                    break

            # 3. Fetch today's showtimes & prices per movie via BMS buytickets page
            for card in movie_cards:
                an = card.get("analytics") or {}
                ec = str(an.get("event_code") or "").strip().upper()
                title = str(an.get("title") or "").strip()
                cta = str(card.get("ctaUrl") or "")
                m_slug = re.search(r"/movies/[^/]+/([^/]+)/ET", cta, re.I)
                mslug = m_slug.group(1).lower() if m_slug else re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
                mid = f"{mslug}-{ec.lower()}"

                texts = [
                    str(comp.get("text") or "").strip()
                    for blk in (card.get("text") or [])
                    for comp in (blk.get("components") or [])
                    if comp.get("type") == "text"
                ]
                rating_raw = next((t for t in texts if "like" in t.lower() or "/10" in t), "")
                rev_rating, likes_txt = _normalize_likes_and_rating(rating_raw)
                genres = [g.strip().title() for g in str(an.get("genre") or "").split("|") if g.strip()]
                lang_default = str(an.get("language") or "Malayalam").strip().title()
                img_url = (card.get("image") or {}).get("url")
                if img_url and re.search(r"-portrait\.(?:jpg|jpeg|png|webp)$", img_url, re.I):
                    fname = img_url.rsplit("/", 1)[-1].split("?")[0]
                    img_url = f"https://assets-in.bmscdn.com/discovery-catalog/events/tr:w-400,h-600,bg-CCCCCC/{fname}"

                movies_by_code[ec] = {
                    "movie_id": mid,
                    "title": title,
                    "languages": [lang_default] if lang_default else ["Malayalam"],
                    "genres": genres[:4],
                    "cbfc_rating": None,
                    "runtime_minutes": None,
                    "release_date": None,
                    "status": "now_showing",
                    "review_rating": rev_rating,
                    "likes_text": likes_txt,
                    "synopsis": None,
                    "poster_url": img_url,
                    "tmdb_id": None,
                    "cast_crew": [],
                }

                bt_url = f"https://in.bookmyshow.com/movies/{city_slug}/{mslug}/buytickets/{ec}/{date_code}"
                bt_resp = client.get(bt_url, headers=_BMS_WEB_HEADERS)
                if bt_resp.status_code != 200:
                    continue
                bt_state = _extract_initial_state(bt_resp.text)
                queries = (bt_state.get("showtimesFunctionalApi") or {}).get("queries") or {}
                dyn = next(
                    (
                        (qv.get("data") or {}).get("data")
                        for qk, qv in queries.items()
                        if "PrimaryDynamic" in qk and isinstance((qv.get("data") or {}).get("data"), dict)
                    ),
                    None,
                )
                if not dyn:
                    continue

                # Check runtime from header subtitle & ensure date matches today's date_code
                header_sub = ((dyn.get("header") or {}).get("subtitle") or {}).get("text")
                rt = _parse_runtime_minutes(header_sub)
                if rt:
                    movies_by_code[ec]["runtime_minutes"] = rt

                actual_date_code = str((dyn.get("additionalData") or {}).get("dateCode") or "")
                if actual_date_code and actual_date_code != date_code:
                    # BMS redirected to a future release date (e.g., Dec 17)
                    continue

                gl = next((w for w in (dyn.get("showtimeWidgets") or []) if w.get("type") == "groupList"), None)
                if not gl:
                    continue

                for grp in gl.get("data") or []:
                    for vc in grp.get("data") or []:
                        v_ad = vc.get("additionalData") or {}
                        vcode = str(v_ad.get("venueCode") or "").strip().upper()
                        vname = str(v_ad.get("venueName") or "").strip()
                        if not vcode:
                            continue

                        # Extract cinema logo & cancellation badge from venue-card
                        logo_url = None
                        for comp in ((vc.get("header") or {}).get("data") or {}).get("components") or []:
                            if comp.get("type") == "image" and (comp.get("data") or {}).get("url"):
                                logo_url = comp["data"]["url"]
                                break

                        if vcode not in theatres_by_code:
                            cleaned_name, merged_amenities, _ = clean_theatre_name(vname or vcode, [])
                            theatres_by_code[vcode] = {
                                "theatre_id": vcode,
                                "name": cleaned_name,
                                "raw_names": [vname] if vname else [],
                                "primary_city_slug": city_slug,
                                "address": None,
                                "latitude": None,
                                "longitude": None,
                                "screen_count": 1,
                                "amenities": merged_amenities,
                                "logo_url": logo_url,
                                "local_logo_path": None,
                                "source_ids": {"bms": vcode},
                            }
                        elif logo_url and not theatres_by_code[vcode].get("logo_url"):
                            theatres_by_code[vcode]["logo_url"] = logo_url

                        for info_item in vc.get("infoList") or []:
                            lbl = str(info_item.get("label") or "").strip()
                            if "cancellation" in lbl.lower() and "Cancellation Available" not in theatres_by_code[vcode]["amenities"]:
                                theatres_by_code[vcode]["amenities"].append("Cancellation Available")

                        for sec in vc.get("showtimesSections") or []:
                            for sh in sec.get("showtimes") or []:
                                sh_ad = sh.get("additionalData") or {}
                                sh_date_code = str(sh_ad.get("showDateCode") or date_code)
                                if sh_date_code != date_code:
                                    continue
                                show_time = str(sh_ad.get("showTime") or sh.get("title") or "").strip()
                                session_id = str(sh_ad.get("sessionId") or "").strip()
                                start_at = to_ist_iso(date_iso, show_time)
                                if not show_time or not start_at:
                                    continue

                                widgets = (
                                    ((sh.get("customGestureCTA") or {}).get("additionalData") or {})
                                    .get("bottomSheetData") or {}
                                ).get("widgets") or []
                                seat_prices, fmt_lang, fmt_screen = _parse_bms_seat_prices(widgets)
                                show_lang = fmt_lang or lang_default
                                if show_lang not in movies_by_code[ec]["languages"]:
                                    movies_by_code[ec]["languages"].append(show_lang)

                                screen_fmt = fmt_screen or "2D"
                                p_min = min(seat_prices) if seat_prices else None
                                p_max = max(seat_prices) if seat_prices else None
                                avail = _parse_bms_avail_status(sh_ad.get("availStatus"), sh.get("styleId"))
                                booking_url = (
                                    f"https://in.bookmyshow.com/movies/{city_slug}/seat-layout/"
                                    f"{ec}/{vcode}/{session_id}/{date_code}"
                                    if session_id
                                    else bt_url
                                )
                                sid_in = f"{vcode}|{mid}|{date_iso}|{show_time}|{screen_fmt}"
                                show_id = hashlib.sha1(sid_in.encode("utf-8")).hexdigest()
                                if show_id in seen_show_ids:
                                    continue
                                seen_show_ids.add(show_id)

                                showtimes.append(
                                    {
                                        "show_id": show_id,
                                        "date": date_iso,
                                        "show_time": show_time,
                                        "start_at": start_at,
                                        "theatre_id": vcode,
                                        "movie_id": mid,
                                        "language": show_lang,
                                        "screen_format": screen_fmt,
                                        "audio_projection_tags": [],
                                        "screen_name": "BMS",
                                        "prices": {"bms": p_min} if p_min is not None else {},
                                        "price_min": p_min,
                                        "price_max": p_max,
                                        "status": {"bms": avail},
                                        "booking_urls": {"bms": booking_url},
                                        "scraped_at": utc_now_iso(),
                                    }
                                )

        movies_list = list(movies_by_code.values())
        if enrich_tmdb and movies_list:
            enrich_movies_with_tmdb(movies_list, api_key=os.getenv("TMDB_API_KEY"))

        theatres_list = list(theatres_by_code.values())
        return AdapterResult(
            source=self.source_name,
            theatres=theatres_list,
            movies=movies_list,
            showtimes=showtimes,
            health=SourceHealthReport(
                source=self.source_name,
                mode="live",
                healthy=True,
                records_collected=len(theatres_list) + len(movies_list) + len(showtimes),
            ),
        )

    def collect_live(self, *, today_str: str) -> AdapterResult:
        return self.collect_city_today(city_slug="kochi", region_code=self.region_code, target_date=today_str)

    def collect_district_today(self, *, target_date: str | None = None) -> tuple[AdapterResult, list[dict[str, Any]]]:
        from .bms_district import collect_ernakulam_bms_today

        return collect_ernakulam_bms_today(target_date=target_date or today_ist_str())
