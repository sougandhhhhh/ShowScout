"""
HTTP Request Manager combining per-district session isolation, rate limiting,
bounded exponential-backoff retries, and honest failure reporting.
"""
from __future__ import annotations

import threading
from dataclasses import dataclass
from typing import Optional
import requests

from ..config.districts import DistrictConfig
from .error_handler import FetchOutcome, FetchStatus, is_challenge_response
from .rate_limiter import RateLimiter
from .retry_manager import RetryPolicy
from .session_manager import DistrictSessionManager


@dataclass
class RequestStats:
    total_requests: int = 0
    successful_requests: int = 0
    failed_requests: int = 0
    retries: int = 0
    blocked_requests: int = 0
    rate_limited_requests: int = 0
    timeouts: int = 0


class RequestManager:
    def __init__(
        self,
        session_manager: DistrictSessionManager,
        rate_limiter: RateLimiter,
        retry_policy: RetryPolicy,
        timeout_sec: int = 15,
    ) -> None:
        self.sessions = session_manager
        self.rate_limiter = rate_limiter
        self.retry_policy = retry_policy
        self.timeout_sec = max(3, int(timeout_sec))
        self.stats = RequestStats()
        self._stats_lock = threading.Lock()
        self._stopped = threading.Event()

    def stop(self) -> None:
        self._stopped.set()

    def reset_stats(self) -> RequestStats:
        with self._stats_lock:
            snap = RequestStats(**self.stats.__dict__)
            self.stats = RequestStats()
            return snap

    def _inc(self, field: str, delta: int = 1) -> None:
        with self._stats_lock:
            setattr(self.stats, field, getattr(self.stats, field) + delta)

    def fetch(self, district: DistrictConfig, url: str, *, clear_cookies: bool = True) -> FetchOutcome:
        if self._stopped.is_set():
            return FetchOutcome(
                status=FetchStatus.NETWORK_ERROR,
                url=url,
                district_slug=district.district_slug,
                error="Scraper shutdown requested",
            )

        attempt = 0
        retries_used = 0
        last_outcome: Optional[FetchOutcome] = None

        while True:
            ctx = self.sessions.ensure_isolated_before_request(district, reset_cookies=clear_cookies)
            self.rate_limiter.wait()
            self._inc("total_requests")

            try:
                with ctx._lock:
                    ctx.request_count += 1
                    resp = ctx.session.get(url, timeout=self.timeout_sec, allow_redirects=True)
                body = resp.text or ""
                code = resp.status_code

                if code == 429:
                    self._inc("rate_limited_requests")
                    self._inc("failed_requests")
                    outcome = FetchOutcome(
                        status=FetchStatus.HTTP_429_RATE_LIMITED,
                        url=url,
                        final_url=str(getattr(resp, "url", url)),
                        district_slug=district.district_slug,
                        http_status=code,
                        retries_used=retries_used,
                        error="HTTP 429 rate-limited by upstream",
                    )
                elif is_challenge_response(code, body):
                    self._inc("blocked_requests")
                    self._inc("failed_requests")
                    outcome = FetchOutcome(
                        status=FetchStatus.HTTP_403_BLOCKED,
                        url=url,
                        final_url=str(getattr(resp, "url", url)),
                        district_slug=district.district_slug,
                        http_status=code,
                        retries_used=retries_used,
                        error=f"HTTP {code} blocked / Cloudflare challenge (no evasion attempted)",
                    )
                elif 200 <= code < 300:
                    self._inc("successful_requests")
                    return FetchOutcome(
                        status=FetchStatus.OK,
                        url=url,
                        final_url=str(getattr(resp, "url", url)),
                        district_slug=district.district_slug,
                        http_status=code,
                        html=body,
                        retries_used=retries_used,
                    )
                else:
                    self._inc("failed_requests")
                    outcome = FetchOutcome(
                        status=FetchStatus.HTTP_ERROR,
                        url=url,
                        final_url=str(getattr(resp, "url", url)),
                        district_slug=district.district_slug,
                        http_status=code,
                        retries_used=retries_used,
                        error=f"HTTP {code}",
                    )
            except requests.Timeout as exc:
                self._inc("timeouts")
                self._inc("failed_requests")
                outcome = FetchOutcome(
                    status=FetchStatus.TIMEOUT,
                    url=url,
                    district_slug=district.district_slug,
                    retries_used=retries_used,
                    error=f"Timeout after {self.timeout_sec}s: {exc}",
                )
            except requests.RequestException as exc:
                self._inc("failed_requests")
                outcome = FetchOutcome(
                    status=FetchStatus.NETWORK_ERROR,
                    url=url,
                    district_slug=district.district_slug,
                    retries_used=retries_used,
                    error=f"Network error: {exc}",
                )

            last_outcome = outcome
            if not self.retry_policy.should_retry(outcome.status, outcome.http_status, attempt):
                return outcome

            # Refresh isolated district session cleanly on transient 5xx/network failure before retry
            if outcome.status in (FetchStatus.TIMEOUT, FetchStatus.NETWORK_ERROR, FetchStatus.HTTP_ERROR):
                self.sessions.refresh_district_session(district)

            self.retry_policy.sleep_before_retry(attempt, outcome.status)
            attempt += 1
            retries_used += 1
            self._inc("retries")

        return last_outcome  # pragma: no cover
