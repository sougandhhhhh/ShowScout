//! JS bindings for `src/lib/format.ts`: generated from the signatures in `port.rs` by rust-anything.
//! Regenerate with `rust-anything refresh` after changing them.

use napi_derive::napi;

pub mod js;
pub mod port;
pub mod wire;

#[allow(unused_imports)]
use serde_json::Value;

/// rusty_alloc: faster than the system allocator per call, and batches on all cores do
/// not serialize on it.
#[cfg(feature = "global-allocator")]
#[global_allocator]
static GLOBAL: rusty_alloc_api::RustyAlloc = rusty_alloc_api::RustyAlloc;

pub mod utf16;

fn panic_message(payload: &(dyn std::any::Any + Send)) -> String {
    payload
        .downcast_ref::<&str>()
        .map(|s| (*s).to_string())
        .or_else(|| payload.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "unknown panic".into())
}

#[allow(dead_code)]
fn run<T>(f: impl FnOnce() -> Result<T, String>) -> napi::Result<T> {
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)) {
        Ok(result) => result.map_err(napi::Error::from_reason),
        Err(payload) => Err(napi::Error::from_reason(format!(
            "Rust panic: {}",
            panic_message(&*payload)
        ))),
    }
}

/// `getShowDateKeyIST`.
#[napi(js_name = "getShowDateKeyIST")]
pub fn get_show_date_key_ist(iso_utc: String) -> napi::Result<String> {
    crate::run(move || {
        let out = port::get_show_date_key_ist(iso_utc)?;
        Ok(out)
    })
}

/// `getTodayKeyIST`.
#[napi(js_name = "getTodayKeyIST")]
pub fn get_today_key_ist(now_ms: String) -> napi::Result<String> {
    crate::run(move || {
        let now_ms = crate::js::from_json(&now_ms)?;
        let out = port::get_today_key_ist(now_ms)?;
        Ok(out)
    })
}

/// `getTomorrowKeyIST`.
#[napi(js_name = "getTomorrowKeyIST")]
pub fn get_tomorrow_key_ist(now_ms: String) -> napi::Result<String> {
    crate::run(move || {
        let now_ms = crate::js::from_json(&now_ms)?;
        let out = port::get_tomorrow_key_ist(now_ms)?;
        Ok(out)
    })
}

/// `getTodayEndISTIso`.
#[napi(js_name = "getTodayEndISTIso")]
pub fn get_today_end_ist_iso(now_ms: String) -> napi::Result<String> {
    crate::run(move || {
        let now_ms = crate::js::from_json(&now_ms)?;
        let out = port::get_today_end_ist_iso(now_ms)?;
        Ok(out)
    })
}

/// `getDateBoxLabelIST`.
#[napi(js_name = "getDateBoxLabelIST")]
pub fn get_date_box_label_ist(date_key: String, now_ms: String) -> napi::Result<String> {
    crate::run(move || {
        let now_ms = crate::js::from_json(&now_ms)?;
        let out = port::get_date_box_label_ist(date_key, now_ms)?;
        crate::js::to_json(&out)
    })
}

/// `formatShowTimeIST`.
#[napi(js_name = "formatShowTimeIST")]
pub fn format_show_time_ist(iso_utc: String) -> napi::Result<String> {
    crate::run(move || {
        let out = port::format_show_time_ist(iso_utc)?;
        Ok(out)
    })
}

/// `formatShowDateIST`.
#[napi(js_name = "formatShowDateIST")]
pub fn format_show_date_ist(iso_utc: String) -> napi::Result<String> {
    crate::run(move || {
        let out = port::format_show_date_ist(iso_utc)?;
        Ok(out)
    })
}

/// `formatReleaseDate`.
#[napi(js_name = "formatReleaseDate")]
pub fn format_release_date(date_str: Option<String>) -> napi::Result<String> {
    crate::run(move || {
        let out = port::format_release_date(date_str)?;
        Ok(out)
    })
}

/// `formatShortReleaseDate`.
#[napi(js_name = "formatShortReleaseDate")]
pub fn format_short_release_date(date_str: Option<String>) -> napi::Result<String> {
    crate::run(move || {
        let out = port::format_short_release_date(date_str)?;
        Ok(out)
    })
}

/// `cleanTheatreName`.
#[napi(js_name = "cleanTheatreName")]
pub fn clean_theatre_name(name: Option<String>) -> napi::Result<String> {
    crate::run(move || {
        let out = port::clean_theatre_name(name)?;
        Ok(out)
    })
}

