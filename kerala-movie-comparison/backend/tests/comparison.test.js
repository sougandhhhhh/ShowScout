import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { closeDb } from '../src/database/index.js';
import { listTheatres, theatreTotals } from '../src/comparison/theatres.js';
import { listMovies } from '../src/comparison/movies.js';
import { compareShowtimes, showtimeMismatches } from '../src/comparison/showtimes.js';
import { priceComparison } from '../src/comparison/prices.js';
import { platformDifferences } from '../src/comparison/differences.js';
import { dashboardSummary } from '../src/comparison/summary.js';
import { freshDb, makeShow, seedShows } from './helpers.js';

let db;

const DATE = '2026-12-05';

beforeEach(() => {
  db = freshDb();
  seedShows(
    db,
    [
      makeShow({ showDate: DATE, showTime: '18:30', price: 200 }),
      makeShow({ showDate: DATE, showTime: '21:30', price: 200 }),
      makeShow({
        movieName: 'Blue Monsoon',
        language: 'English',
        format: '3D',
        theatreName: 'PVR Lulu Mall',
        city: 'Kochi',
        district: 'Ernakulam',
        showDate: DATE,
        showTime: '10:15',
        price: 320,
      }),
      makeShow({
        movieName: 'Blue Monsoon',
        language: 'English',
        format: '2D',
        theatreName: 'PVR Lulu Mall',
        city: 'Kochi',
        district: 'Ernakulam',
        showDate: DATE,
        showTime: '15:00',
        price: 280,
      }),
      makeShow({
        movieName: 'Night Shift Kochi',
        language: 'English',
        theatreName: 'Shenoys Cineplex',
        city: 'Kochi',
        district: 'Ernakulam',
        showDate: DATE,
        showTime: '22:30',
        price: 260,
      }),
      makeShow({
        movieName: 'Oru Koottam',
        theatreName: 'Ragam Cinema',
        city: 'Thrissur',
        district: 'Thrissur',
        showDate: DATE,
        showTime: '14:00',
        price: 160,
      }),
    ],
    [
      makeShow({ showDate: DATE, showTime: '18:30', price: 210 }),
      makeShow({ showDate: DATE, showTime: '19:30', price: 210 }),
      makeShow({
        movieName: 'Blue Monsoon',
        language: 'English',
        format: '3D',
        theatreName: 'PVR Lulu Mall',
        city: 'Kochi',
        district: 'Ernakulam',
        showDate: DATE,
        showTime: '10:15',
        price: 310,
      }),
      makeShow({
        movieName: 'Blue Monsoon',
        language: 'English',
        format: '3D',
        theatreName: 'PVR Lulu Mall',
        city: 'Kochi',
        district: 'Ernakulam',
        showDate: DATE,
        showTime: '15:00',
        price: 310,
      }),
      makeShow({
        movieName: 'Oru Koottam',
        theatreName: 'Ragam Cinema',
        city: 'Thrissur',
        district: 'Thrissur',
        showDate: DATE,
        showTime: '15:00',
        price: 165,
      }),
    ],
  );
});

afterEach(() => {
  closeDb();
});

test('theatre totals identify common and exclusive theatres', () => {
  const totals = theatreTotals(db);
  assert.equal(totals.total, 4);
  assert.equal(totals.common, 3);
  assert.equal(totals.bmsOnly, 1);
  assert.equal(totals.districtOnly, 0);

  const bmsOnly = listTheatres(db, { matchingStatus: 'bms_only', date: 'all' });
  assert.equal(bmsOnly.items.length, 1);
  assert.equal(bmsOnly.items[0].theatre, 'Shenoys Cineplex');
});

test('theatre filters combine district, platform and search', () => {
  const ernakulam = listTheatres(db, { district: 'Ernakulam', date: 'all' });
  assert.equal(ernakulam.items.length, 2);

  const search = listTheatres(db, { search: 'ragam', date: 'all' });
  assert.equal(search.items.length, 1);
  assert.equal(search.items[0].theatre, 'Ragam Cinema');

  const bms = listTheatres(db, { platform: 'bms', date: 'all' });
  assert.ok(bms.items.every((item) => item.onBms));
});

