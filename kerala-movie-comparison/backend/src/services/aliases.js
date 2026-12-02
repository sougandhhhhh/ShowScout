import { normalizeName } from '../lib/normalize.js';
import { getDb, platformIdByCode } from '../database/index.js';
import { resolveGeography } from '../models/geography.js';

const THEATRE_ALIAS_SQL = `
  SELECT ta.id, ta.raw_name, ta.normalized_name, ta.external_id, ta.match_method,
         ta.confidence, ta.confirmed, ta.updated_at, p.code AS platform,
         ta.theatre_id AS entity_id, target.name AS matched_name,
         tc.name AS matched_city, td.name AS matched_district,
         ta.suggested_theatre_id AS suggested_id, sug.name AS suggested_name,
         sc.name AS suggested_city
  FROM theatre_aliases ta
  JOIN platforms p ON p.id = ta.platform_id
  JOIN theatres target ON target.id = ta.theatre_id
  LEFT JOIN cities tc ON tc.id = target.city_id
  LEFT JOIN districts td ON td.id = target.district_id
  LEFT JOIN theatres sug ON sug.id = ta.suggested_theatre_id
  LEFT JOIN cities sc ON sc.id = sug.city_id
`;

const MOVIE_ALIAS_SQL = `
  SELECT ma.id, ma.raw_name, ma.normalized_name, ma.external_id, ma.match_method,
         ma.confidence, ma.confirmed, ma.updated_at, p.code AS platform,
         ma.movie_id AS entity_id, target.name AS matched_name,
         target.language AS matched_language,
         ma.suggested_movie_id AS suggested_id, sug.name AS suggested_name
  FROM movie_aliases ma
  JOIN platforms p ON p.id = ma.platform_id
  JOIN movies target ON target.id = ma.movie_id
  LEFT JOIN movies sug ON sug.id = ma.suggested_movie_id
`;

export function listAliases({ kind = 'theatre', pendingOnly = false, platform = null, search = null, limit = 100 }, database = getDb()) {
  const base = kind === 'movie' ? MOVIE_ALIAS_SQL : THEATRE_ALIAS_SQL;
  const clauses = [];
  const params = [];
  if (pendingOnly) clauses.push('ta.confirmed = 0');
  if (pendingOnly && kind === 'movie') clauses[0] = 'ma.confirmed = 0';
  if (platform) {
    clauses.push('p.code = ?');
    params.push(platform);
  }
  if (search) {
    clauses.push('(target.name LIKE ? COLLATE NOCASE OR raw_name LIKE ? COLLATE NOCASE)');
    params.push(`%${search}%`, `%${search}%`);
  }
  const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
  const rows = database.prepare(`${base}${where} ORDER BY confirmed ASC, confidence ASC, raw_name ASC LIMIT ?`).all(...params, limit);

  return rows.map((row) => ({
    id: row.id,
    kind,
    platform: row.platform,
    rawName: row.raw_name,
    normalizedName: row.normalized_name,
    externalId: row.external_id,
    matchMethod: row.match_method,
    confidence: row.confidence,
    confirmed: Boolean(row.confirmed),
    updatedAt: row.updated_at,
    entityId: row.entity_id,
    matchedName: row.matched_name,
    matchedCity: row.matched_city || null,
    matchedDistrict: row.matched_district || null,
    matchedLanguage: row.matched_language || null,
    suggestedId: row.suggested_id,
    suggestedName: row.suggested_name || null,
    suggestedCity: row.suggested_city || null,
  }));
}

function repointShowtimes(database, sourceId, targetId, kind) {
  const column = kind === 'movie' ? 'movie_id' : 'theatre_id';
  const conflictJoin =
    kind === 'movie'
      ? 'dep.movie_id = s.movie_id'
      : `dep.movie_id = s.movie_id AND dep.theatre_id = s.theatre_id`;
  const duplicateDelete = database.prepare(
    `DELETE FROM showtimes AS s WHERE s.${column} = ? AND EXISTS (
       SELECT 1 FROM showtimes dep
       WHERE dep.${column} = ?
         AND ${conflictJoin}
         AND dep.platform_id = s.platform_id
         AND dep.show_date = s.show_date
         AND dep.show_time = s.show_time
         AND IFNULL(dep.language, '') = IFNULL(s.language, '')
         AND IFNULL(dep.format, '') = IFNULL(s.format, '')
     )`,
  );
  const removed = duplicateDelete.run(sourceId, targetId).changes;
  const moved = database
    .prepare(`UPDATE showtimes SET ${column} = ? WHERE ${column} = ?`)
    .run(targetId, sourceId).changes;
  return { moved, removedDuplicates: removed };
}

/**
 * Confirms a suggested/merged alias. This is the ONLY path that merges two
 * canonical records; ingestion never auto-merges below the confidence threshold.
 */
