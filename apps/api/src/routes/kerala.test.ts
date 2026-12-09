import { describe, expect, it } from 'vitest';
import app from '../index';
import { deriveMovieBookingStatus } from '../keralaData';
import { getKeralaDataset, isMovieCatalogRecord } from '../keralaData';

describe('/api/kerala/* production endpoints', () => {
  it('excludes live events from movie records and their showtimes', async () => {
    const dataset = await getKeralaDataset();
    const titles = dataset.movies.map((movie) => movie.title);
    const eventTitles = [
      'Chandigarh Comedy Festival 2026',
      'Fred again.. India Tour 2026',
      'Gaurav Kapoor Presents: BUNTY',
    ];

    for (const title of eventTitles) expect(titles).not.toContain(title);
    expect(isMovieCatalogRecord({ title: 'The Hunger Games: Sunrise on the Reaping', detailUrl: null })).toBe(true);
    expect(dataset.showtimes.every((show) => dataset.movies.some((movie) => movie.id === show.movieId))).toBe(true);
  });

  it('returns health summary with 14 Kerala districts and both platforms', async () => {
    const res = await app.request('http://localhost/api/kerala/health');
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.ok).toBe(true);
    expect(body.timezone).toBe('Asia/Kolkata');
    expect(body.counts.districtsConfigured).toBe(14);
    expect(body.counts.districtsCovered).toBe(14);
    expect(body.counts.activeMovies).toBeGreaterThan(0);
    expect(body.counts.activeTheatres).toBeGreaterThan(0);
    expect(body.counts.activeShowtimes).toBeGreaterThan(0);
    expect(body.sources.bookmyshow.name).toBe('BookMyShow');
    expect(body.sources.district.name).toBe('District by Zomato');
  });

  it('lists all 14 Kerala districts with counts', async () => {
    const res = await app.request('http://localhost/api/kerala/districts');
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.length).toBe(14);
    expect(body.meta.totalDistricts).toBe(14);
    expect(body.meta.operationalDistricts).toBe(14);
    const names = body.data.map((d: any) => d.slug);
    expect(names).toContain('thiruvananthapuram');
    expect(names).toContain('ernakulam');
    expect(names).toContain('idukki');
    expect(names).toContain('kasaragod');
  });

  it('supports district aliases (kochi, triv, thodupuzha) and returns 404 for unknown district', async () => {
    for (const [alias, expectedSlug] of [
      ['kochi', 'ernakulam'],
      ['triv', 'thiruvananthapuram'],
      ['thodupuzha', 'idukki'],
    ]) {
      const res = await app.request(`http://localhost/api/kerala/districts/${alias}`);
      expect(res.status).toBe(200);
      const body = await res.json() as any;
      expect(body.data.district.slug).toBe(expectedSlug);
      expect(body.data.theatres.length).toBeGreaterThan(0);
      expect(body.data.showtimes.length).toBeGreaterThan(0);
    }

    const notFound = await app.request('http://localhost/api/kerala/districts/atlantis');
    expect(notFound.status).toBe(404);
  });

  it('serves district sub-routes for theatres, movies, and showtimes', async () => {
    const [thRes, mvRes, shRes] = await Promise.all([
      app.request('http://localhost/api/kerala/districts/ernakulam/theatres?limit=5&page=1'),
      app.request('http://localhost/api/kerala/districts/ernakulam/movies?limit=5&page=1'),
      app.request('http://localhost/api/kerala/districts/ernakulam/showtimes?limit=10&page=1'),
    ]);
    expect(thRes.status).toBe(200);
    expect(mvRes.status).toBe(200);
    expect(shRes.status).toBe(200);

    const shBody = await shRes.json() as any;
    expect(shBody.pagination.limit).toBe(10);
    expect(shBody.pagination.total).toBeGreaterThan(0);
    expect(shBody.data.length).toBeGreaterThan(0);
  });

  it('filters showtimes by platform (BookMyShow vs District), supports pagination, sorting, and screen attribution', async () => {
    const bmsRes = await app.request('http://localhost/api/kerala/showtimes?platform=bms&limit=15&sort=price_asc&includeExpired=true');
    expect(bmsRes.status).toBe(200);
    const bmsBody = await bmsRes.json() as any;
    expect(bmsBody.data.length).toBeGreaterThan(0);
    for (const s of bmsBody.data) {
      expect(s.platform).toBe('bms');
      expect(s.platformName).toBe('BookMyShow');
      if (s.screenInformationStatus === 'unavailable') {
        expect(s.screen).toBeNull();
        expect(s.screenDisplay).toBe('Not provided by source');
      }
      if (s.bookingUrl) {
        expect(s.bookingUrl.startsWith('http://') || s.bookingUrl.startsWith('https://')).toBe(true);
      }
    }

    const distRes = await app.request('http://localhost/api/kerala/showtimes?platform=district&limit=15&includeExpired=true');
    expect(distRes.status).toBe(200);
    const distBody = await distRes.json() as any;
    expect(distBody.data.length).toBeGreaterThan(0);
    for (const s of distBody.data) {
      expect(s.platform).toBe('district');
      expect(s.platformName).toBe('District');
    }
  });

  it('serves /showtimes/today, /showtimes/tomorrow, and rejects invalid dates', async () => {
    const todayRes = await app.request('http://localhost/api/kerala/showtimes/today?limit=10');
    const tomorrowRes = await app.request('http://localhost/api/kerala/showtimes/tomorrow?limit=10');
    const badRes = await app.request('http://localhost/api/kerala/showtimes?date=not-a-date');

    expect(todayRes.status).toBe(200);
    expect(tomorrowRes.status).toBe(200);
    expect(badRes.status).toBe(400);

    const tomorrowBody = await tomorrowRes.json() as any;
    expect(tomorrowBody.meta.tomorrowDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const s of tomorrowBody.data) {
      expect(s.showDate).toBe(tomorrowBody.meta.tomorrowDate);
    }
  });

  it('serves /movies, /movies/:movieId, /theatres, and /theatres/:theatreId', async () => {
    const [healthRes, moviesRes, theatresRes] = await Promise.all([
      app.request('http://localhost/api/kerala/health'),
      app.request('http://localhost/api/kerala/movies?limit=200&includeExpired=true'),
      app.request('http://localhost/api/kerala/theatres?limit=200&includeExpired=true'),
    ]);
    const health = await healthRes.json() as any;
    expect(moviesRes.status).toBe(200);
    const moviesBody = await moviesRes.json() as any;
    expect(moviesBody.data.length).toBeGreaterThan(0);
    expect(moviesBody.pagination.total).toBe(health.counts.totalMovies);
    const firstMovie = moviesBody.data[0];

    const movieDetailRes = await app.request(`http://localhost/api/kerala/movies/${firstMovie.id}?includeExpired=true`);
    expect(movieDetailRes.status).toBe(200);
    const movieDetail = await movieDetailRes.json() as any;
    expect(movieDetail.data.id).toBe(firstMovie.id);
    expect(movieDetail.data.showtimes.length).toBeGreaterThan(0);

    expect(theatresRes.status).toBe(200);
    const theatresBody = await theatresRes.json() as any;
    expect(theatresBody.data.length).toBeGreaterThan(0);
    expect(theatresBody.pagination.total).toBe(health.counts.totalTheatres);
    const firstTheatre = theatresBody.data[0];

    const theatreDetailRes = await app.request(`http://localhost/api/kerala/theatres/${firstTheatre.id}?includeExpired=true`);
    expect(theatreDetailRes.status).toBe(200);
    const theatreDetail = await theatreDetailRes.json() as any;
    expect(theatreDetail.data.id).toBe(firstTheatre.id);
    expect(theatreDetail.data.showtimes.length).toBeGreaterThan(0);
  });

  it('classifies unreleased movies with open showtimes as advance_booking instead of now_showing', async () => {
    expect(deriveMovieBookingStatus('2026-12-17', '2026-12-17', 72, '2026-12-09')).toBe('advance_booking');
    expect(deriveMovieBookingStatus('2026-12-17', null, 0, '2026-12-09')).toBe('upcoming');
    expect(deriveMovieBookingStatus(null, '2026-12-16', 64, '2026-12-09')).toBe('advance_booking');
    expect(deriveMovieBookingStatus('2026-12-04', '2026-12-09', 50, '2026-12-09')).toBe('now_showing');

    const res = await app.request('http://localhost/api/kerala/movies?q=Doomsday&includeExpired=true');
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.length).toBeGreaterThan(0);
    for (const mv of body.data) {
      expect(mv.status).toBe('advance_booking');
    }
  });
});
