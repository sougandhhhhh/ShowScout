"""Ticket pricing & categorical availability extraction and validation."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Optional


@dataclass(frozen=True)
class NormalizedPricing:
    price_min: Optional[float]
    price_max: Optional[float]
    currency: str
    availability: Optional[str]


def normalize_pricing(price_min: Optional[float], price_max: Optional[float], availability: Optional[str]) -> NormalizedPricing:
    pmin = float(price_min) if isinstance(price_min, (int, float)) and price_min >= 0 else None
    pmax = float(price_max) if isinstance(price_max, (int, float)) and price_max >= 0 else None
    if pmin is not None and pmax is not None and pmax < pmin:
        pmax = pmin
    avail = str(availability).strip() if availability else None
    return NormalizedPricing(price_min=pmin, price_max=pmax, currency="INR", availability=avail)
