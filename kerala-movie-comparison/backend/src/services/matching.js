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
 *    language (an unspecified language never overrides a known one).
 */

function getOrCreateCity(database, { city, district }) {
  const districtRow = database.prepare('SELECT id FROM districts WHERE name = ?').get(district);
  if (!districtRow) throw new Error(`Unknown district "${district}" - add it to the Kerala configuration first.`);

  const existing = database
    .prepare('SELECT id FROM cities WHERE name = ? AND district_id = ?')
    .get(city, districtRow.id);
  if (existing) return existing.id;

  const slug = normalizeName(city).replace(/\s+/g, '-');
  const inserted = database
    .prepare('INSERT INTO cities (name, slug, district_id) VALUES (?, ?, ?)')
    .run(city, slug, districtRow.id);
  return Number(inserted.lastInsertRowid);
}

function findMovieAlias(database, platformId, { rawName, externalId, language }) {
  if (externalId) {
    const byExternal = database
      .prepare('SELECT * FROM movie_aliases WHERE platform_id = ? AND external_id = ?')
      .get(platformId, externalId);
    if (byExternal) return byExternal;
  }
  // The alias only applies when its canonical movie matches the declared
  // language - a same-title movie in another language is a different record.
  const sql = `SELECT ma.* FROM movie_aliases ma
    JOIN movies m ON m.id = ma.movie_id
    WHERE ma.platform_id = ? AND ma.normalized_name = ?
    ${language ? 'AND (m.language IS NULL OR m.language = ?)' : ''}
    ORDER BY m.language IS NULL ASC LIMIT 1`;
  const params = language ? [platformId, normalizeName(rawName), language] : [platformId, normalizeName(rawName)];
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

/** Resolves (or creates) the canonical movie for a platform listing. */
export function ensureMovie(database, platformId, { name, language, externalId }, settings = getSettings(database)) {
  const rawName = name.trim();
  const normalized = normalizeName(rawName);
  const alias = findMovieAlias(database, platformId, { rawName, externalId, language });
  if (alias) {
    if (externalId && !alias.external_id) {
      database.prepare('UPDATE movie_aliases SET external_id = ? WHERE id = ?').run(externalId, alias.id);
    }
    return alias.movie_id;
  }

  const exact = language
    ? database
        .prepare('SELECT id, language FROM movies WHERE normalized_name = ? AND (language = ? OR language IS NULL) ORDER BY language IS NULL LIMIT 1')
        .get(normalized, language)
    : database.prepare('SELECT id, language FROM movies WHERE normalized_name = ? LIMIT 1').get(normalized);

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
    if (!exact.language && language) {
      database.prepare('UPDATE movies SET language = ? WHERE id = ?').run(language, exact.id);
    }
    return exact.id;
  }

  // Fuzzy candidates: same language when known, never cross-language.
  const candidates = language
    ? database.prepare('SELECT id, name, language FROM movies WHERE language = ? OR language IS NULL').all(language)
    : database.prepare('SELECT id, name, language FROM movies').all();

  let best = null;
  for (const candidate of candidates) {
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
    return movieId;
  }

  const canonicalKey = `${normalized}|${(language || '').toLowerCase()}`;
  const insert = database
    .prepare('INSERT INTO movies (name, normalized_name, language, canonical_key) VALUES (?, ?, ?, ?)')
    .run(rawName, normalized, language || null, canonicalKey);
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

export function ensureTheatre(database, platformId, { name, cityId, districtId, externalId }, settings = getSettings(database)) {
  const rawName = name.trim();
  const normalized = normalizeName(rawName);

  if (externalId) {
    const byExternal = database
      .prepare('SELECT * FROM theatre_aliases WHERE platform_id = ? AND external_id = ?')
      .get(platformId, externalId);
    if (byExternal) return byExternal.theatre_id;
  }
  // Aliases are city-scoped: the same brand name can exist in several cities.
  const byName = database
    .prepare('SELECT * FROM theatre_aliases WHERE platform_id = ? AND normalized_name = ? AND city_id = ?')
    .get(platformId, normalized, cityId);
  if (byName) {
    if (externalId && !byName.external_id) {
      database.prepare('UPDATE theatre_aliases SET external_id = ? WHERE id = ?').run(externalId, byName.id);
    }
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
    return best.id;
  }

  const insert = database
    .prepare('INSERT INTO theatres (name, normalized_name, city_id, district_id) VALUES (?, ?, ?, ?)')
    .run(rawName, normalized, cityId, districtId);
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
