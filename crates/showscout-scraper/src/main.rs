use std::fs;
use std::path::PathBuf;
use std::process::{Command, ExitCode};

use serde_json::Value;
use showscout_core::districts::to_canonical_district_slug;
use showscout_core::format::dedupe_theatre_badges;
use showscout_core::models::RawDataset;
use showscout_core::validate::{audit_theatre_locations, validate_dataset};

fn usage() {
    eprintln!(
        "showscout-scraper (Rust CLI)\n\n\
         Usage:\n  \
           showscout-scraper validate <dataset.json>\n  \
           showscout-scraper audit-locations <dataset.json> [--out report.json]\n  \
           showscout-scraper clean <input.json> <output.json>\n  \
           showscout-scraper scrape-tmdb <tmdb_id>\n  \
           showscout-scraper run-python-crawler [extra args...]"
    );
}

fn load_dataset(path: &PathBuf) -> Result<RawDataset, String> {
    let raw = fs::read_to_string(path).map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
    serde_json::from_str::<RawDataset>(&raw).map_err(|e| format!("Invalid JSON in {}: {e}", path.display()))
}

fn cmd_validate(path: PathBuf) -> ExitCode {
    let data = match load_dataset(&path) {
        Ok(d) => d,
        Err(e) => {
            eprintln!("Error: {e}");
            return ExitCode::FAILURE;
        }
    };
    let summary = validate_dataset(&data);
    println!("{}", serde_json::to_string_pretty(&summary).unwrap_or_default());
    if summary.passed {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}

fn cmd_audit_locations(path: PathBuf, out_path: Option<PathBuf>) -> ExitCode {
    let data = match load_dataset(&path) {
        Ok(d) => d,
        Err(e) => {
            eprintln!("Error: {e}");
            return ExitCode::FAILURE;
        }
    };
    let report = audit_theatre_locations(&data.theatres);
    let json_text = serde_json::to_string_pretty(&report).unwrap_or_default();
    if let Some(out) = out_path {
        if let Err(e) = fs::write(&out, &json_text) {
            eprintln!("Error writing {}: {e}", out.display());
            return ExitCode::FAILURE;
        }
        println!("Wrote location audit report to {}", out.display());
    } else {
        println!("{json_text}");
    }
    println!(
        "Summary: total={} verified={} missing={} out_of_bounds={} duplicate_groups={}",
        report.total_theatres,
        report.verified_locations,
        report.missing_locations,
        report.out_of_bounds_locations,
        report.duplicate_coord_groups
    );
    ExitCode::SUCCESS
}

fn cmd_clean(input: PathBuf, output: PathBuf) -> ExitCode {
    let mut data = match load_dataset(&input) {
        Ok(d) => d,
        Err(e) => {
            eprintln!("Error: {e}");
            return ExitCode::FAILURE;
        }
    };

    for t in &mut data.theatres {
        if let Some(obj) = t.as_object_mut() {
            if let Some(d) = obj.get("district").and_then(|v| v.as_str()).map(str::to_string) {
                obj.insert("district".into(), Value::String(to_canonical_district_slug(&d)));
            }
            let formats: Vec<String> = obj
                .get("supported_formats")
                .and_then(|v| v.as_array())
                .map(|arr| arr.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
                .unwrap_or_default();
            let amenities: Vec<String> = obj
                .get("amenities")
                .and_then(|v| v.as_array())
                .map(|arr| arr.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
                .unwrap_or_default();
            let (clean_formats, clean_amenities) = dedupe_theatre_badges(&formats, &amenities);
            if !formats.is_empty() {
                obj.insert("supported_formats".into(), serde_json::json!(clean_formats));
            }
            if !amenities.is_empty() {
                obj.insert("amenities".into(), serde_json::json!(clean_amenities));
            }
        }
    }

    match serde_json::to_string_pretty(&data) {
        Ok(s) => {
            if let Err(e) = fs::write(&output, s) {
                eprintln!("Error writing {}: {e}", output.display());
                return ExitCode::FAILURE;
            }
            println!(
                "Cleaned {} theatres -> {}",
                data.theatres.len(),
                output.display()
            );
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("Serialize error: {e}");
            ExitCode::FAILURE
        }
    }
}

async fn cmd_scrape_tmdb(tmdb_id: &str) -> ExitCode {
    let Ok(api_key) = std::env::var("TMDB_API_KEY") else {
        eprintln!("TMDB_API_KEY is not set.");
        return ExitCode::FAILURE;
    };
    let url = format!(
        "https://api.themoviedb.org/3/movie/{tmdb_id}?api_key={api_key}&append_to_response=credits"
    );
    let client = reqwest::Client::new();
    match client.get(&url).send().await {
        Ok(resp) => match resp.json::<Value>().await {
            Ok(val) => {
                println!("{}", serde_json::to_string_pretty(&val).unwrap_or_default());
                ExitCode::SUCCESS
            }
            Err(e) => {
                eprintln!("JSON parse error: {e}");
                ExitCode::FAILURE
            }
        },
        Err(e) => {
            eprintln!("HTTP error: {e}");
            ExitCode::FAILURE
        }
    }
}

fn cmd_run_python_crawler(extra: &[String]) -> ExitCode {
    let py = if PathBuf::from("scraper/.venv/Scripts/python.exe").exists() {
        "scraper/.venv/Scripts/python.exe"
    } else {
        "python"
    };
    let status = Command::new(py)
        .arg("scraper/run_kerala_scrape.py")
        .args(extra)
        .status();
    match status {
        Ok(s) if s.success() => ExitCode::SUCCESS,
        Ok(s) => ExitCode::from(s.code().unwrap_or(1) as u8),
        Err(e) => {
            eprintln!("Failed to launch Python crawler: {e}");
            ExitCode::FAILURE
        }
    }
}

#[tokio::main]
async fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() {
        usage();
        return ExitCode::FAILURE;
    }

    match args[0].as_str() {
        "validate" => {
            let path = args
                .get(1)
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from("scraper/output/showscout_data.json"));
            cmd_validate(path)
        }
        "audit-locations" => {
            let path = args
                .get(1)
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from("scraper/output/showscout_data.json"));
            let out = args
                .windows(2)
                .find(|w| w[0] == "--out")
                .map(|w| PathBuf::from(&w[1]));
            cmd_audit_locations(path, out)
        }
        "clean" => {
            if args.len() < 3 {
                usage();
                return ExitCode::FAILURE;
            }
            cmd_clean(PathBuf::from(&args[1]), PathBuf::from(&args[2]))
        }
        "scrape-tmdb" => {
            let Some(id) = args.get(1) else {
                usage();
                return ExitCode::FAILURE;
            };
            cmd_scrape_tmdb(id).await
        }
        "run-python-crawler" => cmd_run_python_crawler(&args[1..]),
        _ => {
            usage();
            ExitCode::FAILURE
        }
    }
}
