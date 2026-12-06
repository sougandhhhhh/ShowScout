import { normalizeName, roundConfidence, similarity } from '../lib/normalize.js';
import { getSettings } from './settings.js';

/**
 * Theatre and movie matching engine.
 *
 * Rules:
 *  - External ids are authoritative within a platform.
 *  - Identical normalized names merge automatically.
 *  - Fuzzy matches merge ONLY at or above the configured auto-merge threshold.
 *  - Anything uncertain creates a separate canonical record plus an unconfirmed
 *    alias suggestion, which a human confirms in the alias management UI.
 *  - Theatres only match inside the same city; movies only within the same
 *    language (and year when both are known).
 */

function mergeJsonArray(existingJson, additions = []) {
  let current = [];
  try {
    current = JSON.parse(existingJson || '[]');
    if (!Array.isArray(current)) current = [];
  } catch {
    current = [];
  }
  const set = new Set(current.filter(Boolean));
  for (const item of additions) {
    if (item !== null && item !== undefined && String(item).trim()) {
      set.add(typeof item === 'string' ? item.trim() : item);
    }
  }
  return JSON.stringify([...set]);
}

function getOrCreateCity(database, { city, district }) {
  if (String(district || '').toLowerCase() === 'unassigned') {
    database
      .prepare("INSERT INTO districts (name, slug, state) VALUES ('unassigned', 'unassigned', 'Kerala') ON CONFLICT(name) DO NOTHING")
      .run();
  }
  const districtRow = database.prepare('SELECT id FROM districts WHERE name = ?').get(district);
  if (!districtRow) throw new Error(`Unknown district "${district}" - add it to the Kerala configuration first.`);

  const existing = database
    .prepare('SELECT id FROM cities WHERE name = ? AND district_id = ?')
    .get(city, districtRow.id);
  if (existing) return existing.id;

  const slug = normalizeName(city).replace(/\s+/g, '-') || 'city';
  const inserted = database
    .prepare('INSERT INTO cities (name, slug, district_id) VALUES (?, ?, ?)')
    .run(city, slug, districtRow.id);
  return Number(inserted.lastInsertRowid);
}

function findMovieAlias(database, platformId, { rawName, externalId, language, releaseYear }) {
  if (externalId) {
    const byExternal = database
      .prepare('SELECT * FROM movie_aliases WHERE platform_id = ? AND external_id = ?')
      .get(platformId, externalId);
    if (byExternal) {
      if (!language) return byExternal;
      const movieRow = database.prepare('SELECT language FROM movies WHERE id = ?').get(byExternal.movie_id);
      if (!movieRow?.language || movieRow.language === language) return byExternal;
    }
  }
  const sql = `SELECT ma.* FROM movie_aliases ma
    JOIN movies m ON m.id = ma.movie_id
    WHERE ma.platform_id = ? AND ma.normalized_name = ?
    ${language ? 'AND (m.language IS NULL OR m.language = ?)' : ''}
    ${releaseYear ? 'AND (m.release_year IS NULL OR m.release_year = ?)' : ''}
    ORDER BY m.language IS NULL ASC LIMIT 1`;
  const params = [platformId, normalizeName(rawName)];
  if (language) params.push(language);
  if (releaseYear) params.push(releaseYear);
  return database.prepare(sql).get(...params);
}

function createMovieAlias(database, values) {
  database
    .prepare(
      `INSERT INTO movie_aliases
        (movie_id, platform_id, external_id, raw_name, normalized_name, suggested_movie_id, match_method, confidence, confirmed)
       VALUES (@movie_id, @platform_id, @external_id, @raw_name, @normalized_name, @suggested_movie_id, @match_method, @confidence, @confirmed)
       ON CONFLICT DO NOTHING`,
    )
    .run(values);
}