/// `formatRuntime`.
#[napi(js_name = "formatRuntime")]
pub fn format_runtime(minutes: Option<f64>) -> napi::Result<String> {
    crate::run(move || {
        let out = port::format_runtime(minutes)?;
        Ok(out)
    })
}

/// `formatInr`.
#[napi(js_name = "formatInr")]
pub fn format_inr(amount: Option<f64>) -> napi::Result<String> {
    crate::run(move || {
        let out = port::format_inr(amount)?;
        Ok(out)
    })
}

/// `getMinutesUntil`.
#[napi(js_name = "getMinutesUntil")]
pub fn get_minutes_until(iso_utc: String, now_ms: String) -> napi::Result<f64> {
    crate::run(move || {
        let now_ms = crate::js::from_json(&now_ms)?;
        let out = port::get_minutes_until(iso_utc, now_ms)?;
        Ok(out)
    })
}

/// `getShowTimingStatus`.
#[napi(js_name = "getShowTimingStatus")]
pub fn get_show_timing_status(iso_utc: String, now_ms: String) -> napi::Result<String> {
    crate::run(move || {
        let now_ms = crate::js::from_json(&now_ms)?;
        let out = port::get_show_timing_status(iso_utc, now_ms)?;
        crate::js::to_json(&out)
    })
}

/// `parseRatingScore`.
#[napi(js_name = "parseRatingScore")]
pub fn parse_rating_score(raw: Option<String>) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::parse_rating_score(raw)?;
        Ok(out)
    })
}

/// `dedupeTheatreBadges`.
#[napi(js_name = "dedupeTheatreBadges")]
pub fn dedupe_theatre_badges(formats: Vec<String>, amenities: Vec<String>) -> napi::Result<String> {
    crate::run(move || {
        let out = port::dedupe_theatre_badges(formats, amenities)?;
        crate::js::to_json(&out)
    })
}

/// `isAdvanceBookingMovie`.
#[napi(js_name = "isAdvanceBookingMovie")]
pub fn is_advance_booking_movie(movie: String, today_key: String) -> napi::Result<bool> {
    crate::run(move || {
        let movie = crate::js::from_json(&movie)?;
        let today_key = crate::js::from_json(&today_key)?;
        let out = port::is_advance_booking_movie(movie, today_key)?;
        Ok(out)
    })
}

// ---- the binary wire ------------------------------------------------------------------------

type WireBuffers = (
    napi::bindgen_prelude::Uint8Array,
    napi::bindgen_prelude::Uint8Array,
    napi::bindgen_prelude::Uint32Array,
);

