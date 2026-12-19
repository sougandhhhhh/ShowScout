use std::collections::HashMap;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CastCrewMember {
    pub name: String,
    pub role: String,
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub profile_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MovieSummary {
    pub id: i64,
    pub slug: String,
    pub title: String,
    pub title_ml: Option<String>,
    pub tmdb_id: Option<i64>,
    pub poster_url: Option<String>,
    pub runtime_min: Option<i64>,
    pub certificate: Option<String>,
    pub status: String,
    pub release_date: Option<String>,
    pub languages: Vec<String>,
    pub genres: Vec<String>,
    pub rating: Option<String>,
    pub synopsis: Option<String>,
    pub show_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TheatreSummary {
    pub id: i64,
    pub slug: String,
    pub name: String,
    pub city_slug: String,
    pub city_name: String,
    pub district: String,
    pub address: String,
    pub lat: Option<f64>,
    pub lng: Option<f64>,
    pub screens_count: i64,
    pub amenities: Vec<String>,
    pub logo_url: Option<String>,
    pub local_logo_path: Option<String>,
    pub show_count: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub distance_km: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShowItem {
    pub id: i64,
    pub movie_id: i64,
    pub movie_slug: String,
    pub movie_title: String,
    pub theatre_id: i64,
    pub theatre_slug: String,
    pub theatre_name: String,
    pub screen_name: String,
    pub starts_at: String,
    pub language: String,
    pub format: String,
    pub price_min: Option<i64>,
    pub price_max: Option<i64>,
    pub prices: HashMap<String, f64>,
    pub status: HashMap<String, String>,
    pub booking_urls: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchDocument {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub subtitle: String,
    pub url: String,
    pub badge: String,
    pub extra: String,
}

/// Raw JSON schema for `showscout_data.json` produced by the scraper pipeline.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RawDataset {
    #[serde(default)]
    pub generated_at: Option<String>,
    #[serde(default)]
    pub cities: Vec<serde_json::Value>,
    #[serde(default)]
    pub theatres: Vec<serde_json::Value>,
    #[serde(default)]
    pub movies: Vec<serde_json::Value>,
    #[serde(default)]
    pub showtimes: Vec<serde_json::Value>,
}
