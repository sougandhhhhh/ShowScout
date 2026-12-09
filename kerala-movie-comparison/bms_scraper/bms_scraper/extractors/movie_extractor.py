"""Movie detail extractor & enrichment from BookMyShow movie detail HTML."""
from __future__ import annotations

import re
from typing import Any, Dict, Optional

from ..config.districts import DistrictConfig
from ..core.error_handler import FetchStatus
from ..core.parser import BASE_URL, extract_initial_state, parse_movie_details
from ..core.request_manager import RequestManager
from .metadata_extractor import sanitize_movie_metadata


def enrich_movie_from_bms(
    request_manager: RequestManager,
    district: DistrictConfig,
    movie_summary: Dict[str, Any],
) -> tuple[Dict[str, Any], Optional[str]]:
    """
    Fetches full movie metadata via `/movies/{bms_slug}/{slug}/{ET}` and merges with listing card.
    Returns `(merged_dict, error_message_or_none)`. Never raises or fabricates fields.
    """
    code = str(movie_summary.get("event_code") or "").strip().upper()
    if not re.fullmatch(r"ET\d{4,}", code):
        return sanitize_movie_metadata(movie_summary), f"Invalid movie code: {code}"

    slug = str(movie_summary.get("slug") or "movie").strip("/") or "movie"
    url = str(movie_summary.get("detail_url") or f"{BASE_URL}/movies/{district.bms_slug}/{slug}/{code}")
    outcome = request_manager.fetch(district, url, clear_cookies=True)
    if not outcome.ok:
        return sanitize_movie_metadata(movie_summary), outcome.error or f"Status {outcome.status.value}"

    state = extract_initial_state(outcome.html)
    if not state:
        return sanitize_movie_metadata(movie_summary), "Missing window.__INITIAL_STATE__ on movie detail page"

    details = parse_movie_details(state, code)
    merged = dict(movie_summary)
    for key in (
        "title",
        "original_title",
        "synopsis",
        "duration",
        "release_date",
        "censor_rating",
        "rating_score",
        "rating_votes",
        "poster_url",
        "banner_url",
        "trailers",
        "cast",
        "crew",
    ):
        if details.get(key):
            merged[key] = details[key]
    merged["languages"] = sorted(set((merged.get("languages") or []) + (details.get("languages") or [])))
    merged["genres"] = sorted(set((merged.get("genres") or []) + (details.get("genres") or [])))
    merged["detail_url"] = url
    return sanitize_movie_metadata(merged), None
