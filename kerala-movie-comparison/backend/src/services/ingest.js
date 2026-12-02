import crypto from 'node:crypto';
import { ensureMovie, ensureTheatre, getOrCreateCity } from './matching.js';
import { resolveGeography } from '../models/geography.js';
import { getSettings } from './settings.js';

/** Stable hash of a normalized snapshot, used to reject duplicate ingestion. */
export function hashSnapshot(shows) {
  const canonical = shows
    .map((show) =>
      [
        show.platform,
        show.movieName.toLowerCase(),
        show.theatreName.toLowerCase(),
        show.city.toLowerCase(),
        show.showDate,
        show.showTime,
        show.language || '',
        show.format || '',
        show.price ?? '',
      ].join('|'),
    )
    .sort()
    .join('\n');
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

/**
 * Transactional ingestion of one platform snapshot.
 *
 * - Cities, movies, theatres and aliases are created on demand.
 * - Showtimes are upserted on the platform natural key (no duplicate rows).
 * - Price observations are appended to price_history (never overwritten).
 * - Historical rows are never deleted; a missing show simply is not refreshed.
 *
 * Returns counters plus row-level errors; the caller decides the run status.
 */
export function ingestShows(database, { platformId, shows, runId = null }) {
  const settings = getSettings(database);
  const now = new Date().toISOString();

  const cityCache = new Map();
  const theatreCache = new Map();
  const movieCache = new Map();
  const seenInSnapshot = new Set();
  const errors = [];
  const counters = { inserted: 0, updated: 0, skipped: 0, failed: 0, observed: 0 };

  const findShowtime = database.prepare(
    `SELECT id, price, booking_url, seat_availability FROM showtimes
     WHERE platform_id = ? AND theatre_id = ? AND movie_id = ? AND show_date = ? AND show_time = ?
       AND IFNULL(language, '') = IFNULL(?, '') AND IFNULL(format, '') = IFNULL(?, '')`,
  );

  const insertShowtime = database.prepare(
    `INSERT INTO showtimes
      (platform_id, movie_id, theatre_id, city_id, district_id, show_date, show_time,
       language, format, price, seat_availability, booking_url, external_show_id,
       first_seen_at, last_seen_at, last_run_id)
     VALUES (@platform_id, @movie_id, @theatre_id, @city_id, @district_id, @show_date, @show_time,
       @language, @format, @price, @seat_availability, @booking_url, @external_show_id,
       @first_seen_at, @last_seen_at, @last_run_id)`,
  );

  const updateShowtime = database.prepare(
    `UPDATE showtimes SET price = @price, booking_url = @booking_url,
       seat_availability = @seat_availability, last_seen_at = @last_seen_at, last_run_id = @last_run_id
     WHERE id = @id`,
  );

  const insertPrice = database.prepare(
    `INSERT INTO price_history (showtime_id, run_id, price, observed_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(showtime_id, run_id) DO NOTHING`,
  );

  const lastPrice = database.prepare(
    'SELECT price FROM price_history WHERE showtime_id = ? ORDER BY observed_at DESC, id DESC LIMIT 1',
  );

  const work = database.transaction(() => {
    for (const show of shows) {
      const naturalKey = [
        show.movieName.toLowerCase(),
        show.theatreName.toLowerCase(),
        show.city.toLowerCase(),
        show.showDate,
        show.showTime,
        show.language || '',
        show.format || '',
      ].join('|');

      if (seenInSnapshot.has(naturalKey)) {
        counters.skipped += 1;
        continue;
      }
      seenInSnapshot.add(naturalKey);

      try {
        const geo = resolveGeography(show);
        if (!geo) {
          throw new Error(`Unknown Kerala location: city="${show.city}" district="${show.district}"`);
        }

        const cityKey = `${geo.city}|${geo.district}`;
        let cityId = cityCache.get(cityKey);
        if (!cityId) {
          cityId = getOrCreateCity(database, { city: geo.city, district: geo.district });
          cityCache.set(cityKey, cityId);
        }
        const districtId = database.prepare('SELECT district_id FROM cities WHERE id = ?').get(cityId).district_id;
        const cityName = database.prepare('SELECT name FROM cities WHERE id = ?').get(cityId).name;

        const theatreKey = `${show.theatreName}|${cityName}|${show.theatreExternalId || ''}`;
        let theatreId = theatreCache.get(theatreKey);
        if (!theatreId) {
          theatreId = ensureTheatre(
            database,
            platformId,
            {
              name: show.theatreName,
              cityId,
              districtId,
              externalId: show.theatreExternalId,
            },
            settings,
          );
          theatreCache.set(theatreKey, theatreId);
        }

        const movieKey = `${show.movieName}|${show.language || ''}|${show.movieExternalId || ''}`;
        let movieId = movieCache.get(movieKey);
        if (!movieId) {
          movieId = ensureMovie(
            database,
            platformId,
            { name: show.movieName, language: show.language, externalId: show.movieExternalId },
            settings,
          );
          movieCache.set(movieKey, movieId);
        }

        const existing = findShowtime.get(
          platformId,
          theatreId,
          movieId,
          show.showDate,
          show.showTime,
          show.language,
          show.format,
        );

        let showtimeId;
        if (!existing) {
          const result = insertShowtime.run({
            platform_id: platformId,
            movie_id: movieId,
            theatre_id: theatreId,
            city_id: cityId,
            district_id: districtId,
            show_date: show.showDate,
            show_time: show.showTime,
            language: show.language,
            format: show.format,
            price: show.price,
            seat_availability: show.seatAvailability,
            booking_url: show.bookingUrl,
            external_show_id: show.externalShowId,
            first_seen_at: now,
            last_seen_at: now,
            last_run_id: runId,
          });
          showtimeId = Number(result.lastInsertRowid);
          counters.inserted += 1;
        } else {
          showtimeId = existing.id;
          const changed =
            (existing.price ?? null) !== (show.price ?? null) ||
            (existing.booking_url ?? null) !== (show.bookingUrl ?? null) ||
            (existing.seat_availability ?? null) !== (show.seatAvailability ?? null);

          updateShowtime.run({
            id: showtimeId,
            price: show.price,
            booking_url: show.bookingUrl,
            seat_availability: show.seatAvailability,
            last_seen_at: now,
            last_run_id: runId,
          });

          if (changed) counters.updated += 1;
          else counters.skipped += 1;
        }

        if (show.price !== null && show.price !== undefined) {
          const previous = lastPrice.get(showtimeId);
          if (!previous || previous.price !== show.price) {
            insertPrice.run(showtimeId, runId, show.price, now);
            counters.observed += 1;
          }
        }
      } catch (error) {
        counters.failed += 1;
        errors.push({
          stage: 'ingest',
          message: `${show.movieName} @ ${show.theatreName} (${show.showTime}): ${error.message}`,
          detail: JSON.stringify(show).slice(0, 900),
        });
      }
    }
  });

  work();
  return { ...counters, errors };
}
