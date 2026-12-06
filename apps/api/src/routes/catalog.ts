import { Hono } from 'hono';
import type { Env } from '../../../../packages/db/types';
import { hasVerifiedTheatreLocation } from '../../../../packages/shared/src/index';
import { demoMovies, createDistrictTheatres, getDistrictMapCenter } from '../../../../packages/providers/src/demo';
import {
  SNAPSHOT_GENERATED_AT,
  hasDistrictSnapshot,
  snapshotCities,
  snapshotCoverage,
  snapshotDistrictPage,
  snapshotMovieById,
  snapshotMoviesForCity,
  snapshotShowById,
  snapshotTheatresForCityMovie,
} from '../../../../packages/providers/src/districtSnapshot';
import { enrichMoviesWithOrca } from '../../../../packages/providers/src/orcaMcp';
import { enrichMoviesWithTmdb, resolveTmdbKey } from '../../../../packages/providers/src/tmdbPosters';
import { memoryIngestStore } from './ingest';

const catalog = new Hono<{ Bindings: Env }>();

function isoIndia(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(date);
}

// GET /api/v1/cities — list active cities (movie-first entry point)
catalog.get('/cities', async (c) => {
  const db = c.env?.DB;
  if (db) {
    try {
      const { results } = await db.prepare('SELECT * FROM cities WHERE is_active = 1 ORDER BY name').all();
      return c.json({ data: results ?? [], source: 'd1', lastUpdatedAt: new Date().toISOString() });
    } catch {
      // Fall through to memory/demo if D1 table doesn't exist yet (migrations not applied).
    }
  }
  if (memoryIngestStore.cities.size > 0) {
    return c.json({ data: Array.from(memoryIngestStore.cities.values()), source: 'live-memory', lastUpdatedAt: new Date().toISOString() });
  }
  // Cities the collector currently covers, from committed District listings.
  const liveCities = snapshotCities();
  if (liveCities.length) {
    return c.json({
      data: liveCities.map((city) => ({
        id: `city-${city.slug}`,
        name: city.name,
        slug: city.slug,
        state: 'Kerala',
        district: city.district,
        aliases: city.citySlugs ?? city.aliases ?? [],
        isActive: true,
      })),
      source: 'district',
      lastUpdatedAt: SNAPSHOT_GENERATED_AT,
    });
  }
  return c.json({ data: [{ id: 'reg-kochi', name: 'Kochi', slug: 'kochi', state: 'Kerala', district: 'Ernakulam', lat: 9.9312, lng: 76.2673, isActive: true }], source: 'demo', lastUpdatedAt: new Date().toISOString() });
});

// GET /api/v1/cities/:slug/movies — movies showing in a city
catalog.get('/cities/:slug/movies', async (c) => {
  const slug = c.req.param('slug');
  const db = c.env.DB;
  const now = new Date();

  if (db) {
    try {
      // Movies that have at least one future, non-cancelled show in this city's theatres.
      const { results } = await db.prepare(
        `SELECT DISTINCT m.id, m.title, m.slug, m.languages_json, m.status, m.source, m.data_quality, m.last_updated_at
         FROM movies m
         JOIN shows s ON s.movie_id = m.id
         JOIN theatres t ON t.id = s.theatre_id
         JOIN cities ci ON ci.slug = ?
         WHERE s.status != 'cancelled'
           AND datetime(s.starts_at) > datetime(?)
           AND t.region_id = (SELECT id FROM regions WHERE city = ci.name LIMIT 1)
         ORDER BY m.title`
      ).bind(slug, isoIndia(now)).all();
      const movies = (results ?? []).map((row: any) => ({
        id: row.id,
        title: row.title,
        slug: row.slug,
        language: (JSON.parse(row.languages_json ?? '[]') as string[])[0] ?? 'Not provided',
        status: row.status,
        source: row.source,
        dataQuality: row.data_quality,
        lastUpdatedAt: row.last_updated_at,
      }));
      return c.json({ data: movies, source: 'd1', lastUpdatedAt: new Date().toISOString() });
    } catch {
      // Fall through to demo.
    }
  }

  // Live District listings for the cities the collector covers, with TMDB artwork.
  const liveMovies = snapshotMoviesForCity(slug);
  if (liveMovies !== null) {
    const orcaEnriched = liveMovies.length ? await enrichMoviesWithOrca(liveMovies) : [];
    const enriched = orcaEnriched.length
      ? await enrichMoviesWithTmdb(orcaEnriched, resolveTmdbKey(c.env as unknown as Record<string, unknown>))
      : [];
    const districtView = snapshotDistrictPage(slug);
    return c.json({
      data: enriched.map((movie) => ({
        id: movie.id,
        title: movie.title,
        rawTitles: movie.rawTitles ?? [movie.title],
        slug: movie.slug,
        language: movie.languages[0] ?? 'Not provided',
        languages: movie.languages,
        status: movie.status,
        genres: movie.genres ?? [],
        posterUrl: movie.posterUrl,
        releaseDate: movie.releaseDate,
        runtimeMinutes: movie.runtimeMinutes,
        voteAverage: movie.voteAverage,
        source: movie.source,
        dataQuality: movie.dataQuality,
        lastUpdatedAt: movie.lastUpdatedAt,
      })),
      district: districtView,
      source: 'district',
      lastUpdatedAt: SNAPSHOT_GENERATED_AT,
    });
  }

  // Demo fallback: return demo movies tagged to the requested city.
  const demoCitySlug = slug === 'kochi' || slug === 'ernakulam' ? 'kochi' : slug;
  const isKochi = demoCitySlug === 'kochi';
  return c.json({
    data: isKochi ? demoMovies : [],
    source: 'demo',
    lastUpdatedAt: new Date().toISOString(),
    note: isKochi ? undefined : 'Live data appears after a feed is ingested for this city.',
  });
});

