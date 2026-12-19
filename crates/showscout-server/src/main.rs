use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};
use showscout_core::districts::to_canonical_district_slug;
use tower_http::cors::{Any, CorsLayer};
use tower_http::trace::TraceLayer;

mod db;

#[derive(Clone)]
struct AppState {
    db_path: Arc<PathBuf>,
}

#[derive(Deserialize)]
struct NearbyQuery {
    lat: Option<String>,
    lng: Option<String>,
    city: Option<String>,
    district: Option<String>,
    radius: Option<f64>,
}

#[derive(Deserialize)]
struct CityQuery {
    city: Option<String>,
}

#[derive(Deserialize)]
struct MoviesQuery {
    city: Option<String>,
    status: Option<String>,
    q: Option<String>,
}

#[derive(Deserialize)]
struct TheatresQuery {
    city: Option<String>,
    district: Option<String>,
}

#[derive(Deserialize)]
struct ChatRequest {
    message: Option<String>,
    city: Option<String>,
}

fn json_err(status: StatusCode, msg: &str) -> impl IntoResponse {
    (status, Json(json!({ "error": msg })))
}

async fn health(State(state): State<AppState>) -> impl IntoResponse {
    let ok = db::open_readonly(&state.db_path).is_ok();
    let status = if ok {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };
    (
        status,
        Json(json!({
            "status": if ok { "ok" } else { "db_unavailable" },
            "engine": "rust-axum",
            "dbPath": state.db_path.to_string_lossy(),
        })),
    )
}

async fn version(State(state): State<AppState>) -> impl IntoResponse {
    let ver = db::open_readonly(&state.db_path)
        .map(|c| db::get_version(&c))
        .unwrap_or_else(|_| env!("CARGO_PKG_VERSION").to_string());
    (StatusCode::OK, Json(json!({ "version": ver })))
}

async fn nearby(State(state): State<AppState>, Query(q): Query<NearbyQuery>) -> impl IntoResponse {
    let conn = match db::open_readonly(&state.db_path) {
        Ok(c) => c,
        Err(_) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "Unable to open database.").into_response(),
    };

    let raw_radius = q.radius.unwrap_or(25.0);
    let radius_km = if [15.0, 25.0, 40.0].contains(&raw_radius) {
        raw_radius
    } else {
        raw_radius.clamp(5.0, 60.0)
    };

    if let (Some(lat_s), Some(lng_s)) = (q.lat.as_deref(), q.lng.as_deref()) {
        let (Ok(lat), Ok(lng)) = (lat_s.parse::<f64>(), lng_s.parse::<f64>()) else {
            return json_err(StatusCode::BAD_REQUEST, "Invalid lat/lng parameters.").into_response();
        };
        if !lat.is_finite() || !lng.is_finite() {
            return json_err(StatusCode::BAD_REQUEST, "Invalid lat/lng parameters.").into_response();
        }
        return match db::get_theatres_by_coords(&conn, lat, lng, radius_km) {
            Ok(theatres) => (
                StatusCode::OK,
                Json(json!({ "mode": "coords", "radiusKm": radius_km, "theatres": theatres })),
            )
                .into_response(),
            Err(_) => json_err(StatusCode::INTERNAL_SERVER_ERROR, "Query failed.").into_response(),
        };
    }

    if let Some(dist) = q.district.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let canonical = to_canonical_district_slug(dist);
        return match db::get_theatres_by_district(&conn, &canonical) {
            Ok(theatres) => (
                StatusCode::OK,
                Json(json!({ "mode": "district", "district": canonical, "theatres": theatres })),
            )
                .into_response(),
            Err(_) => json_err(StatusCode::INTERNAL_SERVER_ERROR, "Query failed.").into_response(),
        };
    }

    let city_slug = q
        .city
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(to_canonical_district_slug)
        .unwrap_or_else(|| "ernakulam".to_string());

    let primary = db::get_theatres_by_district(&conn, &city_slug).unwrap_or_default();
    let nearby_list = if let Some((clat, clng)) = db::get_city_coords(&conn, &city_slug) {
        db::get_theatres_by_coords(&conn, clat, clng, radius_km)
            .unwrap_or_default()
            .into_iter()
            .filter(|t| to_canonical_district_slug(&t.district) != city_slug)
            .collect::<Vec<_>>()
    } else {
        Vec::new()
    };

    (
        StatusCode::OK,
        Json(json!({
            "mode": "city",
            "city": city_slug,
            "radiusKm": radius_km,
            "primary": primary,
            "nearby": nearby_list,
        })),
    )
        .into_response()
}

