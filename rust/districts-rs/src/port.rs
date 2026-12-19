//! The Rust port of `src/lib/districts.ts`.
//!
//! Replace each `unimplemented!` with the port of the source function. Return `Err` where
//! the source throws or raises: the caller gets an error there too. After changing a
//! signature, run `rust-anything refresh` to regenerate the bindings. `rust-anything diff` checks
//! behavior against what the source recorded.

#![forbid(unsafe_code)]

struct DistrictDef {
    slug: &'static str,
    name: &'static str,
    region: &'static str,
    cue: &'static str,
    lat: f64,
    lng: f64,
    svg_path: &'static str,
}

const KERALA_DISTRICTS: &[DistrictDef] = &[
    DistrictDef {
        slug: "kasaragod",
        name: "Kasaragod",
        region: "North Kerala",
        cue: "Bekal \u{00b7} Kanhangad",
        lat: 12.4996,
        lng: 74.9869,
        svg_path: r#"<path d="M4 20h16M6 20V9l6-4 6 4v11M9 20v-4a3 3 0 0 1 6 0v4M9 11h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>"#,
    },
    DistrictDef {
        slug: "kannur",
        name: "Kannur",
        region: "North Kerala",
        cue: "Thalassery \u{00b7} Payyanur",
        lat: 11.8745,
        lng: 75.3704,
        svg_path: r#"<path d="M3 19h18M7 19l2-11h6l2 11M9 8h6M10 5h4M9 12h6M8 15.5h8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>"#,
    },
    DistrictDef {
        slug: "wayanad",
        name: "Wayanad",
        region: "North Kerala",
        cue: "Kalpetta \u{00b7} Bathery",
        lat: 11.6854,
        lng: 76.132,
        svg_path: r#"<path d="M3 19l5.5-9 4 5.5 3-4.5L21 19H3ZM7 7a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>"#,
    },
    DistrictDef {
        slug: "kozhikode",
        name: "Kozhikode",
        region: "North Kerala",
        cue: "Calicut \u{00b7} Vadakara",
        lat: 11.2588,
        lng: 75.7804,
        svg_path: r#"<path d="M3 17c2 1.5 4 1.5 6 0s4-1.5 6 0 4 1.5 6 0M6 13c1.5-4.5 5-7 9.5-7L14 13H6Z" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>"#,
    },
    DistrictDef {
        slug: "malappuram",
        name: "Malappuram",
        region: "North Kerala",
        cue: "Manjeri \u{00b7} Tirur",
        lat: 11.051,
        lng: 76.0711,
        svg_path: r#"<path d="M4 19h16M5 15c2.5-5 5-8 7-8s4.5 3 7 8M12 7V4M8 19v-4h8v4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>"#,
    },
    DistrictDef {
        slug: "palakkad",
        name: "Palakkad",
        region: "Central Kerala",
        cue: "Fort \u{00b7} Pattambi",
        lat: 10.7867,
        lng: 76.6548,
        svg_path: r#"<path d="M12 20v-9M12 11c-2-3-5-3-7-1 2.5 0 4.5 1 7 1ZM12 11c2-3 5-3 7-1-2.5 0-4.5 1-7 1ZM12 11c-1.5-3.5-1-6 1-7 .5 2.5 0 5-1 7ZM5 20h14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>"#,
    },
    DistrictDef {
        slug: "thrissur",
        name: "Thrissur",
        region: "Central Kerala",
        cue: "Chalakudy \u{00b7} Guruvayur",
        lat: 10.5276,
        lng: 76.2144,
        svg_path: r#"<path d="M4 20h16M7 20v-7h10v7M5 13h14l-2-4H7l-2 4ZM9 9V6h6v3M11 6V4h2v2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>"#,
    },
    DistrictDef {
        slug: "ernakulam",
        name: "Ernakulam",
        region: "Central Kerala",
        cue: "Kochi \u{00b7} Aluva",
        lat: 9.9312,
        lng: 76.2673,
        svg_path: r#"<path d="M3 18c2 1 4 1 6 0s4-1 6 0 4 1 6 0M6 18V9l6-4 6 4v9M12 5v4M9 12h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>"#,
    },
    DistrictDef {
        slug: "idukki",
        name: "Idukki",
        region: "Central Kerala",
        cue: "Thodupuzha \u{00b7} Munnar",
        lat: 9.9189,
        lng: 77.1025,
        svg_path: r#"<path d="M4 19c1-7 4-12 8-12s7 5 8 12M3 19h18M7 14h10M8.5 10.5h7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>"#,
    },
    DistrictDef {
        slug: "kottayam",
        name: "Kottayam",
        region: "Central Kerala",
        cue: "Changanassery \u{00b7} Pala",
        lat: 9.5916,
        lng: 76.5222,
        svg_path: r#"<path d="M4 19h16M6 19v-8a6 6 0 0 1 12 0v8M12 5v3M10 6.5h4M9 19v-4h6v4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>"#,
    },
    DistrictDef {
        slug: "alappuzha",
        name: "Alappuzha",
        region: "South Kerala",
        cue: "Kayamkulam \u{00b7} Cherthala",
        lat: 9.4981,
        lng: 76.3388,
        svg_path: r#"<path d="M3 17c2 1.2 4 1.2 6 0s4-1.2 6 0 4 1.2 6 0M5 13h14l-2 3H7l-2-3ZM8 13c1-4 2.5-6 4-6s3 2 4 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>"#,
    },
    DistrictDef {
        slug: "pathanamthitta",
        name: "Pathanamthitta",
        region: "South Kerala",
        cue: "Thiruvalla \u{00b7} Adoor",
        lat: 9.2648,
        lng: 76.787,
        svg_path: r#"<path d="M12 3l6 7h-3l4 6H5l4-6H6l6-7ZM12 16v4M8 20h8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>"#,
    },
    DistrictDef {
        slug: "kollam",
        name: "Kollam",
        region: "South Kerala",
        cue: "Punalur \u{00b7} Karunagappally",
        lat: 8.8932,
        lng: 76.6141,
        svg_path: r#"<path d="M3 18h18M6 18V7h4v11M14 18V9h4v9M10 11h4M7 14h2M15 14h2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>"#,
    },
    DistrictDef {
        slug: "thiruvananthapuram",
        name: "Trivandrum",
        region: "South Kerala",
        cue: "Attingal \u{00b7} Nedumangad",
        lat: 8.5241,
        lng: 76.9366,
        svg_path: r#"<path d="M5 20h14M7 20v-6h10v6M8 14l1-5h6l1 5M10 9l2-5 2 5M12 4V2.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>"#,
    },
];

