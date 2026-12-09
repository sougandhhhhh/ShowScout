"""District configuration & validation discovery layer."""
from __future__ import annotations

from pathlib import Path
from typing import Iterable, List, Optional

from ..config.districts import DistrictConfig, load_district_configs, resolve_district_by_key


def discover_kerala_districts(
    only: Optional[Iterable[str]] = None,
    override_json_path: Optional[Path] = None,
) -> List[DistrictConfig]:
    all_districts = load_district_configs(override_json_path)
    if not only:
        return all_districts
    selected: List[DistrictConfig] = []
    seen: set[str] = set()
    for key in only:
        d = resolve_district_by_key(key, all_districts)
        if d.district_slug not in seen:
            seen.add(d.district_slug)
            selected.append(d)
    return selected
