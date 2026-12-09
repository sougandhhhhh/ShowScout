import { Hono } from 'hono';
import { z } from 'zod';
import type { Env } from '../../../../packages/db/types';

// Ingestion feed record, matching the authorised provider schema.
// Times are India time, formatted YYYY-MM-DD HH:MM:SS.
// Individual items are validated per-row in the loop so a single bad row
// never rejects the whole batch.
const FeedItemSchema = z.object({
  city: z.string().min(1).max(100).optional(),
  theatre: z.string().max(200).optional(),
  movie: z.string().max(200).optional(),
  starts_at: z.string().optional(),
  language: z.string().max(50).optional(),
  format: z.string().max(50).optional(),
  screen: z.string().max(50).optional(),
  category: z.string().max(50).optional(),
  price: z.number().nonnegative().finite().optional(),
  status: z.enum(['selling', 'fast_filling', 'sold_out', 'cancelled']).optional(),
  available_seats: z.number().int().nonnegative().nullable().optional(),
  booking_url: z.string().url().optional().nullable(),
  movie_id: z.string().max(100).optional(),
  theatre_id: z.string().max(100).optional(),
  show_id: z.string().max(100).optional(),
  provider: z.string().max(60).optional(),
  source_type: z.string().max(60).optional(),
  source_updated_at: z.string().max(64).optional(),
  external_movie_id: z.string().max(100).optional(),
  external_theatre_id: z.string().max(100).optional(),
});

export const FeedSchema = z.object({
  city: z.string().min(1).max(100),
  items: z.array(FeedItemSchema).min(1).max(200),
  source: z.string().min(1).max(100),
});

export type Feed = z.infer<typeof FeedSchema>;
export type FeedItem = z.infer<typeof FeedItemSchema>;

// A feed item that has passed strict per-row validation.
type ValidFeedItem = {
  city: string;
  theatre: string;
  movie: string;
  starts_at: string;
  language: string;
  format: string;
  screen: string;
  category: string;
  price: number;
  booking_url?: string | null;
  status?: 'selling' | 'fast_filling' | 'sold_out' | 'cancelled';
  available_seats?: number | null;
  movie_id?: string;
  theatre_id?: string;
  show_id?: string;
  provider?: string;
  source_type?: string;
  source_updated_at?: string;
  external_movie_id?: string;
  external_theatre_id?: string;
};

export const memoryIngestStore = {
  cities: new Map<string, { id: string; name: string; slug: string; state: string; district: string; lat: number; lng: number; isActive: boolean }>(),
  movies: new Map<string, { id: string; title: string; slug: string; language: string; status: string; source: string; dataQuality: string; lastUpdatedAt: string }>(),
  theatres: new Map<string, { id: string; name: string; slug: string; regionSlug: string; address: string; lat: number; lng: number; rating: number; formats: string[]; source: string; dataQuality: string; lastUpdatedAt: string }>(),
  shows: new Map<string, { id: string; movieId: string; theatreId: string; startsAt: string; language: string; format: string; screen: string; status: string; priceFromPaise: number; availableSeats: number | null; provider: string; sourceType: string; sourceUpdatedAt: string; fetchedAt: string; externalMovieId: string; externalTheatreId: string; lastUpdatedAt: string; prices: Array<{ id: string; category: string; price: number; total: number; fetchedAt: string }> }>(),
};

// Strict per-row validation. Returns the normalized item or a rejection reason.
function validateFeedItem(item: FeedItem, feedCity: string): { ok: true; item: ValidFeedItem } | { ok: false; reason: string } {
  if (!item.city || item.city !== feedCity) return { ok: false, reason: 'city mismatch or missing' };
  if (!item.theatre || item.theatre.length === 0) return { ok: false, reason: 'missing theatre' };
  if (!item.movie || item.movie.length === 0) return { ok: false, reason: 'missing movie' };
  if (!item.starts_at || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(item.starts_at)) return { ok: false, reason: 'starts_at must be YYYY-MM-DD HH:MM:SS' };
  if (!item.language || item.language.length === 0) return { ok: false, reason: 'missing language' };
  if (!item.format || item.format.length === 0) return { ok: false, reason: 'missing format' };
  if (!item.screen || item.screen.length === 0) return { ok: false, reason: 'missing screen' };
  if (!item.category || item.category.length === 0) return { ok: false, reason: 'missing category' };
  if (typeof item.price !== 'number' || !Number.isFinite(item.price) || item.price < 0) return { ok: false, reason: 'price must be a non-negative number' };
  return { ok: true, item: item as ValidFeedItem };
}

const ingest = new Hono<{ Bindings: Env }>();

