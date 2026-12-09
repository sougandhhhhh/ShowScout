"""Theatre detail extractor, district validation & GPS coordinate enrichment."""
from __future__ import annotations

import re
from typing import Any, Dict, Optional

from ..config.districts import DEFAULT_KERALA_DISTRICTS, DistrictConfig, validate_venue_belongs_to_district
from ..core.parser import BASE_URL, extract_initial_state, parse_venue_details
from ..core.request_manager import RequestManager


def build_theatre_detail_url(district: DistrictConfig, venue_code: str) -> str:
    return f"{BASE_URL}/buytickets/a-{district.bms_slug}/cinema-{district.bms_slug}-{venue_code.upper()}-MT"


def extract_and_validate_theatre(
    raw_venue_code: str,
    raw_venue_name: str,
    target_district: DistrictConfig,
    *,
    address: Optional[str] = None,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
    facilities: Optional[list[str]] = None,
    formats: Optional[list[str]] = None,
) -> tuple[Optional[Dict[str, Any]], Optional[str]]:
    code = str(raw_venue_code or "").strip().upper()
    name = str(raw_venue_name or "").strip()
    if not code or not name:
        return None, "Missing venue_code or venue_name"

    ok, reason = validate_venue_belongs_to_district(
        name,
        address,
        target_district,
        DEFAULT_KERALA_DISTRICTS,
        lat=latitude,
        lng=longitude,
    )
    if not ok:
        return None, reason

    # Infer clean locality/city token from "Theatre Name: Mall, Locality" or ": City"
    city_name = target_district.city
    if ":" in name:
        suffix = name.split(":")[-1].strip()
        candidate = suffix.split(",")[-1].strip() if "," in suffix else suffix
        if candidate and len(candidate) <= 32:
            city_name = candidate

    return {
        "external_theatre_id": code,
        "name": name,
        "district": target_district.district,
        "district_slug": target_district.district_slug,
        "city": city_name,
        "address": address,
        "latitude": latitude,
        "longitude": longitude,
        "facilities": list(facilities or []),
        "formats": list(formats or []),
        "detail_url": build_theatre_detail_url(target_district, code),
    }, None


def enrich_theatre_from_bms(
    request_manager: RequestManager,
    district: DistrictConfig,
    venue_code: str,
    venue_name: str,
    formats: Optional[list[str]] = None,
) -> tuple[Optional[Dict[str, Any]], Optional[str]]:
    url = build_theatre_detail_url(district, venue_code)
    outcome = request_manager.fetch(district, url, clear_cookies=True)
    if not outcome.ok:
        # Return basic validated venue even when metadata detail fetch fails
        base_theatre, reason = extract_and_validate_theatre(venue_code, venue_name, district, formats=formats)
        return base_theatre, outcome.error or reason

    state = extract_initial_state(outcome.html)
    details = parse_venue_details(state, venue_code) if state else None
    if not details:
        base_theatre, reason = extract_and_validate_theatre(venue_code, venue_name, district, formats=formats)
        return base_theatre, reason or "Venue detail widget missing"

    return extract_and_validate_theatre(
        details["venue_code"],
        details["venue_name"] or venue_name,
        district,
        address=details.get("address"),
        latitude=details.get("latitude"),
        longitude=details.get("longitude"),
        facilities=details.get("facilities"),
        formats=formats,
    )
