"""
Automatic showtime, multi-date, multi-language/format & venue discovery per district.

Ensures:
- All venues, all formats, all languages, and all exposed bookable dates are collected.
- Venue locations are cross-validated against the requested district (preventing session bleed).
- Errors (HTTP 403/429/timeout/parse/mismatch) are explicitly surfaced rather than masked.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple

from ..config.districts import DistrictConfig
from ..core.error_handler import FetchStatus
from ..core.parser import (
    BASE_URL,
    IST_TZ,
    extract_bookable_dates,
    extract_initial_state,
    extract_language_variant_codes,
    kerala_today_iso,
    normalize_date_str,
    parse_showtimes,
)
from ..core.request_manager import RequestManager
from ..extractors.showtime_extractor import ValidatedShowtime, validate_and_build_showtime
from ..extractors.theatre_extractor import extract_and_validate_theatre


@dataclass
class MovieShowtimeCollectionResult:
    event_code: str
    district_slug: str
    status: str  # ok_data | ok_empty | partial | blocked | rate_limited | timeout | error | parse_error
    showtimes: List[ValidatedShowtime] = field(default_factory=list)
    theatres: Dict[str, Dict[str, Any]] = field(default_factory=dict)
    bookable_dates: List[str] = field(default_factory=list)
    errors: List[Dict[str, str]] = field(default_factory=list)
    rejected_count: int = 0
    contamination_rejects: int = 0


def build_showtimes_page_url(district: DistrictConfig, event_code: str, date_code: Optional[str] = None) -> str:
    base = f"{BASE_URL}/buytickets/showtimes-{district.bms_slug}/movie-{district.bms_slug}-{event_code.upper()}-MT"
    if date_code:
        dc = str(date_code).replace("-", "").strip()
        return f"{base}/{dc}"
    return base


def _collect_page_venues(
    *,
    state: Dict[str, Any],
    code: str,
    movie_title: str,
    district: DistrictConfig,
    url: str,
    requested_date: str,
    fetched_at: str,
    allow_past_dates: bool = False,
) -> tuple[List[ValidatedShowtime], Dict[str, Dict[str, Any]], List[Dict[str, str]], int, int]:
    venues_parsed = parse_showtimes(state, requested_date=requested_date)
    collected_shows: List[ValidatedShowtime] = []
    valid_theatres: Dict[str, Dict[str, Any]] = {}
    errors: List[Dict[str, str]] = []
    rejected = 0
    contamination_rejects = 0

    for venue in venues_parsed:
        # Cross-validate venue against requested district before trusting any slot
        formats_seen = sorted({s.format for s in venue.slots if s.format})
        theatre_obj, t_reason = extract_and_validate_theatre(
            venue.venue_code,
            venue.venue_name,
            district,
            formats=formats_seen,
        )
        if not theatre_obj:
            contamination_rejects += 1
            errors.append({
                "stage": "showtime_validation",
                "error_type": "district_mismatch",
                "url": url,
                "message": f"Rejected contaminated/mismatched venue '{venue.venue_name}' ({venue.venue_code}) for {district.district}: {t_reason}",
            })
            continue

        valid_theatres[theatre_obj["external_theatre_id"]] = theatre_obj

        for slot in venue.slots:
            built, s_err = validate_and_build_showtime(
                event_code=code,
                movie_title=movie_title,
                venue_code=theatre_obj["external_theatre_id"],
                venue_name=theatre_obj["name"],
                city=theatre_obj["city"],
                district=district,
                show_date=slot.show_date,
                show_time=slot.show_time,
                format_raw=slot.format,
                language=slot.language,
                price_min=slot.price_min,
                price_max=slot.price_max,
                availability=slot.availability,
                booking_url=url,
                external_show_id=slot.external_show_id,
                screen=slot.screen,
                fetched_at=fetched_at,
                allow_past_dates=allow_past_dates,
            )
            if built:
                collected_shows.append(built)
            else:
                rejected += 1
                errors.append({
                    "stage": "showtime_validation",
                    "error_type": "validation",
                    "url": url,
                    "message": s_err or "Invalid showtime",
                })

    return collected_shows, valid_theatres, errors, rejected, contamination_rejects


def collect_movie_showtimes_for_district(
    request_manager: RequestManager,
    district: DistrictConfig,
    event_code: str,
    movie_title: str,
    *,
    target_dates: Optional[Sequence[str]] = None,
    max_dates: int = 3,
    fetch_all_languages: bool = True,
    allow_past_dates: bool = False,
) -> MovieShowtimeCollectionResult:
    """
    Collects ALL venues, formats, languages, and bookable dates for one movie in one district.
    Uses isolated district session cleanly and checks returned venue locality.
    """
    code = event_code.upper()
    today_iso = kerala_today_iso()
    requested_dates: List[str] = []
    if target_dates:
        for td in target_dates:
            norm = normalize_date_str(td)
            if norm and norm not in requested_dates:
                requested_dates.append(norm)
    if not requested_dates:
        requested_dates = [today_iso]

    first_date = requested_dates[0]
    first_url = build_showtimes_page_url(district, code, first_date.replace("-", "") if target_dates else None)
    outcome = request_manager.fetch(district, first_url, clear_cookies=True)
    fetched_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")

    if not outcome.ok:
        status_map = {
            FetchStatus.HTTP_403_BLOCKED: "blocked",
            FetchStatus.HTTP_429_RATE_LIMITED: "rate_limited",
            FetchStatus.TIMEOUT: "timeout",
        }
        return MovieShowtimeCollectionResult(
            event_code=code,
            district_slug=district.district_slug,
            status=status_map.get(outcome.status, "error"),
            errors=[{
                "stage": "showtime_fetch",
                "error_type": outcome.status.value,
                "url": first_url,
                "message": outcome.error or f"Fetch failed: {outcome.status.value}",
            }],
        )

    state = extract_initial_state(outcome.html)
    if not state:
        return MovieShowtimeCollectionResult(
            event_code=code,
            district_slug=district.district_slug,
            status="parse_error",
            errors=[{
                "stage": "showtime_parse",
                "error_type": "parse_error",
                "url": first_url,
                "message": "HTTP 200 page missing window.__INITIAL_STATE__",
            }],
        )

    all_shows: Dict[tuple, ValidatedShowtime] = {}
    all_theatres: Dict[str, Dict[str, Any]] = {}
    all_errors: List[Dict[str, str]] = []
    total_rejected = 0
    total_contamination = 0
    seen_fetches: set[tuple[str, str]] = set()
    if target_dates:
        seen_fetches.add((code, first_date))

    def _merge(shows: List[ValidatedShowtime], theatres: Dict[str, Dict[str, Any]], errs: List[Dict[str, str]], rej: int, contam: int) -> None:
        nonlocal total_rejected, total_contamination
        total_rejected += rej
        total_contamination += contam
        all_errors.extend(errs)
        for tid, tobj in theatres.items():
            if tid not in all_theatres:
                all_theatres[tid] = tobj
            else:
                merged_fmts = sorted(set((all_theatres[tid].get("formats") or []) + (tobj.get("formats") or [])))
                all_theatres[tid]["formats"] = merged_fmts
        for s in shows:
            key = (s.external_movie_id, s.external_theatre_id, s.show_date, s.show_time, s.language, s.format)
            all_shows[key] = s

    # Parse initial page
    s0, t0, e0, r0, c0 = _collect_page_venues(
        state=state,
        code=code,
        movie_title=movie_title,
        district=district,
        url=first_url,
        requested_date=first_date,
        fetched_at=fetched_at,
        allow_past_dates=allow_past_dates,
    )
    _merge(s0, t0, e0, r0, c0)
    if s0:
        seen_fetches.add((code, s0[0].show_date))

    # Discover additional language / format ET variants cleanly
    variant_codes: List[str] = [code]
    if fetch_all_languages:
        lang_map = extract_language_variant_codes(state)
        for codes_list in lang_map.values():
            for vc in codes_list:
                if vc not in variant_codes:
                    variant_codes.append(vc)

    # Discover all bookable dates exposed in BMS date chips
    chips = extract_bookable_dates(state)
    bookable_isos = [c["iso_date"] for c in chips if c["status"] == "BOOKABLE"]
    if target_dates:
        dates_to_fetch = list(requested_dates)
    elif bookable_isos:
        dates_to_fetch = bookable_isos[: max(1, max_dates)]
    else:
        dates_to_fetch = list(requested_dates)

    partial_failures = 0
    for d_iso in dates_to_fetch:
        d_code = d_iso.replace("-", "")
        for vc in variant_codes:
            if (vc, d_iso) in seen_fetches:
                continue
            seen_fetches.add((vc, d_iso))
            v_url = build_showtimes_page_url(district, vc, d_code)
            v_out = request_manager.fetch(district, v_url, clear_cookies=True)
            v_fetched = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")
            if not v_out.ok:
                partial_failures += 1
                all_errors.append({
                    "stage": "showtime_fetch",
                    "error_type": v_out.status.value,
                    "url": v_url,
                    "message": v_out.error or f"Variant fetch failed ({v_out.status.value})",
                })
                if v_out.status == FetchStatus.HTTP_403_BLOCKED:
                    break
                continue
            v_state = extract_initial_state(v_out.html)
            if not v_state:
                partial_failures += 1
                continue
            sv, tv, ev, rv, cv = _collect_page_venues(
                state=v_state,
                code=vc,
                movie_title=movie_title,
                district=district,
                url=v_url,
                requested_date=d_iso,
                fetched_at=v_fetched,
                allow_past_dates=allow_past_dates,
            )
            _merge(sv, tv, ev, rv, cv)

    shows_list = list(all_shows.values())
    if shows_list and partial_failures == 0 and total_contamination <= len(all_theatres):
        status = "ok_data"
    elif shows_list:
        status = "partial"
    elif partial_failures > 0:
        status = "partial"
    else:
        status = "ok_empty"

    return MovieShowtimeCollectionResult(
        event_code=code,
        district_slug=district.district_slug,
        status=status,
        showtimes=shows_list,
        theatres=all_theatres,
        bookable_dates=bookable_isos or dates_to_fetch,
        errors=all_errors,
        rejected_count=total_rejected,
        contamination_rejects=total_contamination,
    )
