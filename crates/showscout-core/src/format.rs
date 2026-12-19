use std::collections::HashSet;

use chrono::{DateTime, Duration, Utc};
use chrono_tz::Asia::Kolkata;

pub fn get_today_key_ist(now: DateTime<Utc>) -> String {
    now.with_timezone(&Kolkata).format("%Y-%m-%d").to_string()
}

pub fn get_tomorrow_key_ist(now: DateTime<Utc>) -> String {
    (now + Duration::hours(24))
        .with_timezone(&Kolkata)
        .format("%Y-%m-%d")
        .to_string()
}

pub fn get_show_date_key_ist(iso_utc: &str) -> String {
    match DateTime::parse_from_rfc3339(iso_utc) {
        Ok(dt) => dt.with_timezone(&Kolkata).format("%Y-%m-%d").to_string(),
        Err(_) => iso_utc.chars().take(10).collect(),
    }
}

pub fn format_show_time_ist(iso_utc: &str) -> String {
    match DateTime::parse_from_rfc3339(iso_utc) {
        Ok(dt) => dt
            .with_timezone(&Kolkata)
            .format("%I:%M %P")
            .to_string()
            .to_lowercase(),
        Err(_) => iso_utc.to_string(),
    }
}

pub fn format_runtime(minutes: Option<i64>) -> String {
    match minutes {
        Some(m) if m > 0 => {
            let hrs = m / 60;
            let mins = m % 60;
            if hrs == 0 {
                format!("{mins}m")
            } else if mins == 0 {
                format!("{hrs}h")
            } else {
                format!("{hrs}h {mins}m")
            }
        }
        _ => "TBA".to_string(),
    }
}

pub fn parse_rating_score(raw: Option<&str>) -> f64 {
    let Some(raw) = raw else { return 0.0 };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return 0.0;
    }
    let lowered = trimmed.to_ascii_lowercase();
    let cleaned = lowered
        .strip_prefix("imdb:")
        .or_else(|| lowered.strip_prefix("bms:"))
        .unwrap_or(&lowered)
        .trim();

    if let Some((num_part, _)) = cleaned.split_once("/10") {
        if let Ok(val) = num_part.trim().parse::<f64>() {
            return val * 100_000.0;
        }
    }

    let cleaned_no_plus = cleaned.trim_end_matches('+');
    let (num_str, mult) = if let Some(s) = cleaned_no_plus.strip_suffix('m') {
        (s, 1_000_000.0)
    } else if let Some(s) = cleaned_no_plus.strip_suffix('k') {
        (s, 1_000.0)
    } else {
        (cleaned_no_plus, 1.0)
    };
    let clean_num = num_str.replace(',', "");
    clean_num.parse::<f64>().unwrap_or(0.0) * mult
}

pub fn dedupe_theatre_badges(formats: &[String], amenities: &[String]) -> (Vec<String>, Vec<String>) {
    let mut seen_formats = HashSet::new();
    let mut out_formats = Vec::new();
    for f in formats {
        let trimmed = f.trim();
        if trimmed.is_empty() {
            continue;
        }
        let key = trimmed.to_ascii_lowercase();
        if seen_formats.insert(key) {
            out_formats.push(trimmed.to_string());
        }
    }

    let mut seen_amenities = HashSet::new();
    let mut out_amenities = Vec::new();
    for a in amenities {
        let trimmed = a.trim();
        if trimmed.is_empty() {
            continue;
        }
        let norm = normalize_amenity(trimmed);
        let key = norm.to_ascii_lowercase();
        if !seen_formats.contains(&key) && seen_amenities.insert(key) {
            out_amenities.push(norm);
        }
    }
    (out_formats, out_amenities)
}

fn normalize_amenity(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "m-ticket" | "mobile ticket" => "M-Ticket".to_string(),
        "wheelchair accessible" | "wheel chair facility" | "wheelchair" => {
            "Wheelchair Accessible".to_string()
        }
        "parking" | "parking facility" => "Parking".to_string(),
        "f&b" | "food & beverage" | "food and beverage" => "Food & Beverage".to_string(),
        _ => raw.trim().to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rating_parser_handles_imdb_bms_and_likes() {
        assert_eq!(parse_rating_score(Some("imdb:7.3/10(105)")), 730_000.0);
        assert_eq!(parse_rating_score(Some("bms:8.5/10(8.9k)")), 850_000.0);
        assert_eq!(parse_rating_score(Some("45.2K+")), 45_200.0);
        assert_eq!(parse_rating_score(None), 0.0);
    }

    #[test]
    fn dedupe_normalizes_synonyms_and_formats() {
        let (f, a) = dedupe_theatre_badges(
            &["3D".into(), "3d".into(), "4DX".into()],
            &[
                "4DX".into(),
                "Mobile Ticket".into(),
                "M-Ticket".into(),
                "Parking Facility".into(),
                "Parking".into(),
            ],
        );
        assert_eq!(f, vec!["3D", "4DX"]);
        assert_eq!(a, vec!["M-Ticket", "Parking"]);
    }
}
