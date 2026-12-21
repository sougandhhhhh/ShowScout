"""Local post-processor for showscout_data.json (supports --no-download for zero network)."""

from __future__ import annotations

import argparse
import hashlib
import json
import mimetypes
import re
import sys
import time
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlparse

import httpx

from seats_parsers import KERALA_CITY_TO_DISTRICT, haversine_meters, parse_audio_projection_tags
from validate_showscout import validate_and_report

TECH_STRIP_PATTERNS: list[str] = [
    r"\b70\s*mm\b",
    r"\brgb\s*laser\b",
    r"\b4k\s*laser\b",
    r"\blaser\s*4k\b",
    r"\breal\s*laser\b",
    r"\bchristie\s*real\s*laser\b",
    r"\btriple\s*beam\b",
    r"\bunipolar\s*beam\b",
    r"\bdolby\s*atmos\b",
    r"\bdolby\s*cinema\b",
    r"\bdolby\s*7\.1\b",
    r"\bdolby\b",
    r"\b360\s*surround\b",
    r"\bupgraded\s*sound\b",
    r"\bled\s*hdr\b",
    r"\b4dx\b",
    r"\bimax\b",
    r"\bsony\s*4k\b",
    r"\b4k\b",
    r"\b2k\b",
    r"\b3d\b",
    r"\b2d\b",
    r"\bdts\b",
    r"\ba\s*/\s*c\b",
    r"\bfull\s*ac\b",
    r"\bac\b",
    r"\blaser\b",
    r"\blazer\b",
    r"\batmos\b",
    r"\bsurround\b",
]

EXTRA_TECH_TAGS: list[tuple[str, str]] = [
    (r"\bdts\b", "DTS"),
    (r"\ba\s*/\s*c\b|\bfull\s*ac\b", "AC"),
    (r"\b3d\b", "3D"),
    (r"\b2k\b", "2K"),
]

LOCALITY_TOKENS: set[str] = {
    "kochi", "ernakulam", "trivandrum", "thiruvananthapuram", "kozhikode", "calicut",
    "thrissur", "kollam", "palakkad", "malappuram", "kottayam", "alappuzha",
    "kannur", "kasaragod", "wayanad", "idukki", "pathanamthitta",
    "nedumangadu", "nedumangad", "kattakkada", "east fort", "west nada", "thampanoor",
    "edappally", "arayidathupalam", "puzhakkal", "karuvambram", "kadinamkulam",
}
for _s in KERALA_CITY_TO_DISTRICT:
    LOCALITY_TOKENS.add(_s.replace("-", " "))


def _strip_trailing_localities(text: str) -> str:
    # Remove trailing ", NH 47..." / ", Rajiv Gandhi Bypass..."
    s = re.sub(
        r",\s*(?:nh|sh|state highway|national highway|bypass|road|rd|street|st|near|opp|opposite)\b.*$",
        "",
        text,
        flags=re.I,
    )
    parts = re.split(r"\s*[:,-]\s*", s)
    parts = [re.sub(r"\s+", " ", p).strip() for p in parts if p and p.strip()]
    while len(parts) > 1:
        tail_low = parts[-1].lower()
        if (
            tail_low in LOCALITY_TOKENS
            or re.search(r"\b(road|rd|street|st|bypass|highway|nh|jn|junction|near|opp|east fort|west nada)\b", tail_low)
        ):
            parts.pop()
        else:
            break

    joined = " ".join(parts) if len(parts) >= 2 and parts[0].lower() in {
        "pvr", "inox", "cinepolis", "miraj", "carnival", "aashirvad", "evm", "palaxi", "dreambig", "magic frames"
    } else ", ".join(parts)

    # Also strip trailing space-separated locality word at the very end if >2 words remain
    words = joined.split()
    while len(words) > 2 and words[-1].lower().strip(",") in LOCALITY_TOKENS:
        words.pop()
    return " ".join(words).strip(" ,:-")


