"""Command-line entry point for running, monitoring, and scheduling the 14-district BMS scraper."""
from __future__ import annotations

import argparse
import json
import signal
import sys
import time

from .config.settings import load_settings
from .monitoring.collection_report import format_report_text
from .monitoring.scraper_health import browse_district_showtimes, compute_scraper_health
from .scheduler.collection_jobs import BmsCollectionRunner
from .scheduler.scheduler import BmsBackgroundScheduler
from .storage.database import connect_sqlite
from .storage.repositories import ScraperRepository


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="ShowScout Automated 14-District BookMyShow Scraper")
    sub = parser.add_subparsers(dest="command", required=True)

    c_p = sub.add_parser("collect", help="Run a BMS collection cycle across Kerala districts")
    c_p.add_argument("--mode", choices=["full", "movies", "showtimes", "theatres", "retry-failed"], default="full")
    c_p.add_argument("--districts", default="", help="Comma-separated Kerala district names/slugs (default: all 14)")
    c_p.add_argument("--all-districts", action="store_true", help="Explicitly run across all 14 Kerala districts")
    c_p.add_argument("--dates", default="today,tomorrow", help="Comma-separated dates: today, tomorrow, or YYYY-MM-DD")
    c_p.add_argument("--concurrency", type=int, default=None)
    c_p.add_argument("--max-movies", type=int, default=None)
    c_p.add_argument("--json", action="store_true", help="Print JSON output only")

    s_p = sub.add_parser("status", help="Inspect SQLite BMS scraper health and 14-district status")
    s_p.add_argument("--json", action="store_true")

    b_p = sub.add_parser("browse", help="Query live BMS theatres, movies & showtimes for a district")
    b_p.add_argument("--district", required=True)
    b_p.add_argument("--date", default="")
    b_p.add_argument("--json", action="store_true")

    d_p = sub.add_parser("scheduler", help="Run persistent background scheduler daemon")
    d_p.add_argument("--no-immediate", action="store_true")

    args = parser.parse_args(argv)
    settings = load_settings()
    if getattr(args, "max_movies", None):
        settings.max_movies_per_district = int(args.max_movies)

    conn = connect_sqlite(settings.db_path)
    repo = ScraperRepository(conn)

    if args.command == "status":
        health = compute_scraper_health(conn)
        print(json.dumps(health, indent=2))
        conn.close()
        return 0

    if args.command == "browse":
        payload = browse_district_showtimes(conn, args.district, args.date or None)
        print(json.dumps(payload, indent=2))
        conn.close()
        return 0

    runner = BmsCollectionRunner(settings, repo)

    if args.command == "collect":
        districts = None if (args.all_districts or not args.districts) else [d.strip() for d in args.districts.split(",") if d.strip()]
        if args.mode == "retry-failed" and not districts:
            health = compute_scraper_health(conn)
            districts = [
                d["districtSlug"]
                for d in health["districts"]
                if d["status"] in ("source_unavailable", "partially_operational", "no_data", "not_tested")
            ]
            effective_mode = "full"
        else:
            effective_mode = args.mode
        target_dates = [x.strip() for x in args.dates.split(",") if x.strip()] if args.dates else None

        res = runner.run_collection(
            mode=effective_mode,
            districts=districts,
            target_dates=target_dates,
            concurrency=args.concurrency,
        )
        if args.json:
            print(json.dumps(res, indent=2))
        else:
            if res.get("report"):
                print(format_report_text(res["report"]))
            else:
                print(json.dumps(res, indent=2))
        conn.close()
        return 0 if res.get("status") in ("completed", "partial") else 1

    if args.command == "scheduler":
        sched = BmsBackgroundScheduler(settings, runner)
        stopping = False

        def _handle_sig(*_a):
            nonlocal stopping
            stopping = True
            sched.stop()

        signal.signal(signal.SIGINT, _handle_sig)
        signal.signal(signal.SIGTERM, _handle_sig)
        sched.start(run_immediately=not args.no_immediate)
        while not stopping:
            time.sleep(1.0)
        conn.close()
        return 0

    conn.close()
    return 1


if __name__ == "__main__":
    sys.exit(main())
