"""Automatic movie discovery across Kerala districts (zero hardcoded ET IDs)."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

from ..config.districts import DistrictConfig
from ..core.error_handler import FetchStatus
from ..core.parser import BASE_URL, extract_initial_state, parse_explore_movies
from ..core.request_manager import RequestManager


@dataclass
class DistrictMovieDiscoveryResult:
    district_slug: str
    bms_slug: str
    status: str  # ok_data | ok_empty | blocked | rate_limited | timeout | network_error | http_error | parse_error
    movies: List[Dict[str, Any]] = field(default_factory=list)
    error: Optional[str] = None
    url: str = ""


def discover_movies_for_district(
    request_manager: RequestManager,
    district: DistrictConfig,
    *,
    include_upcoming: bool = False,
    limit: int = 30,
) -> DistrictMovieDiscoveryResult:
    """
    Discovers currently listed BMS movies (and optionally upcoming) in `district`
    using that district's isolated session. Never swallows HTTP/block errors.
    """
    urls = [f"{BASE_URL}/explore/movies-{district.bms_slug}"]
    if include_upcoming:
        urls.append(f"{BASE_URL}/explore/upcoming-movies-{district.bms_slug}")

    merged: Dict[str, Dict[str, Any]] = {}
    last_error: Optional[str] = None
    first_url = urls[0]

    for url in urls:
        outcome = request_manager.fetch(district, url, clear_cookies=True)
        if not outcome.ok:
            status_map = {
                FetchStatus.HTTP_403_BLOCKED: "blocked",
                FetchStatus.HTTP_429_RATE_LIMITED: "rate_limited",
                FetchStatus.TIMEOUT: "timeout",
                FetchStatus.NETWORK_ERROR: "network_error",
            }
            mapped = status_map.get(outcome.status, "http_error")
            return DistrictMovieDiscoveryResult(
                district_slug=district.district_slug,
                bms_slug=district.bms_slug,
                status=mapped if not merged else "ok_data",
                movies=list(merged.values())[:limit],
                error=outcome.error,
                url=url,
            )

        state = extract_initial_state(outcome.html)
        parsed = parse_explore_movies(state, outcome.html, district.bms_slug)
        if not parsed and state is None and "itemList" not in outcome.html:
            last_error = "HTML returned HTTP 200 without __INITIAL_STATE__ or ld+json"
            if not merged:
                return DistrictMovieDiscoveryResult(
                    district_slug=district.district_slug,
                    bms_slug=district.bms_slug,
                    status="parse_error",
                    movies=[],
                    error=last_error,
                    url=url,
                )
        for m in parsed:
            code = m["event_code"]
            if code not in merged:
                m["discovered_districts"] = [district.district_slug]
                merged[code] = m
            elif district.district_slug not in merged[code].get("discovered_districts", []):
                merged[code]["discovered_districts"].append(district.district_slug)

    movies_list = list(merged.values())[:limit] if limit > 0 else list(merged.values())
    return DistrictMovieDiscoveryResult(
        district_slug=district.district_slug,
        bms_slug=district.bms_slug,
        status="ok_data" if movies_list else "ok_empty",
        movies=movies_list,
        error=last_error,
        url=first_url,
    )
