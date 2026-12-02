import { getDb, platformIdByCode } from '../database/index.js';
import { parseCsv, pickField } from '../lib/csv.js';
import { normalizeTime } from '../lib/normalize.js';
import { resolveGeography } from '../models/geography.js';
import { buildShows } from '../models/show.js';
import { ingestShows } from './ingest.js';
import { feedItemSchema } from '../../../shared/schemas/index.js';

/**
 * Manual import for data an operator is entitled to see but which cannot be
 * collected automatically (BookMyShow blocks automated clients).
 *
 * The operator copies rows from a normal browsing session into CSV or JSON.
 * This module normalizes them, validates every row, and ingests them through
 * the same pipeline as a collected snapshot, so price history and comparison
 * work identically. Rows are never guessed: an unusable row is reported, not
 * repaired with invented values.
 */

const COLUMN_ALIASES = {
  movie: ['movie', 'moviename', 'title'],
  movieId: ['movieid', 'moviecode'],
  theatre: ['theatre', 'theatrename', 'cinema', 'cinemaname', 'venue'],
  theatreId: ['theatreid', 'cinemaid'],
  city: ['city', 'town', 'locality'],
  district: ['district'],
  language: ['language', 'lang'],
  format: ['format', 'screenformat'],
  date: ['date', 'showdate'],
  time: ['time', 'showtime'],
  price: ['price', 'ticketprice', 'amount'],
  availability: ['availability', 'seatavailability', 'seats', 'status'],
  bookingUrl: ['url', 'bookingurl', 'sourceurl', 'link'],
};

export const IMPORT_COLUMNS = [
  'movie',
  'language',
  'theatre',
  'city',
  'district',
  'date',
  'time',
  'price',
  'format',
  'availability',
  'url',
];

/** Accepts YYYY-MM-DD, DD/MM/YYYY and DD-MM-YYYY (Kerala usage). */
export function normalizeDate(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const local = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  if (local) {
    const [, day, month, year] = local;
    const candidate = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    if (Number(day) >= 1 && Number(day) <= 31 && Number(month) >= 1 && Number(month) <= 12) return candidate;
  }
  return null;
}

