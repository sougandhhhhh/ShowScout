"""Read-only FastAPI backend for browsing Kerala seats.movie SQLite snapshots."""

from __future__ import annotations

import csv
import io
import json
import re
import sqlite3
from collections import Counter
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

BASE_DIR = Path(__file__).resolve().parent
OUTPUT_DIR = BASE_DIR / "output"
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(
    title="Kerala Cinema & Showtime Explorer (seats.movie)",
    description="Read-only API and minimal web UI for exploring scraped Kerala seats.movie SQLite snapshots.",
    version="1.1.0",
)

if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


def _jload(raw: Optional[str], default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except Exception:
        return default


def _list_snapshot_files() -> list[Path]:
    if not OUTPUT_DIR.exists():
        return []
    return sorted(OUTPUT_DIR.glob("kerala_seats_*.sqlite"), reverse=True)


def _resolve_snapshot_path(snapshot: Optional[str]) -> Path:
    files = _list_snapshot_files()
    if not files:
        raise HTTPException(
            status_code=404,
            detail="No kerala_seats_*.sqlite snapshot files found in output/.",
        )
    if not snapshot:
        return files[0]
    for f in files:
        if f.name == snapshot:
            return f
    raise HTTPException(status_code=404, detail=f"Snapshot '{snapshot}' not found.")


def _connect_ro(db_path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(f"file:{db_path.resolve()}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    return conn


def _city_district_map(conn: sqlite3.Connection) -> dict[str, str]:
    rows = conn.execute("SELECT city_slug, district FROM cities").fetchall()
    return {r["city_slug"]: (r["district"] or "Unknown") for r in rows}


def _csv_response(rows: list[dict[str, Any]], filename: str) -> StreamingResponse:
    buf = io.StringIO()
    if rows:
        fieldnames = list(rows[0].keys())
        writer = csv.DictWriter(buf, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            flat = {
                k: json.dumps(v, ensure_ascii=False) if isinstance(v, (list, dict)) else ("" if v is None else v)
                for k, v in row.items()
            }
            writer.writerow(flat)
    else:
        buf.write("no_results\n")
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _paginate(items: list[dict[str, Any]], page: int, page_size: int) -> dict[str, Any]:
    total = len(items)
    start = max(0, (page - 1) * page_size)
    end = start + page_size
    return {
        "items": items[start:end],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


def _parse_time_sort_key(time_str: str) -> tuple[int, str]:
    m = re.match(r"^\s*(\d{1,2}):(\d{2})\s*(AM|PM)\s*$", time_str or "", re.I)
    if not m:
        return (9999, time_str or "")
    hh, mm, ampm = int(m.group(1)), int(m.group(2)), m.group(3).upper()
    if ampm == "PM" and hh != 12:
        hh += 12
    if ampm == "AM" and hh == 12:
        hh = 0
    return (hh * 60 + mm, time_str)


def _normalize_theatre_row(r: sqlite3.Row, city_dist: dict[str, str]) -> dict[str, Any]:
    item = dict(r)
    city_slug = item.get("primary_city_slug") or item.get("city_slug") or ""
    item["primary_city_slug"] = city_slug
    item["city_slug"] = city_slug
    item["district"] = item.get("district") or city_dist.get(city_slug, "Unknown")
    item["listed_in_cities"] = _jload(item.get("listed_in_cities"), [city_slug] if city_slug else [])
    item["supported_formats"] = _jload(item.get("supported_formats"), [])
    item["amenities"] = _jload(item.get("amenities"), [])
    item["ticketing_platforms"] = _jload(item.get("ticketing_platforms"), [])
    item["cancellable"] = None if item.get("cancellable") is None else bool(item["cancellable"])
    item["food_available"] = None if item.get("food_available") is None else bool(item["food_available"])
    item["shows_count"] = item.get("shows_count") or 0
    return item


def _normalize_movie_row(r: sqlite3.Row, city_dist: dict[str, str]) -> dict[str, Any]:
    item = dict(r)
    item["languages"] = _jload(item.get("languages"), [])
    item["genres"] = _jload(item.get("genres"), [])
    item["formats_available_in_kerala"] = _jload(item.get("formats_available_in_kerala"), [])
    item["cities_running_in"] = _jload(item.get("cities_running_in"), [])
    item["cast_crew"] = _jload(item.get("cast_crew"), [])
    item["theatre_count_kerala"] = (
        item.get("unique_theatre_count_kerala")
        if item.get("unique_theatre_count_kerala") is not None
        else (item.get("theatre_count_kerala") or 0)
    )
    item["total_shows_kerala"] = item.get("total_shows_kerala") or 0
    item["districts_running_in"] = sorted(
        {city_dist.get(c, "Unknown") for c in item["cities_running_in"]}
    )
    return item


def _normalize_showtime_row(r: sqlite3.Row, city_dist: dict[str, str]) -> dict[str, Any]:
    item = dict(r)
    city_slug = item.get("primary_city_slug") or item.get("city_slug") or ""
    item["primary_city_slug"] = city_slug
    item["city_slug"] = city_slug
    item["district"] = item.get("district") or city_dist.get(city_slug, "Unknown")
    item["audio_projection_tags"] = _jload(item.get("audio_projection_tags"), [])
    item["seat_categories"] = _jload(item.get("seat_categories"), [])
    item["other_platforms"] = _jload(item.get("other_platforms"), [])
    item["booking_urls"] = _jload(item.get("booking_urls"), {})
    item["available_on_bms"] = bool(item.get("available_on_bms"))
    item["available_on_district"] = bool(item.get("available_on_district"))
    return item


@app.get("/", include_in_schema=False)
def serve_index() -> FileResponse:
    index_path = STATIC_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="static/index.html not found.")
    return FileResponse(str(index_path))


@app.get("/api/snapshots")
def get_snapshots() -> dict[str, Any]:
    files = _list_snapshot_files()
    items = []
    for f in files:
        date_match = re.search(r"kerala_seats_(.+)\.sqlite$", f.name)
        items.append(
            {
                "filename": f.name,
                "label": date_match.group(1) if date_match else f.name,
                "size_kb": round(f.stat().st_size / 1024, 1),
            }
        )
    return {
        "snapshots": items,
        "default": items[0]["filename"] if items else None,
    }


@app.get("/api/overview")
def get_overview(snapshot: Optional[str] = Query(default=None)) -> dict[str, Any]:
    db_path = _resolve_snapshot_path(snapshot)
    conn = _connect_ro(db_path)
    try:
        cities = conn.execute("SELECT * FROM cities").fetchall()
        city_dist = _city_district_map(conn)
        theatres = [_normalize_theatre_row(r, city_dist) for r in conn.execute("SELECT * FROM theatres").fetchall()]
        movies = conn.execute("SELECT * FROM movies").fetchall()
        showtimes = conn.execute("SELECT * FROM showtimes").fetchall()

        districts = sorted({c["district"] for c in cities if c["district"]})
        timestamps = [r["scraped_at"] for r in (*movies, *showtimes) if r["scraped_at"]] + [
            t["scraped_at"] for t in theatres if t.get("scraped_at")
        ]
        last_scraped_at = max(timestamps) if timestamps else None

        # Unique physical theatres per platform and per district
        unique_t_ids = {t["theatre_id"] for t in theatres}
        plat_counter = Counter(t["platform_availability"] or "unknown" for t in theatres)
        dist_counter = Counter(t["district"] or "Unknown" for t in theatres)

        fmt_counter: Counter[str] = Counter()
        for t in theatres:
            for fmt in t["supported_formats"]:
                if fmt:
                    fmt_counter[fmt] += 1

        total_m = len(movies)
        total_s = len(showtimes)
        cbfc_pop = sum(1 for m in movies if m["cbfc_rating"])
        rating_pop = sum(1 for m in movies if m["review_rating"])
        s_fmt_pop = sum(1 for s in showtimes if s["screen_format"])
        s_price_pop = sum(1 for s in showtimes if s["price_min"] is not None)
        s_url_pop = sum(1 for s in showtimes if _jload(s["booking_urls"], {}))

        def cov_row(field: str, label: str, pop: int, tot: int) -> dict[str, Any]:
            return {
                "field": field,
                "label": label,
                "populated": pop,
                "total": tot,
                "pct": round((pop / tot) * 100, 1) if tot else 0.0,
            }

        return {
            "snapshot": db_path.name,
            "kpis": {
                "districts_count": len(districts),
                "cities_count": len(cities),
                "theatres_count": len(unique_t_ids),
                "movies_count": total_m,
                "showtimes_count": total_s,
                "last_scraped_at": last_scraped_at,
            },
            "theatres_by_platform": [{"label": k, "count": v} for k, v in plat_counter.most_common()],
            "theatres_by_district": [{"label": k, "count": v} for k, v in dist_counter.most_common()],
            "top_formats": [{"label": k, "count": v} for k, v in fmt_counter.most_common(12)],
            "coverage": [
                cov_row("cbfc_rating", "Movie CBFC Rating", cbfc_pop, total_m),
                cov_row("review_rating", "Movie Likes / Rating", rating_pop, total_m),
                cov_row("screen_format", "Showtime Screen Format", s_fmt_pop, total_s),
                cov_row("price_min", "Showtime Min Price (INR)", s_price_pop, total_s),
                cov_row("booking_urls", "Showtime Booking URLs", s_url_pop, total_s),
            ],
        }
    finally:
        conn.close()


@app.get("/api/cities")
def get_cities(snapshot: Optional[str] = Query(default=None)) -> dict[str, Any]:
    db_path = _resolve_snapshot_path(snapshot)
    conn = _connect_ro(db_path)
    try:
        city_dist = _city_district_map(conn)
        theatres = [_normalize_theatre_row(r, city_dist) for r in conn.execute("SELECT * FROM theatres").fetchall()]
        unique_counts = Counter(t["primary_city_slug"] for t in theatres)
        dist_counts = Counter(t["district"] or "Unknown" for t in theatres)

        rows = conn.execute("SELECT * FROM cities").fetchall()
        items = []
        for r in rows:
            d = dict(r)
            d["unique_theatre_count"] = unique_counts.get(d["city_slug"], d.get("unique_theatre_count") or 0)
            items.append(d)

        items.sort(
            key=lambda x: (
                -dist_counts.get(x.get("district") or "Unknown", 0),
                x.get("district") or "Unknown",
                -x["unique_theatre_count"],
                x["city_name"],
            )
        )
        districts = sorted(
            {r["district"] for r in items if r["district"]},
            key=lambda d: (-dist_counts.get(d, 0), d),
        )
        return {"items": items, "total": len(items), "districts": districts, "district_totals": dict(dist_counts)}
    finally:
        conn.close()


@app.get("/api/theatres")
def get_theatres(
    snapshot: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    district: Optional[str] = Query(default=None),
    city: Optional[str] = Query(default=None),
    chain: Optional[str] = Query(default=None),
    platform: Optional[str] = Query(default=None),
    format: Optional[str] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    export: Optional[str] = Query(default=None),
) -> Any:
    db_path = _resolve_snapshot_path(snapshot)
    conn = _connect_ro(db_path)
    try:
        city_dist = _city_district_map(conn)
        rows = conn.execute("SELECT * FROM theatres ORDER BY city_name ASC, name ASC").fetchall()

        all_items: list[dict[str, Any]] = []
        facets_districts: set[str] = set()
        facets_cities: set[str] = set()
        facets_chains: set[str] = set()
        facets_platforms: set[str] = set()
        facets_formats: set[str] = set()

        for r in rows:
            item = _normalize_theatre_row(r, city_dist)
            facets_districts.add(item["district"])
            facets_cities.add(item["primary_city_slug"])
            if item["chain"]:
                facets_chains.add(item["chain"])
            if item["platform_availability"]:
                facets_platforms.add(item["platform_availability"])
            for f in item["supported_formats"]:
                facets_formats.add(f)
            all_items.append(item)

        q_low = (q or "").strip().lower()
        filtered: list[dict[str, Any]] = []
        for item in all_items:
            if q_low:
                hay = " ".join(
                    str(x or "") for x in (item["name"], item["address"], item["pincode"], item["city_name"])
                ).lower()
                if q_low not in hay:
                    continue
            if district and item["district"] != district:
                continue
            if city and item["primary_city_slug"] != city:
                continue
            if chain and item["chain"] != chain:
                continue
            if platform and item["platform_availability"] != platform:
                continue
            if format and not any(format.lower() in f.lower() for f in item["supported_formats"]):
                continue
            filtered.append(item)

        if export == "csv":
            return _csv_response(filtered, f"kerala_theatres_{db_path.stem}.csv")

        res = _paginate(filtered, page, page_size)
        res["facets"] = {
            "districts": sorted(facets_districts),
            "cities": sorted(facets_cities),
            "chains": sorted(facets_chains),
            "platforms": sorted(facets_platforms),
            "formats": sorted(facets_formats),
        }
        return res
    finally:
        conn.close()


@app.get("/api/movies")
def get_movies(
    snapshot: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    language: Optional[str] = Query(default=None),
    genre: Optional[str] = Query(default=None),
    cbfc: Optional[str] = Query(default=None),
    format: Optional[str] = Query(default=None),
    district: Optional[str] = Query(default=None),
    city: Optional[str] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    export: Optional[str] = Query(default=None),
) -> Any:
    db_path = _resolve_snapshot_path(snapshot)
    conn = _connect_ro(db_path)
    try:
        city_dist = _city_district_map(conn)
        rows = conn.execute("SELECT * FROM movies ORDER BY votes_count DESC, title ASC").fetchall()

        all_items: list[dict[str, Any]] = []
        f_langs: set[str] = set()
        f_genres: set[str] = set()
        f_cbfc: set[str] = set()
        f_formats: set[str] = set()
        f_districts: set[str] = set()
        f_cities: set[str] = set()

        for r in rows:
            item = _normalize_movie_row(r, city_dist)
            f_langs.update(item["languages"])
            f_genres.update(item["genres"])
            if item["cbfc_rating"]:
                f_cbfc.add(item["cbfc_rating"])
            f_formats.update(item["formats_available_in_kerala"])
            f_districts.update(item["districts_running_in"])
            f_cities.update(item["cities_running_in"])
            all_items.append(item)

        all_items.sort(key=lambda x: (-x["theatre_count_kerala"], -(x["votes_count"] or 0), x["title"]))

        q_low = (q or "").strip().lower()
        filtered: list[dict[str, Any]] = []
        for item in all_items:
            if q_low and q_low not in item["title"].lower():
                continue
            if language and language not in item["languages"]:
                continue
            if genre and genre not in item["genres"]:
                continue
            if cbfc and (item["cbfc_rating"] or "") != cbfc:
                continue
            if format and format not in item["formats_available_in_kerala"]:
                continue
            if district and district not in item["districts_running_in"]:
                continue
            if city and city not in item["cities_running_in"]:
                continue
            filtered.append(item)

        if export == "csv":
            return _csv_response(filtered, f"kerala_movies_{db_path.stem}.csv")

        res = _paginate(filtered, page, page_size)
        res["facets"] = {
            "languages": sorted(f_langs),
            "genres": sorted(f_genres),
            "cbfc_ratings": sorted(f_cbfc),
            "formats": sorted(f_formats),
            "districts": sorted(f_districts),
            "cities": sorted(f_cities),
        }
        return res
    finally:
        conn.close()


@app.get("/api/showtimes")
def get_showtimes(
    snapshot: Optional[str] = Query(default=None),
    district: Optional[str] = Query(default=None),
    city: Optional[str] = Query(default=None),
    theatre_id: Optional[str] = Query(default=None),
    movie_id: Optional[str] = Query(default=None),
    language: Optional[str] = Query(default=None),
    format: Optional[str] = Query(default=None),
    platform: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    price_min: Optional[float] = Query(default=None),
    price_max: Optional[float] = Query(default=None),
    sort: str = Query(default="showtime"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    export: Optional[str] = Query(default=None),
) -> Any:
    db_path = _resolve_snapshot_path(snapshot)
    conn = _connect_ro(db_path)
    try:
        city_dist = _city_district_map(conn)
        rows = conn.execute("SELECT * FROM showtimes").fetchall()

        all_items: list[dict[str, Any]] = []
        f_districts: set[str] = set()
        f_cities: set[str] = set()
        f_theatres: dict[str, str] = {}
        f_movies: dict[str, str] = {}
        f_langs: set[str] = set()
        f_formats: set[str] = set()
        f_platforms: set[str] = set()
        f_statuses: set[str] = set()

        for r in rows:
            item = _normalize_showtime_row(r, city_dist)
            f_districts.add(item["district"])
            f_cities.add(item["primary_city_slug"])
            f_theatres[item["theatre_id"]] = item["theatre_name"]
            f_movies[item["movie_id"]] = item["movie_title"]
            if item["language"]:
                f_langs.add(item["language"])
            if item["screen_format"]:
                f_formats.add(item["screen_format"])
            if item["platform_summary"]:
                f_platforms.add(item["platform_summary"])
            if item["availability_status"]:
                f_statuses.add(item["availability_status"])
            all_items.append(item)

        filtered: list[dict[str, Any]] = []
        for item in all_items:
            if district and item["district"] != district:
                continue
            if city and item["primary_city_slug"] != city:
                continue
            if theatre_id and item["theatre_id"] != theatre_id:
                continue
            if movie_id and item["movie_id"] != movie_id:
                continue
            if language and item["language"] != language:
                continue
            if format and item["screen_format"] != format:
                continue
            if platform and item["platform_summary"] != platform:
                continue
            if status and item["availability_status"] != status:
                continue
            if price_min is not None and (item["price_min"] is None or item["price_min"] < price_min):
                continue
            if price_max is not None and (item["price_max"] is None or item["price_max"] > price_max):
                continue
            filtered.append(item)

        if sort == "price_min":
            filtered.sort(key=lambda x: (x["price_min"] is None, x["price_min"] or 0.0, x["theatre_name"]))
        elif sort == "theatre_name":
            filtered.sort(key=lambda x: (x["theatre_name"].lower(), _parse_time_sort_key(x["show_time"])))
        else:
            filtered.sort(key=lambda x: (x["date"], _parse_time_sort_key(x["show_time"]), x["theatre_name"].lower()))

        if export == "csv":
            return _csv_response(filtered, f"kerala_showtimes_{db_path.stem}.csv")

        res = _paginate(filtered, page, page_size)
        res["facets"] = {
            "districts": sorted(f_districts),
            "cities": sorted(f_cities),
            "theatres": sorted([{"id": k, "name": v} for k, v in f_theatres.items()], key=lambda x: x["name"]),
            "movies": sorted([{"id": k, "name": v} for k, v in f_movies.items()], key=lambda x: x["name"]),
            "languages": sorted(f_langs),
            "formats": sorted(f_formats),
            "platforms": sorted(f_platforms),
            "statuses": sorted(f_statuses),
        }
        return res
    finally:
        conn.close()


@app.get("/api/export/all")
def export_all_snapshot(snapshot: Optional[str] = Query(default=None)) -> StreamingResponse:
    """Download the entire selected snapshot (cities, theatres, movies, showtimes) as one JSON file."""
    db_path = _resolve_snapshot_path(snapshot)
    conn = _connect_ro(db_path)
    try:
        city_dist = _city_district_map(conn)
        cities = [dict(r) for r in conn.execute("SELECT * FROM cities ORDER BY district ASC, city_name ASC").fetchall()]
        theatres = [_normalize_theatre_row(r, city_dist) for r in conn.execute("SELECT * FROM theatres ORDER BY district ASC, name ASC").fetchall()]
        movies = [_normalize_movie_row(r, city_dist) for r in conn.execute("SELECT * FROM movies ORDER BY title ASC").fetchall()]
        showtimes = [_normalize_showtime_row(r, city_dist) for r in conn.execute("SELECT * FROM showtimes ORDER BY date ASC, show_time ASC").fetchall()]

        payload = {
            "snapshot": db_path.name,
            "counts": {
                "cities": len(cities),
                "theatres": len(theatres),
                "movies": len(movies),
                "showtimes": len(showtimes),
            },
            "cities": cities,
            "theatres": theatres,
            "movies": movies,
            "showtimes": showtimes,
        }
        content = json.dumps(payload, indent=2, ensure_ascii=False)
        return StreamingResponse(
            iter([content]),
            media_type="application/json; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{db_path.stem}_all.json"'},
        )
    finally:
        conn.close()


@app.get("/api/definitions")
def get_definitions() -> dict[str, Any]:
    """Return full Data Dictionary, enum definitions, and known caveats."""
    return {
        "entities": [
            {
                "name": "Cities (cities)",
                "relationship": "One Kerala city/town belongs to one administrative district and hosts 0..N Theatres and 0..N Movies.",
                "fields": [
                    {"field": "city_slug", "type": "TEXT (PK)", "source": "seats.movie /<city> URL slug", "description": "Unique URL identifier for the Kerala city or town."},
                    {"field": "city_name", "type": "TEXT", "source": "/api/city/<slug> in __NUXT_DATA__", "description": "Display name of the city/town."},
                    {"field": "district", "type": "TEXT", "source": "Inferred mapping (14 Kerala districts)", "description": "Administrative district in Kerala."},
                    {"field": "theatre_count / unique_theatre_count", "type": "INTEGER", "source": "Raw vs. deduplicated venue count", "description": "Raw listings on /<city>/cinemas vs. canonical unique theatres assigned to this city."},
                    {"field": "movie_count", "type": "INTEGER", "source": "Count of movies on /<city>", "description": "Number of movies running in the city."},
                ],
            },
            {
                "name": "Theatres (theatres)",
                "relationship": "Canonical physical theatres deduplicated by venue_code (and name+pincode/coords fallback); each hosts 0..N Showtimes.",
                "fields": [
                    {"field": "theatre_id", "type": "TEXT (PK)", "source": "Canonical venue_code", "description": "Unique physical cinema identifier across all Kerala city slugs."},
                    {"field": "primary_city_slug / listed_in_cities", "type": "TEXT / JSON list", "source": "Address-matched primary town & overlapping slugs", "description": "Primary town matched from address/pincode plus all city slugs listing this venue."},
                    {"field": "screen_count / shows_count", "type": "INTEGER", "source": "Aggregated from target-date showtimes", "description": "Distinct auditoriums/screens and total shows on the scraped date."},
                    {"field": "cancellable / food_available", "type": "INTEGER (bool)", "source": "venue.cancellation / food_sales", "description": "Whether ticket cancellation and F&B ordering are supported."},
                    {"field": "price_min_day / price_max_day", "type": "REAL", "source": "Aggregated from showtimes", "description": "Lowest and highest ticket prices (INR) at this theatre on the scraped date."},
                ],
            },
            {
                "name": "Movies (movies)",
                "relationship": "Deduplicated globally across Kerala; linked to Showtimes via movie_id.",
                "fields": [
                    {"field": "movie_id", "type": "TEXT (PK)", "source": "<slug>-<event_code>", "description": "Unique movie slug + BookMyShow/seats.movie event code."},
                    {"field": "cbfc_rating", "type": "TEXT", "source": "movie.certificate", "description": "CBFC age certification (U, UA 7+, UA 13+, UA 16+, A, S)."},
                    {"field": "review_rating / votes_count", "type": "TEXT / INTEGER", "source": "movie.rating_text", "description": "Popularity likes string (e.g. '14K+ Likes') and parsed integer count."},
                    {"field": "unique_theatre_count_kerala / total_shows_kerala", "type": "INTEGER", "source": "Aggregated from showtimes", "description": "Unique physical theatres and total shows across Kerala."},
                ],
            },
            {
                "name": "Showtimes (showtimes)",
                "relationship": "Deduplicated by (theatre_id, movie_id, date, show_time, language, screen_format).",
                "fields": [
                    {"field": "show_id", "type": "TEXT (PK)", "source": "<theatre_id>:<movie_id>:<date>:<time>:<session_id>", "description": "Deterministic unique showtime key."},
                    {"field": "seat_categories", "type": "JSON list[dict]", "source": "show.categories", "description": "Per-tier seat pricing and availability (e.g., NORMAL, EXECUTIVE, RECLINER)."},
                    {"field": "booking_urls", "type": "JSON dict[str, str]", "source": "show.booking_url", "description": "Platform-keyed deep link to seat selection/booking."},
                ],
            },
        ],
        "enums": {
            "platform_availability": {
                "both": "Listed on both BookMyShow and District.",
                "bms_only": "Listed only on BookMyShow.",
                "district_only": "Listed only on District.",
                "other_only": "Listed on a third-party or direct cinema ticketing source.",
                "unknown": "Ticketing platform metadata not exposed.",
            },
            "availability_status": {
                "available": "Plenty of seats available.",
                "filling_fast": "Moderate demand; seats filling steadily.",
                "almost_full": "Very few seats remaining.",
                "sold_out": "No bookable seats left.",
            },
            "cbfc_ratings": {
                "U": "Unrestricted Public Exhibition (all ages).",
                "UA": "Parental guidance for children under 12 (legacy).",
                "UA 7+": "Parental guidance for children under 7.",
                "UA 13+": "Parental guidance for children under 13.",
                "UA 16+": "Parental guidance for children under 16.",
                "A": "Restricted to adults (18+).",
                "S": "Restricted to specialized audiences (e.g., doctors/engineers).",
            },
        },
        "caveats": [
            "review_rating reflects seats.movie / BookMyShow popularity likes (e.g. '14K+ Likes'), not a 10-point critic score.",
            "available_seats_count and best_seat_score are null on SSR venue pages; seats.movie computes best_seat_score inside the interactive seat-layout view.",
            "Each showtime exposes one primary booking_url (usually BookMyShow or District), while platform_summary reflects venue/movie cross-platform availability.",
        ],
    }