/** Resolves (or creates) the canonical movie for a platform listing. Never merges across languages. */
export function ensureMovie(
  database,
  platformId,
  { name, rawTitle = null, language, releaseYear = null, externalId, lastSeen = null },
  settings = getSettings(database),
) {
  const rawName = name.trim();
  const normalized = normalizeName(rawName);
  const now = lastSeen || new Date().toISOString();
  const titlesToKeep = [rawName, rawTitle].filter(Boolean);

  const updateMovieMeta = (movieId, existingRow = null) => {
    const row =
      existingRow ||
      database.prepare('SELECT raw_titles_json, release_year, language FROM movies WHERE id = ?').get(movieId);
    if (!row) return;
    const mergedRaw = mergeJsonArray(row.raw_titles_json, titlesToKeep);
    const nextYear = row.release_year || releaseYear || null;
    const nextLang = row.language || language || null;
    database
      .prepare('UPDATE movies SET raw_titles_json = ?, release_year = ?, language = ?, last_seen = ?, updated_at = ? WHERE id = ?')
      .run(mergedRaw, nextYear, nextLang, now, now, movieId);
  };

  const alias = findMovieAlias(database, platformId, { rawName, externalId, language, releaseYear });
  if (alias) {
    if (externalId && !alias.external_id) {
      database.prepare('UPDATE movie_aliases SET external_id = ? WHERE id = ?').run(externalId, alias.id);
    }
    updateMovieMeta(alias.movie_id);
    return alias.movie_id;
  }

  const exact = language
    ? database
        .prepare(
          `SELECT id, language, raw_titles_json, release_year FROM movies
           WHERE normalized_name = ? AND (language = ? OR language IS NULL)
           ${releaseYear ? 'AND (release_year IS NULL OR release_year = ?)' : ''}
           ORDER BY language IS NULL LIMIT 1`,
        )
        .get(...(releaseYear ? [normalized, language, releaseYear] : [normalized, language]))
    : database.prepare('SELECT id, language, raw_titles_json, release_year FROM movies WHERE normalized_name = ? LIMIT 1').get(normalized);

  if (exact) {
    createMovieAlias(database, {
      movie_id: exact.id,
      platform_id: platformId,
      external_id: externalId || null,
      raw_name: rawName,
      normalized_name: normalized,
      suggested_movie_id: null,
      match_method: 'exact_name',
      confidence: 1,
      confirmed: 1,
    });
    updateMovieMeta(exact.id, exact);
    return exact.id;
  }

  // Fuzzy candidates: same language when known, never cross-language, never different release years.
  const candidates = language
    ? database.prepare('SELECT id, name, language, release_year, raw_titles_json FROM movies WHERE language = ? OR language IS NULL').all(language)
    : database.prepare('SELECT id, name, language, release_year, raw_titles_json FROM movies').all();

  let best = null;
  for (const candidate of candidates) {
    if (releaseYear && candidate.release_year && candidate.release_year !== releaseYear) continue;
    const score = similarity(rawName, candidate.name);
    if (!best || score > best.score) best = { ...candidate, score };
  }

  if (best && best.score >= settings.matchingAutoMergeThreshold) {
    const movieId = best.id;
    createMovieAlias(database, {
      movie_id: movieId,
      platform_id: platformId,
      external_id: externalId || null,
      raw_name: rawName,
      normalized_name: normalized,
      suggested_movie_id: null,
      match_method: 'fuzzy',
      confidence: roundConfidence(best.score),
      confirmed: 1,
    });
    updateMovieMeta(movieId, best);
    return movieId;
  }

  const baseKey = `${normalized}|${(language || '').toLowerCase()}`;
  const canonicalKey = releaseYear ? `${baseKey}|${releaseYear}` : baseKey;
  const existingKeyRow = database.prepare('SELECT id, raw_titles_json, release_year, language FROM movies WHERE canonical_key = ?').get(canonicalKey);
  if (existingKeyRow) {
    updateMovieMeta(existingKeyRow.id, existingKeyRow);
    return existingKeyRow.id;
  }

  const insert = database
    .prepare(
      'INSERT INTO movies (name, normalized_name, language, canonical_key, raw_titles_json, release_year, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(rawName, normalized, language || null, canonicalKey, mergeJsonArray('[]', titlesToKeep), releaseYear || null, now);
  const movieId = Number(insert.lastInsertRowid);

  const suggestion =
    best && best.score >= settings.matchingSuggestionThreshold
      ? { id: best.id, score: roundConfidence(best.score) }
      : null;

  createMovieAlias(database, {
    movie_id: movieId,
    platform_id: platformId,
    external_id: externalId || null,
    raw_name: rawName,
    normalized_name: normalized,
    suggested_movie_id: suggestion ? suggestion.id : null,
    match_method: suggestion ? 'fuzzy_suggested' : 'new',
    confidence: suggestion ? suggestion.score : 1,
    confirmed: suggestion ? 0 : 1,
  });

  return movieId;
}

function updateTheatreRecord(database, theatreId, { cityId, districtId, metadata }) {
  if (!metadata) return;
  const existing = database
    .prepare(
      'SELECT address, pin, lat, lng, district_confidence, source_hub, source_hubs_json, source_url, screens_count, screens_json, formats_json, session_dates_json FROM theatres WHERE id = ?',
    )
    .get(theatreId);
  if (!existing) return;

  const now = metadata.lastSeen || new Date().toISOString();
  const nextHubs = mergeJsonArray(existing.source_hubs_json, metadata.sourceHubs || (metadata.sourceHub ? [metadata.sourceHub] : []));
  const nextScreens = metadata.screensList?.length
    ? mergeJsonArray(existing.screens_json, metadata.screensList)
    : existing.screens_json || '[]';
  const nextFormats = metadata.formats?.length
    ? mergeJsonArray('[]', metadata.formats)
    : existing.formats_json || '[]';
  const nextDates = metadata.sessionDates?.length
    ? mergeJsonArray('[]', metadata.sessionDates)
    : existing.session_dates_json || '[]';

  database
    .prepare(
      `UPDATE theatres SET
         city_id = COALESCE(?, city_id),
         district_id = COALESCE(?, district_id),
         address = COALESCE(?, address),
         pin = COALESCE(?, pin),
         lat = COALESCE(?, lat),
         lng = COALESCE(?, lng),
         district_confidence = COALESCE(?, district_confidence),
         source_hub = COALESCE(?, source_hub),
         source_hubs_json = ?,
         source_url = COALESCE(?, source_url),
         screens_count = COALESCE(?, screens_count),
         screens_json = ?,
         formats_json = ?,
         session_dates_json = ?,
         last_seen = ?,
         updated_at = ?
       WHERE id = ?`,
    )
    .run(
      cityId ?? null,
      districtId ?? null,
      metadata.address || null,
      metadata.pin || null,
      Number.isFinite(metadata.lat) ? metadata.lat : null,
      Number.isFinite(metadata.lng) ? metadata.lng : null,
      metadata.districtConfidence || null,
      metadata.sourceHub || null,
      nextHubs,
      metadata.sourceUrl || null,
      metadata.screensCount ?? null,
      nextScreens,
      nextFormats,
      nextDates,
      now,
      now,
      theatreId,
    );
}

export function ensureTheatre(
  database,
  platformId,
  { name, cityId, districtId, externalId, metadata = null },
  settings = getSettings(database),
) {
  const rawName = name.trim();
  const normalized = normalizeName(rawName);

  if (externalId) {
    const byExternal = database
      .prepare('SELECT * FROM theatre_aliases WHERE platform_id = ? AND external_id = ?')
      .get(platformId, externalId);
    if (byExternal) {
      updateTheatreRecord(database, byExternal.theatre_id, { cityId, districtId, metadata });
      return byExternal.theatre_id;
    }
  }
  // Aliases are city-scoped: the same brand name can exist in several cities.
  const byName = database
    .prepare('SELECT * FROM theatre_aliases WHERE platform_id = ? AND normalized_name = ? AND city_id = ?')
    .get(platformId, normalized, cityId);
  if (byName) {
    if (externalId && !byName.external_id) {
      database.prepare('UPDATE theatre_aliases SET external_id = ? WHERE id = ?').run(externalId, byName.id);
    }
    updateTheatreRecord(database, byName.theatre_id, { cityId, districtId, metadata });
    return byName.theatre_id;
  }

  const exact = database
    .prepare('SELECT id FROM theatres WHERE normalized_name = ? AND city_id = ? LIMIT 1')
    .get(normalized, cityId);
  if (exact) {
    database
      .prepare(
        `INSERT INTO theatre_aliases
          (theatre_id, platform_id, external_id, raw_name, normalized_name, city_id, match_method, confidence, confirmed)
         VALUES (?, ?, ?, ?, ?, ?, 'exact_name', 1, 1)
         ON CONFLICT DO NOTHING`,
      )
      .run(exact.id, platformId, externalId || null, rawName, normalized, cityId);
    updateTheatreRecord(database, exact.id, { cityId, districtId, metadata });
    return exact.id;
  }

  const candidates = database
    .prepare('SELECT id, name FROM theatres WHERE city_id = ?')
    .all(cityId);
  let best = null;
  for (const candidate of candidates) {
    const score = similarity(rawName, candidate.name);
    if (!best || score > best.score) best = { ...candidate, score };
  }

  if (best && best.score >= settings.matchingAutoMergeThreshold) {
    database
      .prepare(
        `INSERT INTO theatre_aliases
          (theatre_id, platform_id, external_id, raw_name, normalized_name, city_id, match_method, confidence, confirmed)
         VALUES (?, ?, ?, ?, ?, ?, 'fuzzy', ?, 1)`,
      )
      .run(best.id, platformId, externalId || null, rawName, normalized, cityId, roundConfidence(best.score));
    updateTheatreRecord(database, best.id, { cityId, districtId, metadata });
    return best.id;
  }

  const now = metadata?.lastSeen || new Date().toISOString();
  const insert = database
    .prepare(
      `INSERT INTO theatres
        (name, normalized_name, city_id, district_id, address, pin, lat, lng,
         district_confidence, source_hub, source_hubs_json, source_url,
         screens_count, screens_json, formats_json, session_dates_json, last_seen)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      rawName,
      normalized,
      cityId,
      districtId,
      metadata?.address || null,
      metadata?.pin || null,
      Number.isFinite(metadata?.lat) ? metadata.lat : null,
      Number.isFinite(metadata?.lng) ? metadata.lng : null,
      metadata?.districtConfidence || null,
      metadata?.sourceHub || null,
      JSON.stringify(metadata?.sourceHubs || (metadata?.sourceHub ? [metadata.sourceHub] : [])),
      metadata?.sourceUrl || null,
      metadata?.screensCount ?? null,
      JSON.stringify(metadata?.screensList || []),
      JSON.stringify(metadata?.formats || []),
      JSON.stringify(metadata?.sessionDates || []),
      now,
    );
  const theatreId = Number(insert.lastInsertRowid);

  const suggestion =
    best && best.score >= settings.matchingSuggestionThreshold
      ? { id: best.id, score: roundConfidence(best.score) }
      : null;

  database
    .prepare(
      `INSERT INTO theatre_aliases
        (theatre_id, platform_id, external_id, raw_name, normalized_name, city_id,
         suggested_theatre_id, match_method, confidence, confirmed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      theatreId,
      platformId,
      externalId || null,
      rawName,
      normalized,
      cityId,
      suggestion ? suggestion.id : null,
      suggestion ? 'fuzzy_suggested' : 'new',
      suggestion ? suggestion.score : 1,
      suggestion ? 0 : 1,
    );

  return theatreId;
}

export { getOrCreateCity };
