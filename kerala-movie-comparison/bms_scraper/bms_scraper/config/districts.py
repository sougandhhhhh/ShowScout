"""
Centralized, editable 14 Kerala district configuration for BookMyShow.

Every district maps explicitly to its verified BookMyShow URL slug, primary city,
and expected Kerala locality tokens for session contamination / venue validation.
"""
from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, Iterable, List, Optional


@dataclass(frozen=True)
class DistrictConfig:
    district: str
    district_slug: str
    bms_slug: str
    city: str
    region_code: str
    lat: float
    lng: float
    locality_tokens: tuple[str, ...] = field(default_factory=tuple)

    def validate(self) -> None:
        if not self.district or not self.district_slug:
            raise ValueError(f"Invalid district definition: {self}")
        if not self.bms_slug or not re.fullmatch(r"[a-z0-9-]+", self.bms_slug):
            raise ValueError(f"Invalid BMS slug '{self.bms_slug}' for {self.district}")
        if not (8.0 <= self.lat <= 13.0 and 74.5 <= self.lng <= 78.0):
            raise ValueError(f"Coordinates out of Kerala bounds for {self.district}: ({self.lat}, {self.lng})")


# Verified 1-to-14 mapping required for BookMyShow Kerala scraping
DEFAULT_KERALA_DISTRICTS: tuple[DistrictConfig, ...] = (
    DistrictConfig(
        district="Thiruvananthapuram",
        district_slug="thiruvananthapuram",
        bms_slug="triv",
        city="Thiruvananthapuram",
        region_code="TRIV",
        lat=8.5241,
        lng=76.9366,
        locality_tokens=("thiruvananthapuram", "trivandrum", "attingal", "neyyattinkara", "varkala", "nedumangad", "kattakada", "kazhakootam", "kazhakkoottam", "pothencode", "peyad", "akkulam", "thampanoor", "triv", "tvm"),
    ),
    DistrictConfig(
        district="Kollam",
        district_slug="kollam",
        bms_slug="kollam",
        city="Kollam",
        region_code="KOLL",
        lat=8.8932,
        lng=76.6141,
        locality_tokens=("kollam", "quilon", "karunagappally", "karunagapally", "kottarakkara", "kottarakara", "punalur", "anchal", "chathannoor", "kundara", "perumpuzha", "paravur", "paravoor", "oachira", "sasthamkotta", "pathanapuram"),
    ),
    DistrictConfig(
        district="Pathanamthitta",
        district_slug="pathanamthitta",
        bms_slug="pathanamthitta",
        city="Pathanamthitta",
        region_code="PTHA",
        lat=9.2648,
        lng=76.7870,
        locality_tokens=("pathanamthitta", "thiruvalla", "adoor", "pandalam", "ranni", "konni", "kozhencherry", "mallappally"),
    ),
    DistrictConfig(
        district="Alappuzha",
        district_slug="alappuzha",
        bms_slug="alappuzha",
        city="Alappuzha",
        region_code="ALAP",
        lat=9.4981,
        lng=76.3388,
        locality_tokens=("alappuzha", "alleppey", "cherthala", "kayamkulam", "mavelikkara", "mavelikara", "chengannur", "haripad", "ambalapuzha", "edathua"),
    ),
    DistrictConfig(
        district="Kottayam",
        district_slug="kottayam",
        bms_slug="kottayam",
        city="Kottayam",
        region_code="KTYM",
        lat=9.5916,
        lng=76.5222,
        locality_tokens=("kottayam", "pala", "palai", "changanassery", "ettumanoor", "kanjirappally", "kanjirapally", "kumarakom", "vaikom", "erattupetta", "ponkunnam", "kallara", "karukachal", "thalayolaparambu"),
    ),
    DistrictConfig(
        district="Idukki",
        district_slug="idukki",
        bms_slug="thodupuzha",
        city="Thodupuzha",
        region_code="THOD",
        lat=9.8959,
        lng=76.7184,
        locality_tokens=("idukki", "thodupuzha", "kattappana", "adimali", "munnar", "nedumkandam", "kumily", "peermade", "vagamon", "marayoor", "karimkunnam"),
    ),
    DistrictConfig(
        district="Ernakulam",
        district_slug="ernakulam",
        bms_slug="kochi",
        city="Kochi",
        region_code="KOCH",
        lat=9.9312,
        lng=76.2673,
        locality_tokens=("ernakulam", "kochi", "cochin", "edappally", "kakkanad", "aluva", "angamaly", "perumbavoor", "muvattupuzha", "kothamangalam", "paravur", "paravoor", "north paravur", "north paravoor", "tripunithura", "thrippunithura", "kalamassery", "maradu", "vyttila", "fort kochi", "piravom", "nedumbassery", "kalady", "cherai", "vypin", "koonammavu"),
    ),
    DistrictConfig(
        district="Thrissur",
        district_slug="thrissur",
        bms_slug="thrissur",
        city="Thrissur",
        region_code="THRI",
        lat=10.5276,
        lng=76.2144,
        locality_tokens=("thrissur", "trichur", "chalakudy", "kodungallur", "kunnamkulam", "irinjalakuda", "guruvayur", "guruvayoor", "wadakkanchery", "chavakkad", "puzhakkal", "mala", "ashtamichira", "pudikkad", "pudukkad", "kechery"),
    ),
    DistrictConfig(
        district="Palakkad",
        district_slug="palakkad",
        bms_slug="palakkad",
        city="Palakkad",
        region_code="PALG",
        lat=10.7867,
        lng=76.6548,
        locality_tokens=("palakkad", "palghat", "ottapalam", "pattambi", "mannarkkad", "shoranur", "alathur", "chittur", "vadakkencherry", "cherpulassery", "kollengode", "nenmara"),
    ),
    DistrictConfig(
        district="Malappuram",
        district_slug="malappuram",
        bms_slug="malappuram",
        city="Malappuram",
        region_code="MALP",
        lat=11.0510,
        lng=76.0711,
        locality_tokens=("malappuram", "manjeri", "perinthalmanna", "tirur", "kottakkal", "ponnani", "edappal", "valanchery", "tanur", "kondotty", "nilambur", "pandikkad", "thirurangadi"),
    ),
    DistrictConfig(
        district="Kozhikode",
        district_slug="kozhikode",
        bms_slug="kozhikode",
        city="Kozhikode",
        region_code="KOZH",
        lat=11.2588,
        lng=75.7804,
        locality_tokens=("kozhikode", "calicut", "vadakara", "koyilandy", "quilandy", "perambra", "mukkam", "thamarassery", "feroke", "ramanattukara", "balussery", "koduvally", "hilite mall"),
    ),
    DistrictConfig(
        district="Wayanad",
        district_slug="wayanad",
        bms_slug="wayanad",
        city="Kalpetta",
        region_code="WAYA",
        lat=11.6854,
        lng=76.1320,
        locality_tokens=("wayanad", "kalpetta", "mananthavady", "sulthan bathery", "sultan bathery", "vythiri", "meenangadi", "pulpally"),
    ),
    DistrictConfig(
        district="Kannur",
        district_slug="kannur",
        bms_slug="kannur",
        city="Kannur",
        region_code="KANN",
        lat=11.8745,
        lng=75.3704,
        locality_tokens=("kannur", "cannanore", "thalassery", "tellicherry", "payyanur", "payyannur", "mattannur", "taliparamba", "iritty", "kuthuparamba"),
    ),
    DistrictConfig(
        district="Kasaragod",
        district_slug="kasaragod",
        bms_slug="kasaragod",
        city="Kasaragod",
        region_code="KSRD",
        lat=12.4996,
        lng=74.9869,
        locality_tokens=("kasaragod", "kasargod", "kanhangad", "nileshwar", "neeleshwaram", "cheruvathur", "uppala", "kumbala", "trikkaripur"),
    ),
)


