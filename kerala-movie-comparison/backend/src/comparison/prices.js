import { orderClause, paginationMeta, parseFilters } from './common.js';
import { PAIRED_SHOWTIMES_CTE, pairedFilterClause } from './paired.js';

export const PRICE_COMPARABILITY_WARNING =
  'Listed prices may differ in convenience fees, taxes, seat categories and loyalty discounts. ' +
  'Rows are matched on the same movie, theatre, date, time, language and format; treat differences as indicative, not as final payable amounts.';

const SORT_MAP = {
  movie: 'movie_name',
  theatre: 'theatre_name',
  city: 'city',
  date: 'show_date',
  time: 'show_time',
  bmsPrice: 'bms_price',
  districtPrice: 'district_price',
  difference: 'price_diff',
  percent: 'percent_diff',
  __tiebreak: 'show_time',
};

function pairedPriceView(filters) {
  const where = pairedFilterClause(filters);
  const condition = `WHERE bms_price IS NOT NULL AND district_price IS NOT NULL${where.sql ? ` AND${where.sql.replace(/^ WHERE /, ' ')}` : ''}`;
  return {
    sql: `${PAIRED_SHOWTIMES_CTE}
      SELECT movie_name, theatre_name, city, district, show_date, show_time, language, format,
             bms_price, district_price,
             (bms_price - district_price) AS price_diff,
             CASE WHEN district_price > 0
                  THEN ROUND(((bms_price - district_price) * 100.0) / district_price, 2)
                  ELSE NULL END AS percent_diff,
             CASE WHEN bms_price < district_price THEN 'bms'
                  WHEN bms_price > district_price THEN 'district'
                  ELSE 'equal' END AS cheapest
      FROM paired ${condition}`,
    params: where.params,
  };
}

export function priceComparison(database, query = {}) {
  const filters = parseFilters(query);
  const view = pairedPriceView(filters);

  const total = database.prepare(`SELECT COUNT(*) AS total FROM (${view.sql})`).get(...view.params).total;
  const offset = (filters.page - 1) * filters.pageSize;
  const rows = database
    .prepare(`SELECT * FROM (${view.sql}) ${orderClause(SORT_MAP, filters, 'movie')} LIMIT ? OFFSET ?`)
    .all(...view.params, filters.pageSize, offset);

  const stats = database
    .prepare(
      `SELECT COUNT(*) AS pairs,
              ROUND(AVG(bms_price), 2) AS avg_bms,
              ROUND(AVG(district_price), 2) AS avg_district,
              ROUND(AVG(ABS(bms_price - district_price)), 2) AS avg_abs_diff,
              ROUND(AVG(percent_diff), 2) AS avg_percent_diff,
              SUM(CASE WHEN bms_price < district_price THEN 1 ELSE 0 END) AS bms_cheaper,
              SUM(CASE WHEN district_price < bms_price THEN 1 ELSE 0 END) AS district_cheaper,
              SUM(CASE WHEN bms_price = district_price THEN 1 ELSE 0 END) AS equal
       FROM (${view.sql})`,
    )
    .get(...view.params);

  const byCity = database
    .prepare(
      `SELECT city, district, COUNT(*) AS pairs,
              ROUND(AVG(bms_price), 2) AS avg_bms,
              ROUND(AVG(district_price), 2) AS avg_district,
              ROUND(AVG(ABS(bms_price - district_price)), 2) AS avg_abs_diff,
              SUM(CASE WHEN cheapest = 'bms' THEN 1 ELSE 0 END) AS bms_cheaper,
              SUM(CASE WHEN cheapest = 'district' THEN 1 ELSE 0 END) AS district_cheaper
       FROM (${view.sql})
       GROUP BY city, district
       ORDER BY pairs DESC, city ASC`,
    )
    .all(...view.params);

  const byMovie = database
    .prepare(
      `SELECT movie_name AS movie, COUNT(*) AS pairs,
              ROUND(AVG(bms_price), 2) AS avg_bms,
              ROUND(AVG(district_price), 2) AS avg_district,
              ROUND(AVG(ABS(bms_price - district_price)), 2) AS avg_abs_diff,
              MIN(COALESCE(bms_price, district_price)) AS cheapest_listed,
              SUM(CASE WHEN cheapest = 'bms' THEN 1 ELSE 0 END) AS bms_cheaper,
              SUM(CASE WHEN cheapest = 'district' THEN 1 ELSE 0 END) AS district_cheaper
       FROM (${view.sql})
       GROUP BY movie_name
       ORDER BY pairs DESC, movie ASC`,
    )
    .all(...view.params);

  const count = (key) => Number(stats[key] || 0);

  return {
    items: rows.map((row) => ({
      movie: row.movie_name,
      theatre: row.theatre_name,
      city: row.city,
      district: row.district,
      date: row.show_date,
      time: row.show_time,
      language: row.language,
      format: row.format,
      bmsPrice: row.bms_price,
      districtPrice: row.district_price,
      difference: row.price_diff,
      percentDifference: row.percent_diff,
      cheapest: row.cheapest,
      absoluteDifference: Math.abs(row.price_diff),
    })),
    pagination: paginationMeta(total, filters.page, filters.pageSize),
    summary: {
      pairs: count('pairs'),
      averageBmsPrice: stats.avg_bms,
      averageDistrictPrice: stats.avg_district,
      averageAbsoluteDifference: stats.avg_abs_diff,
      averagePercentDifference: stats.avg_percent_diff,
      bmsCheaper: count('bms_cheaper'),
      districtCheaper: count('district_cheaper'),
      equal: count('equal'),
      cheapestPlatform:
        count('bms_cheaper') === count('district_cheaper')
          ? 'tie'
          : count('bms_cheaper') > count('district_cheaper')
            ? 'bms'
            : 'district',
    },
    byCity,
    byMovie,
    warnings: [PRICE_COMPARABILITY_WARNING],
  };
}

export default { priceComparison, PRICE_COMPARABILITY_WARNING };
