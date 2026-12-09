"""Structured JSON logging (never logs session cookies or credentials)."""
from __future__ import annotations

import json
import logging
from datetime import datetime, timezone


def get_logger(name: str = "bms_scraper") -> logging.Logger:
    log = logging.getLogger(name)
    if not log.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter("%(message)s"))
        log.addHandler(handler)
        log.setLevel(logging.INFO)
    return log


def log_event(log: logging.Logger, level: str, event: str, **fields) -> None:
    safe = {
        "ts": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ"),
        "level": level,
        "event": event,
    }
    for k, v in fields.items():
        if any(secret in k.lower() for secret in ("cookie", "token", "secret", "password", "auth")):
            continue
        safe[k] = v
    getattr(log, level if level in ("info", "warning", "error", "debug") else "info")(json.dumps(safe))