async fn search(State(state): State<AppState>, Query(q): Query<CityQuery>) -> impl IntoResponse {
    let city_slug = q
        .city
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("kochi");

    let conn = match db::open_readonly(&state.db_path) {
        Ok(c) => c,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "city": city_slug, "documents": [], "error": "Unable to load search index." })),
            )
                .into_response()
        }
    };

    match db::get_search_index(&conn, city_slug) {
        Ok(documents) => (
            StatusCode::OK,
            Json(json!({ "city": city_slug, "documents": documents })),
        )
            .into_response(),
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "city": city_slug, "documents": [], "error": "Unable to load search index." })),
        )
            .into_response(),
    }
}

async fn list_movies(State(state): State<AppState>, Query(q): Query<MoviesQuery>) -> impl IntoResponse {
    let conn = match db::open_readonly(&state.db_path) {
        Ok(c) => c,
        Err(_) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "Unable to open database.").into_response(),
    };
    match db::get_movies(&conn, q.city.as_deref(), q.status.as_deref(), q.q.as_deref()) {
        Ok(movies) => (StatusCode::OK, Json(json!({ "movies": movies }))).into_response(),
        Err(_) => json_err(StatusCode::INTERNAL_SERVER_ERROR, "Query failed.").into_response(),
    }
}

async fn movie_detail(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    Query(q): Query<CityQuery>,
) -> impl IntoResponse {
    let conn = match db::open_readonly(&state.db_path) {
        Ok(c) => c,
        Err(_) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "Unable to open database.").into_response(),
    };
    match db::get_shows_for_movie(&conn, &slug, q.city.as_deref()) {
        Ok((Some(movie), shows)) => (
            StatusCode::OK,
            Json(json!({ "movie": movie, "shows": shows })),
        )
            .into_response(),
        Ok((None, _)) => json_err(StatusCode::NOT_FOUND, "Movie not found.").into_response(),
        Err(_) => json_err(StatusCode::INTERNAL_SERVER_ERROR, "Query failed.").into_response(),
    }
}

async fn list_theatres(
    State(state): State<AppState>,
    Query(q): Query<TheatresQuery>,
) -> impl IntoResponse {
    let conn = match db::open_readonly(&state.db_path) {
        Ok(c) => c,
        Err(_) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "Unable to open database.").into_response(),
    };
    let target = q
        .district
        .as_deref()
        .or(q.city.as_deref())
        .unwrap_or("ernakulam");
    match db::get_theatres_by_district(&conn, target) {
        Ok(theatres) => (StatusCode::OK, Json(json!({ "theatres": theatres }))).into_response(),
        Err(_) => json_err(StatusCode::INTERNAL_SERVER_ERROR, "Query failed.").into_response(),
    }
}

async fn theatre_detail(
    State(state): State<AppState>,
    Path(slug): Path<String>,
) -> impl IntoResponse {
    let conn = match db::open_readonly(&state.db_path) {
        Ok(c) => c,
        Err(_) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "Unable to open database.").into_response(),
    };
    match db::get_shows_for_theatre(&conn, &slug) {
        Ok((Some(theatre), shows)) => (
            StatusCode::OK,
            Json(json!({ "theatre": theatre, "shows": shows })),
        )
            .into_response(),
        Ok((None, _)) => json_err(StatusCode::NOT_FOUND, "Theatre not found.").into_response(),
        Err(_) => json_err(StatusCode::INTERNAL_SERVER_ERROR, "Query failed.").into_response(),
    }
}

async fn compare_movie(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    Query(q): Query<CityQuery>,
) -> impl IntoResponse {
    movie_detail(State(state), Path(slug), Query(q)).await
}

