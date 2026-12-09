"""Collection completeness and per-district operational reporting (Section 18)."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List


def build_collection_report(
    *,
    job_id: int,
    started_at: str,
    finished_at: str,
    district_outcomes: List[Dict[str, Any]],
    request_stats: Dict[str, int],
    global_movies_count: int,
    enriched_movies_count: int,
) -> Dict[str, Any]:
    verified_count = sum(1 for d in district_outcomes if d["completeness"] == "VERIFIED")
    partial_count = sum(1 for d in district_outcomes if d["completeness"] == "PARTIAL")
    failed_count = sum(1 for d in district_outcomes if d["completeness"] == "FAILED")

    return {
        "provider": "bookmyshow",
        "jobId": job_id,
        "startedAt": started_at,
        "finishedAt": finished_at,
        "coverage": {
            "districtCoverage": f"{len(district_outcomes)}/14 attempted ({verified_count} VERIFIED, {partial_count} PARTIAL, {failed_count} FAILED)",
            "movieCoverage": global_movies_count,
            "metadataCoverage": enriched_movies_count,
            "theatreCoverage": sum(d["theatresDiscovered"] for d in district_outcomes),
            "showtimeCoverage": sum(d["showtimesCollected"] for d in district_outcomes),
            "todayShowtimes": sum(d.get("todayShowtimes", 0) for d in district_outcomes),
            "tomorrowShowtimes": sum(d.get("tomorrowShowtimes", 0) for d in district_outcomes),
            "withScreenCount": sum(d.get("withScreenCount", 0) for d in district_outcomes),
            "withPricingCount": sum(d.get("withPricingCount", 0) for d in district_outcomes),
            "parseErrors": sum(d.get("parseErrors", 0) for d in district_outcomes),
        },
        "requests": request_stats,
        "districts": district_outcomes,
    }


def format_report_text(report: Dict[str, Any]) -> str:
    lines = [
        f"BookMyShow 14-District Collection Report (Job #{report['jobId']})",
        f"Started: {report['startedAt']} | Finished: {report['finishedAt']}",
        f"Summary: {report['coverage']['districtCoverage']} | Showtimes: {report['coverage']['showtimeCoverage']} (Today: {report['coverage'].get('todayShowtimes', 0)}, Tomorrow: {report['coverage'].get('tomorrowShowtimes', 0)}) | Screens: {report['coverage'].get('withScreenCount', 0)} | Pricing: {report['coverage'].get('withPricingCount', 0)} | Metadata: {report['coverage']['metadataCoverage']}",
        "",
    ]
    for d in report["districts"]:
        lines.extend([
            f"DISTRICT: {d['district'].upper()} ({d['bmsSlug']})",
            f"Movie discovery: {d['movieDiscoveryStatus']} ({d['moviesDiscovered']} movies)",
            f"Theatres discovered: {d['theatresDiscovered']}",
            f"Showtimes collected: {d['showtimesCollected']} (today={d.get('todayShowtimes', 0)}, tomorrow={d.get('tomorrowShowtimes', 0)}, withScreen={d.get('withScreenCount', 0)}, withPricing={d.get('withPricingCount', 0)})",
            f"Screen info status: {d.get('screenInformationStatus', 'unavailable')}",
            f"Requests: ok={d['requestsOk']} failed={d['requestsFailed']} retries={d['retries']} blocked={d['blocked']} parseErrors={d.get('parseErrors', 0)}",
            f"Metadata enrichment: {d['metadataStatus']}",
            f"Database persistence: {d['dbStatus']}",
            f"Completeness: {d['completeness']}",
            *(["Last error: " + d["lastError"]] if d.get("lastError") else []),
            "",
        ])
    return "\n".join(lines)


def write_report_files(report: Dict[str, Any], reports_dir: Path) -> Path:
    reports_dir.mkdir(parents=True, exist_ok=True)
    text_body = format_report_text(report)
    json_body = json.dumps(report, indent=2)
    for stem in ("bms-14-districts-latest", "bms-kerala-live-latest"):
        (reports_dir / f"{stem}.json").write_text(json_body, encoding="utf-8")
        (reports_dir / f"{stem}.txt").write_text(text_body, encoding="utf-8")
    return reports_dir / "bms-kerala-live-latest.json"
