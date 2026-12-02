import { dateClause, geoClause, orderClause, paginationMeta, parseFilters, toBool } from './common.js';

const BASE = `
  SELECT m.id, m.name, m.language,
         MAX(CASE WHEN p.code = 'bms' THEN 1 ELSE 0 END)      AS on_bms,
         MAX(CASE WHEN p.code = 'district' THEN 1 ELSE 0 END) AS on_district,
         COUNT(DISTINCT CASE WHEN p.code = 'bms' THEN s.theatre_id END)      AS bms_theatres,
         COUNT(DISTINCT CASE WHEN p.code = 'district' THEN s.theatre_id END) AS district_theatres,
         SUM(CASE WHEN p.code = 'bms' THEN 1 ELSE 0 END)      AS bms_showtimes,
         SUM(CASE WHEN p.code = 'district' THEN 1 ELSE 0 END) AS district_showtimes,
         GROUP_CONCAT(DISTINCT c.name) AS cities,
         MIN(s.price) AS min_price,
         MAX(s.price) AS max_price
  FROM movies m
  JOIN showtimes s ON s.movie_id = m.id
  JOIN platforms p ON p.id = s.platform_id
  JOIN cities c ON c.id = s.city_id
  JOIN districts d ON d.id = s.district_id
  WHERE 1 = 1
`;

const SORT_MAP = {
  name: 'name',
  language: 'language',
  theatres: '(COALESCE(bms_theatres, 0) + COALESCE(district_theatres, 0))',
  showtimes: '(COALESCE(bms_showtimes, 0) + COALESCE(district_showtimes, 0))',
  price: 'min_price',
  __tiebreak: 'name',
};

function decorate(row) {
  const onBms = toBool(row.on_bms);
  const onDistrict = toBool(row.on_district);
  const cities = row.cities ? String(row.cities).split(',').filter(Boolean).sort() : [];
  return {
    id: row.id,
    movie: row.name,
    language: row.language,
    onBms,
    onDistrict,
    platforms: [onBms ? 'bms' : null, onDistrict ? 'district' : null].filter(Boolean),
    bmsTheatres: Number(row.bms_theatres || 0),
    districtTheatres: Number(row.district_theatres || 0),
    theatres: Number(row.bms_theatres || 0) + Number(row.district_theatres || 0),
    bmsShowtimes: Number(row.bms_showtimes || 0),
    districtShowtimes: Number(row.district_showtimes || 0),
    showtimes: Number(row.bms_showtimes || 0) + Number(row.district_showtimes || 0),
    cities,
    minPrice: row.min_price,
    maxPrice: row.max_price,
    status: onBms && onDistrict ? 'both' : onBms ? 'bms_only' : 'district_only',
  };
}

export function listMovies(database, query = {}) {
  const filters = parseFilters(query);
  const geo = geoClause(filters, {
    city: 'c.name',
    district: 'd.name',
    language: 'm.language',
    searchColumns: ['m.name', 'c.name', 'd.name'],
  });
  const date = dateClause(filters, 's.show_date');

  const having = [];
  const havingParams = [];
  if (filters.platform) {
    having.push(`MAX(CASE WHEN p.code = ? THEN 1 ELSE 0 END) = 1`);
    havingParams.push(filters.platform);
  }
  if (filters.status && filters.status !== 'all') {
    if (filters.status === 'both') {
      having.push(`MAX(CASE WHEN p.code='bms' THEN 1 ELSE 0 END)=1 AND MAX(CASE WHEN p.code='district' THEN 1 ELSE 0 END)=1`);
    } else if (filters.status === 'bms_only') {
      having.push(`MAX(CASE WHEN p.code='bms' THEN 1 ELSE 0 END)=1 AND MAX(CASE WHEN p.code='district' THEN 1 ELSE 0 END)=0`);
    } else {
      having.push(`MAX(CASE WHEN p.code='district' THEN 1 ELSE 0 END)=1 AND MAX(CASE WHEN p.code='bms' THEN 1 ELSE 0 END)=0`);
    }
  }

  const inner = `${BASE}${date.sql}${geo.sql} GROUP BY m.id${having.length ? ` HAVING ${having.join(' AND ')}` : ''}`;
  const params = [...date.params, ...geo.params, ...havingParams];

  const total = database.prepare(`SELECT COUNT(*) AS total FROM (${inner})`).get(...params).total;
  const offset = (filters.page - 1) * filters.pageSize;
  const rows = database
    .prepare(`SELECT * FROM (${inner}) ${orderClause(SORT_MAP, filters, 'name')} LIMIT ? OFFSET ?`)
    .all(...params, filters.pageSize, offset);

  return { items: rows.map(decorate), pagination: paginationMeta(total, filters.page, filters.pageSize) };
}

export function movieTotals(database) {
  const today = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const row = database
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN on_bms = 1 AND on_district = 1 THEN 1 ELSE 0 END) AS common,
              SUM(CASE WHEN on_bms = 1 AND on_district = 0 THEN 1 ELSE 0 END) AS bms_only,
              SUM(CASE WHEN on_bms = 0 AND on_district = 1 THEN 1 ELSE 0 END) AS district_only,
              SUM(CASE WHEN on_bms = 1 THEN 1 ELSE 0 END) AS bms,
              SUM(CASE WHEN on_district = 1 THEN 1 ELSE 0 END) AS district
       FROM (${BASE} AND s.show_date >= ? GROUP BY m.id)`,
    )
    .get(today);

  return {
    total: row.total || 0,
    common: row.common || 0,
    bmsOnly: row.bms_only || 0,
    districtOnly: row.district_only || 0,
    bms: row.bms || 0,
    district: row.district || 0,
  };
}

export function moviesByLanguage(database) {
  const today = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return database
    .prepare(
      `SELECT COALESCE(m.language, 'Unspecified') AS language, COUNT(DISTINCT m.id) AS movies
       FROM movies m
       JOIN showtimes s ON s.movie_id = m.id
       WHERE s.show_date >= ?
       GROUP BY COALESCE(m.language, 'Unspecified')
       ORDER BY movies DESC`,
    )
    .all(today);
}

export default { listMovies, movieTotals, moviesByLanguage };