def load_district_configs(override_json_path: Optional[Path] = None) -> List[DistrictConfig]:
    """Loads districts (default 14 Kerala districts + optional JSON override file) and validates every entry."""
    configs: List[DistrictConfig] = list(DEFAULT_KERALA_DISTRICTS)
    path_str = str(override_json_path or os.getenv("BMS_DISTRICTS_JSON", "")).strip()
    if path_str and Path(path_str).exists():
        raw = json.loads(Path(path_str).read_text(encoding="utf-8"))
        by_slug = {c.district_slug: c for c in configs}
        for item in raw:
            dc = DistrictConfig(
                district=item["district"],
                district_slug=item["district_slug"],
                bms_slug=item["bms_slug"],
                city=item["city"],
                region_code=item.get("region_code", item["bms_slug"].upper()[:4]),
                lat=float(item["lat"]),
                lng=float(item["lng"]),
                locality_tokens=tuple(item.get("locality_tokens", [])),
            )
            dc.validate()
            by_slug[dc.district_slug] = dc
        configs = list(by_slug.values())

    if len(configs) != 14:
        raise ValueError(f"Expected all 14 Kerala districts, found {len(configs)}")
    for c in configs:
        c.validate()
    return configs


def resolve_district_by_key(key: str, districts: Optional[Iterable[DistrictConfig]] = None) -> DistrictConfig:
    needle = key.strip().lower()
    for d in districts or DEFAULT_KERALA_DISTRICTS:
        if needle in (d.district_slug, d.district.lower(), d.bms_slug, d.city.lower(), d.region_code.lower()):
            return d
    raise KeyError(f"Unknown Kerala district key: {key}")


def validate_venue_belongs_to_district(
    venue_name: str,
    address: Optional[str],
    target: DistrictConfig,
    all_districts: Optional[Iterable[DistrictConfig]] = None,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
) -> tuple[bool, str]:
    """
    Cross-validates that a returned venue is NOT contaminated by another district's
    session cookie (e.g. a Kochi theatre returned during a Trivandrum request).
    """
    hay = f"{venue_name or ''} {address or ''}".lower()
    districts_list = list(all_districts or DEFAULT_KERALA_DISTRICTS)

    # Check explicit non-target district city/district keywords
    if any(tok in hay for tok in target.locality_tokens):
        return True, "matched_target_locality"

    for other in districts_list:
        if other.district_slug == target.district_slug:
            continue
        # Only reject if strong unique token of another district appears in venue text/address
        for tok in other.locality_tokens:
            if len(tok) >= 5 and re.search(rf"\b{re.escape(tok)}\b", hay):
                return False, f"venue mentions {other.district} ('{tok}') while querying {target.district}"

    # Optional GPS bounding sanity check (~110 km distance tolerance)
    if lat is not None and lng is not None:
        dlat = abs(lat - target.lat)
        dlng = abs(lng - target.lng)
        if dlat > 1.3 or dlng > 1.3:
            return False, f"coordinates ({lat}, {lng}) are outside {target.district} bounds"

    return True, "accepted_no_conflict"
