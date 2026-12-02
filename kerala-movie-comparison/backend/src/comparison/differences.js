import { parseFilters } from './common.js';
import { listMovies, movieTotals } from './movies.js';
import { listTheatres, theatreTotals } from './theatres.js';
import { showtimeMismatches, showtimeStatusCounts } from './showtimes.js';

/**
 * Everything that exists on one platform but not the other, plus the
 * "same theatre, different showtimes" groups.
 */
export function platformDifferences(database, query = {}) {
  const filters = parseFilters(query);
  const baseQuery = { ...query, page: 1, pageSize: Math.min(filters.pageSize, 100) };

  const bmsTheatres = listTheatres(database, { ...baseQuery, matchingStatus: 'bms_only' });
  const districtTheatres = listTheatres(database, { ...baseQuery, matchingStatus: 'district_only' });
  const bmsMovies = listMovies(database, { ...baseQuery, status: 'bms_only' });
  const districtMovies = listMovies(database, { ...baseQuery, status: 'district_only' });

  const theatreCounts = theatreTotals(database);
  const movieCounts = movieTotals(database);
  const showtimeCounts = showtimeStatusCounts(database, query);
  const mismatches = showtimeMismatches(database, { ...query, date: query.date || 'upcoming', pageSize: 200 });

  return {
    generatedAt: new Date().toISOString(),
    filters: {
      district: filters.district || null,
      city: filters.city || null,
      search: filters.search || null,
      date: filters.date || 'upcoming',
    },
    theatres: {
      bmsOnly: bmsTheatres.items,
      districtOnly: districtTheatres.items,
      counts: {
        bmsOnly: theatreCounts.bmsOnly,
        districtOnly: theatreCounts.districtOnly,
        common: theatreCounts.common,
      },
    },
    movies: {
      bmsOnly: bmsMovies.items,
      districtOnly: districtMovies.items,
      counts: {
        bmsOnly: movieCounts.bmsOnly,
        districtOnly: movieCounts.districtOnly,
        common: movieCounts.common,
      },
    },
    showtimes: {
      bmsOnlyCount: showtimeCounts.bmsOnly,
      districtOnlyCount: showtimeCounts.districtOnly,
      commonCount: showtimeCounts.both,
      mismatches,
    },
  };
}

export default { platformDifferences };