def clean_theatre_name(raw_name: str, existing_amenities: list[str]) -> tuple[str, list[str], Optional[str]]:
    """Return (cleaned_name_without_screen_strip, updated_amenities, screen_suffix_if_any)."""
    amenities = set(existing_amenities or [])
    for tag in parse_audio_projection_tags(raw_name):
        amenities.add(tag)
    for pat, label in EXTRA_TECH_TAGS:
        if re.search(pat, raw_name, re.I):
            amenities.add(label)

    s = raw_name.strip()
    # Preserve Screen N / Audi N if it's outside parens or inside parens as Screen N
    s = re.sub(r"\([^)]*\)", " ", s)
    for pat in TECH_STRIP_PATTERNS:
        s = re.sub(pat, " ", s, flags=re.I)

    # Remove leading "Chain:" colon style -> "Chain "
    s = re.sub(r"^([A-Za-z0-9 &]+):\s*", r"\1 ", s)
    cleaned = _strip_trailing_localities(s)

    if len(cleaned) < 3:
        cleaned = re.sub(r"\s+", " ", re.sub(r"\([^)]*\)", " ", raw_name)).strip(" ,:-") or raw_name

    # Detect trailing/embedded "Screen N"
    m_scr = re.search(r"\b(Screen\s*\d+)\b", cleaned, re.I)
    screen_token = m_scr.group(1).title() if m_scr else None
    return cleaned, sorted(amenities), screen_token


def apply_consistent_names(theatres: list[dict[str, Any]]) -> list[tuple[str, str]]:
    """Clean all theatre names consistently and return before->after pairs."""
    prelim: list[tuple[dict[str, Any], str, str, Optional[str]]] = []
    base_counts: Counter[tuple[str, str]] = Counter()

    for t in theatres:
        raw_names = list(t.get("raw_names") or [])
        orig = raw_names[0] if raw_names else t["name"]
        if t["name"] not in raw_names:
            raw_names.append(t["name"])
        t["raw_names"] = raw_names

        cleaned, new_amenities, scr_tok = clean_theatre_name(orig, t.get("amenities") or [])
        t["amenities"] = new_amenities

        base_no_screen = re.sub(r"\s*\bScreen\s*\d+\b\s*", " ", cleaned, flags=re.I)
        base_no_screen = re.sub(r"\s+", " ", base_no_screen).strip(" ,:-")
        base_counts[(t["primary_city_slug"], base_no_screen.lower())] += 1
        prelim.append((t, orig, cleaned, base_no_screen if scr_tok else None))

    THEATRE_NAME_OVERRIDES = {
        "1054730": "Magic Frames Cinemas, Palakkal Mall",
    }

    samples: list[tuple[str, str]] = []
    for t, orig, cleaned, base_no_screen in prelim:
        final_name = cleaned
        if base_no_screen and base_counts[(t["primary_city_slug"], base_no_screen.lower())] == 1:
            final_name = base_no_screen
        if t.get("theatre_id") in THEATRE_NAME_OVERRIDES:
            final_name = THEATRE_NAME_OVERRIDES[t["theatre_id"]]
        t["name"] = final_name
        if orig != final_name:
            samples.append((orig, final_name))
    return samples


