"""Explicit error categorization & structured fetch/parse result types."""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from enum import Enum
from typing import Optional

CHALLENGE_PATTERNS = (
    re.compile(r"just a moment", re.I),
    re.compile(r"cf-chl", re.I),
    re.compile(r"challenge-platform", re.I),
    re.compile(r"attention required", re.I),
    re.compile(r"enable javascript and cookies", re.I),
    re.compile(r"you have been blocked", re.I),
)


class FetchStatus(str, Enum):
    OK = "ok"
    HTTP_403_BLOCKED = "http_403"
    HTTP_429_RATE_LIMITED = "http_429"
    TIMEOUT = "timeout"
    NETWORK_ERROR = "network"
    HTTP_ERROR = "http_error"
    PARSE_ERROR = "parse_error"


@dataclass
class FetchOutcome:
    status: FetchStatus
    url: str
    district_slug: str
    http_status: Optional[int] = None
    html: str = ""
    final_url: str = ""
    retries_used: int = 0
    error: Optional[str] = None
    headers: dict = field(default_factory=dict)

    @property
    def ok(self) -> bool:
        return self.status == FetchStatus.OK


def is_challenge_response(http_status: Optional[int], body: str) -> bool:
    if http_status in (403, 429):
        return True
    sample = (body or "")[:8000]
    return any(p.search(sample) for p in CHALLENGE_PATTERNS)