/** "₹210", "Rs. 210", "210.00" -> 210. Empty stays null. */
export function normalizePrice(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const parsed = Number.parseFloat(String(value).replace(/[₹,\s]/g, '').replace(/^rs\.?/i, ''));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function normalizeRow(row) {
  const get = (key) => pickField(row, COLUMN_ALIASES[key]);
  return {
    movie: get('movie'),
    movieId: get('movieId') || undefined,
    theatre: get('theatre'),
    theatreId: get('theatreId') || undefined,
    city: get('city'),
    district: get('district'),
    language: get('language') || undefined,
    format: get('format') || undefined,
    date: get('date'),
    time: get('time'),
    price: get('price'),
    availability: get('availability') || undefined,
    bookingUrl: get('bookingUrl') || undefined,
  };
}

function rowsFromJson(payload) {
  const rows = Array.isArray(payload) ? payload : payload?.items;
  if (!Array.isArray(rows)) {
    throw Object.assign(new Error('JSON must be an array of rows, or an object with an "items" array.'), { status: 400 });
  }
  const flat = [];
  for (const row of rows) {
    if (row && Array.isArray(row.showtimes) && row.showtimes.length) {
      for (const slot of row.showtimes) {
        flat.push({
          movie: row.movie ?? row.movieName ?? row.title,
          movieId: row.movieId,
          theatre: row.theatre ?? row.cinema ?? row.venue,
          theatreId: row.theatreId,
          city: row.city,
          district: row.district,
          language: row.language ?? row.lang,
          format: slot.format ?? row.format,
          date: row.date ?? slot.date,
          time: slot.time,
          price: slot.price,
          availability: slot.availability,
          bookingUrl: slot.bookingUrl ?? slot.url,
        });
      }
    } else {
      flat.push(row || {});
    }
  }
  return flat;
}

/**
 * Parses CSV/JSON text into validated feed items plus per-row errors.
 * @returns {{items: object[], shows: object[], errors: object[], rowCount: number}}
 */
export function parseImportContent({ format = 'csv', content = '' } = {}) {
  const kind = String(format).toLowerCase();
  let rawRows;
  try {
    if (kind === 'json') {
      rawRows = rowsFromJson(JSON.parse(content));
    } else if (kind === 'csv') {
      rawRows = parseCsv(content).rows;
    } else {
      throw Object.assign(new Error('format must be csv or json'), { status: 400 });
    }
  } catch (error) {
    if (error.status) throw error;
    throw Object.assign(new Error(`Could not read the ${kind.toUpperCase()} input: ${error.message}`), { status: 400 });
  }

  if (!rawRows.length) {
    throw Object.assign(new Error('The input contains no rows.'), { status: 400 });
  }
  if (rawRows.length > 5000) {
    throw Object.assign(new Error('The input has more than 5000 rows; split it into smaller imports.'), { status: 400 });
  }

  const errors = [];
  const groups = new Map();

  rawRows.forEach((raw, index) => {
    const row = normalizeRow(raw);
    const rowNumber = index + 1;
    const label = `Row ${rowNumber}`;

    if (!row.movie) return errors.push({ row: rowNumber, message: `${label}: missing movie name` });
    if (!row.theatre) return errors.push({ row: rowNumber, message: `${label}: missing theatre name` });
    if (!row.city) return errors.push({ row: rowNumber, message: `${label}: missing city` });

    const geo = resolveGeography({ city: row.city, district: row.district });
    if (!geo) {
      return errors.push({ row: rowNumber, message: `${label}: "${row.city}" is not a mapped Kerala city` });
    }

    const date = normalizeDate(row.date);
    if (!date) return errors.push({ row: rowNumber, message: `${label}: date "${row.date || ''}" is not a valid date` });

    const time = normalizeTime(row.time);
    if (!time) return errors.push({ row: rowNumber, message: `${label}: time "${row.time || ''}" is not a valid time` });

    const key = [row.movie, row.theatre, geo.city, date, row.language || '', row.format || ''].join('|');
    if (!groups.has(key)) {
      groups.set(key, {
        movie: row.movie,
        movieId: row.movieId,
        theatre: row.theatre,
        theatreId: row.theatreId,
        city: geo.city,
        district: geo.district,
        language: row.language,
        format: row.format,
        date,
        showtimes: [],
      });
    }

    groups.get(key).showtimes.push({
      time,
      price: normalizePrice(row.price),
      availability: row.availability,
      bookingUrl: row.bookingUrl,
    });
  });

  const items = [];
  for (const item of groups.values()) {
    const parsed = feedItemSchema.safeParse(item);
    if (!parsed.success) {
      errors.push({ row: null, message: `${item.movie} @ ${item.theatre} (${item.date}): ${parsed.error.issues[0]?.message}` });
      continue;
    }
    items.push(parsed.data);
  }

  return { items, errors, rowCount: rawRows.length };
}

/** Builds normalized shows (validated against Kerala geography and formats). */
export function buildImportShows({ platform, items = [] }) {
  const shows = [];
  const errors = [];
  for (const item of items) {
    try {
      shows.push(...buildShows({ platform, item }));
    } catch (error) {
      errors.push({ row: null, message: `${item.movie} @ ${item.theatre}: ${error.message}` });
    }
  }
  return { shows, errors };
}

/**
 * Commits an import as a collection run so it appears in the history with its
 * provenance, then ingests through the regular pipeline.
 */
export function runManualImport({ platform, format, content, note = null, database = getDb() } = {}) {
  if (!['bms', 'district'].includes(platform)) {
    throw Object.assign(new Error('platform must be bms or district'), { status: 400 });
  }

  const parsed = parseImportContent({ format, content });
  const built = buildImportShows({ platform, items: parsed.items });
  const showErrors = [...parsed.errors, ...built.errors];

  if (!built.shows.length) {
    throw Object.assign(new Error(`No usable rows in the import. ${showErrors.slice(0, 3).map((entry) => entry.message).join('; ')}`), {
      status: 400,
    });
  }

  const platformId = platformIdByCode(platform, database);
  const startedAt = new Date().toISOString();
  const runId = Number(
    database
      .prepare('INSERT INTO collection_runs (platform_id, trigger, status, data_mode, started_at, note) VALUES (?, ?, ?, ?, ?, ?)')
      .run(platformId, 'manual', 'running', 'live', startedAt, note || `Manual ${String(format).toUpperCase()} import`)
      .lastInsertRowid,
  );

  try {
    const counts = ingestShows(database, { platformId, shows: built.shows, runId });
    for (const entry of [...showErrors, ...counts.errors].slice(0, 50)) {
      database
        .prepare('INSERT INTO collection_errors (run_id, platform_id, stage, message, detail) VALUES (?, ?, ?, ?, ?)')
        .run(runId, platformId, 'ingest', String(entry.message).slice(0, 1000), (entry.detail || '').slice(0, 4000));
    }

    const failedEverything = counts.failed > 0 && counts.inserted + counts.updated + counts.skipped === 0;
    const status = failedEverything ? 'failed' : showErrors.length || counts.failed ? 'partial' : 'success';

    database
      .prepare(
        `UPDATE collection_runs SET status = ?, finished_at = ?, duration_ms = ?, records_fetched = ?,
           records_inserted = ?, records_updated = ?, records_skipped = ?, records_failed = ?, error_summary = ?
         WHERE id = ?`,
      )
      .run(
        status,
        new Date().toISOString(),
        Date.now() - Date.parse(startedAt),
        built.shows.length,
        counts.inserted,
        counts.updated,
        counts.skipped,
        counts.failed + showErrors.length,
        status === 'success' ? null : `${showErrors.length + counts.failed} row(s) rejected during import.`,
        runId,
      );

    return {
      runId,
      platform,
      status,
      rows: parsed.rowCount,
      shows: built.shows.length,
      inserted: counts.inserted,
      updated: counts.updated,
      skipped: counts.skipped,
      failed: counts.failed,
      priceObservations: counts.observed,
      errors: showErrors.slice(0, 50),
    };
  } catch (error) {
    database
      .prepare("UPDATE collection_runs SET status = 'failed', finished_at = ?, error_summary = ? WHERE id = ?")
      .run(new Date().toISOString(), String(error.message).slice(0, 1000), runId);
    throw error;
  }
}
