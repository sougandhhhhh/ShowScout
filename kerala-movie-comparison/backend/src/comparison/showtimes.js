import { dateClause, geoClause, orderClause, paginationMeta, parseFilters } from './common.js';
import { PAIRED_SHOWTIMES_CTE, pairedFilterClause } from './paired.js';

const RAW_SELECT = `
  SELECT s.id, s.show_date, s.show_time, s.price, s.price_max, s.language, s.format,
         s.screen, s.sound_format, COALESCE(s.screen_information_status, CASE WHEN s.screen IS NOT NULL THEN 'available' ELSE 'unavailable' END) AS screen_information_status,
         s.seat_availability, s.booking_url, s.source_updated_at, s.fetched_at, s.first_seen_at, s.last_seen_at,
         p.code AS platform, m.name AS movie, t.name AS theatre, c.name AS city, d.name AS district
  FROM showtimes s
  JOIN platforms p ON p.id = s.platform_id
  JOIN movies m ON m.id = s.movie_id
  JOIN theatres t ON t.id = s.theatre_id
  JOIN cities c ON c.id = s.city_id
  JOIN districts d ON d.id = s.district_id
  WHERE 1 = 1
`;

// Sorting happens on the wrapped subquery, whose columns are the unqualified
// names produced by RAW_SELECT (``s.show_date`` is not visible out there).
const RAW_SORT = {
  date: 'show_date',
  time: 'show_time',
  movie: 'movie',
  theatre: 'theatre',
  city: 'city',
  price: 'price',
  platform: 'platform',
  collected: 'last_seen_at',
  __tiebreak: 'show_time',
};

export function listShowtimes(database, query = {}) {
  const filters = parseFilters(query);
  const geo = geoClause(filters, {
    city: 'c.name',
    district: 'd.name',
    language: 's.language',
    searchColumns: ['m.name', 't.name', 'c.name', 'd.name'],
  });
  const date = dateClause(filters, 's.show_date');
  const extra = [];
  const extraParams = [];
  if (filters.platform) {
    extra.push('p.code = ?');
    extraParams.push(filters.platform);
  }
  if (filters.movie) {
    extra.push('m.name LIKE ? COLLATE NOCASE');
    extraParams.push(`%${filters.movie}%`);
  }
  if (filters.theatre) {
    extra.push('t.name LIKE ? COLLATE NOCASE');
    extraParams.push(`%${filters.theatre}%`);
  }
  if (filters.format) {
    extra.push('s.format = ? COLLATE NOCASE');
    extraParams.push(filters.format);
  }

  const where = `${date.sql}${geo.sql}${extra.length ? ` AND ${extra.join(' AND ')}` : ''}`;
  const params = [...date.params, ...geo.params, ...extraParams];

  const total = database.prepare(`SELECT COUNT(*) AS total FROM (${RAW_SELECT}${where})`).get(...params).total;
  const offset = (filters.page - 1) * filters.pageSize;
  const rows = database
    .prepare(`SELECT * FROM (${RAW_SELECT}${where}) ${orderClause(RAW_SORT, filters, 'date')} LIMIT ? OFFSET ?`)
    .all(...params, filters.pageSize, offset);

  return {
    items: rows.map((row) => ({
      id: row.id,
      platform: row.platform,
      movie: row.movie,
      theatre: row.theatre,
      city: row.city,
      district: row.district,
      date: row.show_date,
      time: row.show_time,
      language: row.language,
      format: row.format,
      screen: row.screen ?? null,
      soundFormat: row.sound_format ?? null,
      screenInformationStatus: row.screen_information_status || (row.screen ? 'available' : 'unavailable'),
      price: row.price,
      priceMax: row.price_max ?? null,
      seatAvailability: row.seat_availability,
      bookingUrl: row.booking_url,
      source: row.platform === 'bms' ? 'BookMyShow' : 'District by Zomato',
      sourceUpdatedAt: row.source_updated_at ?? null,
      fetchedAt: row.fetched_at ?? null,
      firstSeenAt: row.first_seen_at,
      lastSeenAt: row.last_seen_at,
    })),
    pagination: paginationMeta(total, filters.page, filters.pageSize),
  };
}

const PAIRED_SORT = {
  date: 'show_date',
  time: 'show_time',
  movie: 'movie_name',
  theatre: 'theatre_name',
  city: 'city',
  price: 'COALESCE(bms_price, district_price)',
  status: 'availability_status',
  __tiebreak: 'show_time',
};

