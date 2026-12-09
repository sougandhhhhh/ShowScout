"""Normalization & deduplication helpers shared across BMS repositories."""
from __future__ import annotations

import re

STOPWORDS = {
    "cinema", "cinemas", "theatre", "theater", "multiplex", "cineplex",
    "4k", "atmos", "dolby", "laser", "rgb", "3d", "2d", "imax",
}


def normalize_name(value: str) -> str:
    clean = re.sub(r"\([^)]*\)", " ", str(value or "").lower())
    clean = clean.replace("&", " and ")
    clean = re.sub(r"[^a-z0-9\s]+", " ", clean)
    return re.sub(r"\s+", " ", clean).strip()


def normalize_slug(value: str) -> str:
    return re.sub(r"^-+|-+$", "", re.sub(r"[^a-z0-9]+", "-", str(value or "").lower()))


def showtime_natural_key(
    *,
    platform_id: int,
    theatre_id: int,
    movie_id: int,
    show_date: str,
    show_time: str,
    language: str,
    format_name: str,
) -> tuple:
    return (
        platform_id,
        theatre_id,
        movie_id,
        show_date,
        show_time,
        (language or "").strip(),
        (format_name or "").strip(),
    )
