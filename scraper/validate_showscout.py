"""Validation and debug report generator for ShowScout (showscout_data.json)."""

from __future__ import annotations

import json
import random
import re
import sys
from collections import Counter, defaultdict
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any

from seats_parsers import haversine_meters, theatre_name_similarity


def _is_missing(val: Any) -> bool:
    return val is None or val == "" or val == [] or val == {}


def _norm_name(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (name or "").lower()).strip()


def validate_and_report(
    data: dict[str, Any],
    *,
    auto_merged_pairs: list[dict[str, Any]] | None = None,
) -> bool:
    """Validate ShowScout JSON payload and print the 8-point debug report.

    Returns True if all hard requirements pass (no broken refs, no duplicate IDs,
    no missing required fields). Returns False otherwise.
    """
    cities = data.get("cities") or []
    theatres = data.get("theatres") or []
    movies = data.get("movies") or []
    showtimes = data.get("showtimes") or []

    city_ids = [c.get("city_slug") for c in cities]
    theatre_ids = [t.get("theatre_id") for t in theatres]
    movie_ids = [m.get("movie_id") for m in movies]
    show_ids = [s.get("show_id") for s in showtimes]

    city_set = {x for x in city_ids if x}
    theatre_set = {x for x in theatre_ids if x}
    movie_set = {x for x in movie_ids if x}

    # 1. Counts & source breakdown
    bms_only = 0
    dist_only = 0
    both = 0
    for s in showtimes:
        srcs = set((s.get("booking_urls") or {}).keys()) | set((s.get("status") or {}).keys()) | set((s.get("prices") or {}).keys())
        has_b = "bms" in srcs
        has_d = "district" in srcs
        if has_b and has_d:
            both += 1
        elif has_b:
            bms_only += 1
        elif has_d:
            dist_only += 1

    tmdb_matched = sum(1 for m in movies if m.get("tmdb_id") is not None)
    tmdb_unmatched = len(movies) - tmdb_matched
    unmatched_tmdb = [m.get("title") for m in movies if m.get("tmdb_id") is None]

    print("\n" + "=" * 78)
    print("SHOWSCOUT VALIDATION & DEBUG REPORT")
    print("=" * 78)
    print(f"generated_at: {data.get('generated_at')}")
    print("\n1. Counts & Source Breakdown:")
    print(f"   - cities:    {len(cities)}")
    print(f"   - theatres:  {len(theatres)}")
    print(f"   - movies:    {len(movies)} (TMDB matched: {tmdb_matched}, unmatched: {tmdb_unmatched})")
    print(f"   - unmatched_tmdb: {json.dumps(unmatched_tmdb, ensure_ascii=False)}")
    print(f"   - showtimes: {len(showtimes)} (BMS only: {bms_only}, District only: {dist_only}, both: {both})")

    # 2. Broken references
    broken_refs: list[str] = []
    for t in theatres:
        if t.get("primary_city_slug") not in city_set:
            broken_refs.append(f"theatre {t.get('theatre_id')} -> missing city '{t.get('primary_city_slug')}'")
    for s in showtimes:
        if s.get("theatre_id") not in theatre_set:
            broken_refs.append(f"showtime {s.get('show_id')} -> missing theatre '{s.get('theatre_id')}'")
        if s.get("movie_id") not in movie_set:
            broken_refs.append(f"showtime {s.get('show_id')} -> missing movie '{s.get('movie_id')}'")

    print(f"\n2. Broken References ({len(broken_refs)}):")
    for ref in broken_refs[:20]:
        print(f"   - {ref}")
    if len(broken_refs) > 20:
        print(f"   ... and {len(broken_refs) - 20} more")

    # 3. Duplicate IDs
    dup_ids: list[str] = []
    for label, ids in [("city_slug", city_ids), ("theatre_id", theatre_ids), ("movie_id", movie_ids), ("show_id", show_ids)]:
        for k, cnt in Counter(ids).items():
            if cnt > 1 or not k:
                dup_ids.append(f"{label}={k!r} (count={cnt})")

    print(f"\n3. Duplicate / Empty IDs ({len(dup_ids)}):")
    for d in dup_ids[:20]:
        print(f"   - {d}")

    # Required fields check
    missing_required: list[str] = []
    req_rules = [
        ("cities", cities, ["city_slug", "city_name", "district"]),
        ("theatres", theatres, ["theatre_id", "name", "primary_city_slug"]),
        ("movies", movies, ["movie_id", "title"]),
        ("showtimes", showtimes, ["show_id", "date", "show_time", "start_at", "theatre_id", "movie_id", "language", "screen_format", "scraped_at"]),
    ]
    for tbl, rows, req_fields in req_rules:
        for idx, row in enumerate(rows):
            for f in req_fields:
                if row.get(f) is None or row.get(f) == "":
                    missing_required.append(f"{tbl}[{idx}].{f} is missing/empty")

    # 4. Missing-field % per field
    print("\n4. Missing / Empty Field Percentage:")
    field_specs = [
        ("cities", cities, ["city_slug", "city_name", "district", "latitude", "longitude"]),
        ("theatres", theatres, ["theatre_id", "name", "primary_city_slug", "address", "latitude", "longitude", "screen_count", "amenities", "logo_url", "local_logo_path"]),
        ("movies", movies, ["movie_id", "title", "languages", "genres", "cbfc_rating", "runtime_minutes", "release_date", "status", "review_rating", "likes_text", "synopsis", "poster_url", "tmdb_id"]),
        ("showtimes", showtimes, ["show_id", "date", "show_time", "start_at", "theatre_id", "movie_id", "language", "screen_format", "audio_projection_tags", "screen_name", "prices", "price_min", "price_max", "status", "booking_urls"]),
    ]
    for tbl, rows, fields in field_specs:
        n = len(rows)
        for f in fields:
            miss = sum(1 for r in rows if _is_missing(r.get(f)))
            pct = (miss / n * 100.0) if n else 0.0
            print(f"   - {tbl}.{f:24s}: {pct:5.1f}% ({miss}/{n})")

    # 5. Theatre coordinate bounds, swaps, duplicates & precision audit
    out_of_bounds: list[str] = []
    missing_theatre_coords: list[str] = []
    swapped_coords: list[str] = []
    low_precision_coords: list[str] = []
    coord_clusters: dict[tuple[float, float], list[dict[str, Any]]] = defaultdict(list)

    def _dec_places(val: float) -> int:
        s = f"{float(val):.6f}".rstrip("0").rstrip(".")
        return len(s.split(".")[1]) if "." in s else 0

    import math

    for t in theatres:
        tid = t.get("theatre_id") or ""
        tname = t.get("name") or ""
        lat, lng = t.get("latitude"), t.get("longitude")
        if lat is None or lng is None:
            missing_theatre_coords.append(f"{tid} ({tname})")
            continue
        if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)):
            out_of_bounds.append(f"{tid} ({tname}): invalid format {lat!r}, {lng!r}")
            continue
        flat, flng = float(lat), float(lng)
        if not (math.isfinite(flat) and math.isfinite(flng)):
            out_of_bounds.append(f"{tid} ({tname}): non-finite {flat}, {flng}")
            continue
        if 74.0 <= flat <= 78.0 and 8.0 <= flng <= 13.0:
            swapped_coords.append(f"{tid} ({tname}): {flat}, {flng}")
        if not (8.1 <= flat <= 12.9 and 74.7 <= flng <= 77.6):
            out_of_bounds.append(f"{tid} ({tname}): {flat}, {flng}")
        if min(_dec_places(flat), _dec_places(flng)) <= 3:
            low_precision_coords.append(f"{tid} ({tname}): {flat}, {flng}")
        coord_clusters[(round(flat, 5), round(flng, 5))].append(t)

    print(f"\n5. Theatre Coordinate Validation (Bounds 8.1-12.9 N, 74.7-77.6 E):")
    print(f"   - Missing coords:       {len(missing_theatre_coords)} {missing_theatre_coords[:10]}")
    print(f"   - Swapped lat/lng:      {len(swapped_coords)} {swapped_coords[:10]}")
    print(f"   - Out of Kerala bounds: {len(out_of_bounds)} {out_of_bounds[:10]}")
    print(f"   - Low-precision (<=3d): {len(low_precision_coords)} {low_precision_coords[:10]}")

    # 6. Possible duplicate theatres (similar name within 200m) + auto-merged report
    merged_list = auto_merged_pairs or []
    print(f"\n6A. Auto-Merged Theatre Pairs ({len(merged_list)}):")
    for mp in merged_list:
        print(
            f"   - {mp['id_a']} ({mp['name_a']}) + {mp['id_b']} ({mp['name_b']}) "
            f"[{mp.get('distance_m')}m, sim={mp.get('similarity')}, reason={mp.get('reason')}]"
        )

    not_merged_near: list[str] = []
    geo_theatres = [t for t in theatres if t.get("latitude") is not None and t.get("longitude") is not None]
    for i in range(len(geo_theatres)):
        t1 = geo_theatres[i]
        s1 = set((t1.get("source_ids") or {}).keys())
        for j in range(i + 1, len(geo_theatres)):
            t2 = geo_theatres[j]
            dist_m = haversine_meters(t1["latitude"], t1["longitude"], t2["latitude"], t2["longitude"])
            if dist_m <= 200.0:
                s2 = set((t2.get("source_ids") or {}).keys())
                sim = theatre_name_similarity(t1.get("name") or "", t2.get("name") or "")
                if s1 and s1 == s2:
                    reason = f"same source ({'+'.join(sorted(s1))}), sim={sim:.2f}"
                elif sim < 0.85:
                    reason = f"different names (sim={sim:.2f} < 0.85)"
                else:
                    reason = f"unmerged (sim={sim:.2f})"
                not_merged_near.append(
                    f"{t1['theatre_id']} ({t1['name']}) <-> {t2['theatre_id']} ({t2['name']}) [{dist_m:.0f}m | {reason}]"
                )

    print(f"\n6B. Pairs Within 200m NOT Merged ({len(not_merged_near)}):")
    for nm in not_merged_near[:25]:
        print(f"   - {nm}")
    if len(not_merged_near) > 25:
        print(f"   ... and {len(not_merged_near) - 25} more")

    # 6C. Unmatched shows at merged (both-source) theatres
    merged_theatre_ids = {
        t["theatre_id"]
        for t in theatres
        if "bms" in (t.get("source_ids") or {}) and "district" in (t.get("source_ids") or {})
    }
    unmatched_at_merged: list[dict[str, Any]] = []
    for s in showtimes:
        if s.get("theatre_id") in merged_theatre_ids:
            srcs = set((s.get("booking_urls") or {}).keys()) | set((s.get("status") or {}).keys())
            if not ("bms" in srcs and "district" in srcs):
                unmatched_at_merged.append(
                    {
                        "theatre_id": s.get("theatre_id"),
                        "movie_id": s.get("movie_id"),
                        "date": s.get("date"),
                        "show_time": s.get("show_time"),
                        "language": s.get("language"),
                        "only_in": sorted(srcs),
                    }
                )
    print(f"\n6C. Shows at Merged (BMS+District) Theatres Matched on Only One Source ({len(unmatched_at_merged)}):")
    for um in unmatched_at_merged[:20]:
        print(f"   - {um['theatre_id']} | {um['date']} {um['show_time']} | {um['movie_id']} ({um['language']}) -> only {um['only_in']}")
    if len(unmatched_at_merged) > 20:
        print(f"   ... and {len(unmatched_at_merged) - 20} more")

    # 7. 3 random sample entries from each array
    print("\n7. Random Samples (3 per array):")
    for label, arr in [("cities", cities), ("theatres", theatres), ("movies", movies), ("showtimes", showtimes)]:
        print(f"\n--- {label} (3 samples) ---")
        samples = random.sample(arr, min(3, len(arr))) if arr else []
        for item in samples:
            print(json.dumps(item, indent=2, ensure_ascii=False))

    # 8. Regression & data-hygiene assertions
    null_city_coords = [
        c.get("city_slug")
        for c in cities
        if c.get("latitude") is None or c.get("longitude") is None
    ]

    from merge_kerala_sources import (
        SISTER_VENUE_WHITELIST,
        extract_numeric_sid,
        resolve_district_from_pin,
        venue_token_similarity,
    )

    city_district_map = {c.get("city_slug"): c.get("district") for c in cities}
    city_coord_map = {
        c.get("city_slug"): (float(c["latitude"]), float(c["longitude"]))
        for c in cities
        if c.get("latitude") is not None and c.get("longitude") is not None
    }
    pin_mismatches: list[str] = []
    far_from_city_50km: list[str] = []
    unexpected_dup_coords: list[str] = []

    KNOWN_CO_LOCATED_SETS = [
        frozenset({"CPCK", "CPSK"}),
        frozenset({"SETK", "SCKO", "SCKI"}),
        frozenset({"ASPD", "NATP", "ATPK"}),
        frozenset({"CCTA", "CNCT"}),
        frozenset({"SPMT", "SPTT"}),
        frozenset({"VRSA", "VARS"}),
    ]
    for coords, group in coord_clusters.items():
        if len(group) > 1:
            g_ids = frozenset(g.get("theatre_id") or "" for g in group)
            is_known = any(g_ids <= ks for ks in KNOWN_CO_LOCATED_SETS) or any(
                pair in SISTER_VENUE_WHITELIST
                for a in range(len(group))
                for b in range(a + 1, len(group))
                for pair in [frozenset({group[a].get("theatre_id") or "", group[b].get("theatre_id") or ""})]
            )
            if not is_known:
                unexpected_dup_coords.append(
                    f"{coords} -> {[g.get('theatre_id') + ' (' + (g.get('name') or '') + ')' for g in group]}"
                )

    for t in theatres:
        addr = t.get("address") or ""
        pm = re.search(r"\b(6[789]\d{4})\b", addr)
        if pm:
            expected_dist = resolve_district_from_pin(pm.group(1))
            actual_dist = city_district_map.get(t.get("primary_city_slug"))
            if expected_dist and actual_dist and expected_dist != actual_dist:
                pin_mismatches.append(
                    f"{t.get('theatre_id')} ({t.get('name')}): PIN {pm.group(1)}->{expected_dist} != {t.get('primary_city_slug')} ({actual_dist})"
                )
        cs = t.get("primary_city_slug")
        if cs in city_coord_map and t.get("latitude") is not None and t.get("longitude") is not None:
            dkm = haversine_meters(float(t["latitude"]), float(t["longitude"]), *city_coord_map[cs]) / 1000.0
            if dkm > 50.0:
                far_from_city_50km.append(f"{t.get('theatre_id')} ({t.get('name')}): {dkm:.1f}km from {cs}")

    unmerged_cross_source: list[str] = []
    for i in range(len(geo_theatres)):
        t1 = geo_theatres[i]
        s1 = set((t1.get("source_ids") or {}).keys())
        for j in range(i + 1, len(geo_theatres)):
            t2 = geo_theatres[j]
            s2 = set((t2.get("source_ids") or {}).keys())
            if not ((s1 == {"bms"} and s2 == {"district"}) or (s1 == {"district"} and s2 == {"bms"})):
                continue
            if frozenset({t1["theatre_id"], t2["theatre_id"]}) in SISTER_VENUE_WHITELIST:
                continue
            dist_m = haversine_meters(t1["latitude"], t1["longitude"], t2["latitude"], t2["longitude"])
            if dist_m <= 250.0:
                sim = venue_token_similarity(t1.get("name") or "", t2.get("name") or "")
                if sim >= 0.70:
                    unmerged_cross_source.append(
                        f"{t1['theatre_id']} ({t1['name']}) <-> {t2['theatre_id']} ({t2['name']}) [{dist_m:.0f}m, sim={sim:.2f}]"
                    )

    # Detect which theatres share numeric SIDs across BMS & District
    shared_sid_theatres: set[str] = set()
    for s in showtimes:
        burls = s.get("booking_urls") or {}
        sb = extract_numeric_sid(burls.get("bms"))
        sd = extract_numeric_sid(burls.get("district"))
        if sb and sd and sb == sd:
            shared_sid_theatres.add(s.get("theatre_id") or "")

    bad_merged_shows: list[str] = []
    for s in showtimes:
        prices = s.get("prices") or {}
        if len(prices) > 1:
            vals = [int(v) for v in prices.values() if v is not None]
            if vals and (max(vals) - min(vals)) > 50:
                bad_merged_shows.append(f"{s['theatre_id']} {s['show_time']} price_gap={max(vals)-min(vals)} ({prices})")
            if s.get("theatre_id") in shared_sid_theatres:
                burls = s.get("booking_urls") or {}
                sid_b = extract_numeric_sid(burls.get("bms"))
                sid_d = extract_numeric_sid(burls.get("district"))
                if sid_b and sid_d and sid_b != sid_d:
                    bad_merged_shows.append(f"{s['theatre_id']} {s['show_time']} sid_mismatch bms={sid_b} dist={sid_d}")

    active_mids = {s.get("movie_id") for s in showtimes}
    bad_coming_soon = [
        m.get("movie_id")
        for m in movies
        if m.get("status") == "coming_soon" and m.get("movie_id") in active_mids
    ]

    dup_movie_titles: list[str] = []
    seen_movie_keys: dict[tuple[str, str], str] = {}
    for m in movies:
        mt_norm = re.sub(r"\([^)]*\)|\[[^\]]*\]", "", m.get("title") or "").strip().lower()
        mt_norm = re.sub(r"[^a-z0-9]+", " ", mt_norm).strip()
        lang = (m.get("languages") or [""])[0].lower()
        k = (mt_norm, lang)
        if mt_norm and k in seen_movie_keys:
            dup_movie_keys_msg = f"{seen_movie_keys[k]} vs {m.get('movie_id')} ({mt_norm})"
            dup_movie_titles.append(dup_movie_keys_msg)
        elif mt_norm:
            seen_movie_keys[k] = m.get("movie_id") or ""

    print("\n8. Regression Assertions:")
    print(f"   - null_city_coords:       {len(null_city_coords)} {null_city_coords}")
    print(f"   - unmerged_cross_source:  {len(unmerged_cross_source)}")
    for u in unmerged_cross_source[:10]:
        print(f"       * {u}")
    print(f"   - bad_merged_shows:       {len(bad_merged_shows)}")
    for b in bad_merged_shows[:10]:
        print(f"       * {b}")
    print(f"   - coming_soon_with_shows: {len(bad_coming_soon)} {bad_coming_soon}")
    print(f"   - dup_movie_titles:       {len(dup_movie_titles)} {dup_movie_titles}")
    print(f"   - pin_district_mismatches:{len(pin_mismatches)}")
    for pm in pin_mismatches[:15]:
        print(f"       * {pm}")
    print(f"   - swapped_coords:         {len(swapped_coords)}")
    print(f"   - unexpected_dup_coords:  {len(unexpected_dup_coords)} {unexpected_dup_coords[:5]}")
    print(f"   - far_from_city_50km:     {len(far_from_city_50km)} {far_from_city_50km[:5]}")

    # 9. Pass/fail gate
    passed = (
        (len(broken_refs) == 0)
        and (len(dup_ids) == 0)
        and (len(missing_required) == 0)
        and (len(out_of_bounds) == 0)
        and (len(swapped_coords) == 0)
        and (len(unexpected_dup_coords) == 0)
        and (len(null_city_coords) == 0)
        and (len(unmerged_cross_source) == 0)
        and (len(bad_merged_shows) == 0)
        and (len(bad_coming_soon) == 0)
        and (len(dup_movie_titles) == 0)
        and (len(pin_mismatches) == 0)
    )
    print("\n9. Validation Gate:", "PASSED" if passed else "FAILED")
    if not passed:
        print(
            f"   Errors: broken_refs={len(broken_refs)}, dup_ids={len(dup_ids)}, "
            f"missing_required={len(missing_required)}, out_of_bounds={len(out_of_bounds)}, "
            f"null_city_coords={len(null_city_coords)}, unmerged_cross_source={len(unmerged_cross_source)}, "
            f"bad_merged_shows={len(bad_merged_shows)}, coming_soon_with_shows={len(bad_coming_soon)}, "
            f"dup_movie_titles={len(dup_movie_titles)}"
        )
        for mr in missing_required[:10]:
            print(f"   - {mr}")

    return passed


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("showscout_data.json")
    if not path.exists():
        print(f"File not found: {path}", file=sys.stderr)
        return 1
    data = json.loads(path.read_text(encoding="utf-8"))
    ok = validate_and_report(data)
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