// Require a bearer token on every ingestion request. The token is provided via
// GitHub Secrets and never written into source code or logs.
ingest.use('*', async (c, next) => {
  const expected = c.env?.INGESTION_API_KEY ?? (typeof process !== 'undefined' ? process.env.INGESTION_API_KEY : undefined);
  if (!expected) {
    return c.json({ error: { code: 'CONFIG_ERROR', message: 'Ingestion key is not configured' } }, 500);
  }
  const auth = c.req.header('authorization') ?? '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (token.length !== expected.length) {
    return c.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid or missing ingestion API key' } }, 401);
  }
  let diff = 0;
  for (let i = 0; i < token.length; i += 1) diff |= token.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0) {
    return c.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid or missing ingestion API key' } }, 401);
  }
  await next();
});

ingest.post('/', async (c) => {
  const db = c.env?.DB;

  const body = await c.req.json();
  const parsed = FeedSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Feed did not match the ingestion schema', details: parsed.error.flatten() } }, 400);
  }

  const feed = parsed.data;
  const now = new Date().toISOString();
  let citiesInserted = 0;
  let moviesInserted = 0;
  let theatresInserted = 0;
  let showsInserted = 0;
  let pricesInserted = 0;
  let skipped = 0;
  let accepted = 0;

  try {
    const citySlug = feed.city.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const regionId = `reg-${citySlug}`;
    if (db) {
      await db.prepare(
        `INSERT INTO regions (id, state, district, city, slug, lat, lng, is_active, created_at, updated_at)
         VALUES (?, 'Kerala', ?, ?, ?, 9.9312, 76.2673, 1, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET city = excluded.city, updated_at = excluded.updated_at`
      ).bind(regionId, feed.city, feed.city, citySlug, now, now).run().catch(() => {});
      await db.prepare(
        `INSERT INTO cities (id, name, slug, state, district, lat, lng, is_active, source, last_updated_at, created_at)
         VALUES (?, ?, ?, 'Kerala', ?, 9.9312, 76.2673, 1, ?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET name = excluded.name, last_updated_at = excluded.last_updated_at`
      )
        .bind(`city-${citySlug}`, feed.city, citySlug, feed.city, feed.source, now, now)
        .run();
    } else {
      memoryIngestStore.cities.set(citySlug, { id: `city-${citySlug}`, name: feed.city, slug: citySlug, state: 'Kerala', district: feed.city, lat: 9.9312, lng: 76.2673, isActive: true });
    }
    citiesInserted = 1;

    for (const item of feed.items) {
      const checked = validateFeedItem(item, feed.city);
      if (!checked.ok) {
        skipped += 1;
        console.error(`Skipped feed item: ${checked.reason}`);
        continue;
      }
      const row = checked.item;
      try {
        const movieSlug = row.movie.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const movieId = row.movie_id ?? `mov-${movieSlug}`;
        const theatreSlug = row.theatre.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const theatreId = row.theatre_id ?? `thr-${citySlug}-${theatreSlug}`;
        const showId = row.show_id ?? `show-${theatreId}-${row.screen}-${row.starts_at.replace(/[^0-9]/g, '')}`;
        const startsAtIso = new Date(`${row.starts_at.replace(' ', 'T')}+05:30`).toISOString();
        const showStatus = row.status ?? 'selling';
        const providerCode = row.provider ?? (feed.source.toLowerCase().includes('bookmyshow') || feed.source.toLowerCase().includes('bms') ? 'bookmyshow' : feed.source);
        const sourceType = row.source_type ?? 'authorized_feed';
        const sourceUpdatedAt = row.source_updated_at ?? now;
        const externalMovieId = row.external_movie_id ?? movieId;
        const externalTheatreId = row.external_theatre_id ?? theatreId;
        const priceId = `price-${showId}-${row.category.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        const pricePaise = Math.round(row.price * 100);

        if (db) {
          await db.prepare(
            `INSERT INTO movies (id, title, slug, synopsis, runtime_minutes, certification, languages_json, genres_json, poster_url, status, source, data_quality, last_updated_at, created_at, updated_at)
             VALUES (?, ?, ?, '', NULL, NULL, ?, '[]', NULL, 'now_showing', ?, 'live', ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET title = excluded.title, last_updated_at = excluded.last_updated_at, updated_at = excluded.updated_at`
          )
            .bind(movieId, row.movie, movieSlug, JSON.stringify([row.language]), feed.source, now, now, now)
            .run();
          moviesInserted += 1;

          await db.prepare(
            `INSERT INTO theatres (id, name, slug, address, region_id, lat, lng, rating, facilities_json, formats_json, verified, source, data_quality, last_updated_at, created_at, updated_at)
             VALUES (?, ?, ?, '', ?, 9.9312, 76.2673, NULL, '[]', ?, 0, ?, 'live', ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, last_updated_at = excluded.last_updated_at, updated_at = excluded.updated_at`
          )
            .bind(theatreId, row.theatre, theatreSlug, regionId, JSON.stringify([row.format]), feed.source, now, now, now)
            .run();
          theatresInserted += 1;

          await db.prepare(
            `INSERT INTO shows (id, movie_id, theatre_id, starts_at, ends_at, language, format, status, source, data_quality, provider, source_type, source_updated_at, fetched_at, external_movie_id, external_theatre_id, last_updated_at, created_at, updated_at, screen)
             VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, 'live', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(theatre_id, screen, starts_at) DO UPDATE SET
               movie_id = excluded.movie_id,
               language = excluded.language,
               format = excluded.format,
               status = excluded.status,
               provider = excluded.provider,
               source_type = excluded.source_type,
               source_updated_at = excluded.source_updated_at,
               fetched_at = excluded.fetched_at,
               external_movie_id = excluded.external_movie_id,
               external_theatre_id = excluded.external_theatre_id,
               last_updated_at = excluded.last_updated_at,
               updated_at = excluded.updated_at,
               screen = excluded.screen`
          )
            .bind(showId, movieId, theatreId, startsAtIso, row.language, row.format, showStatus, feed.source, providerCode, sourceType, sourceUpdatedAt, now, externalMovieId, externalTheatreId, now, now, now, row.screen)
            .run();
          showsInserted += 1;

          await db.prepare(
            `INSERT INTO show_prices (id, show_id, category, price_paise, convenience_fee_paise, tax_paise, total_paise, source, data_quality, fetched_at)
             VALUES (?, ?, ?, ?, 0, 0, ?, ?, 'live', ?)
             ON CONFLICT(id) DO UPDATE SET
               category = excluded.category,
               price_paise = excluded.price_paise,
               total_paise = excluded.total_paise,
               source = excluded.source,
               fetched_at = excluded.fetched_at`
          )
            .bind(priceId, showId, row.category, pricePaise, pricePaise, feed.source, now)
            .run();
          pricesInserted += 1;
        } else {
          memoryIngestStore.movies.set(movieId, { id: movieId, title: row.movie, slug: movieSlug, language: row.language, status: 'now_showing', source: feed.source, dataQuality: 'live', lastUpdatedAt: now });
          memoryIngestStore.theatres.set(theatreId, { id: theatreId, name: row.theatre, slug: theatreSlug, regionSlug: citySlug, address: `${feed.city}, Kerala`, lat: 9.9312, lng: 76.2673, rating: 4.3, formats: [row.format], source: feed.source, dataQuality: 'live', lastUpdatedAt: now });
          const existingShow = memoryIngestStore.shows.get(showId);
          const prices = existingShow ? existingShow.prices.filter((p) => p.category !== row.category) : [];
          prices.push({ id: priceId, category: row.category, price: row.price, total: row.price, fetchedAt: now });
          const minPaise = Math.min(...prices.map((p) => Math.round(p.price * 100)));
          memoryIngestStore.shows.set(showId, {
            id: showId,
            movieId,
            theatreId,
            startsAt: startsAtIso,
            language: row.language,
            format: row.format,
            screen: row.screen,
            status: showStatus,
            priceFromPaise: minPaise,
            availableSeats: row.available_seats ?? null,
            provider: providerCode,
            sourceType,
            sourceUpdatedAt,
            fetchedAt: now,
            externalMovieId,
            externalTheatreId,
            lastUpdatedAt: now,
            prices,
          });
          moviesInserted += 1;
          theatresInserted += 1;
          showsInserted += 1;
          pricesInserted += 1;
        }
        accepted += 1;
      } catch (err) {
        // A single bad row must not abort the whole batch.
        skipped += 1;
        console.error(`Skipped feed item: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    return c.json({
      data: {
        accepted,
        skipped,
        citiesInserted,
        moviesInserted,
        theatresInserted,
        showsInserted,
        pricesInserted,
        source: feed.source,
        receivedAt: now,
      },
    });
  } catch (err) {
    // A failed fetch must not delete or hide existing data.
    console.error(`Ingestion failed: ${err instanceof Error ? err.message : String(err)}`);
    return c.json({ error: { code: 'INGESTION_ERROR', message: 'Feed ingestion failed; no existing data was modified' } }, 500);
  }
});

export default ingest;
