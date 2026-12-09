"""
Strict per-district HTTP session isolation manager.

Fixes region-cookie bleed where querying Trivandrum after Kochi on a shared
Session caused BookMyShow to serve Kochi venues using stale regional cookies.
Each district worker receives its own isolated `requests.Session` instance, never
shared across districts or concurrent worker threads, with explicit refresh on
expired/stale sessions and zero credential/cookie leakage in logs.
"""
from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from typing import Callable, Dict, Optional
import requests

from ..config.districts import DistrictConfig


@dataclass
class DistrictSessionContext:
    district_slug: str
    bms_slug: str
    session: requests.Session
    created_at: float = field(default_factory=time.monotonic)
    request_count: int = 0
    refresh_count: int = 0
    _lock: threading.Lock = field(default_factory=threading.Lock)

    def clear_cookies(self) -> None:
        self.session.cookies.clear()


class DistrictSessionManager:
    """Manages strictly isolated per-district requests.Session instances."""

    def __init__(
        self,
        headers: Dict[str, str],
        session_ttl_sec: float = 900.0,
        session_factory: Optional[Callable[[], requests.Session]] = None,
    ) -> None:
        self._base_headers = dict(headers)
        self._session_ttl_sec = max(30.0, float(session_ttl_sec))
        self._session_factory = session_factory or requests.Session
        self._contexts: Dict[str, DistrictSessionContext] = {}
        self._registry_lock = threading.Lock()

    def _build_session(self, district: DistrictConfig) -> requests.Session:
        sess = self._session_factory()
        sess.headers.update(self._base_headers)
        # Scope Referer to the specific district slug so BMS initializes the right hub
        sess.headers["Referer"] = f"https://in.bookmyshow.com/explore/movies-{district.bms_slug}"
        return sess

    def get_context(self, district: DistrictConfig) -> DistrictSessionContext:
        key = district.district_slug
        with self._registry_lock:
            ctx = self._contexts.get(key)
            now = time.monotonic()
            if ctx is None:
                ctx = DistrictSessionContext(
                    district_slug=key,
                    bms_slug=district.bms_slug,
                    session=self._build_session(district),
                )
                self._contexts[key] = ctx
            elif (now - ctx.created_at) > self._session_ttl_sec:
                self._refresh_context_unlocked(ctx, district)
            return ctx

    def _refresh_context_unlocked(self, ctx: DistrictSessionContext, district: DistrictConfig) -> DistrictSessionContext:
        try:
            ctx.session.close()
        except Exception:
            pass
        ctx.session = self._build_session(district)
        ctx.created_at = time.monotonic()
        ctx.request_count = 0
        ctx.refresh_count += 1
        return ctx

    def refresh_district_session(self, district: DistrictConfig) -> DistrictSessionContext:
        """Closes and replaces a district's session cleanly without affecting any sibling district."""
        with self._registry_lock:
            ctx = self._contexts.get(district.district_slug)
            if ctx is None:
                return self.get_context(district)
            return self._refresh_context_unlocked(ctx, district)

    def ensure_isolated_before_request(self, district: DistrictConfig, *, reset_cookies: bool = True) -> DistrictSessionContext:
        """
        Ensures the returned Session belongs exclusively to `district` and optionally
        clears transient regional cookies before a cross-page fetch inside that district.
        """
        ctx = self.get_context(district)
        if reset_cookies:
            with ctx._lock:
                ctx.clear_cookies()
        return ctx

    def close_all(self) -> None:
        with self._registry_lock:
            for ctx in self._contexts.values():
                try:
                    ctx.session.close()
                except Exception:
                    pass
            self._contexts.clear()
