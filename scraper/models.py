"""Pydantic v2 schemas for ShowScout (showscout_data.json)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field


def utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format."""
    return datetime.now(timezone.utc).isoformat()


CbfcRating = Literal["U", "UA", "A"]
MovieStatus = Literal["now_showing", "coming_soon", "re_release"]
ShowStatusValue = Literal["available", "fast_filling", "sold_out"]


class ShowScoutCity(BaseModel):
    city_slug: str
    city_name: str
    district: str
    latitude: Optional[float] = None
    longitude: Optional[float] = None


class ShowScoutTheatre(BaseModel):
    theatre_id: str
    name: str
    raw_names: list[str] = Field(default_factory=list)
    primary_city_slug: str
    address: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    screen_count: Optional[int] = Field(default=None, ge=1)
    amenities: list[str] = Field(default_factory=list)
    logo_url: Optional[str] = None
    local_logo_path: Optional[str] = None
    source_ids: dict[str, str] = Field(default_factory=dict)


class CastCrewMember(BaseModel):
    name: str
    role: str
    kind: Literal["cast", "crew"] = "cast"
    profile_url: Optional[str] = None


class ShowScoutMovie(BaseModel):
    movie_id: str
    title: str
    languages: list[str] = Field(default_factory=list)
    genres: list[str] = Field(default_factory=list)
    cbfc_rating: Optional[CbfcRating] = None
    runtime_minutes: Optional[int] = None
    release_date: Optional[str] = None
    status: MovieStatus = "now_showing"
    review_rating: Optional[str] = None
    likes_text: Optional[str] = None
    synopsis: Optional[str] = None
    poster_url: Optional[str] = None
    tmdb_id: Optional[int] = None
    cast_crew: list[CastCrewMember] = Field(default_factory=list)


class ShowScoutShowtime(BaseModel):
    show_id: str
    date: str
    show_time: str
    start_at: str
    theatre_id: str
    movie_id: str
    language: str
    screen_format: str
    audio_projection_tags: list[str] = Field(default_factory=list)
    screen_name: Optional[str] = None
    prices: dict[str, int] = Field(default_factory=dict)
    price_min: Optional[int] = None
    price_max: Optional[int] = None
    status: dict[str, ShowStatusValue] = Field(default_factory=dict)
    booking_urls: dict[str, str] = Field(default_factory=dict)
    scraped_at: str = Field(default_factory=utc_now_iso)


class ShowScoutPayload(BaseModel):
    generated_at: str = Field(default_factory=utc_now_iso)
    cities: list[ShowScoutCity] = Field(default_factory=list)
    theatres: list[ShowScoutTheatre] = Field(default_factory=list)
    movies: list[ShowScoutMovie] = Field(default_factory=list)
    showtimes: list[ShowScoutShowtime] = Field(default_factory=list)


class SourceHealthReport(BaseModel):
    source: str
    mode: Literal["live", "fixture", "disabled"] = "live"
    healthy: bool = True
    records_collected: int = 0
    records_rejected: int = 0
    duplicates_merged: int = 0
    duration_seconds: float = 0.0
    last_success_at: Optional[str] = None
    last_failure_at: Optional[str] = None
    error: Optional[str] = None


class SyncRunSummary(BaseModel):
    run_id: str
    started_at: str
    finished_at: str
    duration_seconds: float
    total_cities: int = 0
    total_theatres: int = 0
    total_movies: int = 0
    total_showtimes: int = 0
    sources: list[SourceHealthReport] = Field(default_factory=list)