thread_local! {
    static WIRE: std::cell::RefCell<Option<WireBuffers>> = const { std::cell::RefCell::new(None) };
    static PENDING: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
    static SCRATCH: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// Registers the argument, result and argument-length buffers `index.cjs` uses.
#[napi(js_name = "rustAnythingWireInit")]
pub fn rust_anything_wire_init(
    input: napi::bindgen_prelude::Uint8Array,
    output: napi::bindgen_prelude::Uint8Array,
    mut len: napi::bindgen_prelude::Uint32Array,
) {
    WIRE.with(|w| {
        let mut w = w.borrow_mut();
        if let Some((_, _, old)) = w.as_mut() {
            // SAFETY: the call is synchronous; JS does not touch `wLen` until it returns.
            let old = unsafe { old.as_mut() };
            if let Some(owner) = old.get_mut(1) {
                *owner = 0;
            }
        }
        // SAFETY: the call is synchronous; JS does not touch `wLen` until it returns.
        if let Some(owner) = unsafe { len.as_mut() }.get_mut(1) {
            *owner = 1;
        }
        *w = Some((input, output, len));
    });
}

/// Copies a result that did not fit into the (now larger) result buffer.
#[napi(js_name = "rustAnythingWireFlush")]
pub fn rust_anything_wire_flush() -> f64 {
    let bytes = PENDING.with(|p| std::mem::take(&mut *p.borrow_mut()));
    WIRE.with(|w| {
        let mut w = w.borrow_mut();
        let Some((_, output, _)) = w.as_mut() else {
            return -1.0;
        };
        // SAFETY: the call is synchronous; JS does not touch `output` until it returns.
        let out = unsafe { output.as_mut() };
        let n = bytes.len().min(out.len());
        out[..n].copy_from_slice(&bytes[..n]);
        n as f64
    })
}

/// Reads the argument bytes (`wLen[0]` of them), runs `f`, and writes its result; a negative
/// return is the size of a result that did not fit, kept for `rustAnythingWireFlush`.
fn wire_io(
    f: impl FnOnce(&mut wire::Reader, &mut wire::Writer) -> Result<(), String>,
) -> napi::Result<f64> {
    WIRE.with(|cell| {
        let mut guard = cell.borrow_mut();
        let Some((input, output, len)) = guard.as_mut() else {
            return Err(napi::Error::from_reason(
                "rust-anything: the wire buffers are not registered",
            ));
        };
        let len = (len.first().copied().unwrap_or(0) as usize).min(input.len());
        let mut w = wire::Writer(SCRATCH.with(|s| std::mem::take(&mut *s.borrow_mut())));
        w.0.clear();
        let result = run(|| f(&mut wire::Reader::new(&input[..len]), &mut w));
        let keep = |w: wire::Writer| SCRATCH.with(|s| *s.borrow_mut() = w.0);
        match result {
            // A result of another shape than the TS type: JS runs the call through JSON.
            Err(e) if e.reason.starts_with(wire::MISMATCH) => {
                keep(w);
                return Ok(f64::NAN);
            }
            Err(e) => {
                keep(w);
                let mut m = wire::Writer::default();
                m.string16(&e.reason);
                // SAFETY: the call is synchronous; JS does not touch `output` until it returns.
                let out = unsafe { output.as_mut() };
                if m.0.len() > out.len() {
                    return Err(e);
                }
                out[..m.0.len()].copy_from_slice(&m.0);
                return Ok(f64::INFINITY);
            }
            Ok(()) => {}
        }
        // SAFETY: the call is synchronous; JS does not touch `output` until it returns.
        let out = unsafe { output.as_mut() };
        let n = w.0.len();
        if n > out.len() {
            PENDING.with(|p| *p.borrow_mut() = w.0);
            return Ok(-(n as f64));
        }
        out[..n].copy_from_slice(&w.0);
        keep(w);
        Ok(n as f64)
    })
}

/// `getShowDateKeyIST` over the binary wire.
#[napi(js_name = "getShowDateKeyISTWire")]
pub fn get_show_date_key_ist_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let iso_utc: String = r.string16()?;
        let out = &port::get_show_date_key_ist(iso_utc)?;
        w.string16(out);
        Ok(())
    })
}

/// `getTodayKeyIST` over the binary wire.
#[napi(js_name = "getTodayKeyISTWire")]
pub fn get_today_key_ist_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let now_ms: Option<serde_json::Value> = wire::read_dyn_opt(r)?;
        let out = &port::get_today_key_ist(now_ms)?;
        w.string16(out);
        Ok(())
    })
}

/// `getTomorrowKeyIST` over the binary wire.
#[napi(js_name = "getTomorrowKeyISTWire")]
pub fn get_tomorrow_key_ist_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let now_ms: Option<serde_json::Value> = wire::read_dyn_opt(r)?;
        let out = &port::get_tomorrow_key_ist(now_ms)?;
        w.string16(out);
        Ok(())
    })
}

/// `getTodayEndISTIso` over the binary wire.
#[napi(js_name = "getTodayEndISTIsoWire")]
pub fn get_today_end_ist_iso_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let now_ms: Option<serde_json::Value> = wire::read_dyn_opt(r)?;
        let out = &port::get_today_end_ist_iso(now_ms)?;
        w.string16(out);
        Ok(())
    })
}

static S_GET_DATE_BOX_LABEL_IST_OUT: wire::Schema = wire::Schema::Obj(&[
    ("relative", wire::Schema::OptJs(&wire::Schema::Str16)),
    ("weekday", wire::Schema::Str16),
    ("dayMonth", wire::Schema::Str16),
]);

/// `getDateBoxLabelIST` over the binary wire.
#[napi(js_name = "getDateBoxLabelISTWire")]
pub fn get_date_box_label_ist_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let date_key: String = r.string16()?;
        let now_ms: Option<serde_json::Value> = wire::read_dyn_opt(r)?;
        let out = &port::get_date_box_label_ist(date_key, now_ms)?;
        wire::write_value(w, out, &S_GET_DATE_BOX_LABEL_IST_OUT)?;
        Ok(())
    })
}

/// `formatShowTimeIST` over the binary wire.
#[napi(js_name = "formatShowTimeISTWire")]
pub fn format_show_time_ist_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let iso_utc: String = r.string16()?;
        let out = &port::format_show_time_ist(iso_utc)?;
        w.string16(out);
        Ok(())
    })
}

/// `formatShowDateIST` over the binary wire.
#[napi(js_name = "formatShowDateISTWire")]
pub fn format_show_date_ist_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let iso_utc: String = r.string16()?;
        let out = &port::format_show_date_ist(iso_utc)?;
        w.string16(out);
        Ok(())
    })
}

