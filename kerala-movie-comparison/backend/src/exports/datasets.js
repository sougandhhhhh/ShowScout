import { getDb } from '../database/index.js';
import { listMovies } from '../comparison/movies.js';
import { listTheatres } from '../comparison/theatres.js';
import { compareShowtimes, listShowtimes } from '../comparison/showtimes.js';
import { priceComparison } from '../comparison/prices.js';
import { platformDifferences } from '../comparison/differences.js';

const PAGE_LIMIT = 200;
const MAX_PAGES = 50;

async function collectAll(fetcher, query, pick) {
  const rows = [];
  let page = 1;
  let totalPages = 1;
  do {
    const result = fetcher({ ...query, page, pageSize: PAGE_LIMIT });
    totalPages = result.pagination.totalPages;
    rows.push(...pick(result));
    page += 1;
  } while (page <= totalPages && page <= MAX_PAGES);
  return rows;
}

const columns = (definition) => definition;

const DATASETS = {
  movies: {
    label: 'Movies',
    columns: columns([
      { key: 'movie', label: 'Movie', width: 28 },
      { key: 'language', label: 'Language', width: 14 },
      { key: 'platforms', label: 'Platforms', width: 22 },
      { key: 'theatres', label: 'Theatres', width: 10 },
      { key: 'showtimes', label: 'Showtimes', width: 12 },
      { key: 'cities', label: 'Cities', width: 40 },
      { key: 'minPrice', label: 'Min price (INR)', width: 16 },
      { key: 'maxPrice', label: 'Max price (INR)', width: 16 },
      { key: 'status', label: 'Availability', width: 16 },
    ]),
    async rows(database, query) {
      const rows = await collectAll((q) => listMovies(database, q), query, (result) => result.items);
      return rows.map((row) => ({
        movie: row.movie,
        language: row.language || '',
        platforms: row.platforms.map((code) => (code === 'bms' ? 'BookMyShow' : 'District')).join(' + '),
        theatres: row.theatres,
        showtimes: row.showtimes,
        cities: row.cities.join(', '),
        minPrice: row.minPrice ?? '',
        maxPrice: row.maxPrice ?? '',
        status: row.status,
      }));
    },
  },

  theatres: {
    label: 'Theatres',
    columns: columns([
      { key: 'theatre', label: 'Theatre', width: 34 },
      { key: 'city', label: 'City', width: 20 },
      { key: 'district', label: 'District', width: 20 },
      { key: 'bms', label: 'BookMyShow', width: 14 },
      { key: 'district_platform', label: 'District', width: 12 },
      { key: 'confidence', label: 'Match confidence (%)', width: 20 },
      { key: 'matchingStatus', label: 'Matching status', width: 20 },
      { key: 'showtimes', label: 'Showtimes', width: 12 },
      { key: 'lastUpdated', label: 'Last updated', width: 26 },
    ]),
    async rows(database, query) {
      const rows = await collectAll((q) => listTheatres(database, q), query, (result) => result.items);
      return rows.map((row) => ({
        theatre: row.theatre,
        city: row.city,
        district: row.district,
        bms: row.onBms ? 'Yes' : 'No',
        district_platform: row.onDistrict ? 'Yes' : 'No',
        confidence: row.confidence,
        matchingStatus: row.matchingStatus,
        showtimes: row.showtimes,
        lastUpdated: row.lastUpdated || '',
      }));
    },
  },

  showtimes: {
    label: 'Showtimes',
    columns: columns([
      { key: 'movie', label: 'Movie', width: 28 },
      { key: 'theatre', label: 'Theatre', width: 30 },
      { key: 'city', label: 'City', width: 18 },
      { key: 'district', label: 'District', width: 18 },
      { key: 'date', label: 'Date', width: 13 },
      { key: 'time', label: 'Time', width: 9 },
      { key: 'platform', label: 'Platform', width: 14 },
      { key: 'language', label: 'Language', width: 13 },
      { key: 'format', label: 'Format', width: 10 },
      { key: 'price', label: 'Price (INR)', width: 12 },
      { key: 'seats', label: 'Seat availability', width: 18 },
      { key: 'bookingUrl', label: 'Booking URL', width: 40 },
    ]),
    async rows(database, query) {
      const rows = await collectAll((q) => listShowtimes(database, q), query, (result) => result.items);
      return rows.map((row) => ({
        movie: row.movie,
        theatre: row.theatre,
        city: row.city,
        district: row.district,
        date: row.date,
        time: row.time,
        platform: row.platform === 'bms' ? 'BookMyShow' : 'District',
        language: row.language || '',
        format: row.format || '',
        price: row.price ?? '',
        seats: row.seatAvailability || '',
        bookingUrl: row.bookingUrl || '',
      }));
    },
  },

  'showtime-comparison': {
    label: 'Showtime comparison',
    columns: columns([
      { key: 'movie', label: 'Movie', width: 28 },
      { key: 'theatre', label: 'Theatre', width: 30 },
      { key: 'city', label: 'City', width: 18 },
      { key: 'date', label: 'Date', width: 13 },
      { key: 'time', label: 'Time', width: 9 },
      { key: 'bmsPrice', label: 'BMS price', width: 12 },
      { key: 'districtPrice', label: 'District price', width: 14 },
      { key: 'difference', label: 'Difference', width: 12 },
      { key: 'status', label: 'Availability', width: 16 },
    ]),
    async rows(database, query) {
      const rows = await collectAll((q) => compareShowtimes(database, q), query, (result) => result.items);
      return rows.map((row) => ({
        movie: row.movie,
        theatre: row.theatre,
        city: row.city,
        date: row.date,
        time: row.time,
        bmsPrice: row.bms?.price ?? '',
        districtPrice: row.district?.price ?? '',
        difference: row.priceDiff ?? '',
        status: row.status,
      }));
    },
  },

  prices: {
    label: 'Price comparison',
    columns: columns([
      { key: 'movie', label: 'Movie', width: 28 },
      { key: 'theatre', label: 'Theatre', width: 30 },
      { key: 'city', label: 'City', width: 18 },
      { key: 'date', label: 'Date', width: 13 },
      { key: 'time', label: 'Time', width: 9 },
      { key: 'bmsPrice', label: 'BMS price', width: 12 },
      { key: 'districtPrice', label: 'District price', width: 14 },
      { key: 'difference', label: 'Difference', width: 12 },
      { key: 'percent', label: 'Difference %', width: 12 },
      { key: 'cheapest', label: 'Cheapest', width: 12 },
    ]),
    async rows(database, query) {
      const rows = await collectAll((q) => priceComparison(database, q), query, (result) => result.items);
      return rows.map((row) => ({
        movie: row.movie,
        theatre: row.theatre,
        city: row.city,
        date: row.date,
        time: row.time,
        bmsPrice: row.bmsPrice ?? '',
        districtPrice: row.districtPrice ?? '',
        difference: row.difference ?? '',
        percent: row.percentDifference ?? '',
        cheapest: row.cheapest === 'bms' ? 'BookMyShow' : row.cheapest === 'district' ? 'District' : 'Equal',
      }));
    },
  },

  differences: {
    label: 'Platform differences',
    columns: columns([
      { key: 'type', label: 'Type', width: 22 },
      { key: 'name', label: 'Name', width: 34 },
      { key: 'city', label: 'City', width: 18 },
      { key: 'district', label: 'District', width: 18 },
      { key: 'platform', label: 'Exclusive to', width: 16 },
      { key: 'detail', label: 'Detail', width: 44 },
    ]),
    async rows(database, query) {
      const data = platformDifferences(database, query);
      const rows = [];
      for (const theatre of data.theatres.bmsOnly) {
        rows.push({ type: 'Theatre', name: theatre.theatre, city: theatre.city, district: theatre.district, platform: 'BookMyShow', detail: `${theatre.showtimes} showtimes` });
      }
      for (const theatre of data.theatres.districtOnly) {
        rows.push({ type: 'Theatre', name: theatre.theatre, city: theatre.city, district: theatre.district, platform: 'District', detail: `${theatre.showtimes} showtimes` });
      }
      for (const movie of data.movies.bmsOnly) {
        rows.push({ type: 'Movie', name: movie.movie, city: movie.cities.join(', '), district: '', platform: 'BookMyShow', detail: `${movie.showtimes} showtimes` });
      }
      for (const movie of data.movies.districtOnly) {
        rows.push({ type: 'Movie', name: movie.movie, city: movie.cities.join(', '), district: '', platform: 'District', detail: `${movie.showtimes} showtimes` });
      }
      for (const mismatch of data.showtimes.mismatches) {
        rows.push({
          type: 'Different showtimes',
          name: `${mismatch.movie} @ ${mismatch.theatre}`,
          city: mismatch.city,
          district: mismatch.district,
          platform: 'Both',
          detail: `BMS ${mismatch.bmsTimes.join(', ')} vs District ${mismatch.districtTimes.join(', ')}`,
        });
      }
      return rows;
    },
  },

  history: {
    label: 'Collection history',
    columns: columns([
      { key: 'id', label: 'Run', width: 8 },
      { key: 'platform', label: 'Platform', width: 14 },
      { key: 'trigger', label: 'Trigger', width: 12 },
      { key: 'status', label: 'Status', width: 12 },
      { key: 'dataMode', label: 'Data mode', width: 12 },
      { key: 'startedAt', label: 'Started', width: 26 },
      { key: 'finishedAt', label: 'Finished', width: 26 },
      { key: 'fetched', label: 'Fetched', width: 10 },
      { key: 'inserted', label: 'Inserted', width: 10 },
      { key: 'updated', label: 'Updated', width: 10 },
      { key: 'skipped', label: 'Skipped', width: 10 },
      { key: 'failed', label: 'Failed', width: 10 },
      { key: 'error', label: 'Error', width: 50 },
    ]),
    async rows(database, query) {
      const clauses = [];
      const params = [];
      if (query.platform) {
        clauses.push('p.code = ?');
        params.push(query.platform);
      }
      if (query.status) {
        clauses.push('r.status = ?');
        params.push(query.status);
      }
      const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
      const rows = database
        .prepare(
          `SELECT r.*, p.code AS platform FROM collection_runs r
           JOIN platforms p ON p.id = r.platform_id ${where}
           ORDER BY r.started_at DESC LIMIT 1000`,
        )
        .all(...params);
      return rows.map((row) => ({
        id: row.id,
        platform: row.platform === 'bms' ? 'BookMyShow' : 'District',
        trigger: row.trigger,
        status: row.status,
        dataMode: row.data_mode,
        startedAt: row.started_at,
        finishedAt: row.finished_at || '',
        fetched: row.records_fetched,
        inserted: row.records_inserted,
        updated: row.records_updated,
        skipped: row.records_skipped,
        failed: row.records_failed,
        error: row.error_summary || '',
      }));
    },
  },
};

export const datasetNames = Object.keys(DATASETS);

export function buildDataset(dataset, query = {}, database = getDb()) {
  const definition = DATASETS[dataset];
  if (!definition) {
    const error = new Error(`Unknown dataset "${dataset}". Available: ${datasetNames.join(', ')}`);
    error.status = 400;
    throw error;
  }
  return definition.rows(database, query).then((rows) => ({
    dataset,
    label: definition.label,
    columns: definition.columns,
    rows,
  }));
}

export default { buildDataset, datasetNames };
