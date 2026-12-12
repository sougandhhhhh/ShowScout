"""CLI entry point for the ShowScout Kerala seats.movie extraction pipeline."""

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

from crawl4ai import AsyncWebCrawler, CacheMode

from crawler_config import build_browser_config, build_dispatcher, build_run_config
from models import ShowScoutPayload, ShowScoutShowtime, ShowScoutTheatre, utc_now_iso
from seats_discovery import (
    RequestAudit,
    crawl_with_dispatcher,
    discover_city_theatres,
    discover_kerala_cities,
)
from seats_parsers import (
    IST,
    build_canonical_cities,
    deduplicate_theatres,
    extract_venue_showtimes_payload,
    merge_movies_and_relink_showtimes,
    parse_showtimes_for_venue,
)
from tmdb_enricher import enrich_movies_with_tmdb
from validate_showscout import validate_and_report


def _default_dates_ist() -> list[str]:
    now_ist = datetime.now(IST).date()
    return [now_ist.strftime("%Y-%m-%d"), (now_ist + timedelta(days=1)).strftime("%Y-%m-%d")]


async def run_pipeline(args: argparse.Namespace) -> int:
    t0 = time.monotonic()
    target_dates = [d.strip() for d in args.dates.split(",") if d.strip()] if args.dates else _default_dates_ist()
    today_ist_str = datetime.now(IST).strftime("%Y-%m-%d")

    cache_mode = CacheMode.BYPASS if args.fresh else CacheMode.ENABLED
    browser_cfg = build_browser_config(
        headless=True,
        verbose=False,
        enable_stealth=True,
        light_mode=True,
        text_mode=True,
        avoid_ads=True,
    )
    run_cfg = build_run_config(
        cache_mode=cache_mode,
        check_robots_txt=True,
        capture_network_requests=True,
        verbose=False,
    )
    dispatcher = build_dispatcher(max_session_permit=args.concurrency)
    audit = RequestAudit()

    only_cities = (
        [c.strip().lower() for c in args.cities.split(",") if c.strip()]
        if args.cities
        else None
    )

    all_showtimes: list[ShowScoutShowtime] = []
    show_title_hints: dict[str, str] = {}

    async with AsyncWebCrawler(config=browser_cfg) as crawler:
        # Phase 1A: Discover Kerala cities & movie listings
        discovered_cities, movies_raw_by_city = await discover_kerala_cities(
            crawler,
            run_cfg,
            audit,
            only_cities=only_cities,
            dispatcher=dispatcher,
        )
        if not discovered_cities:
            print("No matching Kerala cities found on seats.movie.", file=sys.stderr)
            return 1

        city_by_slug = {c.city_slug: c for c in discovered_cities}

        # Phase 1B: Discover theatres per active city
        venues_by_city = await discover_city_theatres(
            crawler,
            run_cfg,
            discovered_cities,
            audit,
            dispatcher=dispatcher,
        )

        raw_entries: list[tuple[dict[str, Any], str, str, str | None]] = []
        for slug, (venues_raw, code_to_url) in venues_by_city.items():
            city_obj = city_by_slug[slug]
            for v in venues_raw:
                code = str(v.get("venue_code") or "").strip().upper()
                url = code_to_url.get(code)
                raw_entries.append((v, slug, city_obj.city_name, url))

        theatres, theatre_urls, _, dedup_stats = deduplicate_theatres(raw_entries)
        audit.pages_skipped_dedup += dedup_stats["duplicates_merged"]

        # Phase 2: Crawl each unique theatre once per target date
        theatre_screens: dict[str, int] = {}
        now_ist = datetime.now(IST)

        if not args.skip_showtimes and theatres:
            for target_date in target_dates:
                url_to_theatre: dict[str, ShowScoutTheatre] = {}
                crawl_urls: list[str] = []
                for t in theatres:
                    for raw_u in theatre_urls[t.theatre_id]:
                        base = raw_u.split("?")[0]
                        target_url = f"{base}?date={target_date}"
                        if target_url not in url_to_theatre:
                            url_to_theatre[target_url] = t
                            crawl_urls.append(target_url)

                print(f"\n[phase 2] Fetching {target_date} showtimes ({len(crawl_urls)} venue URLs for {len(theatres)} unique theatres)...", flush=True)
                crawled = await crawl_with_dispatcher(
                    crawler,
                    crawl_urls,
                    run_cfg,
                    audit,
                    concurrency=args.concurrency,
                )

                for target_url, res in crawled.items():
                    t = url_to_theatre[target_url]
                    showtimes_data, _, _ = extract_venue_showtimes_payload(res.html)
                    if not showtimes_data:
                        continue
                    shows, title_hints, sc_count = parse_showtimes_for_venue(
                        showtimes_data,
                        t,
                        target_date=target_date,
                        now_ist=now_ist,
                    )
                    all_showtimes.extend(shows)
                    show_title_hints.update(title_hints)
                    if sc_count is not None:
                        theatre_screens[t.theatre_id] = max(theatre_screens.get(t.theatre_id, 0), sc_count)

        for t in theatres:
            if t.theatre_id in theatre_screens and theatre_screens[t.theatre_id] >= 1:
                t.screen_count = theatre_screens[t.theatre_id]

        # Phase 3: Deduplicate movies globally & merge cross-source showtimes
        movies, all_showtimes = merge_movies_and_relink_showtimes(
            movies_raw_by_city,
            all_showtimes,
            show_title_hints,
            today_ist_str,
        )

        cities = build_canonical_cities(
            [(c.city_slug, c.city_name) for c in discovered_cities],
            theatres,
        )

    # Phase 4: TMDB enrichment (title + release year, disk cached)
    movie_dicts = [m.model_dump(mode="json") for m in movies]
    tmdb_matched, tmdb_unmatched = enrich_movies_with_tmdb(movie_dicts, api_key=args.tmdb_key)

    payload = ShowScoutPayload(
        generated_at=utc_now_iso(),
        cities=cities,
        theatres=theatres,
        movies=[],
        showtimes=all_showtimes,
    )
    payload_dict = payload.model_dump(mode="json")
    payload_dict["movies"] = movie_dicts

    # Print Request Audit
    elapsed = time.monotonic() - t0
    avg_reqs = (audit.total_http_requests / audit.pages_requested) if audit.pages_requested else 0.0
    print("\n=== REQUEST AUDIT ===")
    print(f"Target dates: {target_dates}")
    print(f"Pages requested: {audit.pages_requested} (succeeded={audit.pages_succeeded}), skipped_dedup={audit.pages_skipped_dedup}")
    print(f"Total HTTP requests: {audit.total_http_requests} (avg {avg_reqs:.1f}/page), seats.movie hits={audit.seats_movie_hits}")
    print(f"403/429 responses: {audit.blocked_403_429}, failed URLs: {len(audit.failed_urls)}, runtime: {elapsed:.1f}s")
    print(f"TMDB enrichment: {tmdb_matched} matched, {tmdb_unmatched} unmatched")

    # Phase 5: Validate before overwriting showscout_data.json
    out_path = Path(args.out)
    tmp_path = out_path.with_suffix(".json.tmp")
    tmp_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path.write_text(json.dumps(payload_dict, indent=2, ensure_ascii=False), encoding="utf-8")

    ok = validate_and_report(payload_dict, auto_merged_pairs=dedup_stats.get("auto_merged_pairs"))
    if not ok:
        print(f"\nERROR: Validation failed. Previous {out_path} was NOT overwritten (staged at {tmp_path}).", file=sys.stderr)
        return 1

    tmp_path.replace(out_path)
    print(f"\nSaved validated output to {out_path} ({out_path.stat().st_size / 1024:.1f} KB)")
    return 0


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="ShowScout Kerala seats.movie scraper (outputs showscout_data.json)"
    )
    parser.add_argument(
        "--cities",
        type=str,
        default=None,
        help="Optional comma-separated Kerala city slugs (default: all Kerala)",
    )
    parser.add_argument(
        "--dates",
        type=str,
        default=None,
        help="Comma-separated YYYY-MM-DD dates (default: today,tomorrow IST)",
    )
    parser.add_argument(
        "--skip-showtimes",
        action="store_true",
        help="Skip individual theatre showtime pages",
    )
    parser.add_argument(
        "--fresh",
        action="store_true",
        help="Bypass Crawl4AI cache for a live scrape",
    )
    parser.add_argument(
        "--concurrency",
        type=int,
        default=3,
        help="Max concurrent browser sessions (default: 3)",
    )
    parser.add_argument(
        "--tmdb-key",
        type=str,
        default=None,
        help="TMDB API key (defaults to TMDB_API_KEY in .env / environment)",
    )
    parser.add_argument(
        "--out",
        type=str,
        default="showscout_data.json",
        help="Output JSON file path (default: showscout_data.json)",
    )
    return parser


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    args = build_arg_parser().parse_args()
    return asyncio.run(run_pipeline(args))


if __name__ == "__main__":
    raise SystemExit(main())