test('movie comparison counts theatres and showtimes per platform', () => {
  const { items } = listMovies(db, { date: 'all', sort: 'name' });
  const blue = items.find((row) => row.movie === 'Blue Monsoon');
  assert.equal(blue.bmsTheatres, 1);
  assert.equal(blue.districtTheatres, 1);
  assert.equal(blue.bmsShowtimes, 2);
  assert.equal(blue.districtShowtimes, 2);
  assert.equal(blue.status, 'both');

  const night = items.find((row) => row.movie === 'Night Shift Kochi');
  assert.equal(night.status, 'bms_only');
});

test('showtime pairing requires identical time, language and format', () => {
  const { items, pagination } = compareShowtimes(db, { date: 'all', pageSize: 100 });
  const both = items.filter((row) => row.status === 'both');
  assert.equal(both.length, 2, '18:30 Malayalam 2D and 10:15 English 3D pair');

  const priceRow = both.find((row) => row.time === '18:30');
  assert.equal(priceRow.bms.price, 200);
  assert.equal(priceRow.district.price, 210);
  assert.equal(priceRow.priceDiff, -10);
  assert.equal(priceRow.cheapest, 'bms');

  // 15:00 exists on both platforms for Blue Monsoon but as 2D vs 3D - never paired.
  const blueAtFifteen = items.filter((row) => row.time === '15:00' && row.movie === 'Blue Monsoon');
  assert.equal(blueAtFifteen.length, 2);
  assert.ok(blueAtFifteen.every((row) => row.status !== 'both'));
  assert.deepEqual(blueAtFifteen.map((row) => row.format).sort(), ['2D', '3D']);
  assert.equal(pagination.total, items.length);
});

test('showtime mismatch groups detect different schedules at the same theatre', () => {
  const mismatches = showtimeMismatches(db, { date: 'all' });
  assert.equal(mismatches.length, 1);
  assert.equal(mismatches[0].movie, 'Oru Koottam');
  assert.deepEqual(mismatches[0].bmsTimes, ['14:00']);
  assert.deepEqual(mismatches[0].districtTimes, ['15:00']);
});

test('price comparison computes absolute and percentage differences', () => {
  const data = priceComparison(db, { date: 'all', pageSize: 50 });
  assert.equal(data.summary.pairs, 2);
  assert.equal(data.summary.bmsCheaper, 1);
  assert.equal(data.summary.districtCheaper, 1);

  const blue = data.items.find((row) => row.movie === 'Blue Monsoon');
  assert.equal(blue.difference, 10);
  assert.equal(blue.cheapest, 'district');
  assert.ok(Math.abs(blue.percentDifference - 3.23) < 0.01);
  assert.equal(blue.absoluteDifference, 10);
  assert.ok(data.warnings[0].includes('convenience fees'));

  assert.equal(data.byCity.length, 2);
});

test('platform differences cover theatres, movies and showtime counts', () => {
  const data = platformDifferences(db, { date: 'all' });
  assert.equal(data.theatres.bmsOnly.length, 1);
  assert.equal(data.movies.bmsOnly.length, 1);
  assert.equal(data.movies.districtOnly.length, 0);
  assert.equal(data.showtimes.mismatches.length, 1);
  assert.equal(data.showtimes.bmsOnlyCount + data.showtimes.districtOnlyCount + data.showtimes.commonCount, 9);
});

test('dashboard summary aggregates totals and reports demo mode', () => {
  const summary = dashboardSummary(db);
  assert.equal(summary.dataMode, 'demo');
  assert.equal(summary.totals.theatres, 4);
  assert.equal(summary.totals.movies, 4);
  assert.equal(summary.totals.districts, 14);
  assert.equal(summary.theatres.common, 3);
  assert.equal(summary.charts.platformCoverage.length, 2);
  assert.ok(summary.dataNotice.includes('DEMO DATA'));
});
