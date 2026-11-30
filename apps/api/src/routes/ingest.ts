import { Hono } from 'hono';
import { z } from 'zod';
import type { Env } from '../../../../packages/db/types';

// Ingestion feed record, matching the authorised provider schema.
// Times are India time, formatted YYYY-MM-DD HH:MM:SS.
const FeedItemSchema = z.object({
  city: z.string().min(1).max(100),
  theatre: z.string().min(1).max(200),
  movie: z.string().min(1).max(200),
  starts_at: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/),
  language: z.string().min(1).max(50),
  format: z.string().min(1).max(50),
  screen: z.string().min(1).max(50),
  category: z.string().min(1).max(50),
  price: z.number().nonnegative().finite(),
  booking_url: z.string().url().optional().nullable(),
  // Stable provider-supplied IDs for duplicate handling (remakes, re-releases).
  movie_id: z.string().min(1).max(100).optional(),
  theatre_id: z.string().min(1).max(100).optional(),
  show_id: z.string().min(1).max(100).optional(),
});

export const FeedSchema = z.object({
  city: z.string().min(1).max(100),
  items: FeedItemSchema.array().min(1).max(200),
  source: z.string().min(1).max(100),
});

export type Feed = z.infer<typeof FeedSchema>;
export type FeedItem = z.infer<typeof FeedItemSchema>;

const ingest = new Hono<{ Bindings: Env }>();

// Require a bearer token on every ingestion request. The token is provided via
// GitHub Secrets and never written into source code or logs.
ingest.use('*', async (c, next) => {
  const expected = c.env.INGESTION_API_KEY;
  if (!expected) {
    return c.json({ error: { code: 'CONFIG_ERROR', message: 'Ingestion key is not configured' } }, 500);
  }
  const auth = c.req.header('authorization') ?? '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token || token !== expected) {
    return c.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid or missing ingestion API key' } }, 401);
  }
  await next();
});

ingest.post('/', async (c) => {
  const db = c.env.DB;
  if (!db) {
    return c.json({ error: { code: 'CONFIG_ERROR', message: 'Database binding is not configured' } }, 500);
  }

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

  try {
    // Ensure the city exists (upsert by slug).
    const citySlug = feed.city.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    await db.prepare(
      `INSERT INTO cities (id, name, slug, state, district, lat, lng, is_active, source, last_updated_at, created_at)
       VALUES (?, ?, ?, 'Kerala', ?, 9.9312, 76.2673, 1, ?, ?, ?)
       ON CONFLICT(slug) DO UPDATE SET name = excluded.name, last_updated_at = excluded.last_updated_at`
    )
      .bind(`city-${citySlug}`, feed.city, citySlug, feed.city, feed.source, now, now)
      .run();
    citiesInserted = 1;

    for (const item of feed.items) {
      try {
        // Movie: use stable provider movie_id if available, otherwise derive from title.
        const movieId = item.movie_id ?? `mov-${item.movie.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        await db.prepare(
          `INSERT INTO movies (id, title, slug, synopsis, runtime_minutes, certification, languages_json, genres_json, poster_url, status, source, data_quality, last_updated_at, created_at, updated_at)
           VALUES (?, ?, ?, '', NULL, NULL, '[]', '[]', NULL, 'now_showing', ?, 'live', ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET title = excluded.title, last_updated_at = excluded.last_updated_at, updated_at = excluded.updated_at`
        )
          .bind(movieId, item.movie, item.movie.toLowerCase().replace(/[^a-z0-9]+/g, '-'), feed.source, now, now, now)
          .run();
        moviesInserted += 1;

        // Theatre: use stable provider theatre_id if available, otherwise derive from name + city.
        const theatreId = item.theatre_id ?? `thr-${citySlug}-${item.theatre.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        await db.prepare(
          `INSERT INTO theatres (id, name, slug, address, region_id, lat, lng, rating, facilities_json, formats_json, verified, source, data_quality, last_updated_at, created_at, updated_at)
           VALUES (?, ?, ?, '', 'reg-${citySlug}', 9.9312, 76.2673, NULL, '[]', '[]', 0, ?, 'live', ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, last_updated_at = excluded.last_updated_at, updated_at = excluded.updated_at`
        )
          .bind(theatreId, item.theatre, item.theatre.toLowerCase().replace(/[^a-z0-9]+/g, '-'), feed.source, now, now, now)
          .run();
        theatresInserted += 1;

        // Show: unique (theatre_id, screen, starts_at). Convert India time to ISO.
        const showId = item.show_id ?? `show-${theatreId}-${item.screen}-${item.starts_at.replace(/[^0-9]/g, '')}`;
        const startsAtIso = new Date(item.starts_at).toISOString();
        await db.prepare(
          `INSERT INTO shows (id, movie_id, theatre_id, starts_at, ends_at, language, format, status, source, data_quality, last_updated_at, created_at, updated_at, screen)
           VALUES (?, ?, ?, ?, NULL, ?, ?, 'selling', ?, 'live', ?, ?, ?, ?)
           ON CONFLICT(theatre_id, screen, starts_at) DO UPDATE SET
             movie_id = excluded.movie_id,
             language = excluded.language,
             format = excluded.format,
             status = excluded.status,
             last_updated_at = excluded.last_updated_at,
             updated_at = excluded.updated_at,
             screen = excluded.screen`
        )
          .bind(showId, movieId, theatreId, startsAtIso, item.language, item.format, feed.source, now, now, now, item.screen)
          .run();
        showsInserted += 1;

        // Price: insert or replace per show + category.
        const priceId = `price-${showId}-${item.category.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        const pricePaise = Math.round(item.price * 100);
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
          .bind(priceId, showId, item.category, pricePaise, pricePaise, feed.source, now)
          .run();
        pricesInserted += 1;
      } catch (err) {
        // A single bad row must not abort the whole batch.
        skipped += 1;
        console.error(`Skipped feed item: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    return c.json({
      data: {
        accepted: feed.items.length,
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
