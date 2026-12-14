"""Disk-backed synchronization state and per-source health tracking (replaces Redis)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from models import SourceHealthReport, SyncRunSummary

DEFAULT_STATE_PATH = Path("output/sync_status.json")


def load_sync_state(path: Path = DEFAULT_STATE_PATH) -> dict[str, Any]:
    if path.exists():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {"sources": {}, "history": []}


def record_sync_run(summary: SyncRunSummary, *, path: Path = DEFAULT_STATE_PATH, max_history: int = 20) -> None:
    """Persist per-source health status and recent sync run history to disk."""
    state = load_sync_state(path)
    sources_map: dict[str, Any] = state.setdefault("sources", {})

    for report in summary.sources:
        prev = sources_map.get(report.source) or {}
        merged = report.model_dump(mode="json")
        if not report.last_success_at and prev.get("last_success_at"):
            merged["last_success_at"] = prev["last_success_at"]
        if not report.last_failure_at and prev.get("last_failure_at"):
            merged["last_failure_at"] = prev["last_failure_at"]
        sources_map[report.source] = merged

    history: list[dict[str, Any]] = state.setdefault("history", [])
    history.insert(0, summary.model_dump(mode="json"))
    state["history"] = history[:max_history]

    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(state, indent=2, ensure_ascii=False), encoding="utf-8")


def get_source_health(source: str, *, path: Path = DEFAULT_STATE_PATH) -> SourceHealthReport | None:
    state = load_sync_state(path)
    raw = (state.get("sources") or {}).get(source)
    if not isinstance(raw, dict):
        return None
    return SourceHealthReport(**raw)
