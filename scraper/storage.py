"""Storage utilities for SQLite (deduplicated upserts + checkpoints), JSON, and CSV."""

from __future__ import annotations

import csv
import json
import sqlite3
from pathlib import Path
from typing import Sequence, TypeVar

from pydantic import BaseModel

from models import KeralaCity, Movie, Showtime, Theatre, utc_now_iso

T = TypeVar("T", bound=BaseModel)

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS cities (
    city_slug TEXT PRIMARY KEY,
    city_name TEXT NOT NULL,
    district TEXT,
    theatre_count INTEGER NOT NULL,
    unique_theatre_count INTEGER NOT NULL DEFAULT 0,
    movie_count INTEGER NOT NULL,
    source_url TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS theatres (
    theatre_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    chain TEXT NOT NULL,
    primary_city_slug TEXT NOT NULL,
    listed_in_cities TEXT NOT NULL,
    city_name TEXT NOT NULL,
    district TEXT,
    address TEXT,
    pincode TEXT,
    latitude REAL,
    longitude REAL,
    screen_count INTEGER,
    cancellable INTEGER,
    food_available INTEGER,
    supported_formats TEXT NOT NULL,
    amenities TEXT NOT NULL,
    ticketing_platforms TEXT NOT NULL,
    platform_availability TEXT NOT NULL,
    price_min_day REAL,
    price_max_day REAL,
    shows_count INTEGER NOT NULL DEFAULT 0,
    source_url TEXT NOT NULL,
    scraped_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS movies (
    movie_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    languages TEXT NOT NULL,
    genres TEXT NOT NULL,
    cbfc_rating TEXT,
    review_rating TEXT,
    likes_text TEXT,
    rating_source TEXT,
    votes_count INTEGER,
    runtime_minutes INTEGER,
    release_date TEXT,
    synopsis TEXT,
    poster_url TEXT,
    cast_crew TEXT NOT NULL,
    formats_available_in_kerala TEXT NOT NULL,
    cities_running_in TEXT NOT NULL,
    unique_theatre_count_kerala INTEGER NOT NULL DEFAULT 0,
    total_shows_kerala INTEGER NOT NULL DEFAULT 0,
    source_url TEXT NOT NULL,
    scraped_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS showtimes (
    show_id TEXT PRIMARY KEY,
    date TEXT NOT NULL,
    show_time TEXT NOT NULL,
    theatre_id TEXT NOT NULL,
    theatre_name TEXT NOT NULL,
    district TEXT,
    primary_city_slug TEXT NOT NULL,
    movie_id TEXT NOT NULL,
    movie_title TEXT NOT NULL,
    language TEXT,
    screen_format TEXT,
    audio_projection_tags TEXT NOT NULL,
    screen_name TEXT,
    price_min REAL,
    price_max REAL,
    currency TEXT NOT NULL,
    seat_categories TEXT NOT NULL,
    availability_status TEXT NOT NULL,
    best_seat_score REAL,
    available_seats_count INTEGER,
    available_on_bms INTEGER NOT NULL,
    available_on_district INTEGER NOT NULL,
    other_platforms TEXT NOT NULL,
    booking_urls TEXT NOT NULL,
    platform_summary TEXT NOT NULL,
    source_url TEXT NOT NULL,
    scraped_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS crawl_checkpoints (
    theatre_id TEXT NOT NULL,
    target_date TEXT NOT NULL,
    completed_at TEXT NOT NULL,
    PRIMARY KEY (theatre_id, target_date)
);
"""


def _serialize_csv_value(val: object) -> str:
    if val is None:
        return ""
    if isinstance(val, (list, dict)):
        return json.dumps(val, ensure_ascii=False)
    return str(val)


def export_json(records: Sequence[BaseModel], path: Path) -> None:
    """Write Pydantic records to a pretty-printed UTF-8 JSON file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = [r.model_dump(mode="json") for r in records]
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")


def export_csv(records: Sequence[BaseModel], model_cls: type[T], path: Path) -> None:
    """Write Pydantic records to a UTF-8 CSV file (always writes header even if empty)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = list(model_cls.model_fields.keys())
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for r in records:
            row = {k: _serialize_csv_value(v) for k, v in r.model_dump(mode="json").items()}
            writer.writerow(row)


def init_sqlite(db_path: Path) -> None:
    """Initialize SQLite schema if not already created."""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    try:
        conn.executescript(SCHEMA_SQL)
        conn.commit()
    finally:
        conn.close()


def load_checkpointed_theatre_ids(db_path: Path, target_date: str) -> set[str]:
    """Return theatre_ids already completed for target_date in SQLite."""
    if not db_path.exists():
        return set()
    conn = sqlite3.connect(str(db_path))
    try:
        cur = conn.cursor()
        cur.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='crawl_checkpoints'"
        )
        if not cur.fetchone():
            return set()
        rows = cur.execute(
            "SELECT theatre_id FROM crawl_checkpoints WHERE target_date = ?",
            (target_date,),
        ).fetchall()
        return {r[0] for r in rows}
    finally:
        conn.close()


def checkpoint_showtimes_batch(
    db_path: Path,
    target_date: str,
    completed_theatre_ids: Sequence[str],
    showtimes: Sequence[Showtime],
) -> None:
    """Persist a batch of showtimes and mark theatres as checkpointed."""
    init_sqlite(db_path)
    conn = sqlite3.connect(str(db_path))
    try:
        cur = conn.cursor()
        _upsert_showtimes(cur, showtimes)
        now = utc_now_iso()
        cur.executemany(
            """
            INSERT INTO crawl_checkpoints (theatre_id, target_date, completed_at)
            VALUES (?, ?, ?)
            ON CONFLICT(theatre_id, target_date) DO UPDATE SET completed_at=excluded.completed_at
            """,
            [(tid, target_date, now) for tid in completed_theatre_ids],
        )
        conn.commit()
    finally:
        conn.close()


def load_existing_showtimes(db_path: Path, target_date: str) -> list[Showtime]:
    """Load all showtimes for target_date from SQLite (for resumed runs)."""
    if not db_path.exists():
        return []
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute("SELECT * FROM showtimes WHERE date = ?", (target_date,)).fetchall()
        out: list[Showtime] = []
        for r in rows:
            d = dict(r)
            d["audio_projection_tags"] = json.loads(d["audio_projection_tags"] or "[]")
            d["seat_categories"] = json.loads(d["seat_categories"] or "[]")
            d["other_platforms"] = json.loads(d["other_platforms"] or "[]")
            d["booking_urls"] = json.loads(d["booking_urls"] or "{}")
            d["available_on_bms"] = bool(d["available_on_bms"])
            d["available_on_district"] = bool(d["available_on_district"])
            out.append(Showtime(**d))
        return out
    finally:
        conn.close()


def _upsert_showtimes(cur: sqlite3.Cursor, showtimes: Sequence[Showtime]) -> None:
    cur.executemany(
        """
        INSERT INTO showtimes (
            show_id, date, show_time, theatre_id, theatre_name, district, primary_city_slug,
            movie_id, movie_title, language, screen_format, audio_projection_tags,
            screen_name, price_min, price_max, currency, seat_categories, availability_status,
            best_seat_score, available_seats_count, available_on_bms,
            available_on_district, other_platforms, booking_urls, platform_summary,
            source_url, scraped_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(show_id) DO UPDATE SET
            date=excluded.date,
            show_time=excluded.show_time,
            theatre_id=excluded.theatre_id,
            theatre_name=excluded.theatre_name,
            district=excluded.district,
            primary_city_slug=excluded.primary_city_slug,
            movie_id=excluded.movie_id,
            movie_title=excluded.movie_title,
            language=excluded.language,
            screen_format=excluded.screen_format,
            audio_projection_tags=excluded.audio_projection_tags,
            screen_name=excluded.screen_name,
            price_min=excluded.price_min,
            price_max=excluded.price_max,
            currency=excluded.currency,
            seat_categories=excluded.seat_categories,
            availability_status=excluded.availability_status,
            best_seat_score=excluded.best_seat_score,
            available_seats_count=excluded.available_seats_count,
            available_on_bms=excluded.available_on_bms,
            available_on_district=excluded.available_on_district,
            other_platforms=excluded.other_platforms,
            booking_urls=excluded.booking_urls,
            platform_summary=excluded.platform_summary,
            source_url=excluded.source_url,
            scraped_at=excluded.scraped_at
        """,
        [
            (
                s.show_id, s.date, s.show_time, s.theatre_id, s.theatre_name, s.district, s.primary_city_slug,
                s.movie_id, s.movie_title, s.language, s.screen_format,
                json.dumps(s.audio_projection_tags, ensure_ascii=False),
                s.screen_name, s.price_min, s.price_max, s.currency,
                json.dumps(s.seat_categories, ensure_ascii=False),
                s.availability_status, s.best_seat_score, s.available_seats_count,
                int(s.available_on_bms), int(s.available_on_district),
                json.dumps(s.other_platforms, ensure_ascii=False),
                json.dumps(s.booking_urls, ensure_ascii=False),
                s.platform_summary, s.source_url, s.scraped_at,
            )
            for s in showtimes
        ],
    )


def save_sqlite(
    db_path: Path,
    *,
    cities: Sequence[KeralaCity],
    theatres: Sequence[Theatre],
    movies: Sequence[Movie],
    showtimes: Sequence[Showtime],
) -> None:
    """Upsert cities, theatres, movies, and showtimes into SQLite."""
    init_sqlite(db_path)
    conn = sqlite3.connect(str(db_path))
    try:
        cur = conn.cursor()
        cur.executemany(
            """
            INSERT INTO cities (city_slug, city_name, district, theatre_count, unique_theatre_count, movie_count, source_url)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(city_slug) DO UPDATE SET
                city_name=excluded.city_name,
                district=excluded.district,
                theatre_count=excluded.theatre_count,
                unique_theatre_count=excluded.unique_theatre_count,
                movie_count=excluded.movie_count,
                source_url=excluded.source_url
            """,
            [
                (c.city_slug, c.city_name, c.district, c.theatre_count, c.unique_theatre_count, c.movie_count, c.source_url)
                for c in cities
            ],
        )

        cur.executemany(
            """
            INSERT INTO theatres (
                theatre_id, name, chain, primary_city_slug, listed_in_cities, city_name, district,
                address, pincode, latitude, longitude, screen_count, cancellable, food_available,
                supported_formats, amenities, ticketing_platforms, platform_availability,
                price_min_day, price_max_day, shows_count, source_url, scraped_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(theatre_id) DO UPDATE SET
                name=excluded.name,
                chain=excluded.chain,
                primary_city_slug=excluded.primary_city_slug,
                listed_in_cities=excluded.listed_in_cities,
                city_name=excluded.city_name,
                district=excluded.district,
                address=excluded.address,
                pincode=excluded.pincode,
                latitude=excluded.latitude,
                longitude=excluded.longitude,
                screen_count=excluded.screen_count,
                cancellable=excluded.cancellable,
                food_available=excluded.food_available,
                supported_formats=excluded.supported_formats,
                amenities=excluded.amenities,
                ticketing_platforms=excluded.ticketing_platforms,
                platform_availability=excluded.platform_availability,
                price_min_day=excluded.price_min_day,
                price_max_day=excluded.price_max_day,
                shows_count=excluded.shows_count,
                source_url=excluded.source_url,
                scraped_at=excluded.scraped_at
            """,
            [
                (
                    t.theatre_id, t.name, t.chain, t.primary_city_slug,
                    json.dumps(t.listed_in_cities, ensure_ascii=False),
                    t.city_name, t.district, t.address, t.pincode, t.latitude, t.longitude,
                    t.screen_count,
                    None if t.cancellable is None else int(t.cancellable),
                    None if t.food_available is None else int(t.food_available),
                    json.dumps(t.supported_formats, ensure_ascii=False),
                    json.dumps(t.amenities, ensure_ascii=False),
                    json.dumps(t.ticketing_platforms, ensure_ascii=False),
                    t.platform_availability, t.price_min_day, t.price_max_day, t.shows_count,
                    t.source_url, t.scraped_at,
                )
                for t in theatres
            ],
        )

        cur.executemany(
            """
            INSERT INTO movies (
                movie_id, title, languages, genres, cbfc_rating, review_rating, likes_text,
                rating_source, votes_count, runtime_minutes, release_date, synopsis, poster_url,
                cast_crew, formats_available_in_kerala, cities_running_in,
                unique_theatre_count_kerala, total_shows_kerala, source_url, scraped_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(movie_id) DO UPDATE SET
                title=excluded.title,
                languages=excluded.languages,
                genres=excluded.genres,
                cbfc_rating=excluded.cbfc_rating,
                review_rating=excluded.review_rating,
                likes_text=excluded.likes_text,
                rating_source=excluded.rating_source,
                votes_count=excluded.votes_count,
                runtime_minutes=excluded.runtime_minutes,
                release_date=excluded.release_date,
                synopsis=excluded.synopsis,
                poster_url=excluded.poster_url,
                cast_crew=excluded.cast_crew,
                formats_available_in_kerala=excluded.formats_available_in_kerala,
                cities_running_in=excluded.cities_running_in,
                unique_theatre_count_kerala=excluded.unique_theatre_count_kerala,
                total_shows_kerala=excluded.total_shows_kerala,
                source_url=excluded.source_url,
                scraped_at=excluded.scraped_at
            """,
            [
                (
                    m.movie_id, m.title,
                    json.dumps(m.languages, ensure_ascii=False),
                    json.dumps(m.genres, ensure_ascii=False),
                    m.cbfc_rating,
                    str(m.review_rating) if m.review_rating is not None else None,
                    m.likes_text, m.rating_source, m.votes_count, m.runtime_minutes, m.release_date,
                    m.synopsis, m.poster_url,
                    json.dumps(m.cast_crew, ensure_ascii=False),
                    json.dumps(m.formats_available_in_kerala, ensure_ascii=False),
                    json.dumps(m.cities_running_in, ensure_ascii=False),
                    m.unique_theatre_count_kerala, m.total_shows_kerala,
                    m.source_url, m.scraped_at,
                )
                for m in movies
            ],
        )

        _upsert_showtimes(cur, showtimes)
        conn.commit()
    finally:
        conn.close()


def save_all_outputs(
    out_dir: Path,
    date_str: str,
    *,
    cities: Sequence[KeralaCity],
    theatres: Sequence[Theatre],
    movies: Sequence[Movie],
    showtimes: Sequence[Showtime],
) -> dict[str, Path]:
    """Save SQLite, JSON, and CSV outputs for a given scrape date."""
    out_dir.mkdir(parents=True, exist_ok=True)
    paths = {
        "sqlite": out_dir / f"kerala_seats_{date_str}.sqlite",
        "theatres_json": out_dir / f"kerala_theatres_{date_str}.json",
        "theatres_csv": out_dir / f"kerala_theatres_{date_str}.csv",
        "movies_json": out_dir / f"kerala_movies_{date_str}.json",
        "movies_csv": out_dir / f"kerala_movies_{date_str}.csv",
        "showtimes_json": out_dir / f"kerala_showtimes_{date_str}.json",
        "showtimes_csv": out_dir / f"kerala_showtimes_{date_str}.csv",
    }

    save_sqlite(paths["sqlite"], cities=cities, theatres=theatres, movies=movies, showtimes=showtimes)
    export_json(theatres, paths["theatres_json"])
    export_csv(theatres, Theatre, paths["theatres_csv"])
    export_json(movies, paths["movies_json"])
    export_csv(movies, Movie, paths["movies_csv"])
    export_json(showtimes, paths["showtimes_json"])
    export_csv(showtimes, Showtime, paths["showtimes_csv"])

    return paths
