"""Independent BookMyShow (bms) source adapter with fixture and live support."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Literal

from models import SourceHealthReport

from .base import AdapterResult, BaseSourceAdapter, normalize_fixture_payload


class BookMyShowAdapter(BaseSourceAdapter):
    """Isolated BookMyShow adapter producing ShowScout-compatible dicts."""

    source_name = "bms"

    def __init__(
        self,
        *,
        mode: Literal["live", "fixture", "disabled"] = "fixture",
        api_key: str | None = None,
        region_code: str | None = None,
    ) -> None:
        super().__init__(mode=mode)
        self.api_key = api_key if api_key is not None else os.getenv("BMS_API_KEY", "").strip()
        self.region_code = region_code or os.getenv("BMS_REGION_CODE", "KOCH").strip() or "KOCH"

    def health_check(self) -> tuple[bool, str]:
        if self.mode == "fixture":
            return True, "fixture mode ready"
        if self.mode == "disabled":
            return True, "disabled"
        if self.api_key:
            return True, f"partner key configured (region={self.region_code})"
        return True, f"public discover upcoming mode ready (region={self.region_code}); partner key unset"

    def collect_from_fixture(self, fixture_path: Path, *, today_str: str) -> AdapterResult:
        raw = json.loads(fixture_path.read_text(encoding="utf-8"))
        return normalize_fixture_payload(raw, source_name=self.source_name, today_str=today_str)

    def collect_live(self, *, today_str: str) -> AdapterResult:
        from run_kerala_scrape import _fetch_coming_soon_from_bms_kochi

        movies = _fetch_coming_soon_from_bms_kochi(today_str)
        return AdapterResult(
            source=self.source_name,
            movies=movies,
            health=SourceHealthReport(
                source=self.source_name,
                mode="live",
                healthy=True,
                records_collected=len(movies),
            ),
        )
