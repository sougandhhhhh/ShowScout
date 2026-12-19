/// Great-circle Haversine distance in kilometers.
pub fn haversine_km(lat1: f64, lng1: f64, lat2: f64, lng2: f64) -> f64 {
    let to_rad = |deg: f64| (deg * std::f64::consts::PI) / 180.0;
    let r = 6371.0;
    let d_lat = to_rad(lat2 - lat1);
    let d_lng = to_rad(lng2 - lng1);
    let sd = (d_lat / 2.0).sin();
    let sl = (d_lng / 2.0).sin();
    let a = sd * sd + to_rad(lat1).cos() * to_rad(lat2).cos() * (sl * sl);
    2.0 * r * a.sqrt().asin()
}

/// Great-circle Haversine distance in meters.
pub fn haversine_meters(lat1: f64, lng1: f64, lat2: f64, lng2: f64) -> f64 {
    haversine_km(lat1, lng1, lat2, lng2) * 1000.0
}

/// Returns true if coordinates fall within Kerala's bounding box (with small coastal/border margin).
pub fn is_within_kerala_bounds(lat: f64, lng: f64) -> bool {
    (8.15..=12.90).contains(&lat) && (74.75..=77.65).contains(&lng)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kochi_to_trivandrum_distance_is_realistic() {
        let d = haversine_km(9.9312, 76.2673, 8.5241, 76.9366);
        assert!(d > 170.0 && d < 185.0, "unexpected distance: {d}");
    }

    #[test]
    fn kerala_bounds_check() {
        assert!(is_within_kerala_bounds(10.7479, 76.0205)); // Changaramkulam
        assert!(!is_within_kerala_bounds(76.0205, 10.7479)); // Swapped
        assert!(!is_within_kerala_bounds(13.0827, 80.2707)); // Chennai
    }
}
