"""Movie metadata enrichment & field sanitization without inventing missing values."""
from __future__ import annotations

import re
from typing import Any, Dict, List


def sanitize_movie_metadata(raw: Dict[str, Any]) -> Dict[str, Any]:
    event_code = str(raw.get("event_code") or "").strip().upper()
    if not re.fullmatch(r"ET\d{4,}", event_code):
        raise ValueError(f"Invalid BookMyShow event_code: {event_code!r}")

    languages: List[str] = []
    seen_langs: set[str] = set()
    for l in raw.get("languages") or []:
        clean = str(l).strip()
        if clean and clean.lower() not in seen_langs:
            seen_langs.add(clean.lower())
            languages.append(clean)

    genres: List[str] = []
    seen_genres: set[str] = set()
    for g in raw.get("genres") or []:
        clean = str(g).strip()
        if clean and clean.lower() not in seen_genres:
            seen_genres.add(clean.lower())
            genres.append(clean)

    return {
        "event_code": event_code,
        "title": str(raw.get("title") or "").strip() or None,
        "original_title": str(raw.get("original_title") or "").strip() or None,
        "synopsis": str(raw.get("synopsis") or "").strip() or None,
        "duration": str(raw.get("duration") or "").strip() or None,
        "release_date": str(raw.get("release_date") or "").strip() or None,
        "censor_rating": str(raw.get("censor_rating") or "").strip() or None,
        "rating_score": float(raw["rating_score"]) if raw.get("rating_score") is not None else None,
        "rating_votes": str(raw.get("rating_votes") or "").strip() or None,
        "languages": languages,
        "genres": genres,
        "poster_url": str(raw.get("poster_url") or "").strip() or None,
        "banner_url": str(raw.get("banner_url") or "").strip() or None,
        "trailers": list(raw.get("trailers") or []),
        "cast": list(raw.get("cast") or []),
        "crew": list(raw.get("crew") or []),
        "detail_url": str(raw.get("detail_url") or "").strip() or None,
    }
