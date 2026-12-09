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
        },
        "requests": request_stats,
        "districts": district_outcomes,
    }


def format_report_text(report: Dict[str, Any]) -> str:
    lines = [
        f"BookMyShow 14-District Collection Report (Job #{report['jobId']})",
        f"Started: {report['startedAt']} | Finished: {report['finishedAt']}",
        f"Summary: {report['coverage']['districtCoverage']} | Showtimes: {report['coverage']['showtimeCoverage']} | Metadata: {report['coverage']['metadataCoverage']}",
        "",
    ]
    for d in report["districts"]:
        lines.extend([
            f"DISTRICT: {d['district'].upper()} ({d['bmsSlug']})",
            f"Movie discovery: {d['movieDiscoveryStatus']} ({d['moviesDiscovered']} movies)",
            f"Theatres discovered: {d['theatresDiscovered']}",
            f"Showtimes collected: {d['showtimesCollected']}",
            f"Requests: ok={d['requestsOk']} failed={d['requestsFailed']} retries={d['retries']} blocked={d['blocked']}",
            f"Metadata enrichment: {d['metadataStatus']}",
            f"Database persistence: {d['dbStatus']}",
            f"Completeness: {d['completeness']}",
            *(["Last error: " + d["lastError"]] if d.get("lastError") else []),
            "",
        ])
    return "\n".join(lines)


def write_report_files(report: Dict[str, Any], reports_dir: Path) -> Path:
    reports_dir.mkdir(parents=True, exist_ok=True)
    json_path = reports_dir / "bms-14-districts-latest.json"
    txt_path = reports_dir / "bms-14-districts-latest.txt"
    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    txt_path.write_text(format_report_text(report), encoding="utf-8")
    return json_path
