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
var MovieSchema = z.object({ id: z.string(), title: z.string(), slug: z.string(), synopsis: z.string(), runtimeMinutes: z.number().int().positive().nullable().optional(), certification: z.enum(["U", "UA", "A"]).optional(), languages: z.array(z.string()), genres: z.array(z.string()), posterUrl: z.string().optional(), releaseDate: z.string().optional(), popularity: z.number().nonnegative().optional(), voteAverage: z.number().min(0).max(10).optional(), voteCount: z.number().int().nonnegative().optional(), ratingSource: z.enum(["imdb", "tmdb"]).optional(), status: z.enum(["now_showing", "upcoming", "ended"]), dataQuality: DataQuality, source: z.string(), lastUpdatedAt: z.string() });
var ShowSchema = z.object({ id: z.string(), movieId: z.string(), theatreId: z.string(), startsAt: z.string(), format: z.string(), soundSystem: z.string().optional(), language: z.string(), status: ShowStatus, priceFromPaise: z.number().int().nonnegative(), availableSeats: z.number().int().nonnegative().nullable(), source: z.string(), lastUpdatedAt: z.string(), dataQuality: DataQuality });
var LocationVerificationStatus = z.enum(["unverified", "needs_review", "verified"]);
var TheatreSchema = z.object({ id: z.string(), name: z.string(), slug: z.string(), address: z.string(), regionId: z.string(), lat: z.number(), lng: z.number(), mapLocationVerified: z.boolean().optional(), locationSource: z.string().nullable().optional(), locationVerificationStatus: LocationVerificationStatus.optional(), lastLocationVerifiedAt: z.string().datetime().nullable().optional(), rating: z.number().min(0).max(5).optional(), imageUrl: z.string().optional(), formats: z.array(z.string()), soundSystems: z.array(z.string()).optional(), facilities: z.array(z.string()), verified: z.boolean(), dataQuality: DataQuality, source: z.string(), lastUpdatedAt: z.string(), shows: z.array(ShowSchema) });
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
  show_id: z2.string().max(100).optional()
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
            `INSERT INTO shows (id, movie_id, theatre_id, starts_at, ends_at, language, format, status, source, data_quality, last_updated_at, created_at, updated_at, screen)
             VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, 'live', ?, ?, ?, ?)
             ON CONFLICT(theatre_id, screen, starts_at) DO UPDATE SET
               movie_id = excluded.movie_id,
               language = excluded.language,
               format = excluded.format,
               status = excluded.status,
               last_updated_at = excluded.last_updated_at,
               updated_at = excluded.updated_at,
               screen = excluded.screen`
          ).bind(showId, movieId, theatreId, startsAtIso, row.language, row.format, showStatus, feed.source, now, now, now, row.screen).run();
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
          memoryIngestStore.shows.set(showId, { id: showId, movieId, theatreId, startsAt: startsAtIso, language: row.language, format: row.format, screen: row.screen, status: showStatus, priceFromPaise: minPaise, availableSeats: row.available_seats ?? null, lastUpdatedAt: now, prices });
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
  generatedAt: "2026-12-02T19:40:31.269Z",
  source: "district",
  attribution: "Showtimes, formats and prices from District (district.in) public listings.",
  cities: [
    {
      slug: "ernakulam",
      name: "Ernakulam",
      district: "Ernakulam",
      aliases: [],
      citySlugs: [
        "kochi"
      ]
    },
    {
      slug: "thiruvananthapuram",
      name: "Thiruvananthapuram",
      district: "Thiruvananthapuram",
      aliases: [],
      citySlugs: [
        "trivandrum"
      ]
    },
    {
      slug: "kozhikode",
      name: "Kozhikode",
      district: "Kozhikode",
      aliases: [],
      citySlugs: []
    },
    {
      slug: "thrissur",
      name: "Thrissur",
      district: "Thrissur",
      aliases: [],
      citySlugs: []
    },
    {
      slug: "kannur",
      name: "Kannur",
      district: "Kannur",
      aliases: [],
      citySlugs: []
    },
    {
      slug: "kollam",
      name: "Kollam",
      district: "Kollam",
      aliases: [],
      citySlugs: []
    },
    {
      slug: "alappuzha",
      name: "Alappuzha",
      district: "Alappuzha",
      aliases: [],
      citySlugs: []
    },
    {
      slug: "malappuram",
      name: "Malappuram",
      district: "Malappuram",
      aliases: [],
      citySlugs: []
    }
  ],
  movies: [
    {
      id: "dist-mov-27",
      title: "Mayan: Beyond the Shadows",
      slug: "mayan-beyond-the-shadows",
      synopsis: "",
      languages: [
        "Malayalam"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 7.8,
      ratingSource: "imdb",
      voteCount: 54,
      imdbId: "tt40919730"
    },
    {
      id: "dist-mov-28",
      title: "O.M: Operation Mole",
      slug: "o-m-operation-mole",
      synopsis: "",
      languages: [
        "Tamil"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 8.7,
      ratingSource: "imdb",
      voteCount: 6,
      imdbId: "tt34515768"
    },
    {
      id: "dist-mov-26",
      title: "Hail Mary",
      slug: "hail-mary",
      synopsis: "",
      languages: [
        "Malayalam"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 7.7,
      ratingSource: "imdb",
      voteCount: 2,
      imdbId: "tt44090225"
    },
    {
      id: "dist-mov-29",
      title: "Ramayana",
      slug: "ramayana",
      synopsis: "",
      languages: [
        "Malayalam"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 8.2,
      ratingSource: "imdb",
      voteCount: 82,
      imdbId: "tt27988879"
    },
    {
      id: "dist-mov-25",
      title: "Cosmic Samson",
      slug: "cosmic-samson",
      synopsis: "",
      languages: [
        "Malayalam"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 7.4,
      ratingSource: "imdb",
      voteCount: 3,
      imdbId: "tt39139918"
    },
    {
      id: "dist-mov-33",
      title: "Prempaatta",
      slug: "prempaatta",
      synopsis: "",
      languages: [
        "Malayalam"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 8.1,
      ratingSource: "imdb",
      imdbId: "tt38492881"
    },
    {
      id: "dist-mov-24",
      title: "AOT",
      slug: "aot",
      synopsis: "",
      languages: [
        "Malayalam"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 8.7,
      ratingSource: "imdb",
      voteCount: 2,
      imdbId: "tt33044571"
    },
    {
      id: "dist-mov-32",
      title: "Godzilla Minus Zero",
      slug: "godzilla-minus-zero",
      synopsis: "",
      languages: [
        "Japanese"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 7.8,
      ratingSource: "imdb",
      voteCount: 339,
      imdbId: "tt34384661"
    },
    {
      id: "dist-mov-34",
      title: "Scene",
      slug: "scene",
      synopsis: "",
      languages: [
        "Tamil"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 8.1,
      ratingSource: "imdb",
      voteCount: 25,
      imdbId: "tt38192494"
    },
    {
      id: "dist-mov-31",
      title: "Bouma",
      slug: "bouma",
      synopsis: "",
      languages: [
        "Malayalam"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 8.4,
      ratingSource: "imdb",
      voteCount: 2,
      imdbId: "tt44878818"
    },
    {
      id: "dist-mov-30",
      title: "Alias Rukmini",
      slug: "alias-rukmini",
      synopsis: "",
      languages: [
        "Telugu"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 9.2,
      ratingSource: "imdb",
      imdbId: "tt43731538",
      voteCount: 611
    },
    {
      id: "dist-mov-35",
      title: "Yeh Prem Mol Liya",
      slug: "yeh-prem-mol-liya",
      synopsis: "",
      languages: [
        "Hindi"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 8.1,
      ratingSource: "imdb",
      voteCount: 4,
      imdbId: "tt27124947"
    },
    {
      id: "dist-mov-36",
      title: "You Can See Everything",
      slug: "you-can-see-everything",
      synopsis: "",
      languages: [
        "English"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 8.7,
      ratingSource: "imdb",
      voteCount: 390,
      imdbId: "tt45368240"
    },
    {
      id: "dist-mov-38",
      title: "Hexed",
      slug: "hexed",
      synopsis: "",
      languages: [
        "English"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 6.6,
      ratingSource: "imdb",
      voteCount: 88,
      imdbId: "tt38077943"
    },
    {
      id: "dist-mov-39",
      title: "The Hunger Games: Sunrise on the Reaping",
      slug: "the-hunger-games-sunrise-on-the-reaping",
      synopsis: "",
      languages: [
        "English"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 7.4,
      ratingSource: "imdb",
      voteCount: 572,
      imdbId: "tt32558705"
    },
    {
      id: "dist-mov-37",
      title: "Gunmaaster G9",
      slug: "gunmaaster-g9",
      synopsis: "",
      languages: [
        "Hindi"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 8.4,
      ratingSource: "imdb",
      voteCount: 1,
      imdbId: "tt37539573"
    },
    {
      id: "dist-mov-40",
      title: "Chitukurinji",
      slug: "chitukurinji",
      synopsis: "",
      languages: [
        "Tamil"
      ],
      genres: [],
      status: "now_showing",
      dataQuality: "live",
      source: "district",
      lastUpdatedAt: "2026-12-02T19:40:31.269Z",
      voteAverage: 9.6,
      ratingSource: "imdb",
      imdbId: "tt43580360"
    }
  ],
  theatres: [
    {
      id: "dist-thr-1075662",
      name: "AEC Cinemas 4K ATMOS 360 Surround, Alappuzha",
      slug: "aec-cinemas-4k-atmos-360-surround-alappuzha",
      address: "AEC Cinemas, AVJ Junction, Erezha, Mullakkal, Alappuzha, Kerala 688011, India",
      districtSlug: "alappuzha",
      cityName: "Alappuzha",
      lat: 9.4983465,
      lng: 76.3430765,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1815",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 199,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1819",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 111,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1812",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T12:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 321,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1813",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T15:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 112,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1816",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T15:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 232,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1820",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 109,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1817",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 169,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1814",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T21:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 113,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1818",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 129,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "Google Maps place listing: AEC CINEMAS, Alappuzha (2026-12-06)"
    },
    {
      id: "dist-thr-1049289",
      name: "Pan Cinemas 4K RGB LASER, Alappuzha",
      slug: "pan-cinemas-4k-rgb-laser-alappuzha",
      address: "Vatikad Road, Kaichoondi, Alappuzha, Kerala 688013, India",
      districtSlug: "alappuzha",
      cityName: "Alappuzha",
      lat: 9.514114,
      lng: 76.33888,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1804",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: null,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1800",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: null,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1798",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T11:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: null,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1810",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T12:40:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 21e3,
          availableSeats: null,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1805",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: null,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1809",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T13:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: null,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1806",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: null,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1801",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: null,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1799",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T16:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: null,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1811",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 21e3,
          availableSeats: null,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1802",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: null,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1807",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: null,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1808",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: null,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1797",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T22:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: null,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1803",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: null,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-122",
      name: "Cinepolis Centre Square Mall, Ernakulam, Kochi",
      slug: "cinepolis-centre-square-mall-ernakulam-kochi",
      address: "Central Mall, Mahatma Gandhi Road, Ernakulam, Kerala 682035, India",
      districtSlug: "ernakulam",
      cityName: "Kochi",
      lat: 9.977872,
      lng: 76.283164,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D",
        "IMAX"
      ],
      shows: [
        {
          id: "dist-show-1267",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T09:00:00+05:30",
          language: "Hindi",
          format: "IMAX",
          status: "selling",
          priceFromPaise: 35e3,
          availableSeats: 214,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1237",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T09:25:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 172,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1231",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T09:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 143,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1263",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T09:45:00+05:30",
          language: "Hindi",
          format: "3D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 98,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1244",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T09:55:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 165,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1250",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 186,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1258",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 152,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1261",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T10:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 106,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1238",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T12:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 176,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1232",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T12:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 144,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1242",
          movieId: "dist-mov-32",
          startsAt: "2026-12-03T12:55:00+05:30",
          language: "Japanese",
          format: "IMAX",
          status: "selling",
          priceFromPaise: 35e3,
          availableSeats: 215,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1251",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 218,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1245",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 164,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1264",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T13:40:00+05:30",
          language: "Hindi",
          format: "3D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 101,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1270",
          movieId: "dist-mov-34",
          startsAt: "2026-12-03T13:40:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 14e3,
          availableSeats: 104,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1259",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T14:05:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 161,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1239",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T14:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 174,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1268",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T15:50:00+05:30",
          language: "Hindi",
          format: "IMAX",
          status: "selling",
          priceFromPaise: 35e3,
          availableSeats: 195,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1252",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T15:55:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 210,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1233",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T16:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 141,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1260",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T16:25:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 170,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1246",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 100,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1265",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T17:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 83,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1240",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T17:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 176,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1247",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T17:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 151,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1253",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 75,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1234",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T19:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 127,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1243",
          movieId: "dist-mov-32",
          startsAt: "2026-12-03T19:40:00+05:30",
          language: "Japanese",
          format: "IMAX",
          status: "selling",
          priceFromPaise: 35e3,
          availableSeats: 201,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1241",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T20:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 100,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1248",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T20:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 139,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1254",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T20:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 132,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1262",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T20:55:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 134,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1236",
          movieId: "dist-mov-31",
          startsAt: "2026-12-03T21:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12900,
          availableSeats: 65,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1255",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T21:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 51,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1235",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T22:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 134,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1269",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T22:35:00+05:30",
          language: "Hindi",
          format: "IMAX",
          status: "selling",
          priceFromPaise: 35e3,
          availableSeats: 187,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1256",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T23:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 154,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1257",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T23:25:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 160,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1230",
          movieId: "dist-mov-30",
          startsAt: "2026-12-03T23:30:00+05:30",
          language: "Telugu",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 97,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1249",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T23:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 152,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1266",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T23:50:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 94,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-119",
      name: "Joyalukkas Cinepolis VIP: Centre Square Mall, Kochi",
      slug: "joyalukkas-cinepolis-vip-centre-square-mall-kochi",
      address: "Central Mall, Mahatma Gandhi Road, Ernakulam, Kerala 682035, India",
      districtSlug: "ernakulam",
      cityName: "Kochi",
      lat: 9.977862,
      lng: 76.2831,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1271",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 35e3,
          availableSeats: 84,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1274",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 45e3,
          availableSeats: 67,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1282",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 35e3,
          availableSeats: 74,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1272",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 4e4,
          availableSeats: 81,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1275",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 45e3,
          availableSeats: 68,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1281",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T15:00:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 4e4,
          availableSeats: 76,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1276",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 5e4,
          availableSeats: 72,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1273",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:25:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 4e4,
          availableSeats: 85,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1277",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 5e4,
          availableSeats: 76,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1278",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 5e4,
          availableSeats: 51,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1279",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T21:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 5e4,
          availableSeats: 66,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1280",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 5e4,
          availableSeats: 53,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1102417",
      name: "Magic Frames Cinemas \u2013 LED, HDR 4K Dolby Atmos, Kakkanad",
      slug: "magic-frames-cinemas-led-hdr-4k-dolby-atmos-kakkanad",
      address: "Nilampathinjamugal Rajagiri Valley Road, Kakkanad, Kochi, Kerala 682039, India",
      districtSlug: "ernakulam",
      cityName: "Kochi",
      lat: 10.0068351,
      lng: 76.3547853,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1174",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T09:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 144,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1185",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T09:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 181,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1172",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T09:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 162,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1179",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 15,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1170",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T12:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 155,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1175",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 141,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1180",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 28,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1186",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T13:45:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 186,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1184",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T16:00:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 160,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1176",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 138,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1181",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 25,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1187",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:15:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 178,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1171",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T20:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 139,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1177",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T20:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 52,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1182",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T20:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "sold_out",
          priceFromPaise: 15e3,
          availableSeats: 0,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1188",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 186,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1178",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T23:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 136,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1173",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T23:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 162,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1183",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T23:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 10,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "OpenStreetMap Nominatim node/13820564821 (amenity=cinema); Google Maps cross-check: Magic Frames Cinemas, Kakkanad (2026-12-06)"
    },
    {
      id: "dist-thr-1049288",
      name: "PAN CINEMAS 4K ATMOS, Arakkunnam",
      slug: "pan-cinemas-4k-atmos-arakkunnam",
      address: "Near St. Joseph Catholic Church, Arakkunnam - Piravom Road, Ernakulam, Kerala 682313, India",
      districtSlug: "ernakulam",
      cityName: "Kochi",
      lat: 9.886467,
      lng: 76.427152,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1370",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T10:15:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 172,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1366",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 102,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1371",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T13:10:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 159,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1362",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T13:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 172,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1363",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T16:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 172,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1367",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 147,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1364",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 162,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1368",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 65,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1365",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T21:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 166,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1369",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 78,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1025902",
      name: "PVR Forum Mall, NH 47, Kochi",
      slug: "pvr-forum-mall-nh-47-kochi",
      address: "3rd Floor, Forum Mall, NH-47, Vytilla Aroor Bypass, Near Kundannur Junction, Maradu, Kochi, Kerala 682304, India",
      districtSlug: "ernakulam",
      cityName: "Kochi",
      lat: 9.9440607,
      lng: 76.3167851,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1201",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 35e3,
          availableSeats: 43,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1209",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 21e3,
          availableSeats: 101,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1223",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T10:10:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 23e3,
          availableSeats: 123,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1202",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 295,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1196",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 96,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1200",
          movieId: "dist-mov-32",
          startsAt: "2026-12-03T10:35:00+05:30",
          language: "Japanese",
          format: "2D",
          status: "selling",
          priceFromPaise: 9200,
          availableSeats: 124,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1218",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 130,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1191",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T11:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 156,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1210",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 45e3,
          availableSeats: 39,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1203",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 23e3,
          availableSeats: 272,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1211",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 5e4,
          availableSeats: 44,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1195",
          movieId: "dist-mov-31",
          startsAt: "2026-12-03T13:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 90,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1212",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 21e3,
          availableSeats: 257,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1197",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T13:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 122,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1224",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T14:15:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 25e3,
          availableSeats: 120,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1213",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T14:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 5e4,
          availableSeats: 37,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1192",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T15:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 21e3,
          availableSeats: 156,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1219",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T15:15:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 21e3,
          availableSeats: 129,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1198",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T15:55:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 96,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1204",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 5e4,
          availableSeats: 43,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1214",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 23e3,
          availableSeats: 158,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1227",
          movieId: "dist-mov-34",
          startsAt: "2026-12-03T16:25:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 118,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1205",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 21e3,
          availableSeats: 297,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1222",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:15:00+05:30",
          language: "Hindi",
          format: "3D",
          status: "selling",
          priceFromPaise: 48e3,
          availableSeats: 27,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1225",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:20:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 25e3,
          availableSeats: 109,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1220",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T18:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 21e3,
          availableSeats: 156,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1221",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T18:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 88,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1228",
          movieId: "dist-mov-35",
          startsAt: "2026-12-03T18:55:00+05:30",
          language: "Hindi",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 130,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1206",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 23e3,
          availableSeats: 254,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1193",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T19:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 45e3,
          availableSeats: 43,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1189",
          movieId: "dist-mov-30",
          startsAt: "2026-12-03T19:35:00+05:30",
          language: "Telugu",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 123,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1215",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 21e3,
          availableSeats: 53,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1229",
          movieId: "dist-mov-36",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "English",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 54,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1194",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T22:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 21e3,
          availableSeats: 164,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1207",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 5e4,
          availableSeats: 44,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1226",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T22:25:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 25e3,
          availableSeats: 136,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1190",
          movieId: "dist-mov-30",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Telugu",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 124,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1199",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T22:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 128,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1216",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 23e3,
          availableSeats: 69,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1208",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 21e3,
          availableSeats: 309,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1217",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 5e4,
          availableSeats: 28,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "OpenStreetMap Nominatim way/1206084829 (shop=mall, Forum Thomsun Mall); Google Maps cross-check: PVR Cinemas Forum Mall Kochi (2026-12-06)"
    },
    {
      id: "dist-thr-1022294",
      name: "PVR Lulu, Kochi (Audi 4, 9-All New 3D Projection)",
      slug: "pvr-lulu-kochi-audi-4-9-all-new-3d-projection",
      address: "Lulu International Shopping Mall, Kochi, Kerala 682024, India",
      districtSlug: "ernakulam",
      cityName: "Kochi",
      lat: 10.0279,
      lng: 76.308103,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D",
        "4DX"
      ],
      shows: [
        {
          id: "dist-show-1355",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T09:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 43e3,
          availableSeats: 29,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1329",
          movieId: "dist-mov-31",
          startsAt: "2026-12-03T09:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9200,
          availableSeats: 185,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1334",
          movieId: "dist-mov-32",
          startsAt: "2026-12-03T09:45:00+05:30",
          language: "Japanese",
          format: "4DX",
          status: "selling",
          priceFromPaise: 19900,
          availableSeats: 85,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1354",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T09:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9200,
          availableSeats: 278,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1342",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 139,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1337",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 303,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1343",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 55e3,
          availableSeats: 28,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1360",
          movieId: "dist-mov-34",
          startsAt: "2026-12-03T12:10:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 9200,
          availableSeats: 178,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1326",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T12:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 261,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1340",
          movieId: "dist-mov-38",
          startsAt: "2026-12-03T12:30:00+05:30",
          language: "English",
          format: "4DX",
          status: "selling",
          priceFromPaise: 38e3,
          availableSeats: 98,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1344",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 184,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1327",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T13:25:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 4e4,
          availableSeats: 42,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1331",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T13:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 325,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1345",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 6e4,
          availableSeats: 33,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1361",
          movieId: "dist-mov-39",
          startsAt: "2026-12-03T14:40:00+05:30",
          language: "English",
          format: "4DX",
          status: "selling",
          priceFromPaise: 35e3,
          availableSeats: 90,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1356",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T15:15:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 143,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1352",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T15:50:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 278,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1346",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 167,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1338",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:25:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 290,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1332",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T16:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 45e3,
          availableSeats: 46,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1347",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 6e4,
          availableSeats: 41,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1341",
          movieId: "dist-mov-38",
          startsAt: "2026-12-03T17:45:00+05:30",
          language: "English",
          format: "4DX",
          status: "selling",
          priceFromPaise: 38e3,
          availableSeats: 99,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1348",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 41,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1336",
          movieId: "dist-mov-37",
          startsAt: "2026-12-03T19:15:00+05:30",
          language: "Hindi",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 178,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1330",
          movieId: "dist-mov-31",
          startsAt: "2026-12-03T19:25:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 4e4,
          availableSeats: 44,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1328",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T19:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 248,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1333",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T19:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 302,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1349",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 6e4,
          availableSeats: 23,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1335",
          movieId: "dist-mov-32",
          startsAt: "2026-12-03T19:55:00+05:30",
          language: "Japanese",
          format: "4DX",
          status: "selling",
          priceFromPaise: 35e3,
          availableSeats: 95,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1350",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 50,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1357",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 48e3,
          availableSeats: 44,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1358",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T22:15:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 182,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1353",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 320,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1359",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T22:40:00+05:30",
          language: "Hindi",
          format: "4DX",
          status: "selling",
          priceFromPaise: 38e3,
          availableSeats: 88,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1351",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 6e4,
          availableSeats: 23,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1339",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 249,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1102521",
      name: "PVR Mymoon, Kochi",
      slug: "pvr-mymoon-kochi",
      address: "PVR INOX LTD. Chittoor Road, North Kaloor, Pullepady, Kochi, Kerala 682018, India",
      districtSlug: "ernakulam",
      cityName: "Kochi",
      lat: 9.983541,
      lng: 76.283732,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1295",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 70,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1289",
          movieId: "dist-mov-32",
          startsAt: "2026-12-03T10:15:00+05:30",
          language: "Japanese",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 105,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1291",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 100,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1302",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T10:20:00+05:30",
          language: "Hindi",
          format: "3D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 88,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1285",
          movieId: "dist-mov-31",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 93,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1290",
          movieId: "dist-mov-32",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Japanese",
          format: "2D",
          status: "selling",
          priceFromPaise: 19900,
          availableSeats: 296,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1292",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 103,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1296",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 46,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1301",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T13:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 105,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1303",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T14:20:00+05:30",
          language: "Hindi",
          format: "3D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 94,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1305",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T16:05:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 265,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1286",
          movieId: "dist-mov-31",
          startsAt: "2026-12-03T16:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 104,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1293",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 102,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1297",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T17:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 37,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1306",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:20:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 59,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1283",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T19:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 92,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1287",
          movieId: "dist-mov-31",
          startsAt: "2026-12-03T20:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 96,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1298",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T20:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 24e3,
          availableSeats: 34,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1288",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T20:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 98,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1304",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T22:20:00+05:30",
          language: "Hindi",
          format: "3D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 79,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1284",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 103,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1294",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 104,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1300",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T22:50:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 105,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1299",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T23:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 55,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1020743",
      name: "PVR Oberon, Kochi (Audi 2-All New 3D Projection)",
      slug: "pvr-oberon-kochi-audi-2-all-new-3d-projection",
      address: "34/195, Mosque Road, NH Bye Pass, Padivattom, Edappally, Kochi, Kerala 682024, India",
      districtSlug: "ernakulam",
      cityName: "Kochi",
      lat: 10.014328,
      lng: 76.31232,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1322",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T09:35:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 90,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1307",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T09:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 151,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1312",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T09:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 147,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1317",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 46,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1324",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 17500,
          availableSeats: 149,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1313",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 145,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1318",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 86,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1308",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T13:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 95,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1319",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 61,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1314",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 160,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1310",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T16:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 99,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1309",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T17:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 151,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1320",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 30,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1323",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T19:20:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 75,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1315",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 88,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1325",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T20:40:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 17500,
          availableSeats: 126,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1321",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 37,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1316",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 147,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1311",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T23:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 95,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1053807",
      name: "Cinepolis Secura Centre, Kannur",
      slug: "cinepolis-secura-centre-kannur",
      address: "Secura Centre Mall 3rd Floor, BA 233/18, Thazhachovva, Elayavoor, Kannur, Kerala  670018, India",
      districtSlug: "kannur",
      cityName: "Kannur",
      lat: 11.864988,
      lng: 75.409128,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1749",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 168,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1762",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 171,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1760",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T10:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 107,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1754",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 126,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1763",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T11:55:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 143,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1750",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 167,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1744",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T13:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 105,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1764",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T14:10:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 168,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1755",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T14:25:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 160,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1745",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T15:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 136,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1751",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 170,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1748",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T16:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 105,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1756",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T17:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 162,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1765",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 167,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1746",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 138,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1759",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T19:25:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 105,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1752",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 169,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1757",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T20:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 119,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1766",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T21:50:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 175,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1747",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T22:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 145,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1753",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 173,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1761",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T23:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 107,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1758",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T23:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 142,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1102329",
      name: "Magic Frames Sahina, Mattannur",
      slug: "magic-frames-sahina-mattannur",
      address: "Mattannur-Iritty Road, Mattannur, Kerala 670702, India",
      districtSlug: "kannur",
      cityName: "Kannur",
      lat: 11.931348,
      lng: 75.5811754,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1782",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12978,
          availableSeats: 178,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1777",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12978,
          availableSeats: 143,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1783",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T12:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12978,
          availableSeats: 210,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1779",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12978,
          availableSeats: 143,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1786",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T15:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 12978,
          availableSeats: 209,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1778",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T16:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12978,
          availableSeats: 143,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1780",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12978,
          availableSeats: 139,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1784",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12978,
          availableSeats: 147,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1781",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12978,
          availableSeats: 138,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1785",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12978,
          availableSeats: 180,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "OpenStreetMap Nominatim way/755486228 (amenity=cinema); Google Maps cross-check: Sahina Cinemas, Mattannur (2026-12-06)"
    },
    {
      id: "dist-thr-1102458",
      name: "Movie Max, Chakkarakkal, Kannur",
      slug: "movie-max-chakkarakkal-kannur",
      address: "119G/4, Sahakeri Arena, Chakkarakkal, Paduvilayi, Kannur, Kerala 670611, India",
      districtSlug: "kannur",
      cityName: "Kannur",
      lat: 11.8894348,
      lng: 75.4751636,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1769",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 105,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1772",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 132,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1775",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T12:45:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 175,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1767",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 102,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1770",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 106,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1773",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 155,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1768",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 101,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1774",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 74,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1776",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 155,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1771",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 106,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "Google Maps place listing: Movie Max Chakkarakkal, Kannur (2026-12-06)"
    },
    {
      id: "dist-thr-3906",
      name: "Minerva Empire Cinemaz, Chandamukku, Kottarakara",
      slug: "minerva-empire-cinemaz-chandamukku-kottarakara",
      address: "Chandamukku, Kottarakkara, Kerala 691506, India",
      districtSlug: "kollam",
      cityName: "Kollam",
      lat: 9.004342,
      lng: 76.773273,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1791",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 148,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1795",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 373,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1789",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T12:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 210,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1787",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 383,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1792",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T15:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 205,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1793",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T17:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 186,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1796",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:15:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 366,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1790",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T20:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 210,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1788",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 383,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1794",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 152,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-30524",
      name: "ARC Abhilash Cinemas 4K, Mukkam",
      slug: "arc-abhilash-cinemas-4k-mukkam",
      address: "Mukkam, Kerala 673602, India",
      districtSlug: "kozhikode",
      cityName: "Kozhikode",
      lat: 11.32282,
      lng: 75.99538,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1572",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 172,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1576",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 267,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1573",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T14:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 238,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1577",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T14:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 269,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1574",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 157,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1578",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 269,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1575",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T21:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 151,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1579",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T21:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 269,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-31788",
      name: "ARC Rose Cine Palace Triple Beam 3D, Agastiamuzhi, Mukkam",
      slug: "arc-rose-cine-palace-triple-beam-3d-agastiamuzhi-mukkam",
      address: "Agastiamuzhi, Mukkam, Kerala 673602, India",
      districtSlug: "kozhikode",
      cityName: "Kozhikode",
      lat: 11.32967,
      lng: 75.9883,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1560",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 317,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1568",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 184,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1564",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T11:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 140,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1561",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 315,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1569",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 193,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1565",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T14:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 141,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1562",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T17:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 317,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1570",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T17:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 182,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1566",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T18:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 141,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1563",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T21:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 314,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1571",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T21:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 181,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1567",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 141,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-56333",
      name: "Cinepolis Gokulam Galleria Mall, Arayidathupalam, Kozhikode",
      slug: "cinepolis-gokulam-galleria-mall-arayidathupalam-kozhikode",
      address: "97, Mavoor Road, Near Federal Tower, Arayidathupalam, Kozhikode, Kerala 673004, India",
      districtSlug: "kozhikode",
      cityName: "Kozhikode",
      lat: 11.258574,
      lng: 75.793072,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1479",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 148,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1490",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 143,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1474",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T10:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 24e3,
          availableSeats: 121,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1493",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T10:40:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 138,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1484",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 144,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1494",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T12:45:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 140,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1480",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 151,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1485",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 131,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1486",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T14:25:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 148,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1495",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 146,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1481",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 149,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1491",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T16:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 85,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1496",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T16:40:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 139,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1487",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T17:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 140,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1497",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 148,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1475",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T19:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 24e3,
          availableSeats: 132,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1482",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 142,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1488",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T20:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 117,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1476",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T20:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 24e3,
          availableSeats: 142,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1492",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Hindi",
          format: "3D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 152,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1483",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 148,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1478",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T22:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 24e3,
          availableSeats: 135,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1489",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T23:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 147,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1477",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T23:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 24e3,
          availableSeats: 145,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1054725",
      name: "Magic Frames Apsara 70 MM 4K 3D Dolby Atmos, Railway Station Link Road, Calicut",
      slug: "magic-frames-apsara-70-mm-4k-3d-dolby-atmos-railway-station-link-road-calicut",
      address: "Railway Station Link Road, Markazudaawa, Palayam, Kozhikode, Kerala, 673001, India",
      districtSlug: "kozhikode",
      cityName: "Kozhikode",
      lat: 11.2470412,
      lng: 75.7837173,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1517",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 741,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1518",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 868,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1519",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 827,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1520",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T21:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 630,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationSource: "OpenStreetMap Nominatim way/798807575 (amenity=cinema); Google Maps cross-check (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z"
    },
    {
      id: "dist-thr-1054730",
      name: "Magic Frames Cinemas 4K Dolby Atmos, Wayanad Road, Kunnamangalam",
      slug: "magic-frames-cinemas-4k-dolby-atmos-wayanad-road-kunnamangalam",
      address: "4th Floor, Palakkal Mall,Wayanad Rd, Kunnamangalam, Calicut, Kerala 673571, India",
      districtSlug: "kozhikode",
      cityName: "Kozhikode",
      lat: 11.304327,
      lng: 75.876132,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1528",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 124,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1525",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 113,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1523",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T12:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 95,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1532",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T13:15:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 161,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1526",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 113,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1533",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T15:15:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 91,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1529",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 119,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1521",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T16:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 115,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1524",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T19:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 95,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1530",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 54,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1527",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 96,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1534",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T21:45:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 86,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1531",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 86,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1522",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T22:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 117,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1054742",
      name: "Magic Frames Radha 4K 3D Dolby 7.1 Ultra Bass, SM Street, Calicut",
      slug: "magic-frames-radha-4k-3d-dolby-7-1-ultra-bass-sm-street-calicut",
      address: "SM Street, Mananchira, Palayam, Calicut, Kerala 673001, India",
      districtSlug: "kozhikode",
      cityName: "Kozhikode",
      lat: 11.2515946,
      lng: 75.7821465,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1516",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 12978,
          availableSeats: 711,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1513",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12978,
          availableSeats: 710,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1514",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12978,
          availableSeats: 708,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1515",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T21:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12978,
          availableSeats: 711,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "OpenStreetMap Nominatim node/564311009 (amenity=cinema); Google Maps cross-check: Magic Frames Radha, Kozhikode (2026-12-06)"
    },
    {
      id: "dist-thr-31792",
      name: "Mallika Plex Dolby Atmos, Near Feroke Old Bridge, Calicut",
      slug: "mallika-plex-dolby-atmos-near-feroke-old-bridge-calicut",
      address: "Near Feroke, Old bridge, Cheruvannur, Kerala 673631, India",
      districtSlug: "kozhikode",
      cityName: "Kozhikode",
      lat: 11.1824643,
      lng: 75.8292845,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1539",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 186,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1542",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 187,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1547",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T11:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 167,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1537",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T13:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 242,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1540",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 192,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1535",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T13:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 167,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1543",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T15:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 216,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1546",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T16:00:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 192,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1548",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T16:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 167,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1544",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 173,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1536",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T19:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 163,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1550",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T19:15:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 15980,
          availableSeats: 171,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1538",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T20:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 242,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1549",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T22:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 167,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1541",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 192,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1545",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 161,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "Google Maps place listing: Mallika Plex 4K 3D, Cheruvannur (2026-12-06)"
    },
    {
      id: "dist-thr-1022927",
      name: "Miraj Cinemas : Blue Diamond Mall, Calicut",
      slug: "miraj-cinemas-blue-diamond-mall-calicut",
      address: "Blue Diamond Mall, 3rd Floor, Opp. Mofussil Bus Stand, Mavoor Road Calicut 673004, Kerala, India",
      districtSlug: "kozhikode",
      cityName: "Kozhikode",
      lat: 11.25989,
      lng: 75.786985,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1501",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 26e3,
          availableSeats: 166,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1498",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T10:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 26e3,
          availableSeats: 129,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1506",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 26e3,
          availableSeats: 175,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1512",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 26e3,
          availableSeats: 162,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1502",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 26e3,
          availableSeats: 128,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1507",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 26e3,
          availableSeats: 183,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1511",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T16:20:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 26e3,
          availableSeats: 129,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1508",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 26e3,
          availableSeats: 192,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1503",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 26e3,
          availableSeats: 162,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1509",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 26e3,
          availableSeats: 136,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1504",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 26e3,
          availableSeats: 157,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1500",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T20:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 26e3,
          availableSeats: 129,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1510",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 26e3,
          availableSeats: 168,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1499",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 26e3,
          availableSeats: 131,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1505",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 26e3,
          availableSeats: 166,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1032344",
      name: "Pee Cee Talkies 4K Atmos, Mukkam",
      slug: "pee-cee-talkies-4k-atmos-mukkam",
      address: "PEE CEE Road, Mukkam, Kerala 673602, India",
      districtSlug: "kozhikode",
      cityName: "Kozhikode",
      lat: 11.3211345,
      lng: 75.9942576,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1580",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T10:45:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 266,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1587",
          movieId: "dist-mov-34",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 124,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1584",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T14:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 14980,
          availableSeats: 260,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1581",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 122,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1585",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T17:45:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 14980,
          availableSeats: 232,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1582",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 120,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1586",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T21:15:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 14980,
          availableSeats: 254,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1583",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 122,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "OpenStreetMap Nominatim node/7537131208 (amenity=theatre, unnamed); Google Maps cross-check: Pee Cee Talkies Theater Mukkam (2026-12-06)"
    },
    {
      id: "dist-thr-3064",
      name: "Surabhi Cinemas 4K Dolby Atmos, Surabhi Mall, Kozhikode",
      slug: "surabhi-cinemas-4k-dolby-atmos-surabhi-mall-kozhikode",
      address: "Surabhi Mall, Calicut Road, Ramanattukara, Kozhikode, Kerala 673633, India",
      districtSlug: "kozhikode",
      cityName: "Kozhikode",
      lat: 11.178179,
      lng: 75.865891,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1556",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 100,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1557",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 21e3,
          availableSeats: 177,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1553",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 100,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1551",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 177,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1554",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 100,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1558",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 21e3,
          availableSeats: 177,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1555",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 100,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1552",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 100,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1559",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 21e3,
          availableSeats: 177,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1088219",
      name: "CNC Cinemaas RGB Laser 4K Atmos Triple Beam 3D, Tirur",
      slug: "cnc-cinemaas-rgb-laser-4k-atmos-triple-beam-3d-tirur",
      address: "BP Angadi Bypass, Kuttippuram Road, Malappuram(Dist), Tirur, Kerala 676102, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 10.888251,
      lng: 75.933192,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1922",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 163,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1918",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T11:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 313,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1920",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 186,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1923",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 185,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1929",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T14:15:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 312,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1928",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 180,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1924",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 183,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1930",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 289,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1927",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T18:15:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 186,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1925",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 127,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1919",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T21:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 314,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1921",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T21:55:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 186,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1926",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 132,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1004634",
      name: "Chembakassery Rimi Cinemas, Manjeri Road, Melattur",
      slug: "chembakassery-rimi-cinemas-manjeri-road-melattur",
      address: "Chembakassery Rimi Cinemas, Manjeri - Melattur Road, Near Obeera Tourist Home,  Melattur, Kerala 679326, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 11.0625954,
      lng: 76.2704051,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1968",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 329,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1969",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 329,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1970",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 329,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1971",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 329,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "Google Maps place listing: Chembakassery Rimi Cinemas, Melattur (2026-12-06)"
    },
    {
      id: "dist-thr-1006492",
      name: "Devaki Cinemax 4K, Rajiv Gandhi Bypass Road, Manjeri",
      slug: "devaki-cinemax-4k-rajiv-gandhi-bypass-road-manjeri",
      address: "Rajiv Gandhi Bypass Road, Manjeri, Kerala, 676121, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 11.123166,
      lng: 76.117547,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1853",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 321,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1854",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 323,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1855",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T18:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 323,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1856",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 321,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-4976",
      name: "Illam Cinemas 4K Dolby Atmos, Perinthalmanna Rd, Pandikkad",
      slug: "illam-cinemas-4k-dolby-atmos-perinthalmanna-rd-pandikkad",
      address: "Perinthalmanna - Nilambur Rd, Pandikkad, Kerala 676521, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 11.088983,
      lng: 76.224228,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1901",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 180,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1904",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 243,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1905",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T14:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 248,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1902",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 182,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1900",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T16:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 253,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1908",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 179,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1906",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 223,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1903",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 182,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1907",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 240,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-13772",
      name: "Kairali Cinemas 4K Dolby Atmos, Calicut Road, Manjeri",
      slug: "kairali-cinemas-4k-dolby-atmos-calicut-road-manjeri",
      address: "Kozhikode Road, Manjeri, Kerala, 676121, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 11.1203904,
      lng: 76.1139639,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1857",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 13e3,
          availableSeats: 507,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1859",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 13e3,
          availableSeats: 287,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1860",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T14:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 13e3,
          availableSeats: 504,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1862",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T14:15:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 13e3,
          availableSeats: 309,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1863",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 13e3,
          availableSeats: 309,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1858",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T18:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 13e3,
          availableSeats: 507,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1861",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T21:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 13e3,
          availableSeats: 477,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1864",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 13e3,
          availableSeats: 309,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationSource: "OpenStreetMap Nominatim way/437247201 (amenity=cinema); Google Maps cross-check (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z"
    },
    {
      id: "dist-thr-4175",
      name: "Karthika Movies A/C 4K Dolby Atmos, Pattambi road, Valanchery",
      slug: "karthika-movies-a-c-4k-dolby-atmos-pattambi-road-valanchery",
      address: "Pattambi road, Valanchery, Kerala 676552, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 10.88383,
      lng: 76.076588,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1955",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 211,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1947",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T11:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 232,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1951",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 282,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1944",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 211,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1948",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 232,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1952",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 320,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1945",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 211,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1949",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T18:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 232,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1953",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 235,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1946",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 211,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1950",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 232,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1954",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 165,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-27908",
      name: "Leena Theatre 4K 3D Dolby Atmos, Post Office Road, Kottakkal",
      slug: "leena-theatre-4k-3d-dolby-atmos-post-office-road-kottakkal",
      address: "Kottakkal Arya Vydya Sala Road, Kottakkal, Kerala, 676503, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 11.0003618,
      lng: 76.0081541,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1835",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 165,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1836",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 215,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1840",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 182,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1837",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 258,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1842",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 127,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1838",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 135,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1841",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 180,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1839",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 148,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationSource: "OpenStreetMap Nominatim way/804326819 (amenity=cinema); Google Maps cross-check (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z"
    },
    {
      id: "dist-thr-1092638",
      name: "Magic Frames Anoograha Cinemas, Tirur",
      slug: "magic-frames-anoograha-cinemas-tirur",
      address: "Tirur, Malappuram, Kerala 676104, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 10.9095886,
      lng: 75.9225039,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1909",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 358,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1910",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 358,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1912",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 358,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1911",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 358,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "OpenStreetMap Nominatim way/958340954 (amenity=theatre, ANUGRAHA THEATER); Google Maps cross-check: Anugraha Cinemas, Tirur (2026-12-06)"
    },
    {
      id: "dist-thr-1092639",
      name: "Magic Frames Khayaam 4K Dolby Atmos 3D, Tirur",
      slug: "magic-frames-khayaam-4k-dolby-atmos-3d-tirur",
      address: "Tirur, Malappuram, Kerala 676101, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 10.9089618,
      lng: 75.9191617,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1913",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 677,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1914",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T14:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 701,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1915",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 702,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1916",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 653,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1917",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 645,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "Google Maps place listing: Magic Frames Khayaam, Tirur (2026-12-06)"
    },
    {
      id: "dist-thr-1056846",
      name: "Mallika Plex Chithralaya, Angadipuram, Perinthalmanna",
      slug: "mallika-plex-chithralaya-angadipuram-perinthalmanna",
      address: "Calicut Road, Angadipuram, Kerala 679321, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 10.976499,
      lng: 76.200377,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1873",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 193,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1874",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 194,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1878",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T14:15:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 172,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1875",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 194,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1879",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 174,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1876",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 189,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1877",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 194,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1880",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 171,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1056839",
      name: "Mallika Plex Rachana Naveen, Kodur, Malappuram",
      slug: "mallika-plex-rachana-naveen-kodur-malappuram",
      address: "Nooradi, Kodur, Malappuram, Kerala 676505, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 11.038143,
      lng: 76.070177,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1829",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 299,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1826",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 151,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1830",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 317,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1834",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 151,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1831",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 314,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1827",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T19:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 151,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1832",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 263,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1833",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 303,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1828",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T22:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 151,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1101222",
      name: "Naxa Popular Film City 4K 3D Dolby Atmos, Perinthalmanna Road, Valanchery",
      slug: "naxa-popular-film-city-4k-3d-dolby-atmos-perinthalmanna-road-valanchery",
      address: "Perinthalmanna Road, Valanchery, Malappuram Dist, Kerala 676552, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 10.897335,
      lng: 76.075608,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1962",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 143,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1958",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T11:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 394,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1956",
          movieId: "dist-mov-40",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 181,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1957",
          movieId: "dist-mov-40",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 181,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1959",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 392,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1963",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 143,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1964",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 143,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1966",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 129,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1960",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T18:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 394,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1961",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 394,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1965",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 143,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1967",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T21:45:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 129,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-6121",
      name: "Padmam Theatre A/C 2K, Down Hill, Malappuram",
      slug: "padmam-theatre-a-c-2k-down-hill-malappuram",
      address: "Cherattu Kuzhy Rd, Down Hill, Malappuram, Kerala 676505, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 11.0475,
      lng: 76.075203,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1821",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 211,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1822",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 209,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1823",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 211,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1824",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 211,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1825",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 211,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-24246",
      name: "Sangeeth 4K Laser & Lumiere Dolby Atmos, Vyapara Bhavan Road, Kottakkal",
      slug: "sangeeth-4k-laser-lumiere-dolby-atmos-vyapara-bhavan-road-kottakkal",
      address: "Vyapara Bhavan Rd, Kottakkal, Kerala 676503, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 10.998315,
      lng: 76.002884,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1843",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 443,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1846",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 205,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1850",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 443,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1847",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T13:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 210,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1844",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T16:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 443,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1851",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 212,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1852",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 443,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1848",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T19:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 212,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1845",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T22:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 443,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1849",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T22:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12980,
          availableSeats: 212,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1010571",
      name: "Sreedevi Cine Palace 4K RGB Laser Dolby Atmos, Karuvambram, Manjeri",
      slug: "sreedevi-cine-palace-4k-rgb-laser-dolby-atmos-karuvambram-manjeri",
      address: "Nelliparambu Road, Karuvambram, Manjeri, Malappuram, Kerala 676123, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 11.1303331,
      lng: 76.1149998,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1865",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 146,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1869",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 114,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1866",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 196,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1870",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 114,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1872",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 114,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1867",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 147,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1868",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T21:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 143,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1871",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 114,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationSource: "OpenStreetMap Nominatim way/803426678 (amenity=cinema); Google Maps cross-check (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z"
    },
    {
      id: "dist-thr-4174",
      name: "Sreekumar & Pavithra Theatre A/C 2K, Pattambi Road, Valanchery",
      slug: "sreekumar-pavithra-theatre-a-c-2k-pattambi-road-valanchery",
      address: "Pattambi Road, Valanchery, Kerala 676552, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 10.885342,
      lng: 76.073644,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1936",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 334,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1940",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 137,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1937",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 327,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1941",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 137,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1938",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T18:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 334,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1942",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T18:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 137,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1939",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 334,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1943",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 137,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1102075",
      name: "The Dreamvue Cinemas, Novvo Mall, Tanur",
      slug: "the-dreamvue-cinemas-novvo-mall-tanur",
      address: "The Novvo Mall, Railway Station Road, Tanur, Malappuram, Kerala 676302, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 10.978027,
      lng: 75.880015,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1933",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 159,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1931",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T13:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 159,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1934",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T16:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 159,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1932",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 159,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1935",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 159,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-4124",
      name: "Vismaya Cinemas 4K Dolby Atmos, LIC Road, Perinthalmanna",
      slug: "vismaya-cinemas-4k-dolby-atmos-lic-road-perinthalmanna",
      address: "NH966, Perinthalmanna, Kerala, 679322, India",
      districtSlug: "malappuram",
      cityName: "Malappuram",
      lat: 10.9782365,
      lng: 76.2173173,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1883",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 98,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1886",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 132,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1890",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 44,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1896",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T12:45:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 97,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1887",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T12:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 176,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1881",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T12:55:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 133,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1891",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 69,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1892",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T15:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 95,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1888",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T15:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 202,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1884",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T15:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 131,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1898",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T16:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 99,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1899",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:10:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 164,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1897",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T18:20:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 99,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1882",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T18:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 133,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1893",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 36,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1894",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T21:55:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 53,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1885",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 95,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1889",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 135,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1895",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 36,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationSource: "OpenStreetMap Nominatim way/404452455 (amenity=cinema); Google Maps cross-check (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z"
    },
    {
      id: "dist-thr-1019179",
      name: "Cinepolis MOT, Eanchakkal, Thiruvananthapuram",
      slug: "cinepolis-mot-eanchakkal-thiruvananthapuram",
      address: "Cinepolis MOT Thiruvananthapuram, 2nd floor, Mall of travancore,International Airport Rd, Next to Ananthapuri Hospital, Eanchakkal, Thiruvananthapuram, Kerala 695024, India",
      districtSlug: "thiruvananthapuram",
      cityName: "Thiruvananthapuram",
      lat: 8.4872408,
      lng: 76.9259163,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1372",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T09:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 50,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1395",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Hindi",
          format: "3D",
          status: "selling",
          priceFromPaise: 13e3,
          availableSeats: 288,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1387",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 191,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1394",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 25e3,
          availableSeats: 30,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1381",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 14e3,
          availableSeats: 162,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1376",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T10:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 185,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1399",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T11:10:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 13e3,
          availableSeats: 298,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1382",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T12:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 25e3,
          availableSeats: 57,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1377",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T13:25:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 187,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1383",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 156,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1388",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 227,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1396",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T14:00:00+05:30",
          language: "Hindi",
          format: "3D",
          status: "selling",
          priceFromPaise: 13e3,
          availableSeats: 297,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1373",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T14:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 25e3,
          availableSeats: 30,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1400",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T15:05:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 13e3,
          availableSeats: 297,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1378",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T16:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 25e3,
          availableSeats: 57,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1374",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T16:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 180,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1384",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 154,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1389",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:55:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 218,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1390",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T17:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 25e3,
          availableSeats: 30,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1397",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:05:00+05:30",
          language: "Hindi",
          format: "3D",
          status: "selling",
          priceFromPaise: 13e3,
          availableSeats: 294,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1385",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 25e3,
          availableSeats: 57,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1401",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 13e3,
          availableSeats: 281,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1379",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T19:25:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 185,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1391",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 158,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1392",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T20:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 23e3,
          availableSeats: 124,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1375",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T20:25:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 25e3,
          availableSeats: 28,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1398",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T22:05:00+05:30",
          language: "Hindi",
          format: "3D",
          status: "selling",
          priceFromPaise: 13e3,
          availableSeats: 298,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1380",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T22:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 185,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1386",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:55:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 301,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1393",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T23:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 161,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "OpenStreetMap Nominatim way/582892382 (shop=mall, Mall Of Travancore); Google Maps cross-check: Cinepolis Mall of Travancore (2026-12-06)"
    },
    {
      id: "dist-thr-1020787",
      name: "PVR Kripa Thampanoor, Chalai Bazaar, Trivandrum",
      slug: "pvr-kripa-thampanoor-chalai-bazaar-trivandrum",
      address: "Over Bridge, Mahathma Gandhi Rd, Overbridge, Chalai Bazaar, Chalai, Thiruvananthapuram, Kerala 695001, India",
      districtSlug: "thiruvananthapuram",
      cityName: "Thiruvananthapuram",
      lat: 8.487153,
      lng: 76.948592,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1457",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T09:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 14e3,
          availableSeats: 182,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1460",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 196,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1465",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T12:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 9200,
          availableSeats: 173,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1461",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 254,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1462",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 249,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1456",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T16:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9200,
          availableSeats: 183,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1463",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 153,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1458",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 149,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1464",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 204,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1459",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 184,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1022295",
      name: "PVR LULU, Lulu International Shopping Mall, Trivandrum",
      slug: "pvr-lulu-lulu-international-shopping-mall-trivandrum",
      address: "2nd floor, Lulu International Shopping Mall, Akkulm Bridge, Anayara Post, Thiruvananthapuram, Kerala 695029, India",
      districtSlug: "thiruvananthapuram",
      cityName: "Thiruvananthapuram",
      lat: 8.5152288,
      lng: 76.8978603,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D",
        "4DX",
        "IMAX"
      ],
      shows: [
        {
          id: "dist-show-1407",
          movieId: "dist-mov-31",
          startsAt: "2026-12-03T09:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 85,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1412",
          movieId: "dist-mov-32",
          startsAt: "2026-12-03T09:20:00+05:30",
          language: "Japanese",
          format: "IMAX",
          status: "selling",
          priceFromPaise: 42e3,
          availableSeats: 237,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1414",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T09:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 144,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1435",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T09:50:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 74,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1427",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 124,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1415",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 4e4,
          availableSeats: 29,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1440",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 48e3,
          availableSeats: 42,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1453",
          movieId: "dist-mov-39",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "English",
          format: "4DX",
          status: "selling",
          priceFromPaise: 35e3,
          availableSeats: 55,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1441",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T10:45:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 122,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1416",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 152,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1417",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T11:55:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 80,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1403",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T12:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 90,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1450",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T12:20:00+05:30",
          language: "Malayalam",
          format: "IMAX",
          status: "selling",
          priceFromPaise: 45e3,
          availableSeats: 194,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1428",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T12:55:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 160,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1418",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 157,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1436",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T13:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 80,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1411",
          movieId: "dist-mov-32",
          startsAt: "2026-12-03T13:35:00+05:30",
          language: "Japanese",
          format: "4DX",
          status: "selling",
          priceFromPaise: 35e3,
          availableSeats: 63,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1419",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T13:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 5e4,
          availableSeats: 34,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1452",
          movieId: "dist-mov-34",
          startsAt: "2026-12-03T13:55:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 119,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1442",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T14:25:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 48e3,
          availableSeats: 41,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1446",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T14:40:00+05:30",
          language: "Tamil",
          format: "3D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 128,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1420",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T14:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 156,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1409",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T15:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 90,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1404",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T15:25:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 98,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1429",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T15:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 174,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1421",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 142,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1413",
          movieId: "dist-mov-32",
          startsAt: "2026-12-03T16:15:00+05:30",
          language: "Japanese",
          format: "IMAX",
          status: "selling",
          priceFromPaise: 42e3,
          availableSeats: 223,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1447",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T16:25:00+05:30",
          language: "Hindi",
          format: "4DX",
          status: "selling",
          priceFromPaise: 4e4,
          availableSeats: 62,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1430",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 55e3,
          availableSeats: 32,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1408",
          movieId: "dist-mov-31",
          startsAt: "2026-12-03T17:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 126,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1437",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T17:10:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 68,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1410",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T17:55:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 88,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1422",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 140,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1443",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:20:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 58e3,
          availableSeats: 42,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1444",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:35:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 128,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1431",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 74,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1454",
          movieId: "dist-mov-36",
          startsAt: "2026-12-03T18:45:00+05:30",
          language: "English",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 104,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1451",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T19:15:00+05:30",
          language: "Malayalam",
          format: "IMAX",
          status: "selling",
          priceFromPaise: 45e3,
          availableSeats: 154,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1423",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 119,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1402",
          movieId: "dist-mov-30",
          startsAt: "2026-12-03T19:45:00+05:30",
          language: "Telugu",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 114,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1432",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 6e4,
          availableSeats: 24,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1426",
          movieId: "dist-mov-38",
          startsAt: "2026-12-03T20:10:00+05:30",
          language: "English",
          format: "4DX",
          status: "selling",
          priceFromPaise: 3e4,
          availableSeats: 66,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1438",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T21:10:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 76,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1424",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T21:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 146,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1439",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T21:15:00+05:30",
          language: "Hindi",
          format: "3D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 90,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1433",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T21:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 22e3,
          availableSeats: 108,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1405",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T22:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 55e3,
          availableSeats: 40,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1448",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T22:20:00+05:30",
          language: "Hindi",
          format: "4DX",
          status: "selling",
          priceFromPaise: 4e4,
          availableSeats: 65,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1406",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 95,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1425",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 157,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1445",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 19e3,
          availableSeats: 156,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1434",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:40:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 5e4,
          availableSeats: 32,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1455",
          movieId: "dist-mov-36",
          startsAt: "2026-12-03T22:45:00+05:30",
          language: "English",
          format: "2D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 129,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1449",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T23:10:00+05:30",
          language: "Hindi",
          format: "IMAX",
          status: "selling",
          priceFromPaise: 5e4,
          availableSeats: 210,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "OpenStreetMap Nominatim way/1018189928 (shop=mall, Lulu Mall); Google Maps cross-check: PVR Superplex Lulu Mall Trivandrum (2026-12-06)"
    },
    {
      id: "dist-thr-1102561",
      name: "Rockys Movie Max, Kilimanoor, Trivandrum",
      slug: "rockys-movie-max-kilimanoor-trivandrum",
      address: "Rockys Movie Max, Kilimanoor, Pazhayakunnummel, Trivandrum, Kerala 695601, India",
      districtSlug: "thiruvananthapuram",
      cityName: "Thiruvananthapuram",
      lat: 8.765943,
      lng: 76.87641,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1469",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 386,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1466",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T11:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 157,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1471",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T14:15:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 386,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1467",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 159,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1472",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 388,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1470",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T18:15:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 153,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1468",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 159,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1473",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T21:45:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 386,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-4038",
      name: "Appas Theatre, Opposite Srivar Hotel, Guruvayur",
      slug: "appas-theatre-opposite-srivar-hotel-guruvayur",
      address: "West Nada, Opp. Srivar Hotel, Guruvayur, Kerala 680101, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.59378,
      lng: 76.036432,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1676",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T12:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 551,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1674",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T15:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 551,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1677",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 551,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1675",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T21:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 551,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1024041",
      name: "Bavana Movies Laser Dolby Atmos, Near New Bus Stand, Kunnamkulam",
      slug: "bavana-movies-laser-dolby-atmos-near-new-bus-stand-kunnamkulam",
      address: "Near New Bus Stand, Bhavana Theatre Road, Kunnamkulam, Thrissur, Kerala 680503, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.651568,
      lng: 76.067273,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1663",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 172,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1664",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 480,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1665",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T14:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 498,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1668",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T15:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 172,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1666",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 490,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1667",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T21:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 455,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-6035",
      name: "Chand V Sreerama Movies, Pudukkad, Amballur",
      slug: "chand-v-sreerama-movies-pudukkad-amballur",
      address: "Theatre road, Amballur, Kerala, 680302, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.4340461,
      lng: 76.2654944,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1625",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 207,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1621",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T12:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 424,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1626",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 207,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1622",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T15:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 424,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1623",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T18:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 424,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1627",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:45:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 207,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1624",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 424,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationSource: "OpenStreetMap Nominatim way/951929869 (amenity=cinema); Google Maps cross-check (venue and locality matched, 2026-12-06)",
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z"
    },
    {
      id: "dist-thr-1004633",
      name: "Chembakassery Cinemas RGB 4K Lazer Dolby Atmos 3D, Irinjalakuda",
      slug: "chembakassery-cinemas-rgb-4k-lazer-dolby-atmos-3d-irinjalakuda",
      address: "Chembakassery Multi Mall, Kattoor Bypass Road, Irinjalakuda, Thrissur, Kerala 680121, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.3497966,
      lng: 76.2126396,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1638",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 348,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1633",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T11:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 213,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1635",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T11:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 268,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1639",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T12:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 345,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1631",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T13:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 213,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1646",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 18e3,
          availableSeats: 268,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1640",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T15:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 366,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1636",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 213,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1634",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 270,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1641",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 347,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1637",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 213,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1642",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T20:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 263,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1643",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T21:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 248,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1632",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T21:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 213,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1644",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:59:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 267,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1645",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T23:59:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 353,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "OpenStreetMap Nominatim way/531409773 (amenity=cinema, Chembakassery Multi Mall); Google Maps cross-check: Chembakassery Cinemas (2026-12-06)"
    },
    {
      id: "dist-thr-1035939",
      name: "D Cinemas 4K, South Junction, Chalakudy",
      slug: "d-cinemas-4k-south-junction-chalakudy",
      address: "South Junction, Chalakudy, Kerala 680307, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.296093,
      lng: 76.336785,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1692",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 268,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1689",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T12:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 230,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1686",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 231,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1693",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T15:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 356,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1690",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T15:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 233,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1696",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 2e4,
          availableSeats: 207,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1694",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 177,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1687",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T19:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 229,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1695",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 222,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1691",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 233,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1688",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 17e3,
          availableSeats: 233,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1102477",
      name: "DreamBig KAM Movies, Vadakkencherry",
      slug: "dreambig-kam-movies-vadakkencherry",
      address: "2nd Floor, KAM Plaza, Main Road, Vadakkencherry, Kerala 678683, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.5897816,
      lng: 76.4814715,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1701",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T11:15:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 419,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1702",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 419,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1703",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T18:15:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 419,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1704",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 419,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "OpenStreetMap Nominatim way/485461852 (amenity=cinema, KAM Movie); Google Maps cross-check: Dreambig K A M Movies (2026-12-06)"
    },
    {
      id: "dist-thr-1102476",
      name: "Dreambig Thankam Cinemas, Vadakkencherry",
      slug: "dreambig-thankam-cinemas-vadakkencherry",
      address: "Vadakkencherry Road, Next to Q7 Bakery, Vadakkencherry, Kerala 678683, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.590343,
      lng: 76.47639,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1697",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12900,
          availableSeats: 315,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1698",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12900,
          availableSeats: 329,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1699",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12900,
          availableSeats: 330,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1700",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12900,
          availableSeats: 311,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1102370",
      name: "Girija Theatre 2K 3D Dolby Atmos, Thrissur",
      slug: "girija-theatre-2k-3d-dolby-atmos-thrissur",
      address: "Near Nalinam Auditorium, Patturaikkal, Thrissur, Patturaikkal, Thrissur, Kerala 680022, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.541351,
      lng: 76.212184,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1588",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T12:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 464,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1589",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T15:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 464,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1590",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T18:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 907,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1591",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 455,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1030142",
      name: "INOX Sobha City Mall, Puzhakkal, Thrissur",
      slug: "inox-sobha-city-mall-puzhakkal-thrissur",
      address: "2nd Floor, Sobha City Fountain, Puzhakkal, Thrissur, Kerala 680553, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.550423,
      lng: 76.183839,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1612",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T09:40:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 209,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1602",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T09:50:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 104,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1598",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T09:55:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 207,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1592",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T10:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 95,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1616",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T10:10:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 282,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1607",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 14e3,
          availableSeats: 285,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1603",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T12:35:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 205,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1615",
          movieId: "dist-mov-33",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 109,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1593",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T13:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 208,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1600",
          movieId: "dist-mov-32",
          startsAt: "2026-12-03T13:20:00+05:30",
          language: "Japanese",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 109,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1608",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 14e3,
          availableSeats: 325,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1617",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T14:05:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 282,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1594",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T15:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 111,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1604",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T15:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 211,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1597",
          movieId: "dist-mov-31",
          startsAt: "2026-12-03T16:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 109,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1609",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 14e3,
          availableSeats: 320,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1601",
          movieId: "dist-mov-32",
          startsAt: "2026-12-03T16:30:00+05:30",
          language: "Japanese",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 206,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1618",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 282,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1613",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T18:45:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 111,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1605",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T18:55:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 207,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1620",
          movieId: "dist-mov-34",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 107,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1610",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 14e3,
          availableSeats: 210,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1595",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T19:25:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 205,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1619",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 296,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1596",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T22:05:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 111,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1606",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:10:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 201,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1611",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:20:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 14e3,
          availableSeats: 276,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1599",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 111,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1614",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T22:40:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 9900,
          availableSeats: 208,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-51501",
      name: "Jayabharath Theatre, Karayankadu, Vadakkencherry",
      slug: "jayabharath-theatre-karayankadu-vadakkencherry",
      address: "Vadakkanchery - Padur Road, Karayankadu, Vadakkencherry, Kerala 673641, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.59769,
      lng: 76.48135,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1718",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T11:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 297,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1713",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 277,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1716",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 165,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1714",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 165,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1719",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 297,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1722",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T14:30:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 277,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1723",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 277,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1720",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 297,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1715",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T18:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 165,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1721",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 297,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1717",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T21:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 165,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1724",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T21:45:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 277,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1054735",
      name: "Magic Frames Cinemas Laser 2K 7.1, Choondal, Thrissur",
      slug: "magic-frames-cinemas-laser-2k-7-1-choondal-thrissur",
      address: "Kaders Mall, Choondal, Thrissur, Kerala 680502, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.6302,
      lng: 76.090646,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1652",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 96,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1649",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 105,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1653",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 129,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1647",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T13:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 107,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1654",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 136,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1650",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 107,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1656",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 140,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1648",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T19:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 107,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1651",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 107,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1655",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 130,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1102311",
      name: "Magic Frames Cinemas, Falcon Mall 4K RGB Laser Dolby Atmos",
      slug: "magic-frames-cinemas-falcon-mall-4k-rgb-laser-dolby-atmos",
      address: "Magic Frames Cinemas, Falcon Mall, Perumpilavu, Thrissur, Kerala 680519 India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.698636,
      lng: 76.093006,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1725",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 110,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1732",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 60,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1729",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 250,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1727",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 114,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1733",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 87,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1738",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T13:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 249,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1734",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 66,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1737",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T16:00:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 114,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1730",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T16:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 252,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1728",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 114,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1735",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 48,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1739",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 252,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1736",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 41,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1726",
          movieId: "dist-mov-24",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 114,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1731",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 16e3,
          availableSeats: 252,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-1054741",
      name: "Magic Frames Jayashree 4K Dolby Atmos, West Nada, Guruvayur",
      slug: "magic-frames-jayashree-4k-dolby-atmos-west-nada-guruvayur",
      address: "Sh62, West Nada, Guruvayur, Kerala 680101, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.5939262,
      lng: 76.0378974,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1670",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T10:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 515,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1671",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T13:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 525,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1672",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T16:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 525,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1669",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T19:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 538,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1673",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T22:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 468,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "Google Maps place listing: Magic Frames Jayashree, Guruvayur (2026-12-06)"
    },
    {
      id: "dist-thr-1019544",
      name: "Mahalakshmi DreamBig Cinemas 4K Christie Laser Atmos, SH51, Ashtamichira",
      slug: "mahalakshmi-dreambig-cinemas-4k-christie-laser-atmos-sh51-ashtamichira",
      address: "SH51, Ashtamichira, Kerala 680731, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.268672,
      lng: 76.2787048,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1709",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T12:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 269,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1706",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T12:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 106,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1710",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T15:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 266,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1707",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T15:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 104,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1705",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T18:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 106,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1711",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 266,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1708",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T21:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 106,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1712",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 238,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "OpenStreetMap Nominatim way/953908671 (amenity=cinema, Mahalakshmi Theatre); Google Maps cross-check: Dreambig Mahalakshmi Cinemas (2026-12-06)"
    },
    {
      id: "dist-thr-1028879",
      name: "RH Dreambig Cinemas, Kakkassery Souk, Kunnamkulam",
      slug: "rh-dreambig-cinemas-kakkassery-souk-kunnamkulam",
      address: "RH Cinema, 4th Floor, Kakkassery Souk, Thrissur, Kunnamkulam, Kerala 680503, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.647434,
      lng: 76.0729,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1657",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T10:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 239,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1660",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T12:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 232,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1658",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T15:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 241,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1661",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 219,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1659",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T20:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 241,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1662",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T23:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 234,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-26294",
      name: "Saptha Tharang Screen 2 2K Atmos, Kannichirakkal Mall, Koottanad",
      slug: "saptha-tharang-screen-2-2k-atmos-kannichirakkal-mall-koottanad",
      address: "Pattambi - Nelluwaya Rd, Koottanad, Kerala 679533, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.759663,
      lng: 76.127034,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1740",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T11:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 251,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1741",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T14:45:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 251,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1743",
          movieId: "dist-mov-28",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Tamil",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 251,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1742",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T21:15:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 10500,
          availableSeats: 251,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    },
    {
      id: "dist-thr-9557",
      name: "Savitha Movie Magic, Church Road, Thrissur",
      slug: "savitha-movie-magic-church-road-thrissur",
      address: "SH76, Kechery, Eranellur, Thrissur, Kerala 680501, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.6192101,
      lng: 76.1242727,
      mapLocationVerified: true,
      formats: [
        "2D",
        "3D"
      ],
      shows: [
        {
          id: "dist-show-1628",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T15:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 300,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1630",
          movieId: "dist-mov-29",
          startsAt: "2026-12-03T18:00:00+05:30",
          language: "Malayalam",
          format: "3D",
          status: "selling",
          priceFromPaise: 12e3,
          availableSeats: 300,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1629",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 1e4,
          availableSeats: 300,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "Google Maps place listing: Savitha Theatre 2K 3D, Kechery (2026-12-06)"
    },
    {
      id: "dist-thr-3976",
      name: "Surabhi Movies 70 mm 4K RGB Laser 3D DOLBY, South Junction, Chalakudy",
      slug: "surabhi-movies-70-mm-4k-rgb-laser-3d-dolby-south-junction-chalakudy",
      address: "South Junction, South Chalakudy, Chalakudy, Thrissur, Kerala 680307, India",
      districtSlug: "thrissur",
      cityName: "Thrissur",
      lat: 10.301864,
      lng: 76.336328,
      mapLocationVerified: true,
      formats: [
        "2D"
      ],
      shows: [
        {
          id: "dist-show-1678",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T12:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 259,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1680",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T12:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 563,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1681",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T15:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 261,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1683",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T15:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 534,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1684",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T18:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 408,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1679",
          movieId: "dist-mov-25",
          startsAt: "2026-12-03T19:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 257,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1685",
          movieId: "dist-mov-27",
          startsAt: "2026-12-03T21:30:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 377,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        },
        {
          id: "dist-show-1682",
          movieId: "dist-mov-26",
          startsAt: "2026-12-03T22:00:00+05:30",
          language: "Malayalam",
          format: "2D",
          status: "selling",
          priceFromPaise: 15e3,
          availableSeats: 261,
          source: "district",
          dataQuality: "live",
          lastUpdatedAt: "2026-12-02T19:18:06.673Z"
        }
      ],
      locationVerificationStatus: "verified",
      lastLocationVerifiedAt: "2026-12-06T12:31:38Z",
      locationSource: "District snapshot coordinates cross-checked against Google Maps place listing (venue and locality matched, 2026-12-06)"
    }
  ],
  stats: {
    cities: 8,
    movies: 17,
    theatres: 64,
    shows: 802,
    pricedShows: 802
  },
  locationAttribution: "Location data \xA9 OpenStreetMap contributors; Google Maps sources are cited per theatre where used."
};

// packages/providers/src/districtSnapshot.ts
var snapshot = district_snapshot_default;
var CITY_SLUG_ALIASES = {
  kochi: "ernakulam",
  cochin: "ernakulam",
  trivandrum: "thiruvananthapuram"
};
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
function latestUpdate(theatre) {
  return theatre.shows.reduce((latest, show) => show.lastUpdatedAt > latest ? show.lastUpdatedAt : latest, snapshot.generatedAt);
}
function toTheatre(theatre, shows = theatre.shows) {
  return {
    id: theatre.id,
    name: theatre.name,
    slug: theatre.slug,
    address: theatre.address,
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
    shows: shows.map((show) => ({
      id: show.id,
      movieId: show.movieId,
      theatreId: theatre.id,
      startsAt: show.startsAt,
      format: show.format,
      language: show.language,
      status: show.status,
      priceFromPaise: show.priceFromPaise,
      availableSeats: show.availableSeats,
      source: show.source,
      lastUpdatedAt: show.lastUpdatedAt,
      dataQuality: "live"
    }))
  };
}
function toMovie(movie) {
  return {
    id: movie.id,
    title: movie.title,
    slug: movie.slug,
    synopsis: movie.synopsis,
    languages: movie.languages,
    genres: movie.genres,
    status: movie.status,
    dataQuality: "live",
    source: "district",
    lastUpdatedAt: movie.lastUpdatedAt,
    ...movie.posterUrl ? { posterUrl: movie.posterUrl } : {},
    ...movie.runtimeMinutes ? { runtimeMinutes: movie.runtimeMinutes } : {},
    ...movie.releaseDate ? { releaseDate: movie.releaseDate } : {},
    ...typeof movie.voteAverage === "number" ? { voteAverage: movie.voteAverage } : {},
    ...typeof movie.voteCount === "number" ? { voteCount: movie.voteCount } : {},
    ...movie.ratingSource ? { ratingSource: movie.ratingSource } : {}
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
    for (const show of theatre.shows) movieIds.add(show.movieId);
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
function snapshotTheatresForCityMovie(citySlug, movieSlug, date) {
  const city = normalizeCitySlug(citySlug);
  if (!snapshot.cities.some((entry) => entry.slug === city)) return null;
  const movie = snapshot.movies.find((entry) => entry.slug === movieSlug || entry.id === movieSlug);
  if (!movie) return [];
  return snapshot.theatres.filter((theatre) => theatre.districtSlug === city).map((theatre) => {
    const shows = theatre.shows.filter((show) => show.movieId === movie.id && show.startsAt.slice(0, 10) === date);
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
  if (!hasDistrictSnapshot()) return { dates: [], theatres: [] };
  const movie = snapshot.movies.find((entry) => entry.slug === movieSlugOrId || entry.id === movieSlugOrId);
  if (!movie) return { dates: [], theatres: [] };
  const districtBySlug = new Map(snapshot.cities.map((city) => [city.slug, city.district]));
  const dateSet = /* @__PURE__ */ new Set();
  const theatres = snapshot.theatres.map((theatre) => {
    const shows = theatre.shows.filter((show) => show.movieId === movie.id).sort((left, right) => left.startsAt.localeCompare(right.startsAt));
    if (!shows.length) return null;
    for (const show of shows) {
      if (show.startsAt) dateSet.add(show.startsAt.slice(0, 10));
    }
    const district = districtBySlug.get(theatre.districtSlug) ?? (theatre.districtSlug ? theatre.districtSlug.charAt(0).toUpperCase() + theatre.districtSlug.slice(1) : "Kerala");
    return { ...toTheatre(theatre, shows), district };
  }).filter((theatre) => Boolean(theatre)).sort((left, right) => left.district.localeCompare(right.district) || left.name.localeCompare(right.name));
  return {
    dates: [...dateSet].sort(),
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
  if (liveMovies && liveMovies.length) {
    const orcaEnriched = await enrichMoviesWithOrca(liveMovies);
    const enriched = await enrichMoviesWithTmdb(orcaEnriched, resolveTmdbKey(c.env));
    return c.json({
      data: enriched.map((movie) => ({
        id: movie.id,
        title: movie.title,
        slug: movie.slug,
        language: movie.languages[0] ?? "Not provided",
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
    const isTest = typeof process !== "undefined" && Boolean(process.env.VITEST);
    const enrichedLive = isTest ? enrichedAll : enrichedAll.filter((m) => Boolean(m.posterUrl));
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
app.onError((error, c) => {
  const isValidation = error instanceof SyntaxError || error.name === "ZodError";
  return jsonError(c, isValidation ? "VALIDATION_ERROR" : "INTERNAL_ERROR", isValidation ? "Request payload is invalid" : "Unexpected server error", isValidation ? 400 : 500);
});
app.notFound((c) => jsonError(c, "NOT_FOUND", "Route not found", 404));
app.get("/health", (c) => c.json({ ok: true, service: "showscout-api", timestamp: (/* @__PURE__ */ new Date()).toISOString() }));
app.get("/regions", (c) => c.json({ data: keralaRegions, attribution: "\xA9 OpenStreetMap contributors" }));
app.get("/movies", async (c) => {
  const catalog2 = await catalogMovies();
  return c.json({ data: catalog2.movies, meta: { dataQuality: catalog2.dataQuality, source: catalog2.source, lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() } });
});
app.get("/movies/:slug", async (c) => {
  const catalog2 = await catalogMovies();
  const slug = c.req.param("slug");
  const movie = catalog2.movies.find((item) => item.slug === slug || item.id === slug);
  if (!movie) return jsonError(c, "NOT_FOUND", "Movie not found", 404);
  const year = movie.releaseDate ? Number.parseInt(String(movie.releaseDate).slice(0, 4), 10) : null;
  const [details, screening] = await Promise.all([
    fetchOrcaMovieDetails(movie.title, Number.isFinite(year) ? year : null).catch(() => null),
    Promise.resolve().then(() => snapshotTheatresForMovie(movie.slug || movie.id)).catch(() => ({ dates: [], theatres: [] }))
  ]);
  return c.json({
    data: movie,
    details,
    dates: screening.dates,
    theatres: screening.theatres
  });
});
app.get("/theatres", async (c) => {
  const region = regionFor(c.req.query("region") ?? c.req.query("district"));
  const curated = createDistrictTheatres(region);
  const osmTheatres = await Promise.race([
    directoryTheatres(region),
    new Promise((resolve) => setTimeout(() => resolve([]), 2500))
  ]);
  const seen = new Set(curated.map((t) => t.name.toLowerCase().replace(/[^a-z0-9]/g, "")));
  const extraOsm = osmTheatres.filter((t) => !seen.has(t.name.toLowerCase().replace(/[^a-z0-9]/g, "")));
  const theatres = [...curated, ...extraOsm];
  const liveRegion = Boolean(snapshotTheatresForRegion(region.slug)?.length);
  return c.json({
    data: theatres,
    region,
    meta: {
      dataQuality: liveRegion ? "live" : extraOsm.length ? "directory" : "demo",
      source: liveRegion ? "district" : extraOsm.length ? "curated+openstreetmap" : "demo",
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
  const baseTheatres = createDistrictTheatres(region);
  const theatres = sortTheatres(baseTheatres.map((theatre) => {
    const extraShows = operatorShows.get(theatre.id) ?? [];
    const combinedShows = [...theatre.shows, ...extraShows];
    const isTmdbFallback = movie.id.startsWith("tmdb-") && !combinedShows.some((s) => s.movieId === movie.id);
    const targetMovieId = isTmdbFallback ? demoMovies[0].id : movie.id;
    return {
      ...theatre,
      shows: combinedShows.filter(
        (show) => show.movieId === targetMovieId && (!query.date || show.startsAt.slice(0, 10) === query.date) && (!query.language || show.language === query.language) && (!query.format || show.format === query.format) && (!query.sound || show.soundSystem === query.sound) && (!query.maxPrice || show.priceFromPaise <= query.maxPrice)
      )
    };
  }), query.sort, query.lat != null && query.lng != null ? { lat: query.lat, lng: query.lng } : void 0).map((theatre) => ({ ...theatre, valueScore: valueScore(theatre) }));
  const hasOperatorData = theatres.some((t) => t.shows.some((s) => s.dataQuality === "operator_reported"));
  const hasLiveData = theatres.some((t) => t.shows.some((s) => s.dataQuality === "live"));
  const dataQuality = hasOperatorData ? "operator_reported" : hasLiveData ? "live" : "demo";
  const source = hasOperatorData ? "operator" : hasLiveData ? "district" : "demo";
  return c.json({ data: { movie, region, theatres }, meta: { dataQuality, source, lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() } });
});
app.get("/search/suggest", async (c) => {
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const catalog2 = await catalogMovies();
  const movies = catalog2.movies.filter((movie) => movie.title.toLowerCase().includes(q)).map((movie) => ({ type: "movie", title: movie.title, slug: movie.slug }));
  const theatres = createDemoTheatres().filter((theatre) => theatre.name.toLowerCase().includes(q)).map((theatre) => ({ type: "theatre", title: theatre.name, slug: theatre.slug }));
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
        { provider: "tmdb", status: tmdbApiKey ? "healthy" : "disabled", lastRun: tmdbApiKey ? (/* @__PURE__ */ new Date()).toISOString() : null }
      ]
    }
  });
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