// GET /api/v1/cities/:slug/movies/:movieSlug/theatres — theatres with shows for a movie
catalog.get('/cities/:slug/movies/:movieSlug/theatres', async (c) => {
  const { slug, movieSlug } = c.req.param();
  const date = c.req.query('date') ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const db = c.env.DB;
  const now = new Date();

  if (db) {
    try {
      const { results } = await db.prepare(
        `SELECT t.id, t.name, t.slug, t.address, t.lat, t.lng, t.location_source, t.location_verification_status, t.last_location_verified_at, t.rating, t.formats_json, t.source, t.data_quality, t.last_updated_at,
                 s.id AS show_id, s.starts_at, s.language, s.format, s.screen, s.status, s.last_updated_at AS show_updated_at,
                 p.id AS price_id, p.category, p.price_paise, p.total_paise, p.fetched_at
         FROM theatres t
         JOIN shows s ON s.theatre_id = t.id
         JOIN movies m ON m.id = s.movie_id
         LEFT JOIN show_prices p ON p.show_id = s.id
         JOIN cities ci ON ci.slug = ?
         WHERE m.slug = ?
           AND t.region_id = ('reg-' || ci.slug)
           AND s.status != 'cancelled'
           AND datetime(s.starts_at) >= datetime(?, 'start of day')
           AND datetime(s.starts_at) < datetime(?, 'start of day', '+1 day')
         ORDER BY t.name, s.starts_at, p.category`
      )
        .bind(slug, movieSlug, `${date} 00:00:00`, `${date} 00:00:00`)
        .all();

      const rows = results ?? [];
      const theatresMap = new Map<string, any>();
      for (const row of rows) {
        if (!theatresMap.has(row.id)) {
          theatresMap.set(row.id, {
            id: row.id,
            name: row.name,
            slug: row.slug,
            address: row.address,
            lat: row.lat,
            lng: row.lng,
            locationSource: row.location_source,
            locationVerificationStatus: row.location_verification_status,
            lastLocationVerifiedAt: row.last_location_verified_at,
            mapLocationVerified: hasVerifiedTheatreLocation({
              lat: row.lat,
              lng: row.lng,
              locationSource: row.location_source,
              locationVerificationStatus: row.location_verification_status,
              lastLocationVerifiedAt: row.last_location_verified_at,
            }),
            rating: row.rating,
            formats: JSON.parse(row.formats_json ?? '[]'),
            source: row.source,
            dataQuality: row.data_quality,
            lastUpdatedAt: row.last_updated_at,
            shows: [],
          });
        }
        const theatre = theatresMap.get(row.id);
        const existingShow = theatre.shows.find((s: any) => s.id === row.show_id);
        if (!existingShow) {
          theatre.shows.push({
            id: row.show_id,
            startsAt: row.starts_at,
            language: row.language,
            format: row.format,
            screen: row.screen,
            status: row.status,
            priceFromPaise: row.price_from_paise,
            availableSeats: row.available_seats,
            lastUpdatedAt: row.show_updated_at,
            prices: [],
          });
        }
        const show = theatre.shows.find((s: any) => s.id === row.show_id);
        if (row.price_id && !show.prices.some((p: any) => p.category === row.category)) {
          show.prices.push({
            id: row.price_id,
            category: row.category,
            price: row.price_paise / 100,
            total: row.total_paise / 100,
            fetchedAt: row.fetched_at,
          });
        }
      }

      return c.json({
        data: Array.from(theatresMap.values()),
        source: 'd1',
        lastUpdatedAt: new Date().toISOString(),
        date,
      });
    } catch {
      // Fall through to demo.
    }
  }

  // Live District showtimes for the requested city, movie and date.
  const liveTheatres = snapshotTheatresForCityMovie(slug, movieSlug, date);
  if (liveTheatres) {
    return c.json({
      data: liveTheatres.map((theatre) => ({
        ...theatre,
        shows: theatre.shows.map((show) => ({
          ...show,
          screen: (show as { screen?: string }).screen || 'Screen 1',
          prices: [{ category: 'Listed price', price: show.priceFromPaise / 100, total: show.priceFromPaise / 100, fetchedAt: show.lastUpdatedAt }],
        })),
      })),
      source: 'district',
      lastUpdatedAt: SNAPSHOT_GENERATED_AT,
      date,
    });
  }

  // Demo fallback for all 14 Kerala districts.
  const districtSlug = slug === 'kochi' ? 'ernakulam' : slug;
  const [lat, lng] = getDistrictMapCenter(districtSlug);
  const theatres = createDistrictTheatres({ id: `reg-${districtSlug}`, state: 'Kerala', district: slug, city: slug, slug: districtSlug, lat, lng, isActive: true });
  const movie = demoMovies.find((m) => m.slug === movieSlug);
  if (!movie) {
    return c.json({ error: { code: 'NOT_FOUND', message: 'Movie not found' } }, 404);
  }
  const result = theatres.map((theatre) => ({
    ...theatre,
    shows: theatre.shows.filter((s) => s.movieId === movie.id && s.startsAt.startsWith(date)).map((s) => ({
      id: s.id,
      startsAt: s.startsAt,
      language: s.language,
      format: s.format,
      screen: (s as { screen?: string }).screen || 'Screen 1',
      status: s.status,
      priceFromPaise: s.priceFromPaise,
      availableSeats: s.availableSeats,
      prices: [{ category: 'Standard', price: s.priceFromPaise / 100, total: s.priceFromPaise / 100, fetchedAt: s.lastUpdatedAt }],
    })),
  }));
  return c.json({ data: result, source: 'demo', lastUpdatedAt: new Date().toISOString(), date });
});

