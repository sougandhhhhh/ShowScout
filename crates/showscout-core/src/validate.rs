use std::collections::{BTreeMap, HashMap, HashSet};

use serde::{Deserialize, Serialize};

use crate::districts::to_canonical_district_slug;
use crate::geo::is_within_kerala_bounds;
use crate::models::RawDataset;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DistrictAuditSummary {
    pub district: String,
    pub total: usize,
    pub verified: usize,
    pub missing_coords: usize,
    pub out_of_bounds: usize,
    pub duplicate_coords: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocationAuditReport {
    pub total_theatres: usize,
    pub verified_locations: usize,
    pub missing_locations: usize,
    pub out_of_bounds_locations: usize,
    pub duplicate_coord_groups: usize,
    pub issues: Vec<LocationIssue>,
    pub by_district: Vec<DistrictAuditSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocationIssue {
    pub theatre_id: String,
    pub name: String,
    pub district: String,
    pub issue_kind: String,
    pub lat: Option<f64>,
    pub lng: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ValidationSummary {
    pub cities: usize,
    pub theatres: usize,
    pub movies: usize,
    pub showtimes: usize,
    pub bms_only: usize,
    pub district_only: usize,
    pub both_sources: usize,
    pub broken_theatre_refs: usize,
    pub broken_movie_refs: usize,
    pub broken_city_refs: usize,
    pub duplicate_theatre_ids: usize,
    pub duplicate_movie_ids: usize,
    pub duplicate_show_ids: usize,
    pub passed: bool,
}

pub fn validate_dataset(data: &RawDataset) -> ValidationSummary {
    let mut city_set = HashSet::new();
    for c in &data.cities {
        if let Some(s) = c.get("city_slug").and_then(|v| v.as_str()) {
            city_set.insert(s.to_string());
        }
    }

    let mut theatre_set = HashSet::new();
    let mut dup_theatres = 0usize;
    let mut broken_city_refs = 0usize;
    for t in &data.theatres {
        if let Some(id) = t.get("theatre_id").and_then(|v| v.as_str()) {
            if !theatre_set.insert(id.to_string()) {
                dup_theatres += 1;
            }
        }
        if let Some(cs) = t.get("city_slug").and_then(|v| v.as_str()) {
            if !city_set.is_empty() && !city_set.contains(cs) {
                broken_city_refs += 1;
            }
        }
    }

    let mut movie_set = HashSet::new();
    let mut dup_movies = 0usize;
    for m in &data.movies {
        if let Some(id) = m.get("movie_id").and_then(|v| v.as_str()) {
            if !movie_set.insert(id.to_string()) {
                dup_movies += 1;
            }
        }
    }

    let mut show_set = HashSet::new();
    let mut dup_shows = 0usize;
    let mut broken_theatre_refs = 0usize;
    let mut broken_movie_refs = 0usize;
    let mut bms_only = 0usize;
    let mut district_only = 0usize;
    let mut both_sources = 0usize;

    for s in &data.showtimes {
        if let Some(id) = s.get("show_id").and_then(|v| v.as_str()) {
            if !show_set.insert(id.to_string()) {
                dup_shows += 1;
            }
        }
        if let Some(tid) = s.get("theatre_id").and_then(|v| v.as_str()) {
            if !theatre_set.contains(tid) {
                broken_theatre_refs += 1;
            }
        }
        if let Some(mid) = s.get("movie_id").and_then(|v| v.as_str()) {
            if !movie_set.contains(mid) {
                broken_movie_refs += 1;
            }
        }
        let mut has_bms = false;
        let mut has_dist = false;
        for field in ["booking_urls", "status", "prices"] {
            if let Some(obj) = s.get(field).and_then(|v| v.as_object()) {
                if obj.contains_key("bms") {
                    has_bms = true;
                }
                if obj.contains_key("district") {
                    has_dist = true;
                }
            }
        }
        match (has_bms, has_dist) {
            (true, true) => both_sources += 1,
            (true, false) => bms_only += 1,
            (false, true) => district_only += 1,
            (false, false) => {}
        }
    }

    let passed = broken_theatre_refs == 0
        && broken_movie_refs == 0
        && broken_city_refs == 0
        && dup_theatres == 0
        && dup_movies == 0
        && dup_shows == 0;

    ValidationSummary {
        cities: data.cities.len(),
        theatres: data.theatres.len(),
        movies: data.movies.len(),
        showtimes: data.showtimes.len(),
        bms_only,
        district_only,
        both_sources,
        broken_theatre_refs,
        broken_movie_refs,
        broken_city_refs,
        duplicate_theatre_ids: dup_theatres,
        duplicate_movie_ids: dup_movies,
        duplicate_show_ids: dup_shows,
        passed,
    }
}

pub fn audit_theatre_locations(theatres: &[serde_json::Value]) -> LocationAuditReport {
    let mut coord_counts: HashMap<String, usize> = HashMap::new();
    for t in theatres {
        if let (Some(lat), Some(lng)) = (
            t.get("lat").or_else(|| t.get("latitude")).and_then(|v| v.as_f64()),
            t.get("lng").or_else(|| t.get("longitude")).and_then(|v| v.as_f64()),
        ) {
            let key = format!("{lat:.5},{lng:.5}");
            *coord_counts.entry(key).or_default() += 1;
        }
    }

    let mut by_district_map: BTreeMap<String, DistrictAuditSummary> = BTreeMap::new();
    let mut issues = Vec::new();
    let mut verified_locations = 0usize;
    let mut missing_locations = 0usize;
    let mut out_of_bounds_locations = 0usize;

    for t in theatres {
        let tid = t
            .get("theatre_id")
            .or_else(|| t.get("slug"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let name = t
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let district_raw = t
            .get("district")
            .and_then(|v| v.as_str())
            .unwrap_or("unknown");
        let district = to_canonical_district_slug(district_raw);

        let entry = by_district_map
            .entry(district.clone())
            .or_insert_with(|| DistrictAuditSummary {
                district: district.clone(),
                total: 0,
                verified: 0,
                missing_coords: 0,
                out_of_bounds: 0,
                duplicate_coords: 0,
            });
        entry.total += 1;

        let lat = t.get("lat").or_else(|| t.get("latitude")).and_then(|v| v.as_f64());
        let lng = t.get("lng").or_else(|| t.get("longitude")).and_then(|v| v.as_f64());

        match (lat, lng) {
            (Some(la), Some(ln)) => {
                if !is_within_kerala_bounds(la, ln) {
                    out_of_bounds_locations += 1;
                    entry.out_of_bounds += 1;
                    issues.push(LocationIssue {
                        theatre_id: tid,
                        name,
                        district,
                        issue_kind: "out_of_kerala_bounds".into(),
                        lat: Some(la),
                        lng: Some(ln),
                    });
                } else {
                    let key = format!("{la:.5},{ln:.5}");
                    if coord_counts.get(&key).copied().unwrap_or(0) > 1 {
                        entry.duplicate_coords += 1;
                        issues.push(LocationIssue {
                            theatre_id: tid,
                            name,
                            district,
                            issue_kind: "duplicate_coords".into(),
                            lat: Some(la),
                            lng: Some(ln),
                        });
                    } else {
                        verified_locations += 1;
                        entry.verified += 1;
                    }
                }
            }
            _ => {
                missing_locations += 1;
                entry.missing_coords += 1;
                issues.push(LocationIssue {
                    theatre_id: tid,
                    name,
                    district,
                    issue_kind: "missing_coords".into(),
                    lat,
                    lng,
                });
            }
        }
    }

    let duplicate_coord_groups = coord_counts.values().filter(|&&c| c > 1).count();

    LocationAuditReport {
        total_theatres: theatres.len(),
        verified_locations,
        missing_locations,
        out_of_bounds_locations,
        duplicate_coord_groups,
        issues,
        by_district: by_district_map.into_values().collect(),
    }
}
