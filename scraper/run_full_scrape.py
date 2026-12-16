"""Full-scale multi-date Kerala scraper for BookMyShow + District by Zomato.

Scrapes every available booking date (BMS: today..today+6 IST, District: today..today+3 IST)
across all Kerala districts/cities/theatres/movies, aggregates per source, merges both
sources, validates, and writes dated output files under scraper/output/.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from dotenv import load_dotenv

load_dotenv(ROOT / ".env")

from adapters.bms_district import collect_kerala_bms_today
from adapters.district_kerala import collect_kerala_district_today
from engine.time_utils import IST
from models import utc_now_iso
from validate_showscout import validate_and_report

OUT_DIR = ROOT / "output"


def _date_range(days: int) -> list[str]:
    start = datetime.now(IST).date()
    return [(start + timedelta(days=i)).strftime("%Y-%m-%d") for i in range(max(1, days))]


def _merge_cities(target: dict[str, dict[str, Any]], items: list[dict[str, Any]]) -> None:
    for c in items:
        slug = c.get("city_slug")
        if slug and slug not in target:
            target[slug] = c
        elif slug:
            existing = target[slug]
            for k, v in c.items():
                if existing.get(k) in (None, "") and v not in (None, ""):
                    existing[k] = v


def _merge_theatres(target: dict[str, dict[str, Any]], items: list[dict[str, Any]]) -> None:
    for t in items:
        tid = t.get("theatre_id")
        if not tid:
            continue
        if tid not in target:
            target[tid] = json.loads(json.dumps(t))
            continue
        existing = target[tid]
        names = list(dict.fromkeys([*(existing.get("raw_names") or []), *(t.get("raw_names") or [])]))
        existing["raw_names"] = names
        existing["amenities"] = list(dict.fromkeys([*(existing.get("amenities") or []), *(t.get("amenities") or [])]))
        existing["screen_count"] = max(existing.get("screen_count") or 0, t.get("screen_count") or 0) or 1
        for k in ("address", "latitude", "longitude", "logo_url", "local_logo_path", "primary_city_slug"):
            if existing.get(k) in (None, "") and t.get(k) not in (None, ""):
                existing[k] = t[k]
        src = dict(existing.get("source_ids") or {})
        src.update(t.get("source_ids") or {})
        existing["source_ids"] = src


def _merge_movies(target: dict[str, dict[str, Any]], items: list[dict[str, Any]]) -> None:
    for m in items:
        mid = m.get("movie_id")
        if not mid:
            continue
        if mid not in target:
            target[mid] = json.loads(json.dumps(m))
            continue
        existing = target[mid]
        for k, v in m.items():
            if existing.get(k) in (None, "", [], {}) and v not in (None, "", [], {}):
                existing[k] = v
        if len(m.get("cast_crew") or []) > len(existing.get("cast_crew") or []):
            existing["cast_crew"] = m["cast_crew"]


def _merge_showtimes(target: dict[str, dict[str, Any]], items: list[dict[str, Any]]) -> None:
    for s in items:
        sid = s.get("show_id")
        if sid and sid not in target:
            target[sid] = s


def _to_payload(
    cities: dict[str, dict[str, Any]],
    theatres: dict[str, dict[str, Any]],
    movies: dict[str, dict[str, Any]],
    showtimes: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    return {
        "generated_at": utc_now_iso(),
        "cities": sorted(cities.values(), key=lambda c: c.get("city_name") or ""),
        "theatres": sorted(theatres.values(), key=lambda t: t.get("name") or ""),
        "movies": sorted(movies.values(), key=lambda m: m.get("title") or ""),
        "showtimes": sorted(showtimes.values(), key=lambda s: (s.get("date") or "", s.get("theatre_id") or "", s.get("start_at") or "")),
    }


def _collect_source(source: str, dates: list[str]) -> dict[str, Any]:
    collect_fn = collect_kerala_bms_today if source == "bms" else collect_kerala_district_today
    cities: dict[str, dict[str, Any]] = {}
    theatres: dict[str, dict[str, Any]] = {}
    movies: dict[str, dict[str, Any]] = {}
    showtimes: dict[str, dict[str, Any]] = {}
    errors: list[str] = []
    per_date_counts: dict[str, int] = {}

    for idx, d in enumerate(dates):
        t0 = time.perf_counter()
        print(f"\n[{source.upper()} {idx + 1}/{len(dates)}] collecting {d} ...", flush=True)
        result = None
        last_exc: Exception | None = None
        for attempt in range(1, 3):
            try:
                result, day_cities = collect_fn(
                    target_date=d,
                    enrich_tmdb=True,
                    download_logos=False,
                    include_coming_soon=(idx == 0),
                )
                last_exc = None
                break
            except Exception as exc:  # noqa: BLE001
                last_exc = exc
                print(f"[{source.upper()} {d}] attempt {attempt} failed: {exc}", flush=True)
                time.sleep(4)
        if result is None:
            errors.append(f"{d}: {last_exc}")
            per_date_counts[d] = 0
            continue

        day_dict = {
            "generated_at": utc_now_iso(),
            "cities": day_cities,
            "theatres": result.theatres,
            "movies": result.movies,
            "showtimes": result.showtimes,
        }
        (OUT_DIR / f"full_{source}_{d}.json").write_text(json.dumps(day_dict, ensure_ascii=False), encoding="utf-8")

        _merge_cities(cities, day_cities)
        _merge_theatres(theatres, result.theatres)
        _merge_movies(movies, result.movies)
        _merge_showtimes(showtimes, result.showtimes)
        per_date_counts[d] = len(result.showtimes)
        print(
            f"[{source.upper()} {d}] done in {time.perf_counter() - t0:.1f}s | "
            f"theatres={len(result.theatres)} movies={len(result.movies)} showtimes={len(result.showtimes)}",
            flush=True,
        )

    payload = _to_payload(cities, theatres, movies, showtimes)
    payload["source"] = source
    payload["dates"] = dates
    payload["per_date_counts"] = per_date_counts
    payload["errors"] = errors
    print(
        f"\n[{source.upper()}] AGGREGATE: cities={len(payload['cities'])} theatres={len(payload['theatres'])} "
        f"movies={len(payload['movies'])} showtimes={len(payload['showtimes'])} errors={len(errors)}",
        flush=True,
    )
    return payload


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    parser = argparse.ArgumentParser(description="Full-scale multi-date Kerala scraper + merge")
    parser.add_argument("--bms-days", type=int, default=7, help="BMS booking window days from today IST (default 7)")
    parser.add_argument("--district-days", type=int, default=4, help="District booking window days from today IST (default 4)")
    parser.add_argument("--bms-dates", type=str, default=None, help="Comma-separated BMS dates override")
    parser.add_argument("--district-dates", type=str, default=None, help="Comma-separated District dates override")
    parser.add_argument("--skip-bms", action="store_true")
    parser.add_argument("--skip-district", action="store_true")
    parser.add_argument("--skip-merge", action="store_true")
    parser.add_argument("--tag", type=str, default=None, help="Output date tag (default: today IST)")
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    today = datetime.now(IST).date().strftime("%Y-%m-%d")
    tag = args.tag or today

    bms_dates = (
        [d.strip() for d in args.bms_dates.split(",") if d.strip()]
        if args.bms_dates
        else _date_range(args.bms_days)
    )
    dist_dates = (
        [d.strip() for d in args.district_dates.split(",") if d.strip()]
        if args.district_dates
        else _date_range(args.district_days)
    )

    print(f"Full scrape tag={tag} | BMS dates={bms_dates} | District dates={dist_dates}", flush=True)
    t_all = time.perf_counter()

    bms_path = OUT_DIR / f"bms_kerala_full_{tag}.json"
    dist_path = OUT_DIR / f"district_kerala_full_{tag}.json"

    if not args.skip_bms:
        bms_payload = _collect_source("bms", bms_dates)
        bms_path.write_text(json.dumps(bms_payload, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"Saved {bms_path}", flush=True)
    elif not bms_path.exists():
        print(f"ERROR: missing {bms_path} for --skip-bms", file=sys.stderr)
        return 1

    if not args.skip_district:
        dist_payload = _collect_source("district", dist_dates)
        dist_path.write_text(json.dumps(dist_payload, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"Saved {dist_path}", flush=True)
    elif not dist_path.exists():
        print(f"ERROR: missing {dist_path} for --skip-district", file=sys.stderr)
        return 1

    if args.skip_merge:
        return 0

    from merge_kerala_sources import merge_kerala_sources

    out_json = OUT_DIR / f"kerala_bms_district_{tag}.json"
    out_db = OUT_DIR / f"kerala_bms_district_{tag}.sqlite"
    out_sql = OUT_DIR / f"kerala_bms_district_{tag}.sql"
    payload, _audit = merge_kerala_sources(bms_path, dist_path, out_json, out_db, out_sql)
    ok = validate_and_report(payload)

    # Guard against wrong TMDB/IMDb matches (e.g. same-title foreign film)
    from verify_movie_matches import verify_movies

    match_issues = verify_movies(payload)
    match_failures = [i for i in match_issues if i.get("reasons") or i.get("reason")]
    if match_issues:
        print("Movie match verification:", json.dumps(match_issues, ensure_ascii=False))
    if match_failures:
        print(f"ERROR: {len(match_failures)} movie TMDB/IMDb match issue(s)", file=sys.stderr)
        ok = False
    by_date: dict[str, int] = defaultdict(int)
    for s in payload.get("showtimes") or []:
        by_date[s.get("date") or "?"] += 1
    print("\nMerged showtimes by date:", dict(sorted(by_date.items())))
    print(f"Full scrape finished in {time.perf_counter() - t_all:.1f}s | merge validation={'PASSED' if ok else 'FAILED'}")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