export function compareShowtimes(database, query = {}) {
  const filters = parseFilters(query);
  const where = pairedFilterClause(filters);
  const inner = `${PAIRED_SHOWTIMES_CTE} SELECT *, (bms_price - district_price) AS bms_minus_district FROM paired${where.sql}`;

  const total = database.prepare(`SELECT COUNT(*) AS total FROM (${inner})`).get(...where.params).total;
  const offset = (filters.page - 1) * filters.pageSize;
  const rows = database
    .prepare(`SELECT * FROM (${inner}) ${orderClause(PAIRED_SORT, filters, 'date')} LIMIT ? OFFSET ?`)
    .all(...where.params, filters.pageSize, offset);

  const items = rows.map((row) => {
    const both = row.availability_status === 'both';
    const priceDiff = both && row.bms_price !== null && row.district_price !== null
      ? Math.round((row.bms_price - row.district_price) * 100) / 100
      : null;
    const priceDiffPercent =
      priceDiff !== null && row.district_price
        ? Math.round(((row.bms_price - row.district_price) / row.district_price) * 10000) / 100
        : null;
    return {
      movie: row.movie_name,
      theatre: row.theatre_name,
      city: row.city,
      district: row.district,
      date: row.show_date,
      time: row.show_time,
      language: row.language,
      format: row.format,
      status: row.availability_status,
      bms: row.bms_showtime_id
        ? { price: row.bms_price, seats: row.bms_seats, bookingUrl: row.bms_url, lastSeenAt: row.bms_last_seen }
        : null,
      district: row.district_showtime_id
        ? { price: row.district_price, seats: row.district_seats, bookingUrl: row.district_url, lastSeenAt: row.district_last_seen }
        : null,
      priceDiff,
      priceDiffPercent,
      cheapest: priceDiff === null ? null : priceDiff < 0 ? 'bms' : priceDiff > 0 ? 'district' : 'equal',
    };
  });

  return { items, pagination: paginationMeta(total, filters.page, filters.pageSize) };
}

/**
 * Theatres where both platforms list the same movie on the same date but with
 * no identical showtime at all ("different showtimes at the same theatre").
 */
export function showtimeMismatches(database, query = {}) {
  const filters = parseFilters(query);
  const where = pairedFilterClause(filters);
  const sql = `
    ${PAIRED_SHOWTIMES_CTE}
    SELECT movie_name, theatre_name, city, district, show_date, language, format,
           GROUP_CONCAT(CASE WHEN bms_showtime_id IS NOT NULL THEN show_time END)      AS bms_times,
           GROUP_CONCAT(CASE WHEN district_showtime_id IS NOT NULL THEN show_time END) AS district_times,
           MIN(COALESCE(bms_price, district_price)) AS min_price
    FROM paired${where.sql}
    GROUP BY movie_id, theatre_id, show_date, IFNULL(language, ''), IFNULL(format, '')
    HAVING SUM(CASE WHEN bms_showtime_id IS NOT NULL AND district_showtime_id IS NOT NULL THEN 1 ELSE 0 END) = 0
       AND SUM(CASE WHEN bms_showtime_id IS NOT NULL THEN 1 ELSE 0 END) > 0
       AND SUM(CASE WHEN district_showtime_id IS NOT NULL THEN 1 ELSE 0 END) > 0
    ORDER BY show_date ASC, theatre_name ASC
    LIMIT 200
  `;

  const rows = database.prepare(sql).all(...where.params);
  return rows.map((row) => ({
    movie: row.movie_name,
    theatre: row.theatre_name,
    city: row.city,
    district: row.district,
    date: row.show_date,
    language: row.language,
    format: row.format,
    bmsTimes: [...new Set(String(row.bms_times || '').split(',').filter(Boolean))].sort(),
    districtTimes: [...new Set(String(row.district_times || '').split(',').filter(Boolean))].sort(),
    minPrice: row.min_price,
  }));
}

export function showtimeStatusCounts(database, query = {}) {
  const filters = parseFilters(query);
  const where = pairedFilterClause(filters);
  const row = database
    .prepare(
      `SELECT
         SUM(CASE WHEN availability_status = 'both' THEN 1 ELSE 0 END) AS both_count,
         SUM(CASE WHEN availability_status = 'bms_only' THEN 1 ELSE 0 END) AS bms_only,
         SUM(CASE WHEN availability_status = 'district_only' THEN 1 ELSE 0 END) AS district_only,
         COUNT(*) AS total
       FROM (${PAIRED_SHOWTIMES_CTE} SELECT * FROM paired${where.sql})`,
    )
    .get(...where.params);

  return {
    both: row.both_count || 0,
    bmsOnly: row.bms_only || 0,
    districtOnly: row.district_only || 0,
    total: row.total || 0,
  };
}

export default { listShowtimes, compareShowtimes, showtimeMismatches, showtimeStatusCounts };
