use std::collections::{HashMap, HashSet};
use std::path::Path;

use rusqlite::{Connection, OpenFlags, params};
use showscout_core::districts::to_canonical_district_slug;
use showscout_core::geo::haversine_km;
use showscout_core::models::{MovieSummary, SearchDocument, ShowItem, TheatreSummary};

pub fn open_readonly(db_path: &Path) -> Result<Connection, rusqlite::Error> {
    Connection::open_with_flags(
        db_path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
}

fn parse_json_vec(raw: Option<String>) -> Vec<String> {
    raw.and_then(|s| serde_json::from_str::<Vec<String>>(&s).ok())
        .unwrap_or_default()
}

fn parse_json_map_f64(raw: Option<String>) -> HashMap<String, f64> {
    raw.and_then(|s| serde_json::from_str::<HashMap<String, f64>>(&s).ok())
        .unwrap_or_default()
}

fn parse_json_map_str(raw: Option<String>) -> HashMap<String, String> {
    raw.and_then(|s| serde_json::from_str::<HashMap<String, String>>(&s).ok())
        .unwrap_or_default()
}

pub fn get_version(conn: &Connection) -> String {
    conn.query_row(
        "SELECT value FROM site_meta WHERE key = 'app_version'",
        [],
        |r| r.get::<_, String>(0),
    )
    .unwrap_or_else(|_| env!("CARGO_PKG_VERSION").to_string())
}

pub fn get_city_coords(conn: &Connection, city_slug: &str) -> Option<(f64, f64)> {
    conn.query_row(
        "SELECT latitude, longitude FROM cities WHERE slug = ?1",
        params![city_slug],
        |r| Ok((r.get::<_, Option<f64>>(0)?, r.get::<_, Option<f64>>(1)?)),
    )
    .ok()
    .and_then(|(lat, lng)| Some((lat?, lng?)))
}

pub fn get_theatres_by_coords(
    conn: &Connection,
    lat: f64,
    lng: f64,
    radius_km: f64,
) -> Result<Vec<TheatreSummary>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT t.id, t.slug, t.name, c.slug, c.name, c.district, t.address,
                t.lat, t.lng, t.screens_count, t.amenities, t.logo_url, t.local_logo_path,
                (SELECT COUNT(*) FROM shows s JOIN screens sc ON s.screen_id = sc.id WHERE sc.theatre_id = t.id) AS show_count
         FROM theatres t
         JOIN cities c ON t.city_id = c.id",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(TheatreSummary {
            id: r.get(0)?,
            slug: r.get(1)?,
            name: r.get(2)?,
            city_slug: r.get(3)?,
            city_name: r.get(4)?,
            district: r.get(5)?,
            address: r.get(6)?,
            lat: r.get(7)?,
            lng: r.get(8)?,
            screens_count: r.get(9)?,
            amenities: parse_json_vec(r.get(10)?),
            logo_url: r.get(11)?,
            local_logo_path: r.get(12)?,
            show_count: r.get(13)?,
            distance_km: None,
        })
    })?;

    let mut out = Vec::new();
    for item in rows {
        let mut t = item?;
        if let (Some(tlat), Some(tlng)) = (t.lat, t.lng) {
            let d = haversine_km(lat, lng, tlat, tlng);
            if d <= radius_km {
                t.distance_km = Some((d * 10.0).round() / 10.0);
                out.push(t);
            }
        }
    }
    out.sort_by(|a, b| {
        a.distance_km
            .unwrap_or(9999.0)
            .total_cmp(&b.distance_km.unwrap_or(9999.0))
    });
    Ok(out)
}

