"""Exponential backoff retry policy (never retries HTTP 403/WAF challenges)."""
from __future__ import annotations

import random
import time
from .error_handler import FetchStatus


class RetryPolicy:
    def __init__(self, max_retries: int = 2, base_delay_sec: float = 1.5) -> None:
        self.max_retries = max(0, int(max_retries))
        self.base_delay_sec = max(0.0, float(base_delay_sec))

    def should_retry(self, status: FetchStatus, http_status: int | None, attempt: int) -> bool:
        if attempt >= self.max_retries:
            return False
        # Never hammer blocked HTTP 403 endpoints or CAPTCHAs
        if status == FetchStatus.HTTP_403_BLOCKED:
            return False
        # Transient network, timeout, 5xx, or bounded 429 retry
        if status in (FetchStatus.TIMEOUT, FetchStatus.NETWORK_ERROR, FetchStatus.HTTP_429_RATE_LIMITED):
            return True
        if status == FetchStatus.HTTP_ERROR and http_status is not None and http_status >= 500:
            return True
        return False

    def sleep_before_retry(self, attempt: int, status: FetchStatus) -> float:
        multiplier = 2.5 if status == FetchStatus.HTTP_429_RATE_LIMITED else 1.0
        delay = self.base_delay_sec * (2 ** max(0, attempt)) * multiplier
        jitter = random.uniform(0.0, 0.4) if delay > 0 else 0.0
        total = delay + jitter
        if total > 0:
            time.sleep(total)
        return total
