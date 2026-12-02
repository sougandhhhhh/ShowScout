import { geoClause, orderClause, paginationMeta, parseFilters, toBool } from './common.js';

const BASE = `
  SELECT t.id, t.name, t.normalized_name,
         c.name AS city, d.name AS district,
         MAX(CASE WHEN p.code = 'bms' THEN 1 ELSE 0 END)      AS on_bms,
         MAX(CASE WHEN p.code = 'district' THEN 1 ELSE 0 END) AS on_district,
         CAST(ROUND(MIN(ta.confidence) * 100) AS INTEGER)     AS confidence,
         MAX(ta.updated_at)                                   AS last_updated,
         SUM(CASE WHEN ta.confirmed = 0 THEN 1 ELSE 0 END)     AS pending_suggestions,
         (SELECT COUNT(*) FROM showtimes s WHERE s.theatre_id = t.id) AS showtimes,
         (SELECT MAX(s.last_seen_at) FROM showtimes s WHERE s.theatre_id = t.id) AS last_show_seen
  FROM theatres t
  JOIN cities c ON c.id = t.city_id
  JOIN districts d ON d.id = t.district_id
  JOIN theatre_aliases ta ON ta.theatre_id = t.id
  JOIN platforms p ON p.id = ta.platform_id
  WHERE 1 = 1
`;

const SORT_MAP = {
  name: 'name',
  city: 'city',
  district: 'district',
  confidence: 'confidence',
  lastUpdated: 'last_updated',
  showtimes: 'showtimes',
  __tiebreak: 'name',
};

function hayingFor(filters) {
  const clauses = [];
  const params = [];
  if (filters.platform) {
    clauses.push(`MAX(CASE WHEN p.code = ? THEN 1 ELSE 0 END) = 1`);
    params.push(filters.platform);
  }
  if (filters.matchingStatus && filters.matchingStatus !== 'all') {
    switch (filters.matchingStatus) {
      case 'matched':
        clauses.push(`MAX(CASE WHEN p.code = 'bms' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN p.code = 'district' THEN 1 ELSE 0 END) = 1`);
        break;
      case 'bms_only':
        clauses.push(`MAX(CASE WHEN p.code = 'bms' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN p.code = 'district' THEN 1 ELSE 0 END) = 0`);
        break;
      case 'district_only':
        clauses.push(`MAX(CASE WHEN p.code = 'district' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN p.code = 'bms' THEN 1 ELSE 0 END) = 0`);
        break;
      case 'pending_review':
        clauses.push('SUM(CASE WHEN ta.confirmed = 0 THEN 1 ELSE 0 END) > 0');
        break;
      default:
        break;
    }
  }
  return { sql: clauses.length ? ` HAVING ${clauses.join(' AND ')}` : '', params };
}

function decorate(row) {
  const onBms = toBool(row.on_bms);
  const onDistrict = toBool(row.on_district);
  const pending = Number(row.pending_suggestions || 0);
  let matchingStatus = 'matched';
  if (pending > 0) matchingStatus = 'pending_review';
  else if (onBms && !onDistrict) matchingStatus = 'bms_only';
  else if (!onBms && onDistrict) matchingStatus = 'district_only';

  return {
    id: row.id,
    theatre: row.name,
    city: row.city,
    district: row.district,
    onBms,
    onDistrict,
    platforms: [onBms ? 'bms' : null, onDistrict ? 'district' : null].filter(Boolean),
    confidence: Number(row.confidence ?? 0),
    matchingStatus,
    pendingSuggestions: pending,
    showtimes: Number(row.showtimes || 0),
    lastUpdated: row.last_show_seen || row.last_updated,
  };
}

export function listTheatres(database, query = {}) {
  const filters = parseFilters(query);
  const geo = geoClause(filters, {
    city: 'c.name',
    district: 'd.name',
    language: null,
    searchColumns: ['t.name', 'c.name', 'd.name'],
  });
  const having = hayingFor(filters);
  const inner = `${BASE}${geo.sql} GROUP BY t.id${having.sql}`;
  const params = [...geo.params, ...having.params];

  const total = database.prepare(`SELECT COUNT(*) AS total FROM (${inner})`).get(...params).total;
  const offset = (filters.page - 1) * filters.pageSize;
  const rows = database
    .prepare(`SELECT * FROM (${inner}) ${orderClause(SORT_MAP, filters, 'name')} LIMIT ? OFFSET ?`)
    .all(...params, filters.pageSize, offset);

  return { items: rows.map(decorate), pagination: paginationMeta(total, filters.page, filters.pageSize) };
}

export function theatreTotals(database) {
  const row = database
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN on_bms = 1 THEN 1 ELSE 0 END) AS bms,
         SUM(CASE WHEN on_district = 1 THEN 1 ELSE 0 END) AS district,
         SUM(CASE WHEN on_bms = 1 AND on_district = 1 THEN 1 ELSE 0 END) AS common,
         SUM(CASE WHEN on_bms = 1 AND on_district = 0 THEN 1 ELSE 0 END) AS bms_only,
         SUM(CASE WHEN on_bms = 0 AND on_district = 1 THEN 1 ELSE 0 END) AS district_only,
         SUM(CASE WHEN pending_suggestions > 0 THEN 1 ELSE 0 END) AS pending_review
       FROM (${BASE} GROUP BY t.id)`,
    )
    .get();

  return {
    total: row.total || 0,
    bms: row.bms || 0,
    district: row.district || 0,
    common: row.common || 0,
    bmsOnly: row.bms_only || 0,
    districtOnly: row.district_only || 0,
    pendingReview: row.pending_review || 0,
  };
}

/** City-level theatre availability used by the overview chart. */
export function theatreCoverageByCity(database) {
  return database
    .prepare(
      `SELECT city, district,
              SUM(CASE WHEN on_bms = 1 THEN 1 ELSE 0 END) AS bms,
              SUM(CASE WHEN on_district = 1 THEN 1 ELSE 0 END) AS district,
              COUNT(*) AS total
       FROM (${BASE} GROUP BY t.id)
       GROUP BY city, district
       ORDER BY total DESC, city ASC`,
    )
    .all();
}

export default { listTheatres, theatreTotals, theatreCoverageByCity };
