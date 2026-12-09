import crypto from 'node:crypto';
import { ensureMovie, ensureTheatre, getOrCreateCity } from './matching.js';
import { resolveGeography } from '../models/geography.js';
import { getSettings } from './settings.js';

/** Stable hash of a normalized snapshot, used to detect identical snapshots. */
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
 * - Cities, movies, theatres and aliases are created/updated on demand.
 * - Showtimes are upserted on the platform natural key (no duplicate rows).
 * - Price observations are appended to price_history (never overwritten).
 * - When `markStaleMissing` is enabled, unseen shows (excluding hubs that failed
 *   in this run) are marked `status = 'stale'` rather than hard-deleted.
 */
export function ingestShows(
  database,
  {
    platformId,
    shows,
    theatres = [],
    failedHubSlugs = [],
    runId = null,
    markStaleMissing = false,
  },
) {
  const settings = getSettings(database);
  const now = new Date().toISOString();

  const cityCache = new Map();
  const theatreCache = new Map();
  const movieCache = new Map();
  const seenInSnapshot = new Set();
  const errors = [];
  const counters = { inserted: 0, updated: 0, skipped: 0, failed: 0, observed: 0, markedStale: 0 };

  const findShowtime = database.prepare(
    `SELECT id, price, booking_url, seat_availability, format_raw, format_slug, screen, status FROM showtimes
     WHERE platform_id = ? AND theatre_id = ? AND movie_id = ? AND show_date = ? AND show_time = ?
       AND IFNULL(language, '') = IFNULL(?, '') AND IFNULL(format, '') = IFNULL(?, '')`,
  );

  const insertShowtime = database.prepare(
    `INSERT INTO showtimes
      (platform_id, movie_id, theatre_id, city_id, district_id, show_date, show_time,
       language, format, format_raw, format_slug, screen, price, currency, seat_availability,
       booking_url, external_show_id, provider, source_type, source_updated_at, external_movie_id, external_theatre_id,
       status, fetched_at, first_seen_at, last_seen_at, last_run_id)
     VALUES (@platform_id, @movie_id, @theatre_id, @city_id, @district_id, @show_date, @show_time,
       @language, @format, @format_raw, @format_slug, @screen, @price, @currency, @seat_availability,
       @booking_url, @external_show_id, @provider, @source_type, @source_updated_at, @external_movie_id, @external_theatre_id,
       'active', @fetched_at, @first_seen_at, @last_seen_at, @last_run_id)`,
  );

  const updateShowtime = database.prepare(
    `UPDATE showtimes SET
       price = @price,
       currency = @currency,
       booking_url = @booking_url,
       seat_availability = @seat_availability,
       format_raw = COALESCE(@format_raw, format_raw),
       format_slug = COALESCE(@format_slug, format_slug),
       screen = COALESCE(@screen, screen),
       provider = COALESCE(@provider, provider),
       source_type = COALESCE(@source_type, source_type),
       source_updated_at = COALESCE(@source_updated_at, source_updated_at),
       external_movie_id = COALESCE(@external_movie_id, external_movie_id),
       external_theatre_id = COALESCE(@external_theatre_id, external_theatre_id),
       status = 'active',
       fetched_at = @fetched_at,
       last_seen_at = @last_seen_at,
       last_run_id = @last_run_id
     WHERE id = @id`,
  );

  const insertPrice = database.prepare(
    `INSERT INTO price_history (showtime_id, run_id, price, observed_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(showtime_id, run_id) DO NOTHING`,
  );

  const lastPrice = database.prepare(
    'SELECT price FROM price_history WHERE showtime_id = ? ORDER BY observed_at DESC, id DESC LIMIT 1',
  );

  const resolveCityIds = (loc) => {
    const geo = resolveGeography(loc);
    if (!geo) {
      throw new Error(`Unknown Kerala location: city="${loc.city}" district="${loc.district}"`);
    }
    const cityKey = `${geo.city}|${geo.district}`;
    let cached = cityCache.get(cityKey);
    if (!cached) {
      const cityId = getOrCreateCity(database, { city: geo.city, district: geo.district });
      const row = database.prepare('SELECT district_id, name FROM cities WHERE id = ?').get(cityId);
      cached = { cityId, districtId: row.district_id, cityName: row.name, geo };
      cityCache.set(cityKey, cached);
    }
    return cached;
  };

  const work = database.transaction(() => {
    // Upsert metadata-only theatres first so theatres with 0 active sessions
    // on a given snapshot remain tracked with source_url, pin, coords, and last_seen.
    for (const theatreMeta of theatres) {
      if (!theatreMeta?.name || !theatreMeta?.sourceUrl) continue;
      try {
        const { cityId, districtId, cityName } = resolveCityIds({
          city: theatreMeta.city || theatreMeta.district || theatreMeta.sourceHub || 'Kerala',
          district: theatreMeta.district,
          state: theatreMeta.state || 'Kerala',
          sourceHub: theatreMeta.sourceHub,
        });
        const theatreKey = `${theatreMeta.name}|${cityName}|${theatreMeta.externalId || ''}`;
        if (!theatreCache.has(theatreKey)) {
          const id = ensureTheatre(
            database,
            platformId,
            {
              name: theatreMeta.name,
              cityId,
              districtId,
              externalId: theatreMeta.externalId,
              metadata: theatreMeta,
            },
            settings,
          );
          theatreCache.set(theatreKey, id);
        }
      } catch (error) {
        errors.push({
          stage: 'ingest_theatre',
          message: `Theatre ${theatreMeta.name}: ${error.message}`,
          detail: JSON.stringify(theatreMeta).slice(0, 800),
        });
      }
    }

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
        const { cityId, districtId, cityName } = resolveCityIds(show);

        const theatreKey = `${show.theatreName}|${cityName}|${show.theatreExternalId || ''}`;
        let theatreId = theatreCache.get(theatreKey);
        if (!theatreId) {
          const fallbackMeta = show.theatreMeta || (show.sourceUrl ? {
            address: null,
            pin: null,
            lat: null,
            lng: null,
            districtConfidence: show.districtConfidence || null,
            sourceHub: show.sourceHub || null,
            sourceHubs: show.sourceHub ? [show.sourceHub] : [],
            sourceUrl: show.sourceUrl,
            lastSeen: show.fetchedAt || now,
          } : null);
          theatreId = ensureTheatre(
            database,
            platformId,
            {
              name: show.theatreName,
              cityId,
              districtId,
              externalId: show.theatreExternalId,
              metadata: fallbackMeta,
            },
            settings,
          );
          theatreCache.set(theatreKey, theatreId);
        }

        const movieKey = `${show.movieName}|${show.language || ''}|${show.releaseYear || ''}|${show.movieExternalId || ''}`;
        let movieId = movieCache.get(movieKey);
        if (!movieId) {
          movieId = ensureMovie(
            database,
            platformId,
            {
              name: show.movieName,
              rawTitle: show.rawTitle || null,
              language: show.language,
              releaseYear: show.releaseYear || null,
              externalId: show.movieExternalId,
              lastSeen: show.fetchedAt || now,
            },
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

        const fetchedAt = show.fetchedAt || now;
        const providerCode = show.provider || (show.platform === 'bms' ? 'bookmyshow' : show.platform || null);
        const sourceType = show.sourceType || null;
        const sourceUpdatedAt = show.sourceUpdatedAt || fetchedAt;
        const externalMovieId = show.movieExternalId || null;
        const externalTheatreId = show.theatreExternalId || null;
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
            format_raw: show.formatRaw ?? show.format ?? null,
            format_slug: show.formatSlug ?? null,
            screen: show.screen ?? null,
            price: show.price,
            currency: show.currency || 'INR',
            seat_availability: show.seatAvailability,
            booking_url: show.bookingUrl,
            external_show_id: show.externalShowId,
            provider: providerCode,
            source_type: sourceType,
            source_updated_at: sourceUpdatedAt,
            external_movie_id: externalMovieId,
            external_theatre_id: externalTheatreId,
            fetched_at: fetchedAt,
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
            (existing.seat_availability ?? null) !== (show.seatAvailability ?? null) ||
            existing.status === 'stale';

          updateShowtime.run({
            id: showtimeId,
            price: show.price,
            currency: show.currency || 'INR',
            booking_url: show.bookingUrl,
            seat_availability: show.seatAvailability,
            format_raw: show.formatRaw ?? null,
            format_slug: show.formatSlug ?? null,
            screen: show.screen ?? null,
            provider: providerCode,
            source_type: sourceType,
            source_updated_at: sourceUpdatedAt,
            external_movie_id: externalMovieId,
            external_theatre_id: externalTheatreId,
            fetched_at: fetchedAt,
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

    if (markStaleMissing && runId !== null) {
      const failedSet = new Set((failedHubSlugs || []).map((s) => String(s).toLowerCase()));
      const staleCandidates = database
        .prepare(
          `SELECT s.id, t.source_hub FROM showtimes s
           JOIN theatres t ON t.id = s.theatre_id
           WHERE s.platform_id = ? AND s.status = 'active' AND (s.last_run_id IS NULL OR s.last_run_id != ?)`,
        )
        .all(platformId, runId);

      const markStaleStmt = database.prepare("UPDATE showtimes SET status = 'stale' WHERE id = ?");
      for (const candidate of staleCandidates) {
        if (candidate.source_hub && failedSet.has(String(candidate.source_hub).toLowerCase())) {
          // Keep failed hub's previous data active with its older fetched_at timestamp.
          continue;
        }
        markStaleStmt.run(candidate.id);
        counters.markedStale += 1;
      }
    }
  });

  work();
  return { ...counters, errors };
}