async fn chat(State(state): State<AppState>, Json(body): Json<ChatRequest>) -> impl IntoResponse {
    let msg = body.message.unwrap_or_default().trim().to_string();
    if msg.is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "Message is required.").into_response();
    }
    let city = body
        .city
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("kochi");

    let conn = match db::open_readonly(&state.db_path) {
        Ok(c) => c,
        Err(_) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "Database unavailable.").into_response(),
    };
    let docs = db::get_search_index(&conn, city).unwrap_or_default();
    let msg_lower = msg.to_ascii_lowercase();
    let matches: Vec<&showscout_core::models::SearchDocument> = docs
        .iter()
        .filter(|d| {
            msg_lower
                .split_whitespace()
                .any(|w| w.len() >= 3 && d.title.to_ascii_lowercase().contains(w))
        })
        .take(5)
        .collect();

    if let Ok(api_key) = std::env::var("GEMINI_API_KEY") {
        let context_lines: Vec<String> = matches
            .iter()
            .map(|d| format!("- [{}] {} ({}) {}", d.kind, d.title, d.badge, d.url))
            .collect();
        let prompt = format!(
            "You are Tickuttan, ShowScout's Kerala cinema assistant. City: {city}.\nMatching listings:\n{}\n\nUser: {msg}",
            if context_lines.is_empty() {
                "No direct title match; answer briefly about Kerala cinemas on ShowScout.".to_string()
            } else {
                context_lines.join("\n")
            }
        );
        let client = reqwest::Client::new();
        let endpoint = format!(
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={api_key}"
        );
        if let Ok(resp) = client
            .post(&endpoint)
            .json(&json!({ "contents": [{ "parts": [{ "text": prompt }] }] }))
            .send()
            .await
        {
            if let Ok(val) = resp.json::<Value>().await {
                if let Some(reply) = val
                    .pointer("/candidates/0/content/parts/0/text")
                    .and_then(|v| v.as_str())
                {
                    return (
                        StatusCode::OK,
                        Json(json!({ "reply": reply, "city": city, "matches": matches })),
                    )
                        .into_response();
                }
            }
        }
    }

    let reply = if matches.is_empty() {
        format!("I couldn't find an exact movie or theatre match for \"{msg}\" in {city}, but you can browse all live listings on ShowScout.")
    } else {
        let summary: Vec<String> = matches
            .iter()
            .map(|d| format!("{} ({})", d.title, d.badge))
            .collect();
        format!("Here's what I found in {city}: {}", summary.join(", "))
    };
    (
        StatusCode::OK,
        Json(json!({ "reply": reply, "city": city, "matches": matches })),
    )
        .into_response()
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "showscout_server=info,tower_http=info".into()),
        )
        .init();

    let db_path = std::env::var("SHOWSCOUT_DB_PATH")
        .or_else(|_| std::env::var("DATABASE_URL"))
        .map(|s| PathBuf::from(s.trim_start_matches("file:")))
        .unwrap_or_else(|_| PathBuf::from("data/showscout.db"));

    let port: u16 = std::env::var("SHOWSCOUT_PORT")
        .or_else(|_| std::env::var("PORT"))
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(4322);

    let state = AppState {
        db_path: Arc::new(db_path.clone()),
    };

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .route("/api/health", get(health))
        .route("/api/version.json", get(version))
        .route("/api/nearby.json", get(nearby))
        .route("/api/search.json", get(search))
        .route("/api/movies", get(list_movies))
        .route("/api/movies/{slug}", get(movie_detail))
        .route("/api/theatres", get(list_theatres))
        .route("/api/theatres/{slug}", get(theatre_detail))
        .route("/api/compare/{slug}", get(compare_movie))
        .route("/api/chat", post(chat))
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state);

    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    tracing::info!("ShowScout Rust Axum server listening on http://{addr} (db: {})", db_path.display());

    let listener = tokio::net::TcpListener::bind(addr).await.expect("bind port");
    axum::serve(listener, app).await.expect("serve axum");
}
