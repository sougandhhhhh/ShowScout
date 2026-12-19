//! The Rust port of `src/lib/format.ts`.
//!
//! Replace each `unimplemented!` with the port of the source function. Return `Err` where
//! the source throws or raises: the caller gets an error there too. After changing a
//! signature, run `rust-anything refresh` to regenerate the bindings. `rust-anything diff` checks
//! behavior against what the source recorded.

#![forbid(unsafe_code)]

/// Port of `getShowDateKeyIST` (`src/lib/format.ts:48`).
pub fn get_show_date_key_ist(iso_utc: String) -> Result<String, String> {
    let _ = &iso_utc;
    unimplemented!("port `getShowDateKeyIST` from src/lib/format.ts")
}

/// Port of `getTodayKeyIST` (`src/lib/format.ts:54`).
pub fn get_today_key_ist(now_ms: Option<serde_json::Value>) -> Result<String, String> {
    let _ = &now_ms;
    unimplemented!("port `getTodayKeyIST` from src/lib/format.ts")
}

/// Port of `getTomorrowKeyIST` (`src/lib/format.ts:58`).
pub fn get_tomorrow_key_ist(now_ms: Option<serde_json::Value>) -> Result<String, String> {
    let _ = &now_ms;
    unimplemented!("port `getTomorrowKeyIST` from src/lib/format.ts")
}

/// Port of `getTodayEndISTIso` (`src/lib/format.ts:62`).
pub fn get_today_end_ist_iso(now_ms: Option<serde_json::Value>) -> Result<String, String> {
    let _ = &now_ms;
    unimplemented!("port `getTodayEndISTIso` from src/lib/format.ts")
}

/// Port of `getDateBoxLabelIST` (`src/lib/format.ts:74`).
pub fn get_date_box_label_ist(
    date_key: String,
    now_ms: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let _ = (&date_key, &now_ms);
    unimplemented!("port `getDateBoxLabelIST` from src/lib/format.ts")
}

/// Port of `formatShowTimeIST` (`src/lib/format.ts:86`).
pub fn format_show_time_ist(iso_utc: String) -> Result<String, String> {
    let _ = &iso_utc;
    unimplemented!("port `formatShowTimeIST` from src/lib/format.ts")
}

/// Port of `formatShowDateIST` (`src/lib/format.ts:92`).
pub fn format_show_date_ist(iso_utc: String) -> Result<String, String> {
    let _ = &iso_utc;
    unimplemented!("port `formatShowDateIST` from src/lib/format.ts")
}

/// Port of `formatReleaseDate` (`src/lib/format.ts:98`).
pub fn format_release_date(date_str: Option<String>) -> Result<String, String> {
    let _ = &date_str;
    unimplemented!("port `formatReleaseDate` from src/lib/format.ts")
}

/// Port of `formatShortReleaseDate` (`src/lib/format.ts:105`).
pub fn format_short_release_date(date_str: Option<String>) -> Result<String, String> {
    let _ = &date_str;
    unimplemented!("port `formatShortReleaseDate` from src/lib/format.ts")
}

/// Port of `cleanTheatreName` (`src/lib/format.ts:116`).
pub fn clean_theatre_name(name: Option<String>) -> Result<String, String> {
    let _ = &name;
    unimplemented!("port `cleanTheatreName` from src/lib/format.ts")
}

/// Port of `formatRuntime` (`src/lib/format.ts:138`).
pub fn format_runtime(minutes: Option<f64>) -> Result<String, String> {
    let _ = &minutes;
    unimplemented!("port `formatRuntime` from src/lib/format.ts")
}

/// Port of `formatInr` (`src/lib/format.ts:147`).
pub fn format_inr(amount: Option<f64>) -> Result<String, String> {
    let _ = &amount;
    unimplemented!("port `formatInr` from src/lib/format.ts")
}

/// Port of `getMinutesUntil` (`src/lib/format.ts:152`).
pub fn get_minutes_until(
    iso_utc: String,
    now_ms: Option<serde_json::Value>,
) -> Result<f64, String> {
    let _ = (&iso_utc, &now_ms);
    unimplemented!("port `getMinutesUntil` from src/lib/format.ts")
}

/// Port of `getShowTimingStatus` (`src/lib/format.ts:158`).
pub fn get_show_timing_status(
    iso_utc: String,
    now_ms: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let _ = (&iso_utc, &now_ms);
    unimplemented!("port `getShowTimingStatus` from src/lib/format.ts")
}

/// Port of `parseRatingScore` (`src/lib/format.ts:177`).
pub fn parse_rating_score(raw: Option<String>) -> Result<f64, String> {
    let _ = &raw;
    unimplemented!("port `parseRatingScore` from src/lib/format.ts")
}

/// Port of `dedupeTheatreBadges` (`src/lib/format.ts:206`).
pub fn dedupe_theatre_badges(
    formats: Vec<String>,
    amenities: Vec<String>,
) -> Result<serde_json::Value, String> {
    let _ = (&formats, &amenities);
    unimplemented!("port `dedupeTheatreBadges` from src/lib/format.ts")
}

/// Port of `isAdvanceBookingMovie` (`src/lib/format.ts:245`).
pub fn is_advance_booking_movie(
    movie: serde_json::Value,
    today_key: Option<serde_json::Value>,
) -> Result<bool, String> {
    let _ = (&movie, &today_key);
    unimplemented!("port `isAdvanceBookingMovie` from src/lib/format.ts")
}