pub fn get_theatres_by_district(
    conn: &Connection,
    district_or_city: &str,
) -> Result<Vec<TheatreSummary>, rusqlite::Error> {
    let canonical = to_canonical_district_slug(district_or_city);
    let mut stmt = conn.prepare(
        "SELECT t.id, t.slug, t.name, c.slug, c.name, c.district, t.address,
                t.lat, t.lng, t.screens_count, t.amenities, t.logo_url, t.local_logo_path,
                (SELECT COUNT(*) FROM shows s JOIN screens sc ON s.screen_id = sc.id WHERE sc.theatre_id = t.id) AS show_count
         FROM theatres t
         JOIN cities c ON t.city_id = c.id
         ORDER BY show_count DESC, t.name ASC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(TheatreSummary {
            id: r.get(0)?,
            slug: r.get(1)?,
            name: r.get(2)?,
            city_slug: r.get(3)?,
            city_name: r.get(4)?,
            district: r.get(5)?,
            address: r.get(6)?,
            lat: r.get(7)?,
            lng: r.get(8)?,
            screens_count: r.get(9)?,
            amenities: parse_json_vec(r.get(10)?),
            logo_url: r.get(11)?,
            local_logo_path: r.get(12)?,
            show_count: r.get(13)?,
            distance_km: None,
        })
    })?;

    let mut out = Vec::new();
    for item in rows {
        let t = item?;
        if to_canonical_district_slug(&t.district) == canonical
            || to_canonical_district_slug(&t.city_slug) == canonical
        {
            out.push(t);
        }
    }
    Ok(out)
}

pub fn get_search_index(conn: &Connection, city_slug: &str) -> Result<Vec<SearchDocument>, rusqlite::Error> {
    let mut docs = Vec::new();
    let canonical = to_canonical_district_slug(city_slug);

    let mut m_stmt = conn.prepare(
        "SELECT m.slug, m.title, m.languages, m.status, m.rating,
                (SELECT COUNT(*) FROM shows s
                 JOIN screens sc ON s.screen_id = sc.id
                 JOIN theatres t ON sc.theatre_id = t.id
                 JOIN cities c ON t.city_id = c.id
                 WHERE s.movie_id = m.id AND (c.slug = ?1 OR lower(c.district) = ?2)) AS cnt
         FROM movies m
         ORDER BY cnt DESC, m.title ASC",
    )?;
    let m_rows = m_stmt.query_map(params![city_slug, canonical], |r| {
        let slug: String = r.get(0)?;
        let title: String = r.get(1)?;
        let langs = parse_json_vec(r.get(2)?);
        let status: String = r.get(3)?;
        let rating: Option<String> = r.get(4)?;
        let cnt: i64 = r.get(5)?;
        Ok(SearchDocument {
            id: format!("movie:{slug}"),
            kind: "movie".into(),
            title,
            subtitle: if langs.is_empty() {
                status.clone()
            } else {
                langs.join(" · ")
            },
            url: format!("/movies/{slug}?city={city_slug}"),
            badge: if cnt > 0 { format!("{cnt} shows") } else { status },
            extra: rating.unwrap_or_default(),
        })
    })?;
    for d in m_rows {
        docs.push(d?);
    }

    let mut t_stmt = conn.prepare(
        "SELECT t.slug, t.name, c.name, c.district, t.address
         FROM theatres t
         JOIN cities c ON t.city_id = c.id
         WHERE c.slug = ?1 OR lower(c.district) = ?2
         ORDER BY t.name ASC",
    )?;
    let t_rows = t_stmt.query_map(params![city_slug, canonical], |r| {
        let slug: String = r.get(0)?;
        let name: String = r.get(1)?;
        let cname: String = r.get(2)?;
        let district: String = r.get(3)?;
        let addr: String = r.get(4)?;
        Ok(SearchDocument {
            id: format!("theatre:{slug}"),
            kind: "theatre".into(),
            title: name,
            subtitle: format!("{cname} · {district}"),
            url: format!("/theatres/{slug}?city={city_slug}"),
            badge: district,
            extra: addr,
        })
    })?;
    for d in t_rows {
        docs.push(d?);
    }

    Ok(docs)
}

