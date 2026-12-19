//! The Rust port of `src/lib/geo.ts`.
//!
//! Replace each `unimplemented!` with the port of the source function. Return `Err` where
//! the source throws or raises: the caller gets an error there too. After changing a
//! signature, run `rust-anything refresh` to regenerate the bindings. `rust-anything diff` checks
//! behavior against what the source recorded.

#![forbid(unsafe_code)]

/// Port of `haversineKm` (`src/lib/geo.ts:2`).
pub fn haversine_km(lat1: f64, lng1: f64, lat2: f64, lng2: f64) -> Result<f64, String> {
    let to_rad = |deg: f64| (deg * std::f64::consts::PI) / 180.0;
    let r = 6371.0;
    let d_lat = to_rad(lat2 - lat1);
    let d_lng = to_rad(lng2 - lng1);
    let sd = (d_lat / 2.0).sin();
    let sl = (d_lng / 2.0).sin();
    let a = sd * sd + to_rad(lat1).cos() * to_rad(lat2).cos() * (sl * sl);
    Ok(2.0 * r * a.sqrt().asin())
}
