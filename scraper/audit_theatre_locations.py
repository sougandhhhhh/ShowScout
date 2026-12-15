"""District-wise theatre location audit & verification report across all 14 Kerala districts."""

from __future__ import annotations

import json
import math
import re
from collections import defaultdict
from pathlib import Path
from typing import Any

from merge_kerala_sources import resolve_district_from_pin

ALL_14_DISTRICTS = [
    "Thiruvananthapuram",
    "Kollam",
    "Pathanamthitta",
    "Alappuzha",
    "Kottayam",
    "Idukki",
    "Ernakulam",
    "Thrissur",
    "Palakkad",
    "Malappuram",
    "Kozhikode",
    "Wayanad",
    "Kannur",
    "Kasaragod",
]


def _hav_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def _dec_places(val: float) -> int:
    s = f"{float(val):.6f}".rstrip("0").rstrip(".")
    return len(s.split(".")[1]) if "." in s else 0


def run_location_audit(
    data_path: Path = Path("showscout_data.json"),
    osm_cinemas_path: Path = Path("scraper/output/osm_kerala_cinemas.json"),
    osm_malls_path: Path = Path("scraper/output/osm_kerala_malls_places.json"),
    out_report_path: Path = Path("scraper/output/location_audit_report.json"),
) -> dict[str, Any]:
    data = json.loads(data_path.read_text(encoding="utf-8"))
    cities = {c["city_slug"]: c for c in data["cities"]}
    theatres = data["theatres"]

    osm_pois: list[tuple[float, float, str]] = []
    for p in (osm_cinemas_path, osm_malls_path):
        if not p.exists():
            continue
        raw = json.loads(p.read_text(encoding="utf-8"))
        for el in raw.get("elements", []):
            tags = el.get("tags") or {}
            if tags.get("place") in ("city", "town", "village"):
                continue
            lat = el.get("lat") or (el.get("center") or {}).get("lat")
            lon = el.get("lon") or (el.get("center") or {}).get("lon")
            if lat is not None and lon is not None:
                osm_pois.append((float(lat), float(lon), tags.get("name") or ""))

    coord_groups: dict[tuple[float, float], list[str]] = defaultdict(list)
    for t in theatres:
        if t.get("latitude") is not None and t.get("longitude") is not None:
            coord_groups[(round(float(t["latitude"]), 5), round(float(t["longitude"]), 5))].append(
                t["theatre_id"]
            )

    by_district: dict[str, dict[str, Any]] = {
        d: {
            "total": 0,
            "osm_verified": 0,
            "missing": 0,
            "incorrect_or_swapped": 0,
            "duplicate_sister_halls": 0,
            "manual_review": [],
        }
        for d in ALL_14_DISTRICTS
    }

    for t in theatres:
        tid = t["theatre_id"]
        c = cities.get(t.get("primary_city_slug") or "", {})
        dist = c.get("district") or "Unknown"
        bucket = by_district.setdefault(
            dist,
            {
                "total": 0,
                "osm_verified": 0,
                "missing": 0,
                "incorrect_or_swapped": 0,
                "duplicate_sister_halls": 0,
                "manual_review": [],
            },
        )
        bucket["total"] += 1

        lat, lng = t.get("latitude"), t.get("longitude")
        if lat is None or lng is None:
            bucket["missing"] += 1
            bucket["manual_review"].append({"theatre_id": tid, "name": t["name"], "reason": "missing_coords"})
            continue

        flat, flng = float(lat), float(lng)
        if not (8.1 <= flat <= 12.9 and 74.7 <= flng <= 77.6):
            bucket["incorrect_or_swapped"] += 1
            bucket["manual_review"].append({"theatre_id": tid, "name": t["name"], "reason": "out_of_kerala_bounds"})

        if len(coord_groups[(round(flat, 5), round(flng, 5))]) > 1:
            bucket["duplicate_sister_halls"] += 1

        pm = re.search(r"\b(6[789]\d{4})\b", t.get("address") or "")
        if pm:
            exp = resolve_district_from_pin(pm.group(1))
            if exp and exp != dist:
                bucket["incorrect_or_swapped"] += 1
                bucket["manual_review"].append(
                    {"theatre_id": tid, "name": t["name"], "reason": f"pin_{pm.group(1)}_{exp}_vs_{dist}"}
                )

        if osm_pois:
            best_d = min(_hav_m(flat, flng, ol, oln) for ol, oln, _ in osm_pois)
            if best_d <= 400.0:
                bucket["osm_verified"] += 1
            else:
                reason = "low_precision_and_no_osm_poi" if min(_dec_places(flat), _dec_places(flng)) <= 3 else "no_osm_cinema_poi_within_400m"
                bucket["manual_review"].append(
                    {"theatre_id": tid, "name": t["name"], "reason": reason, "nearest_osm_m": round(best_d)}
                )

    report = {
        "total_theatres": len(theatres),
        "osm_verified_total": sum(v["osm_verified"] for v in by_district.values()),
        "missing_total": sum(v["missing"] for v in by_district.values()),
        "incorrect_or_swapped_total": sum(v["incorrect_or_swapped"] for v in by_district.values()),
        "duplicate_clusters": {f"{k[0]},{k[1]}": v for k, v in coord_groups.items() if len(v) > 1},
        "manual_review_total": sum(len(v["manual_review"]) for v in by_district.values()),
        "districts": by_district,
    }
    out_report_path.parent.mkdir(parents=True, exist_ok=True)
    out_report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    return report


if __name__ == "__main__":
    rep = run_location_audit()
    print(
        f"AUDITED={rep['total_theatres']} | OSM_VERIFIED={rep['osm_verified_total']} | "
        f"MISSING={rep['missing_total']} | INCORRECT={rep['incorrect_or_swapped_total']} | "
        f"MANUAL_REVIEW={rep['manual_review_total']}"
    )
    for d in ALL_14_DISTRICTS:
        s = rep["districts"][d]
        print(
            f"  {d:20s} | total={s['total']:2d} | osm_verified={s['osm_verified']:2d} | "
            f"missing={s['missing']} | incorrect={s['incorrect_or_swapped']} | "
            f"sister_dups={s['duplicate_sister_halls']} | flagged={len(s['manual_review'])}"
        )
