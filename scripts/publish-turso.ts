import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { and, eq, gte, inArray, lt, lte, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/libsql';
import * as schema from '../src/db/schema';

interface ScrapeManifest {
  dates: string[];
  today_ist?: string;
  succeeded_pairs: [string, string][];
  failed_pairs?: [string, string][];
  elapsed_seconds?: number;
  blocked_403_429?: number;
  failed_url_count?: number;
}

interface RawCity {
  city_slug: string;
  city_name: string;
  district: string;
  latitude?: number | null;
  longitude?: number | null;
}

interface RawTheatre {
  theatre_id: string;
  name: string;
  primary_city_slug?: string;
  city_slug?: string;
  address?: string;
  latitude?: number | null;
  longitude?: number | null;
  screen_count?: number | null;
  amenities?: string[];
  logo_url?: string | null;
  local_logo_path?: string | null;
  source_ids?: Record<string, string>;
  raw_names?: string[];
}

interface RawMovie {
  movie_id: string;
  title: string;
  title_ml?: string | null;
  languages?: string[];
  genres?: string[];
  cbfc_rating?: string | null;
  runtime_minutes?: number | null;
  release_date?: string | null;
  status?: 'now_showing' | 'coming_soon' | 're_release' | 'advance_booking' | null;
  review_rating?: string | null;
  synopsis?: string | null;
  poster_url?: string | null;
  tmdb_id?: number | null;
  cast_crew?: schema.CastCrewMember[] | null;
}

interface RawShowtime {
  show_id: string;
  date?: string;
  show_time?: string;
  start_at?: string;
  theatre_id: string;
  movie_id: string;
  language?: string;
  screen_format?: string;
  screen_name?: string | null;
  prices?: Record<string, number>;
  price_min?: number | null;
  price_max?: number | null;
  status?: Record<string, string>;
  booking_urls?: Record<string, string | undefined>;
  scraped_at?: string;
}

interface RawDataset {
  generated_at?: string;
  cities: RawCity[];
  theatres: RawTheatre[];
  movies: RawMovie[];
  showtimes: RawShowtime[];
  scrape_manifest?: ScrapeManifest;
}

export function todayKeyIST(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeMovieStatus(
  explicit: RawMovie['status'],
  releaseDate: string | null | undefined,
  todayIst: string,
): 'now_showing' | 'coming_soon' | 're_release' {
  if (explicit === 're_release') return 're_release';
  if (explicit === 'now_showing') return 'now_showing';
  if (explicit === 'coming_soon' || explicit === 'advance_booking') return 'coming_soon';
  if (releaseDate && releaseDate > todayIst) return 'coming_soon';
  return 'now_showing';
}

function dateFromStartsAt(startsAt: string): string {
  if (/^\d{4}-\d{2}-\d{2}/.test(startsAt)) return startsAt.slice(0, 10);
  const ms = Date.parse(startsAt);
  if (Number.isNaN(ms)) return '';
  return todayKeyIST(new Date(ms));
}

function parseStartTs(startsAt: string): number | null {
  const ms = Date.parse(startsAt);
  return Number.isNaN(ms) ? null : ms;
}

function normalizeStartsAtUtc(rawStartsAt: string): string {
  const ms = Date.parse(rawStartsAt);
  return Number.isNaN(ms) ? rawStartsAt : new Date(ms).toISOString();
}

function istDateRangeUtcIso(dateStr: string): { startIso: string; endIso: string } {
  return {
    startIso: new Date(`${dateStr}T00:00:00.000+05:30`).toISOString(),
    endIso: new Date(`${dateStr}T23:59:59.999+05:30`).toISOString(),
  };
}

function getClientFromArgs(dbUrl?: string, authToken?: string): { client: Client; url: string } {
  const rawUrl =
    dbUrl ??
    process.env.TURSO_DATABASE_URL ??
    process.env.DATABASE_URL ??
    '';
  if (!rawUrl) {
    throw new Error('Missing TURSO_DATABASE_URL (or --db-url).');
  }
  // Prefer stateless HTTPS over libsql:// WebSocket for bulk writes from CI runners.
  const url = rawUrl.startsWith('libsql://') ? `https://${rawUrl.slice('libsql://'.length)}` : rawUrl;
  const token = authToken ?? process.env.TURSO_AUTH_TOKEN ?? process.env.DATABASE_AUTH_TOKEN;
  const client = createClient({
    url,
    ...(token ? { authToken: token } : {}),
  });
  return { client, url };
}

export async function exportTursoSummary(client: Client, dates?: string[]) {
  const db = drizzle(client, { schema });
  const todayIst = todayKeyIST();
  const targetDates = dates && dates.length > 0 ? new Set(dates) : null;

  const [cityRows, theatreRows, movieRows, showRows] = await Promise.all([
    db.select({ slug: schema.cities.slug }).from(schema.cities),
    db.select({ id: schema.theatres.id, externalId: schema.theatres.externalId }).from(schema.theatres),
    db
      .select({
        slug: schema.movies.slug,
        title: schema.movies.title,
        status: schema.movies.status,
        rating: schema.movies.rating,
        releaseDate: schema.movies.releaseDate,
      })
      .from(schema.movies),
    db
      .select({
        movieId: schema.shows.movieId,
        startsAt: schema.shows.startsAt,
        showHash: schema.shows.showHash,
      })
      .from(schema.shows),
  ]);

  const countsByDate: Record<string, number> = {};
  const activeMovieIds = new Set<number>();
  const showHashes: string[] = [];
  for (const s of showRows) {
    const dt = dateFromStartsAt(s.startsAt);
    if (!dt) continue;
    if (targetDates && !targetDates.has(dt)) continue;
    countsByDate[dt] = (countsByDate[dt] ?? 0) + 1;
    activeMovieIds.add(s.movieId);
    if (s.showHash) showHashes.push(s.showHash);
  }

  return {
    exported_at: new Date().toISOString(),
    today_ist: todayIst,
    cities_count: cityRows.length,
    theatres_count: theatreRows.length,
    movies_count: movieRows.length,
    active_movies_count: activeMovieIds.size,
    movies: movieRows.map((m) => ({
      movie_id: m.slug,
      title: m.title,
      status: m.status,
      has_rating: Boolean(m.rating),
      release_date: m.releaseDate ?? null,
    })),
    showtimes_by_date: Object.fromEntries(
      Object.entries(countsByDate).sort(([a], [b]) => a.localeCompare(b)),
    ),
    total_showtimes_in_scope: Object.values(countsByDate).reduce((a, b) => a + b, 0),
    unrated_movies_count: movieRows.filter((m) => !m.rating).length,
    show_hashes_count: showHashes.length,
  };
}

export interface PublishOptions {
  client: Client;
  dataset: RawDataset;
  dryRun?: boolean;
  todayIst?: string;
}

export interface PublishResult {
  todayIst: string;
  succeededPairs: number;
  failedPairs: number;
  deletedPastShows: number;
  replacedShowsDeleted: number;
  showsInserted: number;
  prunedMovies: number;
  prunedTheatres: number;
  dryRun: boolean;
}

/**
 * Publishes a scraped ShowScout dataset inside a single transaction:
 * 1. Deletes shows dated before today (IST).
 * 2. Replaces shows ONLY for (theatre_id, date) pairs present in scrape_manifest.succeeded_pairs.
 *    A failed venue keeps its existing shows even if other venues succeeded on the same date.
 *    A venue that loaded fine with 0 shows IS in succeeded_pairs and clears its old shows for that date.
 * 3. Prunes stale movies/theatres safely (never deletes a movie/theatre that still has shows).
 */
export async function publishDatasetTransactional(opts: PublishOptions): Promise<PublishResult> {
  const { client, dataset, dryRun = false } = opts;
  const manifest = dataset.scrape_manifest;
  if (!manifest || !Array.isArray(manifest.succeeded_pairs)) {
    throw new Error('Dataset is missing scrape_manifest.succeeded_pairs — refusing to publish.');
  }

  const todayIst = opts.todayIst ?? manifest.today_ist ?? todayKeyIST();
  const nowIso = new Date().toISOString();

  // Build lookup of succeeded (theatre_external_id, date) pairs
  const succeededKeySet = new Set<string>();
  const succeededTheatreExtIds = new Set<string>();
  for (const [tid, dt] of manifest.succeeded_pairs) {
    if (!tid || !dt) continue;
    succeededKeySet.add(`${tid}::${dt}`);
    succeededTheatreExtIds.add(tid);
  }
  const failedPairsCount = manifest.failed_pairs?.length ?? 0;

  // Group incoming shows ONLY for succeeded (theatre_id, date) pairs
  const showsToInsert = dataset.showtimes.filter((s) => {
    const dt = s.date || dateFromStartsAt(s.start_at ?? '');
    return Boolean(dt && dt >= todayIst && succeededKeySet.has(`${s.theatre_id}::${dt}`));
  });

  if (dryRun) {
    return {
      todayIst,
      succeededPairs: succeededKeySet.size,
      failedPairs: failedPairsCount,
      deletedPastShows: 0,
      replacedShowsDeleted: 0,
      showsInserted: showsToInsert.length,
      prunedMovies: 0,
      prunedTheatres: 0,
      dryRun: true,
    };
  }

  const db = drizzle(client, { schema });
  const result: PublishResult = {
    todayIst,
    succeededPairs: succeededKeySet.size,
    failedPairs: failedPairsCount,
    deletedPastShows: 0,
    replacedShowsDeleted: 0,
    showsInserted: 0,
    prunedMovies: 0,
    prunedTheatres: 0,
    dryRun: false,
  };

  await db.transaction(async (tx) => {
    // Ensure booking sources exist
    for (const src of [
      { slug: 'bms', name: 'BookMyShow', baseUrl: 'https://in.bookmyshow.com' },
      { slug: 'district', name: 'District', baseUrl: 'https://www.district.in' },
    ]) {
      await tx
        .insert(schema.bookingSources)
        .values(src)
        .onConflictDoNothing({ target: schema.bookingSources.slug });
    }
    const sourceRows = await tx.select().from(schema.bookingSources);
    const sourceIdBySlug = new Map(sourceRows.map((s) => [s.slug, s.id]));

    // Upsert cities
    for (const c of dataset.cities) {
      await tx
        .insert(schema.cities)
        .values({
          slug: c.city_slug,
          name: c.city_name,
          district: c.district,
          latitude: c.latitude ?? null,
          longitude: c.longitude ?? null,
        })
        .onConflictDoUpdate({
          target: schema.cities.slug,
          set: {
            name: c.city_name,
            district: c.district,
            latitude: c.latitude ?? null,
            longitude: c.longitude ?? null,
          },
        });
    }
    const cityRows = await tx.select({ id: schema.cities.id, slug: schema.cities.slug }).from(schema.cities);
    const cityIdBySlug = new Map(cityRows.map((c) => [c.slug, c.id]));

    // Upsert theatres
    const theatreByExtId = new Map<string, number>();
    const existingTheatres = await tx
      .select({ id: schema.theatres.id, externalId: schema.theatres.externalId, slug: schema.theatres.slug })
      .from(schema.theatres);
    const existingTheatreBySlug = new Map(existingTheatres.map((t) => [t.slug, t.id]));
    for (const t of existingTheatres) {
      if (t.externalId) theatreByExtId.set(t.externalId, t.id);
    }

    for (const t of dataset.theatres) {
      const citySlug = t.primary_city_slug ?? t.city_slug ?? 'kochi';
      const cityId = cityIdBySlug.get(citySlug);
      if (!cityId) continue;

      const knownId = theatreByExtId.get(t.theatre_id);
      const tSlug = slugify(`${t.name}-${t.theatre_id}`) || slugify(t.theatre_id);
      const payload = {
        externalId: t.theatre_id,
        name: t.name,
        cityId,
        address: t.address ?? '',
        lat: t.latitude ?? null,
        lng: t.longitude ?? null,
        screensCount: Math.max(1, t.screen_count ?? 1),
        amenities: t.amenities ?? [],
        logoUrl: t.logo_url ?? null,
        localLogoPath: t.local_logo_path ?? null,
        sourceIds: t.source_ids ?? null,
        rawNames: t.raw_names ?? null,
      };

      if (knownId) {
        await tx.update(schema.theatres).set(payload).where(eq(schema.theatres.id, knownId));
      } else if (existingTheatreBySlug.has(tSlug)) {
        const id = existingTheatreBySlug.get(tSlug)!;
        await tx.update(schema.theatres).set(payload).where(eq(schema.theatres.id, id));
        theatreByExtId.set(t.theatre_id, id);
      } else {
        const inserted = await tx
          .insert(schema.theatres)
          .values({ ...payload, slug: tSlug })
          .returning({ id: schema.theatres.id });
        theatreByExtId.set(t.theatre_id, inserted[0].id);
      }
    }

    // Upsert movies (preserve existing non-null rating when incoming review_rating is empty)
    // Match by externalId/slug first, then tmdbId, then normalized title to prevent -tmdb... duplicates.
    const normMovieTitleKey = (t: string): string =>
      t
        .toLowerCase()
        .replace(/\(\s*(?:19|20)\d{2}\s*\)/g, '')
        .replace(/[^a-z0-9]+/g, '');
    const movieIdByExtId = new Map<string, number>();
    const movieIdByTmdb = new Map<number, number>();
    const movieIdByTitle = new Map<string, number>();
    const existingRatingById = new Map<number, string | null>();
    const existingExtIdById = new Map<number, string | null>();
    const existingMovies = await tx
      .select({
        id: schema.movies.id,
        externalId: schema.movies.externalId,
        slug: schema.movies.slug,
        title: schema.movies.title,
        tmdbId: schema.movies.tmdbId,
        rating: schema.movies.rating,
      })
      .from(schema.movies);
    for (const m of existingMovies) {
      if (m.externalId) movieIdByExtId.set(m.externalId, m.id);
      movieIdByExtId.set(m.slug, m.id);
      existingRatingById.set(m.id, m.rating ?? null);
      existingExtIdById.set(m.id, m.externalId ?? null);
      // Prefer BMS et... rows when indexing by tmdbId / title
      const isBms = Boolean(m.slug && /-et\d{6,}$/i.test(m.slug));
      if (m.tmdbId != null && (!movieIdByTmdb.has(m.tmdbId) || isBms)) {
        movieIdByTmdb.set(m.tmdbId, m.id);
      }
      const tk = normMovieTitleKey(m.title);
      if (tk && (!movieIdByTitle.has(tk) || isBms)) {
        movieIdByTitle.set(tk, m.id);
      }
    }

    for (const m of dataset.movies) {
      const status = normalizeMovieStatus(m.status, m.release_date, todayIst);
      const tk = normMovieTitleKey(m.title);
      const matchedById = movieIdByExtId.get(m.movie_id);
      const matchedByTmdb = m.tmdb_id != null ? movieIdByTmdb.get(m.tmdb_id) : undefined;
      const matchedByTitle = tk ? movieIdByTitle.get(tk) : undefined;
      const existingId = matchedById ?? matchedByTmdb ?? matchedByTitle;
      const prevRating = existingId ? existingRatingById.get(existingId) ?? null : null;
      const resolvedRating = m.review_rating?.trim() || prevRating || null;
      // Preserve canonical BMS externalId if incoming row is a TMDB fallback
      const prevExtId = existingId ? existingExtIdById.get(existingId) ?? null : null;
      const incomingIsTmdbFallback = /-tmdb\d+$/i.test(m.movie_id);
      const prevIsBms = Boolean(prevExtId && /-et\d{6,}$/i.test(prevExtId));
      const resolvedExtId = incomingIsTmdbFallback && prevIsBms && prevExtId ? prevExtId : m.movie_id;
      const payload = {
        externalId: resolvedExtId,
        title: m.title,
        titleMl: m.title_ml ?? null,
        tmdbId: m.tmdb_id ?? null,
        posterUrl: m.poster_url ?? null,
        runtimeMin: m.runtime_minutes ?? null,
        certificate: m.cbfc_rating ?? null,
        status,
        releaseDate: m.release_date ?? null,
        languages: m.languages ?? [],
        genres: m.genres ?? [],
        rating: resolvedRating,
        synopsis: m.synopsis ?? null,
        castCrew: m.cast_crew ?? null,
      };
      if (existingId) {
        await tx.update(schema.movies).set(payload).where(eq(schema.movies.id, existingId));
        movieIdByExtId.set(m.movie_id, existingId);
        if (m.tmdb_id != null) movieIdByTmdb.set(m.tmdb_id, existingId);
        if (tk) movieIdByTitle.set(tk, existingId);
      } else {
        const inserted = await tx
          .insert(schema.movies)
          .values({ ...payload, slug: m.movie_id })
          .onConflictDoUpdate({ target: schema.movies.slug, set: payload })
          .returning({ id: schema.movies.id });
        const newId = inserted[0].id;
        movieIdByExtId.set(m.movie_id, newId);
        if (m.tmdb_id != null) movieIdByTmdb.set(m.tmdb_id, newId);
        if (tk) movieIdByTitle.set(tk, newId);
      }
    }

    // 1. Delete past shows dated strictly before today (IST)
    const todayStartUtcIso = istDateRangeUtcIso(todayIst).startIso;
    const pastDel = await tx
      .delete(schema.shows)
      .where(lt(schema.shows.startsAt, todayStartUtcIso))
      .returning({ id: schema.shows.id });
    result.deletedPastShows = pastDel.length;

    // 2. Replace shows ONLY for succeeded (theatre_id, date) pairs
    const screenRows = await tx.select().from(schema.screens);
    const screensByTheatreId = new Map<number, Map<string, number>>();
    for (const sc of screenRows) {
      let map = screensByTheatreId.get(sc.theatreId);
      if (!map) {
        map = new Map();
        screensByTheatreId.set(sc.theatreId, map);
      }
      map.set(sc.name, sc.id);
    }

    // Group succeeded screen IDs per date so we run ~1 DELETE per date instead of 1 per (theatre, date)
    const screenIdsByDate = new Map<string, Set<number>>();
    for (const [extTid, dt] of manifest.succeeded_pairs) {
      if (dt < todayIst) continue;
      const dbTid = theatreByExtId.get(extTid);
      if (!dbTid) continue;
      const scMap = screensByTheatreId.get(dbTid);
      if (!scMap || scMap.size === 0) continue;
      let scSet = screenIdsByDate.get(dt);
      if (!scSet) {
        scSet = new Set();
        screenIdsByDate.set(dt, scSet);
      }
      for (const scId of scMap.values()) scSet.add(scId);
    }

    for (const [dt, scSet] of screenIdsByDate) {
      const scIds = [...scSet];
      const { startIso, endIso } = istDateRangeUtcIso(dt);
      for (let i = 0; i < scIds.length; i += 400) {
        const chunk = scIds.slice(i, i + 400);
        const delRows = await tx
          .delete(schema.shows)
          .where(
            and(
              inArray(schema.shows.screenId, chunk),
              gte(schema.shows.startsAt, startIso),
              lte(schema.shows.startsAt, endIso),
            ),
          )
          .returning({ id: schema.shows.id });
        result.replacedShowsDeleted += delRows.length;
      }
    }

    // 3. Batch-insert missing screens, shows, and show_prices for succeeded (theatre_id, date) pairs
    const pendingScreens: { theatreId: number; name: string; formats: string[] }[] = [];
    const queuedScreenKeys = new Set<string>();
    const preparedShows: Array<{
      raw: RawShowtime;
      dbTid: number;
      dbMid: number;
      screenName: string;
    }> = [];

    for (const s of showsToInsert) {
      const dbTid = theatreByExtId.get(s.theatre_id);
      const dbMid = movieIdByExtId.get(s.movie_id);
      if (!dbTid || !dbMid) continue;

      const screenName = (s.screen_name ?? 'SCREEN 1').trim() || 'SCREEN 1';
      let scMap = screensByTheatreId.get(dbTid);
      if (!scMap) {
        scMap = new Map();
        screensByTheatreId.set(dbTid, scMap);
      }
      if (!scMap.has(screenName)) {
        const qKey = `${dbTid}::${screenName}`;
        if (!queuedScreenKeys.has(qKey)) {
          queuedScreenKeys.add(qKey);
          pendingScreens.push({
            theatreId: dbTid,
            name: screenName,
            formats: s.screen_format ? [s.screen_format] : ['2D'],
          });
        }
      }
      preparedShows.push({ raw: s, dbTid, dbMid, screenName });
    }

    for (let i = 0; i < pendingScreens.length; i += 100) {
      const chunk = pendingScreens.slice(i, i + 100);
      const insertedScreens = await tx
        .insert(schema.screens)
        .values(chunk)
        .returning({
          id: schema.screens.id,
          theatreId: schema.screens.theatreId,
          name: schema.screens.name,
        });
      for (const sc of insertedScreens) {
        let scMap = screensByTheatreId.get(sc.theatreId);
        if (!scMap) {
          scMap = new Map();
          screensByTheatreId.set(sc.theatreId, scMap);
        }
        scMap.set(sc.name, sc.id);
      }
    }

    // Deduplicate by show_id (keep last) so multi-row ON CONFLICT works cleanly in SQLite
    const showRowByHash = new Map<
      string,
      {
        showHash: string;
        movieId: number;
        screenId: number;
        startsAt: string;
        startTs: number | null;
        language: string;
        format: string;
        priceMin: number | null;
        priceMax: number | null;
        prices: Record<string, number> | null;
        status: Record<string, string> | null;
        bookingUrls: Record<string, string>;
        updatedAt: string;
      }
    >();
    const rawByHash = new Map<string, RawShowtime>();
    for (const p of preparedShows) {
      const dbScId = screensByTheatreId.get(p.dbTid)?.get(p.screenName);
      if (!dbScId) continue;
      const s = p.raw;
      const rawStartsAt = s.start_at ?? `${s.date}T00:00:00+05:30`;
      const startsAt = normalizeStartsAtUtc(rawStartsAt);
      showRowByHash.set(s.show_id, {
        showHash: s.show_id,
        movieId: p.dbMid,
        screenId: dbScId,
        startsAt,
        startTs: parseStartTs(rawStartsAt),
        language: s.language ?? 'Malayalam',
        format: s.screen_format ?? '2D',
        priceMin: s.price_min ?? null,
        priceMax: s.price_max ?? null,
        prices: s.prices ?? null,
        status: s.status ?? null,
        bookingUrls: Object.fromEntries(
          Object.entries(s.booking_urls ?? {}).filter(([, v]) => Boolean(v)),
        ) as Record<string, string>,
        updatedAt: s.scraped_at ?? nowIso,
      });
      rawByHash.set(s.show_id, s);
    }

    const showValues = [...showRowByHash.values()];
    const showIdByHash = new Map<string, number>();
    const SHOWS_CHUNK = 40; // 40 * 13 cols = 520 bind params (< 999)
    for (let i = 0; i < showValues.length; i += SHOWS_CHUNK) {
      const chunk = showValues.slice(i, i + SHOWS_CHUNK);
      const inserted = await tx
        .insert(schema.shows)
        .values(chunk)
        .onConflictDoUpdate({
          target: schema.shows.showHash,
          set: {
            movieId: sql`excluded.movie_id`,
            screenId: sql`excluded.screen_id`,
            startsAt: sql`excluded.starts_at`,
            startTs: sql`excluded.start_ts`,
            language: sql`excluded.language`,
            format: sql`excluded.format`,
            priceMin: sql`excluded.price_min`,
            priceMax: sql`excluded.price_max`,
            prices: sql`excluded.prices`,
            status: sql`excluded.status`,
            bookingUrls: sql`excluded.booking_urls`,
            updatedAt: sql`excluded.updated_at`,
          },
        })
        .returning({ id: schema.shows.id, showHash: schema.shows.showHash });
      for (const row of inserted) {
        if (row.showHash) showIdByHash.set(row.showHash, row.id);
      }
      result.showsInserted += inserted.length;
    }

    const insertedShowIds = [...showIdByHash.values()];
    for (let i = 0; i < insertedShowIds.length; i += 400) {
      const chunk = insertedShowIds.slice(i, i + 400);
      await tx.delete(schema.showPrices).where(inArray(schema.showPrices.showId, chunk));
    }

    const priceValues: Array<{
      showId: number;
      sourceId: number;
      priceInr: number;
      status: string;
      bookingUrl: string;
      fetchedAt: string;
    }> = [];
    for (const [hash, dbShowId] of showIdByHash) {
      const s = rawByHash.get(hash);
      if (!s) continue;
      const prices = s.prices ?? {};
      for (const [srcSlug, priceVal] of Object.entries(prices)) {
        const srcId = sourceIdBySlug.get(srcSlug);
        const url = s.booking_urls?.[srcSlug];
        if (!srcId || !url || typeof priceVal !== 'number') continue;
        priceValues.push({
          showId: dbShowId,
          sourceId: srcId,
          priceInr: Math.round(priceVal),
          status: s.status?.[srcSlug] ?? 'available',
          bookingUrl: url,
          fetchedAt: s.scraped_at ?? nowIso,
        });
      }
    }

    const PRICES_CHUNK = 120; // 120 * 6 cols = 720 bind params (< 999)
    for (let i = 0; i < priceValues.length; i += PRICES_CHUNK) {
      const chunk = priceValues.slice(i, i + PRICES_CHUNK);
      await tx.insert(schema.showPrices).values(chunk);
    }

    // 4. Safe stale movie pruning (only on full run with 0 failed pairs)
    //    Never prune a coming_soon movie solely for lacking shows or being absent from this scrape,
    //    unless its release_date is clearly in the past (< todayIst). Keep it if release_date is unknown.
    if (failedPairsCount === 0) {
      const keepMovieSlugs = new Set(dataset.movies.map((m) => m.movie_id));
      const allMoviesAfter = await tx
        .select({
          id: schema.movies.id,
          slug: schema.movies.slug,
          status: schema.movies.status,
          releaseDate: schema.movies.releaseDate,
        })
        .from(schema.movies);
      const showMovieIds = await tx
        .selectDistinct({ movieId: schema.shows.movieId })
        .from(schema.shows);
      const hasShowsSet = new Set(showMovieIds.map((r) => r.movieId));
      for (const m of allMoviesAfter) {
        if (hasShowsSet.has(m.id) || keepMovieSlugs.has(m.slug)) continue;
        if (m.status === 'coming_soon') {
          const hasPastRelease = Boolean(m.releaseDate && m.releaseDate < todayIst);
          if (!hasPastRelease) continue;
        }
        await tx.delete(schema.movies).where(eq(schema.movies.id, m.id));
        result.prunedMovies += 1;
      }

      // Safe stale theatre pruning (only drop theatres with 0 shows across ALL dates AND not in current dataset)
      const activeScreenIds = await tx
        .selectDistinct({ screenId: schema.shows.screenId })
        .from(schema.shows);
      const activeScreenSet = new Set(activeScreenIds.map((r) => r.screenId));
      const allScreensAfter = await tx
        .select({ id: schema.screens.id, theatreId: schema.screens.theatreId })
        .from(schema.screens);
      const theatresWithShows = new Set<number>();
      for (const sc of allScreensAfter) {
        if (activeScreenSet.has(sc.id)) theatresWithShows.add(sc.theatreId);
      }
      const keepTheatreExtIds = new Set(dataset.theatres.map((t) => t.theatre_id));
      const allTheatresAfter = await tx
        .select({ id: schema.theatres.id, externalId: schema.theatres.externalId })
        .from(schema.theatres);
      for (const t of allTheatresAfter) {
        const keepByDataset = t.externalId ? keepTheatreExtIds.has(t.externalId) : false;
        if (!theatresWithShows.has(t.id) && !keepByDataset && succeededTheatreExtIds.size > 0) {
          await tx.delete(schema.theatres).where(eq(schema.theatres.id, t.id));
          result.prunedTheatres += 1;
        }
      }
    }

    // Update site_meta last publish timestamp
    await tx
      .insert(schema.siteMeta)
      .values({ key: 'last_published_at', value: nowIso, updatedAt: nowIso })
      .onConflictDoUpdate({
        target: schema.siteMeta.key,
        set: { value: nowIso, updatedAt: nowIso },
      });
  });

  return result;
}

async function main() {
  const args = process.argv.slice(2);
  const getArg = (flag: string): string | undefined => {
    const i = args.indexOf(flag);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : undefined;
  };
  const hasFlag = (flag: string) => args.includes(flag);

  const dbUrl = getArg('--db-url');
  const authToken = getArg('--auth-token');
  const { client } = getClientFromArgs(dbUrl, authToken);

  try {
    if (hasFlag('--export-summary')) {
      const datesArg = getArg('--dates');
      const dates = datesArg ? datesArg.split(',').map((s) => s.trim()).filter(Boolean) : undefined;
      const summary = await exportTursoSummary(client, dates);
      const outFile = getArg('--out');
      const jsonStr = JSON.stringify(summary, null, 2);
      if (outFile) {
        fs.writeFileSync(outFile, jsonStr, 'utf-8');
      } else {
        console.log(jsonStr);
      }
      return;
    }

    const inputPath = getArg('--input') ?? path.resolve(process.cwd(), 'scraper/showscout_data.staged.json');
    const raw = fs.readFileSync(inputPath, 'utf-8');
    const dataset = JSON.parse(raw) as RawDataset;
    const res = await publishDatasetTransactional({
      client,
      dataset,
      dryRun: hasFlag('--dry-run'),
    });
    console.log(JSON.stringify(res, null, 2));
  } finally {
    client.close();
  }
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}`) {
  main().catch((err) => {
    console.error('[publish-turso] ERROR:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
