// apps/api/src/index.ts
import { Hono as Hono3 } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { streamSSE } from "hono/streaming";

// packages/shared/src/index.ts
import { z } from "zod";
var DataQuality = z.enum(["live", "directory", "operator_reported", "community_reported", "demo", "unavailable"]);
var ShowStatus = z.enum(["scheduled", "selling", "fast_filling", "sold_out", "cancelled"]);
var RegionSchema = z.object({ id: z.string(), state: z.string(), district: z.string(), city: z.string(), slug: z.string(), lat: z.number(), lng: z.number(), isActive: z.boolean() });
var MovieSchema = z.object({
  id: z.string(),
  title: z.string(),
  rawTitles: z.array(z.string()).optional(),
  slug: z.string(),
  synopsis: z.string(),
  runtimeMinutes: z.number().int().positive().nullable().optional(),
  certification: z.string().optional(),
  languages: z.array(z.string()),
  genres: z.array(z.string()),
  posterUrl: z.string().optional(),
  releaseDate: z.string().optional(),
  releaseYear: z.number().int().nullable().optional(),
  tmdbId: z.number().int().optional(),
  cast: z.array(z.object({ name: z.string(), character: z.string().optional() })).optional(),
  popularity: z.number().nonnegative().optional(),
  voteAverage: z.number().min(0).max(10).optional(),
  voteCount: z.number().int().nonnegative().optional(),
  ratingSource: z.enum(["imdb", "tmdb"]).optional(),
  status: z.enum(["now_showing", "upcoming", "ended"]),
  dataQuality: DataQuality,
  source: z.string(),
  lastUpdatedAt: z.string()
});
var ShowSchema = z.object({
  id: z.string(),
  movieId: z.string(),
  theatreId: z.string(),
  startsAt: z.string(),
  date: z.string().optional(),
  time: z.string().optional(),
  format: z.string(),
  formatRaw: z.string().nullable().optional(),
  formatSlug: z.string().nullable().optional(),
  screen: z.string().nullable().optional(),
  soundSystem: z.string().optional(),
  language: z.string(),
  status: ShowStatus,
  listingStatus: z.enum(["active", "stale"]).optional(),
  priceFromPaise: z.number().int().nonnegative(),
  lowestPrice: z.number().nullable().optional(),
  currency: z.string().optional(),
  availableSeats: z.number().int().nonnegative().nullable(),
  bookingUrl: z.string().nullable().optional(),
  source: z.string(),
  fetchedAt: z.string().optional(),
  lastUpdatedAt: z.string(),
  dataQuality: DataQuality,
  provider: z.string().optional(),
  sourceType: z.string().optional(),
  sourceUpdatedAt: z.string().optional(),
  externalMovieId: z.string().optional(),
  externalTheatreId: z.string().optional()
});
var LocationVerificationStatus = z.enum(["unverified", "needs_review", "verified"]);
var TheatreSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  address: z.string(),
  pin: z.string().nullable().optional(),
  district: z.string().optional(),
  districtSlug: z.string().optional(),
  districtConfidence: z.string().nullable().optional(),
  sourceHub: z.string().nullable().optional(),
  sourceHubs: z.array(z.string()).optional(),
  sourceUrl: z.string().nullable().optional(),
  screensCount: z.number().int().nullable().optional(),
  screens: z.array(z.string()).optional(),
  sessionDates: z.array(z.string()).optional(),
  lastSeen: z.string().optional(),
  regionId: z.string(),
  lat: z.number(),
  lng: z.number(),
  mapLocationVerified: z.boolean().optional(),
  locationSource: z.string().nullable().optional(),
  locationVerificationStatus: LocationVerificationStatus.optional(),
  lastLocationVerifiedAt: z.string().datetime().nullable().optional(),
  rating: z.number().min(0).max(5).optional(),
  imageUrl: z.string().optional(),
  formats: z.array(z.string()),
  soundSystems: z.array(z.string()).optional(),
  facilities: z.array(z.string()),
  verified: z.boolean(),
  dataQuality: DataQuality,
  source: z.string(),
  lastUpdatedAt: z.string(),
  shows: z.array(ShowSchema)
});
function hasVerifiedTheatreLocation(theatre) {
  return theatre.locationVerificationStatus === "verified" && Boolean(theatre.locationSource?.trim()) && Boolean(theatre.lastLocationVerifiedAt && Number.isFinite(Date.parse(theatre.lastLocationVerifiedAt))) && Number.isFinite(theatre.lat) && theatre.lat >= -90 && theatre.lat <= 90 && Number.isFinite(theatre.lng) && theatre.lng >= -180 && theatre.lng <= 180;
}
var CompareQuerySchema = z.object({ movie: z.string().default("rekhachithram"), region: z.string().default("kochi"), date: z.string().optional(), sort: z.enum(["best_value", "lowest_price", "nearest", "earliest", "most_available"]).default("best_value"), language: z.string().optional(), format: z.string().optional(), sound: z.string().optional(), maxPrice: z.coerce.number().optional(), lat: z.coerce.number().optional(), lng: z.coerce.number().optional() });
var OperatorShowInputSchema = z.object({ movieId: z.string(), startsAt: z.string().datetime(), format: z.string().min(1), language: z.string().min(1), priceFromPaise: z.number().int().nonnegative(), availableSeats: z.number().int().nonnegative().nullable().default(null) });
var OperatorFeedSchema = z.object({ shows: z.array(OperatorShowInputSchema).min(1).max(500) });
var CommunityReportSchema = z.object({ theatreId: z.string(), note: z.string().min(10).max(500), observedAt: z.string().datetime() });
var AlertSchema = z.object({ email: z.string().email(), showId: z.string(), kind: z.enum(["price_drop", "availability", "reminder"]).default("availability") });
var TheatreClaimSchema = z.object({ theatreId: z.string(), operatorName: z.string().min(2).max(120), email: z.string().email() });
var OperatorSignupSchema = z.object({ email: z.string().email(), password: z.string().min(8).max(128), theatreId: z.string() });
var OperatorLoginSchema = z.object({ email: z.string().email(), password: z.string().min(8).max(128) });
var CsvImportSchema = z.object({ csv: z.string().min(10).max(2e6) });

// apps/api/src/routes/ingest.ts
import { Hono } from "hono";
import { z as z2 } from "zod";
var FeedItemSchema = z2.object({
  city: z2.string().min(1).max(100).optional(),
  theatre: z2.string().max(200).optional(),
  movie: z2.string().max(200).optional(),
  starts_at: z2.string().optional(),
  language: z2.string().max(50).optional(),
  format: z2.string().max(50).optional(),
  screen: z2.string().max(50).optional(),
  category: z2.string().max(50).optional(),
  price: z2.number().nonnegative().finite().optional(),
  status: z2.enum(["selling", "fast_filling", "sold_out", "cancelled"]).optional(),
  available_seats: z2.number().int().nonnegative().nullable().optional(),
  booking_url: z2.string().url().optional().nullable(),
  movie_id: z2.string().max(100).optional(),
  theatre_id: z2.string().max(100).optional(),
  show_id: z2.string().max(100).optional(),
  provider: z2.string().max(60).optional(),
  source_type: z2.string().max(60).optional(),
  source_updated_at: z2.string().max(64).optional(),
  external_movie_id: z2.string().max(100).optional(),
  external_theatre_id: z2.string().max(100).optional()
});
var FeedSchema = z2.object({
  city: z2.string().min(1).max(100),
  items: z2.array(FeedItemSchema).min(1).max(200),
  source: z2.string().min(1).max(100)
});
var memoryIngestStore = {
  cities: /* @__PURE__ */ new Map(),
  movies: /* @__PURE__ */ new Map(),
  theatres: /* @__PURE__ */ new Map(),
  shows: /* @__PURE__ */ new Map()
};
function validateFeedItem(item, feedCity) {
  if (!item.city || item.city !== feedCity) return { ok: false, reason: "city mismatch or missing" };
  if (!item.theatre || item.theatre.length === 0) return { ok: false, reason: "missing theatre" };
  if (!item.movie || item.movie.length === 0) return { ok: false, reason: "missing movie" };
  if (!item.starts_at || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(item.starts_at)) return { ok: false, reason: "starts_at must be YYYY-MM-DD HH:MM:SS" };
  if (!item.language || item.language.length === 0) return { ok: false, reason: "missing language" };
  if (!item.format || item.format.length === 0) return { ok: false, reason: "missing format" };
  if (!item.screen || item.screen.length === 0) return { ok: false, reason: "missing screen" };
  if (!item.category || item.category.length === 0) return { ok: false, reason: "missing category" };
  if (typeof item.price !== "number" || !Number.isFinite(item.price) || item.price < 0) return { ok: false, reason: "price must be a non-negative number" };
  return { ok: true, item };
}
var ingest = new Hono();
ingest.use("*", async (c, next) => {
  const expected = c.env?.INGESTION_API_KEY ?? (typeof process !== "undefined" ? process.env.INGESTION_API_KEY : void 0);
  if (!expected) {
    return c.json({ error: { code: "CONFIG_ERROR", message: "Ingestion key is not configured" } }, 500);
  }
  const auth = c.req.header("authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (token.length !== expected.length) {
    return c.json({ error: { code: "UNAUTHORIZED", message: "Invalid or missing ingestion API key" } }, 401);
  }
  let diff = 0;
  for (let i = 0; i < token.length; i += 1) diff |= token.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0) {
    return c.json({ error: { code: "UNAUTHORIZED", message: "Invalid or missing ingestion API key" } }, 401);
  }
  await next();
});
ingest.post("/", async (c) => {
  const db = c.env?.DB;
  const body = await c.req.json();
  const parsed = FeedSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: { code: "VALIDATION_ERROR", message: "Feed did not match the ingestion schema", details: parsed.error.flatten() } }, 400);
  }
  const feed = parsed.data;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  let citiesInserted = 0;
  let moviesInserted = 0;
  let theatresInserted = 0;
  let showsInserted = 0;
  let pricesInserted = 0;
  let skipped = 0;
  let accepted = 0;
  try {
    const citySlug = feed.city.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const regionId = `reg-${citySlug}`;
    if (db) {
      await db.prepare(
        `INSERT INTO regions (id, state, district, city, slug, lat, lng, is_active, created_at, updated_at)
         VALUES (?, 'Kerala', ?, ?, ?, 9.9312, 76.2673, 1, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET city = excluded.city, updated_at = excluded.updated_at`
      ).bind(regionId, feed.city, feed.city, citySlug, now, now).run().catch(() => {
      });
      await db.prepare(
        `INSERT INTO cities (id, name, slug, state, district, lat, lng, is_active, source, last_updated_at, created_at)
         VALUES (?, ?, ?, 'Kerala', ?, 9.9312, 76.2673, 1, ?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET name = excluded.name, last_updated_at = excluded.last_updated_at`
      ).bind(`city-${citySlug}`, feed.city, citySlug, feed.city, feed.source, now, now).run();
    } else {
      memoryIngestStore.cities.set(citySlug, { id: `city-${citySlug}`, name: feed.city, slug: citySlug, state: "Kerala", district: feed.city, lat: 9.9312, lng: 76.2673, isActive: true });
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
        const movieSlug = row.movie.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        const movieId = row.movie_id ?? `mov-${movieSlug}`;
        const theatreSlug = row.theatre.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        const theatreId = row.theatre_id ?? `thr-${citySlug}-${theatreSlug}`;
        const showId = row.show_id ?? `show-${theatreId}-${row.screen}-${row.starts_at.replace(/[^0-9]/g, "")}`;
        const startsAtIso = (/* @__PURE__ */ new Date(`${row.starts_at.replace(" ", "T")}+05:30`)).toISOString();
        const showStatus = row.status ?? "selling";
        const providerCode = row.provider ?? (feed.source.toLowerCase().includes("bookmyshow") || feed.source.toLowerCase().includes("bms") ? "bookmyshow" : feed.source);
        const sourceType = row.source_type ?? "authorized_feed";
        const sourceUpdatedAt = row.source_updated_at ?? now;
        const externalMovieId = row.external_movie_id ?? movieId;
        const externalTheatreId = row.external_theatre_id ?? theatreId;
        const priceId = `price-${showId}-${row.category.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
        const pricePaise = Math.round(row.price * 100);
        if (db) {
          await db.prepare(
            `INSERT INTO movies (id, title, slug, synopsis, runtime_minutes, certification, languages_json, genres_json, poster_url, status, source, data_quality, last_updated_at, created_at, updated_at)
             VALUES (?, ?, ?, '', NULL, NULL, ?, '[]', NULL, 'now_showing', ?, 'live', ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET title = excluded.title, last_updated_at = excluded.last_updated_at, updated_at = excluded.updated_at`
          ).bind(movieId, row.movie, movieSlug, JSON.stringify([row.language]), feed.source, now, now, now).run();
          moviesInserted += 1;
          await db.prepare(
            `INSERT INTO theatres (id, name, slug, address, region_id, lat, lng, rating, facilities_json, formats_json, verified, source, data_quality, last_updated_at, created_at, updated_at)
             VALUES (?, ?, ?, '', ?, 9.9312, 76.2673, NULL, '[]', ?, 0, ?, 'live', ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, last_updated_at = excluded.last_updated_at, updated_at = excluded.updated_at`
          ).bind(theatreId, row.theatre, theatreSlug, regionId, JSON.stringify([row.format]), feed.source, now, now, now).run();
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
          ).bind(showId, movieId, theatreId, startsAtIso, row.language, row.format, showStatus, feed.source, providerCode, sourceType, sourceUpdatedAt, now, externalMovieId, externalTheatreId, now, now, now, row.screen).run();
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
          ).bind(priceId, showId, row.category, pricePaise, pricePaise, feed.source, now).run();
          pricesInserted += 1;
        } else {
          memoryIngestStore.movies.set(movieId, { id: movieId, title: row.movie, slug: movieSlug, language: row.language, status: "now_showing", source: feed.source, dataQuality: "live", lastUpdatedAt: now });
          memoryIngestStore.theatres.set(theatreId, { id: theatreId, name: row.theatre, slug: theatreSlug, regionSlug: citySlug, address: `${feed.city}, Kerala`, lat: 9.9312, lng: 76.2673, rating: 4.3, formats: [row.format], source: feed.source, dataQuality: "live", lastUpdatedAt: now });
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
            prices
          });
          moviesInserted += 1;
          theatresInserted += 1;
          showsInserted += 1;
          pricesInserted += 1;
        }
        accepted += 1;
      } catch (err) {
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
        receivedAt: now
      }
    });
  } catch (err) {
    console.error(`Ingestion failed: ${err instanceof Error ? err.message : String(err)}`);
    return c.json({ error: { code: "INGESTION_ERROR", message: "Feed ingestion failed; no existing data was modified" } }, 500);
  }
});
var ingest_default = ingest;

// apps/api/src/routes/catalog.ts
import { Hono as Hono2 } from "hono";

// packages/providers/src/data/district-snapshot.json
var district_snapshot_default = {
  generatedAt: "2026-12-06T16:47:49.785Z",
  source: "district",
  attribution: "Showtimes, formats and lowest ticket prices from District by Zomato public listings. District lists selected chains and multiplexes, not every theatre in Kerala.",
  locationAttribution: "Location data \xA9 OpenStreetMap contributors; unverified locations are not pinned.",
  coverage: {
    hubsDiscovered: 69,
    hubsRead: 69,
    hubsFailed: 0,
    theatres: 111,
    films: 24,
    shows: 428,
    activeShows: 416,
    staleShows: 12,
    lastRunAt: "2026-12-06T12:29:21.513Z",
    unmappedFormats: [],
    unassignedDistrictsCount: 0,
    gatesPassed: true
  },
  cities: [
    {
      slug: "thiruvananthapuram",
      name: "Thiruvananthapuram",
      district: "Thiruvananthapuram",
      aliases: [
        "trivandrum"
      ],
      citySlugs: [
        "trivandrum"
      ],
      theatresCount: 5,
      filmsCount: 17,
      showsCount: 47,
      activeShowsCount: 44,
      nearestTheatres: []
    },
    {
      slug: "kollam",
      name: "Kollam",
      district: "Kollam",
      aliases: [],
      citySlugs: [],
      theatresCount: 3,
      filmsCount: 4,
      showsCount: 7,
      activeShowsCount: 7,
      nearestTheatres: []
    },
    {
      slug: "pathanamthitta",
      name: "Pathanamthitta",
      district: "Pathanamthitta",
      aliases: [],
      citySlugs: [],
      theatresCount: 1,
      filmsCount: 3,
      showsCount: 4,
      activeShowsCount: 4,
      nearestTheatres: []
    },
    {
      slug: "alappuzha",
      name: "Alappuzha",
      district: "Alappuzha",
      aliases: [],
      citySlugs: [],
      theatresCount: 3,
      filmsCount: 5,
      showsCount: 13,
      activeShowsCount: 12,
      nearestTheatres: []
    },
    {
      slug: "kottayam",
      name: "Kottayam",
      district: "Kottayam",
      aliases: [],
      citySlugs: [],
      theatresCount: 0,
      filmsCount: 0,
      showsCount: 0,
      activeShowsCount: 0,
      nearestTheatres: [
        {
          id: "dist-thr-1049289",
          name: "Pan Cinemas 4K RGB LASER, Alappuzha",
          slug: "pan-cinemas-4k-rgb-laser-alappuzha",
          address: "Vatikad Road, Kaichoondi, Alappuzha, Kerala 688013, India",
          district: "Alappuzha",
          districtSlug: "alappuzha",
          distanceKm: 21.9,
          sourceUrl: "https://www.district.in/movies/pan-cinemas-4k-rgb-laser-alappuzha-CD1049289"
        },
        {
          id: "dist-thr-1075662",
          name: "AEC Cinemas 4K ATMOS 360 Surround, Alappuzha",
          slug: "aec-cinemas-4k-atmos-360-surround-alappuzha",
          address: "AEC Cinemas, AVJ Junction, Erezha, Mullakkal, Alappuzha, Kerala 688011, India",
          district: "Alappuzha",
          districtSlug: "alappuzha",
          distanceKm: 22.2,
          sourceUrl: "https://www.district.in/movies/aec-cinemas-4k-atmos-360-surround-alappuzha-CD1075662"
        },
        {
          id: "dist-thr-5061",
          name: "V Cinema, MC Road, Koothattukulam",
          slug: "v-cinema-mc-road-koothattukulam",
          address: "MC Road, Koothattukulam, Kerala 686662, India",
          district: "Ernakulam",
          districtSlug: "ernakulam",
          distanceKm: 30.2,
          sourceUrl: "https://www.district.in/movies/v-cinema-mc-road-koothattukulam-CD5061"
        },
        {
          id: "dist-thr-1049288",
          name: "PAN CINEMAS 4K ATMOS, Arakkunnam",
          slug: "pan-cinemas-4k-atmos-arakkunnam",
          address: "Near St. Joseph Catholic Church, Arakkunnam - Piravom Road, Ernakulam, Kerala 682313, India",
          district: "Ernakulam",
          districtSlug: "ernakulam",
          distanceKm: 34.4,
          sourceUrl: "https://www.district.in/movies/pan-cinemas-4k-atmos-arakkunnam-CD1049288"
        },
        {
          id: "dist-thr-1102474",
          name: "Dreambig Prathibha Theatre, Mavelikkara",
          slug: "dreambig-prathibha-theatre-mavelikkara",
          address: "Prathibha Cinemas \u2013 Dreambig Prathibha Theatre, Puthiyakavu, Mavelikkara, Alappuzha District, Kerala 690103, India",
          district: "Alappuzha",
          districtSlug: "alappuzha",
          distanceKm: 37.6,
          sourceUrl: "https://www.district.in/movies/dreambig-prathibha-theatre-mavelikkara-CD1102474"
        },
        {
          id: "dist-thr-1004640",
          name: "Chembakassery Vettukattil Cinema, Velloorkunnam, Muvattupuzha",
          slug: "chembakassery-vettukattil-cinema-velloorkunnam-muvattupuzha",
          address: "Vettukattil Cinemas, Velloorkunnam, Muvattupuzha, Kerala 686673, India",
          district: "Ernakulam",
          districtSlug: "ernakulam",
          distanceKm: 44.7,
          sourceUrl: "https://www.district.in/movies/chembakassery-vettukattil-cinema-velloorkunnam-muvattupuzha-CD1004640"
        }
      ]
    },
    {
      slug: "idukki",
      name: "Idukki",
      district: "Idukki",
      aliases: [],
      citySlugs: [],
      theatresCount: 1,
      filmsCount: 1,
      showsCount: 1,
      activeShowsCount: 1,
      nearestTheatres: []
    },
    {
      slug: "ernakulam",
      name: "Ernakulam",
      district: "Ernakulam",
      aliases: [
        "kochi"
      ],
      citySlugs: [
        "kochi"
      ],
      theatresCount: 14,
      filmsCount: 20,
      showsCount: 99,
      activeShowsCount: 99,
      nearestTheatres: []
    },
    {
      slug: "thrissur",
      name: "Thrissur",
      district: "Thrissur",
      aliases: [],
      citySlugs: [],
      theatresCount: 19,
      filmsCount: 9,
      showsCount: 66,
      activeShowsCount: 65,
      nearestTheatres: []
    },
    {
      slug: "palakkad",
      name: "Palakkad",
      district: "Palakkad",
      aliases: [],
      citySlugs: [],
      theatresCount: 20,
      filmsCount: 10,
      showsCount: 44,
      activeShowsCount: 40,
      nearestTheatres: []
    },
    {
      slug: "malappuram",
      name: "Malappuram",
      district: "Malappuram",
      aliases: [],
      citySlugs: [],
      theatresCount: 20,
      filmsCount: 10,
      showsCount: 61,
      activeShowsCount: 59,
      nearestTheatres: []
    },
    {
      slug: "kozhikode",
      name: "Kozhikode",
      district: "Kozhikode",
      aliases: [
        "calicut"
      ],
      citySlugs: [
        "calicut"
      ],
      theatresCount: 15,
      filmsCount: 11,
      showsCount: 59,
      activeShowsCount: 58,
      nearestTheatres: []
    },
    {
      slug: "wayanad",
      name: "Wayanad",
      district: "Wayanad",
      aliases: [],
      citySlugs: [],
      theatresCount: 3,
      filmsCount: 3,
      showsCount: 3,
      activeShowsCount: 3,
      nearestTheatres: []
    },
    {
      slug: "kannur",
      name: "Kannur",
      district: "Kannur",
      aliases: [],
      citySlugs: [],
      theatresCount: 4,
      filmsCount: 5,
      showsCount: 18,
      activeShowsCount: 18,
      nearestTheatres: []
    },
    {
      slug: "kasaragod",
      name: "Kasaragod",
      district: "Kasaragod",
      aliases: [],
      citySlugs: [],
      theatresCount: 3,
      filmsCount: 4,
      showsCount: 6,
      activeShowsCount: 6,
      nearestTheatres: []
    }
  ],
  movies: [
    {
      id: "dist-mov-27",
      title: "Mayan: Beyond the Shadows",
      rawTitles: [
        "Mayan: Beyond the Shadows"
      ],
      slug: "mayan-beyond-the-shadows",
      synopsis: "",
      languages: [
        "Malayalam"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:26:42.930Z",
      voteAverage: 7.8,
      ratingSource: "imdb",
      imdbId: "tt40919730"
    },
    {
      id: "dist-mov-26",
      title: "Hail Mary",
      rawTitles: [
        "Hail Mary"
      ],
      slug: "hail-mary",
      synopsis: "",
      languages: [
        "Malayalam"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:26:41.501Z",
      voteAverage: 7.6,
      ratingSource: "imdb",
      imdbId: "tt44090225"
    },
    {
      id: "dist-mov-29",
      title: "Ramayana",
      rawTitles: [
        "Ramayana"
      ],
      slug: "ramayana",
      synopsis: "",
      languages: [
        "Malayalam"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:26:41.501Z",
      voteAverage: 8.2,
      ratingSource: "imdb",
      imdbId: "tt27988879"
    },
    {
      id: "dist-mov-24",
      title: "AOT",
      rawTitles: [
        "AOT"
      ],
      slug: "aot",
      synopsis: "",
      languages: [
        "Malayalam"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:26:41.501Z",
      voteAverage: 8.6,
      ratingSource: "imdb",
      imdbId: "tt33044571"
    },
    {
      id: "dist-mov-41",
      title: "Many Many Happy Returns",
      rawTitles: [
        "Many Many Happy Returns"
      ],
      slug: "many-many-happy-returns",
      synopsis: "",
      languages: [
        "Malayalam"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:26:42.930Z"
    },
    {
      id: "dist-mov-47",
      title: "Ramayana",
      rawTitles: [
        "Ramayana"
      ],
      slug: "ramayana-47",
      synopsis: "",
      languages: [
        "Hindi"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:27:12.139Z",
      voteAverage: 8.2,
      ratingSource: "imdb",
      imdbId: "tt27988879"
    },
    {
      id: "dist-mov-43",
      title: "Maatrubhumi: May War Rest in Peace",
      rawTitles: [
        "Maatrubhumi: May War Rest in Peace"
      ],
      slug: "maatrubhumi-may-war-rest-in-peace",
      synopsis: "",
      languages: [
        "Hindi"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:26:53.810Z"
    },
    {
      id: "dist-mov-25",
      title: "Cosmic Samson",
      rawTitles: [
        "Cosmic Samson"
      ],
      slug: "cosmic-samson",
      synopsis: "",
      languages: [
        "Malayalam"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:26:53.810Z",
      voteAverage: 7.4,
      ratingSource: "imdb",
      imdbId: "tt39139918"
    },
    {
      id: "dist-mov-30",
      title: "Alias Rukmini",
      rawTitles: [
        "Alias Rukmini"
      ],
      slug: "alias-rukmini",
      synopsis: "",
      languages: [
        "Telugu"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:27:19.096Z",
      voteAverage: 9.4,
      ratingSource: "imdb",
      imdbId: "tt43731538"
    },
    {
      id: "dist-mov-32",
      title: "Godzilla Minus Zero",
      rawTitles: [
        "Godzilla Minus Zero"
      ],
      slug: "godzilla-minus-zero",
      synopsis: "",
      languages: [
        "Japanese"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:27:19.096Z",
      voteAverage: 7.8,
      ratingSource: "imdb",
      imdbId: "tt34384661"
    },
    {
      id: "dist-mov-51",
      title: "Dune: Part Two (2024)",
      rawTitles: [
        "Dune: Part Two (2024)"
      ],
      slug: "dune-part-two-2024",
      synopsis: "",
      languages: [
        "English"
      ],
      genres: [],
      year: 2024,
      releaseYear: 2024,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:27:19.096Z"
    },
    {
      id: "dist-mov-50",
      title: "Eetha",
      rawTitles: [
        "Eetha"
      ],
      slug: "eetha",
      synopsis: "",
      languages: [
        "Hindi"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:27:16.158Z"
    },
    {
      id: "dist-mov-28",
      title: "O.M: Operation Mole",
      rawTitles: [
        "O.M: Operation Mole"
      ],
      slug: "o-m-operation-mole",
      synopsis: "",
      languages: [
        "Tamil"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:27:12.139Z",
      voteAverage: 8.7,
      ratingSource: "imdb",
      imdbId: "tt34515768"
    },
    {
      id: "dist-mov-33",
      title: "Prempaatta",
      rawTitles: [
        "Prempaatta"
      ],
      slug: "prempaatta",
      synopsis: "",
      languages: [
        "Malayalam"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:27:21.806Z",
      voteAverage: 8.1,
      ratingSource: "imdb",
      imdbId: "tt38492881"
    },
    {
      id: "dist-mov-42",
      title: "Train",
      rawTitles: [
        "Train"
      ],
      slug: "train",
      synopsis: "",
      languages: [
        "Tamil"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:26:42.930Z"
    },
    {
      id: "dist-mov-44",
      title: "Vrushakarma",
      rawTitles: [
        "Vrushakarma"
      ],
      slug: "vrushakarma",
      synopsis: "",
      languages: [
        "Tamil"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:26:53.810Z"
    },
    {
      id: "dist-mov-36",
      title: "You Can See Everything",
      rawTitles: [
        "You Can See Everything"
      ],
      slug: "you-can-see-everything",
      synopsis: "",
      languages: [
        "English"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:27:21.806Z",
      voteAverage: 8.7,
      ratingSource: "imdb",
      imdbId: "tt45368240"
    },
    {
      id: "dist-mov-48",
      title: "Violent Night 2",
      rawTitles: [
        "Violent Night 2"
      ],
      slug: "violent-night-2",
      synopsis: "",
      languages: [
        "English"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:27:12.139Z"
    },
    {
      id: "dist-mov-49",
      title: "Vrushakarma",
      rawTitles: [
        "Vrushakarma"
      ],
      slug: "vrushakarma-49",
      synopsis: "",
      languages: [
        "Telugu"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:27:12.139Z"
    },
    {
      id: "dist-mov-46",
      title: "Makkal Kaavalan",
      rawTitles: [
        "Makkal Kaavalan"
      ],
      slug: "makkal-kaavalan",
      synopsis: "",
      languages: [
        "Tamil"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:27:12.139Z"
    },
    {
      id: "dist-mov-53",
      title: "Ramayana",
      rawTitles: [
        "Ramayana"
      ],
      slug: "ramayana-53",
      synopsis: "",
      languages: [
        "Tamil"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:28:56.207Z",
      voteAverage: 8.2,
      ratingSource: "imdb",
      imdbId: "tt27988879"
    },
    {
      id: "dist-mov-45",
      title: "Hello Kadhal",
      rawTitles: [
        "Hello Kadhal"
      ],
      slug: "hello-kadhal",
      synopsis: "",
      languages: [
        "Tamil"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:27:08.052Z"
    },
    {
      id: "dist-mov-52",
      title: "Sidhu",
      rawTitles: [
        "Sidhu"
      ],
      slug: "sidhu",
      synopsis: "",
      languages: [
        "Malayalam"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:27:46.861Z"
    },
    {
      id: "dist-mov-54",
      title: "Above the Below",
      rawTitles: [
        "Above the Below"
      ],
      slug: "above-the-below",
      synopsis: "",
      languages: [
        "English"
      ],
      genres: [],
      year: 2026,
      releaseYear: 2026,
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-06T12:29:00.165Z"
    }
  ],
  theatres: [
    {
      id: "dist-thr-1075662",
      name: "AEC Cinemas 4K ATMOS 360 Surround, Alappuzha",
      slug: "aec-cinemas-4k-atmos-360-surround-alappuzha",
      address: "AEC Cinemas, AVJ Junction, Erezha, Mullakkal, Alappuzha, Kerala 688011, India",
      pin: "688011",
      district: "Alappuzha",
      districtSlug: "alappuzha",
      districtConfidence: "address",
      sourceHub: "alappuzha",
      sourceHubs: [
        "alappuzha",
        "cherthala",
        "thiruvalla"
      ],
      sourceUrl: "https://www.district.in/movies/aec-cinemas-4k-atmos-360-surround-alappuzha-CD1075662",
      cityName: "Alappuzha",
      lat: 9.4983465,
      lng: 76.3430765,
      mapLocationVerified: true,
      locationSource: "Google Maps place listing: AEC CINEMAS, Alappuzha (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "AUDI 1",
        "AUDI 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:26:46.669Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-1988",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:00:00+05:30",
          date: "2026-12-06",
          time: "18:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 34,
          bookingUrl: "https://www.district.in/movies/aec-cinemas-4k-atmos-360-surround-alappuzha-CD1075662",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:46.669Z",
          lastUpdatedAt: "2026-12-06T12:26:46.669Z"
        },
        {
          id: "dist-show-1987",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 28,
          bookingUrl: "https://www.district.in/movies/aec-cinemas-4k-atmos-360-surround-alappuzha-CD1075662",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:46.669Z",
          lastUpdatedAt: "2026-12-06T12:26:46.669Z"
        },
        {
          id: "dist-show-1989",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 56,
          bookingUrl: "https://www.district.in/movies/aec-cinemas-4k-atmos-360-surround-alappuzha-CD1075662",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:46.669Z",
          lastUpdatedAt: "2026-12-06T12:26:46.669Z"
        },
        {
          id: "dist-show-1991",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "AUDI 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 11,
          bookingUrl: "https://www.district.in/movies/aec-cinemas-4k-atmos-360-surround-alappuzha-CD1075662",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:46.669Z",
          lastUpdatedAt: "2026-12-06T12:26:46.669Z"
        },
        {
          id: "dist-show-1990",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:55:00+05:30",
          date: "2026-12-06",
          time: "23:55",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 181,
          bookingUrl: "https://www.district.in/movies/aec-cinemas-4k-atmos-360-surround-alappuzha-CD1075662",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:46.669Z",
          lastUpdatedAt: "2026-12-06T12:26:46.669Z"
        }
      ]
    },
    {
      id: "dist-thr-1102474",
      name: "Dreambig Prathibha Theatre, Mavelikkara",
      slug: "dreambig-prathibha-theatre-mavelikkara",
      address: "Prathibha Cinemas \u2013 Dreambig Prathibha Theatre, Puthiyakavu, Mavelikkara, Alappuzha District, Kerala 690103, India",
      pin: "690103",
      district: "Alappuzha",
      districtSlug: "alappuzha",
      districtConfidence: "address",
      sourceHub: "adoor",
      sourceHubs: [
        "adoor",
        "kayamkulam",
        "mavelikara",
        "pandalam",
        "thiruvalla"
      ],
      sourceUrl: "https://www.district.in/movies/dreambig-prathibha-theatre-mavelikkara-CD1102474",
      cityName: "Mavelikara",
      lat: 9.254565,
      lng: 76.545192,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 1,
      screens: [
        "SCREEN 1"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-10"
      ],
      lastSeen: "2026-12-06T12:26:44.106Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-1979",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12e3,
          lowestPrice: 120,
          currency: "INR",
          availableSeats: 623,
          bookingUrl: "https://www.district.in/movies/dreambig-prathibha-theatre-mavelikkara-CD1102474",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:44.106Z",
          lastUpdatedAt: "2026-12-06T12:26:44.106Z"
        }
      ]
    },
    {
      id: "dist-thr-1049289",
      name: "Pan Cinemas 4K RGB LASER, Alappuzha",
      slug: "pan-cinemas-4k-rgb-laser-alappuzha",
      address: "Vatikad Road, Kaichoondi, Alappuzha, Kerala 688013, India",
      pin: "688013",
      district: "Alappuzha",
      districtSlug: "alappuzha",
      districtConfidence: "address",
      sourceHub: "alappuzha",
      sourceHubs: [
        "alappuzha",
        "cherthala",
        "thiruvalla"
      ],
      sourceUrl: "https://www.district.in/movies/pan-cinemas-4k-rgb-laser-alappuzha-CD1049289",
      cityName: "Alappuzha",
      lat: 9.514114,
      lng: 76.33888,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 3,
      screens: [
        "SCREEN 1",
        "SCREEN 2",
        "SCREEN 3"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:26:45.343Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-1983",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:00:00+05:30",
          date: "2026-12-06",
          time: "18:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "stale",
          listingStatus: "stale",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: null,
          bookingUrl: "https://www.district.in/movies/pan-cinemas-4k-rgb-laser-alappuzha-CD1049289",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:19:40.367Z",
          lastUpdatedAt: "2026-12-06T12:19:40.367Z"
        },
        {
          id: "dist-show-1986",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 21e3,
          lowestPrice: 210,
          currency: "INR",
          availableSeats: null,
          bookingUrl: "https://www.district.in/movies/pan-cinemas-4k-rgb-laser-alappuzha-CD1049289",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:45.343Z",
          lastUpdatedAt: "2026-12-06T12:26:45.343Z"
        },
        {
          id: "dist-show-1981",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T19:15:00+05:30",
          date: "2026-12-06",
          time: "19:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: null,
          bookingUrl: "https://www.district.in/movies/pan-cinemas-4k-rgb-laser-alappuzha-CD1049289",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:45.343Z",
          lastUpdatedAt: "2026-12-06T12:26:45.343Z"
        },
        {
          id: "dist-show-1984",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T20:50:00+05:30",
          date: "2026-12-06",
          time: "20:50",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: null,
          bookingUrl: "https://www.district.in/movies/pan-cinemas-4k-rgb-laser-alappuzha-CD1049289",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:45.343Z",
          lastUpdatedAt: "2026-12-06T12:26:45.343Z"
        },
        {
          id: "dist-show-1980",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T22:10:00+05:30",
          date: "2026-12-06",
          time: "22:10",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: null,
          bookingUrl: "https://www.district.in/movies/pan-cinemas-4k-rgb-laser-alappuzha-CD1049289",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:45.343Z",
          lastUpdatedAt: "2026-12-06T12:26:45.343Z"
        },
        {
          id: "dist-show-1982",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T22:35:00+05:30",
          date: "2026-12-06",
          time: "22:35",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: null,
          bookingUrl: "https://www.district.in/movies/pan-cinemas-4k-rgb-laser-alappuzha-CD1049289",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:45.343Z",
          lastUpdatedAt: "2026-12-06T12:26:45.343Z"
        },
        {
          id: "dist-show-1985",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:35:00+05:30",
          date: "2026-12-06",
          time: "23:35",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: null,
          bookingUrl: "https://www.district.in/movies/pan-cinemas-4k-rgb-laser-alappuzha-CD1049289",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:45.343Z",
          lastUpdatedAt: "2026-12-06T12:26:45.343Z"
        }
      ]
    },
    {
      id: "dist-thr-1004640",
      name: "Chembakassery Vettukattil Cinema, Velloorkunnam, Muvattupuzha",
      slug: "chembakassery-vettukattil-cinema-velloorkunnam-muvattupuzha",
      address: "Vettukattil Cinemas, Velloorkunnam, Muvattupuzha, Kerala 686673, India",
      pin: "686673",
      district: "Ernakulam",
      districtSlug: "ernakulam",
      districtConfidence: "address",
      sourceHub: "sitemap-cinema-detail",
      sourceHubs: [
        "sitemap-cinema-detail"
      ],
      sourceUrl: "https://www.district.in/movies/chembakassery-vettukattil-cinema-velloorkunnam-muvattupuzha-CD1004640",
      cityName: "Muvattupuzha",
      lat: 9.989841,
      lng: 76.578492,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: null,
      screens: [],
      sessionDates: [],
      lastSeen: "2026-12-06T12:29:05.424Z",
      formats: [],
      shows: []
    },
    {
      id: "dist-thr-122",
      name: "Cinepolis Centre Square Mall, Ernakulam, Kochi",
      slug: "cinepolis-centre-square-mall-ernakulam-kochi",
      address: "Central Mall, Mahatma Gandhi Road, Ernakulam, Kerala 682035, India",
      pin: "682035",
      district: "Ernakulam",
      districtSlug: "ernakulam",
      districtConfidence: "address",
      sourceHub: "angamaly",
      sourceHubs: [
        "angamaly",
        "arakkunnam",
        "kalady",
        "kochi",
        "kodungallur",
        "mala",
        "north-paravur"
      ],
      sourceUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
      cityName: "Kochi",
      lat: 9.977872,
      lng: 76.283164,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 8,
      screens: [
        "IMAX",
        "SCREEN 1",
        "SCREEN 3",
        "SCREEN 4",
        "SCREEN 5",
        "SCREEN 6",
        "SCREEN 7",
        "SCREEN 8"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-16",
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
        "2026-12-20"
      ],
      lastSeen: "2026-12-06T12:27:19.096Z",
      formats: [
        "2k-digital",
        "3d",
        "imax"
      ],
      shows: [
        {
          id: "dist-show-2109",
          movieId: "dist-mov-47",
          startsAt: "2026-12-06T18:55:00+05:30",
          date: "2026-12-06",
          time: "18:55",
          language: "Hindi",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 7",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 28,
          bookingUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:19.096Z",
          lastUpdatedAt: "2026-12-06T12:27:19.096Z"
        },
        {
          id: "dist-show-2100",
          movieId: "dist-mov-43",
          startsAt: "2026-12-06T19:20:00+05:30",
          date: "2026-12-06",
          time: "19:20",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 8",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 9,
          bookingUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:19.096Z",
          lastUpdatedAt: "2026-12-06T12:27:19.096Z"
        },
        {
          id: "dist-show-2102",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:20:00+05:30",
          date: "2026-12-06",
          time: "19:20",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 4,
          bookingUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:19.096Z",
          lastUpdatedAt: "2026-12-06T12:27:19.096Z"
        },
        {
          id: "dist-show-2096",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 6",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 110,
          bookingUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:19.096Z",
          lastUpdatedAt: "2026-12-06T12:27:19.096Z"
        },
        {
          id: "dist-show-2099",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 80,
          bookingUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:19.096Z",
          lastUpdatedAt: "2026-12-06T12:27:19.096Z"
        },
        {
          id: "dist-show-2103",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:35:00+05:30",
          date: "2026-12-06",
          time: "19:35",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 5,
          bookingUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:19.096Z",
          lastUpdatedAt: "2026-12-06T12:27:19.096Z"
        },
        {
          id: "dist-show-2095",
          movieId: "dist-mov-30",
          startsAt: "2026-12-06T19:45:00+05:30",
          date: "2026-12-06",
          time: "19:45",
          language: "Telugu",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 5",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 89,
          bookingUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:19.096Z",
          lastUpdatedAt: "2026-12-06T12:27:19.096Z"
        },
        {
          id: "dist-show-2098",
          movieId: "dist-mov-32",
          startsAt: "2026-12-06T20:20:00+05:30",
          date: "2026-12-06",
          time: "20:20",
          language: "Japanese",
          format: "IMAX 2D",
          formatRaw: "IMAX 2D",
          formatSlug: "imax",
          screen: "IMAX",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 4e4,
          lowestPrice: 400,
          currency: "INR",
          availableSeats: 164,
          bookingUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:19.096Z",
          lastUpdatedAt: "2026-12-06T12:27:19.096Z"
        },
        {
          id: "dist-show-2101",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T22:10:00+05:30",
          date: "2026-12-06",
          time: "22:10",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 6",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 140,
          bookingUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:19.096Z",
          lastUpdatedAt: "2026-12-06T12:27:19.096Z"
        },
        {
          id: "dist-show-2104",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 8",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 34,
          bookingUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:19.096Z",
          lastUpdatedAt: "2026-12-06T12:27:19.096Z"
        },
        {
          id: "dist-show-2105",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:35:00+05:30",
          date: "2026-12-06",
          time: "22:35",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 20,
          bookingUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:19.096Z",
          lastUpdatedAt: "2026-12-06T12:27:19.096Z"
        },
        {
          id: "dist-show-2106",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:40:00+05:30",
          date: "2026-12-06",
          time: "22:40",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 38,
          bookingUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:19.096Z",
          lastUpdatedAt: "2026-12-06T12:27:19.096Z"
        },
        {
          id: "dist-show-2097",
          movieId: "dist-mov-51",
          startsAt: "2026-12-06T22:45:00+05:30",
          date: "2026-12-06",
          time: "22:45",
          language: "English",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 7",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 167,
          bookingUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:19.096Z",
          lastUpdatedAt: "2026-12-06T12:27:19.096Z"
        },
        {
          id: "dist-show-2107",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:50:00+05:30",
          date: "2026-12-06",
          time: "22:50",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 55,
          bookingUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:19.096Z",
          lastUpdatedAt: "2026-12-06T12:27:19.096Z"
        },
        {
          id: "dist-show-2108",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:55:00+05:30",
          date: "2026-12-06",
          time: "22:55",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 5",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 25e3,
          lowestPrice: 250,
          currency: "INR",
          availableSeats: 21,
          bookingUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:19.096Z",
          lastUpdatedAt: "2026-12-06T12:27:19.096Z"
        },
        {
          id: "dist-show-2110",
          movieId: "dist-mov-47",
          startsAt: "2026-12-06T23:20:00+05:30",
          date: "2026-12-06",
          time: "23:20",
          language: "Hindi",
          format: "IMAX 3D",
          formatRaw: "IMAX 3D",
          formatSlug: "imax",
          screen: "IMAX",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 4e4,
          lowestPrice: 400,
          currency: "INR",
          availableSeats: 216,
          bookingUrl: "https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:19.096Z",
          lastUpdatedAt: "2026-12-06T12:27:19.096Z"
        }
      ]
    },
    {
      id: "dist-thr-1102475",
      name: "DreamBig Jawahar Cinemas, Kalady",
      slug: "dreambig-jawahar-cinemas-kalady",
      address: "Kalady Malayattoor Road, Thalayattumpilli, Kalady, Kerala 683574, India",
      pin: "683574",
      district: "Ernakulam",
      districtSlug: "ernakulam",
      districtConfidence: "address",
      sourceHub: "angamaly",
      sourceHubs: [
        "angamaly",
        "ashtamichira",
        "chalakudy",
        "kalady",
        "kodungallur",
        "kothamangalam",
        "mala",
        "muvattupuzha",
        "north-paravur"
      ],
      sourceUrl: "https://www.district.in/movies/dreambig-jawahar-cinemas-kalady-CD1102475",
      cityName: "Kalady",
      lat: 10.168841,
      lng: 76.443151,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 1,
      screens: [
        "SCREEN 1"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:27:10.777Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2053",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10300,
          lowestPrice: 103,
          currency: "INR",
          availableSeats: 263,
          bookingUrl: "https://www.district.in/movies/dreambig-jawahar-cinemas-kalady-CD1102475",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:10.777Z",
          lastUpdatedAt: "2026-12-06T12:27:10.777Z"
        }
      ]
    },
    {
      id: "dist-thr-119",
      name: "Joyalukkas Cinepolis VIP: Centre Square Mall, Kochi",
      slug: "joyalukkas-cinepolis-vip-centre-square-mall-kochi",
      address: "Central Mall, Mahatma Gandhi Road, Ernakulam, Kerala 682035, India",
      pin: "682035",
      district: "Ernakulam",
      districtSlug: "ernakulam",
      districtConfidence: "address",
      sourceHub: "angamaly",
      sourceHubs: [
        "angamaly",
        "arakkunnam",
        "kalady",
        "kochi",
        "kodungallur",
        "mala",
        "north-paravur"
      ],
      sourceUrl: "https://www.district.in/movies/joyalukkas-cinepolis-vip-centre-square-mall-kochi-CD119",
      cityName: "Kochi",
      lat: 9.977862,
      lng: 76.2831,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 3,
      screens: [
        "SCREEN 1",
        "SCREEN 2",
        "SCREEN 3"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
        "2026-12-20"
      ],
      lastSeen: "2026-12-06T12:27:20.385Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2112",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T19:10:00+05:30",
          date: "2026-12-06",
          time: "19:10",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 5e4,
          lowestPrice: 500,
          currency: "INR",
          availableSeats: 65,
          bookingUrl: "https://www.district.in/movies/joyalukkas-cinepolis-vip-centre-square-mall-kochi-CD119",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:20.385Z",
          lastUpdatedAt: "2026-12-06T12:27:20.385Z"
        },
        {
          id: "dist-show-2113",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 7e4,
          lowestPrice: 700,
          currency: "INR",
          availableSeats: 6,
          bookingUrl: "https://www.district.in/movies/joyalukkas-cinepolis-vip-centre-square-mall-kochi-CD119",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:20.385Z",
          lastUpdatedAt: "2026-12-06T12:27:20.385Z"
        },
        {
          id: "dist-show-2114",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:55:00+05:30",
          date: "2026-12-06",
          time: "19:55",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 7e4,
          lowestPrice: 700,
          currency: "INR",
          availableSeats: 9,
          bookingUrl: "https://www.district.in/movies/joyalukkas-cinepolis-vip-centre-square-mall-kochi-CD119",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:20.385Z",
          lastUpdatedAt: "2026-12-06T12:27:20.385Z"
        },
        {
          id: "dist-show-2115",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 55e3,
          lowestPrice: 550,
          currency: "INR",
          availableSeats: 39,
          bookingUrl: "https://www.district.in/movies/joyalukkas-cinepolis-vip-centre-square-mall-kochi-CD119",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:20.385Z",
          lastUpdatedAt: "2026-12-06T12:27:20.385Z"
        },
        {
          id: "dist-show-2111",
          movieId: "dist-mov-50",
          startsAt: "2026-12-06T22:40:00+05:30",
          date: "2026-12-06",
          time: "22:40",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 4e4,
          lowestPrice: 400,
          currency: "INR",
          availableSeats: 77,
          bookingUrl: "https://www.district.in/movies/joyalukkas-cinepolis-vip-centre-square-mall-kochi-CD119",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:20.385Z",
          lastUpdatedAt: "2026-12-06T12:27:20.385Z"
        },
        {
          id: "dist-show-2116",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:55:00+05:30",
          date: "2026-12-06",
          time: "22:55",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 55e3,
          lowestPrice: 550,
          currency: "INR",
          availableSeats: 41,
          bookingUrl: "https://www.district.in/movies/joyalukkas-cinepolis-vip-centre-square-mall-kochi-CD119",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:20.385Z",
          lastUpdatedAt: "2026-12-06T12:27:20.385Z"
        }
      ]
    },
    {
      id: "dist-thr-1102417",
      name: "Magic Frames Cinemas \u2013 LED, HDR 4K Dolby Atmos, Kakkanad",
      slug: "magic-frames-cinemas-led-hdr-4k-dolby-atmos-kakkanad",
      address: "Nilampathinjamugal Rajagiri Valley Road, Kakkanad, Kochi, Kerala 682039, India",
      pin: "682039",
      district: "Ernakulam",
      districtSlug: "ernakulam",
      districtConfidence: "address",
      sourceHub: "angamaly",
      sourceHubs: [
        "angamaly",
        "arakkunnam",
        "kalady",
        "kochi",
        "kodungallur",
        "mala",
        "muvattupuzha",
        "north-paravur"
      ],
      sourceUrl: "https://www.district.in/movies/magic-frames-cinemas-led-hdr-4k-dolby-atmos-kakkanad-CD1102417",
      cityName: "Kochi",
      lat: 10.0068351,
      lng: 76.3547853,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim node/13820564821 (amenity=cinema); Google Maps cross-check: Magic Frames Cinemas, Kakkanad (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 4,
      screens: [
        "SCREEN 1",
        "SCREEN 2",
        "SCREEN 3",
        "SCREEN 4"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
        "2026-12-20"
      ],
      lastSeen: "2026-12-06T12:27:14.981Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2076",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 27,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-led-hdr-4k-dolby-atmos-kakkanad-CD1102417",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:14.981Z",
          lastUpdatedAt: "2026-12-06T12:27:14.981Z"
        },
        {
          id: "dist-show-2077",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T19:45:00+05:30",
          date: "2026-12-06",
          time: "19:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 92,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-led-hdr-4k-dolby-atmos-kakkanad-CD1102417",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:14.981Z",
          lastUpdatedAt: "2026-12-06T12:27:14.981Z"
        },
        {
          id: "dist-show-2080",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T20:00:00+05:30",
          date: "2026-12-06",
          time: "20:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "sold_out",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 0,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-led-hdr-4k-dolby-atmos-kakkanad-CD1102417",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:14.981Z",
          lastUpdatedAt: "2026-12-06T12:27:14.981Z"
        },
        {
          id: "dist-show-2081",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 11,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-led-hdr-4k-dolby-atmos-kakkanad-CD1102417",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:14.981Z",
          lastUpdatedAt: "2026-12-06T12:27:14.981Z"
        },
        {
          id: "dist-show-2079",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T23:00:00+05:30",
          date: "2026-12-06",
          time: "23:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 159,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-led-hdr-4k-dolby-atmos-kakkanad-CD1102417",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:14.981Z",
          lastUpdatedAt: "2026-12-06T12:27:14.981Z"
        },
        {
          id: "dist-show-2082",
          movieId: "dist-mov-28",
          startsAt: "2026-12-06T23:00:00+05:30",
          date: "2026-12-06",
          time: "23:00",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 131,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-led-hdr-4k-dolby-atmos-kakkanad-CD1102417",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:14.981Z",
          lastUpdatedAt: "2026-12-06T12:27:14.981Z"
        },
        {
          id: "dist-show-2078",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T23:15:00+05:30",
          date: "2026-12-06",
          time: "23:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 129,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-led-hdr-4k-dolby-atmos-kakkanad-CD1102417",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:14.981Z",
          lastUpdatedAt: "2026-12-06T12:27:14.981Z"
        }
      ]
    },
    {
      id: "dist-thr-1049288",
      name: "PAN CINEMAS 4K ATMOS, Arakkunnam",
      slug: "pan-cinemas-4k-atmos-arakkunnam",
      address: "Near St. Joseph Catholic Church, Arakkunnam - Piravom Road, Ernakulam, Kerala 682313, India",
      pin: "682313",
      district: "Ernakulam",
      districtSlug: "ernakulam",
      districtConfidence: "address",
      sourceHub: "arakkunnam",
      sourceHubs: [
        "arakkunnam",
        "cherthala",
        "ettumanoor",
        "kochi",
        "koothattukulam",
        "kothamangalam",
        "muvattupuzha"
      ],
      sourceUrl: "https://www.district.in/movies/pan-cinemas-4k-atmos-arakkunnam-CD1049288",
      cityName: "Arakkunnam",
      lat: 9.886467,
      lng: 76.427152,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "SCREEN 1",
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:27:23.426Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2134",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T19:10:00+05:30",
          date: "2026-12-06",
          time: "19:10",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17e3,
          lowestPrice: 170,
          currency: "INR",
          availableSeats: 61,
          bookingUrl: "https://www.district.in/movies/pan-cinemas-4k-atmos-arakkunnam-CD1049288",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:23.426Z",
          lastUpdatedAt: "2026-12-06T12:27:23.426Z"
        },
        {
          id: "dist-show-2135",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:40:00+05:30",
          date: "2026-12-06",
          time: "19:40",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17e3,
          lowestPrice: 170,
          currency: "INR",
          availableSeats: 23,
          bookingUrl: "https://www.district.in/movies/pan-cinemas-4k-atmos-arakkunnam-CD1049288",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:23.426Z",
          lastUpdatedAt: "2026-12-06T12:27:23.426Z"
        },
        {
          id: "dist-show-2136",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17e3,
          lowestPrice: 170,
          currency: "INR",
          availableSeats: 140,
          bookingUrl: "https://www.district.in/movies/pan-cinemas-4k-atmos-arakkunnam-CD1049288",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:23.426Z",
          lastUpdatedAt: "2026-12-06T12:27:23.426Z"
        },
        {
          id: "dist-show-2137",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:20:00+05:30",
          date: "2026-12-06",
          time: "22:20",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17e3,
          lowestPrice: 170,
          currency: "INR",
          availableSeats: 32,
          bookingUrl: "https://www.district.in/movies/pan-cinemas-4k-atmos-arakkunnam-CD1049288",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:23.426Z",
          lastUpdatedAt: "2026-12-06T12:27:23.426Z"
        }
      ]
    },
    {
      id: "dist-thr-1025902",
      name: "PVR Forum Mall, NH 47, Kochi",
      slug: "pvr-forum-mall-nh-47-kochi",
      address: "3rd Floor, Forum Mall, NH-47, Vytilla Aroor Bypass, Near Kundannur Junction, Maradu, Kochi, Kerala 682304, India",
      pin: "682304",
      district: "Ernakulam",
      districtSlug: "ernakulam",
      districtConfidence: "address",
      sourceHub: "angamaly",
      sourceHubs: [
        "angamaly",
        "arakkunnam",
        "kalady",
        "kochi",
        "muvattupuzha",
        "north-paravur"
      ],
      sourceUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
      cityName: "Kochi",
      lat: 9.9440607,
      lng: 76.3167851,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim way/1206084829 (shop=mall, Forum Thomsun Mall); Google Maps cross-check: PVR Cinemas Forum Mall Kochi (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 9,
      screens: [
        "SCREEN 1",
        "SCREEN 2",
        "SCREEN 3",
        "SCREEN 4",
        "SCREEN 5",
        "SCREEN 6",
        "SCREEN 7",
        "SCREEN 8",
        "SCREEN 9"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-16",
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
        "2026-12-20"
      ],
      lastSeen: "2026-12-06T12:27:21.806Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2130",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T18:15:00+05:30",
          date: "2026-12-06",
          time: "18:15",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 5",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 25e3,
          lowestPrice: 250,
          currency: "INR",
          availableSeats: 7,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        },
        {
          id: "dist-show-2119",
          movieId: "dist-mov-51",
          startsAt: "2026-12-06T18:20:00+05:30",
          date: "2026-12-06",
          time: "18:20",
          language: "English",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 7",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 21e3,
          lowestPrice: 210,
          currency: "INR",
          availableSeats: 63,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        },
        {
          id: "dist-show-2120",
          movieId: "dist-mov-50",
          startsAt: "2026-12-06T19:05:00+05:30",
          date: "2026-12-06",
          time: "19:05",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 71,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        },
        {
          id: "dist-show-2118",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T19:10:00+05:30",
          date: "2026-12-06",
          time: "19:10",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 6",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 68,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        },
        {
          id: "dist-show-2123",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T19:15:00+05:30",
          date: "2026-12-06",
          time: "19:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 9",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 55e3,
          lowestPrice: 550,
          currency: "INR",
          availableSeats: 39,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        },
        {
          id: "dist-show-2121",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T19:20:00+05:30",
          date: "2026-12-06",
          time: "19:20",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 23e3,
          lowestPrice: 230,
          currency: "INR",
          availableSeats: 61,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        },
        {
          id: "dist-show-2128",
          movieId: "dist-mov-33",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17e3,
          lowestPrice: 170,
          currency: "INR",
          availableSeats: 54,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        },
        {
          id: "dist-show-2117",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T19:45:00+05:30",
          date: "2026-12-06",
          time: "19:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 80,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        },
        {
          id: "dist-show-2124",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:55:00+05:30",
          date: "2026-12-06",
          time: "19:55",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 8",
          status: "sold_out",
          listingStatus: "active",
          priceFromPaise: 6e4,
          lowestPrice: 600,
          currency: "INR",
          availableSeats: 0,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        },
        {
          id: "dist-show-2131",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T21:40:00+05:30",
          date: "2026-12-06",
          time: "21:40",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 7",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 130,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        },
        {
          id: "dist-show-2125",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:50:00+05:30",
          date: "2026-12-06",
          time: "21:50",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 6",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 20,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        },
        {
          id: "dist-show-2132",
          movieId: "dist-mov-44",
          startsAt: "2026-12-06T22:10:00+05:30",
          date: "2026-12-06",
          time: "22:10",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 5",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 122,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        },
        {
          id: "dist-show-2133",
          movieId: "dist-mov-36",
          startsAt: "2026-12-06T22:20:00+05:30",
          date: "2026-12-06",
          time: "22:20",
          language: "English",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 58,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        },
        {
          id: "dist-show-2126",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 9",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 5e4,
          lowestPrice: 500,
          currency: "INR",
          availableSeats: 11,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        },
        {
          id: "dist-show-2122",
          movieId: "dist-mov-43",
          startsAt: "2026-12-06T22:40:00+05:30",
          date: "2026-12-06",
          time: "22:40",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 148,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        },
        {
          id: "dist-show-2129",
          movieId: "dist-mov-47",
          startsAt: "2026-12-06T22:50:00+05:30",
          date: "2026-12-06",
          time: "22:50",
          language: "Hindi",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 8",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 53e3,
          lowestPrice: 530,
          currency: "INR",
          availableSeats: 45,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        },
        {
          id: "dist-show-2127",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:00:00+05:30",
          date: "2026-12-06",
          time: "23:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 45,
          bookingUrl: "https://www.district.in/movies/pvr-forum-mall-nh-47-kochi-CD1025902",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:21.806Z",
          lastUpdatedAt: "2026-12-06T12:27:21.806Z"
        }
      ]
    },
    {
      id: "dist-thr-1022294",
      name: "PVR Lulu, Kochi (Audi 4, 9-All New 3D Projection)",
      slug: "pvr-lulu-kochi-audi-4-9-all-new-3d-projection",
      address: "Lulu International Shopping Mall, Kochi, Kerala 682024, India",
      pin: "682025",
      district: "Ernakulam",
      districtSlug: "ernakulam",
      districtConfidence: "address",
      sourceHub: "angamaly",
      sourceHubs: [
        "angamaly",
        "arakkunnam",
        "ashtamichira",
        "kalady",
        "kochi",
        "kodungallur",
        "mala",
        "north-paravur"
      ],
      sourceUrl: "https://www.district.in/movies/pvr-lulu-kochi-audi-4-9-all-new-3d-projection-CD1022294",
      cityName: "Kochi",
      lat: 10.0279,
      lng: 76.308103,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 7,
      screens: [
        "AUDI 03",
        "AUDI 04",
        "AUDI 05",
        "AUDI 06",
        "AUDI 07 4DX",
        "AUDI 08",
        "AUDI 09"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-16",
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
        "2026-12-20",
        "2026-12-21",
        "2026-12-22",
        "2026-12-23"
      ],
      lastSeen: "2026-12-06T12:27:12.139Z",
      formats: [
        "2k-digital",
        "3d",
        "4dx"
      ],
      shows: [
        {
          id: "dist-show-2055",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T18:15:00+05:30",
          date: "2026-12-06",
          time: "18:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 09",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 55e3,
          lowestPrice: 550,
          currency: "INR",
          availableSeats: 2,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-kochi-audi-4-9-all-new-3d-projection-CD1022294",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:12.139Z",
          lastUpdatedAt: "2026-12-06T12:27:12.139Z"
        },
        {
          id: "dist-show-2059",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T18:45:00+05:30",
          date: "2026-12-06",
          time: "18:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 05",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 82,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-kochi-audi-4-9-all-new-3d-projection-CD1022294",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:12.139Z",
          lastUpdatedAt: "2026-12-06T12:27:12.139Z"
        },
        {
          id: "dist-show-2054",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T18:55:00+05:30",
          date: "2026-12-06",
          time: "18:55",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 03",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 71,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-kochi-audi-4-9-all-new-3d-projection-CD1022294",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:12.139Z",
          lastUpdatedAt: "2026-12-06T12:27:12.139Z"
        },
        {
          id: "dist-show-2062",
          movieId: "dist-mov-28",
          startsAt: "2026-12-06T19:20:00+05:30",
          date: "2026-12-06",
          time: "19:20",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 08",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 5e4,
          lowestPrice: 500,
          currency: "INR",
          availableSeats: 8,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-kochi-audi-4-9-all-new-3d-projection-CD1022294",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:12.139Z",
          lastUpdatedAt: "2026-12-06T12:27:12.139Z"
        },
        {
          id: "dist-show-2060",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 06",
          status: "sold_out",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 0,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-kochi-audi-4-9-all-new-3d-projection-CD1022294",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:12.139Z",
          lastUpdatedAt: "2026-12-06T12:27:12.139Z"
        },
        {
          id: "dist-show-2066",
          movieId: "dist-mov-48",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "English",
          format: "4DX-2D",
          formatRaw: "4DX-2D",
          formatSlug: "4dx",
          screen: "AUDI 07 4DX",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 45e3,
          lowestPrice: 450,
          currency: "INR",
          availableSeats: 95,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-kochi-audi-4-9-all-new-3d-projection-CD1022294",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:12.139Z",
          lastUpdatedAt: "2026-12-06T12:27:12.139Z"
        },
        {
          id: "dist-show-2057",
          movieId: "dist-mov-43",
          startsAt: "2026-12-06T19:40:00+05:30",
          date: "2026-12-06",
          time: "19:40",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 04",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 76,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-kochi-audi-4-9-all-new-3d-projection-CD1022294",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:12.139Z",
          lastUpdatedAt: "2026-12-06T12:27:12.139Z"
        },
        {
          id: "dist-show-2067",
          movieId: "dist-mov-49",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Telugu",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 09",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 5e4,
          lowestPrice: 500,
          currency: "INR",
          availableSeats: 42,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-kochi-audi-4-9-all-new-3d-projection-CD1022294",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:12.139Z",
          lastUpdatedAt: "2026-12-06T12:27:12.139Z"
        },
        {
          id: "dist-show-2058",
          movieId: "dist-mov-46",
          startsAt: "2026-12-06T21:40:00+05:30",
          date: "2026-12-06",
          time: "21:40",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 03",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 126,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-kochi-audi-4-9-all-new-3d-projection-CD1022294",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:12.139Z",
          lastUpdatedAt: "2026-12-06T12:27:12.139Z"
        },
        {
          id: "dist-show-2064",
          movieId: "dist-mov-47",
          startsAt: "2026-12-06T21:50:00+05:30",
          date: "2026-12-06",
          time: "21:50",
          language: "Hindi",
          format: "4DX-3D",
          formatRaw: "4DX-3D",
          formatSlug: "4dx",
          screen: "AUDI 07 4DX",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 53e3,
          lowestPrice: 530,
          currency: "INR",
          availableSeats: 68,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-kochi-audi-4-9-all-new-3d-projection-CD1022294",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:12.139Z",
          lastUpdatedAt: "2026-12-06T12:27:12.139Z"
        },
        {
          id: "dist-show-2056",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 05",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 217,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-kochi-audi-4-9-all-new-3d-projection-CD1022294",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:12.139Z",
          lastUpdatedAt: "2026-12-06T12:27:12.139Z"
        },
        {
          id: "dist-show-2063",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "AUDI 06",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 178,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-kochi-audi-4-9-all-new-3d-projection-CD1022294",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:12.139Z",
          lastUpdatedAt: "2026-12-06T12:27:12.139Z"
        },
        {
          id: "dist-show-2061",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:50:00+05:30",
          date: "2026-12-06",
          time: "22:50",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 04",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 29,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-kochi-audi-4-9-all-new-3d-projection-CD1022294",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:12.139Z",
          lastUpdatedAt: "2026-12-06T12:27:12.139Z"
        },
        {
          id: "dist-show-2065",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T23:00:00+05:30",
          date: "2026-12-06",
          time: "23:00",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 08",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 5e4,
          lowestPrice: 500,
          currency: "INR",
          availableSeats: 42,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-kochi-audi-4-9-all-new-3d-projection-CD1022294",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:12.139Z",
          lastUpdatedAt: "2026-12-06T12:27:12.139Z"
        }
      ]
    },
    {
      id: "dist-thr-1102521",
      name: "PVR Mymoon, Kochi",
      slug: "pvr-mymoon-kochi",
      address: "PVR INOX LTD. Chittoor Road, North Kaloor, Pullepady, Kochi, Kerala 682018, India",
      pin: "682018",
      district: "Ernakulam",
      districtSlug: "ernakulam",
      districtConfidence: "address",
      sourceHub: "angamaly",
      sourceHubs: [
        "angamaly",
        "arakkunnam",
        "kalady",
        "kochi",
        "kodungallur",
        "mala",
        "north-paravur"
      ],
      sourceUrl: "https://www.district.in/movies/pvr-mymoon-kochi-CD1102521",
      cityName: "Kochi",
      lat: 9.983541,
      lng: 76.283732,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 5,
      screens: [
        "SCREEN 1",
        "SCREEN 2",
        "SCREEN 3",
        "SCREEN 4",
        "SCREEN 5"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-16",
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
        "2026-12-20",
        "2026-12-21",
        "2026-12-22"
      ],
      lastSeen: "2026-12-06T12:27:16.158Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2087",
          movieId: "dist-mov-46",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 5",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 21e3,
          lowestPrice: 210,
          currency: "INR",
          availableSeats: 36,
          bookingUrl: "https://www.district.in/movies/pvr-mymoon-kochi-CD1102521",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:16.158Z",
          lastUpdatedAt: "2026-12-06T12:27:16.158Z"
        },
        {
          id: "dist-show-2092",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T18:35:00+05:30",
          date: "2026-12-06",
          time: "18:35",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 102,
          bookingUrl: "https://www.district.in/movies/pvr-mymoon-kochi-CD1102521",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:16.158Z",
          lastUpdatedAt: "2026-12-06T12:27:16.158Z"
        },
        {
          id: "dist-show-2083",
          movieId: "dist-mov-50",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 25e3,
          lowestPrice: 250,
          currency: "INR",
          availableSeats: 68,
          bookingUrl: "https://www.district.in/movies/pvr-mymoon-kochi-CD1102521",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:16.158Z",
          lastUpdatedAt: "2026-12-06T12:27:16.158Z"
        },
        {
          id: "dist-show-2088",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T19:25:00+05:30",
          date: "2026-12-06",
          time: "19:25",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 24e3,
          lowestPrice: 240,
          currency: "INR",
          availableSeats: 26,
          bookingUrl: "https://www.district.in/movies/pvr-mymoon-kochi-CD1102521",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:16.158Z",
          lastUpdatedAt: "2026-12-06T12:27:16.158Z"
        },
        {
          id: "dist-show-2084",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T19:40:00+05:30",
          date: "2026-12-06",
          time: "19:40",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 88,
          bookingUrl: "https://www.district.in/movies/pvr-mymoon-kochi-CD1102521",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:16.158Z",
          lastUpdatedAt: "2026-12-06T12:27:16.158Z"
        },
        {
          id: "dist-show-2091",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T21:40:00+05:30",
          date: "2026-12-06",
          time: "21:40",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 5",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 21e3,
          lowestPrice: 210,
          currency: "INR",
          availableSeats: 24,
          bookingUrl: "https://www.district.in/movies/pvr-mymoon-kochi-CD1102521",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:16.158Z",
          lastUpdatedAt: "2026-12-06T12:27:16.158Z"
        },
        {
          id: "dist-show-2086",
          movieId: "dist-mov-43",
          startsAt: "2026-12-06T21:45:00+05:30",
          date: "2026-12-06",
          time: "21:45",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 21e3,
          lowestPrice: 210,
          currency: "INR",
          availableSeats: 81,
          bookingUrl: "https://www.district.in/movies/pvr-mymoon-kochi-CD1102521",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:16.158Z",
          lastUpdatedAt: "2026-12-06T12:27:16.158Z"
        },
        {
          id: "dist-show-2089",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 25e3,
          lowestPrice: 250,
          currency: "INR",
          availableSeats: 20,
          bookingUrl: "https://www.district.in/movies/pvr-mymoon-kochi-CD1102521",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:16.158Z",
          lastUpdatedAt: "2026-12-06T12:27:16.158Z"
        },
        {
          id: "dist-show-2085",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:50:00+05:30",
          date: "2026-12-06",
          time: "22:50",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 24e3,
          lowestPrice: 240,
          currency: "INR",
          availableSeats: 92,
          bookingUrl: "https://www.district.in/movies/pvr-mymoon-kochi-CD1102521",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:16.158Z",
          lastUpdatedAt: "2026-12-06T12:27:16.158Z"
        },
        {
          id: "dist-show-2090",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:00:00+05:30",
          date: "2026-12-06",
          time: "23:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 33,
          bookingUrl: "https://www.district.in/movies/pvr-mymoon-kochi-CD1102521",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:16.158Z",
          lastUpdatedAt: "2026-12-06T12:27:16.158Z"
        }
      ]
    },
    {
      id: "dist-thr-1020743",
      name: "PVR Oberon, Kochi (Audi 2-All New 3D Projection)",
      slug: "pvr-oberon-kochi-audi-2-all-new-3d-projection",
      address: "34/195, Mosque Road, NH Bye Pass, Padivattom, Edappally, Kochi, Kerala 682024, India",
      pin: "682024",
      district: "Ernakulam",
      districtSlug: "ernakulam",
      districtConfidence: "address",
      sourceHub: "angamaly",
      sourceHubs: [
        "angamaly",
        "arakkunnam",
        "ashtamichira",
        "kalady",
        "kochi",
        "kodungallur",
        "mala",
        "north-paravur"
      ],
      sourceUrl: "https://www.district.in/movies/pvr-oberon-kochi-audi-2-all-new-3d-projection-CD1020743",
      cityName: "Kochi",
      lat: 10.014328,
      lng: 76.31232,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 4,
      screens: [
        "SCREEN 1",
        "SCREEN 2",
        "SCREEN 3",
        "SCREEN 4"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
        "2026-12-20"
      ],
      lastSeen: "2026-12-06T12:27:13.596Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2072",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T18:25:00+05:30",
          date: "2026-12-06",
          time: "18:25",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 62,
          bookingUrl: "https://www.district.in/movies/pvr-oberon-kochi-audi-2-all-new-3d-projection-CD1020743",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:13.596Z",
          lastUpdatedAt: "2026-12-06T12:27:13.596Z"
        },
        {
          id: "dist-show-2068",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T19:20:00+05:30",
          date: "2026-12-06",
          time: "19:20",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17e3,
          lowestPrice: 170,
          currency: "INR",
          availableSeats: 19,
          bookingUrl: "https://www.district.in/movies/pvr-oberon-kochi-audi-2-all-new-3d-projection-CD1020743",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:13.596Z",
          lastUpdatedAt: "2026-12-06T12:27:13.596Z"
        },
        {
          id: "dist-show-2075",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 121,
          bookingUrl: "https://www.district.in/movies/pvr-oberon-kochi-audi-2-all-new-3d-projection-CD1020743",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:13.596Z",
          lastUpdatedAt: "2026-12-06T12:27:13.596Z"
        },
        {
          id: "dist-show-2070",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T19:40:00+05:30",
          date: "2026-12-06",
          time: "19:40",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 33,
          bookingUrl: "https://www.district.in/movies/pvr-oberon-kochi-audi-2-all-new-3d-projection-CD1020743",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:13.596Z",
          lastUpdatedAt: "2026-12-06T12:27:13.596Z"
        },
        {
          id: "dist-show-2074",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T21:40:00+05:30",
          date: "2026-12-06",
          time: "21:40",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18500,
          lowestPrice: 185,
          currency: "INR",
          availableSeats: 73,
          bookingUrl: "https://www.district.in/movies/pvr-oberon-kochi-audi-2-all-new-3d-projection-CD1020743",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:13.596Z",
          lastUpdatedAt: "2026-12-06T12:27:13.596Z"
        },
        {
          id: "dist-show-2069",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T22:35:00+05:30",
          date: "2026-12-06",
          time: "22:35",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17e3,
          lowestPrice: 170,
          currency: "INR",
          availableSeats: 116,
          bookingUrl: "https://www.district.in/movies/pvr-oberon-kochi-audi-2-all-new-3d-projection-CD1020743",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:13.596Z",
          lastUpdatedAt: "2026-12-06T12:27:13.596Z"
        },
        {
          id: "dist-show-2071",
          movieId: "dist-mov-43",
          startsAt: "2026-12-06T22:40:00+05:30",
          date: "2026-12-06",
          time: "22:40",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 100,
          bookingUrl: "https://www.district.in/movies/pvr-oberon-kochi-audi-2-all-new-3d-projection-CD1020743",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:13.596Z",
          lastUpdatedAt: "2026-12-06T12:27:13.596Z"
        },
        {
          id: "dist-show-2073",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:50:00+05:30",
          date: "2026-12-06",
          time: "22:50",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 18,
          bookingUrl: "https://www.district.in/movies/pvr-oberon-kochi-audi-2-all-new-3d-projection-CD1020743",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:13.596Z",
          lastUpdatedAt: "2026-12-06T12:27:13.596Z"
        }
      ]
    },
    {
      id: "dist-thr-1102453",
      name: "Pathuva Cinemas, Angamaly",
      slug: "pathuva-cinemas-angamaly",
      address: "SH 1, Angamaly, Kerala 683572, India",
      pin: "683572",
      district: "Ernakulam",
      districtSlug: "ernakulam",
      districtConfidence: "address",
      sourceHub: "amballur",
      sourceHubs: [
        "amballur",
        "angamaly",
        "ashtamichira",
        "chalakudy",
        "irinjalakuda",
        "kalady",
        "kodungallur",
        "kothamangalam",
        "mala",
        "north-paravur"
      ],
      sourceUrl: "https://www.district.in/movies/pathuva-cinemas-angamaly-CD1102453",
      cityName: "Angamaly",
      lat: 10.193336,
      lng: 76.388835,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 2,
      screens: [
        "AUDI 1",
        "AUDI 3"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:27:03.757Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2039",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T20:30:00+05:30",
          date: "2026-12-06",
          time: "20:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18900,
          lowestPrice: 189,
          currency: "INR",
          availableSeats: 43,
          bookingUrl: "https://www.district.in/movies/pathuva-cinemas-angamaly-CD1102453",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:03.757Z",
          lastUpdatedAt: "2026-12-06T12:27:03.757Z"
        },
        {
          id: "dist-show-2038",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T20:45:00+05:30",
          date: "2026-12-06",
          time: "20:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18900,
          lowestPrice: 189,
          currency: "INR",
          availableSeats: 71,
          bookingUrl: "https://www.district.in/movies/pathuva-cinemas-angamaly-CD1102453",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:03.757Z",
          lastUpdatedAt: "2026-12-06T12:27:03.757Z"
        },
        {
          id: "dist-show-2040",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:15:00+05:30",
          date: "2026-12-06",
          time: "23:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16900,
          lowestPrice: 169,
          currency: "INR",
          availableSeats: 106,
          bookingUrl: "https://www.district.in/movies/pathuva-cinemas-angamaly-CD1102453",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:03.757Z",
          lastUpdatedAt: "2026-12-06T12:27:03.757Z"
        }
      ]
    },
    {
      id: "dist-thr-1033632",
      name: "ST Cinemas 4K Laser Dolby Atmos Golden Mall, Mattoor, Kalady",
      slug: "st-cinemas-4k-laser-dolby-atmos-golden-mall-mattoor-kalady",
      address: "ST Cinemas, Golden Mall, Mattoor, Kalady, Kochi, Kerala 683574, India",
      pin: "683574",
      district: "Ernakulam",
      districtSlug: "ernakulam",
      districtConfidence: "address",
      sourceHub: "angamaly",
      sourceHubs: [
        "angamaly",
        "ashtamichira",
        "chalakudy",
        "kalady",
        "kodungallur",
        "kothamangalam",
        "mala",
        "muvattupuzha",
        "north-paravur"
      ],
      sourceUrl: "https://www.district.in/movies/st-cinemas-4k-laser-dolby-atmos-golden-mall-mattoor-kalady-CD1033632",
      cityName: "Kalady",
      lat: 10.170809,
      lng: 76.430362,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 3,
      screens: [
        "SCREEN 1 ATMOS",
        "SCREEN 2 7.1",
        "SCREEN 3 7.1"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-17"
      ],
      lastSeen: "2026-12-06T12:27:09.497Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2047",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2 7.1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17900,
          lowestPrice: 179,
          currency: "INR",
          availableSeats: 15,
          bookingUrl: "https://www.district.in/movies/st-cinemas-4k-laser-dolby-atmos-golden-mall-mattoor-kalady-CD1033632",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:09.497Z",
          lastUpdatedAt: "2026-12-06T12:27:09.497Z"
        },
        {
          id: "dist-show-2052",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 3 7.1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19900,
          lowestPrice: 199,
          currency: "INR",
          availableSeats: 46,
          bookingUrl: "https://www.district.in/movies/st-cinemas-4k-laser-dolby-atmos-golden-mall-mattoor-kalady-CD1033632",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:09.497Z",
          lastUpdatedAt: "2026-12-06T12:27:09.497Z"
        },
        {
          id: "dist-show-2048",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:15:00+05:30",
          date: "2026-12-06",
          time: "19:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1 ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17900,
          lowestPrice: 179,
          currency: "INR",
          availableSeats: 22,
          bookingUrl: "https://www.district.in/movies/st-cinemas-4k-laser-dolby-atmos-golden-mall-mattoor-kalady-CD1033632",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:09.497Z",
          lastUpdatedAt: "2026-12-06T12:27:09.497Z"
        },
        {
          id: "dist-show-2049",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2 7.1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17900,
          lowestPrice: 179,
          currency: "INR",
          availableSeats: 47,
          bookingUrl: "https://www.district.in/movies/st-cinemas-4k-laser-dolby-atmos-golden-mall-mattoor-kalady-CD1033632",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:09.497Z",
          lastUpdatedAt: "2026-12-06T12:27:09.497Z"
        },
        {
          id: "dist-show-2050",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1 ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17900,
          lowestPrice: 179,
          currency: "INR",
          availableSeats: 58,
          bookingUrl: "https://www.district.in/movies/st-cinemas-4k-laser-dolby-atmos-golden-mall-mattoor-kalady-CD1033632",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:09.497Z",
          lastUpdatedAt: "2026-12-06T12:27:09.497Z"
        },
        {
          id: "dist-show-2051",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3 7.1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17900,
          lowestPrice: 179,
          currency: "INR",
          availableSeats: 115,
          bookingUrl: "https://www.district.in/movies/st-cinemas-4k-laser-dolby-atmos-golden-mall-mattoor-kalady-CD1033632",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:09.497Z",
          lastUpdatedAt: "2026-12-06T12:27:09.497Z"
        }
      ]
    },
    {
      id: "dist-thr-4430",
      name: "Sarita Cinemas, Kacheripady, Kochi",
      slug: "sarita-cinemas-kacheripady-kochi",
      address: "Banerji Rd, Kacheripady,Kochi,Kerala,682018",
      pin: "682018",
      district: "Ernakulam",
      districtSlug: "ernakulam",
      districtConfidence: "address",
      sourceHub: "angamaly",
      sourceHubs: [
        "angamaly",
        "arakkunnam",
        "kalady",
        "kochi",
        "kodungallur",
        "mala",
        "north-paravur"
      ],
      sourceUrl: "https://www.district.in/movies/sarita-cinemas-kacheripady-kochi-CD4430",
      cityName: "Kochi",
      lat: 9.984626,
      lng: 76.277588,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 2,
      screens: [
        "SANGEETHA",
        "SARITA"
      ],
      sessionDates: [
        "2026-12-06"
      ],
      lastSeen: "2026-12-06T12:27:17.765Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2094",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SANGEETHA",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17e3,
          lowestPrice: 170,
          currency: "INR",
          availableSeats: 9,
          bookingUrl: "https://www.district.in/movies/sarita-cinemas-kacheripady-kochi-CD4430",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:17.765Z",
          lastUpdatedAt: "2026-12-06T12:27:17.765Z"
        },
        {
          id: "dist-show-2093",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SARITA",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 25e3,
          lowestPrice: 250,
          currency: "INR",
          availableSeats: 10,
          bookingUrl: "https://www.district.in/movies/sarita-cinemas-kacheripady-kochi-CD4430",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:17.765Z",
          lastUpdatedAt: "2026-12-06T12:27:17.765Z"
        }
      ]
    },
    {
      id: "dist-thr-5061",
      name: "V Cinema, MC Road, Koothattukulam",
      slug: "v-cinema-mc-road-koothattukulam",
      address: "MC Road, Koothattukulam, Kerala 686662, India",
      pin: "686662",
      district: "Ernakulam",
      districtSlug: "ernakulam",
      districtConfidence: "address",
      sourceHub: "arakkunnam",
      sourceHubs: [
        "arakkunnam",
        "erattupetta",
        "ettumanoor",
        "koothattukulam",
        "kothamangalam",
        "muvattupuzha",
        "pala"
      ],
      sourceUrl: "https://www.district.in/movies/v-cinema-mc-road-koothattukulam-CD5061",
      cityName: "Koothattukulam",
      lat: 9.854174,
      lng: 76.593422,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 3,
      screens: [
        "SCREEN 1 2K DOLBY 7.1",
        "SCREEN 2 2K DOLBY 7.1",
        "SCREEN 3 4K DOLBY ATMOS"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
        "2026-12-20"
      ],
      lastSeen: "2026-12-06T12:27:24.868Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2140",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:00:00+05:30",
          date: "2026-12-06",
          time: "18:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3 4K DOLBY ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 56,
          bookingUrl: "https://www.district.in/movies/v-cinema-mc-road-koothattukulam-CD5061",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:24.868Z",
          lastUpdatedAt: "2026-12-06T12:27:24.868Z"
        },
        {
          id: "dist-show-2142",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T18:00:00+05:30",
          date: "2026-12-06",
          time: "18:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2 2K DOLBY 7.1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 81,
          bookingUrl: "https://www.district.in/movies/v-cinema-mc-road-koothattukulam-CD5061",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:24.868Z",
          lastUpdatedAt: "2026-12-06T12:27:24.868Z"
        },
        {
          id: "dist-show-2138",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1 2K DOLBY 7.1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 105,
          bookingUrl: "https://www.district.in/movies/v-cinema-mc-road-koothattukulam-CD5061",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:24.868Z",
          lastUpdatedAt: "2026-12-06T12:27:24.868Z"
        },
        {
          id: "dist-show-2139",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2 2K DOLBY 7.1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 154,
          bookingUrl: "https://www.district.in/movies/v-cinema-mc-road-koothattukulam-CD5061",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:24.868Z",
          lastUpdatedAt: "2026-12-06T12:27:24.868Z"
        },
        {
          id: "dist-show-2141",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3 4K DOLBY ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 64,
          bookingUrl: "https://www.district.in/movies/v-cinema-mc-road-koothattukulam-CD5061",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:24.868Z",
          lastUpdatedAt: "2026-12-06T12:27:24.868Z"
        }
      ]
    },
    {
      id: "dist-thr-9614",
      name: "Chandana Cinema, Munnar Udumalpet Road, Marayoor",
      slug: "chandana-cinema-munnar-udumalpet-road-marayoor",
      address: "Munnar - Udumalpet Road, Marayoor, Kerala 685620, India",
      pin: "685620",
      district: "Idukki",
      districtSlug: "idukki",
      districtConfidence: "address",
      sourceHub: "marayoor",
      sourceHubs: [
        "marayoor"
      ],
      sourceUrl: "https://www.district.in/movies/chandana-cinema-munnar-udumalpet-road-marayoor-CD9614",
      cityName: "Marayoor",
      lat: 10.279715,
      lng: 77.166759,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 1,
      screens: [
        "CHANDANA"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-10"
      ],
      lastSeen: "2026-12-06T12:28:56.207Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2356",
          movieId: "dist-mov-53",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "CHANDANA",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12919,
          lowestPrice: 129.19,
          currency: "INR",
          availableSeats: 389,
          bookingUrl: "https://www.district.in/movies/chandana-cinema-munnar-udumalpet-road-marayoor-CD9614",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:56.207Z",
          lastUpdatedAt: "2026-12-06T12:28:56.207Z"
        }
      ]
    },
    {
      id: "dist-thr-1053807",
      name: "Cinepolis Secura Centre, Kannur",
      slug: "cinepolis-secura-centre-kannur",
      address: "Secura Centre Mall 3rd Floor, BA 233/18, Thazhachovva, Elayavoor, Kannur, Kerala  670018, India",
      pin: "670018",
      district: "Kannur",
      districtSlug: "kannur",
      districtConfidence: "address",
      sourceHub: "kannur",
      sourceHubs: [
        "kannur",
        "mattanur",
        "thalassery"
      ],
      sourceUrl: "https://www.district.in/movies/cinepolis-secura-centre-kannur-CD1053807",
      cityName: "Kannur",
      lat: 11.864988,
      lng: 75.409128,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 5,
      screens: [
        "AUDI 1",
        "AUDI 2",
        "AUDI 3",
        "AUDI 4",
        "AUDI 5"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
        "2026-12-20",
        "2026-12-21"
      ],
      lastSeen: "2026-12-06T12:28:04.683Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2238",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:45:00+05:30",
          date: "2026-12-06",
          time: "18:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 33,
          bookingUrl: "https://www.district.in/movies/cinepolis-secura-centre-kannur-CD1053807",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:04.683Z",
          lastUpdatedAt: "2026-12-06T12:28:04.683Z"
        },
        {
          id: "dist-show-2237",
          movieId: "dist-mov-43",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 119,
          bookingUrl: "https://www.district.in/movies/cinepolis-secura-centre-kannur-CD1053807",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:04.683Z",
          lastUpdatedAt: "2026-12-06T12:28:04.683Z"
        },
        {
          id: "dist-show-2239",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:55:00+05:30",
          date: "2026-12-06",
          time: "19:55",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 24e3,
          lowestPrice: 240,
          currency: "INR",
          availableSeats: 50,
          bookingUrl: "https://www.district.in/movies/cinepolis-secura-centre-kannur-CD1053807",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:04.683Z",
          lastUpdatedAt: "2026-12-06T12:28:04.683Z"
        },
        {
          id: "dist-show-2236",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T20:15:00+05:30",
          date: "2026-12-06",
          time: "20:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 146,
          bookingUrl: "https://www.district.in/movies/cinepolis-secura-centre-kannur-CD1053807",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:04.683Z",
          lastUpdatedAt: "2026-12-06T12:28:04.683Z"
        },
        {
          id: "dist-show-2240",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T20:30:00+05:30",
          date: "2026-12-06",
          time: "20:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 5",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 24e3,
          lowestPrice: 240,
          currency: "INR",
          availableSeats: 34,
          bookingUrl: "https://www.district.in/movies/cinepolis-secura-centre-kannur-CD1053807",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:04.683Z",
          lastUpdatedAt: "2026-12-06T12:28:04.683Z"
        },
        {
          id: "dist-show-2241",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:10:00+05:30",
          date: "2026-12-06",
          time: "22:10",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 69,
          bookingUrl: "https://www.district.in/movies/cinepolis-secura-centre-kannur-CD1053807",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:04.683Z",
          lastUpdatedAt: "2026-12-06T12:28:04.683Z"
        },
        {
          id: "dist-show-2242",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:50:00+05:30",
          date: "2026-12-06",
          time: "22:50",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 113,
          bookingUrl: "https://www.district.in/movies/cinepolis-secura-centre-kannur-CD1053807",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:04.683Z",
          lastUpdatedAt: "2026-12-06T12:28:04.683Z"
        },
        {
          id: "dist-show-2243",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:20:00+05:30",
          date: "2026-12-06",
          time: "23:20",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 5",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 101,
          bookingUrl: "https://www.district.in/movies/cinepolis-secura-centre-kannur-CD1053807",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:04.683Z",
          lastUpdatedAt: "2026-12-06T12:28:04.683Z"
        },
        {
          id: "dist-show-2244",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:35:00+05:30",
          date: "2026-12-06",
          time: "23:35",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 171,
          bookingUrl: "https://www.district.in/movies/cinepolis-secura-centre-kannur-CD1053807",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:04.683Z",
          lastUpdatedAt: "2026-12-06T12:28:04.683Z"
        },
        {
          id: "dist-show-2245",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:55:00+05:30",
          date: "2026-12-06",
          time: "23:55",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 163,
          bookingUrl: "https://www.district.in/movies/cinepolis-secura-centre-kannur-CD1053807",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:04.683Z",
          lastUpdatedAt: "2026-12-06T12:28:04.683Z"
        }
      ]
    },
    {
      id: "dist-thr-1102329",
      name: "Magic Frames Sahina, Mattannur",
      slug: "magic-frames-sahina-mattannur",
      address: "Mattannur-Iritty Road, Mattannur, Kerala 670702, India",
      pin: "670702",
      district: "Kannur",
      districtSlug: "kannur",
      districtConfidence: "address",
      sourceHub: "kannur",
      sourceHubs: [
        "kannur",
        "mattanur",
        "thalassery"
      ],
      sourceUrl: "https://www.district.in/movies/magic-frames-sahina-mattannur-CD1102329",
      cityName: "Mattannur",
      lat: 11.931348,
      lng: 75.5811754,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim way/755486228 (amenity=cinema); Google Maps cross-check: Sahina Cinemas, Mattannur (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "AUDI 1",
        "AUDI 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09"
      ],
      lastSeen: "2026-12-06T12:28:07.448Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2250",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12978,
          lowestPrice: 129.78,
          currency: "INR",
          availableSeats: 80,
          bookingUrl: "https://www.district.in/movies/magic-frames-sahina-mattannur-CD1102329",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:07.448Z",
          lastUpdatedAt: "2026-12-06T12:28:07.448Z"
        },
        {
          id: "dist-show-2252",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:15:00+05:30",
          date: "2026-12-06",
          time: "19:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12978,
          lowestPrice: 129.78,
          currency: "INR",
          availableSeats: 10,
          bookingUrl: "https://www.district.in/movies/magic-frames-sahina-mattannur-CD1102329",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:07.448Z",
          lastUpdatedAt: "2026-12-06T12:28:07.448Z"
        },
        {
          id: "dist-show-2251",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12978,
          lowestPrice: 129.78,
          currency: "INR",
          availableSeats: 127,
          bookingUrl: "https://www.district.in/movies/magic-frames-sahina-mattannur-CD1102329",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:07.448Z",
          lastUpdatedAt: "2026-12-06T12:28:07.448Z"
        },
        {
          id: "dist-show-2253",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:15:00+05:30",
          date: "2026-12-06",
          time: "22:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12978,
          lowestPrice: 129.78,
          currency: "INR",
          availableSeats: 29,
          bookingUrl: "https://www.district.in/movies/magic-frames-sahina-mattannur-CD1102329",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:07.448Z",
          lastUpdatedAt: "2026-12-06T12:28:07.448Z"
        }
      ]
    },
    {
      id: "dist-thr-1102458",
      name: "Movie Max, Chakkarakkal, Kannur",
      slug: "movie-max-chakkarakkal-kannur",
      address: "119G/4, Sahakeri Arena, Chakkarakkal, Paduvilayi, Kannur, Kerala 670611, India",
      pin: "670611",
      district: "Kannur",
      districtSlug: "kannur",
      districtConfidence: "address",
      sourceHub: "kannur",
      sourceHubs: [
        "kannur",
        "mattanur",
        "thalassery"
      ],
      sourceUrl: "https://www.district.in/movies/movie-max-chakkarakkal-kannur-CD1102458",
      cityName: "Kannur",
      lat: 11.8894348,
      lng: 75.4751636,
      mapLocationVerified: true,
      locationSource: "Google Maps place listing: Movie Max Chakkarakkal, Kannur (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "SCREEN 1",
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09"
      ],
      lastSeen: "2026-12-06T12:28:06.137Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2246",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 52,
          bookingUrl: "https://www.district.in/movies/movie-max-chakkarakkal-kannur-CD1102458",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:06.137Z",
          lastUpdatedAt: "2026-12-06T12:28:06.137Z"
        },
        {
          id: "dist-show-2248",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 20,
          bookingUrl: "https://www.district.in/movies/movie-max-chakkarakkal-kannur-CD1102458",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:06.137Z",
          lastUpdatedAt: "2026-12-06T12:28:06.137Z"
        },
        {
          id: "dist-show-2249",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 41,
          bookingUrl: "https://www.district.in/movies/movie-max-chakkarakkal-kannur-CD1102458",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:06.137Z",
          lastUpdatedAt: "2026-12-06T12:28:06.137Z"
        },
        {
          id: "dist-show-2247",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 77,
          bookingUrl: "https://www.district.in/movies/movie-max-chakkarakkal-kannur-CD1102458",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:06.137Z",
          lastUpdatedAt: "2026-12-06T12:28:06.137Z"
        }
      ]
    },
    {
      id: "dist-thr-7504",
      name: "Rajadhani Cinemas, Near New Bus Stand, Payyanur",
      slug: "rajadhani-cinemas-near-new-bus-stand-payyanur",
      address: "Near New Bus Stand, Payyanur, Kerala 670307, India",
      pin: "670307",
      district: "Kannur",
      districtSlug: "kannur",
      districtConfidence: "address",
      sourceHub: "sitemap-cinema-detail",
      sourceHubs: [
        "sitemap-cinema-detail"
      ],
      sourceUrl: "https://www.district.in/movies/rajadhani-cinemas-near-new-bus-stand-payyanur-CD7504",
      cityName: "Payyanur",
      lat: 12.107996,
      lng: 75.21619,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: null,
      screens: [],
      sessionDates: [],
      lastSeen: "2026-12-06T12:29:13.495Z",
      formats: [],
      shows: []
    },
    {
      id: "dist-thr-10270",
      name: "Pakkanar Cinemas 2K 7.1 JBL, Cheruvathur",
      slug: "pakkanar-cinemas-2k-7-1-jbl-cheruvathur",
      address: "Cheruvathur, Cheruvathur, Kerala 671313, India",
      pin: "671313",
      district: "Kasaragod",
      districtSlug: "kasaragod",
      districtConfidence: "address",
      sourceHub: "cheruvathur",
      sourceHubs: [
        "cheruvathur",
        "kanhangad",
        "payyanur"
      ],
      sourceUrl: "https://www.district.in/movies/pakkanar-cinemas-2k-7-1-jbl-cheruvathur-CD10270",
      cityName: "Cheruvathur",
      lat: 12.215233,
      lng: 75.162866,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 1,
      screens: [
        "PAKKANAR"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-10"
      ],
      lastSeen: "2026-12-06T12:27:26.130Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2143",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "PAKKANAR",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 328,
          bookingUrl: "https://www.district.in/movies/pakkanar-cinemas-2k-7-1-jbl-cheruvathur-CD10270",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:26.130Z",
          lastUpdatedAt: "2026-12-06T12:27:26.130Z"
        },
        {
          id: "dist-show-2144",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "PAKKANAR",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 332,
          bookingUrl: "https://www.district.in/movies/pakkanar-cinemas-2k-7-1-jbl-cheruvathur-CD10270",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:26.130Z",
          lastUpdatedAt: "2026-12-06T12:27:26.130Z"
        }
      ]
    },
    {
      id: "dist-thr-1102648",
      name: "VGM Multiplex, Kanhangad",
      slug: "vgm-multiplex-kanhangad",
      address: "Near New Bus Stand, Alampally, Kasaragod, Kerala 671315, India",
      pin: "671315",
      district: "Kasaragod",
      districtSlug: "kasaragod",
      districtConfidence: "address",
      sourceHub: "cheruvathur",
      sourceHubs: [
        "cheruvathur",
        "kanhangad",
        "payyanur"
      ],
      sourceUrl: "https://www.district.in/movies/vgm-multiplex-kanhangad-CD1102648",
      cityName: "Kanhangad",
      lat: 12.306234,
      lng: 75.096315,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 3,
      screens: [
        "VGM BLUE",
        "VGM GREEN",
        "VGM RED"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:27:27.620Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2145",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T20:00:00+05:30",
          date: "2026-12-06",
          time: "20:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "VGM GREEN",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 81,
          bookingUrl: "https://www.district.in/movies/vgm-multiplex-kanhangad-CD1102648",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:27.620Z",
          lastUpdatedAt: "2026-12-06T12:27:27.620Z"
        },
        {
          id: "dist-show-2146",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T20:05:00+05:30",
          date: "2026-12-06",
          time: "20:05",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "VGM BLUE",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 55,
          bookingUrl: "https://www.district.in/movies/vgm-multiplex-kanhangad-CD1102648",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:27.620Z",
          lastUpdatedAt: "2026-12-06T12:27:27.620Z"
        },
        {
          id: "dist-show-2148",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "VGM RED",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 48,
          bookingUrl: "https://www.district.in/movies/vgm-multiplex-kanhangad-CD1102648",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:27.620Z",
          lastUpdatedAt: "2026-12-06T12:27:27.620Z"
        },
        {
          id: "dist-show-2147",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:35:00+05:30",
          date: "2026-12-06",
          time: "22:35",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "VGM BLUE",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 204,
          bookingUrl: "https://www.district.in/movies/vgm-multiplex-kanhangad-CD1102648",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:27.620Z",
          lastUpdatedAt: "2026-12-06T12:27:27.620Z"
        }
      ]
    },
    {
      id: "dist-thr-1102649",
      name: "Vinayaka Theatre Complex, Kanhangad",
      slug: "vinayaka-theatre-complex-kanhangad",
      address: "Vinayaka Theatre Complex, Knahangad, Hosdurg, Kasaragod, Kerala 671315, India",
      pin: "671315",
      district: "Kasaragod",
      districtSlug: "kasaragod",
      districtConfidence: "address",
      sourceHub: "sitemap-cinema-detail",
      sourceHubs: [
        "sitemap-cinema-detail"
      ],
      sourceUrl: "https://www.district.in/movies/vinayaka-theatre-complex-kanhangad-CD1102649",
      cityName: "Kanhangad",
      lat: 12.311415,
      lng: 75.095821,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: null,
      screens: [],
      sessionDates: [],
      lastSeen: "2026-12-06T12:29:01.420Z",
      formats: [],
      shows: []
    },
    {
      id: "dist-thr-1092992",
      name: "Magic Frames Archana Cinemas 4K Laser Atmos, Anchal",
      slug: "magic-frames-archana-cinemas-4k-laser-atmos-anchal",
      address: "Anchal, Kollam, Kerala 691581, India",
      pin: "691581",
      district: "Kollam",
      districtSlug: "kollam",
      districtConfidence: "address",
      sourceHub: "kottarakara",
      sourceHubs: [
        "kottarakara",
        "punalur",
        "varkala"
      ],
      sourceUrl: "https://www.district.in/movies/magic-frames-archana-cinemas-4k-laser-atmos-anchal-CD1092992",
      cityName: "Kollam",
      lat: 8.925426,
      lng: 76.916261,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 2,
      screens: [
        "SCREEN 1",
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-17"
      ],
      lastSeen: "2026-12-06T12:28:40.477Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2337",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 73,
          bookingUrl: "https://www.district.in/movies/magic-frames-archana-cinemas-4k-laser-atmos-anchal-CD1092992",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:40.477Z",
          lastUpdatedAt: "2026-12-06T12:28:40.477Z"
        },
        {
          id: "dist-show-2339",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 207,
          bookingUrl: "https://www.district.in/movies/magic-frames-archana-cinemas-4k-laser-atmos-anchal-CD1092992",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:40.477Z",
          lastUpdatedAt: "2026-12-06T12:28:40.477Z"
        },
        {
          id: "dist-show-2336",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 200,
          bookingUrl: "https://www.district.in/movies/magic-frames-archana-cinemas-4k-laser-atmos-anchal-CD1092992",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:40.477Z",
          lastUpdatedAt: "2026-12-06T12:28:40.477Z"
        },
        {
          id: "dist-show-2338",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 146,
          bookingUrl: "https://www.district.in/movies/magic-frames-archana-cinemas-4k-laser-atmos-anchal-CD1092992",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:40.477Z",
          lastUpdatedAt: "2026-12-06T12:28:40.477Z"
        }
      ]
    },
    {
      id: "dist-thr-3906",
      name: "Minerva Empire Cinemaz, Chandamukku, Kottarakara",
      slug: "minerva-empire-cinemaz-chandamukku-kottarakara",
      address: "Chandamukku, Kottarakkara, Kerala 691506, India",
      pin: "691506",
      district: "Kollam",
      districtSlug: "kollam",
      districtConfidence: "address",
      sourceHub: "adoor",
      sourceHubs: [
        "adoor",
        "kollam",
        "kottarakara",
        "pandalam",
        "punalur",
        "varkala"
      ],
      sourceUrl: "https://www.district.in/movies/minerva-empire-cinemaz-chandamukku-kottarakara-CD3906",
      cityName: "Kottarakara",
      lat: 9.004342,
      lng: 76.773273,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "SCREEN 1 4K ATMOS",
        "SCREEN 2 2K ATMOS"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-10"
      ],
      lastSeen: "2026-12-06T12:26:42.930Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-1978",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T19:15:00+05:30",
          date: "2026-12-06",
          time: "19:15",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2 2K ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 216,
          bookingUrl: "https://www.district.in/movies/minerva-empire-cinemaz-chandamukku-kottarakara-CD3906",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:42.930Z",
          lastUpdatedAt: "2026-12-06T12:26:42.930Z"
        },
        {
          id: "dist-show-1977",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1 4K ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 90,
          bookingUrl: "https://www.district.in/movies/minerva-empire-cinemaz-chandamukku-kottarakara-CD3906",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:42.930Z",
          lastUpdatedAt: "2026-12-06T12:26:42.930Z"
        },
        {
          id: "dist-show-1976",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T21:45:00+05:30",
          date: "2026-12-06",
          time: "21:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2 2K ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 214,
          bookingUrl: "https://www.district.in/movies/minerva-empire-cinemaz-chandamukku-kottarakara-CD3906",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:42.930Z",
          lastUpdatedAt: "2026-12-06T12:26:42.930Z"
        }
      ]
    },
    {
      id: "dist-thr-1102513",
      name: "Sree Dhanya Cinemax, Kollam",
      slug: "sree-dhanya-cinemax-kollam",
      address: "Sree Dhanya Cine Max, Kanjirathumoodu, Kadakkal, Kollam, Kerala 691536, India",
      pin: "691536",
      district: "Kollam",
      districtSlug: "kollam",
      districtConfidence: "address",
      sourceHub: "sitemap-cinema-detail",
      sourceHubs: [
        "sitemap-cinema-detail"
      ],
      sourceUrl: "https://www.district.in/movies/sree-dhanya-cinemax-kollam-CD1102513",
      cityName: "Kollam",
      lat: 8.824076999999999,
      lng: 76.951149,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: null,
      screens: [],
      sessionDates: [],
      lastSeen: "2026-12-06T12:29:04.213Z",
      formats: [],
      shows: []
    },
    {
      id: "dist-thr-30524",
      name: "ARC Abhilash Cinemas 4K, Mukkam",
      slug: "arc-abhilash-cinemas-4k-mukkam",
      address: "Mukkam, Kerala 673602, India",
      pin: "673602",
      district: "Kozhikode",
      districtSlug: "kozhikode",
      districtConfidence: "address",
      sourceHub: "kondotty",
      sourceHubs: [
        "kondotty",
        "kozhikode",
        "kunnamangalam",
        "manjeri",
        "mukkam"
      ],
      sourceUrl: "https://www.district.in/movies/arc-abhilash-cinemas-4k-mukkam-CD30524",
      cityName: "Mukkam",
      lat: 11.32282,
      lng: 75.99538,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "ABHILASH 4K",
        "ANNAS 2K"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08"
      ],
      lastSeen: "2026-12-06T12:28:30.772Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2308",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "ABHILASH 4K",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 17,
          bookingUrl: "https://www.district.in/movies/arc-abhilash-cinemas-4k-mukkam-CD30524",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:30.772Z",
          lastUpdatedAt: "2026-12-06T12:28:30.772Z"
        }
      ]
    },
    {
      id: "dist-thr-31788",
      name: "ARC Rose Cine Palace Triple Beam 3D, Agastiamuzhi, Mukkam",
      slug: "arc-rose-cine-palace-triple-beam-3d-agastiamuzhi-mukkam",
      address: "Agastiamuzhi, Mukkam, Kerala 673602, India",
      pin: "673602",
      district: "Kozhikode",
      districtSlug: "kozhikode",
      districtConfidence: "address",
      sourceHub: "kondotty",
      sourceHubs: [
        "kondotty",
        "kozhikode",
        "kunnamangalam",
        "manjeri",
        "mukkam"
      ],
      sourceUrl: "https://www.district.in/movies/arc-rose-cine-palace-triple-beam-3d-agastiamuzhi-mukkam-CD31788",
      cityName: "Mukkam",
      lat: 11.32967,
      lng: 75.9883,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 3,
      screens: [
        "LITTLE ROSE 2K",
        "SCREEN 1 4K ATMOS",
        "SCREEN 2 2K"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09"
      ],
      lastSeen: "2026-12-06T12:28:33.501Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2312",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T18:15:00+05:30",
          date: "2026-12-06",
          time: "18:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2 2K",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 121,
          bookingUrl: "https://www.district.in/movies/arc-rose-cine-palace-triple-beam-3d-agastiamuzhi-mukkam-CD31788",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:33.501Z",
          lastUpdatedAt: "2026-12-06T12:28:33.501Z"
        },
        {
          id: "dist-show-2311",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1 4K ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 303,
          bookingUrl: "https://www.district.in/movies/arc-rose-cine-palace-triple-beam-3d-agastiamuzhi-mukkam-CD31788",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:33.501Z",
          lastUpdatedAt: "2026-12-06T12:28:33.501Z"
        },
        {
          id: "dist-show-2314",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "LITTLE ROSE 2K",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 97,
          bookingUrl: "https://www.district.in/movies/arc-rose-cine-palace-triple-beam-3d-agastiamuzhi-mukkam-CD31788",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:33.501Z",
          lastUpdatedAt: "2026-12-06T12:28:33.501Z"
        },
        {
          id: "dist-show-2313",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2 2K",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 133,
          bookingUrl: "https://www.district.in/movies/arc-rose-cine-palace-triple-beam-3d-agastiamuzhi-mukkam-CD31788",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:33.501Z",
          lastUpdatedAt: "2026-12-06T12:28:33.501Z"
        }
      ]
    },
    {
      id: "dist-thr-9504",
      name: "Ajantha Cinemas, Kakkattil",
      slug: "ajantha-cinemas-kakkattil",
      address: "SH 38, Kunnummal, Kozhikode, Kakkattil, Kerala 673507, India",
      pin: "673507",
      district: "Kozhikode",
      districtSlug: "kozhikode",
      districtConfidence: "address",
      sourceHub: "kakkattil",
      sourceHubs: [
        "kakkattil",
        "perambra",
        "thalassery",
        "vadakara"
      ],
      sourceUrl: "https://www.district.in/movies/ajantha-cinemas-kakkattil-CD9504",
      cityName: "Kakkattil",
      lat: 11.676887,
      lng: 75.701568,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 1,
      screens: [
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08"
      ],
      lastSeen: "2026-12-06T12:28:00.720Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2227",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 117,
          bookingUrl: "https://www.district.in/movies/ajantha-cinemas-kakkattil-CD9504",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:00.720Z",
          lastUpdatedAt: "2026-12-06T12:28:00.720Z"
        },
        {
          id: "dist-show-2228",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 197,
          bookingUrl: "https://www.district.in/movies/ajantha-cinemas-kakkattil-CD9504",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:00.720Z",
          lastUpdatedAt: "2026-12-06T12:28:00.720Z"
        }
      ]
    },
    {
      id: "dist-thr-49852",
      name: "Alankar Movies, Menhaniam, Perambra",
      slug: "alankar-movies-menhaniam-perambra",
      address: "Chenoli Road, Menhaniam, Perambra, Kerala 673525, India",
      pin: "673525",
      district: "Kozhikode",
      districtSlug: "kozhikode",
      districtConfidence: "address",
      sourceHub: "kakkattil",
      sourceHubs: [
        "kakkattil",
        "perambra",
        "vadakara",
        "wayanad"
      ],
      sourceUrl: "https://www.district.in/movies/alankar-movies-menhaniam-perambra-CD49852",
      cityName: "Perambra",
      lat: 11.557934,
      lng: 75.758643,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 2,
      screens: [
        "SCREEN 1",
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09"
      ],
      lastSeen: "2026-12-06T12:28:02.058Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2232",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 54,
          bookingUrl: "https://www.district.in/movies/alankar-movies-menhaniam-perambra-CD49852",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:02.058Z",
          lastUpdatedAt: "2026-12-06T12:28:02.058Z"
        },
        {
          id: "dist-show-2230",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 106,
          bookingUrl: "https://www.district.in/movies/alankar-movies-menhaniam-perambra-CD49852",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:02.058Z",
          lastUpdatedAt: "2026-12-06T12:28:02.058Z"
        },
        {
          id: "dist-show-2229",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 138,
          bookingUrl: "https://www.district.in/movies/alankar-movies-menhaniam-perambra-CD49852",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:02.058Z",
          lastUpdatedAt: "2026-12-06T12:28:02.058Z"
        },
        {
          id: "dist-show-2231",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 260,
          bookingUrl: "https://www.district.in/movies/alankar-movies-menhaniam-perambra-CD49852",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:02.058Z",
          lastUpdatedAt: "2026-12-06T12:28:02.058Z"
        }
      ]
    },
    {
      id: "dist-thr-52682",
      name: "BM Cinemas, Kakkattil",
      slug: "bm-cinemas-kakkattil",
      address: "Kakkattil, Kerala 673507, India",
      pin: "673507",
      district: "Kozhikode",
      districtSlug: "kozhikode",
      districtConfidence: "address",
      sourceHub: "kakkattil",
      sourceHubs: [
        "kakkattil",
        "perambra",
        "thalassery",
        "vadakara"
      ],
      sourceUrl: "https://www.district.in/movies/bm-cinemas-kakkattil-CD52682",
      cityName: "Kakkattil",
      lat: 11.682481,
      lng: 75.69645,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 2,
      screens: [
        "AUDI 1",
        "AUDI 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:27:59.510Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2223",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 141,
          bookingUrl: "https://www.district.in/movies/bm-cinemas-kakkattil-CD52682",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:59.510Z",
          lastUpdatedAt: "2026-12-06T12:27:59.510Z"
        },
        {
          id: "dist-show-2225",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 56,
          bookingUrl: "https://www.district.in/movies/bm-cinemas-kakkattil-CD52682",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:59.510Z",
          lastUpdatedAt: "2026-12-06T12:27:59.510Z"
        },
        {
          id: "dist-show-2224",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:15:00+05:30",
          date: "2026-12-06",
          time: "22:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 167,
          bookingUrl: "https://www.district.in/movies/bm-cinemas-kakkattil-CD52682",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:59.510Z",
          lastUpdatedAt: "2026-12-06T12:27:59.510Z"
        },
        {
          id: "dist-show-2226",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:15:00+05:30",
          date: "2026-12-06",
          time: "22:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 137,
          bookingUrl: "https://www.district.in/movies/bm-cinemas-kakkattil-CD52682",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:59.510Z",
          lastUpdatedAt: "2026-12-06T12:27:59.510Z"
        }
      ]
    },
    {
      id: "dist-thr-56333",
      name: "Cinepolis Gokulam Galleria Mall, Arayidathupalam, Kozhikode",
      slug: "cinepolis-gokulam-galleria-mall-arayidathupalam-kozhikode",
      address: "97, Mavoor Road, Near Federal Tower, Arayidathupalam, Kozhikode, Kerala 673004, India",
      pin: "673016",
      district: "Kozhikode",
      districtSlug: "kozhikode",
      districtConfidence: "address",
      sourceHub: "kondotty",
      sourceHubs: [
        "kondotty",
        "kozhikode",
        "kunnamangalam",
        "mukkam"
      ],
      sourceUrl: "https://www.district.in/movies/cinepolis-gokulam-galleria-mall-arayidathupalam-kozhikode-CD56333",
      cityName: "Kozhikode",
      lat: 11.258574,
      lng: 75.793072,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 5,
      screens: [
        "AUDI 01",
        "AUDI 02",
        "AUDI 03",
        "AUDI 04",
        "AUDI 05"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
        "2026-12-20",
        "2026-12-21"
      ],
      lastSeen: "2026-12-06T12:28:25.175Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2291",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:00:00+05:30",
          date: "2026-12-06",
          time: "18:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 02",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 24e3,
          lowestPrice: 240,
          currency: "INR",
          availableSeats: 2,
          bookingUrl: "https://www.district.in/movies/cinepolis-gokulam-galleria-mall-arayidathupalam-kozhikode-CD56333",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:25.175Z",
          lastUpdatedAt: "2026-12-06T12:28:25.175Z"
        },
        {
          id: "dist-show-2287",
          movieId: "dist-mov-50",
          startsAt: "2026-12-06T19:20:00+05:30",
          date: "2026-12-06",
          time: "19:20",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 01",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 102,
          bookingUrl: "https://www.district.in/movies/cinepolis-gokulam-galleria-mall-arayidathupalam-kozhikode-CD56333",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:25.175Z",
          lastUpdatedAt: "2026-12-06T12:28:25.175Z"
        },
        {
          id: "dist-show-2292",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:40:00+05:30",
          date: "2026-12-06",
          time: "19:40",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 04",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 24e3,
          lowestPrice: 240,
          currency: "INR",
          availableSeats: 5,
          bookingUrl: "https://www.district.in/movies/cinepolis-gokulam-galleria-mall-arayidathupalam-kozhikode-CD56333",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:25.175Z",
          lastUpdatedAt: "2026-12-06T12:28:25.175Z"
        },
        {
          id: "dist-show-2297",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T20:10:00+05:30",
          date: "2026-12-06",
          time: "20:10",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 05",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 147,
          bookingUrl: "https://www.district.in/movies/cinepolis-gokulam-galleria-mall-arayidathupalam-kozhikode-CD56333",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:25.175Z",
          lastUpdatedAt: "2026-12-06T12:28:25.175Z"
        },
        {
          id: "dist-show-2288",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T20:20:00+05:30",
          date: "2026-12-06",
          time: "20:20",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 03",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 83,
          bookingUrl: "https://www.district.in/movies/cinepolis-gokulam-galleria-mall-arayidathupalam-kozhikode-CD56333",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:25.175Z",
          lastUpdatedAt: "2026-12-06T12:28:25.175Z"
        },
        {
          id: "dist-show-2293",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 02",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 24e3,
          lowestPrice: 240,
          currency: "INR",
          availableSeats: 9,
          bookingUrl: "https://www.district.in/movies/cinepolis-gokulam-galleria-mall-arayidathupalam-kozhikode-CD56333",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:25.175Z",
          lastUpdatedAt: "2026-12-06T12:28:25.175Z"
        },
        {
          id: "dist-show-2294",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:40:00+05:30",
          date: "2026-12-06",
          time: "22:40",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 04",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 24e3,
          lowestPrice: 240,
          currency: "INR",
          availableSeats: 41,
          bookingUrl: "https://www.district.in/movies/cinepolis-gokulam-galleria-mall-arayidathupalam-kozhikode-CD56333",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:25.175Z",
          lastUpdatedAt: "2026-12-06T12:28:25.175Z"
        },
        {
          id: "dist-show-2290",
          movieId: "dist-mov-43",
          startsAt: "2026-12-06T23:00:00+05:30",
          date: "2026-12-06",
          time: "23:00",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 01",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 133,
          bookingUrl: "https://www.district.in/movies/cinepolis-gokulam-galleria-mall-arayidathupalam-kozhikode-CD56333",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:25.175Z",
          lastUpdatedAt: "2026-12-06T12:28:25.175Z"
        },
        {
          id: "dist-show-2289",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T23:20:00+05:30",
          date: "2026-12-06",
          time: "23:20",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 05",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 144,
          bookingUrl: "https://www.district.in/movies/cinepolis-gokulam-galleria-mall-arayidathupalam-kozhikode-CD56333",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:25.175Z",
          lastUpdatedAt: "2026-12-06T12:28:25.175Z"
        },
        {
          id: "dist-show-2295",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:30:00+05:30",
          date: "2026-12-06",
          time: "23:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 03",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 24e3,
          lowestPrice: 240,
          currency: "INR",
          availableSeats: 76,
          bookingUrl: "https://www.district.in/movies/cinepolis-gokulam-galleria-mall-arayidathupalam-kozhikode-CD56333",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:25.175Z",
          lastUpdatedAt: "2026-12-06T12:28:25.175Z"
        },
        {
          id: "dist-show-2296",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:50:00+05:30",
          date: "2026-12-06",
          time: "23:50",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 02",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 24e3,
          lowestPrice: 240,
          currency: "INR",
          availableSeats: 82,
          bookingUrl: "https://www.district.in/movies/cinepolis-gokulam-galleria-mall-arayidathupalam-kozhikode-CD56333",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:25.175Z",
          lastUpdatedAt: "2026-12-06T12:28:25.175Z"
        }
      ]
    },
    {
      id: "dist-thr-1054725",
      name: "Magic Frames Apsara 70 MM 4K 3D Dolby Atmos, Railway Station Link Road, Calicut",
      slug: "magic-frames-apsara-70-mm-4k-3d-dolby-atmos-railway-station-link-road-calicut",
      address: "Railway Station Link Road, Markazudaawa, Palayam, Kozhikode, Kerala, 673001, India",
      pin: "673001",
      district: "Kozhikode",
      districtSlug: "kozhikode",
      districtConfidence: "address",
      sourceHub: "kondotty",
      sourceHubs: [
        "kondotty",
        "kozhikode",
        "kunnamangalam",
        "mukkam"
      ],
      sourceUrl: "https://www.district.in/movies/magic-frames-apsara-70-mm-4k-3d-dolby-atmos-railway-station-link-road-calicut-CD1054725",
      cityName: "Kozhikode",
      lat: 11.2470412,
      lng: 75.7837173,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim way/798807575 (amenity=cinema); Google Maps cross-check (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 1,
      screens: [
        "SCREEN 1"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-17"
      ],
      lastSeen: "2026-12-06T12:28:26.463Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2298",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 62,
          bookingUrl: "https://www.district.in/movies/magic-frames-apsara-70-mm-4k-3d-dolby-atmos-railway-station-link-road-calicut-CD1054725",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:26.463Z",
          lastUpdatedAt: "2026-12-06T12:28:26.463Z"
        },
        {
          id: "dist-show-2299",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:55:00+05:30",
          date: "2026-12-06",
          time: "23:55",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 630,
          bookingUrl: "https://www.district.in/movies/magic-frames-apsara-70-mm-4k-3d-dolby-atmos-railway-station-link-road-calicut-CD1054725",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:26.463Z",
          lastUpdatedAt: "2026-12-06T12:28:26.463Z"
        }
      ]
    },
    {
      id: "dist-thr-1054730",
      name: "Magic Frames Cinemas 4K Dolby Atmos, Wayanad Road, Kunnamangalam",
      slug: "magic-frames-cinemas-4k-dolby-atmos-wayanad-road-kunnamangalam",
      address: "4th Floor, Palakkal Mall,Wayanad Rd, Kunnamangalam, Calicut, Kerala 673571, India",
      pin: "673571",
      district: "Kozhikode",
      districtSlug: "kozhikode",
      districtConfidence: "address",
      sourceHub: "kondotty",
      sourceHubs: [
        "kondotty",
        "kozhikode",
        "kunnamangalam",
        "mukkam"
      ],
      sourceUrl: "https://www.district.in/movies/magic-frames-cinemas-4k-dolby-atmos-wayanad-road-kunnamangalam-CD1054730",
      cityName: "Kunnamangalam",
      lat: 11.304327,
      lng: 75.876132,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 3,
      screens: [
        "AUDI 1",
        "AUDI 2",
        "AUDI 3"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-17"
      ],
      lastSeen: "2026-12-06T12:28:36.341Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2318",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T19:45:00+05:30",
          date: "2026-12-06",
          time: "19:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 37,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-4k-dolby-atmos-wayanad-road-kunnamangalam-CD1054730",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:36.341Z",
          lastUpdatedAt: "2026-12-06T12:28:36.341Z"
        },
        {
          id: "dist-show-2319",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T20:00:00+05:30",
          date: "2026-12-06",
          time: "20:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 63,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-4k-dolby-atmos-wayanad-road-kunnamangalam-CD1054730",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:36.341Z",
          lastUpdatedAt: "2026-12-06T12:28:36.341Z"
        },
        {
          id: "dist-show-2321",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:20:00+05:30",
          date: "2026-12-06",
          time: "21:20",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 10,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-4k-dolby-atmos-wayanad-road-kunnamangalam-CD1054730",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:36.341Z",
          lastUpdatedAt: "2026-12-06T12:28:36.341Z"
        },
        {
          id: "dist-show-2323",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 42,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-4k-dolby-atmos-wayanad-road-kunnamangalam-CD1054730",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:36.341Z",
          lastUpdatedAt: "2026-12-06T12:28:36.341Z"
        },
        {
          id: "dist-show-2320",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:45:00+05:30",
          date: "2026-12-06",
          time: "22:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 113,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-4k-dolby-atmos-wayanad-road-kunnamangalam-CD1054730",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:36.341Z",
          lastUpdatedAt: "2026-12-06T12:28:36.341Z"
        },
        {
          id: "dist-show-2322",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:55:00+05:30",
          date: "2026-12-06",
          time: "23:55",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 25,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-4k-dolby-atmos-wayanad-road-kunnamangalam-CD1054730",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:36.341Z",
          lastUpdatedAt: "2026-12-06T12:28:36.341Z"
        }
      ]
    },
    {
      id: "dist-thr-1054736",
      name: "Magic Frames Cinemas RGB Laser 4K Dolby Atmos, K Mall, Kakkattil",
      slug: "magic-frames-cinemas-rgb-laser-4k-dolby-atmos-k-mall-kakkattil",
      address: "K Mall, Kunnummal, Kakkattil, Kozhikode, Kerala 673506, India",
      pin: "673506",
      district: "Kozhikode",
      districtSlug: "kozhikode",
      districtConfidence: "address",
      sourceHub: "kakkattil",
      sourceHubs: [
        "kakkattil",
        "perambra",
        "thalassery",
        "vadakara"
      ],
      sourceUrl: "https://www.district.in/movies/magic-frames-cinemas-rgb-laser-4k-dolby-atmos-k-mall-kakkattil-CD1054736",
      cityName: "Kakkattil",
      lat: 11.679797,
      lng: 75.699895,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 3,
      screens: [
        "SCREEN 1 2K 7.1",
        "SCREEN 2 4K ATMOS",
        "SCREEN 3 2K 7.1"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-17"
      ],
      lastSeen: "2026-12-06T12:27:57.975Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2218",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:15:00+05:30",
          date: "2026-12-06",
          time: "19:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1 2K 7.1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12978,
          lowestPrice: 129.78,
          currency: "INR",
          availableSeats: 78,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-rgb-laser-4k-dolby-atmos-k-mall-kakkattil-CD1054736",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:57.975Z",
          lastUpdatedAt: "2026-12-06T12:27:57.975Z"
        },
        {
          id: "dist-show-2221",
          movieId: "dist-mov-33",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3 2K 7.1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12978,
          lowestPrice: 129.78,
          currency: "INR",
          availableSeats: 121,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-rgb-laser-4k-dolby-atmos-k-mall-kakkattil-CD1054736",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:57.975Z",
          lastUpdatedAt: "2026-12-06T12:27:57.975Z"
        },
        {
          id: "dist-show-2219",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:45:00+05:30",
          date: "2026-12-06",
          time: "19:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2 4K ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12978,
          lowestPrice: 129.78,
          currency: "INR",
          availableSeats: 61,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-rgb-laser-4k-dolby-atmos-k-mall-kakkattil-CD1054736",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:57.975Z",
          lastUpdatedAt: "2026-12-06T12:27:57.975Z"
        },
        {
          id: "dist-show-2220",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1 2K 7.1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12978,
          lowestPrice: 129.78,
          currency: "INR",
          availableSeats: 122,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-rgb-laser-4k-dolby-atmos-k-mall-kakkattil-CD1054736",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:57.975Z",
          lastUpdatedAt: "2026-12-06T12:27:57.975Z"
        },
        {
          id: "dist-show-2222",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3 2K 7.1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12978,
          lowestPrice: 129.78,
          currency: "INR",
          availableSeats: 137,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-rgb-laser-4k-dolby-atmos-k-mall-kakkattil-CD1054736",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:57.975Z",
          lastUpdatedAt: "2026-12-06T12:27:57.975Z"
        }
      ]
    },
    {
      id: "dist-thr-1054742",
      name: "Magic Frames Radha 4K 3D Dolby 7.1 Ultra Bass, SM Street, Calicut",
      slug: "magic-frames-radha-4k-3d-dolby-7-1-ultra-bass-sm-street-calicut",
      address: "SM Street, Mananchira, Palayam, Calicut, Kerala 673001, India",
      pin: "673001",
      district: "Kozhikode",
      districtSlug: "kozhikode",
      districtConfidence: "address",
      sourceHub: "kondotty",
      sourceHubs: [
        "kondotty",
        "kozhikode",
        "kunnamangalam",
        "mukkam"
      ],
      sourceUrl: "https://www.district.in/movies/magic-frames-radha-4k-3d-dolby-7-1-ultra-bass-sm-street-calicut-CD1054742",
      cityName: "Kozhikode",
      lat: 11.2515946,
      lng: 75.7821465,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim node/564311009 (amenity=cinema); Google Maps cross-check: Magic Frames Radha, Kozhikode (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 1,
      screens: [
        "SCREEN 1"
      ],
      sessionDates: [
        "2026-12-06"
      ],
      lastSeen: "2026-12-06T12:28:29.325Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2307",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12978,
          lowestPrice: 129.78,
          currency: "INR",
          availableSeats: 682,
          bookingUrl: "https://www.district.in/movies/magic-frames-radha-4k-3d-dolby-7-1-ultra-bass-sm-street-calicut-CD1054742",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:29.325Z",
          lastUpdatedAt: "2026-12-06T12:28:29.325Z"
        }
      ]
    },
    {
      id: "dist-thr-31792",
      name: "Mallika Plex Dolby Atmos, Near Feroke Old Bridge, Calicut",
      slug: "mallika-plex-dolby-atmos-near-feroke-old-bridge-calicut",
      address: "Near Feroke, Old bridge, Cheruvannur, Kerala 673631, India",
      pin: "673631",
      district: "Kozhikode",
      districtSlug: "kozhikode",
      districtConfidence: "address",
      sourceHub: "kondotty",
      sourceHubs: [
        "kondotty",
        "kottakkal",
        "kozhikode",
        "kunnamangalam",
        "malappuram",
        "mukkam"
      ],
      sourceUrl: "https://www.district.in/movies/mallika-plex-dolby-atmos-near-feroke-old-bridge-calicut-CD31792",
      cityName: "Kozhikode",
      lat: 11.1824643,
      lng: 75.8292845,
      mapLocationVerified: true,
      locationSource: "Google Maps place listing: Mallika Plex 4K 3D, Cheruvannur (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 3,
      screens: [
        "AUDI 1",
        "AUDI 2",
        "AUDI 3"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:28:18.310Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2276",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T19:15:00+05:30",
          date: "2026-12-06",
          time: "19:15",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15980,
          lowestPrice: 159.8,
          currency: "INR",
          availableSeats: 24,
          bookingUrl: "https://www.district.in/movies/mallika-plex-dolby-atmos-near-feroke-old-bridge-calicut-CD31792",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:18.310Z",
          lastUpdatedAt: "2026-12-06T12:28:18.310Z"
        },
        {
          id: "dist-show-2271",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 71,
          bookingUrl: "https://www.district.in/movies/mallika-plex-dolby-atmos-near-feroke-old-bridge-calicut-CD31792",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:18.310Z",
          lastUpdatedAt: "2026-12-06T12:28:18.310Z"
        },
        {
          id: "dist-show-2272",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T20:30:00+05:30",
          date: "2026-12-06",
          time: "20:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 218,
          bookingUrl: "https://www.district.in/movies/mallika-plex-dolby-atmos-near-feroke-old-bridge-calicut-CD31792",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:18.310Z",
          lastUpdatedAt: "2026-12-06T12:28:18.310Z"
        },
        {
          id: "dist-show-2274",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 24,
          bookingUrl: "https://www.district.in/movies/mallika-plex-dolby-atmos-near-feroke-old-bridge-calicut-CD31792",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:18.310Z",
          lastUpdatedAt: "2026-12-06T12:28:18.310Z"
        },
        {
          id: "dist-show-2273",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:45:00+05:30",
          date: "2026-12-06",
          time: "22:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 185,
          bookingUrl: "https://www.district.in/movies/mallika-plex-dolby-atmos-near-feroke-old-bridge-calicut-CD31792",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:18.310Z",
          lastUpdatedAt: "2026-12-06T12:28:18.310Z"
        },
        {
          id: "dist-show-2275",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:45:00+05:30",
          date: "2026-12-06",
          time: "22:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 55,
          bookingUrl: "https://www.district.in/movies/mallika-plex-dolby-atmos-near-feroke-old-bridge-calicut-CD31792",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:18.310Z",
          lastUpdatedAt: "2026-12-06T12:28:18.310Z"
        }
      ]
    },
    {
      id: "dist-thr-1022927",
      name: "Miraj Cinemas : Blue Diamond Mall, Calicut",
      slug: "miraj-cinemas-blue-diamond-mall-calicut",
      address: "Blue Diamond Mall, 3rd Floor, Opp. Mofussil Bus Stand, Mavoor Road Calicut 673004, Kerala, India",
      pin: "673004",
      district: "Kozhikode",
      districtSlug: "kozhikode",
      districtConfidence: "address",
      sourceHub: "kondotty",
      sourceHubs: [
        "kondotty",
        "kozhikode",
        "kunnamangalam",
        "mukkam"
      ],
      sourceUrl: "https://www.district.in/movies/miraj-cinemas-blue-diamond-mall-calicut-CD1022927",
      cityName: "Kozhikode",
      lat: 11.25989,
      lng: 75.786985,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 3,
      screens: [
        "SCREEN 1",
        "SCREEN 2",
        "SCREEN 3"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
        "2026-12-20",
        "2026-12-21",
        "2026-12-22",
        "2026-12-23"
      ],
      lastSeen: "2026-12-06T12:28:27.945Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2300",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T17:10:00+05:30",
          date: "2026-12-06",
          time: "17:10",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "stale",
          listingStatus: "stale",
          priceFromPaise: 26e3,
          lowestPrice: 260,
          currency: "INR",
          availableSeats: 57,
          bookingUrl: "https://www.district.in/movies/miraj-cinemas-blue-diamond-mall-calicut-CD1022927",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:21:32.217Z",
          lastUpdatedAt: "2026-12-06T12:21:32.217Z"
        },
        {
          id: "dist-show-2303",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:25:00+05:30",
          date: "2026-12-06",
          time: "19:25",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 28e3,
          lowestPrice: 280,
          currency: "INR",
          availableSeats: 10,
          bookingUrl: "https://www.district.in/movies/miraj-cinemas-blue-diamond-mall-calicut-CD1022927",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:27.945Z",
          lastUpdatedAt: "2026-12-06T12:28:27.945Z"
        },
        {
          id: "dist-show-2301",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T20:00:00+05:30",
          date: "2026-12-06",
          time: "20:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 26e3,
          lowestPrice: 260,
          currency: "INR",
          availableSeats: 122,
          bookingUrl: "https://www.district.in/movies/miraj-cinemas-blue-diamond-mall-calicut-CD1022927",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:27.945Z",
          lastUpdatedAt: "2026-12-06T12:28:27.945Z"
        },
        {
          id: "dist-show-2304",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T20:05:00+05:30",
          date: "2026-12-06",
          time: "20:05",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 28e3,
          lowestPrice: 280,
          currency: "INR",
          availableSeats: 14,
          bookingUrl: "https://www.district.in/movies/miraj-cinemas-blue-diamond-mall-calicut-CD1022927",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:27.945Z",
          lastUpdatedAt: "2026-12-06T12:28:27.945Z"
        },
        {
          id: "dist-show-2305",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 26e3,
          lowestPrice: 260,
          currency: "INR",
          availableSeats: 60,
          bookingUrl: "https://www.district.in/movies/miraj-cinemas-blue-diamond-mall-calicut-CD1022927",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:27.945Z",
          lastUpdatedAt: "2026-12-06T12:28:27.945Z"
        },
        {
          id: "dist-show-2306",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T22:45:00+05:30",
          date: "2026-12-06",
          time: "22:45",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 26e3,
          lowestPrice: 260,
          currency: "INR",
          availableSeats: 131,
          bookingUrl: "https://www.district.in/movies/miraj-cinemas-blue-diamond-mall-calicut-CD1022927",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:27.945Z",
          lastUpdatedAt: "2026-12-06T12:28:27.945Z"
        },
        {
          id: "dist-show-2302",
          movieId: "dist-mov-46",
          startsAt: "2026-12-06T23:00:00+05:30",
          date: "2026-12-06",
          time: "23:00",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 26e3,
          lowestPrice: 260,
          currency: "INR",
          availableSeats: 163,
          bookingUrl: "https://www.district.in/movies/miraj-cinemas-blue-diamond-mall-calicut-CD1022927",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:27.945Z",
          lastUpdatedAt: "2026-12-06T12:28:27.945Z"
        }
      ]
    },
    {
      id: "dist-thr-1032344",
      name: "Pee Cee Talkies 4K Atmos, Mukkam",
      slug: "pee-cee-talkies-4k-atmos-mukkam",
      address: "PEE CEE Road, Mukkam, Kerala 673602, India",
      pin: "673602",
      district: "Kozhikode",
      districtSlug: "kozhikode",
      districtConfidence: "address",
      sourceHub: "kondotty",
      sourceHubs: [
        "kondotty",
        "kozhikode",
        "kunnamangalam",
        "manjeri",
        "mukkam"
      ],
      sourceUrl: "https://www.district.in/movies/pee-cee-talkies-4k-atmos-mukkam-CD1032344",
      cityName: "Mukkam",
      lat: 11.3211345,
      lng: 75.9942576,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim node/7537131208 (amenity=theatre, unnamed); Google Maps cross-check: Pee Cee Talkies Theater Mukkam (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "SCREEN 1 4K ATMOS",
        "SCREEN 2 2K 7.1"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-10"
      ],
      lastSeen: "2026-12-06T12:28:32.236Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2310",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 1 4K ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 14980,
          lowestPrice: 149.8,
          currency: "INR",
          availableSeats: 108,
          bookingUrl: "https://www.district.in/movies/pee-cee-talkies-4k-atmos-mukkam-CD1032344",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:32.236Z",
          lastUpdatedAt: "2026-12-06T12:28:32.236Z"
        },
        {
          id: "dist-show-2309",
          movieId: "dist-mov-28",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2 2K 7.1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 101,
          bookingUrl: "https://www.district.in/movies/pee-cee-talkies-4k-atmos-mukkam-CD1032344",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:32.236Z",
          lastUpdatedAt: "2026-12-06T12:28:32.236Z"
        }
      ]
    },
    {
      id: "dist-thr-1102287",
      name: "Regal Cinema, Kozhikode",
      slug: "regal-cinema-kozhikode",
      address: "Mini Bypass Road, Near East Hill Bus Station, East Hill, Kozhikode, Kerala 673001, India",
      pin: "673001",
      district: "Kozhikode",
      districtSlug: "kozhikode",
      districtConfidence: "address",
      sourceHub: "sitemap-cinema-detail",
      sourceHubs: [
        "sitemap-cinema-detail"
      ],
      sourceUrl: "https://www.district.in/movies/regal-cinema-kozhikode-CD1102287",
      cityName: "Kozhikode",
      lat: 11.289832,
      lng: 75.775055,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: null,
      screens: [],
      sessionDates: [],
      lastSeen: "2026-12-06T12:29:19.936Z",
      formats: [],
      shows: []
    },
    {
      id: "dist-thr-3064",
      name: "Surabhi Cinemas 4K Dolby Atmos, Surabhi Mall, Kozhikode",
      slug: "surabhi-cinemas-4k-dolby-atmos-surabhi-mall-kozhikode",
      address: "Surabhi Mall, Calicut Road, Ramanattukara, Kozhikode, Kerala 673633, India",
      pin: "673633",
      district: "Kozhikode",
      districtSlug: "kozhikode",
      districtConfidence: "address",
      sourceHub: "kondotty",
      sourceHubs: [
        "kondotty",
        "kottakkal",
        "kozhikode",
        "kunnamangalam",
        "malappuram",
        "manjeri",
        "mukkam"
      ],
      sourceUrl: "https://www.district.in/movies/surabhi-cinemas-4k-dolby-atmos-surabhi-mall-kozhikode-CD3064",
      cityName: "Kozhikode",
      lat: 11.178179,
      lng: 75.865891,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "BLUE PEARL",
        "RED RUBY"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:28:16.925Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2270",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "BLUE PEARL",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 21e3,
          lowestPrice: 210,
          currency: "INR",
          availableSeats: 177,
          bookingUrl: "https://www.district.in/movies/surabhi-cinemas-4k-dolby-atmos-surabhi-mall-kozhikode-CD3064",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:16.925Z",
          lastUpdatedAt: "2026-12-06T12:28:16.925Z"
        },
        {
          id: "dist-show-2269",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:15:00+05:30",
          date: "2026-12-06",
          time: "19:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "RED RUBY",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 100,
          bookingUrl: "https://www.district.in/movies/surabhi-cinemas-4k-dolby-atmos-surabhi-mall-kozhikode-CD3064",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:16.925Z",
          lastUpdatedAt: "2026-12-06T12:28:16.925Z"
        },
        {
          id: "dist-show-2267",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "RED RUBY",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 100,
          bookingUrl: "https://www.district.in/movies/surabhi-cinemas-4k-dolby-atmos-surabhi-mall-kozhikode-CD3064",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:16.925Z",
          lastUpdatedAt: "2026-12-06T12:28:16.925Z"
        },
        {
          id: "dist-show-2268",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "BLUE PEARL",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 177,
          bookingUrl: "https://www.district.in/movies/surabhi-cinemas-4k-dolby-atmos-surabhi-mall-kozhikode-CD3064",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:16.925Z",
          lastUpdatedAt: "2026-12-06T12:28:16.925Z"
        }
      ]
    },
    {
      id: "dist-thr-1088219",
      name: "CNC Cinemaas RGB Laser 4K Atmos Triple Beam 3D, Tirur",
      slug: "cnc-cinemaas-rgb-laser-4k-atmos-triple-beam-3d-tirur",
      address: "BP Angadi Bypass, Kuttippuram Road, Malappuram(Dist), Tirur, Kerala 676102, India",
      pin: "676102",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "edappal",
      sourceHubs: [
        "edappal",
        "kondotty",
        "kottakkal",
        "malappuram",
        "pattambi",
        "ponnani",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/cnc-cinemaas-rgb-laser-4k-atmos-triple-beam-3d-tirur-CD1088219",
      cityName: "Tirur",
      lat: 10.888251,
      lng: 75.933192,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 3,
      screens: [
        "AUDI 1",
        "AUDI 2",
        "AUDI 3"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
        "2026-12-20"
      ],
      lastSeen: "2026-12-06T12:27:50.744Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2201",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 23,
          bookingUrl: "https://www.district.in/movies/cnc-cinemaas-rgb-laser-4k-atmos-triple-beam-3d-tirur-CD1088219",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:50.744Z",
          lastUpdatedAt: "2026-12-06T12:27:50.744Z"
        },
        {
          id: "dist-show-2204",
          movieId: "dist-mov-28",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 187,
          bookingUrl: "https://www.district.in/movies/cnc-cinemaas-rgb-laser-4k-atmos-triple-beam-3d-tirur-CD1088219",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:50.744Z",
          lastUpdatedAt: "2026-12-06T12:27:50.744Z"
        },
        {
          id: "dist-show-2202",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 63,
          bookingUrl: "https://www.district.in/movies/cnc-cinemaas-rgb-laser-4k-atmos-triple-beam-3d-tirur-CD1088219",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:50.744Z",
          lastUpdatedAt: "2026-12-06T12:27:50.744Z"
        },
        {
          id: "dist-show-2203",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:15:00+05:30",
          date: "2026-12-06",
          time: "22:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 88,
          bookingUrl: "https://www.district.in/movies/cnc-cinemaas-rgb-laser-4k-atmos-triple-beam-3d-tirur-CD1088219",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:50.744Z",
          lastUpdatedAt: "2026-12-06T12:27:50.744Z"
        }
      ]
    },
    {
      id: "dist-thr-1004634",
      name: "Chembakassery Rimi Cinemas, Manjeri Road, Melattur",
      slug: "chembakassery-rimi-cinemas-manjeri-road-melattur",
      address: "Chembakassery Rimi Cinemas, Manjeri - Melattur Road, Near Obeera Tourist Home,  Melattur, Kerala 679326, India",
      pin: "679326",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "malappuram",
      sourceHubs: [
        "malappuram",
        "manjeri",
        "mannarkkad",
        "melattur",
        "pandikkad",
        "pattambi",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/chembakassery-rimi-cinemas-manjeri-road-melattur-CD1004634",
      cityName: "Melattur",
      lat: 11.0625954,
      lng: 76.2704051,
      mapLocationVerified: true,
      locationSource: "Google Maps place listing: Chembakassery Rimi Cinemas, Melattur (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 1,
      screens: [
        "RIMI"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:28:50.359Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2344",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "RIMI",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 185,
          bookingUrl: "https://www.district.in/movies/chembakassery-rimi-cinemas-manjeri-road-melattur-CD1004634",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:50.359Z",
          lastUpdatedAt: "2026-12-06T12:28:50.359Z"
        },
        {
          id: "dist-show-2345",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "RIMI",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 327,
          bookingUrl: "https://www.district.in/movies/chembakassery-rimi-cinemas-manjeri-road-melattur-CD1004634",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:50.359Z",
          lastUpdatedAt: "2026-12-06T12:28:50.359Z"
        }
      ]
    },
    {
      id: "dist-thr-1006492",
      name: "Devaki Cinemax 4K, Rajiv Gandhi Bypass Road, Manjeri",
      slug: "devaki-cinemax-4k-rajiv-gandhi-bypass-road-manjeri",
      address: "Rajiv Gandhi Bypass Road, Manjeri, Kerala, 676121, India",
      pin: "676121",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "kondotty",
      sourceHubs: [
        "kondotty",
        "kottakkal",
        "malappuram",
        "manjeri",
        "melattur",
        "mukkam",
        "pandikkad",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/devaki-cinemax-4k-rajiv-gandhi-bypass-road-manjeri-CD1006492",
      cityName: "Manjeri",
      lat: 11.123166,
      lng: 76.117547,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 1,
      screens: [
        "DEVAKI"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:28:21.184Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2279",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "DEVAKI",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 72,
          bookingUrl: "https://www.district.in/movies/devaki-cinemax-4k-rajiv-gandhi-bypass-road-manjeri-CD1006492",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:21.184Z",
          lastUpdatedAt: "2026-12-06T12:28:21.184Z"
        },
        {
          id: "dist-show-2280",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:30:00+05:30",
          date: "2026-12-06",
          time: "23:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "DEVAKI",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 244,
          bookingUrl: "https://www.district.in/movies/devaki-cinemax-4k-rajiv-gandhi-bypass-road-manjeri-CD1006492",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:21.184Z",
          lastUpdatedAt: "2026-12-06T12:28:21.184Z"
        }
      ]
    },
    {
      id: "dist-thr-1027244",
      name: "Govinda Cinemas Unipolar Beam 3D, Kuttippuram Road, Edappal",
      slug: "govinda-cinemas-unipolar-beam-3d-kuttippuram-road-edappal",
      address: "Thrissu - Kuttippuram Road, Edappal, Kerala 679576, India",
      pin: "679576",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "choondal",
      sourceHubs: [
        "choondal",
        "edappal",
        "guruvayur",
        "kottakkal",
        "kunnamkulam",
        "pattambi",
        "ponnani",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/govinda-cinemas-unipolar-beam-3d-kuttippuram-road-edappal-CD1027244",
      cityName: "Edappal",
      lat: 10.789262,
      lng: 76.008084,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 2,
      screens: [
        "AUDI 1",
        "AUDI 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:27:38.688Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2168",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 109,
          bookingUrl: "https://www.district.in/movies/govinda-cinemas-unipolar-beam-3d-kuttippuram-road-edappal-CD1027244",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:38.688Z",
          lastUpdatedAt: "2026-12-06T12:27:38.688Z"
        },
        {
          id: "dist-show-2169",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 14,
          bookingUrl: "https://www.district.in/movies/govinda-cinemas-unipolar-beam-3d-kuttippuram-road-edappal-CD1027244",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:38.688Z",
          lastUpdatedAt: "2026-12-06T12:27:38.688Z"
        },
        {
          id: "dist-show-2170",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:35:00+05:30",
          date: "2026-12-06",
          time: "23:35",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 59,
          bookingUrl: "https://www.district.in/movies/govinda-cinemas-unipolar-beam-3d-kuttippuram-road-edappal-CD1027244",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:38.688Z",
          lastUpdatedAt: "2026-12-06T12:27:38.688Z"
        },
        {
          id: "dist-show-2171",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:45:00+05:30",
          date: "2026-12-06",
          time: "23:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 116,
          bookingUrl: "https://www.district.in/movies/govinda-cinemas-unipolar-beam-3d-kuttippuram-road-edappal-CD1027244",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:38.688Z",
          lastUpdatedAt: "2026-12-06T12:27:38.688Z"
        }
      ]
    },
    {
      id: "dist-thr-4976",
      name: "Illam Cinemas 4K Dolby Atmos, Perinthalmanna Rd, Pandikkad",
      slug: "illam-cinemas-4k-dolby-atmos-perinthalmanna-rd-pandikkad",
      address: "Perinthalmanna - Nilambur Rd, Pandikkad, Kerala 676521, India",
      pin: "676521",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "kondotty",
      sourceHubs: [
        "kondotty",
        "kottakkal",
        "malappuram",
        "manjeri",
        "mannarkkad",
        "melattur",
        "pandikkad",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/illam-cinemas-4k-dolby-atmos-perinthalmanna-rd-pandikkad-CD4976",
      cityName: "Pandikkad",
      lat: 11.088983,
      lng: 76.224228,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "AMMOOS 2K ATMOS",
        "APPOOS 4K ATMOS"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:28:35.001Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2317",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "AMMOOS 2K ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 61,
          bookingUrl: "https://www.district.in/movies/illam-cinemas-4k-dolby-atmos-perinthalmanna-rd-pandikkad-CD4976",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:35.001Z",
          lastUpdatedAt: "2026-12-06T12:28:35.001Z"
        },
        {
          id: "dist-show-2315",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "APPOOS 4K ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 37,
          bookingUrl: "https://www.district.in/movies/illam-cinemas-4k-dolby-atmos-perinthalmanna-rd-pandikkad-CD4976",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:35.001Z",
          lastUpdatedAt: "2026-12-06T12:28:35.001Z"
        },
        {
          id: "dist-show-2316",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "APPOOS 4K ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 109,
          bookingUrl: "https://www.district.in/movies/illam-cinemas-4k-dolby-atmos-perinthalmanna-rd-pandikkad-CD4976",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:35.001Z",
          lastUpdatedAt: "2026-12-06T12:28:35.001Z"
        }
      ]
    },
    {
      id: "dist-thr-13772",
      name: "Kairali Cinemas 4K Dolby Atmos, Calicut Road, Manjeri",
      slug: "kairali-cinemas-4k-dolby-atmos-calicut-road-manjeri",
      address: "Kozhikode Road, Manjeri, Kerala, 676121, India",
      pin: "676121",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "kondotty",
      sourceHubs: [
        "kondotty",
        "kottakkal",
        "malappuram",
        "manjeri",
        "melattur",
        "mukkam",
        "pandikkad",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/kairali-cinemas-4k-dolby-atmos-calicut-road-manjeri-CD13772",
      cityName: "Manjeri",
      lat: 11.1203904,
      lng: 76.1139639,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim way/437247201 (amenity=cinema); Google Maps cross-check (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "LUXUS",
        "XTREME"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08"
      ],
      lastSeen: "2026-12-06T12:28:19.755Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2277",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "XTREME",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 13e3,
          lowestPrice: 130,
          currency: "INR",
          availableSeats: 157,
          bookingUrl: "https://www.district.in/movies/kairali-cinemas-4k-dolby-atmos-calicut-road-manjeri-CD13772",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:19.755Z",
          lastUpdatedAt: "2026-12-06T12:28:19.755Z"
        },
        {
          id: "dist-show-2278",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "LUXUS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 13e3,
          lowestPrice: 130,
          currency: "INR",
          availableSeats: 251,
          bookingUrl: "https://www.district.in/movies/kairali-cinemas-4k-dolby-atmos-calicut-road-manjeri-CD13772",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:19.755Z",
          lastUpdatedAt: "2026-12-06T12:28:19.755Z"
        }
      ]
    },
    {
      id: "dist-thr-25008",
      name: "Kalpaka Theatre, Kondotty",
      slug: "kalpaka-theatre-kondotty",
      address: "Kalpaka Theatre, Kondotty, Kerala 673638, India",
      pin: "673638",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "kondotty",
      sourceHubs: [
        "kondotty",
        "kottakkal",
        "kozhikode",
        "kunnamangalam",
        "malappuram",
        "manjeri",
        "mukkam",
        "pandikkad",
        "tirur"
      ],
      sourceUrl: "https://www.district.in/movies/kalpaka-theatre-kondotty-CD25008",
      cityName: "Kondotty",
      lat: 11.147572,
      lng: 75.965804,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 1,
      screens: [
        "KALPAKA"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:28:15.439Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2266",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "KALPAKA",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 399,
          bookingUrl: "https://www.district.in/movies/kalpaka-theatre-kondotty-CD25008",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:15.439Z",
          lastUpdatedAt: "2026-12-06T12:28:15.439Z"
        }
      ]
    },
    {
      id: "dist-thr-27908",
      name: "Leena Theatre 4K 3D Dolby Atmos, Post Office Road, Kottakkal",
      slug: "leena-theatre-4k-3d-dolby-atmos-post-office-road-kottakkal",
      address: "Kottakkal Arya Vydya Sala Road, Kottakkal, Kerala, 676503, India",
      pin: "676503",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "edappal",
      sourceHubs: [
        "edappal",
        "kondotty",
        "kottakkal",
        "malappuram",
        "manjeri",
        "melattur",
        "pandikkad",
        "pattambi",
        "ponnani",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/leena-theatre-4k-3d-dolby-atmos-post-office-road-kottakkal-CD27908",
      cityName: "Kottakkal",
      lat: 11.0003618,
      lng: 76.0081541,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim way/804326819 (amenity=cinema); Google Maps cross-check (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "SCREEN 1",
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09"
      ],
      lastSeen: "2026-12-06T12:27:54.941Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2213",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T18:25:00+05:30",
          date: "2026-12-06",
          time: "18:25",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 2",
          status: "stale",
          listingStatus: "stale",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 8,
          bookingUrl: "https://www.district.in/movies/leena-theatre-4k-3d-dolby-atmos-post-office-road-kottakkal-CD27908",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:20:58.696Z",
          lastUpdatedAt: "2026-12-06T12:20:58.696Z"
        },
        {
          id: "dist-show-2211",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 18,
          bookingUrl: "https://www.district.in/movies/leena-theatre-4k-3d-dolby-atmos-post-office-road-kottakkal-CD27908",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:54.941Z",
          lastUpdatedAt: "2026-12-06T12:27:54.941Z"
        },
        {
          id: "dist-show-2212",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 49,
          bookingUrl: "https://www.district.in/movies/leena-theatre-4k-3d-dolby-atmos-post-office-road-kottakkal-CD27908",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:54.941Z",
          lastUpdatedAt: "2026-12-06T12:27:54.941Z"
        }
      ]
    },
    {
      id: "dist-thr-1092638",
      name: "Magic Frames Anoograha Cinemas, Tirur",
      slug: "magic-frames-anoograha-cinemas-tirur",
      address: "Tirur, Malappuram, Kerala 676104, India",
      pin: "676104",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "edappal",
      sourceHubs: [
        "edappal",
        "kondotty",
        "kottakkal",
        "malappuram",
        "ponnani",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/magic-frames-anoograha-cinemas-tirur-CD1092638",
      cityName: "Tirur",
      lat: 10.9095886,
      lng: 75.9225039,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim way/958340954 (amenity=theatre, ANUGRAHA THEATER); Google Maps cross-check: Anugraha Cinemas, Tirur (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 1,
      screens: [
        "SCREEN 1"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09"
      ],
      lastSeen: "2026-12-06T12:27:49.506Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2200",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 317,
          bookingUrl: "https://www.district.in/movies/magic-frames-anoograha-cinemas-tirur-CD1092638",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:49.506Z",
          lastUpdatedAt: "2026-12-06T12:27:49.506Z"
        }
      ]
    },
    {
      id: "dist-thr-1102371",
      name: "Magic Frames Cinemas, Malappuram",
      slug: "magic-frames-cinemas-malappuram",
      address: "Magic Frames Cinemas, Edakkara, Malappuram, Kerala 679331, India",
      pin: "679331",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "sitemap-cinema-detail",
      sourceHubs: [
        "sitemap-cinema-detail"
      ],
      sourceUrl: "https://www.district.in/movies/magic-frames-cinemas-malappuram-CD1102371",
      cityName: "Malappuram",
      lat: 11.353236,
      lng: 76.310755,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: null,
      screens: [],
      sessionDates: [],
      lastSeen: "2026-12-06T12:29:21.334Z",
      formats: [],
      shows: []
    },
    {
      id: "dist-thr-1092639",
      name: "Magic Frames Khayaam 4K Dolby Atmos 3D, Tirur",
      slug: "magic-frames-khayaam-4k-dolby-atmos-3d-tirur",
      address: "Tirur, Malappuram, Kerala 676101, India",
      pin: "676101",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "edappal",
      sourceHubs: [
        "edappal",
        "kondotty",
        "kottakkal",
        "malappuram",
        "ponnani",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/magic-frames-khayaam-4k-dolby-atmos-3d-tirur-CD1092639",
      cityName: "Malappuram",
      lat: 10.9089618,
      lng: 75.9191617,
      mapLocationVerified: true,
      locationSource: "Google Maps place listing: Magic Frames Khayaam, Tirur (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 1,
      screens: [
        "SCREEN 1"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09"
      ],
      lastSeen: "2026-12-06T12:27:48.110Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2198",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 83,
          bookingUrl: "https://www.district.in/movies/magic-frames-khayaam-4k-dolby-atmos-3d-tirur-CD1092639",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:48.110Z",
          lastUpdatedAt: "2026-12-06T12:27:48.110Z"
        },
        {
          id: "dist-show-2199",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 302,
          bookingUrl: "https://www.district.in/movies/magic-frames-khayaam-4k-dolby-atmos-3d-tirur-CD1092639",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:48.110Z",
          lastUpdatedAt: "2026-12-06T12:27:48.110Z"
        }
      ]
    },
    {
      id: "dist-thr-1056846",
      name: "Mallika Plex Chithralaya, Angadipuram, Perinthalmanna",
      slug: "mallika-plex-chithralaya-angadipuram-perinthalmanna",
      address: "Calicut Road, Angadipuram, Kerala 679321, India",
      pin: "679321",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "kottakkal",
      sourceHubs: [
        "kottakkal",
        "malappuram",
        "manjeri",
        "mannarkkad",
        "melattur",
        "ottapalam",
        "pandikkad",
        "pattambi",
        "perinthalmanna",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/mallika-plex-chithralaya-angadipuram-perinthalmanna-CD1056846",
      cityName: "Perinthalmanna",
      lat: 10.976499,
      lng: 76.200377,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "TELA 1",
        "TELA 2"
      ],
      sessionDates: [
        "2026-12-06"
      ],
      lastSeen: "2026-12-06T12:28:37.659Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2324",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "TELA 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 128,
          bookingUrl: "https://www.district.in/movies/mallika-plex-chithralaya-angadipuram-perinthalmanna-CD1056846",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:37.659Z",
          lastUpdatedAt: "2026-12-06T12:28:37.659Z"
        },
        {
          id: "dist-show-2326",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T19:15:00+05:30",
          date: "2026-12-06",
          time: "19:15",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "TELA 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 163,
          bookingUrl: "https://www.district.in/movies/mallika-plex-chithralaya-angadipuram-perinthalmanna-CD1056846",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:37.659Z",
          lastUpdatedAt: "2026-12-06T12:28:37.659Z"
        },
        {
          id: "dist-show-2325",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "TELA 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 193,
          bookingUrl: "https://www.district.in/movies/mallika-plex-chithralaya-angadipuram-perinthalmanna-CD1056846",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:37.659Z",
          lastUpdatedAt: "2026-12-06T12:28:37.659Z"
        },
        {
          id: "dist-show-2327",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T22:15:00+05:30",
          date: "2026-12-06",
          time: "22:15",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "TELA 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 173,
          bookingUrl: "https://www.district.in/movies/mallika-plex-chithralaya-angadipuram-perinthalmanna-CD1056846",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:37.659Z",
          lastUpdatedAt: "2026-12-06T12:28:37.659Z"
        }
      ]
    },
    {
      id: "dist-thr-1056839",
      name: "Mallika Plex Rachana Naveen, Kodur, Malappuram",
      slug: "mallika-plex-rachana-naveen-kodur-malappuram",
      address: "Nooradi, Kodur, Malappuram, Kerala 676505, India",
      pin: "676505",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "edappal",
      sourceHubs: [
        "edappal",
        "kondotty",
        "kottakkal",
        "malappuram",
        "manjeri",
        "melattur",
        "pandikkad",
        "pattambi",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/mallika-plex-rachana-naveen-kodur-malappuram-CD1056839",
      cityName: "Malappuram",
      lat: 11.038143,
      lng: 76.070177,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "SCREEN 1",
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08"
      ],
      lastSeen: "2026-12-06T12:27:56.602Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2215",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:15:00+05:30",
          date: "2026-12-06",
          time: "19:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 33,
          bookingUrl: "https://www.district.in/movies/mallika-plex-rachana-naveen-kodur-malappuram-CD1056839",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:56.602Z",
          lastUpdatedAt: "2026-12-06T12:27:56.602Z"
        },
        {
          id: "dist-show-2214",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 123,
          bookingUrl: "https://www.district.in/movies/mallika-plex-rachana-naveen-kodur-malappuram-CD1056839",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:56.602Z",
          lastUpdatedAt: "2026-12-06T12:27:56.602Z"
        },
        {
          id: "dist-show-2216",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 91,
          bookingUrl: "https://www.district.in/movies/mallika-plex-rachana-naveen-kodur-malappuram-CD1056839",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:56.602Z",
          lastUpdatedAt: "2026-12-06T12:27:56.602Z"
        },
        {
          id: "dist-show-2217",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 60,
          bookingUrl: "https://www.district.in/movies/mallika-plex-rachana-naveen-kodur-malappuram-CD1056839",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:56.602Z",
          lastUpdatedAt: "2026-12-06T12:27:56.602Z"
        }
      ]
    },
    {
      id: "dist-thr-1101222",
      name: "Naxa Popular Film City 4K 3D Dolby Atmos, Perinthalmanna Road, Valanchery",
      slug: "naxa-popular-film-city-4k-3d-dolby-atmos-perinthalmanna-road-valanchery",
      address: "Perinthalmanna Road, Valanchery, Malappuram Dist, Kerala 676552, India",
      pin: "676552",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "edappal",
      sourceHubs: [
        "edappal",
        "kottakkal",
        "kunnamkulam",
        "malappuram",
        "manjeri",
        "melattur",
        "pandikkad",
        "pattambi",
        "ponnani",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/naxa-popular-film-city-4k-3d-dolby-atmos-perinthalmanna-road-valanchery-CD1101222",
      cityName: "Valanchery",
      lat: 10.897335,
      lng: 76.075608,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 4,
      screens: [
        "SCREEN 2",
        "SCREEN 3",
        "SCREEN 4",
        "SCREEN 5 PARADISE"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-17"
      ],
      lastSeen: "2026-12-06T12:27:46.861Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2191",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T18:15:00+05:30",
          date: "2026-12-06",
          time: "18:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 107,
          bookingUrl: "https://www.district.in/movies/naxa-popular-film-city-4k-3d-dolby-atmos-perinthalmanna-road-valanchery-CD1101222",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:46.861Z",
          lastUpdatedAt: "2026-12-06T12:27:46.861Z"
        },
        {
          id: "dist-show-2193",
          movieId: "dist-mov-45",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 174,
          bookingUrl: "https://www.district.in/movies/naxa-popular-film-city-4k-3d-dolby-atmos-perinthalmanna-road-valanchery-CD1101222",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:46.861Z",
          lastUpdatedAt: "2026-12-06T12:27:46.861Z"
        },
        {
          id: "dist-show-2196",
          movieId: "dist-mov-52",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 143,
          bookingUrl: "https://www.district.in/movies/naxa-popular-film-city-4k-3d-dolby-atmos-perinthalmanna-road-valanchery-CD1101222",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:46.861Z",
          lastUpdatedAt: "2026-12-06T12:27:46.861Z"
        },
        {
          id: "dist-show-2192",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 121,
          bookingUrl: "https://www.district.in/movies/naxa-popular-film-city-4k-3d-dolby-atmos-perinthalmanna-road-valanchery-CD1101222",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:46.861Z",
          lastUpdatedAt: "2026-12-06T12:27:46.861Z"
        },
        {
          id: "dist-show-2194",
          movieId: "dist-mov-45",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 181,
          bookingUrl: "https://www.district.in/movies/naxa-popular-film-city-4k-3d-dolby-atmos-perinthalmanna-road-valanchery-CD1101222",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:46.861Z",
          lastUpdatedAt: "2026-12-06T12:27:46.861Z"
        },
        {
          id: "dist-show-2197",
          movieId: "dist-mov-52",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 143,
          bookingUrl: "https://www.district.in/movies/naxa-popular-film-city-4k-3d-dolby-atmos-perinthalmanna-road-valanchery-CD1101222",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:46.861Z",
          lastUpdatedAt: "2026-12-06T12:27:46.861Z"
        },
        {
          id: "dist-show-2195",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T21:45:00+05:30",
          date: "2026-12-06",
          time: "21:45",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 5 PARADISE",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 380,
          bookingUrl: "https://www.district.in/movies/naxa-popular-film-city-4k-3d-dolby-atmos-perinthalmanna-road-valanchery-CD1101222",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:46.861Z",
          lastUpdatedAt: "2026-12-06T12:27:46.861Z"
        }
      ]
    },
    {
      id: "dist-thr-6121",
      name: "Padmam Theatre A/C 2K, Down Hill, Malappuram",
      slug: "padmam-theatre-a-c-2k-down-hill-malappuram",
      address: "Cherattu Kuzhy Rd, Down Hill, Malappuram, Kerala 676505, India",
      pin: "676505",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "kondotty",
      sourceHubs: [
        "kondotty",
        "kottakkal",
        "malappuram",
        "manjeri",
        "melattur",
        "pandikkad",
        "pattambi",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/padmam-theatre-a-c-2k-down-hill-malappuram-CD6121",
      cityName: "Malappuram",
      lat: 11.0475,
      lng: 76.075203,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 1,
      screens: [
        "SCREEN 1"
      ],
      sessionDates: [
        "2026-12-06"
      ],
      lastSeen: "2026-12-06T12:28:23.940Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2285",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T19:15:00+05:30",
          date: "2026-12-06",
          time: "19:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 147,
          bookingUrl: "https://www.district.in/movies/padmam-theatre-a-c-2k-down-hill-malappuram-CD6121",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:23.940Z",
          lastUpdatedAt: "2026-12-06T12:28:23.940Z"
        },
        {
          id: "dist-show-2286",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 202,
          bookingUrl: "https://www.district.in/movies/padmam-theatre-a-c-2k-down-hill-malappuram-CD6121",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:23.940Z",
          lastUpdatedAt: "2026-12-06T12:28:23.940Z"
        }
      ]
    },
    {
      id: "dist-thr-24246",
      name: "Sangeeth 4K Laser & Lumiere Dolby Atmos, Vyapara Bhavan Road, Kottakkal",
      slug: "sangeeth-4k-laser-lumiere-dolby-atmos-vyapara-bhavan-road-kottakkal",
      address: "Vyapara Bhavan Rd, Kottakkal, Kerala 676503, India",
      pin: "676503",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "edappal",
      sourceHubs: [
        "edappal",
        "kondotty",
        "kottakkal",
        "malappuram",
        "manjeri",
        "melattur",
        "pandikkad",
        "pattambi",
        "ponnani",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/sangeeth-4k-laser-lumiere-dolby-atmos-vyapara-bhavan-road-kottakkal-CD24246",
      cityName: "Kottakkal",
      lat: 10.998315,
      lng: 76.002884,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "LUMIERE",
        "SANGEETH"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:27:53.368Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2207",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "LUMIERE",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 115,
          bookingUrl: "https://www.district.in/movies/sangeeth-4k-laser-lumiere-dolby-atmos-vyapara-bhavan-road-kottakkal-CD24246",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:53.368Z",
          lastUpdatedAt: "2026-12-06T12:27:53.368Z"
        },
        {
          id: "dist-show-2209",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SANGEETH",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 291,
          bookingUrl: "https://www.district.in/movies/sangeeth-4k-laser-lumiere-dolby-atmos-vyapara-bhavan-road-kottakkal-CD24246",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:53.368Z",
          lastUpdatedAt: "2026-12-06T12:27:53.368Z"
        },
        {
          id: "dist-show-2208",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T22:15:00+05:30",
          date: "2026-12-06",
          time: "22:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "LUMIERE",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 212,
          bookingUrl: "https://www.district.in/movies/sangeeth-4k-laser-lumiere-dolby-atmos-vyapara-bhavan-road-kottakkal-CD24246",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:53.368Z",
          lastUpdatedAt: "2026-12-06T12:27:53.368Z"
        },
        {
          id: "dist-show-2210",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T22:15:00+05:30",
          date: "2026-12-06",
          time: "22:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SANGEETH",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 440,
          bookingUrl: "https://www.district.in/movies/sangeeth-4k-laser-lumiere-dolby-atmos-vyapara-bhavan-road-kottakkal-CD24246",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:53.368Z",
          lastUpdatedAt: "2026-12-06T12:27:53.368Z"
        }
      ]
    },
    {
      id: "dist-thr-1966",
      name: "Sarada Movies, Malappuram, Edappal",
      slug: "sarada-movies-malappuram-edappal",
      address: "Calicut Road, Malappuram, Edapal, Kerala 679576, India",
      pin: "679576",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "choondal",
      sourceHubs: [
        "choondal",
        "edappal",
        "guruvayur",
        "kottakkal",
        "kunnamkulam",
        "pattambi",
        "ponnani",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/sarada-movies-malappuram-edappal-CD1966",
      cityName: "Edappal",
      lat: 10.789512,
      lng: 76.007766,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 2,
      screens: [
        "SCREEN 01",
        "SCREEN 02"
      ],
      sessionDates: [
        "2026-12-06"
      ],
      lastSeen: "2026-12-06T12:27:39.809Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2173",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 01",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12500,
          lowestPrice: 125,
          currency: "INR",
          availableSeats: 317,
          bookingUrl: "https://www.district.in/movies/sarada-movies-malappuram-edappal-CD1966",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:39.809Z",
          lastUpdatedAt: "2026-12-06T12:27:39.809Z"
        },
        {
          id: "dist-show-2172",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 02",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12500,
          lowestPrice: 125,
          currency: "INR",
          availableSeats: 254,
          bookingUrl: "https://www.district.in/movies/sarada-movies-malappuram-edappal-CD1966",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:39.809Z",
          lastUpdatedAt: "2026-12-06T12:27:39.809Z"
        }
      ]
    },
    {
      id: "dist-thr-1010571",
      name: "Sreedevi Cine Palace 4K RGB Laser Dolby Atmos, Karuvambram, Manjeri",
      slug: "sreedevi-cine-palace-4k-rgb-laser-dolby-atmos-karuvambram-manjeri",
      address: "Nelliparambu Road, Karuvambram, Manjeri, Malappuram, Kerala 676123, India",
      pin: "676123",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "kondotty",
      sourceHubs: [
        "kondotty",
        "kottakkal",
        "malappuram",
        "manjeri",
        "melattur",
        "mukkam",
        "pandikkad",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/sreedevi-cine-palace-4k-rgb-laser-dolby-atmos-karuvambram-manjeri-CD1010571",
      cityName: "Manjeri",
      lat: 11.1303331,
      lng: 76.1149998,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim way/803426678 (amenity=cinema); Google Maps cross-check (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "GOPALAKRISHNA",
        "SREEDEVI"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:28:22.478Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2281",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SREEDEVI",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 12,
          bookingUrl: "https://www.district.in/movies/sreedevi-cine-palace-4k-rgb-laser-dolby-atmos-karuvambram-manjeri-CD1010571",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:22.478Z",
          lastUpdatedAt: "2026-12-06T12:28:22.478Z"
        },
        {
          id: "dist-show-2282",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SREEDEVI",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 61,
          bookingUrl: "https://www.district.in/movies/sreedevi-cine-palace-4k-rgb-laser-dolby-atmos-karuvambram-manjeri-CD1010571",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:22.478Z",
          lastUpdatedAt: "2026-12-06T12:28:22.478Z"
        },
        {
          id: "dist-show-2284",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "GOPALAKRISHNA",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 114,
          bookingUrl: "https://www.district.in/movies/sreedevi-cine-palace-4k-rgb-laser-dolby-atmos-karuvambram-manjeri-CD1010571",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:22.478Z",
          lastUpdatedAt: "2026-12-06T12:28:22.478Z"
        },
        {
          id: "dist-show-2283",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:59:00+05:30",
          date: "2026-12-06",
          time: "23:59",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SREEDEVI",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 170,
          bookingUrl: "https://www.district.in/movies/sreedevi-cine-palace-4k-rgb-laser-dolby-atmos-karuvambram-manjeri-CD1010571",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:22.478Z",
          lastUpdatedAt: "2026-12-06T12:28:22.478Z"
        }
      ]
    },
    {
      id: "dist-thr-1102075",
      name: "The Dreamvue Cinemas, Novvo Mall, Tanur",
      slug: "the-dreamvue-cinemas-novvo-mall-tanur",
      address: "The Novvo Mall, Railway Station Road, Tanur, Malappuram, Kerala 676302, India",
      pin: "676302",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "edappal",
      sourceHubs: [
        "edappal",
        "kondotty",
        "kottakkal",
        "malappuram",
        "ponnani",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/the-dreamvue-cinemas-novvo-mall-tanur-CD1102075",
      cityName: "Tanur",
      lat: 10.978027,
      lng: 75.880015,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 1,
      screens: [
        "SCREEN 1"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08"
      ],
      lastSeen: "2026-12-06T12:27:52.051Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2205",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 135,
          bookingUrl: "https://www.district.in/movies/the-dreamvue-cinemas-novvo-mall-tanur-CD1102075",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:52.051Z",
          lastUpdatedAt: "2026-12-06T12:27:52.051Z"
        },
        {
          id: "dist-show-2206",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 49,
          bookingUrl: "https://www.district.in/movies/the-dreamvue-cinemas-novvo-mall-tanur-CD1102075",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:52.051Z",
          lastUpdatedAt: "2026-12-06T12:27:52.051Z"
        }
      ]
    },
    {
      id: "dist-thr-4124",
      name: "Vismaya Cinemas 4K Dolby Atmos, LIC Road, Perinthalmanna",
      slug: "vismaya-cinemas-4k-dolby-atmos-lic-road-perinthalmanna",
      address: "NH966, Perinthalmanna, Kerala, 679322, India",
      pin: "679322",
      district: "Malappuram",
      districtSlug: "malappuram",
      districtConfidence: "address",
      sourceHub: "kottakkal",
      sourceHubs: [
        "kottakkal",
        "malappuram",
        "manjeri",
        "mannarkkad",
        "melattur",
        "ottapalam",
        "pandikkad",
        "pattambi",
        "perinthalmanna",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/vismaya-cinemas-4k-dolby-atmos-lic-road-perinthalmanna-CD4124",
      cityName: "Perinthalmanna",
      lat: 10.9782365,
      lng: 76.2173173,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim way/404452455 (amenity=cinema); Google Maps cross-check (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 4,
      screens: [
        "SCREEN 1",
        "SCREEN 2",
        "SCREEN 3",
        "SCREEN 4"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:28:39.144Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2335",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T18:10:00+05:30",
          date: "2026-12-06",
          time: "18:10",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 4",
          status: "stale",
          listingStatus: "stale",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 18,
          bookingUrl: "https://www.district.in/movies/vismaya-cinemas-4k-dolby-atmos-lic-road-perinthalmanna-CD4124",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:21:43.608Z",
          lastUpdatedAt: "2026-12-06T12:21:43.608Z"
        },
        {
          id: "dist-show-2328",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T18:45:00+05:30",
          date: "2026-12-06",
          time: "18:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 13,
          bookingUrl: "https://www.district.in/movies/vismaya-cinemas-4k-dolby-atmos-lic-road-perinthalmanna-CD4124",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:39.144Z",
          lastUpdatedAt: "2026-12-06T12:28:39.144Z"
        },
        {
          id: "dist-show-2332",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:45:00+05:30",
          date: "2026-12-06",
          time: "18:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "sold_out",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 0,
          bookingUrl: "https://www.district.in/movies/vismaya-cinemas-4k-dolby-atmos-lic-road-perinthalmanna-CD4124",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:39.144Z",
          lastUpdatedAt: "2026-12-06T12:28:39.144Z"
        },
        {
          id: "dist-show-2331",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T18:50:00+05:30",
          date: "2026-12-06",
          time: "18:50",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 58,
          bookingUrl: "https://www.district.in/movies/vismaya-cinemas-4k-dolby-atmos-lic-road-perinthalmanna-CD4124",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:39.144Z",
          lastUpdatedAt: "2026-12-06T12:28:39.144Z"
        },
        {
          id: "dist-show-2329",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 97,
          bookingUrl: "https://www.district.in/movies/vismaya-cinemas-4k-dolby-atmos-lic-road-perinthalmanna-CD4124",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:39.144Z",
          lastUpdatedAt: "2026-12-06T12:28:39.144Z"
        },
        {
          id: "dist-show-2330",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 80,
          bookingUrl: "https://www.district.in/movies/vismaya-cinemas-4k-dolby-atmos-lic-road-perinthalmanna-CD4124",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:39.144Z",
          lastUpdatedAt: "2026-12-06T12:28:39.144Z"
        },
        {
          id: "dist-show-2333",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 10,
          bookingUrl: "https://www.district.in/movies/vismaya-cinemas-4k-dolby-atmos-lic-road-perinthalmanna-CD4124",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:39.144Z",
          lastUpdatedAt: "2026-12-06T12:28:39.144Z"
        },
        {
          id: "dist-show-2334",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:05:00+05:30",
          date: "2026-12-06",
          time: "22:05",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 19,
          bookingUrl: "https://www.district.in/movies/vismaya-cinemas-4k-dolby-atmos-lic-road-perinthalmanna-CD4124",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:39.144Z",
          lastUpdatedAt: "2026-12-06T12:28:39.144Z"
        }
      ]
    },
    {
      id: "dist-thr-24880",
      name: "Aiswarya Movies 4K Laser Atmos Prism 3D, Ponnani",
      slug: "aiswarya-movies-4k-laser-atmos-prism-3d-ponnani",
      address: "Aiswarya Movies, Ponnani, Palakkad - Ponnani Rd, Biyyam, Kerala 679586, India",
      pin: "679586",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "choondal",
      sourceHubs: [
        "choondal",
        "edappal",
        "guruvayur",
        "kottakkal",
        "kunnamkulam",
        "pattambi",
        "ponnani",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/aiswarya-movies-4k-laser-atmos-prism-3d-ponnani-CD24880",
      cityName: "Ponnani",
      lat: 10.789031,
      lng: 75.962331,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 2,
      screens: [
        "SCREEN 1",
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-17"
      ],
      lastSeen: "2026-12-06T12:27:42.441Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2181",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T18:15:00+05:30",
          date: "2026-12-06",
          time: "18:15",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 144,
          bookingUrl: "https://www.district.in/movies/aiswarya-movies-4k-laser-atmos-prism-3d-ponnani-CD24880",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:42.441Z",
          lastUpdatedAt: "2026-12-06T12:27:42.441Z"
        },
        {
          id: "dist-show-2179",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 238,
          bookingUrl: "https://www.district.in/movies/aiswarya-movies-4k-laser-atmos-prism-3d-ponnani-CD24880",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:42.441Z",
          lastUpdatedAt: "2026-12-06T12:27:42.441Z"
        },
        {
          id: "dist-show-2178",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 153,
          bookingUrl: "https://www.district.in/movies/aiswarya-movies-4k-laser-atmos-prism-3d-ponnani-CD24880",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:42.441Z",
          lastUpdatedAt: "2026-12-06T12:27:42.441Z"
        },
        {
          id: "dist-show-2180",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 250,
          bookingUrl: "https://www.district.in/movies/aiswarya-movies-4k-laser-atmos-prism-3d-ponnani-CD24880",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:42.441Z",
          lastUpdatedAt: "2026-12-06T12:27:42.441Z"
        }
      ]
    },
    {
      id: "dist-thr-27373",
      name: "City Cinema 2K A/C, Anaikatti",
      slug: "city-cinema-2k-a-c-anaikatti",
      address: "Anaikatti, Anaikatti, Kerala 678581, India",
      pin: "678581",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "pin",
      sourceHub: "anaikatti",
      sourceHubs: [
        "anaikatti"
      ],
      sourceUrl: "https://www.district.in/movies/city-cinema-2k-a-c-anaikatti-CD27373",
      cityName: "Anaikatti",
      lat: 11.121001,
      lng: 76.741128,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 1,
      screens: [
        "SCREEN 1"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:20:03.442Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2045",
          movieId: "dist-mov-46",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "stale",
          listingStatus: "stale",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 227,
          bookingUrl: "https://www.district.in/movies/city-cinema-2k-a-c-anaikatti-CD27373",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:20:03.442Z",
          lastUpdatedAt: "2026-12-06T12:20:03.442Z"
        },
        {
          id: "dist-show-2046",
          movieId: "dist-mov-46",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "stale",
          listingStatus: "stale",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 227,
          bookingUrl: "https://www.district.in/movies/city-cinema-2k-a-c-anaikatti-CD27373",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:20:03.442Z",
          lastUpdatedAt: "2026-12-06T12:20:03.442Z"
        }
      ]
    },
    {
      id: "dist-thr-2222",
      name: "Cowmalya Theatre, Kozhinjampara",
      slug: "cowmalya-theatre-kozhinjampara",
      address: "Off Palakkad - Pollachi Road, Kozhinjampara, Kerala 678555, India",
      pin: "678555",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "kollengode",
      sourceHubs: [
        "kollengode",
        "kozhinjampara",
        "palakkad"
      ],
      sourceUrl: "https://www.district.in/movies/cowmalya-theatre-kozhinjampara-CD2222",
      cityName: "Kozhinjampara",
      lat: 10.736836,
      lng: 76.832706,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 2,
      screens: [
        "SCREEN 1 4K",
        "SCREEN 2 2K LASER DOLBY"
      ],
      sessionDates: [
        "2026-12-06"
      ],
      lastSeen: "2026-12-06T12:28:14.112Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2264",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2 2K LASER DOLBY",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 202,
          bookingUrl: "https://www.district.in/movies/cowmalya-theatre-kozhinjampara-CD2222",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:14.112Z",
          lastUpdatedAt: "2026-12-06T12:28:14.112Z"
        },
        {
          id: "dist-show-2265",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1 4K",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 460,
          bookingUrl: "https://www.district.in/movies/cowmalya-theatre-kozhinjampara-CD2222",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:14.112Z",
          lastUpdatedAt: "2026-12-06T12:28:14.112Z"
        }
      ]
    },
    {
      id: "dist-thr-1102477",
      name: "DreamBig KAM Movies, Vadakkencherry",
      slug: "dreambig-kam-movies-vadakkencherry",
      address: "2nd Floor, KAM Plaza, Main Road, Vadakkencherry, Kerala 678683, India",
      pin: "678683",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "amballur",
      sourceHubs: [
        "amballur",
        "kollengode",
        "ottapalam",
        "palakkad",
        "thrissur",
        "vadakkencherry"
      ],
      sourceUrl: "https://www.district.in/movies/dreambig-kam-movies-vadakkencherry-CD1102477",
      cityName: "Vadakkencherry",
      lat: 10.5897816,
      lng: 76.4814715,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim way/485461852 (amenity=cinema, KAM Movie); Google Maps cross-check: Dreambig K A M Movies (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 1,
      screens: [
        "SCREEN 1"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09"
      ],
      lastSeen: "2026-12-06T12:27:08.052Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2044",
          movieId: "dist-mov-45",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12e3,
          lowestPrice: 120,
          currency: "INR",
          availableSeats: 419,
          bookingUrl: "https://www.district.in/movies/dreambig-kam-movies-vadakkencherry-CD1102477",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:08.052Z",
          lastUpdatedAt: "2026-12-06T12:27:08.052Z"
        }
      ]
    },
    {
      id: "dist-thr-1009117",
      name: "Dreamax Cinemas 2K 7. 1 Surround, Mayannur, Ottapalam",
      slug: "dreamax-cinemas-2k-7-1-surround-mayannur-ottapalam",
      address: "Dreamax Cinemas, Chelakkara, Mayannur-Ottapalam Rd, Mayannur, Kerala, 679106, India",
      pin: "679106",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "sitemap-cinema-detail",
      sourceHubs: [
        "sitemap-cinema-detail"
      ],
      sourceUrl: "https://www.district.in/movies/dreamax-cinemas-2k-7-1-surround-mayannur-ottapalam-CD1009117",
      cityName: "Ottapalam",
      lat: 10.741509,
      lng: 76.38961,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: null,
      screens: [],
      sessionDates: [],
      lastSeen: "2026-12-06T12:29:08.386Z",
      formats: [],
      shows: []
    },
    {
      id: "dist-thr-1102478",
      name: "Dreambig Cinemas Mayukh, Vadakkencherry",
      slug: "dreambig-cinemas-mayukh-vadakkencherry",
      address: "Vadakkencherry Main Road, Near Sree Krishna Temple, Vadakkencherry, Kerala 678683, India",
      pin: "678683",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "amballur",
      sourceHubs: [
        "amballur",
        "kollengode",
        "ottapalam",
        "palakkad",
        "thrissur",
        "vadakkencherry"
      ],
      sourceUrl: "https://www.district.in/movies/dreambig-cinemas-mayukh-vadakkencherry-CD1102478",
      cityName: "Vadakkencherry",
      lat: 10.589939,
      lng: 76.476658,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 1,
      screens: [
        "SCREEN 1"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08"
      ],
      lastSeen: "2026-12-06T12:27:06.496Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2042",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12e3,
          lowestPrice: 120,
          currency: "INR",
          availableSeats: 267,
          bookingUrl: "https://www.district.in/movies/dreambig-cinemas-mayukh-vadakkencherry-CD1102478",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:06.496Z",
          lastUpdatedAt: "2026-12-06T12:27:06.496Z"
        },
        {
          id: "dist-show-2043",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12e3,
          lowestPrice: 120,
          currency: "INR",
          availableSeats: 307,
          bookingUrl: "https://www.district.in/movies/dreambig-cinemas-mayukh-vadakkencherry-CD1102478",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:06.496Z",
          lastUpdatedAt: "2026-12-06T12:27:06.496Z"
        }
      ]
    },
    {
      id: "dist-thr-1102476",
      name: "Dreambig Thankam Cinemas, Vadakkencherry",
      slug: "dreambig-thankam-cinemas-vadakkencherry",
      address: "Vadakkencherry Road, Next to Q7 Bakery, Vadakkencherry, Kerala 678683, India",
      pin: "678683",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "amballur",
      sourceHubs: [
        "amballur",
        "kollengode",
        "ottapalam",
        "palakkad",
        "thrissur",
        "vadakkencherry"
      ],
      sourceUrl: "https://www.district.in/movies/dreambig-thankam-cinemas-vadakkencherry-CD1102476",
      cityName: "Vadakkencherry",
      lat: 10.590343,
      lng: 76.47639,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 1,
      screens: [
        "SCREEN 1"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09"
      ],
      lastSeen: "2026-12-06T12:27:05.055Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2041",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12900,
          lowestPrice: 129,
          currency: "INR",
          availableSeats: 223,
          bookingUrl: "https://www.district.in/movies/dreambig-thankam-cinemas-vadakkencherry-CD1102476",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:05.055Z",
          lastUpdatedAt: "2026-12-06T12:27:05.055Z"
        }
      ]
    },
    {
      id: "dist-thr-1102285",
      name: "Gowry Movie House, Kollengode",
      slug: "gowry-movie-house-kollengode",
      address: "Pudunagaram\xA0Kollengode\xA0Road, Ootra,\xA0Kollengode,\xA0Kerala 678506, India",
      pin: "678506",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "kollengode",
      sourceHubs: [
        "kollengode",
        "kozhinjampara",
        "palakkad",
        "vadakkencherry"
      ],
      sourceUrl: "https://www.district.in/movies/gowry-movie-house-kollengode-CD1102285",
      cityName: "Kollengode",
      lat: 10.619336,
      lng: 76.696289,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 2,
      screens: [
        "SCREEN 1",
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06"
      ],
      lastSeen: "2026-12-06T12:28:08.924Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2254",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12e3,
          lowestPrice: 120,
          currency: "INR",
          availableSeats: 129,
          bookingUrl: "https://www.district.in/movies/gowry-movie-house-kollengode-CD1102285",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:08.924Z",
          lastUpdatedAt: "2026-12-06T12:28:08.924Z"
        },
        {
          id: "dist-show-2255",
          movieId: "dist-mov-46",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12e3,
          lowestPrice: 120,
          currency: "INR",
          availableSeats: 201,
          bookingUrl: "https://www.district.in/movies/gowry-movie-house-kollengode-CD1102285",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:08.924Z",
          lastUpdatedAt: "2026-12-06T12:28:08.924Z"
        }
      ]
    },
    {
      id: "dist-thr-51501",
      name: "Jayabharath Theatre, Karayankadu, Vadakkencherry",
      slug: "jayabharath-theatre-karayankadu-vadakkencherry",
      address: "Vadakkanchery - Padur Road, Karayankadu, Vadakkencherry, Kerala 673641, India",
      pin: "673641",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "kollengode",
      sourceHubs: [
        "kollengode",
        "ottapalam",
        "palakkad",
        "thrissur",
        "vadakkencherry"
      ],
      sourceUrl: "https://www.district.in/movies/jayabharath-theatre-karayankadu-vadakkencherry-CD51501",
      cityName: "Vadakkencherry",
      lat: 10.59769,
      lng: 76.48135,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 3,
      screens: [
        "JAYABHARATH MOVIE",
        "SCREEN 1",
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-17"
      ],
      lastSeen: "2026-12-06T12:28:11.573Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2258",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12e3,
          lowestPrice: 120,
          currency: "INR",
          availableSeats: 165,
          bookingUrl: "https://www.district.in/movies/jayabharath-theatre-karayankadu-vadakkencherry-CD51501",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:11.573Z",
          lastUpdatedAt: "2026-12-06T12:28:11.573Z"
        },
        {
          id: "dist-show-2256",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12e3,
          lowestPrice: 120,
          currency: "INR",
          availableSeats: 277,
          bookingUrl: "https://www.district.in/movies/jayabharath-theatre-karayankadu-vadakkencherry-CD51501",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:11.573Z",
          lastUpdatedAt: "2026-12-06T12:28:11.573Z"
        },
        {
          id: "dist-show-2259",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "JAYABHARATH MOVIE",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 297,
          bookingUrl: "https://www.district.in/movies/jayabharath-theatre-karayankadu-vadakkencherry-CD51501",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:11.573Z",
          lastUpdatedAt: "2026-12-06T12:28:11.573Z"
        },
        {
          id: "dist-show-2257",
          movieId: "dist-mov-46",
          startsAt: "2026-12-06T21:45:00+05:30",
          date: "2026-12-06",
          time: "21:45",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12e3,
          lowestPrice: 120,
          currency: "INR",
          availableSeats: 165,
          bookingUrl: "https://www.district.in/movies/jayabharath-theatre-karayankadu-vadakkencherry-CD51501",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:11.573Z",
          lastUpdatedAt: "2026-12-06T12:28:11.573Z"
        }
      ]
    },
    {
      id: "dist-thr-4175",
      name: "Karthika Movies A/C 4K Dolby Atmos, Pattambi road, Valanchery",
      slug: "karthika-movies-a-c-4k-dolby-atmos-pattambi-road-valanchery",
      address: "Pattambi road, Valanchery, Kerala 676552, India",
      pin: "676552",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "choondal",
      sourceHubs: [
        "choondal",
        "edappal",
        "kottakkal",
        "kunnamkulam",
        "malappuram",
        "manjeri",
        "melattur",
        "pandikkad",
        "pattambi",
        "ponnani",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/karthika-movies-a-c-4k-dolby-atmos-pattambi-road-valanchery-CD4175",
      cityName: "Valanchery",
      lat: 10.88383,
      lng: 76.076588,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 3,
      screens: [
        "KARTHIKA 4K ATMOS",
        "KARTHIKA FILIM CITY 1 4K ATMOS",
        "KARTHIKA FILIM CITY 2 2K 7.1"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:27:43.891Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2184",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:15:00+05:30",
          date: "2026-12-06",
          time: "18:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "KARTHIKA 4K ATMOS",
          status: "sold_out",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 0,
          bookingUrl: "https://www.district.in/movies/karthika-movies-a-c-4k-dolby-atmos-pattambi-road-valanchery-CD4175",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:43.891Z",
          lastUpdatedAt: "2026-12-06T12:27:43.891Z"
        },
        {
          id: "dist-show-2182",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "KARTHIKA FILIM CITY 2 2K 7.1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 202,
          bookingUrl: "https://www.district.in/movies/karthika-movies-a-c-4k-dolby-atmos-pattambi-road-valanchery-CD4175",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:43.891Z",
          lastUpdatedAt: "2026-12-06T12:27:43.891Z"
        },
        {
          id: "dist-show-2183",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "KARTHIKA FILIM CITY 1 4K ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 227,
          bookingUrl: "https://www.district.in/movies/karthika-movies-a-c-4k-dolby-atmos-pattambi-road-valanchery-CD4175",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:43.891Z",
          lastUpdatedAt: "2026-12-06T12:27:43.891Z"
        },
        {
          id: "dist-show-2185",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "KARTHIKA 4K ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 31,
          bookingUrl: "https://www.district.in/movies/karthika-movies-a-c-4k-dolby-atmos-pattambi-road-valanchery-CD4175",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:43.891Z",
          lastUpdatedAt: "2026-12-06T12:27:43.891Z"
        },
        {
          id: "dist-show-2186",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:59:00+05:30",
          date: "2026-12-06",
          time: "23:59",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "KARTHIKA 4K ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 209,
          bookingUrl: "https://www.district.in/movies/karthika-movies-a-c-4k-dolby-atmos-pattambi-road-valanchery-CD4175",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:43.891Z",
          lastUpdatedAt: "2026-12-06T12:27:43.891Z"
        }
      ]
    },
    {
      id: "dist-thr-1039949",
      name: "Milan Cinemas 2K Laser 3D Dolby 7.1, Nayadikunnu, Mannarkkad",
      slug: "milan-cinemas-2k-laser-3d-dolby-7-1-nayadikunnu-mannarkkad",
      address: "Near Nayadikunnu Mini Stadium, Mannarkkad, Palakkad, Kerala 678762, India",
      pin: "678762",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "mannarkkad",
      sourceHubs: [
        "mannarkkad",
        "melattur",
        "ottapalam",
        "pandikkad"
      ],
      sourceUrl: "https://www.district.in/movies/milan-cinemas-2k-laser-3d-dolby-7-1-nayadikunnu-mannarkkad-CD1039949",
      cityName: "Mannarkkad",
      lat: 10.984859,
      lng: 76.457246,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 2,
      screens: [
        "SCREEN 1",
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:28:51.953Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2346",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 204,
          bookingUrl: "https://www.district.in/movies/milan-cinemas-2k-laser-3d-dolby-7-1-nayadikunnu-mannarkkad-CD1039949",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:51.953Z",
          lastUpdatedAt: "2026-12-06T12:28:51.953Z"
        },
        {
          id: "dist-show-2348",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 135,
          bookingUrl: "https://www.district.in/movies/milan-cinemas-2k-laser-3d-dolby-7-1-nayadikunnu-mannarkkad-CD1039949",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:51.953Z",
          lastUpdatedAt: "2026-12-06T12:28:51.953Z"
        },
        {
          id: "dist-show-2349",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 156,
          bookingUrl: "https://www.district.in/movies/milan-cinemas-2k-laser-3d-dolby-7-1-nayadikunnu-mannarkkad-CD1039949",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:51.953Z",
          lastUpdatedAt: "2026-12-06T12:28:51.953Z"
        },
        {
          id: "dist-show-2347",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T21:45:00+05:30",
          date: "2026-12-06",
          time: "21:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 241,
          bookingUrl: "https://www.district.in/movies/milan-cinemas-2k-laser-3d-dolby-7-1-nayadikunnu-mannarkkad-CD1039949",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:51.953Z",
          lastUpdatedAt: "2026-12-06T12:28:51.953Z"
        }
      ]
    },
    {
      id: "dist-thr-1102099",
      name: "Okaz Theatre Barco Auro 11.1 3D, Vadakkumannam, Mannarkkad",
      slug: "okaz-theatre-barco-auro-11-1-3d-vadakkumannam-mannarkkad",
      address: "Vadakkumannam Road, Mannarkkad, Palakkad, Kerala 678582, India",
      pin: "678582",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "mannarkkad",
      sourceHubs: [
        "mannarkkad",
        "melattur",
        "ottapalam",
        "pandikkad"
      ],
      sourceUrl: "https://www.district.in/movies/okaz-theatre-barco-auro-11-1-3d-vadakkumannam-mannarkkad-CD1102099",
      cityName: "Mannarkkad",
      lat: 10.99819,
      lng: 76.464277,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 1,
      screens: [
        "OKAZ"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09"
      ],
      lastSeen: "2026-12-06T12:28:53.371Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2350",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "OKAZ",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 480,
          bookingUrl: "https://www.district.in/movies/okaz-theatre-barco-auro-11-1-3d-vadakkumannam-mannarkkad-CD1102099",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:53.371Z",
          lastUpdatedAt: "2026-12-06T12:28:53.371Z"
        },
        {
          id: "dist-show-2351",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "OKAZ",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 546,
          bookingUrl: "https://www.district.in/movies/okaz-theatre-barco-auro-11-1-3d-vadakkumannam-mannarkkad-CD1102099",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:53.371Z",
          lastUpdatedAt: "2026-12-06T12:28:53.371Z"
        }
      ]
    },
    {
      id: "dist-thr-1020862",
      name: "Priyadarsini Cinema, Priyadarsini Road, Palakkad",
      slug: "priyadarsini-cinema-priyadarsini-road-palakkad",
      address: "Priyadarsini Road, Vidyut Nagar, Palakkad, Kerala 678001, India",
      pin: "678001",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "sitemap-cinema-detail",
      sourceHubs: [
        "sitemap-cinema-detail"
      ],
      sourceUrl: "https://www.district.in/movies/priyadarsini-cinema-priyadarsini-road-palakkad-CD1020862",
      cityName: "Palakkad",
      lat: 10.777181,
      lng: 76.653638,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: null,
      screens: [],
      sessionDates: [],
      lastSeen: "2026-12-06T12:29:18.613Z",
      formats: [],
      shows: []
    },
    {
      id: "dist-thr-4337",
      name: "Raviraj Complex A/C, Palakkad, Kozhinjampara",
      slug: "raviraj-complex-a-c-palakkad-kozhinjampara",
      address: "Palakkad - Pollachi Rd, Kozhinjampara, Palakkad, Kerala 678555, India",
      pin: "678555",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "sitemap-cinema-detail",
      sourceHubs: [
        "sitemap-cinema-detail"
      ],
      sourceUrl: "https://www.district.in/movies/raviraj-complex-a-c-palakkad-kozhinjampara-CD4337",
      cityName: "Kozhinjampara",
      lat: 10.742647999999999,
      lng: 76.831091,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: null,
      screens: [],
      sessionDates: [],
      lastSeen: "2026-12-06T12:29:12.190Z",
      formats: [],
      shows: []
    },
    {
      id: "dist-thr-9368",
      name: "Saptha Tharang Cinema, City Central Mall, Koottanad",
      slug: "saptha-tharang-cinema-city-central-mall-koottanad",
      address: "Koottanad, Pattambi, Kerala 679533, India",
      pin: "679533",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "choondal",
      sourceHubs: [
        "choondal",
        "edappal",
        "guruvayur",
        "kunnamkulam",
        "ottapalam",
        "pattambi",
        "ponnani",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/saptha-tharang-cinema-city-central-mall-koottanad-CD9368",
      cityName: "Koottanad",
      lat: 10.760867,
      lng: 76.128734,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 1,
      screens: [
        "SAPTHA THARANG CINEMA"
      ],
      sessionDates: [
        "2026-12-06"
      ],
      lastSeen: "2026-12-06T12:27:37.152Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2167",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SAPTHA THARANG CINEMA",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 149,
          bookingUrl: "https://www.district.in/movies/saptha-tharang-cinema-city-central-mall-koottanad-CD9368",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:37.152Z",
          lastUpdatedAt: "2026-12-06T12:27:37.152Z"
        }
      ]
    },
    {
      id: "dist-thr-26294",
      name: "Saptha Tharang Screen 2 2K Atmos, Kannichirakkal Mall, Koottanad",
      slug: "saptha-tharang-screen-2-2k-atmos-kannichirakkal-mall-koottanad",
      address: "Pattambi - Nelluwaya Rd, Koottanad, Kerala 679533, India",
      pin: "679533",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "choondal",
      sourceHubs: [
        "choondal",
        "edappal",
        "guruvayur",
        "kunnamkulam",
        "ottapalam",
        "pattambi",
        "ponnani",
        "thrissur",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/saptha-tharang-screen-2-2k-atmos-kannichirakkal-mall-koottanad-CD26294",
      cityName: "Koottanad",
      lat: 10.759663,
      lng: 76.127034,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 1,
      screens: [
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:27:35.914Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2165",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 26,
          bookingUrl: "https://www.district.in/movies/saptha-tharang-screen-2-2k-atmos-kannichirakkal-mall-koottanad-CD26294",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:35.914Z",
          lastUpdatedAt: "2026-12-06T12:27:35.914Z"
        },
        {
          id: "dist-show-2166",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 64,
          bookingUrl: "https://www.district.in/movies/saptha-tharang-screen-2-2k-atmos-kannichirakkal-mall-koottanad-CD26294",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:35.914Z",
          lastUpdatedAt: "2026-12-06T12:27:35.914Z"
        }
      ]
    },
    {
      id: "dist-thr-1009010",
      name: "Shivasakthi Cinemas Dolby Atmos, Near Nellipuzha Junction, Mannarkkad",
      slug: "shivasakthi-cinemas-dolby-atmos-near-nellipuzha-junction-mannarkkad",
      address: "Near Nellipuzha Junction, Mannarkkad, Palakkad, Kerala 678582,India",
      pin: "678582",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "mannarkkad",
      sourceHubs: [
        "mannarkkad",
        "melattur",
        "ottapalam",
        "pandikkad"
      ],
      sourceUrl: "https://www.district.in/movies/shivasakthi-cinemas-dolby-atmos-near-nellipuzha-junction-mannarkkad-CD1009010",
      cityName: "Mannarkkad",
      lat: 10.99166,
      lng: 76.467237,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 2,
      screens: [
        "SCREEN 1",
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-10"
      ],
      lastSeen: "2026-12-06T12:28:54.782Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2352",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 3,
          bookingUrl: "https://www.district.in/movies/shivasakthi-cinemas-dolby-atmos-near-nellipuzha-junction-mannarkkad-CD1009010",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:54.782Z",
          lastUpdatedAt: "2026-12-06T12:28:54.782Z"
        },
        {
          id: "dist-show-2353",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 35,
          bookingUrl: "https://www.district.in/movies/shivasakthi-cinemas-dolby-atmos-near-nellipuzha-junction-mannarkkad-CD1009010",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:54.782Z",
          lastUpdatedAt: "2026-12-06T12:28:54.782Z"
        },
        {
          id: "dist-show-2355",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T21:45:00+05:30",
          date: "2026-12-06",
          time: "21:45",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 13500,
          lowestPrice: 135,
          currency: "INR",
          availableSeats: 88,
          bookingUrl: "https://www.district.in/movies/shivasakthi-cinemas-dolby-atmos-near-nellipuzha-junction-mannarkkad-CD1009010",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:54.782Z",
          lastUpdatedAt: "2026-12-06T12:28:54.782Z"
        },
        {
          id: "dist-show-2354",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:59:00+05:30",
          date: "2026-12-06",
          time: "23:59",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 132,
          bookingUrl: "https://www.district.in/movies/shivasakthi-cinemas-dolby-atmos-near-nellipuzha-junction-mannarkkad-CD1009010",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:54.782Z",
          lastUpdatedAt: "2026-12-06T12:28:54.782Z"
        }
      ]
    },
    {
      id: "dist-thr-4174",
      name: "Sreekumar & Pavithra Theatre A/C 2K, Pattambi Road, Valanchery",
      slug: "sreekumar-pavithra-theatre-a-c-2k-pattambi-road-valanchery",
      address: "Pattambi Road, Valanchery, Kerala 676552, India",
      pin: "676552",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "choondal",
      sourceHubs: [
        "choondal",
        "edappal",
        "kottakkal",
        "kunnamkulam",
        "malappuram",
        "manjeri",
        "melattur",
        "pandikkad",
        "pattambi",
        "ponnani",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/sreekumar-pavithra-theatre-a-c-2k-pattambi-road-valanchery-CD4174",
      cityName: "Valanchery",
      lat: 10.885342,
      lng: 76.073644,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "PAVITHRA A/C",
        "SREEKUMAR A/C 2K 7.1 DOLBY"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:27:45.503Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2187",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "PAVITHRA A/C",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 110,
          bookingUrl: "https://www.district.in/movies/sreekumar-pavithra-theatre-a-c-2k-pattambi-road-valanchery-CD4174",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:45.503Z",
          lastUpdatedAt: "2026-12-06T12:27:45.503Z"
        },
        {
          id: "dist-show-2190",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SREEKUMAR A/C 2K 7.1 DOLBY",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 326,
          bookingUrl: "https://www.district.in/movies/sreekumar-pavithra-theatre-a-c-2k-pattambi-road-valanchery-CD4174",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:45.503Z",
          lastUpdatedAt: "2026-12-06T12:27:45.503Z"
        },
        {
          id: "dist-show-2188",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "PAVITHRA A/C",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 133,
          bookingUrl: "https://www.district.in/movies/sreekumar-pavithra-theatre-a-c-2k-pattambi-road-valanchery-CD4174",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:45.503Z",
          lastUpdatedAt: "2026-12-06T12:27:45.503Z"
        },
        {
          id: "dist-show-2189",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SREEKUMAR A/C 2K 7.1 DOLBY",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 334,
          bookingUrl: "https://www.district.in/movies/sreekumar-pavithra-theatre-a-c-2k-pattambi-road-valanchery-CD4174",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:45.503Z",
          lastUpdatedAt: "2026-12-06T12:27:45.503Z"
        }
      ]
    },
    {
      id: "dist-thr-62907",
      name: "Thankaraj Theatre, Near Canara Bank, Kollengode",
      slug: "thankaraj-theatre-near-canara-bank-kollengode",
      address: "Sh58, Near Canara Bank, Next To Hotel Adrash, Kollengode, Kerala 678506, India",
      pin: "678506",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "sitemap-cinema-detail",
      sourceHubs: [
        "sitemap-cinema-detail"
      ],
      sourceUrl: "https://www.district.in/movies/thankaraj-theatre-near-canara-bank-kollengode-CD62907",
      cityName: "Kollengode",
      lat: 10.612593,
      lng: 76.695307,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: null,
      screens: [],
      sessionDates: [],
      lastSeen: "2026-12-06T12:29:14.928Z",
      formats: [],
      shows: []
    },
    {
      id: "dist-thr-2258",
      name: "Vrindavan Theatre, Kozhinjampara",
      slug: "vrindavan-theatre-kozhinjampara",
      address: "Chittoor Road, Kozhinjampara, Kerala 678555, India",
      pin: "678555",
      district: "Palakkad",
      districtSlug: "palakkad",
      districtConfidence: "address",
      sourceHub: "kollengode",
      sourceHubs: [
        "kollengode",
        "kozhinjampara",
        "palakkad"
      ],
      sourceUrl: "https://www.district.in/movies/vrindavan-theatre-kozhinjampara-CD2258",
      cityName: "Kozhinjampara",
      lat: 10.736543,
      lng: 76.833552,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 2,
      screens: [
        "SCREEN 1 4K",
        "SCREEN 2 DOLBY"
      ],
      sessionDates: [
        "2026-12-06"
      ],
      lastSeen: "2026-12-06T12:28:12.868Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2260",
          movieId: "dist-mov-43",
          startsAt: "2026-12-06T18:00:00+05:30",
          date: "2026-12-06",
          time: "18:00",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2 DOLBY",
          status: "stale",
          listingStatus: "stale",
          priceFromPaise: 12980,
          lowestPrice: 129.8,
          currency: "INR",
          availableSeats: 185,
          bookingUrl: "https://www.district.in/movies/vrindavan-theatre-kozhinjampara-CD2258",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:21:17.178Z",
          lastUpdatedAt: "2026-12-06T12:21:17.178Z"
        },
        {
          id: "dist-show-2261",
          movieId: "dist-mov-46",
          startsAt: "2026-12-06T18:00:00+05:30",
          date: "2026-12-06",
          time: "18:00",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1 4K",
          status: "stale",
          listingStatus: "stale",
          priceFromPaise: 12e3,
          lowestPrice: 120,
          currency: "INR",
          availableSeats: 185,
          bookingUrl: "https://www.district.in/movies/vrindavan-theatre-kozhinjampara-CD2258",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:21:17.178Z",
          lastUpdatedAt: "2026-12-06T12:21:17.178Z"
        },
        {
          id: "dist-show-2262",
          movieId: "dist-mov-46",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1 4K",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12e3,
          lowestPrice: 120,
          currency: "INR",
          availableSeats: 185,
          bookingUrl: "https://www.district.in/movies/vrindavan-theatre-kozhinjampara-CD2258",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:12.868Z",
          lastUpdatedAt: "2026-12-06T12:28:12.868Z"
        },
        {
          id: "dist-show-2263",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 2 DOLBY",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 185,
          bookingUrl: "https://www.district.in/movies/vrindavan-theatre-kozhinjampara-CD2258",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:12.868Z",
          lastUpdatedAt: "2026-12-06T12:28:12.868Z"
        }
      ]
    },
    {
      id: "dist-thr-9530",
      name: "Thrilok Cinemas, MC Road, Pandalam",
      slug: "thrilok-cinemas-mc-road-pandalam",
      address: "MC Road, Pandalam, Kerala 689501, India",
      pin: "689501",
      district: "Pathanamthitta",
      districtSlug: "pathanamthitta",
      districtConfidence: "address",
      sourceHub: "adoor",
      sourceHubs: [
        "adoor",
        "kayamkulam",
        "kottarakara",
        "mavelikara",
        "pandalam",
        "thiruvalla"
      ],
      sourceUrl: "https://www.district.in/movies/thrilok-cinemas-mc-road-pandalam-CD9530",
      cityName: "Pandalam",
      lat: 9.208728,
      lng: 76.68811,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 2,
      screens: [
        "MAADU",
        "MAALU"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08"
      ],
      lastSeen: "2026-12-06T12:26:41.501Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-1975",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "MAALU",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17e3,
          lowestPrice: 170,
          currency: "INR",
          availableSeats: 150,
          bookingUrl: "https://www.district.in/movies/thrilok-cinemas-mc-road-pandalam-CD9530",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:41.501Z",
          lastUpdatedAt: "2026-12-06T12:26:41.501Z"
        },
        {
          id: "dist-show-1973",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T18:45:00+05:30",
          date: "2026-12-06",
          time: "18:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "MAADU",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 94,
          bookingUrl: "https://www.district.in/movies/thrilok-cinemas-mc-road-pandalam-CD9530",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:41.501Z",
          lastUpdatedAt: "2026-12-06T12:26:41.501Z"
        },
        {
          id: "dist-show-1974",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "MAADU",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 94,
          bookingUrl: "https://www.district.in/movies/thrilok-cinemas-mc-road-pandalam-CD9530",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:41.501Z",
          lastUpdatedAt: "2026-12-06T12:26:41.501Z"
        },
        {
          id: "dist-show-1972",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T21:45:00+05:30",
          date: "2026-12-06",
          time: "21:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "MAALU",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 150,
          bookingUrl: "https://www.district.in/movies/thrilok-cinemas-mc-road-pandalam-CD9530",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:41.501Z",
          lastUpdatedAt: "2026-12-06T12:26:41.501Z"
        }
      ]
    },
    {
      id: "dist-thr-1049101",
      name: "Chhotu Maharaj Cinema, Bridge Road, Trivandrum",
      slug: "chhotu-maharaj-cinema-bridge-road-trivandrum",
      address: "Cine Cafe Restaurant and Cineplex, Bridge Road, Opposite To Thuruthil Granite, Trivandrum, Kerala 695525, India",
      pin: "695525",
      district: "Thiruvananthapuram",
      districtSlug: "thiruvananthapuram",
      districtConfidence: "address",
      sourceHub: "sitemap-cinema-detail",
      sourceHubs: [
        "sitemap-cinema-detail"
      ],
      sourceUrl: "https://www.district.in/movies/chhotu-maharaj-cinema-bridge-road-trivandrum-CD1049101",
      cityName: "Trivandrum",
      lat: 8.319761,
      lng: 77.074271,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: null,
      screens: [],
      sessionDates: [],
      lastSeen: "2026-12-06T12:29:06.836Z",
      formats: [],
      shows: []
    },
    {
      id: "dist-thr-1019179",
      name: "Cinepolis MOT, Eanchakkal, Thiruvananthapuram",
      slug: "cinepolis-mot-eanchakkal-thiruvananthapuram",
      address: "Cinepolis MOT Thiruvananthapuram, 2nd floor, Mall of travancore,International Airport Rd, Next to Ananthapuri Hospital, Eanchakkal, Thiruvananthapuram, Kerala 695024, India",
      pin: "695024",
      district: "Thiruvananthapuram",
      districtSlug: "thiruvananthapuram",
      districtConfidence: "address",
      sourceHub: "thiruvananthapuram",
      sourceHubs: [
        "thiruvananthapuram",
        "trivandrum"
      ],
      sourceUrl: "https://www.district.in/movies/cinepolis-mot-eanchakkal-thiruvananthapuram-CD1019179",
      cityName: "Trivandrum",
      lat: 8.4872408,
      lng: 76.9259163,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim way/582892382 (shop=mall, Mall Of Travancore); Google Maps cross-check: Cinepolis Mall of Travancore (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 7,
      screens: [
        "AUDI01",
        "AUDI02",
        "AUDI03",
        "AUDI04",
        "AUDI05",
        "AUDI06",
        "AUDI07"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
        "2026-12-20",
        "2026-12-21"
      ],
      lastSeen: "2026-12-06T12:28:58.832Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2373",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T18:40:00+05:30",
          date: "2026-12-06",
          time: "18:40",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "AUDI04",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 24e3,
          lowestPrice: 240,
          currency: "INR",
          availableSeats: 51,
          bookingUrl: "https://www.district.in/movies/cinepolis-mot-eanchakkal-thiruvananthapuram-CD1019179",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:58.832Z",
          lastUpdatedAt: "2026-12-06T12:28:58.832Z"
        },
        {
          id: "dist-show-2369",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:10:00+05:30",
          date: "2026-12-06",
          time: "19:10",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI03",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 24e3,
          lowestPrice: 240,
          currency: "INR",
          availableSeats: 14,
          bookingUrl: "https://www.district.in/movies/cinepolis-mot-eanchakkal-thiruvananthapuram-CD1019179",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:58.832Z",
          lastUpdatedAt: "2026-12-06T12:28:58.832Z"
        },
        {
          id: "dist-show-2367",
          movieId: "dist-mov-46",
          startsAt: "2026-12-06T19:15:00+05:30",
          date: "2026-12-06",
          time: "19:15",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI01",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 30,
          bookingUrl: "https://www.district.in/movies/cinepolis-mot-eanchakkal-thiruvananthapuram-CD1019179",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:58.832Z",
          lastUpdatedAt: "2026-12-06T12:28:58.832Z"
        },
        {
          id: "dist-show-2362",
          movieId: "dist-mov-50",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI06",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 104,
          bookingUrl: "https://www.district.in/movies/cinepolis-mot-eanchakkal-thiruvananthapuram-CD1019179",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:58.832Z",
          lastUpdatedAt: "2026-12-06T12:28:58.832Z"
        },
        {
          id: "dist-show-2370",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:40:00+05:30",
          date: "2026-12-06",
          time: "19:40",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI02",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 4e4,
          lowestPrice: 400,
          currency: "INR",
          availableSeats: 1,
          bookingUrl: "https://www.district.in/movies/cinepolis-mot-eanchakkal-thiruvananthapuram-CD1019179",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:58.832Z",
          lastUpdatedAt: "2026-12-06T12:28:58.832Z"
        },
        {
          id: "dist-show-2363",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T19:50:00+05:30",
          date: "2026-12-06",
          time: "19:50",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI05",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 21e3,
          lowestPrice: 210,
          currency: "INR",
          availableSeats: 113,
          bookingUrl: "https://www.district.in/movies/cinepolis-mot-eanchakkal-thiruvananthapuram-CD1019179",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:58.832Z",
          lastUpdatedAt: "2026-12-06T12:28:58.832Z"
        },
        {
          id: "dist-show-2371",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T20:20:00+05:30",
          date: "2026-12-06",
          time: "20:20",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI07",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 29e3,
          lowestPrice: 290,
          currency: "INR",
          availableSeats: 23,
          bookingUrl: "https://www.district.in/movies/cinepolis-mot-eanchakkal-thiruvananthapuram-CD1019179",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:58.832Z",
          lastUpdatedAt: "2026-12-06T12:28:58.832Z"
        },
        {
          id: "dist-show-2364",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:05:00+05:30",
          date: "2026-12-06",
          time: "22:05",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI03",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 225,
          bookingUrl: "https://www.district.in/movies/cinepolis-mot-eanchakkal-thiruvananthapuram-CD1019179",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:58.832Z",
          lastUpdatedAt: "2026-12-06T12:28:58.832Z"
        },
        {
          id: "dist-show-2361",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T22:15:00+05:30",
          date: "2026-12-06",
          time: "22:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI01",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 49,
          bookingUrl: "https://www.district.in/movies/cinepolis-mot-eanchakkal-thiruvananthapuram-CD1019179",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:58.832Z",
          lastUpdatedAt: "2026-12-06T12:28:58.832Z"
        },
        {
          id: "dist-show-2374",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "AUDI04",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 254,
          bookingUrl: "https://www.district.in/movies/cinepolis-mot-eanchakkal-thiruvananthapuram-CD1019179",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:58.832Z",
          lastUpdatedAt: "2026-12-06T12:28:58.832Z"
        },
        {
          id: "dist-show-2365",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:35:00+05:30",
          date: "2026-12-06",
          time: "22:35",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI02",
          status: "stale",
          listingStatus: "stale",
          priceFromPaise: 35e3,
          lowestPrice: 350,
          currency: "INR",
          availableSeats: 30,
          bookingUrl: "https://www.district.in/movies/cinepolis-mot-eanchakkal-thiruvananthapuram-CD1019179",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:22:10.979Z",
          lastUpdatedAt: "2026-12-06T12:22:10.979Z"
        },
        {
          id: "dist-show-2399",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:35:00+05:30",
          date: "2026-12-06",
          time: "22:35",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI02",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 25e3,
          lowestPrice: 250,
          currency: "INR",
          availableSeats: 17,
          bookingUrl: "https://www.district.in/movies/cinepolis-mot-eanchakkal-thiruvananthapuram-CD1019179",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:58.832Z",
          lastUpdatedAt: "2026-12-06T12:28:58.832Z"
        },
        {
          id: "dist-show-2366",
          movieId: "dist-mov-43",
          startsAt: "2026-12-06T23:00:00+05:30",
          date: "2026-12-06",
          time: "23:00",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI06",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 187,
          bookingUrl: "https://www.district.in/movies/cinepolis-mot-eanchakkal-thiruvananthapuram-CD1019179",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:58.832Z",
          lastUpdatedAt: "2026-12-06T12:28:58.832Z"
        },
        {
          id: "dist-show-2372",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:00:00+05:30",
          date: "2026-12-06",
          time: "23:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI05",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 102,
          bookingUrl: "https://www.district.in/movies/cinepolis-mot-eanchakkal-thiruvananthapuram-CD1019179",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:58.832Z",
          lastUpdatedAt: "2026-12-06T12:28:58.832Z"
        },
        {
          id: "dist-show-2368",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T23:15:00+05:30",
          date: "2026-12-06",
          time: "23:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI07",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 14e3,
          lowestPrice: 140,
          currency: "INR",
          availableSeats: 150,
          bookingUrl: "https://www.district.in/movies/cinepolis-mot-eanchakkal-thiruvananthapuram-CD1019179",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:58.832Z",
          lastUpdatedAt: "2026-12-06T12:28:58.832Z"
        }
      ]
    },
    {
      id: "dist-thr-1020787",
      name: "PVR Kripa Thampanoor, Chalai Bazaar, Trivandrum",
      slug: "pvr-kripa-thampanoor-chalai-bazaar-trivandrum",
      address: "Over Bridge, Mahathma Gandhi Rd, Overbridge, Chalai Bazaar, Chalai, Thiruvananthapuram, Kerala 695001, India",
      pin: "695001",
      district: "Thiruvananthapuram",
      districtSlug: "thiruvananthapuram",
      districtConfidence: "address",
      sourceHub: "thiruvananthapuram",
      sourceHubs: [
        "thiruvananthapuram",
        "trivandrum"
      ],
      sourceUrl: "https://www.district.in/movies/pvr-kripa-thampanoor-chalai-bazaar-trivandrum-CD1020787",
      cityName: "Trivandrum",
      lat: 8.487153,
      lng: 76.948592,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "SCREEN 1",
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:28:57.501Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2357",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T18:50:00+05:30",
          date: "2026-12-06",
          time: "18:50",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 78,
          bookingUrl: "https://www.district.in/movies/pvr-kripa-thampanoor-chalai-bazaar-trivandrum-CD1020787",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:57.501Z",
          lastUpdatedAt: "2026-12-06T12:28:57.501Z"
        },
        {
          id: "dist-show-2359",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:35:00+05:30",
          date: "2026-12-06",
          time: "19:35",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 17,
          bookingUrl: "https://www.district.in/movies/pvr-kripa-thampanoor-chalai-bazaar-trivandrum-CD1020787",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:57.501Z",
          lastUpdatedAt: "2026-12-06T12:28:57.501Z"
        },
        {
          id: "dist-show-2358",
          movieId: "dist-mov-46",
          startsAt: "2026-12-06T22:15:00+05:30",
          date: "2026-12-06",
          time: "22:15",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17e3,
          lowestPrice: 170,
          currency: "INR",
          availableSeats: 175,
          bookingUrl: "https://www.district.in/movies/pvr-kripa-thampanoor-chalai-bazaar-trivandrum-CD1020787",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:57.501Z",
          lastUpdatedAt: "2026-12-06T12:28:57.501Z"
        },
        {
          id: "dist-show-2360",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:45:00+05:30",
          date: "2026-12-06",
          time: "22:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 114,
          bookingUrl: "https://www.district.in/movies/pvr-kripa-thampanoor-chalai-bazaar-trivandrum-CD1020787",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:57.501Z",
          lastUpdatedAt: "2026-12-06T12:28:57.501Z"
        }
      ]
    },
    {
      id: "dist-thr-1022295",
      name: "PVR LULU, Lulu International Shopping Mall, Trivandrum",
      slug: "pvr-lulu-lulu-international-shopping-mall-trivandrum",
      address: "2nd floor, Lulu International Shopping Mall, Akkulm Bridge, Anayara Post, Thiruvananthapuram, Kerala 695029, India",
      pin: "695029",
      district: "Thiruvananthapuram",
      districtSlug: "thiruvananthapuram",
      districtConfidence: "address",
      sourceHub: "thiruvananthapuram",
      sourceHubs: [
        "thiruvananthapuram",
        "trivandrum"
      ],
      sourceUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
      cityName: "Trivandrum",
      lat: 8.5152288,
      lng: 76.8978603,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim way/1018189928 (shop=mall, Lulu Mall); Google Maps cross-check: PVR Superplex Lulu Mall Trivandrum (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 12,
      screens: [
        "AUDI 01",
        "AUDI 02",
        "AUDI 03",
        "AUDI 04",
        "AUDI 05",
        "AUDI 06",
        "AUDI 07",
        "AUDI 08",
        "AUDI 09",
        "AUDI 10",
        "AUDI 11",
        "AUDI 12"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-16",
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
        "2026-12-20"
      ],
      lastSeen: "2026-12-06T12:29:00.165Z",
      formats: [
        "2k-digital",
        "4dx",
        "imax"
      ],
      shows: [
        {
          id: "dist-show-2386",
          movieId: "dist-mov-46",
          startsAt: "2026-12-06T18:20:00+05:30",
          date: "2026-12-06",
          time: "18:20",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 06",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 50,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2376",
          movieId: "dist-mov-30",
          startsAt: "2026-12-06T18:55:00+05:30",
          date: "2026-12-06",
          time: "18:55",
          language: "Telugu",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 03",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 115,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2380",
          movieId: "dist-mov-50",
          startsAt: "2026-12-06T18:55:00+05:30",
          date: "2026-12-06",
          time: "18:55",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 11",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 6e4,
          lowestPrice: 600,
          currency: "INR",
          availableSeats: 10,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2388",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 08",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 24e3,
          lowestPrice: 240,
          currency: "INR",
          availableSeats: 1,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2379",
          movieId: "dist-mov-51",
          startsAt: "2026-12-06T19:10:00+05:30",
          date: "2026-12-06",
          time: "19:10",
          language: "English",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 05",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 21e3,
          lowestPrice: 210,
          currency: "INR",
          availableSeats: 69,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2394",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T19:10:00+05:30",
          date: "2026-12-06",
          time: "19:10",
          language: "Malayalam",
          format: "IMAX 3D",
          formatRaw: "IMAX 3D",
          formatSlug: "imax",
          screen: "AUDI 01",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 65e3,
          lowestPrice: 650,
          currency: "INR",
          availableSeats: 54,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2382",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T19:15:00+05:30",
          date: "2026-12-06",
          time: "19:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 07",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 24e3,
          lowestPrice: 240,
          currency: "INR",
          availableSeats: 45,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2387",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T19:35:00+05:30",
          date: "2026-12-06",
          time: "19:35",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 02",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 45,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2378",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T19:40:00+05:30",
          date: "2026-12-06",
          time: "19:40",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 10",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 21e3,
          lowestPrice: 210,
          currency: "INR",
          availableSeats: 43,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2375",
          movieId: "dist-mov-54",
          startsAt: "2026-12-06T19:50:00+05:30",
          date: "2026-12-06",
          time: "19:50",
          language: "English",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 09",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 80,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2397",
          movieId: "dist-mov-48",
          startsAt: "2026-12-06T19:50:00+05:30",
          date: "2026-12-06",
          time: "19:50",
          language: "English",
          format: "4DX-2D",
          formatRaw: "4DX-2D",
          formatSlug: "4dx",
          screen: "AUDI 04",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 4e4,
          lowestPrice: 400,
          currency: "INR",
          availableSeats: 68,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2389",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T20:00:00+05:30",
          date: "2026-12-06",
          time: "20:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 12",
          status: "sold_out",
          listingStatus: "active",
          priceFromPaise: 6e4,
          lowestPrice: 600,
          currency: "INR",
          availableSeats: 0,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2377",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 06",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 22e3,
          lowestPrice: 220,
          currency: "INR",
          availableSeats: 80,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2381",
          movieId: "dist-mov-50",
          startsAt: "2026-12-06T21:50:00+05:30",
          date: "2026-12-06",
          time: "21:50",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 09",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 71,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2392",
          movieId: "dist-mov-28",
          startsAt: "2026-12-06T21:50:00+05:30",
          date: "2026-12-06",
          time: "21:50",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 03",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 86,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2383",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 08",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 119,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2393",
          movieId: "dist-mov-47",
          startsAt: "2026-12-06T22:10:00+05:30",
          date: "2026-12-06",
          time: "22:10",
          language: "Hindi",
          format: "4DX-3D",
          formatRaw: "4DX-3D",
          formatSlug: "4dx",
          screen: "AUDI 04",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 5e4,
          lowestPrice: 500,
          currency: "INR",
          availableSeats: 45,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2385",
          movieId: "dist-mov-43",
          startsAt: "2026-12-06T22:25:00+05:30",
          date: "2026-12-06",
          time: "22:25",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 10",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 97,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2384",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 11",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 6e4,
          lowestPrice: 600,
          currency: "INR",
          availableSeats: 36,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2390",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 07",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 24e3,
          lowestPrice: 240,
          currency: "INR",
          availableSeats: 42,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2396",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 05",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 77,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2398",
          movieId: "dist-mov-49",
          startsAt: "2026-12-06T22:50:00+05:30",
          date: "2026-12-06",
          time: "22:50",
          language: "Telugu",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 02",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 19e3,
          lowestPrice: 190,
          currency: "INR",
          availableSeats: 158,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2391",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:00:00+05:30",
          date: "2026-12-06",
          time: "23:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 12",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 7e4,
          lowestPrice: 700,
          currency: "INR",
          availableSeats: 6,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        },
        {
          id: "dist-show-2395",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T23:00:00+05:30",
          date: "2026-12-06",
          time: "23:00",
          language: "Malayalam",
          format: "IMAX 3D",
          formatRaw: "IMAX 3D",
          formatSlug: "imax",
          screen: "AUDI 01",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 5e4,
          lowestPrice: 500,
          currency: "INR",
          availableSeats: 199,
          bookingUrl: "https://www.district.in/movies/pvr-lulu-lulu-international-shopping-mall-trivandrum-CD1022295",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:29:00.165Z",
          lastUpdatedAt: "2026-12-06T12:29:00.165Z"
        }
      ]
    },
    {
      id: "dist-thr-1102561",
      name: "Rockys Movie Max, Kilimanoor, Trivandrum",
      slug: "rockys-movie-max-kilimanoor-trivandrum",
      address: "Rockys Movie Max, Kilimanoor, Pazhayakunnummel, Trivandrum, Kerala 695601, India",
      pin: "695601",
      district: "Thiruvananthapuram",
      districtSlug: "thiruvananthapuram",
      districtConfidence: "address",
      sourceHub: "kottarakara",
      sourceHubs: [
        "kottarakara",
        "punalur",
        "thiruvananthapuram",
        "trivandrum",
        "varkala"
      ],
      sourceUrl: "https://www.district.in/movies/rockys-movie-max-kilimanoor-trivandrum-CD1102561",
      cityName: "Trivandrum",
      lat: 8.765943,
      lng: 76.87641,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "AUDI 1",
        "AUDI 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:28:41.988Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2341",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:00:00+05:30",
          date: "2026-12-06",
          time: "18:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 2",
          status: "stale",
          listingStatus: "stale",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 57,
          bookingUrl: "https://www.district.in/movies/rockys-movie-max-kilimanoor-trivandrum-CD1102561",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:21:46.307Z",
          lastUpdatedAt: "2026-12-06T12:21:46.307Z"
        },
        {
          id: "dist-show-2343",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T18:00:00+05:30",
          date: "2026-12-06",
          time: "18:00",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "AUDI 1",
          status: "stale",
          listingStatus: "stale",
          priceFromPaise: 18e3,
          lowestPrice: 180,
          currency: "INR",
          availableSeats: 247,
          bookingUrl: "https://www.district.in/movies/rockys-movie-max-kilimanoor-trivandrum-CD1102561",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:21:46.307Z",
          lastUpdatedAt: "2026-12-06T12:21:46.307Z"
        },
        {
          id: "dist-show-2340",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 147,
          bookingUrl: "https://www.district.in/movies/rockys-movie-max-kilimanoor-trivandrum-CD1102561",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:41.988Z",
          lastUpdatedAt: "2026-12-06T12:28:41.988Z"
        },
        {
          id: "dist-show-2342",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AUDI 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 180,
          bookingUrl: "https://www.district.in/movies/rockys-movie-max-kilimanoor-trivandrum-CD1102561",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:41.988Z",
          lastUpdatedAt: "2026-12-06T12:28:41.988Z"
        }
      ]
    },
    {
      id: "dist-thr-4038",
      name: "Appas Theatre, Opposite Srivar Hotel, Guruvayur",
      slug: "appas-theatre-opposite-srivar-hotel-guruvayur",
      address: "West Nada, Opp. Srivar Hotel, Guruvayur, Kerala 680101, India",
      pin: "680101",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "choondal",
      sourceHubs: [
        "choondal",
        "edappal",
        "guruvayur",
        "kunnamkulam",
        "pattambi",
        "ponnani",
        "thrissur"
      ],
      sourceUrl: "https://www.district.in/movies/appas-theatre-opposite-srivar-hotel-guruvayur-CD4038",
      cityName: "Guruvayur",
      lat: 10.59378,
      lng: 76.036432,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 1,
      screens: [
        "APPAS"
      ],
      sessionDates: [
        "2026-12-06"
      ],
      lastSeen: "2026-12-06T12:27:33.098Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2156",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T21:00:00+05:30",
          date: "2026-12-06",
          time: "21:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "APPAS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 391,
          bookingUrl: "https://www.district.in/movies/appas-theatre-opposite-srivar-hotel-guruvayur-CD4038",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:33.098Z",
          lastUpdatedAt: "2026-12-06T12:27:33.098Z"
        }
      ]
    },
    {
      id: "dist-thr-1024041",
      name: "Bavana Movies Laser Dolby Atmos, Near New Bus Stand, Kunnamkulam",
      slug: "bavana-movies-laser-dolby-atmos-near-new-bus-stand-kunnamkulam",
      address: "Near New Bus Stand, Bhavana Theatre Road, Kunnamkulam, Thrissur, Kerala 680503, India",
      pin: "680503",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "choondal",
      sourceHubs: [
        "choondal",
        "edappal",
        "guruvayur",
        "kunnamkulam",
        "pattambi",
        "ponnani",
        "thrissur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/bavana-movies-laser-dolby-atmos-near-new-bus-stand-kunnamkulam-CD1024041",
      cityName: "Kunnamkulam",
      lat: 10.651568,
      lng: 76.067273,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "BAVANA",
        "LITTILE BAVANA"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:27:30.134Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2151",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T20:30:00+05:30",
          date: "2026-12-06",
          time: "20:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "LITTILE BAVANA",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 56,
          bookingUrl: "https://www.district.in/movies/bavana-movies-laser-dolby-atmos-near-new-bus-stand-kunnamkulam-CD1024041",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:30.134Z",
          lastUpdatedAt: "2026-12-06T12:27:30.134Z"
        },
        {
          id: "dist-show-2152",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "BAVANA",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12e3,
          lowestPrice: 120,
          currency: "INR",
          availableSeats: 417,
          bookingUrl: "https://www.district.in/movies/bavana-movies-laser-dolby-atmos-near-new-bus-stand-kunnamkulam-CD1024041",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:30.134Z",
          lastUpdatedAt: "2026-12-06T12:27:30.134Z"
        },
        {
          id: "dist-show-2153",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:59:00+05:30",
          date: "2026-12-06",
          time: "22:59",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "LITTILE BAVANA",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 136,
          bookingUrl: "https://www.district.in/movies/bavana-movies-laser-dolby-atmos-near-new-bus-stand-kunnamkulam-CD1024041",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:30.134Z",
          lastUpdatedAt: "2026-12-06T12:27:30.134Z"
        }
      ]
    },
    {
      id: "dist-thr-6035",
      name: "Chand V Sreerama Movies, Pudukkad, Amballur",
      slug: "chand-v-sreerama-movies-pudukkad-amballur",
      address: "Theatre road, Amballur, Kerala, 680302, India",
      pin: "680301",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "amballur",
      sourceHubs: [
        "amballur",
        "ashtamichira",
        "chalakudy",
        "choondal",
        "irinjalakuda",
        "kodungallur",
        "mala",
        "thrissur",
        "vadakkencherry"
      ],
      sourceUrl: "https://www.district.in/movies/chand-v-sreerama-movies-pudukkad-amballur-CD6035",
      cityName: "Amballur",
      lat: 10.4340461,
      lng: 76.2654944,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim way/951929869 (amenity=cinema); Google Maps cross-check (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "SCREEN 1",
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:26:48.117Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-1994",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 170,
          bookingUrl: "https://www.district.in/movies/chand-v-sreerama-movies-pudukkad-amballur-CD6035",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:48.117Z",
          lastUpdatedAt: "2026-12-06T12:26:48.117Z"
        },
        {
          id: "dist-show-1992",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T18:45:00+05:30",
          date: "2026-12-06",
          time: "18:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 168,
          bookingUrl: "https://www.district.in/movies/chand-v-sreerama-movies-pudukkad-amballur-CD6035",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:48.117Z",
          lastUpdatedAt: "2026-12-06T12:26:48.117Z"
        },
        {
          id: "dist-show-1995",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 264,
          bookingUrl: "https://www.district.in/movies/chand-v-sreerama-movies-pudukkad-amballur-CD6035",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:48.117Z",
          lastUpdatedAt: "2026-12-06T12:26:48.117Z"
        },
        {
          id: "dist-show-1993",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T21:45:00+05:30",
          date: "2026-12-06",
          time: "21:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 207,
          bookingUrl: "https://www.district.in/movies/chand-v-sreerama-movies-pudukkad-amballur-CD6035",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:48.117Z",
          lastUpdatedAt: "2026-12-06T12:26:48.117Z"
        }
      ]
    },
    {
      id: "dist-thr-1004633",
      name: "Chembakassery Cinemas RGB 4K Lazer Dolby Atmos 3D, Irinjalakuda",
      slug: "chembakassery-cinemas-rgb-4k-lazer-dolby-atmos-3d-irinjalakuda",
      address: "Chembakassery Multi Mall, Kattoor Bypass Road, Irinjalakuda, Thrissur, Kerala 680121, India",
      pin: "680121",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "amballur",
      sourceHubs: [
        "amballur",
        "angamaly",
        "ashtamichira",
        "chalakudy",
        "irinjalakuda",
        "kodungallur",
        "mala",
        "north-paravur",
        "thrissur"
      ],
      sourceUrl: "https://www.district.in/movies/chembakassery-cinemas-rgb-4k-lazer-dolby-atmos-3d-irinjalakuda-CD1004633",
      cityName: "Irinjalakuda",
      lat: 10.3497966,
      lng: 76.2126396,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim way/531409773 (amenity=cinema, Chembakassery Multi Mall); Google Maps cross-check: Chembakassery Cinemas (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 3,
      screens: [
        "SCREEN 1",
        "SCREEN 2",
        "SCREEN 3"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-17"
      ],
      lastSeen: "2026-12-06T12:26:51.046Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-1999",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:15:00+05:30",
          date: "2026-12-06",
          time: "19:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 56,
          bookingUrl: "https://www.district.in/movies/chembakassery-cinemas-rgb-4k-lazer-dolby-atmos-3d-irinjalakuda-CD1004633",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:51.046Z",
          lastUpdatedAt: "2026-12-06T12:26:51.046Z"
        },
        {
          id: "dist-show-2000",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T20:15:00+05:30",
          date: "2026-12-06",
          time: "20:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 94,
          bookingUrl: "https://www.district.in/movies/chembakassery-cinemas-rgb-4k-lazer-dolby-atmos-3d-irinjalakuda-CD1004633",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:51.046Z",
          lastUpdatedAt: "2026-12-06T12:26:51.046Z"
        },
        {
          id: "dist-show-2001",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T20:45:00+05:30",
          date: "2026-12-06",
          time: "20:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 148,
          bookingUrl: "https://www.district.in/movies/chembakassery-cinemas-rgb-4k-lazer-dolby-atmos-3d-irinjalakuda-CD1004633",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:51.046Z",
          lastUpdatedAt: "2026-12-06T12:26:51.046Z"
        },
        {
          id: "dist-show-1998",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:45:00+05:30",
          date: "2026-12-06",
          time: "21:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 193,
          bookingUrl: "https://www.district.in/movies/chembakassery-cinemas-rgb-4k-lazer-dolby-atmos-3d-irinjalakuda-CD1004633",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:51.046Z",
          lastUpdatedAt: "2026-12-06T12:26:51.046Z"
        },
        {
          id: "dist-show-2002",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:59:00+05:30",
          date: "2026-12-06",
          time: "22:59",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 231,
          bookingUrl: "https://www.district.in/movies/chembakassery-cinemas-rgb-4k-lazer-dolby-atmos-3d-irinjalakuda-CD1004633",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:51.046Z",
          lastUpdatedAt: "2026-12-06T12:26:51.046Z"
        },
        {
          id: "dist-show-2003",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:30:00+05:30",
          date: "2026-12-06",
          time: "23:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 360,
          bookingUrl: "https://www.district.in/movies/chembakassery-cinemas-rgb-4k-lazer-dolby-atmos-3d-irinjalakuda-CD1004633",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:51.046Z",
          lastUpdatedAt: "2026-12-06T12:26:51.046Z"
        }
      ]
    },
    {
      id: "dist-thr-1035939",
      name: "D Cinemas 4K, South Junction, Chalakudy",
      slug: "d-cinemas-4k-south-junction-chalakudy",
      address: "South Junction, Chalakudy, Kerala 680307, India",
      pin: "680307",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "amballur",
      sourceHubs: [
        "amballur",
        "angamaly",
        "ashtamichira",
        "chalakudy",
        "irinjalakuda",
        "kalady",
        "kodungallur",
        "mala",
        "north-paravur",
        "thrissur"
      ],
      sourceUrl: "https://www.district.in/movies/d-cinemas-4k-south-junction-chalakudy-CD1035939",
      cityName: "Chalakudy",
      lat: 10.296093,
      lng: 76.336785,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 3,
      screens: [
        "SCREEN 1 4K",
        "SCREEN 2 ATMOS",
        "SCREEN 3"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08"
      ],
      lastSeen: "2026-12-06T12:26:55.099Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2024",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 2 ATMOS",
          status: "stale",
          listingStatus: "stale",
          priceFromPaise: 2e4,
          lowestPrice: 200,
          currency: "INR",
          availableSeats: 81,
          bookingUrl: "https://www.district.in/movies/d-cinemas-4k-south-junction-chalakudy-CD1035939",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:19:49.805Z",
          lastUpdatedAt: "2026-12-06T12:19:49.805Z"
        },
        {
          id: "dist-show-2022",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1 4K",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17e3,
          lowestPrice: 170,
          currency: "INR",
          availableSeats: 58,
          bookingUrl: "https://www.district.in/movies/d-cinemas-4k-south-junction-chalakudy-CD1035939",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:55.099Z",
          lastUpdatedAt: "2026-12-06T12:26:55.099Z"
        },
        {
          id: "dist-show-2019",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T19:10:00+05:30",
          date: "2026-12-06",
          time: "19:10",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17e3,
          lowestPrice: 170,
          currency: "INR",
          availableSeats: 154,
          bookingUrl: "https://www.district.in/movies/d-cinemas-4k-south-junction-chalakudy-CD1035939",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:55.099Z",
          lastUpdatedAt: "2026-12-06T12:26:55.099Z"
        },
        {
          id: "dist-show-2023",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1 4K",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17e3,
          lowestPrice: 170,
          currency: "INR",
          availableSeats: 113,
          bookingUrl: "https://www.district.in/movies/d-cinemas-4k-south-junction-chalakudy-CD1035939",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:55.099Z",
          lastUpdatedAt: "2026-12-06T12:26:55.099Z"
        },
        {
          id: "dist-show-2020",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:20:00+05:30",
          date: "2026-12-06",
          time: "22:20",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2 ATMOS",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17e3,
          lowestPrice: 170,
          currency: "INR",
          availableSeats: 221,
          bookingUrl: "https://www.district.in/movies/d-cinemas-4k-south-junction-chalakudy-CD1035939",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:55.099Z",
          lastUpdatedAt: "2026-12-06T12:26:55.099Z"
        },
        {
          id: "dist-show-2021",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 17e3,
          lowestPrice: 170,
          currency: "INR",
          availableSeats: 209,
          bookingUrl: "https://www.district.in/movies/d-cinemas-4k-south-junction-chalakudy-CD1035939",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:55.099Z",
          lastUpdatedAt: "2026-12-06T12:26:55.099Z"
        }
      ]
    },
    {
      id: "dist-thr-4759",
      name: "Devaki Cinemas, South Nada Police Station Road, Guruvayur",
      slug: "devaki-cinemas-south-nada-police-station-road-guruvayur",
      address: "South Nada Police Station Road, Guruvayur, Kerala 680101, India",
      pin: "680101",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "sitemap-cinema-detail",
      sourceHubs: [
        "sitemap-cinema-detail"
      ],
      sourceUrl: "https://www.district.in/movies/devaki-cinemas-south-nada-police-station-road-guruvayur-CD4759",
      cityName: "Guruvayur",
      lat: 10.59183,
      lng: 76.04058,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: null,
      screens: [],
      sessionDates: [],
      lastSeen: "2026-12-06T12:29:17.321Z",
      formats: [],
      shows: []
    },
    {
      id: "dist-thr-1020755",
      name: "DreamBig Sakthi Theatre 4K 3D Atmos, KK Junction, Ponnani",
      slug: "dreambig-sakthi-theatre-4k-3d-atmos-kk-junction-ponnani",
      address: "Guruvayur Althara Ponnani Road, Ponnani, Kerala 679577, India",
      pin: "679577",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "choondal",
      sourceHubs: [
        "choondal",
        "edappal",
        "guruvayur",
        "kottakkal",
        "kunnamkulam",
        "pattambi",
        "ponnani",
        "tirur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/dreambig-sakthi-theatre-4k-3d-atmos-kk-junction-ponnani-CD1020755",
      cityName: "Ponnani",
      lat: 10.783231,
      lng: 75.948974,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 2,
      screens: [
        "SCREEN 1",
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:27:41.068Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2175",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:15:00+05:30",
          date: "2026-12-06",
          time: "18:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 8,
          bookingUrl: "https://www.district.in/movies/dreambig-sakthi-theatre-4k-3d-atmos-kk-junction-ponnani-CD1020755",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:41.068Z",
          lastUpdatedAt: "2026-12-06T12:27:41.068Z"
        },
        {
          id: "dist-show-2176",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 54,
          bookingUrl: "https://www.district.in/movies/dreambig-sakthi-theatre-4k-3d-atmos-kk-junction-ponnani-CD1020755",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:41.068Z",
          lastUpdatedAt: "2026-12-06T12:27:41.068Z"
        },
        {
          id: "dist-show-2174",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 132,
          bookingUrl: "https://www.district.in/movies/dreambig-sakthi-theatre-4k-3d-atmos-kk-junction-ponnani-CD1020755",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:41.068Z",
          lastUpdatedAt: "2026-12-06T12:27:41.068Z"
        },
        {
          id: "dist-show-2177",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:50:00+05:30",
          date: "2026-12-06",
          time: "23:50",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 169,
          bookingUrl: "https://www.district.in/movies/dreambig-sakthi-theatre-4k-3d-atmos-kk-junction-ponnani-CD1020755",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:41.068Z",
          lastUpdatedAt: "2026-12-06T12:27:41.068Z"
        }
      ]
    },
    {
      id: "dist-thr-1042215",
      name: "Ganga Movies, Mala 4K Dolby Atmos",
      slug: "ganga-movies-mala-4k-dolby-atmos",
      address: "Ganga Movies, Mala,Kerala 680732, India",
      pin: "680732",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "amballur",
      sourceHubs: [
        "amballur",
        "angamaly",
        "ashtamichira",
        "chalakudy",
        "irinjalakuda",
        "kalady",
        "kodungallur",
        "mala",
        "north-paravur"
      ],
      sourceUrl: "https://www.district.in/movies/ganga-movies-mala-4k-dolby-atmos-CD1042215",
      cityName: "Mala",
      lat: 10.238361,
      lng: 76.267443,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 1,
      screens: [
        "GANGA"
      ],
      sessionDates: [
        "2026-12-06"
      ],
      lastSeen: "2026-12-06T12:26:59.440Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2032",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "GANGA",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 295,
          bookingUrl: "https://www.district.in/movies/ganga-movies-mala-4k-dolby-atmos-CD1042215",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:59.440Z",
          lastUpdatedAt: "2026-12-06T12:26:59.440Z"
        }
      ]
    },
    {
      id: "dist-thr-1102370",
      name: "Girija Theatre 2K 3D Dolby Atmos, Thrissur",
      slug: "girija-theatre-2k-3d-dolby-atmos-thrissur",
      address: "Near Nalinam Auditorium, Patturaikkal, Thrissur, Patturaikkal, Thrissur, Kerala 680022, India",
      pin: "680022",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "amballur",
      sourceHubs: [
        "amballur",
        "chalakudy",
        "choondal",
        "guruvayur",
        "irinjalakuda",
        "kunnamkulam",
        "pattambi",
        "thrissur"
      ],
      sourceUrl: "https://www.district.in/movies/girija-theatre-2k-3d-dolby-atmos-thrissur-CD1102370",
      cityName: "Thrissur",
      lat: 10.541351,
      lng: 76.212184,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 1,
      screens: [
        "GIRIJA THEATRE"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09"
      ],
      lastSeen: "2026-12-06T12:26:49.518Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-1996",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "GIRIJA THEATRE",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 622,
          bookingUrl: "https://www.district.in/movies/girija-theatre-2k-3d-dolby-atmos-thrissur-CD1102370",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:49.518Z",
          lastUpdatedAt: "2026-12-06T12:26:49.518Z"
        },
        {
          id: "dist-show-1997",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "GIRIJA THEATRE",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 1335,
          bookingUrl: "https://www.district.in/movies/girija-theatre-2k-3d-dolby-atmos-thrissur-CD1102370",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:49.518Z",
          lastUpdatedAt: "2026-12-06T12:26:49.518Z"
        }
      ]
    },
    {
      id: "dist-thr-1030142",
      name: "INOX Sobha City Mall, Puzhakkal, Thrissur",
      slug: "inox-sobha-city-mall-puzhakkal-thrissur",
      address: "2nd Floor, Sobha City Fountain, Puzhakkal, Thrissur, Kerala 680553, India",
      pin: "680553",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "amballur",
      sourceHubs: [
        "amballur",
        "choondal",
        "guruvayur",
        "irinjalakuda",
        "kunnamkulam",
        "pattambi",
        "thrissur"
      ],
      sourceUrl: "https://www.district.in/movies/inox-sobha-city-mall-puzhakkal-thrissur-CD1030142",
      cityName: "Thrissur",
      lat: 10.550423,
      lng: 76.183839,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 6,
      screens: [
        "SCREEN 1",
        "SCREEN 2",
        "SCREEN 3",
        "SCREEN 4",
        "SCREEN 5",
        "SCREEN 6"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
        "2026-12-20"
      ],
      lastSeen: "2026-12-06T12:26:53.810Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2013",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 14e3,
          lowestPrice: 140,
          currency: "INR",
          availableSeats: 17,
          bookingUrl: "https://www.district.in/movies/inox-sobha-city-mall-puzhakkal-thrissur-CD1030142",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:53.810Z",
          lastUpdatedAt: "2026-12-06T12:26:53.810Z"
        },
        {
          id: "dist-show-2007",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T19:05:00+05:30",
          date: "2026-12-06",
          time: "19:05",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 14e3,
          lowestPrice: 140,
          currency: "INR",
          availableSeats: 89,
          bookingUrl: "https://www.district.in/movies/inox-sobha-city-mall-puzhakkal-thrissur-CD1030142",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:53.810Z",
          lastUpdatedAt: "2026-12-06T12:26:53.810Z"
        },
        {
          id: "dist-show-2009",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T19:15:00+05:30",
          date: "2026-12-06",
          time: "19:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 14e3,
          lowestPrice: 140,
          currency: "INR",
          availableSeats: 183,
          bookingUrl: "https://www.district.in/movies/inox-sobha-city-mall-puzhakkal-thrissur-CD1030142",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:53.810Z",
          lastUpdatedAt: "2026-12-06T12:26:53.810Z"
        },
        {
          id: "dist-show-2008",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T19:25:00+05:30",
          date: "2026-12-06",
          time: "19:25",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 5",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 14e3,
          lowestPrice: 140,
          currency: "INR",
          availableSeats: 50,
          bookingUrl: "https://www.district.in/movies/inox-sobha-city-mall-puzhakkal-thrissur-CD1030142",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:53.810Z",
          lastUpdatedAt: "2026-12-06T12:26:53.810Z"
        },
        {
          id: "dist-show-2017",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 14e3,
          lowestPrice: 140,
          currency: "INR",
          availableSeats: 206,
          bookingUrl: "https://www.district.in/movies/inox-sobha-city-mall-puzhakkal-thrissur-CD1030142",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:53.810Z",
          lastUpdatedAt: "2026-12-06T12:26:53.810Z"
        },
        {
          id: "dist-show-2011",
          movieId: "dist-mov-43",
          startsAt: "2026-12-06T19:35:00+05:30",
          date: "2026-12-06",
          time: "19:35",
          language: "Hindi",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 6",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 14e3,
          lowestPrice: 140,
          currency: "INR",
          availableSeats: 68,
          bookingUrl: "https://www.district.in/movies/inox-sobha-city-mall-puzhakkal-thrissur-CD1030142",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:53.810Z",
          lastUpdatedAt: "2026-12-06T12:26:53.810Z"
        },
        {
          id: "dist-show-2014",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 14e3,
          lowestPrice: 140,
          currency: "INR",
          availableSeats: 100,
          bookingUrl: "https://www.district.in/movies/inox-sobha-city-mall-puzhakkal-thrissur-CD1030142",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:53.810Z",
          lastUpdatedAt: "2026-12-06T12:26:53.810Z"
        },
        {
          id: "dist-show-2012",
          movieId: "dist-mov-41",
          startsAt: "2026-12-06T22:10:00+05:30",
          date: "2026-12-06",
          time: "22:10",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 5",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 14e3,
          lowestPrice: 140,
          currency: "INR",
          availableSeats: 91,
          bookingUrl: "https://www.district.in/movies/inox-sobha-city-mall-puzhakkal-thrissur-CD1030142",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:53.810Z",
          lastUpdatedAt: "2026-12-06T12:26:53.810Z"
        },
        {
          id: "dist-show-2016",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T22:20:00+05:30",
          date: "2026-12-06",
          time: "22:20",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 178,
          bookingUrl: "https://www.district.in/movies/inox-sobha-city-mall-puzhakkal-thrissur-CD1030142",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:53.810Z",
          lastUpdatedAt: "2026-12-06T12:26:53.810Z"
        },
        {
          id: "dist-show-2015",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 14e3,
          lowestPrice: 140,
          currency: "INR",
          availableSeats: 172,
          bookingUrl: "https://www.district.in/movies/inox-sobha-city-mall-puzhakkal-thrissur-CD1030142",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:53.810Z",
          lastUpdatedAt: "2026-12-06T12:26:53.810Z"
        },
        {
          id: "dist-show-2010",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:40:00+05:30",
          date: "2026-12-06",
          time: "22:40",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 14e3,
          lowestPrice: 140,
          currency: "INR",
          availableSeats: 206,
          bookingUrl: "https://www.district.in/movies/inox-sobha-city-mall-puzhakkal-thrissur-CD1030142",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:53.810Z",
          lastUpdatedAt: "2026-12-06T12:26:53.810Z"
        },
        {
          id: "dist-show-2018",
          movieId: "dist-mov-44",
          startsAt: "2026-12-06T22:45:00+05:30",
          date: "2026-12-06",
          time: "22:45",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 6",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 14e3,
          lowestPrice: 140,
          currency: "INR",
          availableSeats: 111,
          bookingUrl: "https://www.district.in/movies/inox-sobha-city-mall-puzhakkal-thrissur-CD1030142",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:53.810Z",
          lastUpdatedAt: "2026-12-06T12:26:53.810Z"
        }
      ]
    },
    {
      id: "dist-thr-1054735",
      name: "Magic Frames Cinemas Laser 2K 7.1, Choondal, Thrissur",
      slug: "magic-frames-cinemas-laser-2k-7-1-choondal-thrissur",
      address: "Kaders Mall, Choondal, Thrissur, Kerala 680502, India",
      pin: "680502",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "amballur",
      sourceHubs: [
        "amballur",
        "choondal",
        "edappal",
        "guruvayur",
        "kunnamkulam",
        "pattambi",
        "ponnani",
        "thrissur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/magic-frames-cinemas-laser-2k-7-1-choondal-thrissur-CD1054735",
      cityName: "Choondal",
      lat: 10.6302,
      lng: 76.090646,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "SCREEN 1",
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09"
      ],
      lastSeen: "2026-12-06T12:27:02.330Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2036",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T19:00:00+05:30",
          date: "2026-12-06",
          time: "19:00",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 15,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-laser-2k-7-1-choondal-thrissur-CD1054735",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:02.330Z",
          lastUpdatedAt: "2026-12-06T12:27:02.330Z"
        },
        {
          id: "dist-show-2034",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 13,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-laser-2k-7-1-choondal-thrissur-CD1054735",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:02.330Z",
          lastUpdatedAt: "2026-12-06T12:27:02.330Z"
        },
        {
          id: "dist-show-2035",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 32,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-laser-2k-7-1-choondal-thrissur-CD1054735",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:02.330Z",
          lastUpdatedAt: "2026-12-06T12:27:02.330Z"
        },
        {
          id: "dist-show-2037",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 140,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-laser-2k-7-1-choondal-thrissur-CD1054735",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:02.330Z",
          lastUpdatedAt: "2026-12-06T12:27:02.330Z"
        }
      ]
    },
    {
      id: "dist-thr-1102311",
      name: "Magic Frames Cinemas, Falcon Mall 4K RGB Laser Dolby Atmos",
      slug: "magic-frames-cinemas-falcon-mall-4k-rgb-laser-dolby-atmos",
      address: "Magic Frames Cinemas, Falcon Mall, Perumpilavu, Thrissur, Kerala 680519 India",
      pin: "680519",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "choondal",
      sourceHubs: [
        "choondal",
        "edappal",
        "guruvayur",
        "kunnamkulam",
        "pattambi",
        "ponnani",
        "thrissur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/magic-frames-cinemas-falcon-mall-4k-rgb-laser-dolby-atmos-CD1102311",
      cityName: "Thrissur",
      lat: 10.698636,
      lng: 76.093006,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 4,
      screens: [
        "SCREEN 1",
        "SCREEN 2",
        "SCREEN 3",
        "SCREEN 4"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-17"
      ],
      lastSeen: "2026-12-06T12:27:34.483Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2158",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 148,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-falcon-mall-4k-rgb-laser-dolby-atmos-CD1102311",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:34.483Z",
          lastUpdatedAt: "2026-12-06T12:27:34.483Z"
        },
        {
          id: "dist-show-2160",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 20,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-falcon-mall-4k-rgb-laser-dolby-atmos-CD1102311",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:34.483Z",
          lastUpdatedAt: "2026-12-06T12:27:34.483Z"
        },
        {
          id: "dist-show-2157",
          movieId: "dist-mov-25",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 111,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-falcon-mall-4k-rgb-laser-dolby-atmos-CD1102311",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:34.483Z",
          lastUpdatedAt: "2026-12-06T12:27:34.483Z"
        },
        {
          id: "dist-show-2161",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 44,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-falcon-mall-4k-rgb-laser-dolby-atmos-CD1102311",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:34.483Z",
          lastUpdatedAt: "2026-12-06T12:27:34.483Z"
        },
        {
          id: "dist-show-2163",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 206,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-falcon-mall-4k-rgb-laser-dolby-atmos-CD1102311",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:34.483Z",
          lastUpdatedAt: "2026-12-06T12:27:34.483Z"
        },
        {
          id: "dist-show-2159",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 101,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-falcon-mall-4k-rgb-laser-dolby-atmos-CD1102311",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:34.483Z",
          lastUpdatedAt: "2026-12-06T12:27:34.483Z"
        },
        {
          id: "dist-show-2162",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 85,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-falcon-mall-4k-rgb-laser-dolby-atmos-CD1102311",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:34.483Z",
          lastUpdatedAt: "2026-12-06T12:27:34.483Z"
        },
        {
          id: "dist-show-2164",
          movieId: "dist-mov-42",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Tamil",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 4",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 16e3,
          lowestPrice: 160,
          currency: "INR",
          availableSeats: 114,
          bookingUrl: "https://www.district.in/movies/magic-frames-cinemas-falcon-mall-4k-rgb-laser-dolby-atmos-CD1102311",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:34.483Z",
          lastUpdatedAt: "2026-12-06T12:27:34.483Z"
        }
      ]
    },
    {
      id: "dist-thr-1054741",
      name: "Magic Frames Jayashree 4K Dolby Atmos, West Nada, Guruvayur",
      slug: "magic-frames-jayashree-4k-dolby-atmos-west-nada-guruvayur",
      address: "Sh62, West Nada, Guruvayur, Kerala 680101, India",
      pin: "680101",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "choondal",
      sourceHubs: [
        "choondal",
        "edappal",
        "guruvayur",
        "kunnamkulam",
        "pattambi",
        "ponnani",
        "thrissur"
      ],
      sourceUrl: "https://www.district.in/movies/magic-frames-jayashree-4k-dolby-atmos-west-nada-guruvayur-CD1054741",
      cityName: "Guruvayur",
      lat: 10.5939262,
      lng: 76.0378974,
      mapLocationVerified: true,
      locationSource: "Google Maps place listing: Magic Frames Jayashree, Guruvayur (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 1,
      screens: [
        "JAYASHREE"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09"
      ],
      lastSeen: "2026-12-06T12:27:31.717Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2154",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T19:30:00+05:30",
          date: "2026-12-06",
          time: "19:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "JAYASHREE",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 502,
          bookingUrl: "https://www.district.in/movies/magic-frames-jayashree-4k-dolby-atmos-west-nada-guruvayur-CD1054741",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:31.717Z",
          lastUpdatedAt: "2026-12-06T12:27:31.717Z"
        },
        {
          id: "dist-show-2155",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T22:30:00+05:30",
          date: "2026-12-06",
          time: "22:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "JAYASHREE",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 10500,
          lowestPrice: 105,
          currency: "INR",
          availableSeats: 223,
          bookingUrl: "https://www.district.in/movies/magic-frames-jayashree-4k-dolby-atmos-west-nada-guruvayur-CD1054741",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:31.717Z",
          lastUpdatedAt: "2026-12-06T12:27:31.717Z"
        }
      ]
    },
    {
      id: "dist-thr-1019544",
      name: "Mahalakshmi DreamBig Cinemas 4K Christie Laser Atmos, SH51, Ashtamichira",
      slug: "mahalakshmi-dreambig-cinemas-4k-christie-laser-atmos-sh51-ashtamichira",
      address: "SH51, Ashtamichira, Kerala 680731, India",
      pin: "680731",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "amballur",
      sourceHubs: [
        "amballur",
        "angamaly",
        "ashtamichira",
        "chalakudy",
        "irinjalakuda",
        "kalady",
        "kodungallur",
        "mala",
        "north-paravur",
        "thrissur"
      ],
      sourceUrl: "https://www.district.in/movies/mahalakshmi-dreambig-cinemas-4k-christie-laser-atmos-sh51-ashtamichira-CD1019544",
      cityName: "Ashtamichira",
      lat: 10.268672,
      lng: 76.2787048,
      mapLocationVerified: true,
      locationSource: "OpenStreetMap Nominatim way/953908671 (amenity=cinema, Mahalakshmi Theatre); Google Maps cross-check: Dreambig Mahalakshmi Cinemas (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "SCREEN 1",
        "SCREEN 2"
      ],
      sessionDates: [
        "2026-12-06"
      ],
      lastSeen: "2026-12-06T12:26:56.794Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2026",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12e3,
          lowestPrice: 120,
          currency: "INR",
          availableSeats: 51,
          bookingUrl: "https://www.district.in/movies/mahalakshmi-dreambig-cinemas-4k-christie-laser-atmos-sh51-ashtamichira-CD1019544",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:56.794Z",
          lastUpdatedAt: "2026-12-06T12:26:56.794Z"
        },
        {
          id: "dist-show-2025",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:15:00+05:30",
          date: "2026-12-06",
          time: "21:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12e3,
          lowestPrice: 120,
          currency: "INR",
          availableSeats: 106,
          bookingUrl: "https://www.district.in/movies/mahalakshmi-dreambig-cinemas-4k-christie-laser-atmos-sh51-ashtamichira-CD1019544",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:56.794Z",
          lastUpdatedAt: "2026-12-06T12:26:56.794Z"
        },
        {
          id: "dist-show-2027",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 12e3,
          lowestPrice: 120,
          currency: "INR",
          availableSeats: 118,
          bookingUrl: "https://www.district.in/movies/mahalakshmi-dreambig-cinemas-4k-christie-laser-atmos-sh51-ashtamichira-CD1019544",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:56.794Z",
          lastUpdatedAt: "2026-12-06T12:26:56.794Z"
        }
      ]
    },
    {
      id: "dist-thr-1053536",
      name: "Pauls Moviedom, Mala 4K Christie Real Laser, Dolby Atmos, Hugo Screen",
      slug: "pauls-moviedom-mala-4k-christie-real-laser-dolby-atmos-hugo-screen",
      address: "XV/691, Pauls Moviedom, C/O Ganga Movies, Mala, Thrissur, Kerala 680732, India",
      pin: "680732",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "amballur",
      sourceHubs: [
        "amballur",
        "angamaly",
        "ashtamichira",
        "chalakudy",
        "irinjalakuda",
        "kalady",
        "kodungallur",
        "mala",
        "north-paravur"
      ],
      sourceUrl: "https://www.district.in/movies/pauls-moviedom-mala-4k-christie-real-laser-dolby-atmos-hugo-screen-CD1053536",
      cityName: "Mala",
      lat: 10.238688,
      lng: 76.266564,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 2,
      screens: [
        "AMALA",
        "AMRITA"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:26:57.973Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2028",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AMRITA",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 59,
          bookingUrl: "https://www.district.in/movies/pauls-moviedom-mala-4k-christie-real-laser-dolby-atmos-hugo-screen-CD1053536",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:57.973Z",
          lastUpdatedAt: "2026-12-06T12:26:57.973Z"
        },
        {
          id: "dist-show-2030",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T20:00:00+05:30",
          date: "2026-12-06",
          time: "20:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AMALA",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 46,
          bookingUrl: "https://www.district.in/movies/pauls-moviedom-mala-4k-christie-real-laser-dolby-atmos-hugo-screen-CD1053536",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:57.973Z",
          lastUpdatedAt: "2026-12-06T12:26:57.973Z"
        },
        {
          id: "dist-show-2029",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:45:00+05:30",
          date: "2026-12-06",
          time: "21:45",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AMRITA",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 125,
          bookingUrl: "https://www.district.in/movies/pauls-moviedom-mala-4k-christie-real-laser-dolby-atmos-hugo-screen-CD1053536",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:57.973Z",
          lastUpdatedAt: "2026-12-06T12:26:57.973Z"
        },
        {
          id: "dist-show-2031",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:00:00+05:30",
          date: "2026-12-06",
          time: "23:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "AMALA",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 72,
          bookingUrl: "https://www.district.in/movies/pauls-moviedom-mala-4k-christie-real-laser-dolby-atmos-hugo-screen-CD1053536",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:57.973Z",
          lastUpdatedAt: "2026-12-06T12:26:57.973Z"
        }
      ]
    },
    {
      id: "dist-thr-1028879",
      name: "RH Dreambig Cinemas, Kakkassery Souk, Kunnamkulam",
      slug: "rh-dreambig-cinemas-kakkassery-souk-kunnamkulam",
      address: "RH Cinema, 4th Floor, Kakkassery Souk, Thrissur, Kunnamkulam, Kerala 680503, India",
      pin: "680503",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "choondal",
      sourceHubs: [
        "choondal",
        "edappal",
        "guruvayur",
        "kunnamkulam",
        "pattambi",
        "ponnani",
        "thrissur",
        "valanchery"
      ],
      sourceUrl: "https://www.district.in/movies/rh-dreambig-cinemas-kakkassery-souk-kunnamkulam-CD1028879",
      cityName: "Kunnamkulam",
      lat: 10.647434,
      lng: 76.0729,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 1,
      screens: [
        "SCREEN PARK 1"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-10"
      ],
      lastSeen: "2026-12-06T12:27:28.691Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2149",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T20:30:00+05:30",
          date: "2026-12-06",
          time: "20:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN PARK 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 223,
          bookingUrl: "https://www.district.in/movies/rh-dreambig-cinemas-kakkassery-souk-kunnamkulam-CD1028879",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:28.691Z",
          lastUpdatedAt: "2026-12-06T12:27:28.691Z"
        },
        {
          id: "dist-show-2150",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T23:15:00+05:30",
          date: "2026-12-06",
          time: "23:15",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN PARK 1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 186,
          bookingUrl: "https://www.district.in/movies/rh-dreambig-cinemas-kakkassery-souk-kunnamkulam-CD1028879",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:28.691Z",
          lastUpdatedAt: "2026-12-06T12:27:28.691Z"
        }
      ]
    },
    {
      id: "dist-thr-9557",
      name: "Savitha Movie Magic, Church Road, Thrissur",
      slug: "savitha-movie-magic-church-road-thrissur",
      address: "SH76, Kechery, Eranellur, Thrissur, Kerala 680501, India",
      pin: "680501",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "amballur",
      sourceHubs: [
        "amballur",
        "choondal",
        "edappal",
        "guruvayur",
        "kunnamkulam",
        "pattambi",
        "ponnani",
        "thrissur"
      ],
      sourceUrl: "https://www.district.in/movies/savitha-movie-magic-church-road-thrissur-CD9557",
      cityName: "Thrissur",
      lat: 10.6192101,
      lng: 76.1242727,
      mapLocationVerified: true,
      locationSource: "Google Maps place listing: Savitha Theatre 2K 3D, Kechery (2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 1,
      screens: [
        "SAVITHA"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07"
      ],
      lastSeen: "2026-12-06T12:27:00.815Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2033",
          movieId: "dist-mov-24",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SAVITHA",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 1e4,
          lowestPrice: 100,
          currency: "INR",
          availableSeats: 300,
          bookingUrl: "https://www.district.in/movies/savitha-movie-magic-church-road-thrissur-CD9557",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:27:00.815Z",
          lastUpdatedAt: "2026-12-06T12:27:00.815Z"
        }
      ]
    },
    {
      id: "dist-thr-3976",
      name: "Surabhi Movies 70 mm 4K RGB Laser 3D DOLBY, South Junction, Chalakudy",
      slug: "surabhi-movies-70-mm-4k-rgb-laser-3d-dolby-south-junction-chalakudy",
      address: "South Junction, South Chalakudy, Chalakudy, Thrissur, Kerala 680307, India",
      pin: null,
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "amballur",
      sourceHubs: [
        "amballur",
        "angamaly",
        "ashtamichira",
        "chalakudy",
        "irinjalakuda",
        "kalady",
        "kodungallur",
        "mala",
        "north-paravur",
        "thrissur"
      ],
      sourceUrl: "https://www.district.in/movies/surabhi-movies-70-mm-4k-rgb-laser-3d-dolby-south-junction-chalakudy-CD3976",
      cityName: "Chalakudy",
      lat: 10.301864,
      lng: 76.336328,
      mapLocationVerified: true,
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      screensCount: 2,
      screens: [
        "SCREEN 1 4K",
        "SCREEN 2 4K LASER"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08",
        "2026-12-17"
      ],
      lastSeen: "2026-12-06T12:26:52.449Z",
      formats: [
        "2k-digital"
      ],
      shows: [
        {
          id: "dist-show-2005",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T18:30:00+05:30",
          date: "2026-12-06",
          time: "18:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1 4K",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 102,
          bookingUrl: "https://www.district.in/movies/surabhi-movies-70-mm-4k-rgb-laser-3d-dolby-south-junction-chalakudy-CD3976",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:52.449Z",
          lastUpdatedAt: "2026-12-06T12:26:52.449Z"
        },
        {
          id: "dist-show-2006",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 1 4K",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 218,
          bookingUrl: "https://www.district.in/movies/surabhi-movies-70-mm-4k-rgb-laser-3d-dolby-south-junction-chalakudy-CD3976",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:52.449Z",
          lastUpdatedAt: "2026-12-06T12:26:52.449Z"
        },
        {
          id: "dist-show-2004",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T22:00:00+05:30",
          date: "2026-12-06",
          time: "22:00",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2 4K LASER",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 231,
          bookingUrl: "https://www.district.in/movies/surabhi-movies-70-mm-4k-rgb-laser-3d-dolby-south-junction-chalakudy-CD3976",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:26:52.449Z",
          lastUpdatedAt: "2026-12-06T12:26:52.449Z"
        }
      ]
    },
    {
      id: "dist-thr-24981",
      name: "Thavoos Theatre Kunnamkulam AC 2K 7.1 Dolby",
      slug: "thavoos-theatre-kunnamkulam-ac-2k-7-1-dolby",
      address: "Guruvayur Rd, Kunnamkulam, Kerala 680503, India",
      pin: "680503",
      district: "Thrissur",
      districtSlug: "thrissur",
      districtConfidence: "address",
      sourceHub: "sitemap-cinema-detail",
      sourceHubs: [
        "sitemap-cinema-detail"
      ],
      sourceUrl: "https://www.district.in/movies/thavoos-theatre-kunnamkulam-ac-2k-7-1-dolby-CD24981",
      cityName: "Kunnamkulam",
      lat: 10.648692,
      lng: 76.068969,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: null,
      screens: [],
      sessionDates: [],
      lastSeen: "2026-12-06T12:29:16.209Z",
      formats: [],
      shows: []
    },
    {
      id: "dist-thr-7488",
      name: "Aiswarya Athulya & Aiswarya Cineplex, Opp. Issacs Regency Hotel, Sultan Bathery",
      slug: "aiswarya-athulya-aiswarya-cineplex-opp-issacs-regency-hotel-sultan-bathery",
      address: "Opp. Issacs Regency Hotel, Sultan Bathery, Kerala 673592, India",
      pin: "673592",
      district: "Wayanad",
      districtSlug: "wayanad",
      districtConfidence: "address",
      sourceHub: "sitemap-cinema-detail",
      sourceHubs: [
        "sitemap-cinema-detail"
      ],
      sourceUrl: "https://www.district.in/movies/aiswarya-athulya-aiswarya-cineplex-opp-issacs-regency-hotel-sultan-bathery-CD7488",
      cityName: "Sultan Bathery",
      lat: 11.662653,
      lng: 76.255905,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: null,
      screens: [],
      sessionDates: [],
      lastSeen: "2026-12-06T12:29:11.058Z",
      formats: [],
      shows: []
    },
    {
      id: "dist-thr-1041567",
      name: "Jaithra Cinemas, Madiyur, Kalpetta",
      slug: "jaithra-cinemas-madiyur-kalpetta",
      address: "Silver Hills, Madiyur, Kalpetta, Kerala 673123, India",
      pin: "673123",
      district: "Wayanad",
      districtSlug: "wayanad",
      districtConfidence: "address",
      sourceHub: "kalpetta",
      sourceHubs: [
        "kalpetta",
        "mananthavady",
        "sultan-bathery",
        "wayanad"
      ],
      sourceUrl: "https://www.district.in/movies/jaithra-cinemas-madiyur-kalpetta-CD1041567",
      cityName: "Kalpetta",
      lat: 11.61824,
      lng: 76.083862,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: 3,
      screens: [
        "SCREEN 1 4K DTSX",
        "SCREEN 2 4K DTSX",
        "SCREEN 3 2K 7.1"
      ],
      sessionDates: [
        "2026-12-06",
        "2026-12-07",
        "2026-12-08"
      ],
      lastSeen: "2026-12-06T12:28:03.298Z",
      formats: [
        "2k-digital",
        "3d"
      ],
      shows: [
        {
          id: "dist-show-2235",
          movieId: "dist-mov-29",
          startsAt: "2026-12-06T20:30:00+05:30",
          date: "2026-12-06",
          time: "20:30",
          language: "Malayalam",
          format: "3D",
          formatRaw: "3D",
          formatSlug: "3d",
          screen: "SCREEN 1 4K DTSX",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 46,
          bookingUrl: "https://www.district.in/movies/jaithra-cinemas-madiyur-kalpetta-CD1041567",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:03.298Z",
          lastUpdatedAt: "2026-12-06T12:28:03.298Z"
        },
        {
          id: "dist-show-2233",
          movieId: "dist-mov-26",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 3 2K 7.1",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 153,
          bookingUrl: "https://www.district.in/movies/jaithra-cinemas-madiyur-kalpetta-CD1041567",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:03.298Z",
          lastUpdatedAt: "2026-12-06T12:28:03.298Z"
        },
        {
          id: "dist-show-2234",
          movieId: "dist-mov-27",
          startsAt: "2026-12-06T21:30:00+05:30",
          date: "2026-12-06",
          time: "21:30",
          language: "Malayalam",
          format: "2D",
          formatRaw: "2D",
          formatSlug: "2k-digital",
          screen: "SCREEN 2 4K DTSX",
          status: "selling",
          listingStatus: "active",
          priceFromPaise: 15e3,
          lowestPrice: 150,
          currency: "INR",
          availableSeats: 24,
          bookingUrl: "https://www.district.in/movies/jaithra-cinemas-madiyur-kalpetta-CD1041567",
          source: "district",
          dataQuality: "live",
          fetchedAt: "2026-12-06T12:28:03.298Z",
          lastUpdatedAt: "2026-12-06T12:28:03.298Z"
        }
      ]
    },
    {
      id: "dist-thr-1102646",
      name: "Mahaveer Cinema, Kalpetta",
      slug: "mahaveer-cinema-kalpetta",
      address: "Calicut Highway, Mandayapuram, Bengaluru, Kalpetta, Keralam 673121, India",
      pin: "673121",
      district: "Wayanad",
      districtSlug: "wayanad",
      districtConfidence: "address",
      sourceHub: "sitemap-cinema-detail",
      sourceHubs: [
        "sitemap-cinema-detail"
      ],
      sourceUrl: "https://www.district.in/movies/mahaveer-cinema-kalpetta-CD1102646",
      cityName: "Kalpetta",
      lat: 11.60535,
      lng: 76.084623,
      mapLocationVerified: false,
      locationSource: "District public listing (unverified)",
      locationVerificationStatus: "unverified",
      lastLocationVerifiedAt: null,
      screensCount: null,
      screens: [],
      sessionDates: [],
      lastSeen: "2026-12-06T12:29:02.704Z",
      formats: [],
      shows: []
    }
  ],
  stats: {
    cities: 14,
    districtsCovered: 13,
    movies: 24,
    theatres: 111,
    shows: 428,
    activeShows: 416,
    staleShows: 12,
    pricedShows: 428
  }
};

// packages/providers/src/districtSnapshot.ts
var snapshot = district_snapshot_default;
var CITY_SLUG_ALIASES = {
  kochi: "ernakulam",
  cochin: "ernakulam",
  trivandrum: "thiruvananthapuram",
  calicut: "kozhikode",
  alleppey: "alappuzha",
  trichur: "thrissur",
  quilon: "kollam",
  palghat: "palakkad",
  cannanore: "kannur"
};
var TWENTY_FOUR_HOURS_MS = 24 * 36e5;
function normalizeCitySlug(value) {
  const slug = String(value ?? "").trim().toLowerCase().replace(/\s+/g, "-");
  return CITY_SLUG_ALIASES[slug] ?? slug;
}
var SNAPSHOT_GENERATED_AT = snapshot.generatedAt;
var SNAPSHOT_SOURCE = snapshot.source;
var SNAPSHOT_ATTRIBUTION = snapshot.attribution;
var SNAPSHOT_STATS = snapshot.stats;
var SNAPSHOT_TMDB_IDS = Object.fromEntries(
  snapshot.movies.filter((movie) => movie.tmdbId).map((movie) => [movie.id, movie.tmdbId])
);
function hasDistrictSnapshot() {
  return snapshot.theatres.length > 0 && snapshot.movies.length > 0;
}
function isDefaultVisibleShow(show, nowMs = Date.now()) {
  const isStale = show.listingStatus === "stale" || show.status === "stale";
  if (!isStale) return true;
  const ts = Date.parse(show.fetchedAt || show.lastUpdatedAt || "");
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts <= TWENTY_FOUR_HOURS_MS;
}
function latestUpdate(theatre) {
  return theatre.shows.reduce(
    (latest, show) => (show.fetchedAt || show.lastUpdatedAt) > latest ? show.fetchedAt || show.lastUpdatedAt : latest,
    theatre.lastSeen || snapshot.generatedAt
  );
}
function toShowStatus(status) {
  if (status === "fast_filling" || status === "sold_out" || status === "cancelled" || status === "scheduled" || status === "selling") {
    return status;
  }
  return "selling";
}
function toTheatre(theatre, shows = theatre.shows) {
  const visibleShows = shows.filter((s) => isDefaultVisibleShow(s));
  return {
    id: theatre.id,
    name: theatre.name,
    slug: theatre.slug,
    address: theatre.address,
    pin: theatre.pin ?? null,
    district: theatre.district,
    districtSlug: theatre.districtSlug,
    districtConfidence: theatre.districtConfidence ?? null,
    sourceHub: theatre.sourceHub ?? null,
    sourceHubs: theatre.sourceHubs ?? [],
    sourceUrl: theatre.sourceUrl ?? null,
    screensCount: theatre.screensCount ?? null,
    screens: theatre.screens ?? [],
    sessionDates: theatre.sessionDates ?? [],
    lastSeen: theatre.lastSeen ?? snapshot.generatedAt,
    regionId: `reg-${theatre.districtSlug}`,
    lat: theatre.lat,
    lng: theatre.lng,
    mapLocationVerified: hasVerifiedTheatreLocation({
      lat: theatre.lat,
      lng: theatre.lng,
      locationSource: theatre.locationSource,
      locationVerificationStatus: theatre.locationVerificationStatus,
      lastLocationVerifiedAt: theatre.lastLocationVerifiedAt
    }),
    locationSource: theatre.locationSource ?? null,
    locationVerificationStatus: theatre.locationVerificationStatus ?? "unverified",
    lastLocationVerifiedAt: theatre.lastLocationVerifiedAt ?? null,
    formats: theatre.formats,
    soundSystems: [],
    facilities: [],
    verified: false,
    dataQuality: "live",
    source: "district",
    lastUpdatedAt: latestUpdate(theatre),
    shows: visibleShows.map((show) => ({
      id: show.id,
      movieId: show.movieId,
      theatreId: theatre.id,
      startsAt: show.startsAt,
      date: show.date ?? show.startsAt.slice(0, 10),
      time: show.time ?? show.startsAt.slice(11, 16),
      format: show.formatRaw || show.format,
      formatRaw: show.formatRaw ?? show.format ?? null,
      formatSlug: show.formatSlug ?? null,
      screen: show.screen ?? null,
      language: show.language,
      status: toShowStatus(show.status),
      listingStatus: show.listingStatus ?? (show.status === "stale" ? "stale" : "active"),
      priceFromPaise: show.priceFromPaise,
      lowestPrice: show.lowestPrice ?? (show.priceFromPaise > 0 ? show.priceFromPaise / 100 : null),
      currency: show.currency ?? "INR",
      availableSeats: show.availableSeats,
      bookingUrl: show.bookingUrl ?? theatre.sourceUrl ?? null,
      source: show.source,
      fetchedAt: show.fetchedAt ?? show.lastUpdatedAt,
      lastUpdatedAt: show.lastUpdatedAt,
      dataQuality: "live"
    }))
  };
}
function toMovie(movie) {
  return {
    id: movie.id,
    title: movie.title,
    rawTitles: movie.rawTitles ?? [movie.title],
    slug: movie.slug,
    synopsis: movie.synopsis,
    languages: movie.languages,
    genres: movie.genres,
    ...movie.certification ? { certification: movie.certification } : {},
    status: movie.status,
    dataQuality: "live",
    source: "district",
    lastUpdatedAt: movie.lastUpdatedAt,
    ...movie.tmdbId ? { tmdbId: movie.tmdbId } : {},
    ...movie.posterUrl ? { posterUrl: movie.posterUrl } : {},
    ...movie.runtimeMinutes ? { runtimeMinutes: movie.runtimeMinutes } : {},
    ...movie.releaseDate ? { releaseDate: movie.releaseDate } : {},
    ...movie.releaseYear !== void 0 ? { releaseYear: movie.releaseYear } : {},
    ...movie.cast?.length ? { cast: movie.cast } : {},
    ...typeof movie.voteAverage === "number" ? { voteAverage: movie.voteAverage } : {},
    ...typeof movie.voteCount === "number" ? { voteCount: movie.voteCount } : {},
    ...movie.ratingSource ? { ratingSource: movie.ratingSource } : {}
  };
}
function snapshotCoverage() {
  const cities = snapshot.cities.map((c) => ({
    slug: c.slug,
    name: c.name,
    district: c.district,
    theatresCount: c.theatresCount ?? snapshot.theatres.filter((t) => t.districtSlug === c.slug).length,
    filmsCount: c.filmsCount ?? 0,
    showsCount: c.showsCount ?? 0,
    activeShowsCount: c.activeShowsCount ?? 0
  }));
  return {
    source: "district",
    sourceLabel: "District by Zomato",
    generatedAt: snapshot.generatedAt,
    attribution: snapshot.attribution,
    coverage: snapshot.coverage ?? {
      hubsDiscovered: 0,
      hubsRead: 0,
      hubsFailed: 0,
      theatres: snapshot.stats.theatres,
      films: snapshot.stats.movies,
      shows: snapshot.stats.shows,
      activeShows: snapshot.stats.activeShows ?? snapshot.stats.shows,
      staleShows: snapshot.stats.staleShows ?? 0,
      lastRunAt: snapshot.generatedAt,
      unmappedFormats: [],
      unassignedDistrictsCount: 0,
      gatesPassed: true
    },
    stats: snapshot.stats,
    districts: cities
  };
}
function snapshotCities() {
  return snapshot.cities;
}
function snapshotMovies() {
  if (!hasDistrictSnapshot()) return [];
  return snapshot.movies.map(toMovie);
}
function snapshotMovieById(id) {
  const movie = snapshot.movies.find((entry) => entry.id === id);
  return movie ? toMovie(movie) : null;
}
function snapshotMoviesForCity(citySlug) {
  const city = normalizeCitySlug(citySlug);
  if (!snapshot.cities.some((entry) => entry.slug === city)) return null;
  const movieIds = /* @__PURE__ */ new Set();
  for (const theatre of snapshot.theatres) {
    if (theatre.districtSlug !== city) continue;
    for (const show of theatre.shows) {
      if (isDefaultVisibleShow(show)) movieIds.add(show.movieId);
    }
  }
  const movies = snapshot.movies.filter((movie) => movieIds.has(movie.id)).map(toMovie);
  return movies.sort((left, right) => left.title.localeCompare(right.title));
}
function snapshotTheatresForRegion(regionSlug) {
  const city = normalizeCitySlug(regionSlug);
  if (!snapshot.cities.some((entry) => entry.slug === city)) return null;
  const theatres = snapshot.theatres.filter((theatre) => theatre.districtSlug === city);
  return theatres.map((theatre) => toTheatre(theatre));
}
function snapshotAllTheatres() {
  return snapshot.theatres.map((theatre) => toTheatre(theatre));
}
function snapshotDistrictPage(citySlug) {
  const slug = normalizeCitySlug(citySlug);
  const cityEntry = snapshot.cities.find((entry) => entry.slug === slug);
  if (!cityEntry) return null;
  const rawTheatres = snapshot.theatres.filter((t) => t.districtSlug === slug);
  const theatres = rawTheatres.map((t) => toTheatre(t)).sort((a, b) => a.name.localeCompare(b.name));
  const movieIds = /* @__PURE__ */ new Set();
  const dateSet = /* @__PURE__ */ new Set();
  const langSet = /* @__PURE__ */ new Set();
  const formatSet = /* @__PURE__ */ new Set();
  for (const t of theatres) {
    for (const s of t.shows) {
      movieIds.add(s.movieId);
      if (s.date) dateSet.add(s.date);
      if (s.language) langSet.add(s.language);
      if (s.formatRaw || s.format) formatSet.add(s.formatRaw || s.format);
    }
  }
  const movies = snapshot.movies.filter((m) => movieIds.has(m.id)).map(toMovie).sort((a, b) => a.title.localeCompare(b.title));
  return {
    district: cityEntry.district,
    districtSlug: cityEntry.slug,
    hasListedTheatres: theatres.length > 0,
    theatres,
    movies,
    dates: [...dateSet].sort(),
    languages: [...langSet].sort(),
    formats: [...formatSet].sort(),
    nearestTheatres: theatres.length === 0 ? cityEntry.nearestTheatres ?? [] : [],
    coverage: snapshotCoverage(),
    generatedAt: snapshot.generatedAt
  };
}
function snapshotTheatresForCityMovie(citySlug, movieSlug, date) {
  const city = normalizeCitySlug(citySlug);
  if (!snapshot.cities.some((entry) => entry.slug === city)) return null;
  const movie = snapshot.movies.find((entry) => entry.slug === movieSlug || entry.id === movieSlug);
  if (!movie) return [];
  return snapshot.theatres.filter((theatre) => theatre.districtSlug === city).map((theatre) => {
    const shows = theatre.shows.filter(
      (show) => show.movieId === movie.id && isDefaultVisibleShow(show) && (!date || show.startsAt.slice(0, 10) === date)
    );
    return shows.length ? toTheatre(theatre, shows) : null;
  }).filter((theatre) => Boolean(theatre)).sort((left, right) => left.name.localeCompare(right.name));
}
function snapshotShowById(showId) {
  for (const theatre of snapshot.theatres) {
    const show = theatre.shows.find((entry) => entry.id === showId);
    if (show) return { show: toTheatre(theatre, [show]).shows[0], theatre: toTheatre(theatre, []) };
  }
  return null;
}
function snapshotTheatreBySlug(slug) {
  const theatre = snapshot.theatres.find((entry) => entry.slug === slug || entry.id === slug);
  return theatre ? toTheatre(theatre) : null;
}
function snapshotTheatresForMovie(movieSlugOrId) {
  if (!hasDistrictSnapshot()) return { dates: [], languages: [], theatres: [] };
  const movie = snapshot.movies.find((entry) => entry.slug === movieSlugOrId || entry.id === movieSlugOrId);
  if (!movie) return { dates: [], languages: [], theatres: [] };
  const districtBySlug = new Map(snapshot.cities.map((city) => [city.slug, city.district]));
  const dateSet = /* @__PURE__ */ new Set();
  const langSet = /* @__PURE__ */ new Set();
  const theatres = snapshot.theatres.map((theatre) => {
    const shows = theatre.shows.filter((show) => show.movieId === movie.id && isDefaultVisibleShow(show)).sort((left, right) => left.startsAt.localeCompare(right.startsAt));
    if (!shows.length) return null;
    for (const show of shows) {
      if (show.startsAt) dateSet.add(show.startsAt.slice(0, 10));
      if (show.language) langSet.add(show.language);
    }
    const district = districtBySlug.get(theatre.districtSlug) ?? theatre.district ?? (theatre.districtSlug ? theatre.districtSlug.charAt(0).toUpperCase() + theatre.districtSlug.slice(1) : "Kerala");
    return { ...toTheatre(theatre, shows), district };
  }).filter((theatre) => Boolean(theatre)).sort((left, right) => left.district.localeCompare(right.district) || left.name.localeCompare(right.name));
  return {
    dates: [...dateSet].sort(),
    languages: [...langSet].sort(),
    theatres
  };
}

// packages/providers/src/demo.ts
var demoRegion = { id: "reg-kochi", state: "Kerala", district: "Ernakulam", city: "Kochi", slug: "kochi", lat: 9.9312, lng: 76.2673, isActive: true };
var districtMapCenters = {
  alappuzha: [9.4981, 76.3388],
  ernakulam: [9.9816, 76.2999],
  idukki: [9.9189, 77.1025],
  kannur: [11.8745, 75.3704],
  kasaragod: [12.4996, 74.9869],
  kollam: [8.8932, 76.6141],
  kottayam: [9.5916, 76.5222],
  kozhikode: [11.2588, 75.7804],
  malappuram: [11.051, 76.0711],
  palakkad: [10.7867, 76.6548],
  pathanamthitta: [9.2648, 76.787],
  thiruvananthapuram: [8.5241, 76.9366],
  thrissur: [10.5276, 76.2144],
  wayanad: [11.6854, 76.132]
};
function getDistrictMapCenter(value) {
  const key = (value ?? "").trim().toLowerCase().replaceAll(" ", "-");
  return districtMapCenters[key === "kochi" ? "ernakulam" : key] ?? [demoRegion.lat, demoRegion.lng];
}
var demoMovies = [
  MovieSchema.parse({ id: "mov-rekhachithram", title: "Rekhachithram", slug: "rekhachithram", synopsis: "A mystery unfolds through a forgotten reel and the stories hidden inside it.", runtimeMinutes: 138, certification: "UA", languages: ["Malayalam"], genres: ["Drama", "Mystery"], posterUrl: "/posters/rekhachithram.jpg", popularity: 94, voteAverage: 8.1, status: "now_showing", dataQuality: "demo", source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() }),
  MovieSchema.parse({ id: "mov-bhoothaddam", title: "Bhoothaddam Bhaskar Narayana", slug: "bhoothaddam-bhaskar-narayana", synopsis: "A sharp-eyed investigator follows a trail that no one else can see.", runtimeMinutes: 122, certification: "UA", languages: ["Malayalam"], genres: ["Mystery", "Thriller"], posterUrl: "/posters/bhoothaddam.jpg", popularity: 87, voteAverage: 7.8, status: "now_showing", dataQuality: "demo", source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() }),
  MovieSchema.parse({ id: "mov-vaazha", title: "Vaazha", slug: "vaazha", synopsis: "A warm comedy about friendship, family and finding your own pace.", runtimeMinutes: 125, certification: "UA", languages: ["Malayalam"], genres: ["Comedy", "Drama"], posterUrl: "/posters/vaazha.jpg", popularity: 82, voteAverage: 7.6, status: "now_showing", dataQuality: "demo", source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() }),
  MovieSchema.parse({ id: "mov-last-voyage", title: "The Last Voyage", slug: "the-last-voyage", synopsis: "An impossible journey becomes a last chance to come home.", runtimeMinutes: null, certification: "UA", languages: ["English"], genres: ["Adventure", "Sci-fi"], posterUrl: "/posters/last-voyage.jpg", popularity: 91, voteAverage: 8.4, status: "now_showing", dataQuality: "demo", source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() }),
  MovieSchema.parse({ id: "mov-upcoming-1", title: "L2: Empuraan", slug: "l2-empuraan", synopsis: "The sequel continues the saga of Stephen Nedumpally and his empire.", runtimeMinutes: 170, certification: "UA", languages: ["Malayalam"], genres: ["Action", "Thriller"], posterUrl: "/posters/upcoming-l2.jpg", popularity: 99, voteAverage: 8.5, status: "upcoming", dataQuality: "demo", source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() }),
  MovieSchema.parse({ id: "mov-upcoming-2", title: "Vishwambhara", slug: "vishwambhara", synopsis: "A fantasy drama set in a mythical world of gods and demons.", runtimeMinutes: 165, certification: "UA", languages: ["Telugu", "Malayalam"], genres: ["Fantasy", "Drama"], posterUrl: "/posters/upcoming-vishwambhara.jpg", popularity: 96, voteAverage: 8.2, status: "upcoming", dataQuality: "demo", source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() }),
  MovieSchema.parse({ id: "mov-upcoming-3", title: "Devara: Part 2", slug: "devara-part-2", synopsis: "The coast awaits the return of its fiercest protector.", runtimeMinutes: 175, certification: "UA", languages: ["Telugu", "Malayalam"], genres: ["Action", "Drama"], posterUrl: "/posters/upcoming-devara2.jpg", popularity: 94, voteAverage: 8.3, status: "upcoming", dataQuality: "demo", source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() }),
  MovieSchema.parse({ id: "mov-upcoming-4", title: "Thug Life", slug: "thug-life", synopsis: "A crime saga following the rise of a reluctant don.", runtimeMinutes: 160, certification: "A", languages: ["Tamil", "Malayalam"], genres: ["Crime", "Action"], posterUrl: "/posters/upcoming-thug-life.jpg", popularity: 92, voteAverage: 8.1, status: "upcoming", dataQuality: "demo", source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() }),
  MovieSchema.parse({ id: "mov-upcoming-5", title: "Suriya 44", slug: "suriya-44", synopsis: "A high-stakes thriller from the actor-producer duo.", runtimeMinutes: 155, certification: "UA", languages: ["Tamil", "Malayalam"], genres: ["Thriller", "Action"], posterUrl: "/posters/upcoming-suriya44.jpg", popularity: 90, voteAverage: 8, status: "upcoming", dataQuality: "demo", source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() }),
  MovieSchema.parse({ id: "mov-upcoming-6", title: "Coolie", slug: "coolie", synopsis: "A mass entertainer about a coolie who becomes a legend.", runtimeMinutes: 162, certification: "UA", languages: ["Tamil", "Malayalam"], genres: ["Action", "Drama"], posterUrl: "/posters/upcoming-coolie.jpg", popularity: 93, voteAverage: 8.4, status: "upcoming", dataQuality: "demo", source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() }),
  MovieSchema.parse({ id: "mov-upcoming-7", title: "Good Bad Ugly", slug: "good-bad-ugly", synopsis: "Three fates collide in a town where nothing is as it seems.", runtimeMinutes: 158, certification: "UA", languages: ["Tamil", "Malayalam"], genres: ["Comedy", "Thriller"], posterUrl: "/posters/upcoming-good-bad-ugly.jpg", popularity: 89, voteAverage: 7.9, status: "upcoming", dataQuality: "demo", source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() }),
  MovieSchema.parse({ id: "mov-upcoming-8", title: "Viduthalai Part 2", slug: "viduthalai-part-2", synopsis: "The struggle continues in the second chapter.", runtimeMinutes: 168, certification: "A", languages: ["Tamil", "Malayalam"], genres: ["Drama", "Action"], posterUrl: "/posters/upcoming-viduthalai2.jpg", popularity: 88, voteAverage: 8.2, status: "upcoming", dataQuality: "demo", source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() }),
  MovieSchema.parse({ id: "mov-upcoming-9", title: "Kanguva 2", slug: "kanguva-2", synopsis: "The warrior returns in this epic sequel.", runtimeMinutes: 172, certification: "UA", languages: ["Tamil", "Malayalam"], genres: ["Fantasy", "Action"], posterUrl: "/posters/upcoming-kanguva2.jpg", popularity: 86, voteAverage: 7.7, status: "upcoming", dataQuality: "demo", source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() }),
  MovieSchema.parse({ id: "mov-upcoming-10", title: "Indian 3", slug: "indian-3", synopsis: "Senapathy wages war on corruption once more.", runtimeMinutes: 166, certification: "UA", languages: ["Tamil", "Malayalam"], genres: ["Action", "Drama"], posterUrl: "/posters/upcoming-indian3.jpg", popularity: 85, voteAverage: 7.6, status: "upcoming", dataQuality: "demo", source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() })
];
function dailyRankedDemoMovies(now = /* @__PURE__ */ new Date()) {
  const dayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const daySeed = dayStr.split("-").reduce((acc, part) => acc + Number(part), 0);
  return demoMovies.map((movie, idx) => ({ movie, score: (movie.popularity ?? 80) + (daySeed + idx * 7) % 15 })).sort((a, b) => b.score - a.score).map((entry) => entry.movie);
}
var theatreSpecs = [
  { name: "PVR Lulu Mall", area: "Edappally, Kochi, Kerala", lat: 10.027913, lng: 76.3081097, imageUrl: "/theatres/pvr-logo.jpg", formats: ["4DX", "4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"] },
  { name: "Cinepolis Centre Square", area: "MG Road, Kochi, Kerala", lat: 9.9778722, lng: 76.2831639, imageUrl: "/theatres/cinepolis-logo.jpg", formats: ["IMAX", "4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"] },
  { name: "Shenoys Theatre", area: "MG Road, Kochi, Kerala", lat: 9.9774835, lng: 76.2841154, imageUrl: "/theatres/shenoys-real.jpg", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"] },
  { name: "Vanitha Vineetha", area: "Edappally, Kochi, Kerala", lat: 10.0308958484, lng: 76.3098943102, imageUrl: "/theatres/vanitha-badge.svg", formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos", "DTS:X"] },
  { name: "EVM Dolby Cinema", area: "Fort Kochi, Kochi, Kerala", lat: 9.9658, lng: 76.2421, imageUrl: "/theatres/evm-dolby-badge.svg", formats: ["Dolby Vision", "4K RGB Laser"], soundSystems: ["Dolby Atmos"] },
  { name: "Padma & Sangeetha", area: "MG Road, Kochi, Kerala", lat: 9.9817, lng: 76.2825, imageUrl: "/theatres/padma-real.jpg", formats: ["4K RGB Laser", "EPIQ", "2K Digital"], soundSystems: ["DTS:X", "Auro 11.1", "Dolby 5.1"] }
];
var districtTheatresMap = {
  kollam: [
    { name: "RP Mall Carnival Cinemas", area: "Chinnakada, Kollam, Kerala", lat: 8.8896, lng: 76.5859, formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"], basePrice: 170 },
    { name: "Dhanya & Remya Theatres", area: "Chinnakada, Kollam, Kerala", lat: 8.8914, lng: 76.6036, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Auro 11.1", "Dolby Atmos"], basePrice: 140 },
    { name: "Seema Cineplex", area: "Pathanapuram, Kollam, Kerala", lat: 9.0931, lng: 76.859, formats: ["4K RGB Laser", "3D"], soundSystems: ["DTS:X", "Dolby 7.1"], basePrice: 130 },
    { name: "GMAX Cinemas", area: "Kottarakkara, Kollam, Kerala", lat: 8.9974, lng: 76.7757, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 150 }
  ],
  thiruvananthapuram: [
    { name: "PVR Lulu Mall Trivandrum", area: "Akkulam, Thiruvananthapuram, Kerala", lat: 8.5153, lng: 76.8986, imageUrl: "/theatres/pvr-logo.jpg", formats: ["IMAX", "4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"], basePrice: 210 },
    { name: "Ariesplex SL Cinemas", area: "Thampanoor, Thiruvananthapuram, Kerala", lat: 8.4875, lng: 76.9525, formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"], basePrice: 160 },
    { name: "New Theatre", area: "Thampanoor, Thiruvananthapuram, Kerala", lat: 8.4864, lng: 76.9511, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 140 },
    { name: "SP Cinemas", area: "Peyad, Thiruvananthapuram, Kerala", lat: 8.5082, lng: 77.0189, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Auro 11.1", "Dolby 7.1"], basePrice: 130 }
  ],
  kozhikode: [
    { name: "Palaxi Cinemas HiLITE", area: "HiLITE Mall, Kozhikode, Kerala", lat: 11.2546, lng: 75.8246, imageUrl: "/theatres/palaxi-logo.jpg", formats: ["EPIQ", "4K RGB Laser", "3D"], soundSystems: ["Dolby Atmos"], basePrice: 200 },
    { name: "Cinepolis Gokulam Galleria", area: "Arayidathupalam, Kozhikode, Kerala", lat: 11.2586, lng: 75.7931, imageUrl: "/theatres/cinepolis-logo.jpg", formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"], basePrice: 180 },
    { name: "E Max Cinemas", area: "Velliparamba, Kozhikode, Kerala", lat: 11.2701, lng: 75.8442, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 150 },
    { name: "Crown Theatre", area: "SM Street, Kozhikode, Kerala", lat: 11.252, lng: 75.7795, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby 7.1"], basePrice: 130 }
  ],
  thrissur: [
    { name: "Palaxi Cinemas HiLITE Thrissur", area: "Kuttanellur, Thrissur, Kerala", lat: 10.4958, lng: 76.2571, imageUrl: "/theatres/palaxi-logo.jpg", formats: ["EPIQ", "4K RGB Laser", "3D"], soundSystems: ["Dolby Atmos"], basePrice: 190 },
    { name: "INOX Sobha City Mall", area: "Puzhakkal, Thrissur, Kerala", lat: 10.5504, lng: 76.1838, imageUrl: "/theatres/pvr-logo.jpg", formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"], basePrice: 180 },
    { name: "Jos Theatre", area: "Swaraj Round, Thrissur, Kerala", lat: 10.5224, lng: 76.2155, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 140 },
    { name: "Shivadam Cinemas", area: "Mala, Thrissur, Kerala", lat: 10.456, lng: 76.213, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 130 }
  ],
  kottayam: [
    { name: "Anaswara & Abhilash", area: "TB Road, Kottayam, Kerala", lat: 9.5896, lng: 76.5201, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"], basePrice: 150 },
    { name: "Dhanya & Remya Kottayam", area: "Shastri Road, Kottayam, Kerala", lat: 9.5867, lng: 76.5213, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Auro 11.1", "Dolby Atmos"], basePrice: 140 },
    { name: "Aasha Cinemas", area: "Kottayam, Kerala", lat: 9.591, lng: 76.528, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 130 }
  ],
  alappuzha: [
    { name: "Pan Cinemas", area: "Kaichoondi, Alappuzha, Kerala", lat: 9.5141, lng: 76.3389, formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 160 },
    { name: "Kairali Sree Theatre", area: "Cullen Road, Alappuzha, Kerala", lat: 9.492, lng: 76.3335, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby 7.1"], basePrice: 130 },
    { name: "Raiban Cine House", area: "Vellakinar, Alappuzha, Kerala", lat: 9.4906, lng: 76.3374, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 140 }
  ],
  kannur: [
    { name: "Cinepolis Secura Centre", area: "Thavakkara, Kannur, Kerala", lat: 11.865, lng: 75.4091, imageUrl: "/theatres/cinepolis-logo.jpg", formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 170 },
    { name: "Savitha Film City", area: "Thana, Kannur, Kerala", lat: 11.8726, lng: 75.3713, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"], basePrice: 150 },
    { name: "Sagara Cinemas", area: "Payyanur, Kannur, Kerala", lat: 12.1065, lng: 75.2045, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 130 }
  ],
  palakkad: [
    { name: "Sathya Movie House", area: "Court Road, Palakkad, Kerala", lat: 10.7751, lng: 76.6536, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 140 },
    { name: "Priya & Priyadarshini", area: "GB Road, Palakkad, Kerala", lat: 10.7775, lng: 76.6537, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby 7.1"], basePrice: 130 },
    { name: "Aroma Cinemas", area: "Parakkunnam, Palakkad, Kerala", lat: 10.7834, lng: 76.6521, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 135 }
  ],
  malappuram: [
    { name: "Mall of Joy Cineplex", area: "Down Hill, Malappuram, Kerala", lat: 11.0402, lng: 76.0824, formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 160 },
    { name: "Naveen Cinemas", area: "Perinthalmanna, Malappuram, Kerala", lat: 10.975, lng: 76.23, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 140 },
    { name: "Kairali Sree Manjeri", area: "Manjeri, Malappuram, Kerala", lat: 11.1206, lng: 76.114, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby 7.1"], basePrice: 130 }
  ],
  kasaragod: [
    { name: "Kaveri Cineplex", area: "Kanhangad, Kasaragod, Kerala", lat: 12.3094, lng: 75.0961, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 140 },
    { name: "Mehboob Theatre", area: "Bank Road, Kasaragod, Kerala", lat: 12.503, lng: 74.9902, formats: ["2K Digital"], soundSystems: ["Dolby 7.1"], basePrice: 120 }
  ],
  idukki: [
    { name: "Aishwarya Cineplex", area: "Thodupuzha, Idukki, Kerala", lat: 9.892, lng: 76.722, formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 150 },
    { name: "Aashirvad Cineplexx", area: "Thodupuzha, Idukki, Kerala", lat: 9.891, lng: 76.7075, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 140 }
  ],
  pathanamthitta: [
    { name: "Trinity Movie Magic", area: "Central Junction, Pathanamthitta, Kerala", lat: 9.2646, lng: 76.7893, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 150 },
    { name: "Jacobs Multiplex", area: "Thiruvalla, Pathanamthitta, Kerala", lat: 9.3835, lng: 76.5741, formats: ["4K RGB Laser", "3D"], soundSystems: ["Dolby Atmos", "Dolby 7.1"], basePrice: 160 }
  ],
  wayanad: [
    { name: "Mint Mall Cineplex", area: "Kalpetta, Wayanad, Kerala", lat: 11.6106, lng: 76.0822, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 150 },
    { name: "Jaithra Theatre", area: "Kalpetta, Wayanad, Kerala", lat: 11.618, lng: 76.0839, formats: ["2K Digital"], soundSystems: ["Dolby 7.1"], basePrice: 120 }
  ]
};
function buildTheatresForSpecs(specs, region) {
  const now = /* @__PURE__ */ new Date();
  const updated = new Date(Date.now() - 4 * 6e4).toISOString();
  const dateFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });
  const days = Array.from({ length: 5 }, (_, offset) => dateFmt.format(new Date(now.getTime() + offset * 864e5)));
  return specs.map((spec, index) => TheatreSchema.parse({
    id: `thr-${region.slug}-${index + 1}`,
    name: spec.name,
    slug: spec.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    address: spec.area,
    regionId: region.id,
    lat: spec.lat ?? region.lat,
    lng: spec.lng ?? region.lng,
    mapLocationVerified: spec.lat != null && spec.lng != null,
    rating: 4.1 + index % 5 / 10,
    imageUrl: spec.imageUrl,
    formats: spec.formats,
    soundSystems: spec.soundSystems,
    facilities: ["Parking", "F&B", index % 2 ? "Wheelchair access" : "Recliner"],
    verified: index !== 2,
    dataQuality: "demo",
    source: "demo",
    lastUpdatedAt: updated,
    shows: days.flatMap(
      (day, dayIndex) => [10, 13, 16, 19].flatMap(
        (hour, showIndex) => demoMovies.map((movie, movieIndex) => ({
          id: `show-${region.slug}-${index}-${dayIndex}-${showIndex}-${movieIndex}`,
          movieId: movie.id,
          theatreId: `thr-${region.slug}-${index + 1}`,
          startsAt: `${day}T${String(hour).padStart(2, "0")}:15:00+05:30`,
          format: spec.formats[showIndex % spec.formats.length],
          soundSystem: spec.soundSystems[showIndex % spec.soundSystems.length],
          language: movie.languages[0],
          status: showIndex === 3 ? "fast_filling" : "selling",
          priceFromPaise: ((spec.basePrice ?? 120) + index * 10 + showIndex * 10 + movieIndex * 20) * 100,
          availableSeats: 24 + (index + dayIndex + 1) * 13 % 70,
          source: "demo",
          lastUpdatedAt: updated,
          dataQuality: "demo"
        }))
      )
    )
  }));
}
function createDistrictTheatres(region) {
  const live = snapshotTheatresForRegion(region.slug);
  if (live && live.length) return live;
  const key = region.slug.toLowerCase();
  if (key === "ernakulam" || key === "kochi") return createDemoTheatres();
  const specs = districtTheatresMap[key];
  if (specs?.length) return buildTheatresForSpecs(specs, region);
  return createDemoTheatres();
}
function createDemoTheatres() {
  const now = /* @__PURE__ */ new Date();
  const updated = new Date(Date.now() - 4 * 6e4).toISOString();
  const dateFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });
  const days = Array.from({ length: 5 }, (_, offset) => dateFmt.format(new Date(now.getTime() + offset * 864e5)));
  return theatreSpecs.map((spec, index) => TheatreSchema.parse({
    id: `thr-${index + 1}`,
    name: spec.name,
    slug: spec.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    address: spec.area,
    regionId: demoRegion.id,
    lat: spec.lat ?? demoRegion.lat + index * 6e-3,
    lng: spec.lng ?? demoRegion.lng + index * 5e-3,
    mapLocationVerified: spec.lat != null && spec.lng != null,
    rating: 4.1 + index % 5 / 10,
    imageUrl: spec.imageUrl,
    formats: spec.formats,
    soundSystems: spec.soundSystems,
    facilities: ["Parking", "F&B", index % 2 ? "Wheelchair access" : "Recliner"],
    verified: index !== 2,
    dataQuality: "demo",
    source: "demo",
    lastUpdatedAt: updated,
    shows: days.flatMap(
      (day, dayIndex) => [10, 13, 16, 19].flatMap(
        (hour, showIndex) => demoMovies.map((movie, movieIndex) => ({
          id: `show-${index}-${dayIndex}-${showIndex}-${movieIndex}`,
          movieId: movie.id,
          theatreId: `thr-${index + 1}`,
          startsAt: `${day}T${String(hour).padStart(2, "0")}:15:00+05:30`,
          format: spec.formats[showIndex % spec.formats.length],
          soundSystem: spec.soundSystems[showIndex % spec.soundSystems.length],
          language: movie.languages[0],
          status: showIndex === 3 ? "fast_filling" : "selling",
          priceFromPaise: (120 + index * 20 + showIndex * 10 + movieIndex * 20) * 100,
          availableSeats: 24 + (index + dayIndex + 1) * 13 % 70,
          source: "demo",
          lastUpdatedAt: updated,
          dataQuality: "demo"
        }))
      )
    )
  }));
}

// packages/providers/src/data/imdb-ids.json
var imdb_ids_default = {
  "Mayan: Beyond the Shadows": "tt40919730",
  "O.M: Operation Mole": "tt34515768",
  "Hail Mary": "tt44090225",
  Ramayana: "tt27988879",
  "Cosmic Samson": "tt39139918",
  Prempaatta: "tt38492881",
  AOT: "tt33044571",
  "Godzilla Minus Zero": "tt34384661",
  Scene: "tt38192494",
  Bouma: "tt44878818",
  "Alias Rukmini": "tt43731538",
  "Yeh Prem Mol Liya": "tt27124947",
  "You Can See Everything": "tt45368240",
  Hexed: "tt38077943",
  "The Hunger Games: Sunrise on the Reaping": "tt32558705",
  "Gunmaaster G9": "tt37539573",
  Chitukurinji: "tt43580360"
};

// packages/providers/src/tmdbPosters.ts
var TMDB_API = "https://api.themoviedb.org/3";
var TMDB_POSTER_BASE = "https://image.tmdb.org/t/p/w500";
var CACHE_TTL_MS = 24 * 36e5;
var LOOKUP_CONCURRENCY = 5;
var INDIAN_LANGS = /* @__PURE__ */ new Set(["ml", "hi", "ta", "te", "kn"]);
var TITLE_SEARCH_ALIASES = {
  aot: ["AOT", "Aakasamlo Oka Tara"],
  "mayan beyond the shadows": ["Mayan: Beyond the Shadows", "Mayan - Chapter 1", "Mayan"],
  ramayana: ["Ramayana: Rise of a Legend", "Ramayana: Part 1", "Ramayana: Part I", "Ramayana: Part One", "Ramayana"]
};
var cache = /* @__PURE__ */ new Map();
var inFlight = /* @__PURE__ */ new Map();
function normalizeTitle(value) {
  return String(value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
function resolveTmdbKey(env) {
  const bound = env && typeof env.TMDB_API_KEY === "string" ? env.TMDB_API_KEY.trim() : "";
  if (bound) return bound;
  return typeof process !== "undefined" ? (process.env.TMDB_API_KEY ?? "").trim() : "";
}
async function tmdbGet(pathname, apiKey, fetcher) {
  const url = new URL(`${TMDB_API}${pathname}`);
  url.searchParams.set("api_key", apiKey);
  const response = await fetcher(url, { headers: { accept: "application/json", authorization: `Bearer ${apiKey}` } });
  if (!response.ok) throw new Error(`TMDB ${response.status}`);
  return response.json();
}
function candidateTitles(title) {
  const wanted = normalizeTitle(title);
  if (!wanted) return [];
  const aliases = TITLE_SEARCH_ALIASES[wanted];
  if (aliases) return aliases;
  const list = [title];
  const colonIdx = title.indexOf(":");
  if (colonIdx > 3) list.push(title.slice(0, colonIdx).trim());
  return [...new Set(list)];
}
function scoreTmdbMatch(row) {
  const year = Number.parseInt(String(row.release_date ?? "").slice(0, 4), 10);
  const currentYear = (/* @__PURE__ */ new Date()).getUTCFullYear();
  const recencyBonus = Number.isFinite(year) && year >= currentYear - 2 ? 1e3 : Number.isFinite(year) && year >= currentYear - 5 ? 300 : 0;
  const posterBonus = row.poster_path ? 200 : 0;
  const langBonus = INDIAN_LANGS.has(String(row.original_language ?? "").toLowerCase()) ? 100 : 0;
  return recencyBonus + posterBonus + langBonus + (Number(row.popularity) || 0);
}
async function lookup(title, apiKey, fetcher) {
  const candidates = candidateTitles(title);
  if (!candidates.length) return null;
  const currentYear = (/* @__PURE__ */ new Date()).getUTCFullYear();
  let matches = [];
  for (const queryTitle of candidates) {
    const wanted = normalizeTitle(queryTitle);
    const search = await tmdbGet(
      `/search/movie?query=${encodeURIComponent(queryTitle)}&language=en-IN&include_adult=false`,
      apiKey,
      fetcher
    );
    const results = search.results ?? [];
    const exact = results.filter(
      (row) => normalizeTitle(row.title) === wanted || normalizeTitle(row.original_title) === wanted
    );
    const hasRecent = exact.some((row) => Number.parseInt(String(row.release_date ?? "").slice(0, 4), 10) >= currentYear - 2);
    if (!hasRecent) {
      const recentSearch = await tmdbGet(
        `/search/movie?query=${encodeURIComponent(queryTitle)}&primary_release_year=${currentYear}&language=en-IN&include_adult=false`,
        apiKey,
        fetcher
      ).catch(() => ({ results: [] }));
      const recentResults = recentSearch.results ?? [];
      const recentExact = recentResults.filter(
        (row) => normalizeTitle(row.title) === wanted || normalizeTitle(row.original_title) === wanted
      );
      if (recentExact.length) {
        exact.push(...recentExact);
      } else {
        const recentIndianPrefix = recentResults.filter(
          (row) => INDIAN_LANGS.has(String(row.original_language ?? "").toLowerCase()) && (normalizeTitle(row.title).startsWith(`${wanted} `) || normalizeTitle(row.original_title).startsWith(`${wanted} `))
        );
        if (recentIndianPrefix.length) exact.push(...recentIndianPrefix);
      }
    }
    if (exact.length) {
      matches = exact;
      break;
    }
  }
  if (!matches.length) return null;
  const recentMatches = matches.filter((row) => {
    const year = Number.parseInt(String(row.release_date ?? "").slice(0, 4), 10);
    return !Number.isFinite(year) || year >= currentYear - 10;
  });
  if (!recentMatches.length) return null;
  const best = recentMatches.sort((left, right) => scoreTmdbMatch(right) - scoreTmdbMatch(left))[0];
  const film = await tmdbGet(`/movie/${best.id}?language=en-IN`, apiKey, fetcher);
  return {
    tmdbId: best.id,
    posterUrl: best.poster_path ? `${TMDB_POSTER_BASE}${best.poster_path}` : null,
    synopsis: film.overview || "",
    genres: (film.genres ?? []).map((genre) => genre.name),
    runtimeMinutes: film.runtime ?? null,
    releaseDate: film.release_date || null,
    voteAverage: typeof film.vote_average === "number" ? film.vote_average : null,
    voteCount: film.vote_count ?? null
  };
}
function cachedLookup(title, apiKey, fetcher) {
  const key = normalizeTitle(title);
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return Promise.resolve(hit.value);
  const pending = inFlight.get(key);
  if (pending) return pending;
  const request = lookup(title, apiKey, fetcher).catch(() => null).then((value) => {
    cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
    inFlight.delete(key);
    return value;
  });
  inFlight.set(key, request);
  return request;
}
function mergeMovie(movie, info) {
  return {
    ...movie,
    ...info.posterUrl ? { posterUrl: info.posterUrl } : {},
    ...info.synopsis && !movie.synopsis ? { synopsis: info.synopsis } : {},
    ...info.genres.length && !movie.genres.length ? { genres: info.genres } : {},
    ...info.runtimeMinutes ? { runtimeMinutes: info.runtimeMinutes } : {},
    ...info.releaseDate ? { releaseDate: info.releaseDate } : {},
    // TMDB only fills a missing score: the IMDb rating resolved earlier is the
    // one the site displays, and TMDB's own few-vote score must not replace it.
    ...typeof info.voteAverage === "number" && !(typeof movie.voteAverage === "number" && movie.voteAverage > 0) ? {
      voteAverage: info.voteAverage,
      ratingSource: "tmdb",
      ...typeof info.voteCount === "number" ? { voteCount: info.voteCount } : {}
    } : {}
  };
}
async function enrichMoviesWithTmdb(movies, apiKey, fetcher = fetch) {
  if (!apiKey || !movies.length) return movies;
  const targets = movies.filter((movie) => !movie.posterUrl);
  if (!targets.length) return movies;
  const info = /* @__PURE__ */ new Map();
  for (let index = 0; index < targets.length; index += LOOKUP_CONCURRENCY) {
    const chunk = targets.slice(index, index + LOOKUP_CONCURRENCY);
    const settled = await Promise.all(chunk.map(async (movie) => [movie.id, await cachedLookup(movie.title, apiKey, fetcher)]));
    for (const [id, value] of settled) info.set(id, value);
  }
  return movies.map((movie) => {
    const found = info.get(movie.id);
    return found ? mergeMovie(movie, found) : movie;
  });
}

// packages/providers/src/imdbIds.ts
var ID_PATTERN = /^tt\d{6,}$/i;
var byTitle = new Map(
  Object.entries(imdb_ids_default).map(([title, id]) => [normalizeTitle(title), id])
);
function imdbIdForTitle(title) {
  if (!title) return null;
  const id = byTitle.get(normalizeTitle(title));
  return id && ID_PATTERN.test(id) ? id : null;
}

// packages/providers/src/orcaMcp.ts
var DEFAULT_ORCA_MCP_URL = "https://orca-mcp.mmdju.workers.dev/mcp";
var CINEMETA_BASE = "https://cinemeta-live.strem.io";
var CACHE_TTL_MS2 = 24 * 36e5;
var MISS_TTL_MS = 10 * 6e4;
var LOOKUP_CONCURRENCY2 = 10;
var orcaCache = /* @__PURE__ */ new Map();
var orcaInFlight = /* @__PURE__ */ new Map();
function getOrcaUrl() {
  const configured = typeof process !== "undefined" ? process.env.ORCA_MCP_URL?.trim() : "";
  return configured || DEFAULT_ORCA_MCP_URL;
}
function parseMcpToolText(raw) {
  const trimmed = raw.trim();
  const dataLines = trimmed.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).filter(Boolean);
  const payloadStr = dataLines.length ? dataLines[dataLines.length - 1] : trimmed;
  const envelope = JSON.parse(payloadStr);
  if (envelope.error || envelope.result?.isError) return null;
  const text = envelope.result?.content?.find((item) => typeof item.text === "string")?.text;
  if (!text) return null;
  return JSON.parse(text);
}
async function callOrcaTool(name, args, fetcher) {
  const response = await fetcher(getOrcaUrl(), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream"
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name, arguments: args }
    }),
    signal: AbortSignal.timeout(5e3)
  });
  if (!response.ok) return null;
  const raw = await response.text();
  return parseMcpToolText(raw);
}
async function fetchImdbFallbackRating(imdbId, fetcher) {
  if (!imdbId || !/^tt\d+$/i.test(imdbId)) return null;
  return cinemetaRating(await fetchCinemetaMeta(imdbId, fetcher));
}
function cinemetaYear(meta) {
  const parsed = Number.parseInt(String(meta.releaseInfo ?? "").slice(0, 4), 10);
  return Number.isFinite(parsed) ? parsed : null;
}
function cinemetaRating(meta) {
  const parsed = Number.parseFloat(String(meta?.imdbRating ?? ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}
async function fetchCinemetaMeta(imdbId, fetcher, attempts = 4) {
  let last = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const res = await fetcher(`${CINEMETA_BASE}/meta/movie/${encodeURIComponent(imdbId)}.json?t=${Date.now()}`, {
        signal: AbortSignal.timeout(5e3),
        cache: "no-store"
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.meta) {
          last = data.meta;
          if (cinemetaRating(data.meta)) return data.meta;
        }
      }
    } catch {
    }
    if (attempt < attempts - 1) await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return last;
}
function cinemetaYearAcceptable(year, targetYear, currentYear) {
  if (!year) return false;
  if (targetYear) return Math.abs(year - targetYear) <= 2;
  return year >= currentYear - 1;
}
async function searchCinemeta(title, fetcher, targetYear = null, exactOnly = false) {
  const queries = exactOnly ? [title] : candidateTitles(title);
  const wanted = queries.map((query) => normalizeTitle(query));
  const currentYear = (/* @__PURE__ */ new Date()).getUTCFullYear();
  for (const query of queries) {
    try {
      let metas = [];
      for (let attempt = 0; attempt < 3 && !metas.length; attempt += 1) {
        const res = await fetcher(`${CINEMETA_BASE}/catalog/movie/top/search=${encodeURIComponent(query)}.json?t=${Date.now()}`, {
          signal: AbortSignal.timeout(5e3),
          cache: "no-store"
        });
        if (res.ok) {
          metas = (await res.json())?.metas ?? [];
        }
        if (!metas.length) await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
      }
      if (!metas.length) continue;
      const exact = metas.filter(
        (meta) => wanted.includes(normalizeTitle(meta.name)) && cinemetaYearAcceptable(cinemetaYear(meta), targetYear, currentYear)
      ).sort((left, right) => (cinemetaYear(right) ?? 0) - (cinemetaYear(left) ?? 0));
      for (const meta of exact) {
        const rating = cinemetaRating(meta);
        if (rating) return { rating, year: cinemetaYear(meta) };
      }
      for (const meta of exact) {
        if (!meta.id || !/^tt\d+$/i.test(meta.id)) continue;
        const detail = await fetchCinemetaMeta(meta.id, fetcher);
        const rating = cinemetaRating(detail);
        if (rating && cinemetaYearAcceptable(cinemetaYear(detail ?? meta), targetYear, currentYear)) {
          return { rating, year: cinemetaYear(detail ?? meta) };
        }
      }
    } catch {
    }
  }
  return null;
}
function scoreOrcaItem(item, wanted, currentYear) {
  const norm = normalizeTitle(item.title);
  const exactBonus = norm === wanted ? 500 : norm.startsWith(`${wanted} `) ? 250 : 0;
  const year = typeof item.year === "number" ? item.year : 0;
  const recencyBonus = year >= currentYear - 2 ? 1e3 : year >= currentYear - 5 ? 300 : 0;
  const posterBonus = item.poster ? 200 : 0;
  const ratingBonus = typeof item.rating === "number" && item.rating > 0 ? 50 : 0;
  return exactBonus + recencyBonus + posterBonus + ratingBonus + (Number(item.votes) || 0) * 0.01;
}
function releaseYearOf(movie) {
  const parsed = Number.parseInt(String(movie.releaseDate ?? "").slice(0, 4), 10);
  return Number.isFinite(parsed) && parsed > 1900 ? parsed : null;
}
async function lookupOrca(title, fetcher, targetYear = null, exactOnly = false) {
  const candidates = exactOnly ? [title] : candidateTitles(title);
  if (!candidates.length) return null;
  const currentYear = (/* @__PURE__ */ new Date()).getUTCFullYear();
  let matched = [];
  let matchedWanted = normalizeTitle(title);
  for (const queryTitle of candidates) {
    const wanted = normalizeTitle(queryTitle);
    const search = await callOrcaTool(
      "movies_search",
      { query: queryTitle, type: "movie", language: "en-IN", limit: 10 },
      fetcher
    ).catch(() => null);
    const items = search?.items ?? [];
    const eligible = items.filter((item) => {
      const norm = normalizeTitle(item.title);
      const titleMatch = norm === wanted || norm.startsWith(`${wanted} `);
      const yearOk = typeof item.year !== "number" || item.year >= currentYear - 10;
      return titleMatch && yearOk;
    });
    if (eligible.length) {
      matched = eligible;
      matchedWanted = wanted;
      break;
    }
  }
  if (!matched.length) {
    const pinnedMeta = imdbIdForTitle(title) ? await fetchCinemetaMeta(imdbIdForTitle(title), fetcher) : null;
    const pinnedRating = cinemetaRating(pinnedMeta);
    if (pinnedRating) {
      return {
        tmdbId: 0,
        posterUrl: null,
        rating: pinnedRating,
        ratingSource: "imdb",
        voteCount: null,
        synopsis: "",
        genres: [],
        runtimeMinutes: null,
        releaseYear: cinemetaYear(pinnedMeta)
      };
    }
    const cinemeta = await searchCinemeta(title, fetcher, targetYear, exactOnly);
    if (!cinemeta) return null;
    return {
      tmdbId: 0,
      posterUrl: null,
      rating: cinemeta.rating,
      ratingSource: "imdb",
      voteCount: null,
      synopsis: "",
      genres: [],
      runtimeMinutes: null,
      releaseYear: cinemeta.year
    };
  }
  const best = matched.sort(
    (left, right) => scoreOrcaItem(right, matchedWanted, currentYear) - scoreOrcaItem(left, matchedWanted, currentYear)
  )[0];
  const details = await callOrcaTool(
    "movies_details",
    { id: best.id, media: "movie", language: "en-IN" },
    fetcher
  ).catch(() => null);
  const bestYear = typeof best.year === "number" ? best.year : null;
  const recentMatch = bestYear !== null && bestYear >= currentYear - 1;
  const orcaImdbRating = typeof details?.imdb_rating === "number" && details.imdb_rating > 0 ? details.imdb_rating : null;
  const imdbRating = await fetchImdbFallbackRating(imdbIdForTitle(title), fetcher) ?? orcaImdbRating ?? await fetchImdbFallbackRating(details?.imdb_id, fetcher) ?? (await searchCinemeta(title, fetcher, targetYear, exactOnly))?.rating ?? null;
  const tmdbRating = typeof details?.rating === "number" && details.rating > 0 ? details.rating : typeof best.rating === "number" && best.rating > 0 ? best.rating : null;
  const cast = Array.isArray(details?.cast) ? details.cast.filter((member) => Boolean(member?.name)).slice(0, 12).map((member) => ({ name: member.name, ...member.character ? { character: member.character } : {} })) : [];
  return {
    tmdbId: best.id,
    posterUrl: details?.poster ?? best.poster ?? null,
    // An IMDb score stands on its own (its film was verified by id), while a
    // TMDB estimate is only trusted for a current release.
    rating: imdbRating ?? (recentMatch ? tmdbRating : null),
    ratingSource: imdbRating ? "imdb" : "tmdb",
    voteCount: details?.imdb_votes ?? details?.votes ?? best.votes ?? null,
    synopsis: details?.overview || best.overview || "",
    genres: details?.genres ?? [],
    runtimeMinutes: details?.runtime_min ?? null,
    releaseYear: details?.year ?? best.year ?? null,
    backdropUrl: details?.backdrop ?? null,
    tagline: details?.tagline ?? null,
    director: details?.director ?? null,
    cast,
    trailerUrl: details?.trailer ?? null,
    rottenTomatoes: details?.rotten_tomatoes ?? null,
    metacritic: details?.metacritic ?? null,
    awards: details?.awards ?? null,
    imdbId: details?.imdb_id ?? imdbIdForTitle(title) ?? null,
    tmdbRating: recentMatch ? tmdbRating : null
  };
}
function cachedOrcaLookup(title, fetcher, targetYear = null) {
  const key = `${normalizeTitle(title)}|${targetYear ?? ""}`;
  const hit = orcaCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return Promise.resolve(hit.value);
  const pending = orcaInFlight.get(key);
  if (pending) return pending;
  const request = lookupOrca(title, fetcher, targetYear).catch(() => null).then((value) => {
    const ttl = value?.rating ? CACHE_TTL_MS2 : MISS_TTL_MS;
    orcaCache.set(key, { value, expiresAt: Date.now() + ttl });
    orcaInFlight.delete(key);
    return value;
  });
  orcaInFlight.set(key, request);
  return request;
}
function mergeOrcaMovie(movie, info) {
  return {
    ...movie,
    ...info.posterUrl && !movie.posterUrl ? { posterUrl: info.posterUrl } : {},
    ...info.synopsis && !movie.synopsis ? { synopsis: info.synopsis } : {},
    ...info.genres.length && !movie.genres.length ? { genres: info.genres } : {},
    ...info.runtimeMinutes && !movie.runtimeMinutes ? { runtimeMinutes: info.runtimeMinutes } : {},
    // An IMDb score always wins; TMDB's estimate only fills a gap, so it cannot
    // undo a rating already resolved from IMDb (baked into the snapshot).
    ...typeof info.rating === "number" && info.rating > 0 && (info.ratingSource === "imdb" || !(typeof movie.voteAverage === "number" && movie.voteAverage > 0)) ? {
      voteAverage: info.rating,
      ratingSource: info.ratingSource,
      ...typeof info.voteCount === "number" && info.voteCount > 0 ? { voteCount: info.voteCount } : {}
    } : {},
    ...!movie.releaseDate && info.releaseYear ? { releaseDate: String(info.releaseYear) } : {}
  };
}
async function enrichMoviesWithOrca(movies, fetcher = fetch, concurrency = LOOKUP_CONCURRENCY2) {
  if (!movies.length) return movies;
  if (fetcher === fetch && typeof process !== "undefined" && process.env.VITEST) return movies;
  const targets = movies;
  const info = /* @__PURE__ */ new Map();
  for (let index = 0; index < targets.length; index += concurrency) {
    const chunk = targets.slice(index, index + concurrency);
    const settled = await Promise.all(
      chunk.map(async (movie) => [movie.id, await cachedOrcaLookup(movie.title, fetcher, releaseYearOf(movie))])
    );
    for (const [id, value] of settled) info.set(id, value);
  }
  return movies.map((movie) => {
    const found = info.get(movie.id);
    return found ? mergeOrcaMovie(movie, found) : movie;
  });
}
async function fetchOrcaMovieDetails(title, targetYear = null, fetcher = fetch) {
  if (!title.trim()) return null;
  if (fetcher === fetch && typeof process !== "undefined" && process.env.VITEST) return null;
  return cachedOrcaLookup(title, fetcher, targetYear).catch(() => null);
}

// apps/api/src/routes/catalog.ts
var catalog = new Hono2();
function isoIndia(date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(date);
}
catalog.get("/cities", async (c) => {
  const db = c.env?.DB;
  if (db) {
    try {
      const { results } = await db.prepare("SELECT * FROM cities WHERE is_active = 1 ORDER BY name").all();
      return c.json({ data: results ?? [], source: "d1", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() });
    } catch {
    }
  }
  if (memoryIngestStore.cities.size > 0) {
    return c.json({ data: Array.from(memoryIngestStore.cities.values()), source: "live-memory", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() });
  }
  const liveCities = snapshotCities();
  if (liveCities.length) {
    return c.json({
      data: liveCities.map((city) => ({
        id: `city-${city.slug}`,
        name: city.name,
        slug: city.slug,
        state: "Kerala",
        district: city.district,
        aliases: city.citySlugs ?? city.aliases ?? [],
        isActive: true
      })),
      source: "district",
      lastUpdatedAt: SNAPSHOT_GENERATED_AT
    });
  }
  return c.json({ data: [{ id: "reg-kochi", name: "Kochi", slug: "kochi", state: "Kerala", district: "Ernakulam", lat: 9.9312, lng: 76.2673, isActive: true }], source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() });
});
catalog.get("/cities/:slug/movies", async (c) => {
  const slug = c.req.param("slug");
  const db = c.env.DB;
  const now = /* @__PURE__ */ new Date();
  if (db) {
    try {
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
      const movies = (results ?? []).map((row) => ({
        id: row.id,
        title: row.title,
        slug: row.slug,
        language: JSON.parse(row.languages_json ?? "[]")[0] ?? "Not provided",
        status: row.status,
        source: row.source,
        dataQuality: row.data_quality,
        lastUpdatedAt: row.last_updated_at
      }));
      return c.json({ data: movies, source: "d1", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() });
    } catch {
    }
  }
  const liveMovies = snapshotMoviesForCity(slug);
  if (liveMovies !== null) {
    const orcaEnriched = liveMovies.length ? await enrichMoviesWithOrca(liveMovies) : [];
    const enriched = orcaEnriched.length ? await enrichMoviesWithTmdb(orcaEnriched, resolveTmdbKey(c.env)) : [];
    const districtView = snapshotDistrictPage(slug);
    return c.json({
      data: enriched.map((movie) => ({
        id: movie.id,
        title: movie.title,
        rawTitles: movie.rawTitles ?? [movie.title],
        slug: movie.slug,
        language: movie.languages[0] ?? "Not provided",
        languages: movie.languages,
        status: movie.status,
        genres: movie.genres ?? [],
        posterUrl: movie.posterUrl,
        releaseDate: movie.releaseDate,
        runtimeMinutes: movie.runtimeMinutes,
        voteAverage: movie.voteAverage,
        source: movie.source,
        dataQuality: movie.dataQuality,
        lastUpdatedAt: movie.lastUpdatedAt
      })),
      district: districtView,
      source: "district",
      lastUpdatedAt: SNAPSHOT_GENERATED_AT
    });
  }
  const demoCitySlug = slug === "kochi" || slug === "ernakulam" ? "kochi" : slug;
  const isKochi = demoCitySlug === "kochi";
  return c.json({
    data: isKochi ? demoMovies : [],
    source: "demo",
    lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    note: isKochi ? void 0 : "Live data appears after a feed is ingested for this city."
  });
});
catalog.get("/cities/:slug/movies/:movieSlug/theatres", async (c) => {
  const { slug, movieSlug } = c.req.param();
  const date = c.req.query("date") ?? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(/* @__PURE__ */ new Date());
  const db = c.env.DB;
  const now = /* @__PURE__ */ new Date();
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
      ).bind(slug, movieSlug, `${date} 00:00:00`, `${date} 00:00:00`).all();
      const rows = results ?? [];
      const theatresMap = /* @__PURE__ */ new Map();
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
              lastLocationVerifiedAt: row.last_location_verified_at
            }),
            rating: row.rating,
            formats: JSON.parse(row.formats_json ?? "[]"),
            source: row.source,
            dataQuality: row.data_quality,
            lastUpdatedAt: row.last_updated_at,
            shows: []
          });
        }
        const theatre = theatresMap.get(row.id);
        const existingShow = theatre.shows.find((s) => s.id === row.show_id);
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
            prices: []
          });
        }
        const show = theatre.shows.find((s) => s.id === row.show_id);
        if (row.price_id && !show.prices.some((p) => p.category === row.category)) {
          show.prices.push({
            id: row.price_id,
            category: row.category,
            price: row.price_paise / 100,
            total: row.total_paise / 100,
            fetchedAt: row.fetched_at
          });
        }
      }
      return c.json({
        data: Array.from(theatresMap.values()),
        source: "d1",
        lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString(),
        date
      });
    } catch {
    }
  }
  const liveTheatres = snapshotTheatresForCityMovie(slug, movieSlug, date);
  if (liveTheatres) {
    return c.json({
      data: liveTheatres.map((theatre) => ({
        ...theatre,
        shows: theatre.shows.map((show) => ({
          ...show,
          screen: show.screen || "Screen 1",
          prices: [{ category: "Listed price", price: show.priceFromPaise / 100, total: show.priceFromPaise / 100, fetchedAt: show.lastUpdatedAt }]
        }))
      })),
      source: "district",
      lastUpdatedAt: SNAPSHOT_GENERATED_AT,
      date
    });
  }
  const districtSlug = slug === "kochi" ? "ernakulam" : slug;
  const [lat, lng] = getDistrictMapCenter(districtSlug);
  const theatres = createDistrictTheatres({ id: `reg-${districtSlug}`, state: "Kerala", district: slug, city: slug, slug: districtSlug, lat, lng, isActive: true });
  const movie = demoMovies.find((m) => m.slug === movieSlug);
  if (!movie) {
    return c.json({ error: { code: "NOT_FOUND", message: "Movie not found" } }, 404);
  }
  const result = theatres.map((theatre) => ({
    ...theatre,
    shows: theatre.shows.filter((s) => s.movieId === movie.id && s.startsAt.startsWith(date)).map((s) => ({
      id: s.id,
      startsAt: s.startsAt,
      language: s.language,
      format: s.format,
      screen: s.screen || "Screen 1",
      status: s.status,
      priceFromPaise: s.priceFromPaise,
      availableSeats: s.availableSeats,
      prices: [{ category: "Standard", price: s.priceFromPaise / 100, total: s.priceFromPaise / 100, fetchedAt: s.lastUpdatedAt }]
    }))
  }));
  return c.json({ data: result, source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString(), date });
});
catalog.get("/shows/:id", async (c) => {
  const showId = c.req.param("id");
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
        return c.json({ error: { code: "NOT_FOUND", message: "Show not found" } }, 404);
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
          prices: (prices.results ?? []).map((p) => ({
            id: p.id,
            category: p.category,
            price: p.price_paise / 100,
            total: p.total_paise / 100,
            fetchedAt: p.fetched_at
          }))
        },
        source: "d1",
        lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
    } catch {
    }
  }
  const liveShow = snapshotShowById(showId);
  if (liveShow) {
    const movie = snapshotMovieById(liveShow.show.movieId);
    return c.json({
      data: {
        id: liveShow.show.id,
        movie: { title: movie?.title ?? "Now showing", slug: movie?.slug ?? "" },
        theatre: { name: liveShow.theatre.name, slug: liveShow.theatre.slug, address: liveShow.theatre.address },
        startsAt: liveShow.show.startsAt,
        language: liveShow.show.language,
        format: liveShow.show.format,
        screen: "Screen 1",
        status: liveShow.show.status,
        availableSeats: liveShow.show.availableSeats,
        source: liveShow.show.source,
        dataQuality: liveShow.show.dataQuality,
        lastUpdatedAt: liveShow.show.lastUpdatedAt,
        prices: [
          {
            category: "Listed price",
            price: liveShow.show.priceFromPaise / 100,
            total: liveShow.show.priceFromPaise / 100,
            fetchedAt: liveShow.show.lastUpdatedAt
          }
        ]
      },
      source: "district",
      lastUpdatedAt: SNAPSHOT_GENERATED_AT
    });
  }
  return c.json({ error: { code: "NOT_FOUND", message: "Show not found" } }, 404);
});
var catalog_default = catalog;

// packages/providers/src/osm.ts
async function fetchOsmCinemas(region, fetcher = fetch) {
  const query = `[out:json][timeout:3];nwr[amenity=cinema](${region.lat - 0.35},${region.lng - 0.35},${region.lat + 0.35},${region.lng + 0.35});out center tags;`;
  const signal = typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(2500) : void 0;
  const response = await fetcher("https://overpass-api.de/api/interpreter", { method: "POST", body: query, signal, headers: { "content-type": "text/plain", "user-agent": "ShowScout/0.1 (cinema directory; contact via repository)" } });
  if (!response.ok) throw new Error(`OSM Overpass failed: ${response.status}`);
  const payload = await response.json();
  const verifiedAt = (/* @__PURE__ */ new Date()).toISOString();
  return (payload.elements ?? []).flatMap((element) => {
    const tags = element.tags;
    if (!tags?.name) return [];
    const lat = element.lat ?? element.center?.lat;
    const lng = element.lon ?? element.center?.lon;
    const hasCoordinates = Number.isFinite(lat) && Number.isFinite(lng);
    const parsed = TheatreSchema.safeParse({
      id: `osm-${element.id}`,
      name: tags.name,
      slug: tags.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      address: [tags["addr:housenumber"], tags["addr:street"], tags["addr:city"]].filter(Boolean).join(", ") || "Address not provided",
      regionId: region.id,
      lat: hasCoordinates ? lat : region.lat,
      lng: hasCoordinates ? lng : region.lng,
      mapLocationVerified: hasCoordinates,
      locationSource: hasCoordinates ? `OpenStreetMap Overpass ${element.type}/${element.id}` : null,
      locationVerificationStatus: hasCoordinates ? "verified" : "unverified",
      lastLocationVerifiedAt: hasCoordinates ? verifiedAt : null,
      rating: 0,
      formats: [],
      facilities: [],
      verified: false,
      dataQuality: "directory",
      source: "openstreetmap",
      lastUpdatedAt: verifiedAt,
      shows: []
    });
    return parsed.success ? [parsed.data] : [];
  });
}

// packages/providers/src/tmdb.ts
var LANG_NAMES = { ml: "Malayalam", ta: "Tamil", hi: "Hindi", te: "Telugu", kn: "Kannada", en: "English" };
var KERALA_LANG_BOOST = { Malayalam: 150, Tamil: 40, English: 20, Hindi: 15, Telugu: 10, Kannada: 10 };
function keralaPopularityScore(movie) {
  const lang = movie.languages[0] ?? "";
  const boost = KERALA_LANG_BOOST[lang] ?? 0;
  return (movie.popularity ?? 0) + boost;
}
function mapTmdbMovies(results = [], todayIso) {
  const today = todayIso ?? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(/* @__PURE__ */ new Date());
  return results.flatMap((movie) => {
    try {
      const lang = movie.original_language ? LANG_NAMES[movie.original_language] ?? movie.original_language.toUpperCase() : "English";
      const status = movie.release_date && movie.release_date > today ? "upcoming" : "now_showing";
      const parsed = MovieSchema.safeParse({
        id: `tmdb-${movie.id}`,
        title: movie.title,
        slug: movie.title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        synopsis: movie.overview || "Not available",
        runtimeMinutes: null,
        certification: "UA",
        languages: [lang],
        genres: [],
        posterUrl: movie.poster_path ? `https://image.tmdb.org/t/p/w500${movie.poster_path}` : void 0,
        releaseDate: movie.release_date || void 0,
        popularity: movie.popularity ?? 0,
        voteAverage: movie.vote_average ?? 0,
        voteCount: movie.vote_count ?? 0,
        status,
        dataQuality: "live",
        source: "tmdb",
        lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      return parsed.success ? [parsed.data] : [];
    } catch {
      return [];
    }
  });
}
async function fetchTmdbCatalog(region, apiKey, fetcher = fetch) {
  if (!apiKey) return [];
  const now = /* @__PURE__ */ new Date();
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });
  const today = fmt.format(now);
  const past30 = fmt.format(new Date(now.getTime() - 30 * 864e5));
  const next14 = fmt.format(new Date(now.getTime() + 14 * 864e5));
  const urls = [
    (() => {
      const u = new URL("https://api.themoviedb.org/3/discover/movie");
      u.searchParams.set("region", "IN");
      u.searchParams.set("with_original_language", "ml");
      u.searchParams.set("primary_release_date.gte", past30);
      u.searchParams.set("primary_release_date.lte", next14);
      u.searchParams.set("sort_by", "popularity.desc");
      u.searchParams.set("api_key", apiKey);
      return u;
    })(),
    (() => {
      const u = new URL("https://api.themoviedb.org/3/discover/movie");
      u.searchParams.set("region", "IN");
      u.searchParams.set("with_original_language", "ml|ta|en|hi");
      u.searchParams.set("primary_release_date.gte", past30);
      u.searchParams.set("primary_release_date.lte", next14);
      u.searchParams.set("sort_by", "popularity.desc");
      u.searchParams.set("api_key", apiKey);
      return u;
    })(),
    (() => {
      const u = new URL("https://api.themoviedb.org/3/movie/now_playing");
      u.searchParams.set("region", "IN");
      u.searchParams.set("language", "en-IN");
      u.searchParams.set("api_key", apiKey);
      return u;
    })(),
    (() => {
      const u = new URL("https://api.themoviedb.org/3/movie/upcoming");
      u.searchParams.set("region", "IN");
      u.searchParams.set("language", "en-IN");
      u.searchParams.set("api_key", apiKey);
      return u;
    })()
  ];
  const settled = await Promise.allSettled(urls.map(async (u) => {
    const res = await fetcher(u, { headers: { Authorization: `Bearer ${apiKey}` } });
    if (!res.ok) throw new Error(`TMDB ${res.status}`);
    const data = await res.json();
    return mapTmdbMovies(data.results ?? [], today);
  }));
  const merged = /* @__PURE__ */ new Map();
  for (const result of settled) {
    if (result.status !== "fulfilled") continue;
    for (const movie of result.value) {
      if (!merged.has(movie.id)) merged.set(movie.id, movie);
    }
  }
  const sorted = Array.from(merged.values()).sort(
    (a, b) => (a.status === "now_showing" ? 0 : 1) - (b.status === "now_showing" ? 0 : 1) || keralaPopularityScore(b) - keralaPopularityScore(a) || (b.voteAverage ?? 0) - (a.voteAverage ?? 0) || (b.releaseDate ?? "").localeCompare(a.releaseDate ?? "")
  );
  const trimFive = (list) => list.slice(0, Math.floor(list.length / 5) * 5);
  const nowShowing = trimFive(sorted.filter((m) => m.status === "now_showing"));
  const upcoming = trimFive(sorted.filter((m) => m.status !== "now_showing"));
  return [...nowShowing, ...upcoming];
}

// packages/scoring/src/index.ts
function valueScore(theatre) {
  const cheapest = theatre.shows.length ? Math.min(...theatre.shows.map((show) => show.priceFromPaise)) : 6e4;
  const price = 1 - cheapest / 6e4;
  const quality = theatre.formats.some((format) => /imax|dolby|4dx|laser/i.test(format)) ? 1 : 0.65;
  const availability = theatre.shows.reduce((sum, show) => sum + (show.availableSeats ?? 0), 0) / Math.max(1, theatre.shows.length * 100);
  const ageHours = Math.max(0, (Date.now() - new Date(theatre.lastUpdatedAt).getTime()) / 36e5);
  const freshness = theatre.dataQuality === "demo" ? 0.75 : Math.max(0, theatre.dataQuality === "live" ? 1 : 0.85 - Math.min(ageHours / 240, 0.75));
  return Math.round((price * 0.4 + quality * 0.25 + Math.min(availability, 1) * 0.2 + freshness * 0.15) * 100);
}
function sortTheatres(theatres, sort, origin) {
  const cheapest = (theatre) => theatre.shows.length ? Math.min(...theatre.shows.map((show) => show.priceFromPaise)) : Number.POSITIVE_INFINITY;
  const availability = (theatre) => theatre.shows.reduce((sum, show) => sum + (show.availableSeats ?? 0), 0);
  const earliest = (theatre) => theatre.shows.length ? Math.min(...theatre.shows.map((show) => new Date(show.startsAt).getTime())) : Number.POSITIVE_INFINITY;
  const distance = (theatre) => origin ? Math.hypot(theatre.lat - origin.lat, theatre.lng - origin.lng) : Number.POSITIVE_INFINITY;
  return [...theatres].sort((a, b) => sort === "lowest_price" ? cheapest(a) - cheapest(b) : sort === "most_available" ? availability(b) - availability(a) : sort === "earliest" ? earliest(a) - earliest(b) : sort === "nearest" ? distance(a) - distance(b) : valueScore(b) - valueScore(a));
}

// src/providers/bookmyshow-monitor/client.ts
var BmsMonitorError = class extends Error {
  code;
  status;
  retryable;
  constructor(code, message, options = {}) {
    super(message);
    this.name = "BmsMonitorError";
    this.code = code;
    this.status = options.status;
    this.retryable = Boolean(options.retryable);
  }
};
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function isCloudflareOrBotChallenge(status, bodyText) {
  if (status === 403 || status === 503) {
    return /just a moment|cf-chl|cloudflare|challenge-platform|attention required|you have been blocked/i.test(bodyText);
  }
  return false;
}
var BmsMonitorClient = class {
  config;
  fetchFn;
  constructor(config, fetchFn = fetch) {
    this.config = config;
    this.fetchFn = fetchFn;
  }
  headers() {
    const out = {
      accept: "application/json",
      "user-agent": "ShowScout/1.0 (+https://showscoutindia.vercel.app; bms-monitor-client)"
    };
    if (this.config.apiKey) {
      out.authorization = `Bearer ${this.config.apiKey}`;
    }
    return out;
  }
  async requestJson(url, init = {}) {
    if (!this.config.enabled || this.config.method === "disabled") {
      throw new BmsMonitorError("DISABLED", "BookMyShow Monitor integration is disabled (BMS_ENABLED=false).");
    }
    if (!url) {
      throw new BmsMonitorError("CONFIG", "BMS_API_URL is not configured.");
    }
    let lastErr;
    const attempts = Math.max(1, this.config.maxRetries + 1);
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (attempt > 0) {
        const jitter = Math.floor(Math.random() * 150);
        const waitMs = this.config.retryBaseDelayMs * 2 ** (attempt - 1) + jitter;
        await sleep(waitMs);
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);
      try {
        const resp = await this.fetchFn(url, {
          ...init,
          headers: { ...this.headers(), ...init.headers },
          signal: controller.signal
        });
        clearTimeout(timeout);
        const text = await resp.text();
        if (isCloudflareOrBotChallenge(resp.status, text)) {
          throw new BmsMonitorError(
            "BLOCKED",
            `BookMyShow / Monitor upstream returned HTTP ${resp.status} challenge. Refusing to bypass protections; use an authorized local feed or manual import.`,
            { status: resp.status, retryable: false }
          );
        }
        if (resp.status === 401 || resp.status === 403) {
          throw new BmsMonitorError(
            "UNAUTHORIZED",
            `BookMyShow Monitor rejected credentials (HTTP ${resp.status}). Check BMS_API_KEY.`,
            { status: resp.status, retryable: false }
          );
        }
        if (resp.status === 429 || resp.status >= 500) {
          lastErr = new BmsMonitorError("HTTP", `BookMyShow Monitor HTTP ${resp.status}`, {
            status: resp.status,
            retryable: true
          });
          continue;
        }
        if (!resp.ok) {
          throw new BmsMonitorError("HTTP", `BookMyShow Monitor HTTP ${resp.status}: ${text.slice(0, 180)}`, {
            status: resp.status,
            retryable: false
          });
        }
        try {
          return JSON.parse(text);
        } catch {
          throw new BmsMonitorError("INVALID_RESPONSE", "BookMyShow Monitor returned non-JSON payload.");
        }
      } catch (err) {
        clearTimeout(timeout);
        if (err instanceof BmsMonitorError && !err.retryable) {
          throw err;
        }
        lastErr = err instanceof BmsMonitorError ? err : new BmsMonitorError("NETWORK", err instanceof Error ? err.message : "Network error connecting to BMS Monitor", {
          retryable: true
        });
      }
    }
    throw lastErr instanceof Error ? lastErr : new BmsMonitorError("NETWORK", "Request to BMS Monitor failed.");
  }
  async checkHealth() {
    return this.requestJson(`${this.config.apiUrl}/healthz`);
  }
  async fetchDataset() {
    const raw = await this.requestJson(
      `${this.config.apiUrl}/api/v1/dataset`
    );
    if (Array.isArray(raw)) return raw;
    if (Array.isArray(raw?.items)) return raw.items;
    if (Array.isArray(raw?.shows)) return raw.shows;
    return [];
  }
  async fetchWatches() {
    const raw = await this.requestJson(`${this.config.apiUrl}/api/v1/watches`);
    return Array.isArray(raw) ? raw : [];
  }
  async runOneShotSync(params) {
    const res = await this.requestJson(`${this.config.apiUrl}/api/v1/run-sync`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(params)
    });
    if (res?.status === "blocked") {
      throw new BmsMonitorError("BLOCKED", res.detail || "BookMyShow-Monitor reported upstream Cloudflare block.");
    }
    return res;
  }
  /** Reads an authorized ShowScout-compatible JSON feed directly (when BMS_METHOD=feed). */
  async fetchAuthorizedFeed() {
    return this.requestJson(this.config.apiUrl);
  }
};

// src/providers/bookmyshow-monitor/mappers.ts
var KERALA_DISTRICT_DEFS = [
  { district: "Thiruvananthapuram", slug: "thiruvananthapuram", nativeBmsSupport: false, aliases: ["trivandrum", "tvm", "technopark", "kazhakootam", "attingal", "neyyattinkara", "nedumangad"] },
  { district: "Kollam", slug: "kollam", nativeBmsSupport: false, aliases: ["quilon", "karunagappally", "kottarakkara", "punalur", "paravur"] },
  { district: "Pathanamthitta", slug: "pathanamthitta", nativeBmsSupport: false, aliases: ["thiruvalla", "adoor", "pandalam", "konni", "ranni"] },
  { district: "Alappuzha", slug: "alappuzha", nativeBmsSupport: false, aliases: ["alleppey", "cherthala", "kayamkulam", "mavelikkara", "chengannur"] },
  { district: "Kottayam", slug: "kottayam", nativeBmsSupport: false, aliases: ["changanassery", "pala", "palai", "ettumanoor", "vaikom", "kanjirappally"] },
  { district: "Idukki", slug: "idukki", nativeBmsSupport: false, aliases: ["thodupuzha", "kattappana", "munnar", "adimali", "kumily"] },
  { district: "Ernakulam", slug: "ernakulam", nativeBmsSupport: true, aliases: ["kochi", "cochin", "edappally", "kaloor", "fort kochi", "kakkanad", "aluva", "angamaly", "perumbavoor", "muvattupuzha", "tripunithura", "maradu", "vyttila", "kalamassery", "piravom"] },
  { district: "Thrissur", slug: "thrissur", nativeBmsSupport: false, aliases: ["trichur", "chalakudy", "kodungallur", "irinjalakuda", "guruvayur", "kunnamkulam", "wadakkanchery"] },
  { district: "Palakkad", slug: "palakkad", nativeBmsSupport: false, aliases: ["palghat", "ottapalam", "shoranur", "chittur", "pattambi", "mannarkkad"] },
  { district: "Malappuram", slug: "malappuram", nativeBmsSupport: false, aliases: ["manjeri", "tirur", "perinthalmanna", "kottakkal", "ponnani", "nilambur", "valanchery", "edappal", "kondotty"] },
  { district: "Kozhikode", slug: "kozhikode", nativeBmsSupport: false, aliases: ["calicut", "clt", "vadakara", "koyilandy", "ramanattukara", "feroke", "thamarassery", "balussery", "perambra"] },
  { district: "Wayanad", slug: "wayanad", nativeBmsSupport: false, aliases: ["kalpetta", "sulthan bathery", "sultan bathery", "mananthavady"] },
  { district: "Kannur", slug: "kannur", nativeBmsSupport: false, aliases: ["cannanore", "thalassery", "payyannur", "taliparamba", "mattannur", "iritty"] },
  { district: "Kasaragod", slug: "kasaragod", nativeBmsSupport: false, aliases: ["kanhangad", "nileshwar", "nileshwaram", "cheruvathur", "upppala", "uppala"] }
];
var BMS_THEATRE_STOPWORDS = /* @__PURE__ */ new Set([
  "mall",
  "the",
  "cinema",
  "cinemas",
  "theatre",
  "theater",
  "multiplex",
  "screen",
  "screens",
  "and",
  "at",
  "in",
  "of",
  "movies",
  "cineplex",
  "4k",
  "atmos",
  "dolby",
  "laser",
  "rgb",
  "3d",
  "2d",
  "imax",
  "70mm",
  "kerala",
  "kochi",
  "cochin",
  "edappally",
  "kakkanad",
  "ernakulam",
  "trivandrum",
  "thiruvananthapuram",
  "calicut",
  "kozhikode",
  "thrissur",
  "kottayam",
  "kollam",
  "palakkad",
  "alappuzha",
  "kannur",
  "malappuram"
]);
function slugifyText(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
function normalizeTheatreName(name) {
  const raw = String(name ?? "").toLowerCase().replace(/cinépolis/g, "cinepolis").replace(/&/g, " and ").replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9\s]+/g, " ");
  const tokens = raw.split(/\s+/).filter((t) => t && !BMS_THEATRE_STOPWORDS.has(t));
  const base = tokens.join(" ").trim();
  return base || raw.replace(/\s+/g, " ").trim();
}
function theatreMatchKey(name, districtSlug) {
  return `${districtSlug || "unassigned"}::${normalizeTheatreName(name)}`;
}
function normalizeMovieTitle(title) {
  return String(title ?? "").toLowerCase().replace(/\((malayalam|hindi|tamil|telugu|kannada|english|2d|3d|imax|4dx)[^)]*\)/gi, " ").replace(/[:\-–—]/g, " ").replace(/[^a-z0-9\s]+/g, " ").replace(/\s+/g, " ").trim();
}
function splitBmsLanguageMetadata(rawLang) {
  const clean = String(rawLang ?? "").trim();
  if (!clean) return { language: "Not provided", formatHint: "" };
  const parts = clean.split(/[•|·]/).map((p) => p.trim()).filter(Boolean);
  return {
    language: parts[0] || "Not provided",
    formatHint: parts.slice(1).join(", ")
  };
}
function mapKeralasDistrict(params) {
  const rawDistrict = String(params.district ?? "").trim().toLowerCase();
  const rawCity = String(params.city ?? "").trim().toLowerCase();
  const rawVenue = String(params.venueName ?? "").trim().toLowerCase();
  for (const def of KERALA_DISTRICT_DEFS) {
    if (rawDistrict && (def.district.toLowerCase() === rawDistrict || def.slug === rawDistrict)) {
      return {
        district: def.district,
        districtSlug: def.slug,
        city: params.city?.trim() || def.district,
        citySlug: slugifyText(params.city || def.slug),
        confidence: "exact_city"
      };
    }
  }
  for (const def of KERALA_DISTRICT_DEFS) {
    if (rawCity && (def.district.toLowerCase() === rawCity || def.slug === rawCity)) {
      return {
        district: def.district,
        districtSlug: def.slug,
        city: params.city?.trim() || def.district,
        citySlug: slugifyText(params.city || def.slug),
        confidence: "exact_city"
      };
    }
  }
  for (const def of KERALA_DISTRICT_DEFS) {
    if (rawCity && def.aliases.some((alias) => rawCity === alias || rawCity.includes(alias))) {
      return {
        district: def.district,
        districtSlug: def.slug,
        city: params.city?.trim() || def.district,
        citySlug: slugifyText(params.city || def.slug),
        confidence: "alias"
      };
    }
  }
  for (const def of KERALA_DISTRICT_DEFS) {
    if (rawVenue && (rawVenue.includes(def.district.toLowerCase()) || def.aliases.some((alias) => rawVenue.includes(alias)))) {
      return {
        district: def.district,
        districtSlug: def.slug,
        city: params.city?.trim() || def.district,
        citySlug: slugifyText(params.city || def.district),
        confidence: "venue_hint"
      };
    }
  }
  const cleanCity = String(params.city ?? "").trim() || "Unknown";
  return {
    district: "Unassigned",
    districtSlug: "unassigned",
    city: cleanCity,
    citySlug: slugifyText(cleanCity) || "unknown",
    confidence: "unassigned"
  };
}

// src/providers/bookmyshow-monitor/availabilityParser.ts
var BMS_AVAIL_MAP = {
  "0": { status: "sold_out", label: "Sold out" },
  "1": { status: "fast_filling", label: "Almost full" },
  "2": { status: "fast_filling", label: "Filling fast" },
  "3": { status: "selling", label: "Available" }
};
function parsePriceRupees(value) {
  if (value === null || value === void 0 || value === "") return null;
  const cleaned = String(value).replace(/[^\d.]/g, "");
  if (!cleaned) return null;
  const num = Number.parseFloat(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100) / 100;
}
function mapStatusCode(code, labelHint) {
  const key = String(code ?? "").trim();
  if (BMS_AVAIL_MAP[key]) return BMS_AVAIL_MAP[key];
  const hint = String(labelHint ?? "").trim().toUpperCase();
  if (hint.includes("SOLD")) return { status: "sold_out", label: "Sold out" };
  if (hint.includes("ALMOST")) return { status: "fast_filling", label: "Almost full" };
  if (hint.includes("FILL")) return { status: "fast_filling", label: "Filling fast" };
  if (hint.includes("AVAIL") || hint.includes("OPEN")) return { status: "selling", label: "Available" };
  return { status: "selling", label: "Available" };
}
function parseAvailability(categoriesRaw, availableFlag) {
  const categories = (Array.isArray(categoriesRaw) ? categoriesRaw : []).map((cat) => {
    const mapped = mapStatusCode(cat.status ?? cat.availStatus, cat.label);
    const priceInr = parsePriceRupees(cat.price ?? cat.curPrice);
    return {
      name: String(cat.name ?? cat.priceDesc ?? "Standard").trim() || "Standard",
      priceInr,
      pricePaise: priceInr !== null ? Math.round(priceInr * 100) : null,
      status: mapped.status,
      label: mapped.label
    };
  });
  if (!categories.length) {
    const soldOut = availableFlag === false;
    return {
      status: soldOut ? "sold_out" : "selling",
      label: soldOut ? "Sold out" : "Available",
      available: !soldOut,
      availableSeats: null,
      categories: []
    };
  }
  const anyAvailable = categories.some((c) => c.status !== "sold_out");
  const anySelling = categories.some((c) => c.status === "selling");
  const anyAlmostFull = categories.some((c) => c.status === "fast_filling" && c.label === "Almost full");
  const status = !anyAvailable ? "sold_out" : anySelling ? "selling" : "fast_filling";
  const label = !anyAvailable ? "Sold out" : anySelling ? "Available" : anyAlmostFull ? "Almost full" : "Filling fast";
  return {
    status,
    label,
    available: anyAvailable,
    availableSeats: null,
    categories
  };
}

// src/providers/bookmyshow-monitor/showtimeParser.ts
var FORMAT_PATTERNS = [
  [/\bimax\s*3d\b/i, "IMAX 3D"],
  [/\bimax\b/i, "IMAX"],
  [/\bdolby\s*vision\b/i, "Dolby Vision"],
  [/\bepiq\b/i, "EPIQ"],
  [/\b4dx\b/i, "4DX"],
  [/\b(4k|rgb\s*laser|laser)\b/i, "4K RGB Laser"],
  [/\b3d\b/i, "3D"],
  [/\b(dolby\s*)?atmos\b/i, "Dolby Atmos"],
  [/\bdts[:\s-]*x\b/i, "DTS:X"],
  [/\bauro\b/i, "Auro 11.1"],
  [/\b2d\b/i, "2D"]
];
function normalizeShowDate(dateRaw) {
  const clean = String(dateRaw ?? "").trim();
  if (!clean) return null;
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(clean);
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(clean);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  return null;
}
function normalizeShowTime(timeRaw, timeCodeRaw) {
  const raw = String(timeRaw ?? "").trim();
  const twelve = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(raw);
  if (twelve) {
    let hour = Number.parseInt(twelve[1], 10);
    const min = Number.parseInt(twelve[2], 10);
    const mer = twelve[3].toUpperCase();
    if (hour >= 1 && hour <= 12 && min >= 0 && min <= 59) {
      if (mer === "PM" && hour !== 12) hour += 12;
      if (mer === "AM" && hour === 12) hour = 0;
      const time24 = `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
      return { time24, displayTime: `${Number(twelve[1])}:${String(min).padStart(2, "0")} ${mer}` };
    }
  }
  const twentyFour = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(raw);
  if (twentyFour) {
    const hour = Number.parseInt(twentyFour[1], 10);
    const min = Number.parseInt(twentyFour[2], 10);
    if (hour >= 0 && hour <= 23 && min >= 0 && min <= 59) {
      const mer = hour >= 12 ? "PM" : "AM";
      const h12 = hour % 12 || 12;
      return {
        time24: `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`,
        displayTime: `${h12}:${String(min).padStart(2, "0")} ${mer}`
      };
    }
  }
  const code = /^(\d{2})(\d{2})$/.exec(String(timeCodeRaw ?? "").trim());
  if (code) {
    const hour = Number.parseInt(code[1], 10);
    const min = Number.parseInt(code[2], 10);
    if (hour >= 0 && hour <= 23 && min >= 0 && min <= 59) {
      const mer = hour >= 12 ? "PM" : "AM";
      const h12 = hour % 12 || 12;
      return {
        time24: `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`,
        displayTime: `${h12}:${String(min).padStart(2, "0")} ${mer}`
      };
    }
  }
  return null;
}
function buildIstStartsAt(showDate, time24) {
  const iso = `${showDate}T${time24}:00+05:30`;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return { startsAt: iso, ms };
}
function normalizeFormatLabel(rawAttr) {
  const raw = String(rawAttr ?? "").trim();
  if (!raw) return { format: "2D", formatRaw: "2D" };
  for (const [pattern, label] of FORMAT_PATTERNS) {
    if (pattern.test(raw)) {
      return { format: label, formatRaw: raw };
    }
  }
  return { format: raw, formatRaw: raw };
}
function extractLowestPriceInr(categories, explicitPrice) {
  const prices = categories.map((c) => c.priceInr).filter((p) => p !== null && p > 0);
  const explicit = parsePriceRupees(explicitPrice);
  if (explicit !== null && explicit > 0) prices.push(explicit);
  if (!prices.length) return null;
  return Math.min(...prices);
}
function isExpiredShowtime(startsAtIso, nowMs = Date.now(), graceMs = 30 * 6e4) {
  const startMs = Date.parse(startsAtIso);
  if (!Number.isFinite(startMs)) return true;
  return startMs + graceMs < nowMs;
}

// src/providers/bookmyshow-monitor/compare.ts
function hhmmFromIst(startsAt) {
  const match = /T(\d{2}:\d{2})/.exec(startsAt);
  if (match) return match[1];
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).format(new Date(startsAt));
  } catch {
    return "";
  }
}
function dateFromStartsAt(startsAt) {
  return String(startsAt || "").slice(0, 10);
}
function buildCrossPlatformComparison(params) {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const targetMovieNorm = params.movieTitleFilter ? normalizeMovieTitle(params.movieTitleFilter) : "";
  const targetDistrictSlug = params.districtSlugFilter ? params.districtSlugFilter.toLowerCase() : "";
  const districtMovieById = new Map(params.districtMovies.map((m) => [m.id, m]));
  const distMovieNorms = /* @__PURE__ */ new Map();
  for (const m of params.districtMovies) {
    distMovieNorms.set(normalizeMovieTitle(m.title), m);
  }
  const bmsMovieNorms = /* @__PURE__ */ new Map();
  for (const s of params.bmsShows) {
    if (!bmsMovieNorms.has(s.normalizedMovieTitle)) {
      bmsMovieNorms.set(s.normalizedMovieTitle, { title: s.movieTitle, eventCode: s.externalMovieId });
    }
  }
  const commonMovies = [];
  for (const [norm, dm] of distMovieNorms) {
    const bm = bmsMovieNorms.get(norm);
    if (bm) {
      commonMovies.push({
        title: dm.title,
        districtMovieId: dm.id,
        bmsEventCode: bm.eventCode
      });
    }
  }
  const buckets = /* @__PURE__ */ new Map();
  for (const dt of params.districtTheatres) {
    const dSlug = (dt.districtSlug || "ernakulam").toLowerCase();
    if (targetDistrictSlug && dSlug !== targetDistrictSlug) continue;
    const normT = normalizeTheatreName(dt.name);
    const key = `${dSlug}::${normT}`;
    if (!buckets.has(key)) {
      buckets.set(key, {
        canonicalName: dt.name,
        normalizedName: normT,
        district: dt.district || dSlug,
        districtSlug: dSlug,
        districtTheatreId: dt.id,
        districtTheatreName: dt.name,
        bmsTheatreId: null,
        bmsTheatreName: null,
        slots: /* @__PURE__ */ new Map()
      });
    }
    const bucket = buckets.get(key);
    for (const s of dt.shows) {
      const dm = districtMovieById.get(s.movieId);
      if (targetMovieNorm && dm && normalizeMovieTitle(dm.title) !== targetMovieNorm) continue;
      const showDate = dateFromStartsAt(s.startsAt);
      const showTime = hhmmFromIst(s.startsAt);
      const fmt = normalizeFormatLabel(s.formatRaw || s.format).format;
      const slotKey = `${showDate}|${showTime}|${fmt.toLowerCase()}|${s.language.toLowerCase()}`;
      bucket.slots.set(slotKey, {
        showDate,
        showTime,
        format: fmt,
        language: s.language,
        availabilityMode: "district_only",
        districtShow: {
          id: s.id,
          startsAt: s.startsAt,
          priceFromPaise: s.priceFromPaise,
          status: s.status,
          bookingUrl: s.bookingUrl ?? null,
          lastUpdatedAt: s.lastUpdatedAt
        },
        bmsShow: null,
        priceDiffPaise: null,
        cheaperProvider: null
      });
    }
  }
  for (const bs of params.bmsShows) {
    if (targetDistrictSlug && bs.districtSlug !== targetDistrictSlug) continue;
    if (targetMovieNorm && bs.normalizedMovieTitle !== targetMovieNorm) continue;
    const key = `${bs.districtSlug}::${bs.normalizedTheatreName}`;
    if (!buckets.has(key)) {
      buckets.set(key, {
        canonicalName: bs.theatreName,
        normalizedName: bs.normalizedTheatreName,
        district: bs.district,
        districtSlug: bs.districtSlug,
        districtTheatreId: null,
        districtTheatreName: null,
        bmsTheatreId: bs.externalTheatreId,
        bmsTheatreName: bs.theatreName,
        slots: /* @__PURE__ */ new Map()
      });
    }
    const bucket = buckets.get(key);
    bucket.bmsTheatreId = bs.externalTheatreId;
    bucket.bmsTheatreName = bs.theatreName;
    const slotKey = `${bs.showDate}|${bs.showTime}|${bs.format.toLowerCase()}|${bs.language.toLowerCase()}`;
    const existing = bucket.slots.get(slotKey);
    const bmsEntry = {
      id: bs.id,
      startsAt: bs.startsAt,
      priceFromPaise: bs.priceFromPaise,
      status: bs.availability.status,
      availabilityLabel: bs.availability.label,
      bookingUrl: bs.bookingUrl,
      sourceUpdatedAt: bs.sourceUpdatedAt,
      fetchedAt: bs.fetchedAt
    };
    if (existing && existing.districtShow) {
      const distPrice = existing.districtShow.priceFromPaise;
      const bmsPrice = bs.priceFromPaise;
      let priceDiffPaise = null;
      let cheaperProvider = null;
      if (distPrice > 0 && bmsPrice > 0) {
        priceDiffPaise = bmsPrice - distPrice;
        cheaperProvider = priceDiffPaise > 0 ? "district" : priceDiffPaise < 0 ? "bookmyshow" : "same";
      }
      existing.availabilityMode = "both";
      existing.bmsShow = bmsEntry;
      existing.priceDiffPaise = priceDiffPaise;
      existing.cheaperProvider = cheaperProvider;
    } else {
      bucket.slots.set(slotKey, {
        showDate: bs.showDate,
        showTime: bs.showTime,
        format: bs.format,
        language: bs.language,
        availabilityMode: "bookmyshow_only",
        districtShow: null,
        bmsShow: bmsEntry,
        priceDiffPaise: null,
        cheaperProvider: null
      });
    }
  }
  const theatres = [];
  let commonTheatresCount = 0;
  let districtOnlyTheatresCount = 0;
  let bmsOnlyTheatresCount = 0;
  let bothSlotsCount = 0;
  let districtOnlySlotsCount = 0;
  let bmsOnlySlotsCount = 0;
  for (const b of buckets.values()) {
    const slots = [...b.slots.values()].sort(
      (a, c) => `${a.showDate}${a.showTime}`.localeCompare(`${c.showDate}${c.showTime}`)
    );
    if (!slots.length) continue;
    const presence = b.districtTheatreId && b.bmsTheatreId ? "common" : b.districtTheatreId ? "district_only" : "bookmyshow_only";
    if (presence === "common") commonTheatresCount += 1;
    else if (presence === "district_only") districtOnlyTheatresCount += 1;
    else bmsOnlyTheatresCount += 1;
    for (const sl of slots) {
      if (sl.availabilityMode === "both") bothSlotsCount += 1;
      else if (sl.availabilityMode === "district_only") districtOnlySlotsCount += 1;
      else bmsOnlySlotsCount += 1;
    }
    theatres.push({
      canonicalName: b.canonicalName,
      normalizedName: b.normalizedName,
      district: b.district,
      districtSlug: b.districtSlug,
      presence,
      districtTheatreId: b.districtTheatreId,
      districtTheatreName: b.districtTheatreName,
      bmsTheatreId: b.bmsTheatreId,
      bmsTheatreName: b.bmsTheatreName,
      slots
    });
  }
  theatres.sort((a, b) => {
    const rank = (p) => p === "common" ? 0 : p === "district_only" ? 1 : 2;
    return rank(a.presence) - rank(b.presence) || a.canonicalName.localeCompare(b.canonicalName);
  });
  return {
    generatedAt: nowIso,
    providers: {
      district: {
        active: params.districtTheatres.length > 0,
        source: "District by Zomato",
        lastUpdatedAt: params.districtLastUpdatedAt
      },
      bookmyshow: {
        active: params.bmsShows.length > 0,
        status: params.bmsStatus,
        source: "BookMyShow (via BMS Monitor)",
        sourceType: params.bmsSourceType ?? null,
        lastUpdatedAt: params.bmsLastUpdatedAt,
        sourceUpdatedAt: params.bmsSourceUpdatedAt ?? params.bmsLastUpdatedAt
      }
    },
    summary: {
      commonTheatresCount,
      districtOnlyTheatresCount,
      bmsOnlyTheatresCount,
      commonMoviesCount: commonMovies.length,
      bothSlotsCount,
      districtOnlySlotsCount,
      bmsOnlySlotsCount
    },
    commonMovies,
    theatres
  };
}

// src/providers/bookmyshow-monitor/config.ts
var MIN_REFRESH_INTERVAL_SEC = 60;
var DEFAULT_REFRESH_INTERVAL_SEC = 900;
function parseBoolean(value, fallback = false) {
  if (value === void 0 || value === null || value.trim() === "") return fallback;
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}
function parseRefreshIntervalSec(raw, fallback = DEFAULT_REFRESH_INTERVAL_SEC) {
  if (!raw || !raw.trim()) return fallback;
  const clean = raw.trim().toLowerCase();
  const match = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h)?$/.exec(clean);
  if (!match) return fallback;
  const num = Number.parseFloat(match[1]);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  const unit = match[2] || "s";
  const seconds = unit === "ms" ? Math.round(num / 1e3) : unit === "m" ? Math.round(num * 60) : unit === "h" ? Math.round(num * 3600) : Math.round(num);
  return Math.max(MIN_REFRESH_INTERVAL_SEC, seconds);
}
function parseMethod(raw, enabled, apiUrl) {
  if (!enabled) return "disabled";
  const clean = (raw || "").trim().toLowerCase();
  if (clean === "monitor_api" || clean === "monitor" || clean === "api") return "monitor_api";
  if (clean === "feed" || clean === "json") return "feed";
  if (clean === "manual") return "manual";
  if (clean === "disabled" || clean === "off") return "disabled";
  return apiUrl ? "monitor_api" : "manual";
}
function loadBmsConfig(env = typeof process !== "undefined" ? process.env : {}) {
  const enabled = parseBoolean(env.BMS_ENABLED, false);
  const apiUrl = (env.BMS_API_URL || env.BMS_MONITOR_URL || env.BMS_FEED_URL || "").trim().replace(/\/+$/, "");
  const apiKey = (env.BMS_API_KEY || env.BMS_API_TOKEN || "").trim();
  const method = parseMethod(env.BMS_METHOD, enabled, apiUrl);
  const refreshIntervalSec = parseRefreshIntervalSec(env.BMS_REFRESH_INTERVAL, DEFAULT_REFRESH_INTERVAL_SEC);
  const timeoutMsRaw = Number.parseInt(env.BMS_TIMEOUT_MS || "", 10);
  const retriesRaw = Number.parseInt(env.BMS_MAX_RETRIES || "", 10);
  return {
    enabled,
    method,
    apiUrl,
    apiKey,
    refreshIntervalSec,
    timeoutMs: Number.isFinite(timeoutMsRaw) && timeoutMsRaw >= 1e3 ? timeoutMsRaw : 15e3,
    maxRetries: Number.isFinite(retriesRaw) && retriesRaw >= 0 ? Math.min(5, retriesRaw) : 3,
    retryBaseDelayMs: 500
  };
}

// src/providers/bookmyshow-monitor/normalizer.ts
import { createHash } from "node:crypto";
function stableHash(shows) {
  const lines = shows.map((s) => `${s.externalMovieId}|${s.externalTheatreId}|${s.showDate}|${s.showTime}|${s.language}|${s.format}|${s.priceFromPaise}|${s.availability.status}`).sort().join("\n");
  return createHash("sha256").update(lines).digest("hex");
}
function defaultBookingUrl(citySlug, eventCode, explicit) {
  if (explicit && /^https?:\/\//i.test(explicit)) return explicit;
  if (eventCode && /^ET\d{4,}$/i.test(eventCode)) {
    const city = citySlug || "kochi";
    return `https://in.bookmyshow.com/movies/${encodeURIComponent(city)}/buytickets/${encodeURIComponent(eventCode)}`;
  }
  return null;
}
function extractRawItems(payload) {
  if (Array.isArray(payload)) {
    const first = payload[0];
    if (first && typeof first === "object" && "last_result" in first) {
      const watchItems = [];
      let newest = null;
      for (const w of payload) {
        const checked = w.last_checked || null;
        if (checked && (!newest || checked > newest)) newest = checked;
        const lr = w.last_result;
        for (const s of lr?.shows ?? []) {
          watchItems.push({
            ...s,
            watch_id: w.id,
            movie: lr?.movie_name || w.title,
            event_code: w.event_code,
            city: w.city,
            language: s.language || lr?.language,
            booking_url: s.booking_url || lr?.booking_url,
            checked_at: checked || void 0
          });
        }
      }
      return { items: watchItems, sourceUpdatedAtHint: newest };
    }
    return { items: payload, sourceUpdatedAtHint: null };
  }
  if (payload && typeof payload === "object") {
    const obj = payload;
    if (Array.isArray(obj.shows)) {
      const rs = obj;
      const movieTitle = rs.movie_name || rs.movie?.title || "";
      const eventCode = rs.movie?.event_code || "";
      const city = rs.movie?.city || "";
      const items = (rs.shows || []).map((s) => ({
        ...s,
        movie: s.movie || movieTitle,
        event_code: s.event_code || eventCode,
        city: s.city || city,
        language: s.language || rs.language,
        booking_url: s.booking_url || rs.booking_url
      }));
      return { items, sourceUpdatedAtHint: null };
    }
    if (Array.isArray(obj.items)) {
      return {
        items: obj.items,
        sourceUpdatedAtHint: typeof obj.generatedAt === "string" ? obj.generatedAt : null
      };
    }
  }
  return { items: [], sourceUpdatedAtHint: null };
}
function normalizeBmsPayload(payload, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const fetchedAt = new Date(nowMs).toISOString();
  const sourceType = options.sourceType ?? "monitor_api";
  const pruneExpired2 = options.pruneExpired ?? true;
  const { items, sourceUpdatedAtHint } = extractRawItems(payload);
  let newestSourceUpdated = sourceUpdatedAtHint || fetchedAt;
  const dedupedShows = /* @__PURE__ */ new Map();
  const rejectedReasons = [];
  let expiredRemoved = 0;
  for (let i = 0; i < items.length; i += 1) {
    const raw = items[i];
    const movieTitle = String(raw.movie ?? raw.movieName ?? "").trim();
    const theatreName = String(raw.venue_name ?? raw.venueName ?? raw.theatre ?? raw.theatreName ?? "").trim();
    if (!movieTitle || !theatreName) {
      rejectedReasons.push(`row[${i}]: missing movie title or venue name`);
      continue;
    }
    const showDate = normalizeShowDate(raw.date_code ?? raw.dateCode ?? raw.date ?? raw.showDate);
    if (!showDate) {
      rejectedReasons.push(`row[${i}]: invalid show date`);
      continue;
    }
    const parsedTime = normalizeShowTime(raw.time ?? raw.showTime, raw.time_code);
    if (!parsedTime) {
      rejectedReasons.push(`row[${i}]: invalid show time`);
      continue;
    }
    const ist = buildIstStartsAt(showDate, parsedTime.time24);
    if (!ist) {
      rejectedReasons.push(`row[${i}]: invalid IST timestamp`);
      continue;
    }
    if (pruneExpired2 && isExpiredShowtime(ist.startsAt, nowMs)) {
      expiredRemoved += 1;
      continue;
    }
    const geo = mapKeralasDistrict({
      city: raw.city,
      district: raw.district,
      venueName: theatreName
    });
    const { language, formatHint } = splitBmsLanguageMetadata(raw.language);
    const { format, formatRaw } = normalizeFormatLabel(raw.screen_attr ?? raw.format ?? formatHint);
    const availability = parseAvailability(raw.categories, raw.available);
    const lowestInr = extractLowestPriceInr(availability.categories, raw.price);
    const priceFromPaise = lowestInr !== null ? Math.round(lowestInr * 100) : 0;
    const externalMovieId = String(raw.event_code ?? raw.eventCode ?? slugifyText(movieTitle)).trim();
    const externalTheatreId = String(raw.venue_code ?? raw.venueCode ?? slugifyText(theatreName)).trim();
    const externalShowId = String(raw.session_id ?? raw.sessionId ?? `${externalTheatreId}-${showDate}-${parsedTime.time24}`).trim();
    const sourceUpdatedAt = String(raw.source_updated_at ?? raw.checked_at ?? fetchedAt).trim() || fetchedAt;
    if (sourceUpdatedAt > newestSourceUpdated) newestSourceUpdated = sourceUpdatedAt;
    const normMovie = normalizeMovieTitle(movieTitle);
    const normTheatre = normalizeTheatreName(theatreName);
    const dedupKey = `${externalTheatreId}|${externalMovieId}|${showDate}|${parsedTime.time24}|${language}|${format}`;
    const show = {
      id: `bms-show-${slugifyText(dedupKey) || i}`,
      provider: "bookmyshow",
      source: "bookmyshow",
      sourceType,
      sourceUpdatedAt,
      fetchedAt,
      externalMovieId,
      externalTheatreId,
      externalShowId,
      movieTitle,
      normalizedMovieTitle: normMovie,
      language,
      posterUrl: raw.poster_url || raw.posterUrl || null,
      theatreName,
      normalizedTheatreName: normTheatre,
      city: geo.city,
      citySlug: geo.citySlug,
      district: geo.district,
      districtSlug: geo.districtSlug,
      districtConfidence: geo.confidence,
      showDate,
      showTime: parsedTime.time24,
      displayTime: parsedTime.displayTime,
      startsAt: ist.startsAt,
      format,
      formatRaw,
      screen: raw.screen ? String(raw.screen).trim() : null,
      priceInr: lowestInr,
      priceFromPaise,
      currency: "INR",
      availability,
      bookingUrl: defaultBookingUrl(geo.citySlug, externalMovieId, raw.booking_url ?? raw.bookingUrl),
      expiresAtMs: ist.ms
    };
    dedupedShows.set(dedupKey, show);
  }
  const shows = [...dedupedShows.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const moviesMap = /* @__PURE__ */ new Map();
  const theatresMap = /* @__PURE__ */ new Map();
  for (const s of shows) {
    const movieKey = `${s.normalizedMovieTitle}::${s.externalMovieId}`;
    if (!moviesMap.has(movieKey)) {
      moviesMap.set(movieKey, {
        id: `bms-mov-${slugifyText(s.externalMovieId || s.movieTitle)}`,
        slug: slugifyText(s.movieTitle) || slugifyText(s.externalMovieId),
        title: s.movieTitle,
        externalMovieId: s.externalMovieId,
        languages: s.language !== "Not provided" ? [s.language] : [],
        posterUrl: s.posterUrl,
        formats: [s.format],
        source: "bookmyshow",
        sourceUpdatedAt: s.sourceUpdatedAt,
        fetchedAt: s.fetchedAt
      });
    } else {
      const m = moviesMap.get(movieKey);
      if (s.language !== "Not provided" && !m.languages.includes(s.language)) m.languages.push(s.language);
      if (!m.formats.includes(s.format)) m.formats.push(s.format);
      if (!m.posterUrl && s.posterUrl) m.posterUrl = s.posterUrl;
    }
    const tKey = theatreMatchKey(s.theatreName, s.districtSlug);
    if (!theatresMap.has(tKey)) {
      theatresMap.set(tKey, {
        id: `bms-thr-${slugifyText(s.externalTheatreId || tKey)}`,
        slug: slugifyText(`${s.theatreName}-${s.districtSlug}`),
        name: s.theatreName,
        normalizedName: s.normalizedTheatreName,
        externalTheatreId: s.externalTheatreId,
        city: s.city,
        district: s.district,
        districtSlug: s.districtSlug,
        formats: [s.format],
        source: "bookmyshow",
        sourceUpdatedAt: s.sourceUpdatedAt,
        lastUpdatedAt: s.sourceUpdatedAt
      });
    } else {
      const t = theatresMap.get(tKey);
      if (!t.formats.includes(s.format)) t.formats.push(s.format);
    }
  }
  return {
    provider: "bookmyshow",
    sourceType,
    fetchedAt,
    sourceUpdatedAt: newestSourceUpdated,
    snapshotHash: stableHash(shows),
    movies: [...moviesMap.values()],
    theatres: [...theatresMap.values()],
    shows,
    expiredRemoved,
    rejectedCount: rejectedReasons.length,
    rejectedReasons
  };
}

// src/providers/bookmyshow-monitor/index.ts
function parseCsvToBmsItems(csvText) {
  const lines = String(csvText ?? "").trim().split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const out = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(",").map((c) => c.trim());
    const row = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] ?? "";
    });
    const movie = row.movie || row.movie_name || row.title || "";
    const venue = row.theatre || row.venue || row.venue_name || row.theatre_name || "";
    if (!movie || !venue) continue;
    out.push({
      movie,
      event_code: row.event_code || row.external_movie_id || void 0,
      venue_name: venue,
      venue_code: row.venue_code || row.external_theatre_id || void 0,
      city: row.city || row.district || "",
      district: row.district || void 0,
      date_code: row.date || row.show_date || row.date_code || "",
      time: row.time || row.show_time || "",
      language: row.language || "",
      screen_attr: row.format || row.screen_attr || "2D",
      price: row.price ? Number(row.price) : null,
      booking_url: row.booking_url || void 0
    });
  }
  return out;
}
var BookMyShowMonitorService = class {
  config;
  client;
  snapshot = null;
  connectionStatus;
  lastAttemptAt = null;
  lastSuccessAt = null;
  failedRequests = 0;
  consecutiveFailures = 0;
  duplicateSkips = 0;
  expiredCleaned = 0;
  lastError = null;
  recentErrors = [];
  syncInProgress = false;
  timer = null;
  constructor(options = {}) {
    this.config = options.config ?? loadBmsConfig();
    this.client = new BmsMonitorClient(this.config, options.fetchFn);
    this.connectionStatus = !this.config.enabled || this.config.method === "disabled" ? "disabled" : this.config.method === "manual" ? "manual_only" : this.config.apiUrl ? "configured" : "manual_only";
  }
  pushError(stage, message) {
    const clean = String(message).slice(0, 400);
    this.lastError = clean;
    this.recentErrors.unshift({ at: (/* @__PURE__ */ new Date()).toISOString(), stage, message: clean });
    if (this.recentErrors.length > 20) this.recentErrors.length = 20;
  }
  /** Removes expired showtimes from in-memory snapshot without altering valid shows. */
  pruneExpired(nowMs = Date.now()) {
    if (!this.snapshot) return 0;
    const before = this.snapshot.shows.length;
    const activeShows = this.snapshot.shows.filter((s) => !isExpiredShowtime(s.startsAt, nowMs));
    const removed = before - activeShows.length;
    if (removed > 0) {
      this.expiredCleaned += removed;
      const activeMovieIds = new Set(activeShows.map((s) => s.externalMovieId));
      const activeTheatreKeys = new Set(activeShows.map((s) => `${s.districtSlug}::${s.normalizedTheatreName}`));
      this.snapshot = {
        ...this.snapshot,
        shows: activeShows,
        movies: this.snapshot.movies.filter((m) => activeMovieIds.has(m.externalMovieId)),
        theatres: this.snapshot.theatres.filter((t) => activeTheatreKeys.has(`${t.districtSlug}::${t.normalizedName}`))
      };
    }
    return removed;
  }
  getActiveShows(nowMs = Date.now()) {
    this.pruneExpired(nowMs);
    return this.snapshot?.shows ?? [];
  }
  getSnapshot(nowMs = Date.now()) {
    this.pruneExpired(nowMs);
    return this.snapshot;
  }
  async syncNow(options = {}) {
    if (!this.config.enabled || this.config.method === "disabled") {
      this.connectionStatus = "disabled";
      return { ok: false, status: "disabled", fetched: 0, expiredRemoved: 0, error: "BookMyShow Monitor is disabled (BMS_ENABLED=false)." };
    }
    if (this.config.method === "manual") {
      this.connectionStatus = "manual_only";
      return { ok: false, status: "manual_only", fetched: 0, expiredRemoved: 0, error: "Manual mode active (BMS_METHOD=manual). Use authorized import." };
    }
    if (this.syncInProgress) {
      return { ok: false, status: this.connectionStatus, fetched: 0, expiredRemoved: 0, error: "Synchronization already in progress." };
    }
    this.syncInProgress = true;
    const nowMs = options.nowMs ?? Date.now();
    this.lastAttemptAt = new Date(nowMs).toISOString();
    try {
      let rawPayload;
      let watchesBlocked = false;
      if (this.config.method === "feed") {
        rawPayload = await this.client.fetchAuthorizedFeed();
      } else {
        const dataset = await this.client.fetchDataset();
        if (dataset.length) {
          rawPayload = dataset;
        } else {
          const watches = await this.client.fetchWatches();
          watchesBlocked = watches.some((w) => w.status === "blocked" || w.last_result?.status === "blocked");
          rawPayload = watches;
        }
      }
      const normalized = normalizeBmsPayload(rawPayload, {
        sourceType: this.config.method === "feed" ? "authorized_feed" : "monitor_api",
        nowMs,
        pruneExpired: true
      });
      this.expiredCleaned += normalized.expiredRemoved;
      if (normalized.shows.length === 0) {
        this.failedRequests += 1;
        this.consecutiveFailures += 1;
        if (watchesBlocked) {
          this.connectionStatus = "blocked";
          const errMsg2 = "BookMyShow-Monitor watches report upstream Cloudflare blocking (0 shows retrieved).";
          this.pushError("blocked", errMsg2);
          return { ok: false, status: "blocked", fetched: 0, expiredRemoved: normalized.expiredRemoved, error: errMsg2 };
        }
        this.connectionStatus = "configured";
        const errMsg = normalized.rejectedCount > 0 ? `Retrieved 0 usable showtimes (${normalized.rejectedCount} entries rejected or incomplete).` : "BookMyShow-Monitor returned 0 showtime records (empty dataset / no active watches).";
        this.pushError("empty_dataset", errMsg);
        return { ok: false, status: "configured", duplicate: false, fetched: 0, expiredRemoved: normalized.expiredRemoved, error: errMsg };
      }
      this.consecutiveFailures = 0;
      this.connectionStatus = "connected";
      this.lastSuccessAt = normalized.fetchedAt;
      this.lastError = null;
      if (this.snapshot && this.snapshot.snapshotHash === normalized.snapshotHash && this.snapshot.shows.length > 0) {
        this.duplicateSkips += 1;
        this.snapshot = {
          ...this.snapshot,
          fetchedAt: normalized.fetchedAt,
          sourceUpdatedAt: normalized.sourceUpdatedAt
        };
        return {
          ok: true,
          status: "connected",
          duplicate: true,
          fetched: normalized.shows.length,
          expiredRemoved: normalized.expiredRemoved
        };
      }
      this.snapshot = normalized;
      return {
        ok: true,
        status: "connected",
        duplicate: false,
        fetched: normalized.shows.length,
        expiredRemoved: normalized.expiredRemoved
      };
    } catch (err) {
      this.failedRequests += 1;
      this.consecutiveFailures += 1;
      if (err instanceof BmsMonitorError) {
        this.connectionStatus = err.code === "BLOCKED" ? "blocked" : err.code === "UNAUTHORIZED" ? "unauthorized" : err.code === "DISABLED" ? "disabled" : "error";
        this.pushError(err.code.toLowerCase(), err.message);
        return { ok: false, status: this.connectionStatus, fetched: 0, expiredRemoved: 0, error: err.message };
      }
      const msg = err instanceof Error ? err.message : "Unknown error syncing BMS Monitor";
      this.connectionStatus = "error";
      this.pushError("sync", msg);
      return { ok: false, status: "error", fetched: 0, expiredRemoved: 0, error: msg };
    } finally {
      this.syncInProgress = false;
    }
  }
  /**
   * Authorized-feed / manual import fallback when direct BMS access is Cloudflare-blocked.
   * Accepts BMS Monitor /api/v1/dataset JSON, /api/v1/run-sync JSON, watches JSON, or CSV text.
   */
  importAuthorizedPayload(input, options = {}) {
    const nowMs = options.nowMs ?? Date.now();
    const raw = options.format === "csv" && typeof input === "string" ? parseCsvToBmsItems(input) : typeof input === "string" ? JSON.parse(input) : input;
    const normalized = normalizeBmsPayload(raw, {
      sourceType: options.sourceType ?? "manual_import",
      nowMs,
      pruneExpired: true
    });
    this.expiredCleaned += normalized.expiredRemoved;
    this.lastAttemptAt = normalized.fetchedAt;
    if (normalized.shows.length === 0) {
      const msg = normalized.rejectedCount > 0 ? `Manual import rejected all ${normalized.rejectedCount} entries (0 usable showtimes).` : "Manual import contained 0 usable showtime records.";
      this.pushError("manual_import_empty", msg);
      return normalized;
    }
    this.snapshot = normalized;
    this.lastSuccessAt = normalized.fetchedAt;
    if (this.connectionStatus === "disabled" || this.connectionStatus === "error" || this.connectionStatus === "blocked") {
      this.connectionStatus = "manual_only";
    }
    this.lastError = null;
    return normalized;
  }
  compareWithDistrict(params) {
    const activeShows = this.getActiveShows();
    return buildCrossPlatformComparison({
      districtTheatres: params.districtTheatres,
      districtMovies: params.districtMovies,
      bmsShows: activeShows,
      bmsStatus: this.connectionStatus,
      bmsSourceType: this.snapshot?.sourceType ?? null,
      bmsLastUpdatedAt: this.lastSuccessAt,
      bmsSourceUpdatedAt: this.snapshot?.sourceUpdatedAt ?? this.lastSuccessAt,
      districtLastUpdatedAt: params.districtLastUpdatedAt,
      movieTitleFilter: params.movieTitleFilter,
      districtSlugFilter: params.districtSlugFilter
    });
  }
  getDistrictCoverage() {
    const shows = this.getActiveShows();
    return KERALA_DISTRICT_DEFS.map((def) => {
      const inDist = shows.filter((s) => s.districtSlug === def.slug);
      const operationalStatus = inDist.length > 0 ? this.connectionStatus === "blocked" ? "partially_operational" : "operational" : this.connectionStatus === "blocked" || this.connectionStatus === "error" || this.connectionStatus === "unauthorized" ? "source_unavailable" : this.lastAttemptAt !== null ? "no_data" : "not_tested";
      return {
        district: def.district,
        slug: def.slug,
        nativeBmsSupport: def.nativeBmsSupport,
        operationalStatus,
        theatresCount: new Set(inDist.map((s) => s.normalizedTheatreName)).size,
        moviesCount: new Set(inDist.map((s) => s.normalizedMovieTitle)).size,
        showtimesCount: inDist.length
      };
    });
  }
  getStatus(nowMs = Date.now()) {
    const shows = this.getActiveShows(nowMs);
    const freshnessMin = this.lastSuccessAt ? Math.max(0, Math.round((nowMs - Date.parse(this.lastSuccessAt)) / 6e4)) : null;
    const coverage = this.getDistrictCoverage();
    return {
      enabled: this.config.enabled,
      method: this.config.method,
      connectionStatus: this.connectionStatus,
      sourceAttribution: "BookMyShow (via BookMyShow-Monitor)",
      sourceType: this.snapshot?.sourceType ?? null,
      apiUrlConfigured: Boolean(this.config.apiUrl),
      apiKeyConfigured: Boolean(this.config.apiKey),
      refreshIntervalSec: this.config.refreshIntervalSec,
      lastAttemptAt: this.lastAttemptAt,
      lastSuccessAt: this.lastSuccessAt,
      sourceUpdatedAt: this.snapshot?.sourceUpdatedAt ?? null,
      dataFreshnessMinutes: freshnessMin,
      moviesCount: this.snapshot?.movies.length ?? 0,
      theatresCount: this.snapshot?.theatres.length ?? 0,
      showtimesCount: shows.length,
      operationalDistrictsCount: coverage.filter((d) => d.operationalStatus === "operational").length,
      partialDistrictsCount: coverage.filter((d) => d.operationalStatus === "partially_operational").length,
      unavailableDistrictsCount: coverage.filter((d) => d.operationalStatus === "source_unavailable").length,
      noDataDistrictsCount: coverage.filter((d) => d.operationalStatus === "no_data").length,
      notTestedDistrictsCount: coverage.filter((d) => d.operationalStatus === "not_tested").length,
      movieDiscoveryStatus: (this.snapshot?.movies.length ?? 0) > 0 ? "operational" : this.connectionStatus === "blocked" ? "source_unavailable" : this.lastAttemptAt ? "no_data" : "not_tested",
      theatreDiscoveryStatus: (this.snapshot?.theatres.length ?? 0) > 0 ? "operational" : this.connectionStatus === "blocked" ? "source_unavailable" : this.lastAttemptAt ? "no_data" : "not_tested",
      failedRequests: this.failedRequests,
      consecutiveFailures: this.consecutiveFailures,
      duplicateSkips: this.duplicateSkips,
      expiredCleaned: this.expiredCleaned,
      lastError: this.lastError,
      recentErrors: [...this.recentErrors],
      districtCoverage: coverage,
      nativeKeralaCities: KERALA_DISTRICT_DEFS.filter((d) => d.nativeBmsSupport).map((d) => d.district),
      syncInProgress: this.syncInProgress
    };
  }
  startScheduler(options = {}) {
    this.stopScheduler();
    if (!this.config.enabled || this.config.method === "disabled" || this.config.method === "manual") {
      return false;
    }
    if (options.runImmediately) {
      this.syncNow().catch(() => {
      });
    }
    this.timer = setInterval(() => {
      this.syncNow().catch(() => {
      });
    }, this.config.refreshIntervalSec * 1e3);
    if (typeof this.timer.unref === "function") this.timer.unref();
    return true;
  }
  stopScheduler() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
};
var defaultBmsMonitorService = new BookMyShowMonitorService();

// apps/api/src/routes/bmsScraperBridge.ts
async function runPythonScraperCli(args) {
  if (typeof process === "undefined" || !process.versions?.node) {
    return null;
  }
  try {
    const [{ execFile }, { promisify }, pathMod, fsMod] = await Promise.all([
      import("node:child_process"),
      import("node:util"),
      import("node:path"),
      import("node:fs")
    ]);
    const execFileAsync = promisify(execFile);
    const scraperDir = pathMod.resolve(process.cwd(), "kerala-movie-comparison", "bms_scraper");
    const pyExe = process.platform === "win32" ? pathMod.join(scraperDir, ".venv", "Scripts", "python.exe") : pathMod.join(scraperDir, ".venv", "bin", "python");
    if (!fsMod.existsSync(pyExe)) return null;
    const { stdout } = await execFileAsync(pyExe, ["-m", "bms_scraper.cli", ...args], {
      cwd: scraperDir,
      timeout: 24e4,
      maxBuffer: 12 * 1024 * 1024
    });
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}
async function getPythonScraperHealth() {
  return runPythonScraperCli(["status", "--json"]);
}
async function getPythonScraperLogs() {
  const health = await getPythonScraperHealth();
  if (!health) return null;
  return {
    jobs: health.recentJobs ?? [],
    errors: health.recentErrors ?? []
  };
}
async function getBmsDistrictBrowse(district, date) {
  const args = ["browse", "--district", district, "--json"];
  if (date) args.push("--date", date);
  return runPythonScraperCli(args);
}

// apps/api/src/index.ts
var app = new Hono3().basePath("/api/v1");
app.route("/ingest", ingest_default);
app.route("/catalog", catalog_default);
var configuredOrigins = (typeof process !== "undefined" ? process.env.ALLOWED_ORIGINS : "")?.split(",").map((value) => value.trim()).filter(Boolean) ?? [];
app.use("*", cors({
  origin: (origin) => {
    if (!origin) return "*";
    if (configuredOrigins.length > 0) return configuredOrigins.includes(origin) ? origin : configuredOrigins[0];
    return origin;
  }
}));
app.use("*", bodyLimit({ maxSize: 2e6 }));
app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "geolocation=(self), microphone=()");
});
var reports = [];
var alerts = [];
var claims = [];
var operators = [];
var operatorShows = /* @__PURE__ */ new Map();
var sessions = /* @__PURE__ */ new Map();
var rateBuckets = /* @__PURE__ */ new Map();
var tmdbApiKey = typeof process !== "undefined" ? process.env.TMDB_API_KEY ?? "" : "";
var adminSecret = typeof process !== "undefined" ? process.env.ADMIN_SECRET ?? "" : "";
var keralaRegions = [
  ["Alappuzha", 9.4981, 76.3388],
  ["Ernakulam", 9.9816, 76.2999],
  ["Idukki", 9.9189, 77.1025],
  ["Kannur", 11.8745, 75.3704],
  ["Kasaragod", 12.4996, 74.9869],
  ["Kollam", 8.8932, 76.6141],
  ["Kottayam", 9.5916, 76.5222],
  ["Kozhikode", 11.2588, 75.7804],
  ["Malappuram", 11.051, 76.0711],
  ["Palakkad", 10.7867, 76.6548],
  ["Pathanamthitta", 9.2648, 76.787],
  ["Thiruvananthapuram", 8.5241, 76.9366],
  ["Thrissur", 10.5276, 76.2144],
  ["Wayanad", 11.6854, 76.132]
].map(([district, lat, lng]) => ({ id: `reg-${String(district).toLowerCase()}`, state: "Kerala", district: String(district), city: String(district), slug: String(district).toLowerCase().replaceAll(" ", "-"), lat: Number(lat), lng: Number(lng), isActive: true }));
var theatreCache = /* @__PURE__ */ new Map();
function regionFor(value) {
  const normalized = (value ?? "Ernakulam").trim().toLowerCase().replaceAll(" ", "-");
  if (normalized === "kochi") return keralaRegions.find((region) => region.slug === "ernakulam") ?? demoRegion;
  return keralaRegions.find((region) => region.slug === normalized || region.district.toLowerCase() === (value ?? "").trim().toLowerCase()) ?? demoRegion;
}
async function directoryTheatres(region) {
  const cached = theatreCache.get(region.slug);
  if (cached && cached.expiresAt > Date.now()) return cached.theatres;
  try {
    const theatres = await fetchOsmCinemas(region);
    theatreCache.set(region.slug, { theatres, expiresAt: Date.now() + 15 * 6e4 });
    return theatres;
  } catch {
    return [];
  }
}
var movieCache = /* @__PURE__ */ new Map();
async function catalogMovies() {
  const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(/* @__PURE__ */ new Date());
  const cached = movieCache.get(dayKey);
  if (cached && cached.expiresAt > Date.now()) return cached;
  const fallback = dailyRankedDemoMovies();
  const liveMovies = snapshotMovies();
  if (liveMovies.length) {
    const orcaLive = await enrichMoviesWithOrca(liveMovies);
    const enrichedAll = await enrichMoviesWithTmdb(orcaLive, tmdbApiKey);
    const enrichedLive = enrichedAll;
    let upcomingMovies = [];
    if (tmdbApiKey) {
      try {
        const liveSlugs = new Set(enrichedAll.map((m) => m.slug.toLowerCase()));
        const liveTitles = new Set(enrichedAll.map((m) => m.title.toLowerCase().trim()));
        const tmdbList = await fetchTmdbCatalog(demoRegion, tmdbApiKey);
        upcomingMovies = tmdbList.filter((m) => m.status === "upcoming" && Boolean(m.posterUrl) && !liveSlugs.has(m.slug.toLowerCase()) && !liveTitles.has(m.title.toLowerCase().trim())).slice(0, 10);
        upcomingMovies = (await enrichMoviesWithOrca(upcomingMovies)).filter((m) => Boolean(m.posterUrl));
      } catch {
        upcomingMovies = [];
      }
    }
    const movies = [...enrichedLive, ...upcomingMovies];
    const entry = { movies, dataQuality: "live", source: "district", expiresAt: Date.now() + 6 * 36e5 };
    movieCache.clear();
    movieCache.set(dayKey, entry);
    return entry;
  }
  if (!tmdbApiKey) return { movies: fallback, dataQuality: "demo", source: "demo" };
  try {
    const movies = await fetchTmdbCatalog(demoRegion, tmdbApiKey);
    const entry = {
      movies: movies.length ? movies : fallback,
      dataQuality: movies.length ? "live" : "demo",
      source: movies.length ? "tmdb" : "demo",
      expiresAt: Date.now() + 6 * 36e5
    };
    movieCache.clear();
    movieCache.set(dayKey, entry);
    return entry;
  } catch {
    return { movies: fallback, dataQuality: "demo", source: "demo" };
  }
}
var requestId = () => crypto.randomUUID();
var base64 = (bytes) => btoa(String.fromCharCode(...bytes));
var fromBase64 = (value) => Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
var jsonError = (c, code, message, status, details) => c.json({ error: { code, message, ...details ? { details } : {}, requestId: requestId() } }, status);
async function passwordHash(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 12e4, hash: "SHA-256" }, key, 256));
  return `pbkdf2$120000$${base64(salt)}$${base64(bits)}`;
}
async function passwordMatches(password, stored) {
  const [, iterations, saltValue, hashValue] = stored.split("$");
  if (!iterations || !saltValue || !hashValue) return false;
  const salt = fromBase64(saltValue);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: Number(iterations), hash: "SHA-256" }, key, 256));
  const expected = fromBase64(hashValue);
  if (bits.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < bits.length; i += 1) diff |= bits[i] ^ expected[i];
  return diff === 0;
}
function pruneExpired(now = Date.now()) {
  if (rateBuckets.size > 500) {
    for (const [k, v] of rateBuckets) if (v.resetAt < now) rateBuckets.delete(k);
  }
  if (sessions.size > 500) {
    for (const [k, v] of sessions) if (v.expiresAt < now) sessions.delete(k);
  }
}
function limited(c, key, max = 20) {
  const now = Date.now();
  pruneExpired(now);
  const address = c.req.header("x-real-ip") ?? c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const bucketKey = `${key}:${address}`;
  const bucket = rateBuckets.get(bucketKey);
  if (!bucket || bucket.resetAt < now) {
    rateBuckets.set(bucketKey, { count: 1, resetAt: now + 6e4 });
    return false;
  }
  bucket.count += 1;
  return bucket.count > max;
}
function session(c) {
  const token = (c.req.header("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const value = sessions.get(token);
  if (!value || value.expiresAt < Date.now()) {
    if (value) sessions.delete(token);
    return null;
  }
  return operators.find((operator) => operator.id === value.operatorId) ?? null;
}
function isAdminOrOperatorAuthorized(c) {
  if (session(c)) return true;
  if (adminSecret && c.req.header("x-admin-secret") === adminSecret) return true;
  if (!adminSecret) {
    const host = (c.req.header("host") ?? "").toLowerCase();
    let reqHostname = "";
    try {
      reqHostname = new URL(c.req.url).hostname.toLowerCase();
    } catch {
      reqHostname = "";
    }
    const checkHost = host || reqHostname;
    if (checkHost.startsWith("127.0.0.1") || checkHost.startsWith("localhost")) return true;
  }
  return false;
}
app.onError((error, c) => {
  const isValidation = error instanceof SyntaxError || error.name === "ZodError";
  return jsonError(c, isValidation ? "VALIDATION_ERROR" : "INTERNAL_ERROR", isValidation ? "Request payload is invalid" : "Unexpected server error", isValidation ? 400 : 500);
});
app.notFound((c) => jsonError(c, "NOT_FOUND", "Route not found", 404));
app.get("/health", (c) => c.json({ ok: true, service: "showscout-api", timestamp: (/* @__PURE__ */ new Date()).toISOString() }));
app.get("/coverage", (c) => c.json({ data: { ...snapshotCoverage(), bookmyshow: defaultBmsMonitorService.getStatus() } }));
app.get("/districts/:slug", async (c) => {
  const slug = c.req.param("slug");
  const districtData = snapshotDistrictPage(slug);
  if (!districtData) return jsonError(c, "NOT_FOUND", "District not found", 404);
  const [orcaEnriched, bmsLive] = await Promise.all([
    districtData.movies.length ? enrichMoviesWithOrca(districtData.movies) : Promise.resolve([]),
    getBmsDistrictBrowse(slug, c.req.query("date") || void 0).catch(() => null)
  ]);
  if (orcaEnriched.length) {
    districtData.movies = await enrichMoviesWithTmdb(orcaEnriched, tmdbApiKey);
  }
  return c.json({
    data: { ...districtData, ...bmsLive ? { bookmyshow: bmsLive } : {} },
    meta: { source: "district", dataQuality: "live", lastUpdatedAt: SNAPSHOT_GENERATED_AT }
  });
});
app.get("/bms/showtimes", async (c) => {
  const district = c.req.query("district") || "ernakulam";
  const dateParam = c.req.query("date");
  if (dateParam && !/^(today|tomorrow|\d{4}-\d{2}-\d{2})$/i.test(dateParam)) {
    return jsonError(c, "VALIDATION_ERROR", "date must be today, tomorrow, or YYYY-MM-DD", 400);
  }
  const regionMatch = keralaRegions.find(
    (r) => r.slug === district.toLowerCase() || r.district.toLowerCase() === district.toLowerCase() || district.toLowerCase() === "kochi" && r.slug === "ernakulam" || district.toLowerCase() === "triv" && r.slug === "thiruvananthapuram" || district.toLowerCase() === "thodupuzha" && r.slug === "idukki"
  );
  if (!regionMatch) {
    return jsonError(c, "VALIDATION_ERROR", `Unknown Kerala district: ${district}`, 400);
  }
  const bmsLive = await getBmsDistrictBrowse(regionMatch.slug, dateParam || void 0);
  if (!bmsLive) return jsonError(c, "UNAVAILABLE", "Local BMS SQLite bridge unavailable on this host", 503);
  const theatreFilter = c.req.query("theatre")?.toLowerCase();
  const filtered = theatreFilter ? bmsLive.showtimes.filter((s) => s.theatreName.toLowerCase().includes(theatreFilter)) : bmsLive.showtimes;
  return c.json({
    data: filtered,
    theatres: bmsLive.theatres,
    movies: bmsLive.movies,
    meta: {
      source: "BookMyShow",
      district: bmsLive.district,
      districtSlug: bmsLive.districtSlug,
      todayDate: bmsLive.todayDate,
      tomorrowDate: bmsLive.tomorrowDate,
      lastUpdatedAt: bmsLive.lastUpdatedAt,
      screenInformationStatus: bmsLive.screenInformationStatus
    }
  });
});
app.get("/bms/theatres", async (c) => {
  const district = c.req.query("district") || "ernakulam";
  const bmsLive = await getBmsDistrictBrowse(district);
  if (!bmsLive) return jsonError(c, "UNAVAILABLE", "Local BMS SQLite bridge unavailable on this host", 503);
  return c.json({ data: bmsLive.theatres, meta: { source: "BookMyShow", district: bmsLive.district, lastUpdatedAt: bmsLive.lastUpdatedAt } });
});
app.get("/bms/movies", async (c) => {
  const district = c.req.query("district") || "ernakulam";
  const bmsLive = await getBmsDistrictBrowse(district);
  if (!bmsLive) return jsonError(c, "UNAVAILABLE", "Local BMS SQLite bridge unavailable on this host", 503);
  return c.json({ data: bmsLive.movies, meta: { source: "BookMyShow", district: bmsLive.district, lastUpdatedAt: bmsLive.lastUpdatedAt } });
});
app.get("/regions", (c) => c.json({ data: keralaRegions, attribution: "\xA9 OpenStreetMap contributors" }));
app.get("/movies", async (c) => {
  const catalog2 = await catalogMovies();
  return c.json({ data: catalog2.movies, meta: { dataQuality: catalog2.dataQuality, source: catalog2.source, lastUpdatedAt: SNAPSHOT_GENERATED_AT || (/* @__PURE__ */ new Date()).toISOString(), attribution: SNAPSHOT_ATTRIBUTION } });
});
app.get("/movies/:slug", async (c) => {
  const catalog2 = await catalogMovies();
  const slug = c.req.param("slug");
  const movie = catalog2.movies.find((item) => item.slug === slug || item.id === slug);
  if (!movie) return jsonError(c, "NOT_FOUND", "Movie not found", 404);
  const year = movie.releaseDate ? Number.parseInt(String(movie.releaseDate).slice(0, 4), 10) : null;
  const [details, screening] = await Promise.all([
    fetchOrcaMovieDetails(movie.title, Number.isFinite(year) ? year : null).catch(() => null),
    Promise.resolve().then(() => snapshotTheatresForMovie(movie.slug || movie.id)).catch(() => ({ dates: [], languages: [], theatres: [] }))
  ]);
  return c.json({
    data: movie,
    details,
    dates: screening.dates,
    languages: screening.languages,
    theatres: screening.theatres,
    meta: { source: movie.source, lastUpdatedAt: movie.lastUpdatedAt, attribution: SNAPSHOT_ATTRIBUTION }
  });
});
app.get("/theatres", async (c) => {
  const region = regionFor(c.req.query("region") ?? c.req.query("district"));
  if (hasDistrictSnapshot()) {
    const districtPage = snapshotDistrictPage(region.slug);
    const liveTheatres = districtPage?.theatres ?? [];
    return c.json({
      data: liveTheatres,
      region,
      nearestTheatres: districtPage?.nearestTheatres ?? [],
      meta: {
        dataQuality: "live",
        source: "district",
        lastUpdatedAt: SNAPSHOT_GENERATED_AT,
        emptyReason: liveTheatres.length === 0 ? "no_district_listing" : void 0
      },
      attribution: SNAPSHOT_ATTRIBUTION
    });
  }
  const curated = createDistrictTheatres(region);
  const osmTheatres = await Promise.race([
    directoryTheatres(region),
    new Promise((resolve) => setTimeout(() => resolve([]), 2500))
  ]);
  const seen = new Set(curated.map((t) => t.name.toLowerCase().replace(/[^a-z0-9]/g, "")));
  const extraOsm = osmTheatres.filter((t) => !seen.has(t.name.toLowerCase().replace(/[^a-z0-9]/g, "")));
  const theatres = [...curated, ...extraOsm];
  return c.json({
    data: theatres,
    region,
    meta: {
      dataQuality: extraOsm.length ? "directory" : "demo",
      source: extraOsm.length ? "curated+openstreetmap" : "demo",
      lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString()
    },
    attribution: "\xA9 OpenStreetMap contributors"
  });
});
app.get("/theatres/:slug", (c) => {
  const theatre = snapshotTheatreBySlug(c.req.param("slug")) ?? createDemoTheatres().find((item) => item.slug === c.req.param("slug"));
  return theatre ? c.json({ data: theatre }) : jsonError(c, "NOT_FOUND", "Theatre not found", 404);
});
app.get("/compare", async (c) => {
  const query = CompareQuerySchema.parse(c.req.query());
  const region = regionFor(query.region);
  const catalog2 = await catalogMovies();
  const movie = catalog2.movies.find((item) => item.slug === query.movie || item.id === query.movie) ?? demoMovies.find((item) => item.slug === query.movie || item.id === query.movie);
  if (!movie) return jsonError(c, "NOT_FOUND", "Movie not found", 404);
  const liveSnapshotTheatres = movie.source === "district" && hasDistrictSnapshot() ? snapshotTheatresForRegion(region.slug) : null;
  const baseTheatres = liveSnapshotTheatres !== null ? liveSnapshotTheatres : createDistrictTheatres(region);
  const districtView = movie.source === "district" ? snapshotDistrictPage(region.slug) : null;
  const theatres = sortTheatres(baseTheatres.map((theatre) => {
    const extraShows = operatorShows.get(theatre.id) ?? [];
    const combinedShows = [...theatre.shows, ...extraShows];
    const isTmdbFallback = movie.id.startsWith("tmdb-") && !combinedShows.some((s) => s.movieId === movie.id);
    const targetMovieId = isTmdbFallback ? demoMovies[0].id : movie.id;
    return {
      ...theatre,
      shows: combinedShows.filter(
        (show) => show.movieId === targetMovieId && (!query.date || show.startsAt.slice(0, 10) === query.date) && (!query.language || show.language === query.language) && (!query.format || show.format === query.format || "formatRaw" in show && show.formatRaw === query.format || "formatSlug" in show && show.formatSlug === query.format) && (!query.sound || show.soundSystem === query.sound) && (!query.maxPrice || show.priceFromPaise <= query.maxPrice)
      )
    };
  }).filter((theatre) => liveSnapshotTheatres === null || theatre.shows.length > 0), query.sort, query.lat != null && query.lng != null ? { lat: query.lat, lng: query.lng } : void 0).map((theatre) => ({ ...theatre, valueScore: valueScore(theatre) }));
  const hasOperatorData = theatres.some((t) => t.shows.some((s) => s.dataQuality === "operator_reported"));
  const hasLiveData = liveSnapshotTheatres !== null || theatres.some((t) => t.shows.some((s) => s.dataQuality === "live"));
  const dataQuality = hasOperatorData ? "operator_reported" : hasLiveData ? "live" : "demo";
  const source = hasOperatorData ? "operator" : hasLiveData ? "district" : "demo";
  const districtLastUpdated = hasLiveData ? SNAPSHOT_GENERATED_AT : (/* @__PURE__ */ new Date()).toISOString();
  const bmsActiveShows = defaultBmsMonitorService.getActiveShows();
  const liveDistrictTheatres = hasLiveData && movie.source !== "demo" ? theatres.map((t) => ({
    id: t.id,
    name: t.name,
    district: region.district,
    districtSlug: region.slug,
    lastUpdatedAt: t.lastUpdatedAt,
    shows: t.shows
  })) : [];
  const crossPlatform = bmsActiveShows.length > 0 ? defaultBmsMonitorService.compareWithDistrict({
    districtTheatres: liveDistrictTheatres,
    districtMovies: catalog2.movies.map((m) => ({ id: m.id, title: m.title, slug: m.slug })),
    districtLastUpdatedAt: hasLiveData ? districtLastUpdated : null,
    movieTitleFilter: movie.title,
    districtSlugFilter: region.slug
  }) : null;
  return c.json({
    data: {
      movie,
      region,
      theatres,
      nearestTheatres: districtView && !districtView.hasListedTheatres ? districtView.nearestTheatres : [],
      ...crossPlatform && bmsActiveShows.length > 0 ? { crossPlatform } : {}
    },
    meta: {
      dataQuality,
      source,
      lastUpdatedAt: districtLastUpdated,
      providers: {
        district: { active: theatres.length > 0, lastUpdatedAt: districtLastUpdated },
        bookmyshow: {
          active: bmsActiveShows.length > 0,
          status: defaultBmsMonitorService.getStatus().connectionStatus,
          lastUpdatedAt: defaultBmsMonitorService.getStatus().lastSuccessAt
        }
      }
    }
  });
});
app.get("/search/suggest", async (c) => {
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const catalog2 = await catalogMovies();
  const movies = catalog2.movies.filter((movie) => movie.title.toLowerCase().includes(q)).map((movie) => ({ type: "movie", title: movie.title, slug: movie.slug }));
  const theatrePool = hasDistrictSnapshot() ? snapshotAllTheatres() : createDemoTheatres();
  const theatres = theatrePool.filter((theatre) => theatre.name.toLowerCase().includes(q)).map((theatre) => ({ type: "theatre", title: theatre.name, slug: theatre.slug }));
  return c.json({ data: [...movies, ...theatres].slice(0, 8) });
});
app.get("/shows/:id", (c) => {
  const liveShow = snapshotShowById(c.req.param("id"));
  if (liveShow) {
    return c.json({
      data: {
        ...liveShow.show,
        theatre: liveShow.theatre,
        priceBreakdown: { basePaise: liveShow.show.priceFromPaise, convenienceFeePaise: 0, taxPaise: 0, totalPaise: liveShow.show.priceFromPaise },
        seatMap: null
      }
    });
  }
  const allTheatres = createDemoTheatres().map((t) => ({ ...t, shows: [...t.shows, ...operatorShows.get(t.id) ?? []] }));
  const show = allTheatres.flatMap((theatre) => theatre.shows.map((item) => ({ ...item, theatre }))).find((item) => item.id === c.req.param("id"));
  return show ? c.json({ data: { ...show, priceBreakdown: { basePaise: show.priceFromPaise, convenienceFeePaise: 0, taxPaise: 0, totalPaise: show.priceFromPaise }, seatMap: null } }) : jsonError(c, "NOT_FOUND", "Show not found", 404);
});
app.post("/feeds/:theatreId/shows", async (c) => {
  const operator = session(c);
  if (!operator) return jsonError(c, "UNAUTHORIZED", "A valid operator session is required", 401);
  if (operator.theatreId !== c.req.param("theatreId") || !operator.claimVerified) return jsonError(c, "FORBIDDEN", "Verified theatre ownership is required", 403);
  const theatre = createDemoTheatres().find((item) => item.id === c.req.param("theatreId"));
  if (!theatre) return jsonError(c, "NOT_FOUND", "Theatre not found", 404);
  const parsed = OperatorFeedSchema.safeParse(await c.req.json());
  if (!parsed.success) return jsonError(c, "VALIDATION_ERROR", "Feed did not match the operator schema", 400, parsed.error.flatten());
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const stored = parsed.data.shows.map((item, idx) => ({
    id: `op-show-${theatre.id}-${Date.now()}-${idx}`,
    movieId: item.movieId,
    theatreId: theatre.id,
    startsAt: item.startsAt,
    format: item.format,
    language: item.language,
    status: "selling",
    priceFromPaise: item.priceFromPaise,
    availableSeats: item.availableSeats ?? null,
    source: "operator",
    lastUpdatedAt: now,
    dataQuality: "operator_reported"
  }));
  operatorShows.set(theatre.id, [...operatorShows.get(theatre.id) ?? [], ...stored].slice(-200));
  return c.json({ data: { accepted: stored.length, theatreId: theatre.id, dataQuality: "operator_reported", receivedAt: now } }, 202);
});
app.post("/community/reports", async (c) => {
  if (limited(c, "reports")) return jsonError(c, "RATE_LIMITED", "Too many reports", 429);
  const parsed = CommunityReportSchema.safeParse(await c.req.json());
  if (!parsed.success) return jsonError(c, "VALIDATION_ERROR", "Report did not match the community schema", 400, parsed.error.flatten());
  const note = parsed.data.note.replace(/[<>]/g, "");
  const report = { id: `report-${reports.length + 1}`, ...parsed.data, note, status: "pending" };
  reports.push(report);
  if (reports.length > 1e3) reports.shift();
  return c.json({ data: report, message: "Report received for moderation" }, 202);
});
app.get("/community/reports", (c) => c.json({ data: reports.map((report) => ({ ...report, dataQuality: "community_reported" })) }));
app.get("/compare/stream", (c) => streamSSE(c, async (stream) => {
  await stream.writeSSE({ event: "freshness", data: JSON.stringify({ source: "demo", dataQuality: "demo", updatedAt: (/* @__PURE__ */ new Date()).toISOString() }) });
  await stream.sleep(1e3);
  await stream.writeSSE({ event: "heartbeat", data: JSON.stringify({ ok: true }) });
}));
app.get("/export.json", (c) => c.json({ attribution: "ShowScout demo dataset", dataQuality: "demo", regions: [demoRegion], movies: demoMovies, theatres: createDemoTheatres() }));
app.get("/admin/data-quality", (c) => {
  if (!session(c)) return jsonError(c, "UNAUTHORIZED", "A valid operator session is required", 401);
  const theatres = createDemoTheatres();
  const demoShowsCount = theatres.reduce((sum, t) => sum + t.shows.length, 0);
  const opShowsCount = Array.from(operatorShows.values()).reduce((sum, list) => sum + list.length, 0);
  const totalShows = Math.max(1, demoShowsCount + opShowsCount);
  const operatorReportedPercent = Math.round(opShowsCount / totalShows * 100);
  return c.json({
    data: {
      theatres: theatres.length,
      shows: demoShowsCount + opShowsCount,
      demoPercent: 100 - operatorReportedPercent,
      stalePercent: 0,
      operatorReportedPercent,
      providerHealth: [
        { provider: "demo", status: "healthy", lastRun: (/* @__PURE__ */ new Date()).toISOString() },
        { provider: "osm", status: theatreCache.size > 0 ? "healthy" : "ready", lastRun: theatreCache.size > 0 ? (/* @__PURE__ */ new Date()).toISOString() : null },
        { provider: "tmdb", status: tmdbApiKey ? "healthy" : "disabled", lastRun: tmdbApiKey ? (/* @__PURE__ */ new Date()).toISOString() : null },
        { provider: "bookmyshow", status: defaultBmsMonitorService.getStatus().connectionStatus, lastRun: defaultBmsMonitorService.getStatus().lastSuccessAt }
      ]
    }
  });
});
app.get("/admin/bms-monitor/status", (c) => {
  if (!isAdminOrOperatorAuthorized(c)) return jsonError(c, "UNAUTHORIZED", "Admin secret or valid operator session required", 401);
  return c.json({ data: defaultBmsMonitorService.getStatus() });
});
app.get("/admin/bms-scraper/status", async (c) => {
  if (!isAdminOrOperatorAuthorized(c)) return jsonError(c, "UNAUTHORIZED", "Admin secret or valid operator session required", 401);
  const scraper = await getPythonScraperHealth();
  return c.json({ data: scraper, fallback: defaultBmsMonitorService.getStatus() });
});
app.post("/admin/bms-scraper/collect", async (c) => {
  if (!isAdminOrOperatorAuthorized(c)) return jsonError(c, "UNAUTHORIZED", "Admin secret or valid operator session required", 401);
  const body = await c.req.json().catch(() => ({}));
  const mode = ["full", "movies", "showtimes", "theatres", "retry-failed"].includes(body?.mode) ? body.mode : "full";
  const args = ["collect", "--mode", mode, "--json"];
  if (body?.district) args.push("--districts", String(body.district).trim());
  const result = await runPythonScraperCli(args);
  if (!result) return jsonError(c, "UNAVAILABLE", "Local Python BMS scraper runtime is not available on this host", 503);
  return c.json({ data: result.health ?? await getPythonScraperHealth(), result }, 202);
});
app.get("/admin/bms-scraper/logs", async (c) => {
  if (!isAdminOrOperatorAuthorized(c)) return jsonError(c, "UNAUTHORIZED", "Admin secret or valid operator session required", 401);
  const logs = await getPythonScraperLogs();
  return c.json({ data: logs ?? { jobs: [], errors: [] } });
});
app.post("/admin/bms-monitor/sync", async (c) => {
  if (!isAdminOrOperatorAuthorized(c)) return jsonError(c, "UNAUTHORIZED", "Admin secret or valid operator session required", 401);
  const result = await defaultBmsMonitorService.syncNow();
  return c.json({ data: defaultBmsMonitorService.getStatus(), sync: result }, result.ok ? 200 : result.status === "blocked" ? 503 : 200);
});
app.post("/admin/bms-monitor/import", async (c) => {
  if (!isAdminOrOperatorAuthorized(c)) return jsonError(c, "UNAUTHORIZED", "Admin secret or valid operator session required", 401);
  const body = await c.req.json().catch(() => null);
  if (!body || body.payload === void 0) {
    return jsonError(c, "VALIDATION_ERROR", 'Provide { format?: "json" | "csv", payload }', 400);
  }
  const format = body.format === "csv" ? "csv" : "json";
  const snapshot2 = defaultBmsMonitorService.importAuthorizedPayload(body.payload, { format, sourceType: "manual_import" });
  return c.json({
    data: defaultBmsMonitorService.getStatus(),
    imported: {
      movies: snapshot2.movies.length,
      theatres: snapshot2.theatres.length,
      shows: snapshot2.shows.length,
      expiredRemoved: snapshot2.expiredRemoved,
      rejectedCount: snapshot2.rejectedCount,
      rejectedReasons: snapshot2.rejectedReasons.slice(0, 10)
    }
  }, 202);
});
app.post("/admin/claims/:theatreId/verify", (c) => {
  if (!adminSecret || c.req.header("x-admin-secret") !== adminSecret) return jsonError(c, "FORBIDDEN", "Admin verification secret required", 403);
  const theatreId = c.req.param("theatreId");
  let updated = 0;
  for (const op of operators) {
    if (op.theatreId === theatreId) {
      op.claimVerified = true;
      updated += 1;
    }
  }
  for (const claim of claims) {
    if (claim.theatreId === theatreId) claim.status = "verified";
  }
  return c.json({ data: { theatreId, verifiedOperators: updated } });
});
app.post("/operator/signup", async (c) => {
  if (limited(c, "signup")) return jsonError(c, "RATE_LIMITED", "Too many signup attempts", 429);
  const parsed = OperatorSignupSchema.safeParse(await c.req.json());
  if (!parsed.success) return jsonError(c, "VALIDATION_ERROR", "Signup payload is invalid", 400, parsed.error.flatten());
  if (operators.some((operator2) => operator2.email === parsed.data.email)) return jsonError(c, "CONFLICT", "An operator account already exists for this email", 409);
  const operator = { id: crypto.randomUUID(), email: parsed.data.email, passwordHash: await passwordHash(parsed.data.password), theatreId: parsed.data.theatreId, claimVerified: false };
  operators.push(operator);
  return c.json({ data: { id: operator.id, email: operator.email, theatreId: operator.theatreId, claimStatus: "pending" }, message: "Account created. Verify ownership before publishing live data." }, 201);
});
app.post("/operator/login", async (c) => {
  if (limited(c, "login")) return jsonError(c, "RATE_LIMITED", "Too many login attempts", 429);
  const parsed = OperatorLoginSchema.safeParse(await c.req.json());
  if (!parsed.success) return jsonError(c, "VALIDATION_ERROR", "Login payload is invalid", 400, parsed.error.flatten());
  const operator = operators.find((item) => item.email === parsed.data.email);
  if (!operator || !await passwordMatches(parsed.data.password, operator.passwordHash)) return jsonError(c, "UNAUTHORIZED", "Invalid credentials", 401);
  const token = crypto.randomUUID();
  sessions.set(token, { operatorId: operator.id, expiresAt: Date.now() + 864e5 });
  return c.json({ data: { token, expiresAt: new Date(Date.now() + 864e5).toISOString(), operatorId: operator.id, theatreId: operator.theatreId, claimStatus: operator.claimVerified ? "verified" : "pending" } });
});
app.get("/operator/me", (c) => {
  const operator = session(c);
  return operator ? c.json({ data: { id: operator.id, email: operator.email, theatreId: operator.theatreId, claimStatus: operator.claimVerified ? "verified" : "pending" } }) : jsonError(c, "UNAUTHORIZED", "A valid operator session is required", 401);
});
app.post("/operator/logout", (c) => {
  const token = (c.req.header("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  sessions.delete(token);
  return c.json({ data: { loggedOut: true } });
});
app.post("/portal/import", async (c) => {
  const operator = session(c);
  if (!operator) return jsonError(c, "UNAUTHORIZED", "A valid operator session is required", 401);
  if (!operator.claimVerified) return jsonError(c, "FORBIDDEN", "Verified theatre ownership is required", 403);
  const parsed = CsvImportSchema.safeParse(await c.req.json());
  if (!parsed.success) return jsonError(c, "VALIDATION_ERROR", "CSV payload is invalid", 400, parsed.error.flatten());
  const lines = parsed.data.csv.trim().split(/\r?\n/);
  const headerLine = lines.shift() ?? "";
  const headers = headerLine.split(",").map((h) => h.trim().toLowerCase());
  const required = ["movie_id", "starts_at", "format", "language", "price_paise"];
  const missing = required.filter((column) => !headers.includes(column));
  if (missing.length) return jsonError(c, "VALIDATION_ERROR", `Missing columns: ${missing.join(", ")}`, 400);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const imported = [];
  for (let i = 0; i < lines.length; i += 1) {
    const cols = lines[i].split(",").map((v) => v.trim());
    if (cols.length < required.length) continue;
    const row = Object.fromEntries(headers.map((h, idx) => [h, cols[idx] ?? ""]));
    const price = Number(row.price_paise);
    if (!row.movie_id || !row.starts_at || !Number.isFinite(price) || price < 0) continue;
    imported.push({
      id: `csv-show-${operator.theatreId}-${Date.now()}-${i}`,
      movieId: row.movie_id,
      theatreId: operator.theatreId,
      startsAt: row.starts_at,
      format: row.format || "2D",
      language: row.language || "Malayalam",
      status: "selling",
      priceFromPaise: Math.round(price),
      availableSeats: row.available_seats ? Number(row.available_seats) : null,
      source: "operator_csv",
      lastUpdatedAt: now,
      dataQuality: "operator_reported"
    });
  }
  if (imported.length) {
    operatorShows.set(operator.theatreId, [...operatorShows.get(operator.theatreId) ?? [], ...imported].slice(-200));
  }
  return c.json({ data: { accepted: imported.length, rejected: Math.max(0, lines.length - imported.length), dataQuality: "operator_reported", source: "operator_csv" } }, 202);
});
app.post("/alerts", async (c) => {
  if (limited(c, "alerts")) return jsonError(c, "RATE_LIMITED", "Too many alert requests", 429);
  const parsed = AlertSchema.safeParse(await c.req.json());
  if (!parsed.success) return jsonError(c, "VALIDATION_ERROR", "Alert payload is invalid", 400, parsed.error.flatten());
  const alert = { id: `alert-${alerts.length + 1}`, ...parsed.data, createdAt: (/* @__PURE__ */ new Date()).toISOString() };
  alerts.push(alert);
  if (alerts.length > 1e3) alerts.shift();
  return c.json({ data: alert, message: "Alert registered. Delivery is opt-in and provider-backed." }, 201);
});
app.get("/alerts", (c) => c.json({ data: alerts.map(({ email: _email, ...safe }) => safe) }));
app.post("/operator/claims", async (c) => {
  const parsed = TheatreClaimSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: { code: "VALIDATION_ERROR", message: "Claim payload is invalid", details: parsed.error.flatten() } }, 400);
  const claim = { id: `claim-${claims.length + 1}`, ...parsed.data, status: "pending" };
  claims.push(claim);
  return c.json({ data: claim, message: "Claim queued for email/phone verification." }, 202);
});
app.get("/out/:bookingLinkId", (c) => {
  const destination = c.req.query("provider") === "district" ? "https://www.district.in/" : c.req.query("provider") === "bookmyshow" ? "https://in.bookmyshow.com/" : null;
  if (!destination) return jsonError(c, "NOT_FOUND", "Booking link not found", 404);
  c.header("Cache-Control", "no-store");
  return c.redirect(destination, 302);
});
app.get("/formats", (c) => c.json({
  data: [
    { key: "imax", kind: "picture", name: "IMAX with Laser", verified: true, imageUrl: "/formats/imax.svg", bestFor: "Giant curved screen & laser contrast \xB7 Cinepolis Kochi, PVR Lulu Trivandrum" },
    { key: "dolby-vision", kind: "picture", name: "Dolby Vision", verified: true, imageUrl: "/formats/dolby-vision.svg", bestFor: "Dual-laser HDR cinema projection \xB7 EVM Dolby Cinema Fort Kochi" },
    { key: "epiq", kind: "picture", name: "EPIQ", verified: true, imageUrl: "/formats/epiq.png", bestFor: "Qube 4K RGB Laser Premium Large Format \xB7 Palaxi Kozhikode & Thrissur" },
    { key: "4dx", kind: "picture", name: "4DX", verified: false, imageUrl: "/formats/4dx.svg", bestFor: "Motion seats & environmental effects \xB7 PVR Lulu Kochi" },
    { key: "4k-rgb-laser", kind: "picture", name: "4K RGB Laser", verified: true, imageUrl: "/formats/4k-laser.png", bestFor: "High-brightness 4K laser projection \xB7 Shenoys, Vanitha, Ariesplex" },
    { key: "3d", kind: "picture", name: "Laser 3D", verified: true, imageUrl: "/formats/reald-3d.svg", bestFor: "High-lumen stereoscopic 3D projection across major multiplexes" },
    { key: "2k-digital", kind: "picture", name: "2K Digital", verified: true, imageUrl: "/formats/2k-digital.svg", bestFor: "Standard digital projection across regional screens" },
    { key: "dolby-atmos", kind: "sound", name: "Dolby Atmos", verified: true, imageUrl: "/formats/dolby-atmos.svg", bestFor: "Object-based 3D surround sound \xB7 PVR, Cinepolis, Ariesplex, EVM" },
    { key: "dts-x", kind: "sound", name: "DTS:X", verified: true, imageUrl: "/formats/dts-x.png", bestFor: "Multi-dimensional object audio \xB7 Padma, Vanitha Screen 4, Seema" },
    { key: "auro-11-1", kind: "sound", name: "Auro 11.1", verified: true, imageUrl: "/formats/auro-11-1.png", bestFor: "Barco 3-tier height surround \xB7 SP Cinemas, Dhanya, Ann Cinemas" },
    { key: "dolby-7-1", kind: "sound", name: "Dolby 7.1", verified: true, imageUrl: "/formats/dolby-surround-7-1.svg", bestFor: "8-channel directional surround \xB7 standard modern & regional halls" },
    { key: "dolby-5-1", kind: "sound", name: "Dolby 5.1", verified: true, imageUrl: "/formats/dolby-digital.svg", bestFor: "6-channel digital surround \xB7 classic single screens" }
  ]
}));
app.get("/openapi.json", (c) => c.json({ openapi: "3.0.3", info: { title: "ShowScout API", version: "0.1.0" }, paths: { "/api/v1/compare": { get: { summary: "Compare nearby showtimes and prices" } }, "/api/v1/movies": { get: { summary: "List movies" } }, "/api/v1/theatres": { get: { summary: "List theatres" } }, "/api/v1/feeds/{theatreId}/shows": { post: { summary: "Operator show feed" } }, "/api/v1/community/reports": { post: { summary: "Moderated community report" } } } }));
var index_default = app;
export {
  index_default as default
};