export function confirmAlias({ aliasId, targetId, kind = 'theatre' }, database = getDb()) {
  const table = kind === 'movie' ? 'movie_aliases' : 'theatre_aliases';
  const alias = database.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(aliasId);
  if (!alias) {
    const error = new Error(`Alias ${aliasId} not found`);
    error.status = 404;
    throw error;
  }
  const target = database
    .prepare(`SELECT * FROM ${kind === 'movie' ? 'movies' : 'theatres'} WHERE id = ?`)
    .get(targetId);
  if (!target) {
    const error = new Error(`Target ${kind} ${targetId} not found`);
    error.status = 404;
    throw error;
  }

  const sourceColumn = kind === 'movie' ? 'movie_id' : 'theatre_id';
  const sourceId = alias[sourceColumn];

  const result = database.transaction(() => {
    let moves = { moved: 0, removedDuplicates: 0 };
    if (sourceId !== targetId) {
      moves = repointShowtimes(database, sourceId, targetId, kind);
      database
        .prepare(
          `UPDATE ${table}
           SET ${sourceColumn} = ?, suggested_${kind === 'movie' ? 'movie' : 'theatre'}_id = NULL,
               confirmed = 1, match_method = 'manual',
               updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE ${sourceColumn} = ?`,
        )
        .run(targetId, sourceId);
    } else {
      database
        .prepare(
          `UPDATE ${table}
           SET suggested_${kind === 'movie' ? 'movie' : 'theatre'}_id = NULL, confirmed = 1, match_method = 'manual',
               updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE id = ?`,
        )
        .run(aliasId);
    }

    let deleted = 0;
    if (sourceId !== targetId) {
      const remainingAliases = database
        .prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE ${sourceColumn} = ?`)
        .get(sourceId).count;
      const remainingShows = database
        .prepare(`SELECT COUNT(*) AS count FROM showtimes WHERE ${sourceColumn} = ?`)
        .get(sourceId).count;
      if (!remainingAliases && !remainingShows) {
        deleted = database
          .prepare(`DELETE FROM ${kind === 'movie' ? 'movies' : 'theatres'} WHERE id = ?`)
          .run(sourceId).changes;
      }
    }
    return { ...moves, deletedSource: deleted };
  })();

  return { aliasId, targetId, kind, ...result };
}

/** Manual alias creation (or re-pointing) from the settings UI. */
export function createAlias(
  { kind = 'theatre', platform, rawName, targetId, city = null, district = null },
  database = getDb(),
) {
  const platformId = platformIdByCode(platform, database);
  const normalized = normalizeName(rawName);
  if (!normalized) {
    const error = new Error('Alias name is not usable after normalization');
    error.status = 400;
    throw error;
  }

  if (kind === 'movie') {
    const existing = database
      .prepare('SELECT * FROM movie_aliases WHERE platform_id = ? AND normalized_name = ? AND movie_id = ?')
      .get(platformId, normalized, targetId);
    if (existing) {
      database
        .prepare(
          `UPDATE movie_aliases SET movie_id = ?, suggested_movie_id = NULL, confirmed = 1, match_method = 'manual',
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
        )
        .run(targetId, existing.id);
      return { id: existing.id, updated: true };
    }
    const insert = database
      .prepare(
        `INSERT INTO movie_aliases (movie_id, platform_id, raw_name, normalized_name, match_method, confidence, confirmed)
         VALUES (?, ?, ?, ?, 'manual', 1, 1)`,
      )
      .run(targetId, platformId, rawName, normalized);
    return { id: Number(insert.lastInsertRowid), updated: false };
  }

  const geo = resolveGeography({ city, district });
  const theatre = database.prepare('SELECT * FROM theatres WHERE id = ?').get(targetId);
  if (!theatre) {
    const error = new Error(`Theatre ${targetId} not found`);
    error.status = 404;
    throw error;
  }
  const existing = database
    .prepare('SELECT * FROM theatre_aliases WHERE platform_id = ? AND normalized_name = ? AND city_id = ?')
    .get(platformId, normalized, cityId);
  if (existing) {
    database
      .prepare(
        `UPDATE theatre_aliases SET theatre_id = ?, suggested_theatre_id = NULL, confirmed = 1, match_method = 'manual',
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      )
      .run(targetId, existing.id);
    return { id: existing.id, updated: true, geography: geo };
  }
  let cityId = theatre.city_id;
  if (geo) {
    const row = database
      .prepare('SELECT c.id FROM cities c JOIN districts d ON d.id = c.district_id WHERE c.name = ? AND d.name = ?')
      .get(geo.city, geo.district);
    if (row) cityId = row.id;
  }
  const insert = database
    .prepare(
      `INSERT INTO theatre_aliases (theatre_id, platform_id, raw_name, normalized_name, city_id, match_method, confidence, confirmed)
       VALUES (?, ?, ?, ?, ?, 'manual', 1, 1)`,
    )
    .run(targetId, platformId, rawName, normalized, cityId);
  return { id: Number(insert.lastInsertRowid), updated: false, geography: geo };
}

export function deleteAlias({ kind = 'theatre', aliasId }, database = getDb()) {
  const table = kind === 'movie' ? 'movie_aliases' : 'theatre_aliases';
  const changes = database.prepare(`DELETE FROM ${table} WHERE id = ?`).run(aliasId).changes;
  if (!changes) {
    const error = new Error(`Alias ${aliasId} not found`);
    error.status = 404;
    throw error;
  }
  return { deleted: changes };
}

/** Candidate targets for the manual merge UI. */
export function aliasCandidates({ kind = 'theatre', search = '', city = null, limit = 20 }, database = getDb()) {
  if (kind === 'movie') {
    return database
      .prepare(
        `SELECT id, name, language FROM movies
         WHERE name LIKE ? COLLATE NOCASE ORDER BY name ASC LIMIT ?`,
      )
      .all(`%${search}%`, limit);
  }
  const clauses = ['t.name LIKE ? COLLATE NOCASE'];
  const params = [`%${search}%`];
  if (city) {
    clauses.push('c.name = ? COLLATE NOCASE');
    params.push(city);
  }
  return database
    .prepare(
      `SELECT t.id, t.name, c.name AS city, d.name AS district
       FROM theatres t JOIN cities c ON c.id = t.city_id JOIN districts d ON d.id = t.district_id
       WHERE ${clauses.join(' AND ')} ORDER BY t.name ASC LIMIT ?`,
    )
    .all(...params, limit);
}

export default { listAliases, confirmAlias, createAlias, deleteAlias, aliasCandidates };
