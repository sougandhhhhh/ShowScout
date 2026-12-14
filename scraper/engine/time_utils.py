"""Asia/Kolkata (IST) date and time normalization helpers for ShowScout."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional

IST = timezone(timedelta(hours=5, minutes=30))


def now_ist() -> datetime:
    """Return the current timezone-aware datetime in Asia/Kolkata (+05:30)."""
    return datetime.now(IST)


def today_ist_str(ref: Optional[datetime] = None) -> str:
    """Return YYYY-MM-DD date string in IST."""
    dt = ref.astimezone(IST) if ref else now_ist()
    return dt.strftime("%Y-%m-%d")


def parse_show_datetime_ist(date_str: str, show_time_str: str) -> Optional[datetime]:
    """Parse YYYY-MM-DD + '06:30 PM' (or '18:30') into a timezone-aware IST datetime."""
    d_clean = (date_str or "").strip()
    t_clean = (show_time_str or "").strip().upper()
    for fmt in ("%Y-%m-%d %I:%M %p", "%Y-%m-%d %I:%M%p", "%Y-%m-%d %H:%M", "%Y-%m-%d %H:%M:%S"):
        try:
            naive = datetime.strptime(f"{d_clean} {t_clean}", fmt)
            return naive.replace(tzinfo=IST)
        except ValueError:
            continue
    return None


def to_ist_iso(date_str: str, show_time_str: str) -> Optional[str]:
    """Return ISO-8601 timestamp with +05:30 offset, or None if invalid."""
    dt = parse_show_datetime_ist(date_str, show_time_str)
    return dt.isoformat() if dt else None


def is_future_show_ist(start_at_iso: str, *, ref: Optional[datetime] = None) -> bool:
    """Return True if start_at_iso is at or after the reference IST time."""
    if not start_at_iso:
        return False
    try:
        dt = datetime.fromisoformat(start_at_iso)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=IST)
        else:
            dt = dt.astimezone(IST)
        now_dt = ref.astimezone(IST) if ref else now_ist()
        return dt >= now_dt
    except ValueError:
        return False