pub fn get_movies(
    conn: &Connection,
    city_slug: Option<&str>,
    status_filter: Option<&str>,
    query: Option<&str>,
) -> Result<Vec<MovieSummary>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT m.id, m.slug, m.title, m.title_ml, m.tmdb_id, m.poster_url, m.runtime_min,
                m.certificate, m.status, m.release_date, m.languages, m.genres, m.rating, m.synopsis,
                (SELECT COUNT(*) FROM shows s WHERE s.movie_id = m.id) AS total_shows
         FROM movies m
         ORDER BY total_shows DESC, m.title ASC",
    )?;

    let city_movie_ids: Option<HashSet<i64>> = if let Some(cs) = city_slug {
        let canonical = to_canonical_district_slug(cs);
        let mut s2 = conn.prepare(
            "SELECT DISTINCT s.movie_id
             FROM shows s
             JOIN screens sc ON s.screen_id = sc.id
             JOIN theatres t ON sc.theatre_id = t.id
             JOIN cities c ON t.city_id = c.id
             WHERE c.slug = ?1 OR lower(c.district) = ?2",
        )?;
        let ids: HashSet<i64> = s2
            .query_map(params![cs, canonical], |r| r.get(0))?
            .filter_map(Result::ok)
            .collect();
        Some(ids)
    } else {
        None
    };

    let q_lower = query.map(|q| q.trim().to_ascii_lowercase()).filter(|q| !q.is_empty());
    let rows = stmt.query_map([], |r| {
        Ok(MovieSummary {
            id: r.get(0)?,
            slug: r.get(1)?,
            title: r.get(2)?,
            title_ml: r.get(3)?,
            tmdb_id: r.get(4)?,
            poster_url: r.get(5)?,
            runtime_min: r.get(6)?,
            certificate: r.get(7)?,
            status: r.get(8)?,
            release_date: r.get(9)?,
            languages: parse_json_vec(r.get(10)?),
            genres: parse_json_vec(r.get(11)?),
            rating: r.get(12)?,
            synopsis: r.get(13)?,
            show_count: r.get(14)?,
        })
    })?;

    let mut out = Vec::new();
    for item in rows {
        let m = item?;
        if let Some(ref ids) = city_movie_ids {
            if m.status == "now_showing" && !ids.contains(&m.id) {
                continue;
            }
        }
        if let Some(st) = status_filter {
            if !st.is_empty() && st != "all" && m.status != st {
                continue;
            }
        }
        if let Some(ref q) = q_lower {
            if !m.title.to_ascii_lowercase().contains(q)
                && !m.slug.to_ascii_lowercase().contains(q)
            {
                continue;
            }
        }
        out.push(m);
    }
    Ok(out)
}

pub fn get_shows_for_movie(
    conn: &Connection,
    movie_slug: &str,
    city_slug: Option<&str>,
) -> Result<(Option<MovieSummary>, Vec<ShowItem>), rusqlite::Error> {
    let movie = conn
        .query_row(
            "SELECT id, slug, title, title_ml, tmdb_id, poster_url, runtime_min,
                    certificate, status, release_date, languages, genres, rating, synopsis,
                    (SELECT COUNT(*) FROM shows WHERE movie_id = movies.id)
             FROM movies WHERE slug = ?1",
            params![movie_slug],
            |r| {
                Ok(MovieSummary {
                    id: r.get(0)?,
                    slug: r.get(1)?,
                    title: r.get(2)?,
                    title_ml: r.get(3)?,
                    tmdb_id: r.get(4)?,
                    poster_url: r.get(5)?,
                    runtime_min: r.get(6)?,
                    certificate: r.get(7)?,
                    status: r.get(8)?,
                    release_date: r.get(9)?,
                    languages: parse_json_vec(r.get(10)?),
                    genres: parse_json_vec(r.get(11)?),
                    rating: r.get(12)?,
                    synopsis: r.get(13)?,
                    show_count: r.get(14)?,
                })
            },
        )
        .ok();

    let Some(ref mov) = movie else {
        return Ok((None, Vec::new()));
    };

    let mut stmt = conn.prepare(
        "SELECT s.id, m.id, m.slug, m.title, t.id, t.slug, t.name, sc.name,
                s.starts_at, s.language, s.format, s.price_min, s.price_max,
                s.prices, s.status, s.booking_urls, c.slug, c.district
         FROM shows s
         JOIN movies m ON s.movie_id = m.id
         JOIN screens sc ON s.screen_id = sc.id
         JOIN theatres t ON sc.theatre_id = t.id
         JOIN cities c ON t.city_id = c.id
         WHERE m.id = ?1
         ORDER BY s.starts_at ASC",
    )?;

    let canonical_city = city_slug.map(to_canonical_district_slug);
    let rows = stmt.query_map(params![mov.id], |r| {
        let item = ShowItem {
            id: r.get(0)?,
            movie_id: r.get(1)?,
            movie_slug: r.get(2)?,
            movie_title: r.get(3)?,
            theatre_id: r.get(4)?,
            theatre_slug: r.get(5)?,
            theatre_name: r.get(6)?,
            screen_name: r.get(7)?,
            starts_at: r.get(8)?,
            language: r.get(9)?,
            format: r.get(10)?,
            price_min: r.get(11)?,
            price_max: r.get(12)?,
            prices: parse_json_map_f64(r.get(13)?),
            status: parse_json_map_str(r.get(14)?),
            booking_urls: parse_json_map_str(r.get(15)?),
        };
        let cslug: String = r.get(16)?;
        let cdistrict: String = r.get(17)?;
        Ok((item, cslug, cdistrict))
    })?;

    let mut shows = Vec::new();
    for row in rows {
        let (item, cslug, cdistrict) = row?;
        if let Some(ref target) = canonical_city {
            if to_canonical_district_slug(&cslug) != *target
                && to_canonical_district_slug(&cdistrict) != *target
            {
                continue;
            }
        }
        shows.push(item);
    }

    Ok((movie, shows))
}

