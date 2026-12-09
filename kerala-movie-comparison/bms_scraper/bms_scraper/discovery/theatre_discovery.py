"""District theatre enrichment & deduplication pipeline."""
from __future__ import annotations

from typing import Any, Dict, List, Optional

from ..config.districts import DistrictConfig
from ..core.request_manager import RequestManager
from ..extractors.theatre_extractor import enrich_theatre_from_bms


def enrich_discovered_theatres(
    request_manager: RequestManager,
    district: DistrictConfig,
    theatres_by_code: Dict[str, Dict[str, Any]],
    *,
    existing_coords_codes: Optional[set[str]] = None,
    max_enrich: int = 25,
) -> tuple[Dict[str, Dict[str, Any]], List[Dict[str, str]]]:
    """
    Enriches newly discovered theatres (or those missing GPS coordinates/address)
    via BMS venue detail pages cleanly inside the district's isolated session.
    """
    enriched: Dict[str, Dict[str, Any]] = {}
    errors: List[Dict[str, str]] = []
    have_coords = existing_coords_codes or set()
    fetched_count = 0

    for code, venue in theatres_by_code.items():
        if code in have_coords and venue.get("address"):
            enriched[code] = venue
            continue
        if max_enrich >= 0 and fetched_count >= max_enrich:
            enriched[code] = venue
            continue

        fetched_count += 1
        updated, err = enrich_theatre_from_bms(
            request_manager,
            district,
            code,
            venue["name"],
            formats=venue.get("formats"),
        )
        if updated:
            enriched[code] = updated
        else:
            enriched[code] = venue
        if err:
            errors.append({
                "stage": "theatre_enrichment",
                "error_type": "metadata_partial",
                "url": venue.get("detail_url", ""),
                "message": f"{venue['name']} ({code}): {err}",
            })

    return enriched, errors
