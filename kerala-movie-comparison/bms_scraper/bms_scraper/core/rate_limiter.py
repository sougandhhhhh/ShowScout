"""Thread-safe polite rate limiter preventing excessive request rates."""
from __future__ import annotations

import random
import threading
import time


class RateLimiter:
    def __init__(self, min_delay_sec: float = 1.0, jitter_sec: float = 0.3) -> None:
        self.min_delay_sec = max(0.0, float(min_delay_sec))
        self.jitter_sec = max(0.0, float(jitter_sec))
        self._lock = threading.Lock()
        self._last_request_at = 0.0

    def wait(self) -> None:
        with self._lock:
            now = time.monotonic()
            delay = self.min_delay_sec + (random.uniform(0.0, self.jitter_sec) if self.jitter_sec > 0 else 0.0)
            target_time = max(now, self._last_request_at + delay)
            self._last_request_at = target_time
        wait_for = target_time - time.monotonic()
        if wait_for > 0:
            time.sleep(wait_for)
