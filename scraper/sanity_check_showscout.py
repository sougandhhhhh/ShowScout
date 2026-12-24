"""Publish gate comparing candidate showscout_data.json against showscout_data.last_good.json."""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

IST = timezone(timedelta(hours=5, minutes=30))


def _count_both_showtimes(showtimes: list[dict[str, Any]]) -> int:
    cnt = 0
    for s in showtimes:
        srcs = set((s.get("booking_urls") or {}).keys()) | set((s.get("status") or {}).keys()) | set((s.get("prices") or {}).keys())
        if "bms" in srcs and "district" in srcs:
            cnt += 1
    return cnt


def _future_showtimes(showtimes: list[dict[str, Any]], now_ist: datetime) -> list[dict[str, Any]]:
    out = []
    for s in showtimes:
        try:
            if datetime.fromisoformat(s["start_at"]) >= now_ist:
                out.append(s)
        except Exception:
            out.append(s)
    return out


def _check_required_fields(data: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    req_rules = [
        ("cities", data.get("cities") or [], ["city_slug", "city_name", "district"]),
        ("theatres", data.get("theatres") or [], ["theatre_id", "name", "primary_city_slug"]),
        ("movies", data.get("movies") or [], ["movie_id", "title"]),
        ("showtimes", data.get("showtimes") or [], ["show_id", "date", "show_time", "start_at", "theatre_id", "movie_id", "language", "screen_format", "scraped_at"]),
    ]
    for tbl, rows, req_fields in req_rules:
        for idx, row in enumerate(rows):
            for f in req_fields:
                if row.get(f) is None or row.get(f) == "":
                    errors.append(f"{tbl}[{idx}].{f} missing")
    return errors


def _pct_change(old: int, new: int) -> str:
    if old == 0:
        return "n/a" if new == 0 else "+inf%"
    pct = ((new - old) / old) * 100.0
    return f"{pct:+.1f}%"


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    parser = argparse.ArgumentParser(description="ShowScout publish sanity check")
    parser.add_argument("candidate", nargs="?", default="showscout_data.json", help="Candidate JSON path")
    parser.add_argument("--last-good", default="showscout_data.last_good.json", help="Baseline last_good JSON path")
    parser.add_argument("--baseline", default="", help="Turso baseline summary JSON (compares ONLY scraped dates)")
    parser.add_argument("--update-last-good", action="store_true", help="Update last_good if check passes")
    args = parser.parse_args()

    cand_path = Path(args.candidate)
    last_path = Path(args.last_good)
    baseline_path = Path(args.baseline) if args.baseline else None

    if not cand_path.exists():
        print(f"ERROR: Candidate file not found: {cand_path}", file=sys.stderr)
        return 1

    cand = json.loads(cand_path.read_text(encoding="utf-8"))
    now_ist = datetime.now(IST)

    c_cities = len(cand.get("cities") or [])
    c_theatres = len(cand.get("theatres") or [])
    c_movies = len(cand.get("movies") or [])
    c_shows_all = cand.get("showtimes") or []
    c_shows_fut = _future_showtimes(c_shows_all, now_ist)
    c_both = _count_both_showtimes(c_shows_all)
    c_null_prices = sum(1 for s in c_shows_all if s.get("price_min") is None or not (s.get("prices")))
    null_price_pct = (c_null_prices / len(c_shows_all) * 100.0) if c_shows_all else 0.0
    req_errors = _check_required_fields(cand)

    print("\n" + "=" * 72)
    print("SHOWSCOUT SANITY CHECK (PUBLISH GATE)")
    print("=" * 72)

    # Prefer Turso baseline summary (compares ONLY dates present in candidate scrape_manifest)
    if baseline_path and baseline_path.exists():
        base = json.loads(baseline_path.read_text(encoding="utf-8"))
        manifest = cand.get("scrape_manifest") or {}
        scoped_dates = set(
            manifest.get("dates")
            or [s.get("date") for s in c_shows_all if s.get("date")]
        )
        scoped_shows = [s for s in c_shows_all if s.get("date") in scoped_dates]
        base_by_date = base.get("showtimes_by_date") or {}
        p_shows_scoped = sum(int(base_by_date.get(d, 0)) for d in scoped_dates)
        p_theatres = int(base.get("theatres_count") or 0)
        p_movies = int(base.get("movies_count") or 0)
        p_active_movies = int(base.get("active_movies_count")) if base.get("active_movies_count") is not None else None
        c_shows_scoped = len(scoped_shows)
        c_active_movies = len({s.get("movie_id") for s in scoped_shows if s.get("movie_id")})
        failed_pairs = len(manifest.get("failed_pairs") or [])
        succeeded_pairs = len(manifest.get("succeeded_pairs") or [])
        total_pairs = succeeded_pairs + failed_pairs
        fail_rate = (failed_pairs / total_pairs * 100.0) if total_pairs > 0 else 0.0

        print(f"Baseline: Turso summary (scoped dates: {sorted(scoped_dates)})")
        print("\n| Metric | Turso Baseline | Candidate | % Change |")
        print("| --- | ---: | ---: | ---: |")
        print(f"| theatres | {p_theatres} | {c_theatres} | {_pct_change(p_theatres, c_theatres)} |")
        print(f"| movies (total w/ coming_soon) | {p_movies} | {c_movies} | {_pct_change(p_movies, c_movies)} |")
        if p_active_movies is not None:
            print(f"| active movies (scoped dates) | {p_active_movies} | {c_active_movies} | {_pct_change(p_active_movies, c_active_movies)} |")
        print(f"| showtimes (scoped dates) | {p_shows_scoped} | {c_shows_scoped} | {_pct_change(p_shows_scoped, c_shows_scoped)} |")
        print(f"| venue/date fail rate | — | {failed_pairs}/{total_pairs} ({fail_rate:.1f}%) | — |")
        print(f"| null prices | — | {c_null_prices} ({null_price_pct:.1f}%) | — |")

        failures: list[str] = []
        if p_shows_scoped > 0 and c_shows_scoped < p_shows_scoped * 0.70:
            failures.append(f"Scoped showtimes dropped by >30% ({p_shows_scoped} -> {c_shows_scoped})")
        if c_shows_scoped == 0 and p_shows_scoped > 0:
            failures.append("Scoped showtimes dropped to 0")
        if total_pairs > 0 and fail_rate > 25.0:
            failures.append(f"Venue/date failure rate {fail_rate:.1f}% > 25% ({failed_pairs}/{total_pairs})")
        if p_theatres > 0 and abs(c_theatres - p_theatres) / p_theatres > 0.25:
            failures.append(f"Theatres changed by >25% ({p_theatres} -> {c_theatres})")
        if p_active_movies is not None and p_active_movies > 0 and c_active_movies < p_active_movies * 0.65:
            failures.append(f"Active movies dropped by >35% ({p_active_movies} -> {c_active_movies})")
        if null_price_pct > 10.0:
            failures.append(f"Null prices {null_price_pct:.1f}% > 10%")
        if req_errors:
            failures.append(f"Missing required fields: {len(req_errors)} ({req_errors[:3]})")

        if failures:
            print("\nSANITY CHECK FAILED:")
            for f in failures:
                print(f"  - {f}")
            return 1

        print("\nSANITY CHECK PASSED.")
        return 0

    if not last_path.exists():
        print(f"Baseline {last_path} does not exist yet — treating {cand_path} as initial baseline.")
        print("\n| Metric | Old | New | % Change |")
        print("| --- | ---: | ---: | ---: |")
        print(f"| cities | — | {c_cities} | baseline |")
        print(f"| theatres | — | {c_theatres} | baseline |")
        print(f"| movies | — | {c_movies} | baseline |")
        print(f"| showtimes (total) | — | {len(c_shows_all)} | baseline |")
        print(f"| showtimes (future) | — | {len(c_shows_fut)} | baseline |")
        print(f"| showtimes (both) | — | {c_both} | baseline |")
        print(f"| null prices | — | {c_null_prices} ({null_price_pct:.1f}%) | — |")

        failures: list[str] = []
        if null_price_pct > 10.0:
            failures.append(f"Null prices {null_price_pct:.1f}% > 10%")
        if req_errors:
            failures.append(f"Missing required fields: {len(req_errors)} ({req_errors[:3]})")
        if failures:
            print("\nSANITY CHECK FAILED:", "; ".join(failures), file=sys.stderr)
            return 1

        shutil.copy2(cand_path, last_path)
        print(f"\nSANITY CHECK PASSED. Saved initial baseline to {last_path}.")
        return 0

    prev = json.loads(last_path.read_text(encoding="utf-8"))
    p_cities = len(prev.get("cities") or [])
    p_theatres = len(prev.get("theatres") or [])
    p_movies = len(prev.get("movies") or [])
    p_shows_all = prev.get("showtimes") or []
    p_shows_fut = _future_showtimes(p_shows_all, now_ist)
    p_both = _count_both_showtimes(p_shows_all)

    print("\n| Metric | Old (last_good) | New | % Change |")
    print("| --- | ---: | ---: | ---: |")
    print(f"| cities | {p_cities} | {c_cities} | {_pct_change(p_cities, c_cities)} |")
    print(f"| theatres | {p_theatres} | {c_theatres} | {_pct_change(p_theatres, c_theatres)} |")
    print(f"| movies | {p_movies} | {c_movies} | {_pct_change(p_movies, c_movies)} |")
    print(f"| showtimes (total) | {len(p_shows_all)} | {len(c_shows_all)} | {_pct_change(len(p_shows_all), len(c_shows_all))} |")
    print(f"| showtimes (future) | {len(p_shows_fut)} | {len(c_shows_fut)} | {_pct_change(len(p_shows_fut), len(c_shows_fut))} |")
    print(f"| showtimes (both) | {p_both} | {c_both} | {_pct_change(p_both, c_both)} |")
    print(f"| null prices | — | {c_null_prices} ({null_price_pct:.1f}%) | — |")

    failures = []
    # 1. Showtimes drop > 30% (compare future shows if baseline has future shows, else total)
    if len(p_shows_fut) > 0:
        if len(c_shows_fut) < len(p_shows_fut) * 0.70:
            failures.append(f"Future showtimes dropped by >30% ({len(p_shows_fut)} -> {len(c_shows_fut)})")
    elif len(p_shows_all) > 0 and len(c_shows_all) < len(p_shows_all) * 0.70:
        failures.append(f"Showtimes dropped by >30% ({len(p_shows_all)} -> {len(c_shows_all)})")

    # 2. Theatres or movies change > 20%
    if p_theatres > 0 and abs(c_theatres - p_theatres) / p_theatres > 0.20:
        failures.append(f"Theatres changed by >20% ({p_theatres} -> {c_theatres})")
    if p_movies > 0 and abs(c_movies - p_movies) / p_movies > 0.20:
        failures.append(f"Movies changed by >20% ({p_movies} -> {c_movies})")

    # 3. 'both' showtimes drop > 50%
    if p_both > 0 and c_both < p_both * 0.50:
        failures.append(f"'both' showtimes dropped by >50% ({p_both} -> {c_both})")

    # 4. >10% null prices
    if null_price_pct > 10.0:
        failures.append(f"Null prices {null_price_pct:.1f}% > 10%")

    # 5. Missing required fields
    if req_errors:
        failures.append(f"Missing required fields: {len(req_errors)} ({req_errors[:3]})")

    if failures:
        print("\nSANITY CHECK FAILED:")
        for f in failures:
            print(f"  - {f}")
        return 1

    print("\nSANITY CHECK PASSED.")
    if args.update_last_good:
        shutil.copy2(cand_path, last_path)
        print(f"Updated {last_path}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
