"""Remove zero-show duplicate theatres from the final ShowScout dataset.

Merges cross-source / same-name duplicate venues (which have no showtimes)
into their canonical entry and removes them from the theatres list.
Also cleans the matching rows from data/showscout.db.
"""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_FILE = ROOT / "showscout_data.json"
DB_FILE = ROOT / "data" / "showscout.db"

# duplicate_id -> canonical_id
DUPLICATES = {
    "CTPR": "CRPR",   # Chellam Theatre Puthoor (same name/city/coords)
    "SPMT": "SPTT",   # Sree Padmanabha Theatre East Fort (same name/city/coords)
    "DCGO": "4759",   # Devaky Cinemas Guruvayoor (same venue as Devaki Cinemas)
    "VKTK": "1102649",  # Vinayaka Theater Complex 71 (same venue as Vinayaka Theatre Complex)
}


def main() -> None:
    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    theatre_ids = {t["theatre_id"] for t in data["theatres"]}
    for dup, canon in DUPLICATES.items():
        if dup not in theatre_ids:
            print(f"skip {dup}: not present")
            continue
        if canon not in theatre_ids:
            raise SystemExit(f"canonical {canon} missing for {dup}")

    dup_ids = [d for d in DUPLICATES if d in theatre_ids]
    show_refs = [s for s in data["showtimes"] if s["theatre_id"] in dup_ids]
    if show_refs:
        raise SystemExit(f"{len(show_refs)} showtimes still reference duplicate theatres")

    # Merge optional fields into canonical entries before removal.
    by_id = {t["theatre_id"]: t for t in data["theatres"]}
    for dup, canon in DUPLICATES.items():
        if dup not in by_id:
            continue
        src, dst = by_id[dup], by_id[canon]
        for field in ("logo_url", "local_logo_path", "amenities", "address"):
            if not dst.get(field) and src.get(field):
                dst[field] = src[field]

    data["theatres"] = [t for t in data["theatres"] if t["theatre_id"] not in dup_ids]
    DATA_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"removed {len(dup_ids)} duplicate theatres: {dup_ids}")
    print(f"theatres now: {len(data['theatres'])}, showtimes: {len(data['showtimes'])}")

    if DB_FILE.exists():
        con = sqlite3.connect(DB_FILE)
        cur = con.cursor()
        for ext_id in dup_ids:
            row = cur.execute("SELECT id FROM theatres WHERE external_id = ?", (ext_id,)).fetchone()
            if not row:
                print(f"db: {ext_id} not found")
                continue
            tid = row[0]
            shows = cur.execute(
                "SELECT COUNT(*) FROM shows s JOIN screens sc ON sc.id = s.screen_id WHERE sc.theatre_id = ?",
                (tid,),
            ).fetchone()[0]
            if shows:
                raise SystemExit(f"db: theatre {ext_id} (id {tid}) has {shows} shows; refusing to delete")
            cur.execute("DELETE FROM screens WHERE theatre_id = ?", (tid,))
            cur.execute("DELETE FROM theatres WHERE id = ?", (tid,))
            print(f"db: removed theatre {ext_id} (id {tid})")
        con.commit()
        con.close()


if __name__ == "__main__":
    main()
