use serde::{Deserialize, Serialize};

use crate::geo::haversine_km;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum KeralaRegion {
    #[serde(rename = "North Kerala")]
    NorthKerala,
    #[serde(rename = "Central Kerala")]
    CentralKerala,
    #[serde(rename = "South Kerala")]
    SouthKerala,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DistrictMeta {
    pub slug: String,
    pub name: String,
    pub region: KeralaRegion,
    pub cue: String,
    pub lat: f64,
    pub lng: f64,
}

pub fn kerala_districts() -> Vec<DistrictMeta> {
    vec![
        DistrictMeta { slug: "kasaragod".into(), name: "Kasaragod".into(), region: KeralaRegion::NorthKerala, cue: "Bekal \u{00b7} Kanhangad".into(), lat: 12.4996, lng: 74.9869 },
        DistrictMeta { slug: "kannur".into(), name: "Kannur".into(), region: KeralaRegion::NorthKerala, cue: "Thalassery \u{00b7} Payyanur".into(), lat: 11.8745, lng: 75.3704 },
        DistrictMeta { slug: "wayanad".into(), name: "Wayanad".into(), region: KeralaRegion::NorthKerala, cue: "Kalpetta \u{00b7} Bathery".into(), lat: 11.6854, lng: 76.132 },
        DistrictMeta { slug: "kozhikode".into(), name: "Kozhikode".into(), region: KeralaRegion::NorthKerala, cue: "Calicut \u{00b7} Vadakara".into(), lat: 11.2588, lng: 75.7804 },
        DistrictMeta { slug: "malappuram".into(), name: "Malappuram".into(), region: KeralaRegion::NorthKerala, cue: "Manjeri \u{00b7} Tirur".into(), lat: 11.051, lng: 76.0711 },
        DistrictMeta { slug: "palakkad".into(), name: "Palakkad".into(), region: KeralaRegion::CentralKerala, cue: "Fort \u{00b7} Pattambi".into(), lat: 10.7867, lng: 76.6548 },
        DistrictMeta { slug: "thrissur".into(), name: "Thrissur".into(), region: KeralaRegion::CentralKerala, cue: "Chalakudy \u{00b7} Guruvayur".into(), lat: 10.5276, lng: 76.2144 },
        DistrictMeta { slug: "ernakulam".into(), name: "Ernakulam".into(), region: KeralaRegion::CentralKerala, cue: "Kochi \u{00b7} Aluva".into(), lat: 9.9312, lng: 76.2673 },
        DistrictMeta { slug: "idukki".into(), name: "Idukki".into(), region: KeralaRegion::CentralKerala, cue: "Thodupuzha \u{00b7} Munnar".into(), lat: 9.9189, lng: 77.1025 },
        DistrictMeta { slug: "kottayam".into(), name: "Kottayam".into(), region: KeralaRegion::CentralKerala, cue: "Changanassery \u{00b7} Pala".into(), lat: 9.5916, lng: 76.5222 },
        DistrictMeta { slug: "alappuzha".into(), name: "Alappuzha".into(), region: KeralaRegion::SouthKerala, cue: "Kayamkulam \u{00b7} Cherthala".into(), lat: 9.4981, lng: 76.3388 },
        DistrictMeta { slug: "pathanamthitta".into(), name: "Pathanamthitta".into(), region: KeralaRegion::SouthKerala, cue: "Thiruvalla \u{00b7} Adoor".into(), lat: 9.2648, lng: 76.787 },
        DistrictMeta { slug: "kollam".into(), name: "Kollam".into(), region: KeralaRegion::SouthKerala, cue: "Punalur \u{00b7} Karunagappally".into(), lat: 8.8932, lng: 76.6141 },
        DistrictMeta { slug: "thiruvananthapuram".into(), name: "Trivandrum".into(), region: KeralaRegion::SouthKerala, cue: "Attingal \u{00b7} Nedumangad".into(), lat: 8.5241, lng: 76.9366 },
    ]
}

pub fn to_district_slug(name: &str) -> String {
    let lower = name.to_lowercase();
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
    out.trim_matches('-').to_string()
}

pub fn to_canonical_district_slug(name_or_slug: &str) -> String {
    let slug = to_district_slug(name_or_slug);
    match slug.as_str() {
        "thiruvananthapuram-trivandrum" | "trivandrum" => "thiruvananthapuram".to_string(),
        "cochin" | "kochi" => "ernakulam".to_string(),
        "calicut" => "kozhikode".to_string(),
        "alleppey" => "alappuzha".to_string(),
        "trichur" => "thrissur".to_string(),
        "palghat" => "palakkad".to_string(),
        "quilon" => "kollam".to_string(),
        "cannanore" => "kannur".to_string(),
        _ => slug,
    }
}

pub fn get_nearest_districts(origin_slug_or_name: &str) -> Vec<DistrictMeta> {
    let all = kerala_districts();
    let canonical = to_canonical_district_slug(origin_slug_or_name);
    let origin = all
        .iter()
        .find(|d| d.slug == canonical)
        .or_else(|| all.iter().find(|d| d.slug == "ernakulam"))
        .cloned()
        .unwrap_or_else(|| all[0].clone());

    let mut rest: Vec<(DistrictMeta, f64)> = all
        .into_iter()
        .filter(|d| d.slug != origin.slug)
        .map(|d| {
            let dist = haversine_km(origin.lat, origin.lng, d.lat, d.lng);
            (d, dist)
        })
        .collect();
    rest.sort_by(|a, b| a.1.total_cmp(&b.1));
    rest.into_iter().map(|(d, _)| d).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn canonical_aliases_resolve() {
        assert_eq!(to_canonical_district_slug("Trivandrum"), "thiruvananthapuram");
        assert_eq!(to_canonical_district_slug("Calicut"), "kozhikode");
        assert_eq!(to_canonical_district_slug("Kochi"), "ernakulam");
        assert_eq!(kerala_districts().len(), 14);
    }

    #[test]
    fn nearest_districts_from_kozhikode_starts_with_malappuram_or_wayanad() {
        let nearest = get_nearest_districts("kozhikode");
        assert_eq!(nearest.len(), 13);
        assert!(nearest[0].slug == "malappuram" || nearest[0].slug == "wayanad");
    }
}
