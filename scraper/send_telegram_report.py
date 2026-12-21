"""Standalone Telegram report sender for ShowScout GitHub Actions scrape workflow.

Always runs as the final step with `if: always()` so validation failures, AI HOLD,
publish success/failure, crashes, and timeouts are all reported accurately.
"""

from __future__ import annotations

import argparse
import html
import json
import os
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

import httpx

IST = timezone(timedelta(hours=5, minutes=30))


def _format_ist_now() -> str:
    now = datetime.now(IST)
    day = now.day
    month = now.strftime("%b")
    year = now.year
    time_part = now.strftime("%I:%M %p").lstrip("0").upper()
    return f"{day} {month} {year} · {time_part} IST"


def _esc(val: object) -> str:
    return html.escape(str(val or ""), quote=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Send ShowScout scrape workflow report to Telegram")
    parser.add_argument("--checks-status", default="unknown", help="PASS, FAIL, or SKIPPED")
    parser.add_argument("--review-file", default="", help="Path to ai_review.py output JSON")
    parser.add_argument("--publish-file", default="", help="Path to publish-turso.ts output JSON")
    parser.add_argument("--published", default="no", help="yes or no")
    parser.add_argument("--days", default="7", help="Days scraped")
    parser.add_argument("--duration", default="0s", help="Workflow duration string")
    parser.add_argument("--job-status", default="success", help="GitHub job status")
    parser.add_argument("--note", default="", help="Optional status note (e.g. crash/timeout/report-only)")
    parser.add_argument("--run-url", default="", help="GitHub Actions run URL")
    args = parser.parse_args()

    token = (os.getenv("TELEGRAM_BOT_TOKEN") or "").strip()
    chat_id = (os.getenv("TELEGRAM_CHAT_ID") or "").strip()
    if not token or not chat_id:
        print("[telegram-report] Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID — skipping send.", file=sys.stderr)
        return 0

    ai_decision = "SKIPPED"
    ai_summary = ""
    issues: list[str] = []
    new_shows = "—"
    failed_pairs = "—"
    if args.review_file and Path(args.review_file).exists():
        try:
            rev = json.loads(Path(args.review_file).read_text(encoding="utf-8"))
            ai_decision = str(rev.get("decision") or "HOLD").upper()
            ai_summary = str(rev.get("summary") or "").strip()
            issues = [str(i) for i in (rev.get("issues") or []) if str(i).strip()][:8]
            diff = rev.get("diff") or {}
            if "staged_showtimes_total" in diff:
                delta = diff.get("showtimes_diff", 0)
                sign = "+" if isinstance(delta, int) and delta > 0 else ""
                pct = diff.get("pct_change")
                pct_str = f" ({sign}{pct}%)" if pct is not None else ""
                new_shows = f"{diff['staged_showtimes_total']} ({sign}{delta}{pct_str})"
            if "failed_pairs" in diff:
                failed_pairs = str(diff["failed_pairs"])
        except Exception:
            ai_decision = "HOLD"
            issues = ["Could not parse review.json"]

    published = "yes" if args.published.strip().lower() == "yes" else "no"
    pub_detail = ""
    if args.publish_file and Path(args.publish_file).exists():
        try:
            pub = json.loads(Path(args.publish_file).read_text(encoding="utf-8"))
            pub_detail = (
                f"replaced_del={pub.get('replacedShowsDeleted', 0)}, "
                f"inserted={pub.get('showsInserted', 0)}, "
                f"past_del={pub.get('deletedPastShows', 0)}"
            )
        except Exception:
            pass

    if args.job_status == "cancelled":
        heading = "⏱️ <b>ShowScout Scrape Cancelled / Timed Out</b>"
    elif args.job_status == "failure" and args.checks_status != "FAIL":
        heading = "💥 <b>ShowScout Scrape Crashed</b>"
    elif args.checks_status == "FAIL":
        heading = "🛑 <b>ShowScout Scrape Checks FAILED</b>"
    elif ai_decision == "GO" and published == "yes":
        heading = "✅ <b>ShowScout Scrape Published</b>"
    elif ai_decision == "GO":
        heading = "📋 <b>ShowScout Scrape Report (Not Published)</b>"
    else:
        heading = "⚠️ <b>ShowScout Scrape On Hold</b>"

    blocks = [f"{heading}\n━━━━━━━━━━━━━━━"]

    summary_lines = [
        f"• <b>Checks:</b> {_esc(args.checks_status.upper())}",
        f"• <b>AI Review:</b> {_esc(ai_decision)}",
        f"• <b>Published:</b> <b>{_esc(published)}</b>",
        f"• <b>Days scraped:</b> {_esc(args.days)}",
        f"• <b>Shows:</b> {_esc(new_shows)}",
        f"• <b>Failed venues:</b> {_esc(failed_pairs)}",
        f"• <b>Duration:</b> {_esc(args.duration)}",
    ]
    if pub_detail:
        summary_lines.append(f"• <b>DB sync:</b> {_esc(pub_detail)}")
    if args.note:
        summary_lines.append(f"• <b>Note:</b> {_esc(args.note)}")
    blocks.append("\n".join(summary_lines))

    if ai_summary:
        blocks.append(f"<blockquote>{_esc(ai_summary)}</blockquote>")

    if issues:
        issue_lines = "\n".join(f"– {_esc(i)}" for i in issues)
        blocks.append(f"<b>Issues</b>\n{issue_lines}")

    if args.run_url:
        blocks.append(f'🔗 <a href="{_esc(args.run_url)}">View workflow run</a>')

    blocks.append(f"🕐 {_format_ist_now()}")
    text = "\n\n".join(blocks)

    try:
        res = httpx.post(
            f"https://api.telegram.org/bot{token}/sendMessage",
            json={
                "chat_id": chat_id,
                "text": text,
                "parse_mode": "HTML",
                "link_preview_options": {"is_disabled": True},
            },
            timeout=20.0,
        )
        if res.status_code != 200:
            print(f"[telegram-report] Telegram returned HTTP {res.status_code}", file=sys.stderr)
            return 1
        print("[telegram-report] Sent successfully.")
        return 0
    except Exception as exc:
        print(f"[telegram-report] Send failed: {type(exc).__name__}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
