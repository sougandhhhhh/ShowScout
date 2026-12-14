"""Independent District (district) source adapter supporting JSON and HTML fixtures."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, Literal

from bs4 import BeautifulSoup

from .base import AdapterResult, BaseSourceAdapter, normalize_fixture_payload


class DistrictAdapter(BaseSourceAdapter):
    """Isolated District adapter producing ShowScout-compatible dicts."""

    source_name = "district"

    def __init__(
        self,
        *,
        mode: Literal["live", "fixture", "disabled"] = "fixture",
        api_key: str | None = None,
    ) -> None:
        super().__init__(mode=mode)
        self.api_key = api_key if api_key is not None else os.getenv("DISTRICT_API_KEY", "").strip()

    def health_check(self) -> tuple[bool, str]:
        if self.mode == "fixture":
            return True, "fixture mode ready"
        if self.mode == "disabled":
            return True, "disabled"
        if not self.api_key:
            return False, "DISTRICT_API_KEY not configured for direct live partner feed"
        return True, "partner key configured"

    def _load_payload(self, fixture_path: Path) -> dict[str, Any]:
        text = fixture_path.read_text(encoding="utf-8")
        if fixture_path.suffix.lower() in (".html", ".htm"):
            soup = BeautifulSoup(text, "lxml")
            script = soup.find("script", id="__NEXT_DATA__")
            if not script or not script.string:
                raise ValueError(f"Missing __NEXT_DATA__ script in District HTML fixture: {fixture_path}")
            next_data = json.loads(script.string)
            return next_data.get("props", {}).get("pageProps", {})
        return json.loads(text)

    def collect_from_fixture(self, fixture_path: Path, *, today_str: str) -> AdapterResult:
        raw = self._load_payload(fixture_path)
        return normalize_fixture_payload(raw, source_name=self.source_name, today_str=today_str)

    def collect_live(self, *, today_str: str) -> AdapterResult:
        if not self.api_key:
            raise RuntimeError("DISTRICT_API_KEY is not configured; use fixture mode or seats.movie pipeline.")
        raise NotImplementedError("Direct District partner API URL not configured.")