// GET /api/v1/shows/:id — show detail with seat categories and prices
catalog.get('/shows/:id', async (c) => {
  const showId = c.req.param('id');
  const db = c.env.DB;

  if (db) {
    try {
      const show = await db.prepare(
        `SELECT s.id, s.movie_id, s.theatre_id, s.starts_at, s.language, s.format, s.screen, s.status, s.source, s.data_quality, s.last_updated_at,
                 m.title AS movie_title, m.slug AS movie_slug,
                 t.name AS theatre_name, t.slug AS theatre_slug, t.address AS theatre_address
         FROM shows s
         JOIN movies m ON m.id = s.movie_id
         JOIN theatres t ON t.id = s.theatre_id
         WHERE s.id = ?`
      ).bind(showId).first();

      if (!show) {
        return c.json({ error: { code: 'NOT_FOUND', message: 'Show not found' } }, 404);
      }

      const prices = await db.prepare(
        `SELECT id, category, price_paise, total_paise, fetched_at FROM show_prices WHERE show_id = ? ORDER BY category`
      ).bind(showId).all();

      return c.json({
        data: {
          id: show.id,
          movie: { title: show.movie_title, slug: show.movie_slug },
          theatre: { name: show.theatre_name, slug: show.theatre_slug, address: show.theatre_address },
          startsAt: show.starts_at,
          language: show.language,
          format: show.format,
          screen: show.screen,
          status: show.status,
          source: show.source,
          dataQuality: show.data_quality,
          lastUpdatedAt: show.last_updated_at,
          prices: (prices.results ?? []).map((p: any) => ({
            id: p.id,
            category: p.category,
            price: p.price_paise / 100,
            total: p.total_paise / 100,
            fetchedAt: p.fetched_at,
          })),
        },
        source: 'd1',
        lastUpdatedAt: new Date().toISOString(),
      });
    } catch {
      // Fall through to snapshot/demo/not found.
    }
  }

  // Live District show, from the committed snapshot.
  const liveShow = snapshotShowById(showId);
  if (liveShow) {
    const movie = snapshotMovieById(liveShow.show.movieId);
    return c.json({
      data: {
        id: liveShow.show.id,
        movie: { title: movie?.title ?? 'Now showing', slug: movie?.slug ?? '' },
        theatre: { name: liveShow.theatre.name, slug: liveShow.theatre.slug, address: liveShow.theatre.address },
        startsAt: liveShow.show.startsAt,
        language: liveShow.show.language,
        format: liveShow.show.format,
        screen: 'Screen 1',
        status: liveShow.show.status,
        availableSeats: liveShow.show.availableSeats,
        source: liveShow.show.source,
        dataQuality: liveShow.show.dataQuality,
        lastUpdatedAt: liveShow.show.lastUpdatedAt,
        prices: [
          {
            category: 'Listed price',
            price: liveShow.show.priceFromPaise / 100,
            total: liveShow.show.priceFromPaise / 100,
            fetchedAt: liveShow.show.lastUpdatedAt,
          },
        ],
      },
      source: 'district',
      lastUpdatedAt: SNAPSHOT_GENERATED_AT,
    });
  }

  return c.json({ error: { code: 'NOT_FOUND', message: 'Show not found' } }, 404);
});

export default catalog;
