"""Independent TMDB enrichment adapter wrapping tmdb_enricher.py."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Literal

from models import SourceHealthReport
from tmdb_enricher import enrich_movies_with_tmdb

from .base import AdapterResult, BaseSourceAdapter


class TmdbAdapter(BaseSourceAdapter):
    """Enriches movie dicts with TMDB IDs, synopses, and cast/crew."""

    source_name = "tmdb"

    def __init__(
        self,
        *,
        mode: Literal["live", "fixture", "disabled"] = "live",
        api_key: str | None = None,
    ) -> None:
        super().__init__(mode=mode)
        self.api_key = api_key if api_key is not None else os.getenv("TMDB_API_KEY", "").strip()

    def health_check(self) -> tuple[bool, str]:
        if self.mode == "disabled":
            return True, "disabled"
        if not self.api_key:
            return False, "TMDB_API_KEY not configured"
        return True, "TMDB_API_KEY configured (DoH+SNI fallback enabled)"

    def enrich(self, movies: list[dict[str, Any]]) -> tuple[int, int]:
        return enrich_movies_with_tmdb(movies, api_key=self.api_key or None)

    def collect_from_fixture(self, fixture_path: Path, *, today_str: str) -> AdapterResult:
        return AdapterResult(
            source=self.source_name,
            health=SourceHealthReport(source=self.source_name, mode="fixture", healthy=True),
        )
