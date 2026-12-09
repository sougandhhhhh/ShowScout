"""Showtime validation and normalization layer before DB persistence."""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Optional

from ..config.districts import DistrictConfig
from ..core.parser import extract_screen_and_sound, kerala_today_iso, normalize_date_str, normalize_time_24h
from .pricing_extractor import normalize_pricing

FORMAT_SLUG_PATTERNS = (
    (re.compile(r"imax\s*3d", re.I), "IMAX 3D"),
    (re.compile(r"imax", re.I), "IMAX"),
    (re.compile(r"4dx", re.I), "4DX"),
    (re.compile(r"dolby\s*atmos|atmos", re.I), "Dolby Atmos"),
    (re.compile(r"3d", re.I), "3D"),
    (re.compile(r"4k|laser|rgb", re.I), "4K Laser"),
    (re.compile(r"2d", re.I), "2D"),
)


def canonical_format(raw_format: Optional[str]) -> tuple[str, str]:
    raw = str(raw_format or "2D").strip() or "2D"
    for pat, label in FORMAT_SLUG_PATTERNS:
        if pat.search(raw):
            return label, raw
    return raw, raw


@dataclass(frozen=True)
class ValidatedShowtime:
    external_movie_id: str
    movie_title: str
    external_theatre_id: str
    theatre_name: str
    district: str
    district_slug: str
    city: str
    show_date: str
    show_time: str
    format: str
    format_raw: str
    language: str
    price_min: Optional[float]
    price_max: Optional[float]
    currency: str
    seat_availability: Optional[str]
    booking_url: str
    external_show_id: Optional[str]
    screen: Optional[str]
    fetched_at: str
    sound_format: Optional[str] = None
    screen_information_status: str = "unavailable"


def validate_and_build_showtime(
    *,
    event_code: str,
    movie_title: str,
    venue_code: str,
    venue_name: str,
    city: str,
    district: DistrictConfig,
    show_date: str,
    show_time: str,
    format_raw: Optional[str],
    language: Optional[str],
    price_min: Optional[float],
    price_max: Optional[float],
    availability: Optional[str],
    booking_url: str,
    external_show_id: Optional[str],
    screen: Optional[str],
    fetched_at: str,
    allow_past_dates: bool = False,
) -> tuple[Optional[ValidatedShowtime], Optional[str]]:
    code = str(event_code or "").strip().upper()
    if not re.fullmatch(r"ET\d{4,}", code):
        return None, f"Invalid movie event_code: {code!r}"

    tcode = str(venue_code or "").strip().upper()
    if not tcode or not str(venue_name or "").strip():
        return None, "Missing theatre identifier or name"

    iso_date = normalize_date_str(show_date)
    if not iso_date:
        return None, f"Invalid show date: {show_date!r}"

    if not allow_past_dates and iso_date < kerala_today_iso():
        return None, f"Stale past show date rejected: {iso_date}"

    t24 = normalize_time_24h(show_time)
    if not t24:
        return None, f"Invalid show time: {show_time!r}"

    fmt_clean, fmt_raw = canonical_format(format_raw)
    lang_clean = str(language or "").strip() or "Malayalam"
    pricing = normalize_pricing(price_min, price_max, availability)
    clean_screen, sound_fmt, screen_status = extract_screen_and_sound(screen, fmt_raw, venue_name)
    b_url = str(booking_url or "").strip()
    if b_url and not (b_url.startswith("https://") or b_url.startswith("http://")):
        return None, f"Invalid booking URL scheme: {b_url!r}"

    return ValidatedShowtime(
        external_movie_id=code,
        movie_title=movie_title.strip(),
        external_theatre_id=tcode,
        theatre_name=venue_name.strip(),
        district=district.district,
        district_slug=district.district_slug,
        city=city.strip() or district.city,
        show_date=iso_date,
        show_time=t24,
        format=fmt_clean,
        format_raw=fmt_raw,
        language=lang_clean,
        price_min=pricing.price_min,
        price_max=pricing.price_max,
        currency=pricing.currency,
        seat_availability=pricing.availability,
        booking_url=b_url,
        external_show_id=external_show_id,
        screen=clean_screen,
        fetched_at=fetched_at,
        sound_format=sound_fmt,
        screen_information_status=screen_status,
    ), None
