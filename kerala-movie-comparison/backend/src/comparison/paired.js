/**
 * Full-outer-join pairing of BMS and District shows.
 *
 * A pair requires the same movie, theatre, date, time, language AND format.
 * Different formats (2D vs 3D) or languages are never treated as equivalent.
 */
export const PAIRED_SHOWTIMES_CTE = `
WITH bms_s AS (
  SELECT s.id, s.movie_id, s.theatre_id, s.show_date, s.show_time, s.language, s.format,
         s.price, s.seat_availability, s.booking_url, s.last_seen_at,
         m.name AS movie_name, t.name AS theatre_name, c.name AS city, d.name AS district
  FROM showtimes s
  JOIN platforms p ON p.id = s.platform_id AND p.code = 'bms'
  JOIN movies m ON m.id = s.movie_id
  JOIN theatres t ON t.id = s.theatre_id
  JOIN cities c ON c.id = s.city_id
  JOIN districts d ON d.id = s.district_id
),
district_s AS (
  SELECT s.id, s.movie_id, s.theatre_id, s.show_date, s.show_time, s.language, s.format,
         s.price, s.seat_availability, s.booking_url, s.last_seen_at,
         m.name AS movie_name, t.name AS theatre_name, c.name AS city, d.name AS district
  FROM showtimes s
  JOIN platforms p ON p.id = s.platform_id AND p.code = 'district'
  JOIN movies m ON m.id = s.movie_id
  JOIN theatres t ON t.id = s.theatre_id
  JOIN cities c ON c.id = s.city_id
  JOIN districts d ON d.id = s.district_id
),
paired AS (
  SELECT
    COALESCE(b.movie_id, z.movie_id)       AS movie_id,
    COALESCE(b.theatre_id, z.theatre_id)   AS theatre_id,
    COALESCE(b.show_date, z.show_date)     AS show_date,
    COALESCE(b.show_time, z.show_time)     AS show_time,
    COALESCE(b.language, z.language)       AS language,
    COALESCE(b.format, z.format)           AS format,
    COALESCE(b.movie_name, z.movie_name)   AS movie_name,
    COALESCE(b.theatre_name, z.theatre_name) AS theatre_name,
    COALESCE(b.city, z.city)               AS city,
    COALESCE(b.district, z.district)       AS district,
    b.id    AS bms_showtime_id,
    z.id    AS district_showtime_id,
    b.price AS bms_price,
    z.price AS district_price,
    b.seat_availability AS bms_seats,
    z.seat_availability AS district_seats,
    b.booking_url       AS bms_url,
    z.booking_url       AS district_url,
    b.last_seen_at      AS bms_last_seen,
    z.last_seen_at      AS district_last_seen,
    CASE
      WHEN b.id IS NOT NULL AND z.id IS NOT NULL THEN 'both'
      WHEN b.id IS NOT NULL THEN 'bms_only'
      ELSE 'district_only'
    END AS availability_status
  FROM bms_s b
  FULL OUTER JOIN district_s z
    ON b.movie_id = z.movie_id
   AND b.theatre_id = z.theatre_id
   AND b.show_date = z.show_date
   AND b.show_time = z.show_time
   AND IFNULL(b.language, '') = IFNULL(z.language, '')
   AND IFNULL(b.format, '') = IFNULL(z.format, '')
)
`;

export function pairedFilterClause(filters) {
  const clauses = [];
  const params = [];
  if (filters.district) {
    clauses.push('district = ? COLLATE NOCASE');
    params.push(filters.district);
  }
  if (filters.city) {
    clauses.push('city = ? COLLATE NOCASE');
    params.push(filters.city);
  }
  if (filters.language) {
    clauses.push('language = ? COLLATE NOCASE');
    params.push(filters.language);
  }
  if (filters.format) {
    clauses.push('format = ? COLLATE NOCASE');
    params.push(filters.format);
  }
  if (filters.movie) {
    clauses.push('movie_name LIKE ? COLLATE NOCASE');
    params.push(`%${filters.movie}%`);
  }
  if (filters.theatre) {
    clauses.push('theatre_name LIKE ? COLLATE NOCASE');
    params.push(`%${filters.theatre}%`);
  }
  if (filters.search) {
    clauses.push('(movie_name LIKE ? COLLATE NOCASE OR theatre_name LIKE ? COLLATE NOCASE OR city LIKE ? COLLATE NOCASE OR district LIKE ? COLLATE NOCASE)');
    const like = `%${filters.search}%`;
    params.push(like, like, like, like);
  }
  if (filters.status && filters.status !== 'all') {
    clauses.push('availability_status = ?');
    params.push(filters.status);
  }
  if (filters.date && filters.date !== 'all') {
    const today = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (filters.date === 'today') {
      clauses.push('show_date = ?');
      params.push(today);
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(filters.date)) {
      clauses.push('show_date = ?');
      params.push(filters.date);
    } else {
      clauses.push('show_date >= ?');
      params.push(today);
    }
  }
  return { sql: clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '', params };
}