/// `formatReleaseDate` over the binary wire.
#[napi(js_name = "formatReleaseDateWire")]
pub fn format_release_date_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let date_str: Option<String> = r.opt_js(|r| r.string16())?;
        let out = &port::format_release_date(date_str)?;
        w.string16(out);
        Ok(())
    })
}

/// `formatShortReleaseDate` over the binary wire.
#[napi(js_name = "formatShortReleaseDateWire")]
pub fn format_short_release_date_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let date_str: Option<String> = r.opt_js(|r| r.string16())?;
        let out = &port::format_short_release_date(date_str)?;
        w.string16(out);
        Ok(())
    })
}

/// `cleanTheatreName` over the binary wire.
#[napi(js_name = "cleanTheatreNameWire")]
pub fn clean_theatre_name_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let name: Option<String> = r.opt_js(|r| r.string16())?;
        let out = &port::clean_theatre_name(name)?;
        w.string16(out);
        Ok(())
    })
}

/// `formatRuntime` over the binary wire.
#[napi(js_name = "formatRuntimeWire")]
pub fn format_runtime_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let minutes: Option<f64> = r.opt_js(|r| r.f64())?;
        let out = &port::format_runtime(minutes)?;
        w.string16(out);
        Ok(())
    })
}

/// `formatInr` over the binary wire.
#[napi(js_name = "formatInrWire")]
pub fn format_inr_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let amount: Option<f64> = r.opt_js(|r| r.f64())?;
        let out = &port::format_inr(amount)?;
        w.string16(out);
        Ok(())
    })
}

/// `getMinutesUntil` over the binary wire.
#[napi(js_name = "getMinutesUntilWire")]
pub fn get_minutes_until_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let iso_utc: String = r.string16()?;
        let now_ms: Option<serde_json::Value> = wire::read_dyn_opt(r)?;
        let out = &port::get_minutes_until(iso_utc, now_ms)?;
        w.f64(*out);
        Ok(())
    })
}

static S_GET_SHOW_TIMING_STATUS_OUT: wire::Schema = wire::Schema::Obj(&[
    ("label", wire::Schema::Str16),
    ("kind", wire::Schema::Str16),
    ("ariaLabel", wire::Schema::Str16),
]);

/// `getShowTimingStatus` over the binary wire.
#[napi(js_name = "getShowTimingStatusWire")]
pub fn get_show_timing_status_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let iso_utc: String = r.string16()?;
        let now_ms: Option<serde_json::Value> = wire::read_dyn_opt(r)?;
        let out = &port::get_show_timing_status(iso_utc, now_ms)?;
        wire::write_value(w, out, &S_GET_SHOW_TIMING_STATUS_OUT)?;
        Ok(())
    })
}

/// `parseRatingScore` over the binary wire.
#[napi(js_name = "parseRatingScoreWire")]
pub fn parse_rating_score_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let raw: Option<String> = r.opt_js(|r| r.string16())?;
        let out = &port::parse_rating_score(raw)?;
        w.f64(*out);
        Ok(())
    })
}

static S_DEDUPE_THEATRE_BADGES_OUT: wire::Schema = wire::Schema::Obj(&[
    ("formats", wire::Schema::List(&wire::Schema::Str16)),
    ("amenities", wire::Schema::List(&wire::Schema::Str16)),
]);

/// `dedupeTheatreBadges` over the binary wire.
#[napi(js_name = "dedupeTheatreBadgesWire")]
pub fn dedupe_theatre_badges_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let formats: Vec<String> = r.list(|r| r.string16())?;
        let amenities: Vec<String> = r.list(|r| r.string16())?;
        let out = &port::dedupe_theatre_badges(formats, amenities)?;
        wire::write_value(w, out, &S_DEDUPE_THEATRE_BADGES_OUT)?;
        Ok(())
    })
}

static S_IS_ADVANCE_BOOKING_MOVIE_0: wire::Schema = wire::Schema::Dyn;

/// `isAdvanceBookingMovie` over the binary wire.
#[napi(js_name = "isAdvanceBookingMovieWire")]
pub fn is_advance_booking_movie_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let movie: serde_json::Value = wire::read_value(r, &S_IS_ADVANCE_BOOKING_MOVIE_0)?;
        let today_key: Option<serde_json::Value> = wire::read_dyn_opt(r)?;
        let out = &port::is_advance_booking_movie(movie, today_key)?;
        w.bool(*out);
        Ok(())
    })
}