fn js_to_lowercase(s: &str) -> String {
    // Match JS String.prototype.toLowerCase() on ASCII + common Unicode;
    // Rust str::to_lowercase() matches Unicode lowercase.
    s.to_lowercase()
}

/// Port of `toDistrictSlug` (`src/lib/districts.ts:163`).
pub fn to_district_slug(name: String) -> Result<String, String> {
    // JS: name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    let lower = js_to_lowercase(&name);
    let trimmed = lower.trim();
    let mut out = String::with_capacity(trimmed.len());
    let mut in_dash = false;
    for ch in trimmed.chars() {
        if ch.is_ascii_lowercase() || ch.is_ascii_digit() {
            out.push(ch);
            in_dash = false;
        } else if !in_dash {
            out.push('-');
            in_dash = true;
        }
    }
    Ok(out.trim_matches('-').to_string())
}

/// Port of `toCanonicalDistrictSlug` (`src/lib/districts.ts:183`).
pub fn to_canonical_district_slug(name_or_slug: String) -> Result<String, String> {
    let slug = to_district_slug(name_or_slug)?;
    let mapped = match slug.as_str() {
        "thiruvananthapuram-trivandrum" | "trivandrum" => "thiruvananthapuram",
        "cochin" => "ernakulam",
        "calicut" => "kozhikode",
        "alleppey" => "alappuzha",
        "trichur" => "thrissur",
        "palghat" => "palakkad",
        "quilon" => "kollam",
        "cannanore" => "kannur",
        _ => slug.as_str(),
    };
    Ok(mapped.to_string())
}

fn haversine_km(lat1: f64, lng1: f64, lat2: f64, lng2: f64) -> f64 {
    let to_rad = |deg: f64| (deg * std::f64::consts::PI) / 180.0;
    let d_lat = to_rad(lat2 - lat1);
    let d_lng = to_rad(lng2 - lng1);
    let sd = (d_lat / 2.0).sin();
    let sl = (d_lng / 2.0).sin();
    let a = sd * sd + to_rad(lat1).cos() * to_rad(lat2).cos() * (sl * sl);
    6371.0 * 2.0 * a.sqrt().atan2((1.0 - a).sqrt())
}

/// Port of `getNearestDistricts` (`src/lib/districts.ts:202`).
pub fn get_nearest_districts(
    origin_slug_or_name: String,
) -> Result<Vec<serde_json::Value>, String> {
    let raw = to_canonical_district_slug(origin_slug_or_name)?;
    let canonical = if raw == "kochi" {
        "ernakulam"
    } else {
        raw.as_str()
    };
    let origin = KERALA_DISTRICTS
        .iter()
        .find(|d| d.slug == canonical)
        .or_else(|| KERALA_DISTRICTS.iter().find(|d| d.slug == "ernakulam"))
        .unwrap_or(&KERALA_DISTRICTS[0]);

    let mut items: Vec<(&DistrictDef, f64)> = KERALA_DISTRICTS
        .iter()
        .filter(|d| d.slug != origin.slug)
        .map(|d| (d, haversine_km(origin.lat, origin.lng, d.lat, d.lng)))
        .collect();
    items.sort_by(|a, b| a.1.total_cmp(&b.1));

    Ok(items
        .into_iter()
        .map(|(d, _)| {
            serde_json::json!({
                "slug": d.slug,
                "name": d.name,
                "region": d.region,
                "cue": d.cue,
                "lat": d.lat,
                "lng": d.lng,
                "svgPath": d.svg_path,
            })
        })
        .collect())
}