pub fn get_shows_for_theatre(
    conn: &Connection,
    theatre_slug: &str,
) -> Result<(Option<TheatreSummary>, Vec<ShowItem>), rusqlite::Error> {
    let theatre = conn
        .query_row(
            "SELECT t.id, t.slug, t.name, c.slug, c.name, c.district, t.address,
                    t.lat, t.lng, t.screens_count, t.amenities, t.logo_url, t.local_logo_path,
                    (SELECT COUNT(*) FROM shows s JOIN screens sc ON s.screen_id = sc.id WHERE sc.theatre_id = t.id)
             FROM theatres t
             JOIN cities c ON t.city_id = c.id
             WHERE t.slug = ?1",
            params![theatre_slug],
            |r| {
                Ok(TheatreSummary {
                    id: r.get(0)?,
                    slug: r.get(1)?,
                    name: r.get(2)?,
                    city_slug: r.get(3)?,
                    city_name: r.get(4)?,
                    district: r.get(5)?,
                    address: r.get(6)?,
                    lat: r.get(7)?,
                    lng: r.get(8)?,
                    screens_count: r.get(9)?,
                    amenities: parse_json_vec(r.get(10)?),
                    logo_url: r.get(11)?,
                    local_logo_path: r.get(12)?,
                    show_count: r.get(13)?,
                    distance_km: None,
                })
            },
        )
        .ok();

    let Some(ref th) = theatre else {
        return Ok((None, Vec::new()));
    };

    let mut stmt = conn.prepare(
        "SELECT s.id, m.id, m.slug, m.title, t.id, t.slug, t.name, sc.name,
                s.starts_at, s.language, s.format, s.price_min, s.price_max,
                s.prices, s.status, s.booking_urls
         FROM shows s
         JOIN movies m ON s.movie_id = m.id
         JOIN screens sc ON s.screen_id = sc.id
         JOIN theatres t ON sc.theatre_id = t.id
         WHERE t.id = ?1
         ORDER BY s.starts_at ASC",
    )?;

    let shows = stmt
        .query_map(params![th.id], |r| {
            Ok(ShowItem {
                id: r.get(0)?,
                movie_id: r.get(1)?,
                movie_slug: r.get(2)?,
                movie_title: r.get(3)?,
                theatre_id: r.get(4)?,
                theatre_slug: r.get(5)?,
                theatre_name: r.get(6)?,
                screen_name: r.get(7)?,
                starts_at: r.get(8)?,
                language: r.get(9)?,
                format: r.get(10)?,
                price_min: r.get(11)?,
                price_max: r.get(12)?,
                prices: parse_json_map_f64(r.get(13)?),
                status: parse_json_map_str(r.get(14)?),
                booking_urls: parse_json_map_str(r.get(15)?),
            })
        })?
        .filter_map(Result::ok)
        .collect();

    Ok((theatre, shows))
}