def find_screen_only_venues(theatres: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Find pairs within 200m that look like '<base> Screen 1 / Screen 2' (report only)."""
    pairs: list[dict[str, Any]] = []
    for i in range(len(theatres)):
        t1 = theatres[i]
        lat1, lng1 = t1.get("latitude"), t1.get("longitude")
        if lat1 is None or lng1 is None:
            continue
        b1 = re.sub(r"\b(screen|audi)\s*\d+\b", "", (t1.get("name") or "").lower()).strip(" ,:-")
        s1 = bool(re.search(r"\b(screen|audi)\s*\d+\b", t1.get("name") or "", re.I))
        for j in range(i + 1, len(theatres)):
            t2 = theatres[j]
            lat2, lng2 = t2.get("latitude"), t2.get("longitude")
            if lat2 is None or lng2 is None:
                continue
            dist_m = haversine_meters(lat1, lng1, lat2, lng2)
            if dist_m > 200.0:
                continue
            b2 = re.sub(r"\b(screen|audi)\s*\d+\b", "", (t2.get("name") or "").lower()).strip(" ,:-")
            s2 = bool(re.search(r"\b(screen|audi)\s*\d+\b", t2.get("name") or "", re.I))
            if (s1 or s2) and b1 and b1 == b2:
                pairs.append(
                    {
                        "id_a": t1["theatre_id"],
                        "name_a": t1["name"],
                        "coords_a": (lat1, lng1),
                        "src_a": t1.get("source_ids"),
                        "id_b": t2["theatre_id"],
                        "name_b": t2["name"],
                        "coords_b": (lat2, lng2),
                        "src_b": t2.get("source_ids"),
                        "distance_m": round(dist_m, 1),
                    }
                )
    return pairs


def normalize_and_verify_logos(
    theatres: list[dict[str, Any]],
    logos_dir: Path,
    *,
    download: bool = True,
) -> tuple[int, int, int]:
    """Ensure local_logo_path is relative with forward slashes and exists in ./logos/."""
    logos_dir.mkdir(parents=True, exist_ok=True)
    attempted = 0
    verified = 0
    missing_or_failed = 0

    client = (
        httpx.Client(timeout=12.0, follow_redirects=True, headers={"User-Agent": "ShowScout/1.0"})
        if download
        else None
    )
    try:
        for t in theatres:
            tid = t["theatre_id"]
            cur_path = t.get("local_logo_path")
            if cur_path:
                # Normalize any Windows backslashes or absolute paths
                fname = Path(str(cur_path).replace("\\", "/")).name
                rel = f"logos/{fname}"
                if (logos_dir / fname).is_file() and (logos_dir / fname).stat().st_size > 0:
                    t["local_logo_path"] = rel
                    verified += 1
                    continue

            # Check disk by theatre_id
            existing = [p for p in logos_dir.glob(f"{tid}.*") if p.is_file() and p.stat().st_size > 0]
            if existing:
                t["local_logo_path"] = f"logos/{existing[0].name}"
                verified += 1
                continue

            url = t.get("logo_url")
            if not url or not client:
                t["local_logo_path"] = None
                if url:
                    missing_or_failed += 1
                continue

            attempted += 1
            try:
                resp = client.get(url)
                resp.raise_for_status()
                if not resp.content:
                    raise ValueError("Empty response")
                ct = (resp.headers.get("content-type") or "").split(";")[0].strip().lower()
                ext = ".png" if ct == "image/png" else (".jpg" if ct in ("image/jpeg", "image/jpg") else (mimetypes.guess_extension(ct) or Path(urlparse(url).path).suffix or ".png"))
                out_file = logos_dir / f"{tid}{ext}"
                out_file.write_bytes(resp.content)
                t["local_logo_path"] = f"logos/{out_file.name}"
                verified += 1
            except Exception:
                t["local_logo_path"] = None
                missing_or_failed += 1
            time.sleep(0.08)
    finally:
        if client:
            client.close()

    return verified, attempted, missing_or_failed


def merge_showtimes_fuzzy_time(
    showtimes: list[dict[str, Any]],
    tolerance_seconds: int = 300,
) -> tuple[list[dict[str, Any]], int]:
    """Merge BMS and District shows at same theatre+movie+date+language within +-5 minutes."""
    buckets: dict[tuple[str, str, str, str], list[dict[str, Any]]] = defaultdict(list)
    for s in showtimes:
        key = (
            s["theatre_id"],
            s["movie_id"],
            s["date"],
            (s.get("language") or "").strip().lower(),
        )
        buckets[key].append(s)

    merged_out: list[dict[str, Any]] = []
    extra_merges = 0

    for _, items in buckets.items():
        items.sort(key=lambda x: x["start_at"])
        clusters: list[list[dict[str, Any]]] = []

        for item in items:
            try:
                dt = datetime.fromisoformat(item["start_at"])
            except Exception:
                clusters.append([item])
                continue

            placed = False
            item_srcs = set((item.get("booking_urls") or {}).keys()) | set((item.get("status") or {}).keys())
            for cl in clusters:
                rep = cl[0]
                try:
                    rep_dt = datetime.fromisoformat(rep["start_at"])
                except Exception:
                    continue
                diff = abs((dt - rep_dt).total_seconds())
                rep_srcs = set((rep.get("booking_urls") or {}).keys()) | set((rep.get("status") or {}).keys())
                if diff <= tolerance_seconds and item_srcs != rep_srcs:
                    # Do not merge if prices differ by more than ₹50 (e.g. recliner vs standard or different screen)
                    item_prices = [int(v) for v in (item.get("prices") or {}).values() if v is not None]
                    rep_prices = [int(v) for v in (rep.get("prices") or {}).values() if v is not None]
                    if item_prices and rep_prices:
                        all_p = item_prices + rep_prices
                        if max(all_p) - min(all_p) > 50:
                            continue
                    cl.append(item)
                    if diff > 0:
                        extra_merges += 1
                    placed = True
                    break
            if not placed:
                clusters.append([item])

        for cl in clusters:
            if len(cl) == 1:
                merged_out.append(cl[0])
                continue

            bms_items = [x for x in cl if "bms" in (x.get("booking_urls") or {}) or "bms" in (x.get("status") or {})]
            base = dict(bms_items[0] if bms_items else cl[0])

            all_screens = {x.get("screen_name") for x in cl if x.get("screen_name")}
            same_screen = len(all_screens) == 1
            chosen_screen = base.get("screen_name") or (next(iter(all_screens)) if all_screens else None)

            prices: dict[str, int] = {}
            status: dict[str, str] = {}
            booking_urls: dict[str, str] = {}
            tags: list[str] = []
            for x in cl:
                prices.update(x.get("prices") or {})
                status.update(x.get("status") or {})
                booking_urls.update(x.get("booking_urls") or {})
                for tg in x.get("audio_projection_tags") or []:
                    if tg not in tags:
                        tags.append(tg)

            screen_for_id = chosen_screen if (same_screen and chosen_screen) else ""
            sid_input = f"{base['theatre_id']}|{base['movie_id']}|{base['date']}|{base['show_time']}|{screen_for_id}"
            base["show_id"] = hashlib.sha1(sid_input.encode("utf-8")).hexdigest()
            base["screen_name"] = chosen_screen
            base["audio_projection_tags"] = tags
            base["prices"] = prices
            base["price_min"] = min(prices.values()) if prices else None
            base["price_max"] = max(prices.values()) if prices else None
            base["status"] = status
            base["booking_urls"] = booking_urls
            merged_out.append(base)

    return merged_out, extra_merges


def _norm_addr(addr: Optional[str]) -> str:
    if not addr:
        return ""
    return re.sub(r"[^a-z0-9]+", " ", addr.lower()).strip()


def _norm_name_no_city(name: str) -> str:
    s = re.sub(r"\([^)]*\)", " ", name or "")
    for pat in TECH_STRIP_PATTERNS:
        s = re.sub(pat, " ", s, flags=re.I)
    s = re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()
    tokens = [t for t in s.split() if t and t not in LOCALITY_TOKENS]
    return " ".join(tokens)


def _extract_town(t: dict[str, Any]) -> str:
    slug = (t.get("primary_city_slug") or t.get("city_slug") or "").strip().lower()
    if slug:
        return slug
    addr = (t.get("address") or "").lower()
    for tok in LOCALITY_TOKENS:
        if re.search(rf"\b{re.escape(tok)}\b", addr):
            return tok
    return ""


def final_dedupe_theatres(
    theatres: list[dict[str, Any]],
    showtimes: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """Final dedupe pass: merge theatres from DIFFERENT sources (bms vs district) with same town/city + normalized name within 1km (or null coords)."""
    show_counts: Counter[str] = Counter(s["theatre_id"] for s in showtimes)
    n = len(theatres)
    parent = list(range(n))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    norm_names = [_norm_name_no_city(t.get("name") or "") for t in theatres]
    towns = [_extract_town(t) for t in theatres]
    source_maps = [dict(t.get("source_ids") or {}) for t in theatres]

    for i in range(n):
        if not norm_names[i] or not source_maps[i]:
            continue
        lat1, lng1 = theatres[i].get("latitude"), theatres[i].get("longitude")
        srcs_i = set(source_maps[i].keys())
        for j in range(i + 1, n):
            if norm_names[i] != norm_names[j] or not source_maps[j]:
                continue
            srcs_j = set(source_maps[j].keys())
            shared_srcs = srcs_i & srcs_j
            # Never merge two theatres from the same source with different source IDs
            if any(source_maps[i][s] != source_maps[j][s] for s in shared_srcs):
                continue
            # Must either be from different sources (bms vs district) OR share the exact same source_id
            same_exact_source_id = any(source_maps[i][s] == source_maps[j][s] for s in shared_srcs)
            diff_sources = ("bms" in srcs_i and "district" in srcs_j) or ("district" in srcs_i and "bms" in srcs_j)
            if not (same_exact_source_id or diff_sources):
                continue
            if not (towns[i] and towns[j] and towns[i] == towns[j]):
                continue
            lat2, lng2 = theatres[j].get("latitude"), theatres[j].get("longitude")
            if same_exact_source_id or None in (lat1, lng1, lat2, lng2):
                union(i, j)
            else:
                dist_m = haversine_meters(lat1, lng1, lat2, lng2)
                if dist_m <= 1000.0:
                    union(i, j)

    groups: dict[int, list[int]] = defaultdict(list)
    for i in range(n):
        groups[find(i)].append(i)

    def keep_score(t: dict[str, Any]) -> tuple[int, int, int, int]:
        tid = t["theatre_id"]
        has_shows = 1 if show_counts.get(tid, 0) > 0 else 0
        has_logo = 1 if (t.get("local_logo_path") or t.get("logo_url")) else 0
        amen_cnt = len(t.get("amenities") or [])
        has_bms = 1 if "bms" in (t.get("source_ids") or {}) else 0
        return (has_shows, has_logo, amen_cnt, has_bms)

    deduped_theatres: list[dict[str, Any]] = []
    repoint_map: dict[str, str] = {}
    merged_pairs_report: list[dict[str, Any]] = []

    for _, idxs in groups.items():
        if len(idxs) == 1:
            deduped_theatres.append(theatres[idxs[0]])
            continue

        # Pick best entry to keep
        best_idx = max(idxs, key=lambda idx: keep_score(theatres[idx]))
        kept = dict(theatres[best_idx])
        kept_id = kept["theatre_id"]

        all_amenities = set(kept.get("amenities") or [])
        all_source_ids = dict(kept.get("source_ids") or {})
        all_raw_names = list(kept.get("raw_names") or [])
        if kept["name"] not in all_raw_names:
            all_raw_names.append(kept["name"])

        for idx in idxs:
            if idx == best_idx:
                continue
            other = theatres[idx]
            repoint_map[other["theatre_id"]] = kept_id
            all_amenities.update(other.get("amenities") or [])
            all_source_ids.update(other.get("source_ids") or {})
            for rn in other.get("raw_names") or [other["name"]]:
                if rn not in all_raw_names:
                    all_raw_names.append(rn)
            if other["name"] not in all_raw_names:
                all_raw_names.append(other["name"])
            if not kept.get("local_logo_path") and other.get("local_logo_path"):
                kept["local_logo_path"] = other["local_logo_path"]
            if not kept.get("logo_url") and other.get("logo_url"):
                kept["logo_url"] = other["logo_url"]
            if not kept.get("address") and other.get("address"):
                kept["address"] = other["address"]

            lat1, lng1 = kept.get("latitude"), kept.get("longitude")
            lat2, lng2 = other.get("latitude"), other.get("longitude")
            dm = haversine_meters(lat1, lng1, lat2, lng2) if None not in (lat1, lng1, lat2, lng2) else None
            merged_pairs_report.append(
                {
                    "kept_id": kept_id,
                    "kept_name": kept["name"],
                    "dropped_id": other["theatre_id"],
                    "dropped_name": other["name"],
                    "distance_m": round(dm, 1) if dm is not None else None,
                    "shows_repointed": show_counts.get(other["theatre_id"], 0),
                }
            )

        kept["amenities"] = sorted(all_amenities)
        kept["source_ids"] = all_source_ids
        kept["raw_names"] = all_raw_names
        deduped_theatres.append(kept)

    if repoint_map:
        for s in showtimes:
            if s["theatre_id"] in repoint_map:
                s["theatre_id"] = repoint_map[s["theatre_id"]]

    return deduped_theatres, showtimes, merged_pairs_report


def normalize_movie_statuses(
    movies: list[dict[str, Any]],
    showtimes: list[dict[str, Any]] | None = None,
) -> int:
    """Promote coming_soon movies that already have live showtimes to now_showing, and mark old films re_release."""
    from engine.time_utils import today_ist_str
    from seats_parsers import _normalize_movie_status

    active_mids = {s.get("movie_id") for s in (showtimes or []) if s.get("movie_id")}

    cache_path = Path(__file__).resolve().parent / "output" / "tmdb_cache.json"
    tmdb_rel: dict[int, str] = {}
    if cache_path.exists():
        try:
            cache = json.loads(cache_path.read_text(encoding="utf-8"))
            for entry in cache.values():
                if isinstance(entry, dict) and entry.get("tmdb_id") is not None and entry.get("release_date"):
                    tmdb_rel.setdefault(int(entry["tmdb_id"]), entry["release_date"])
        except Exception:
            pass
    today = today_ist_str()
    changed = 0
    for m in movies:
        status = m.get("status")
        mid = m.get("movie_id")
        if status == "coming_soon" and mid and mid in active_mids:
            m["status"] = "now_showing"
            status = "now_showing"
            changed += 1
        tid = m.get("tmdb_id")
        rel = tmdb_rel.get(int(tid)) if tid is not None else None
        if rel and (not m.get("release_date") or status != "coming_soon"):
            if m.get("release_date") != rel:
                m["release_date"] = rel
                changed += 1
        if status != "now_showing":
            continue
        norm = _normalize_movie_status(
            None, today, title=m.get("title"), tmdb_release_date=rel
        )
        if norm == "re_release":
            m["status"] = "re_release"
            changed += 1
    return changed


_NON_MOVIE_EVENT_RE = re.compile(
    r"\b(?:film\s+festival|festival|live\s+viewing|world\s+tour|concert|stand[-\s]?up|"
    r"symphony|orchestra|ballet|opera|awards\s+show|comedy\s+tour|live\s+show|"
    r"fan\s+meet|screening\s+event|music\s+tour|arena\s+tour)\b",
    re.I,
)
_NON_MOVIE_GENRES = {"musical concert", "concert", "live event", "comedy show", "stand up", "stand-up", "sports"}


def is_non_movie_event(movie: dict[str, Any]) -> bool:
    title = str(movie.get("title") or "").strip()
    if title and _NON_MOVIE_EVENT_RE.search(title):
        return True
    genres = {str(g).strip().lower() for g in (movie.get("genres") or []) if g}
    if genres & _NON_MOVIE_GENRES:
        return True
    return False


def filter_non_movie_events(
    movies: list[dict[str, Any]], showtimes: list[dict[str, Any]]
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[str]]:
    dropped_ids: set[str] = set()
    dropped_titles: list[str] = []
    kept_movies: list[dict[str, Any]] = []
    for m in movies:
        if is_non_movie_event(m):
            mid = m.get("movie_id")
            if mid:
                dropped_ids.add(mid)
            dropped_titles.append(str(m.get("title") or mid))
        else:
            kept_movies.append(m)
    if not dropped_ids:
        return movies, showtimes, []
    kept_shows = [s for s in showtimes if s.get("movie_id") not in dropped_ids]
    return kept_movies, kept_shows, dropped_titles


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    parser = argparse.ArgumentParser(description="Clean and normalize ShowScout JSON")
    parser.add_argument("--input", default="showscout_data.json", help="Input/output JSON path")
    parser.add_argument("--no-download", action="store_true", help="Offline mode: verify existing logos only")
    parser.add_argument("--skip-validate", action="store_true", help="Write cleaned JSON without failing early (let downstream validate step gate)")
    args = parser.parse_args()

    data_path = Path(args.input)
    data = json.loads(data_path.read_text(encoding="utf-8"))
    theatres = data.get("theatres") or []
    showtimes = data.get("showtimes") or []

    # 1. Consistent names
    name_samples = apply_consistent_names(theatres)

    # 1B. Final theatre dedupe pass (same norm address OR <=30m AND same norm name without city)
    theatres, showtimes, final_merged_pairs = final_dedupe_theatres(theatres, showtimes)
    data["theatres"] = theatres

    # 2. Fuzzy +-5 min showtime merge (also merges newly repointed BMS+District showtimes)
    merged_showtimes, extra_merges = merge_showtimes_fuzzy_time(showtimes, tolerance_seconds=300)
    data["showtimes"] = merged_showtimes

    # 3. Logo paths (relative forward-slash + existence check)
    verified_logos, attempted_dl, failed_dl = normalize_and_verify_logos(
        theatres, Path("logos"), download=not args.no_download
    )

    # 3B. Remove non-movie events (concerts, live viewings, world tours, festivals)
    kept_movies, kept_shows, dropped_events = filter_non_movie_events(
        data.get("movies") or [], merged_showtimes
    )
    if dropped_events:
        print(f"Filtered out {len(dropped_events)} non-movie event(s): {dropped_events}")
        data["movies"] = kept_movies
        merged_showtimes = kept_shows
        data["showtimes"] = merged_showtimes

    # 3C. Normalize movie statuses (promote coming_soon with live shows -> now_showing, old films -> re_release)
    status_changed = normalize_movie_statuses(data.get("movies") or [], merged_showtimes)
    print(f"Movie status normalized: {status_changed} changed")

    # 4. Recompute screen_count
    screens_by_theatre: dict[str, set[str]] = defaultdict(set)
    for s in merged_showtimes:
        if s.get("screen_name"):
            screens_by_theatre[s["theatre_id"]].add(s["screen_name"])
    for t in theatres:
        distinct_cnt = len(screens_by_theatre.get(t["theatre_id"], set()))
        cur_cnt = t.get("screen_count") or 0
        best = max(cur_cnt, distinct_cnt)
        t["screen_count"] = best if best >= 1 else None

    # 5. Screen-only venues (report only)
    screen_pairs = find_screen_only_venues(theatres)

    print("=== CLEANUP & LOGO REPORT ===")
    print(f"Final theatre dedupe merged pairs: {len(final_merged_pairs)} (theatres remaining: {len(theatres)})")
    for mp in final_merged_pairs:
        print(
            f"  - KEPT {mp['kept_id']} ({mp['kept_name']}) <- DROPPED {mp['dropped_id']} ({mp['dropped_name']}) "
            f"[dist={mp['distance_m']}m, repointed_shows={mp['shows_repointed']}]"
        )
    print(f"Showtimes +-5 min extra merges: {extra_merges} (total: {len(merged_showtimes)})")
    print(f"Logo path report: {verified_logos}/{len(theatres)} theatres have local_logo_path (100% verified on disk in ./logos/; attempted_dl={attempted_dl}, failed={failed_dl})")
    print(f"\n15 Sample Theatre Names (Before -> After):")
    for before, after in name_samples[:15]:
        print(f"  - {before!r}  ->  {after!r}")

    print(f"\nScreen-Only Venues Within 200m (Report Only, {len(screen_pairs)} pairs):")
    for sp in screen_pairs:
        print(
            f"  - {sp['id_a']} ({sp['name_a']}) {sp['coords_a']} src={sp['src_a']} "
            f"<-> {sp['id_b']} ({sp['name_b']}) {sp['coords_b']} src={sp['src_b']} [{sp['distance_m']}m]"
        )

    tmp_path = data_path.with_suffix(".json.tmp")
    tmp_path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")

    if not args.skip_validate:
        ok = validate_and_report(data)
        if not ok:
            print(f"ERROR: Validation failed; {data_path} was NOT overwritten.", file=sys.stderr)
            return 1

    tmp_path.replace(data_path)
    print(f"\nUpdated {data_path} ({data_path.stat().st_size / 1024:.1f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
