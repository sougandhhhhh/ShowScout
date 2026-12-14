"""Base adapter contract with isolated error handling and SourceHealthReport tracking."""

from __future__ import annotations

import hashlib
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from engine.time_utils import to_ist_iso
from models import SourceHealthReport, utc_now_iso
from seats_parsers import _normalize_cbfc, _normalize_likes_and_rating, _normalize_movie_status


def normalize_fixture_payload(
    raw: dict[str, Any],
    *,
    source_name: str,
    today_str: str,
) -> AdapterResult:
    """Normalize a standard source fixture dict into an AdapterResult."""
    theatres: list[dict[str, Any]] = []
    movies: list[dict[str, Any]] = []
    showtimes: list[dict[str, Any]] = []
    rejected = 0

    for t in raw.get("theatres") or []:
        tid = str(t.get("theatre_id") or t.get("cinema_id") or "").strip()
        name = str(t.get("name") or "").strip()
        if not tid or not name:
            rejected += 1
            continue
        theatres.append(
            {
                "theatre_id": tid,
                "name": name,
                "raw_names": list(t.get("raw_names") or [name]),
                "primary_city_slug": str(t.get("primary_city_slug") or "kochi").strip().lower(),
                "address": t.get("address"),
                "latitude": t.get("latitude"),
                "longitude": t.get("longitude"),
                "screen_count": t.get("screen_count") or 1,
                "amenities": list(t.get("amenities") or []),
                "logo_url": t.get("logo_url"),
                "local_logo_path": t.get("local_logo_path"),
                "source_ids": {source_name: tid},
            }
        )

    for m in raw.get("movies") or []:
        mid = str(m.get("movie_id") or "").strip()
        title = str(m.get("title") or "").strip()
        if not mid or not title:
            rejected += 1
            continue
        rev_rating, likes_txt = _normalize_likes_and_rating(m.get("rating_text") or m.get("likes_text"))
        rel_date = m.get("release_date")
        movies.append(
            {
                "movie_id": mid,
                "title": title,
                "languages": list(m.get("languages") or ["Malayalam"]),
                "genres": list(m.get("genres") or []),
                "cbfc_rating": _normalize_cbfc(m.get("cbfc_rating") or m.get("certificate")),
                "runtime_minutes": m.get("runtime_minutes"),
                "release_date": rel_date,
                "status": m.get("status") or _normalize_movie_status(rel_date, today_str),
                "review_rating": rev_rating,
                "likes_text": likes_txt or m.get("likes_text"),
                "synopsis": m.get("synopsis"),
                "poster_url": m.get("poster_url"),
                "tmdb_id": m.get("tmdb_id"),
                "cast_crew": list(m.get("cast_crew") or []),
            }
        )

    for s in raw.get("showtimes") or []:
        tid = str(s.get("theatre_id") or "").strip()
        mid = str(s.get("movie_id") or "").strip()
        date_s = str(s.get("date") or "").strip()
        time_s = str(s.get("show_time") or "").strip()
        start_at = s.get("start_at") or to_ist_iso(date_s, time_s)
        if not tid or not mid or not date_s or not time_s or not start_at:
            rejected += 1
            continue
        screen_name = s.get("screen_name") or "SCREEN 1"
        sid_in = f"{tid}|{mid}|{date_s}|{time_s}|{screen_name}"
        show_id = s.get("show_id") or hashlib.sha1(sid_in.encode("utf-8")).hexdigest()
        price = s.get("price")
        prices = {source_name: int(price)} if price is not None else dict(s.get("prices") or {})
        status_val = s.get("status_value") or "available"
        status_map = dict(s.get("status") or {source_name: status_val})
        urls = dict(
            s.get("booking_urls") or ({source_name: s["booking_url"]} if s.get("booking_url") else {})
        )
        p_vals = list(prices.values())
        showtimes.append(
            {
                "show_id": show_id,
                "date": date_s,
                "show_time": time_s,
                "start_at": start_at,
                "theatre_id": tid,
                "movie_id": mid,
                "language": s.get("language") or "Malayalam",
                "screen_format": s.get("screen_format") or "2D",
                "audio_projection_tags": list(s.get("audio_projection_tags") or []),
                "screen_name": screen_name,
                "prices": prices,
                "price_min": min(p_vals) if p_vals else None,
                "price_max": max(p_vals) if p_vals else None,
                "status": status_map,
                "booking_urls": urls,
            }
        )

    total = len(theatres) + len(movies) + len(showtimes)
    return AdapterResult(
        source=source_name,
        theatres=theatres,
        movies=movies,
        showtimes=showtimes,
        health=SourceHealthReport(
            source=source_name,
            mode="fixture",
            healthy=True,
            records_collected=total,
            records_rejected=rejected,
        ),
    )


@dataclass
class AdapterResult:
    """Normalized output returned by a single source adapter."""

    source: str
    theatres: list[dict[str, Any]] = field(default_factory=list)
    movies: list[dict[str, Any]] = field(default_factory=list)
    showtimes: list[dict[str, Any]] = field(default_factory=list)
    health: SourceHealthReport = field(default_factory=lambda: SourceHealthReport(source="unknown"))


class BaseSourceAdapter(ABC):
    """Abstract base class for independent ShowScout data sources."""

    source_name: str = "base"

    def __init__(self, *, mode: Literal["live", "fixture", "disabled"] = "fixture") -> None:
        self.mode = mode

    @abstractmethod
    def health_check(self) -> tuple[bool, str]:
        """Check whether the source configuration/credentials are ready."""

    @abstractmethod
    def collect_from_fixture(self, fixture_path: Path, *, today_str: str) -> AdapterResult:
        """Parse and normalize records from a local offline HTML or JSON fixture."""

    def collect_live(self, *, today_str: str) -> AdapterResult:
        """Collect records from an authorized live endpoint (override per adapter)."""
        raise NotImplementedError(f"{self.source_name} live collection requires authorized credentials or endpoint")

    def run_isolated(self, *, today_str: str, fixture_path: Path | None = None) -> AdapterResult:
        """Execute adapter safely so failures never crash other sources or the pipeline."""
        t0 = time.monotonic()
        if self.mode == "disabled":
            return AdapterResult(
                source=self.source_name,
                health=SourceHealthReport(
                    source=self.source_name,
                    mode="disabled",
                    healthy=True,
                    duration_seconds=0.0,
                ),
            )
        try:
            if self.mode == "fixture" or fixture_path is not None:
                if fixture_path is None:
                    raise FileNotFoundError(f"Fixture path required for {self.source_name} in fixture mode")
                res = self.collect_from_fixture(fixture_path, today_str=today_str)
            else:
                res = self.collect_live(today_str=today_str)
            res.health.duration_seconds = round(time.monotonic() - t0, 3)
            res.health.last_success_at = utc_now_iso()
            res.health.healthy = True
            return res
        except Exception as exc:
            return AdapterResult(
                source=self.source_name,
                health=SourceHealthReport(
                    source=self.source_name,
                    mode=self.mode,
                    healthy=False,
                    duration_seconds=round(time.monotonic() - t0, 3),
                    last_failure_at=utc_now_iso(),
                    error=str(exc),
                ),
            )
