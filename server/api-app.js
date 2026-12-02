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
var MovieSchema = z.object({ id: z.string(), title: z.string(), slug: z.string(), synopsis: z.string(), runtimeMinutes: z.number().int().positive().nullable().optional(), certification: z.enum(["U", "UA", "A"]), languages: z.array(z.string()), genres: z.array(z.string()), posterUrl: z.string().optional(), releaseDate: z.string().optional(), popularity: z.number().nonnegative().optional(), voteAverage: z.number().min(0).max(10).optional(), voteCount: z.number().int().nonnegative().optional(), status: z.enum(["now_showing", "upcoming", "ended"]), dataQuality: DataQuality, source: z.string(), lastUpdatedAt: z.string() });
var ShowSchema = z.object({ id: z.string(), movieId: z.string(), theatreId: z.string(), startsAt: z.string(), format: z.string(), soundSystem: z.string().optional(), language: z.string(), status: ShowStatus, priceFromPaise: z.number().int().nonnegative(), availableSeats: z.number().int().nonnegative().nullable(), source: z.string(), lastUpdatedAt: z.string(), dataQuality: DataQuality });
var TheatreSchema = z.object({ id: z.string(), name: z.string(), slug: z.string(), address: z.string(), regionId: z.string(), lat: z.number(), lng: z.number(), mapLocationVerified: z.boolean().optional(), rating: z.number().min(0).max(5), imageUrl: z.string().optional(), formats: z.array(z.string()), soundSystems: z.array(z.string()).optional(), facilities: z.array(z.string()), verified: z.boolean(), dataQuality: DataQuality, source: z.string(), lastUpdatedAt: z.string(), shows: z.array(ShowSchema) });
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
  MovieSchema.parse({ id: "mov-last-voyage", title: "The Last Voyage", slug: "the-last-voyage", synopsis: "An impossible journey becomes a last chance to come home.", runtimeMinutes: null, certification: "UA", languages: ["English"], genres: ["Adventure", "Sci-fi"], posterUrl: "/posters/last-voyage.jpg", popularity: 91, voteAverage: 8.4, status: "now_showing", dataQuality: "demo", source: "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() })
];
function dailyRankedDemoMovies(now = /* @__PURE__ */ new Date()) {
  const dayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const daySeed = dayStr.split("-").reduce((acc, part) => acc + Number(part), 0);
  return demoMovies.map((movie, idx) => ({ movie, score: (movie.popularity ?? 80) + (daySeed + idx * 7) % 15 })).sort((a, b) => b.score - a.score).map((entry) => entry.movie);
}
var theatreSpecs = [
  { name: "PVR Lulu Mall", area: "Edappally, Kochi, Kerala", lat: 10.02556, lng: 76.30778, imageUrl: "/theatres/pvr-logo.jpg", formats: ["4DX", "4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"] },
  { name: "Cinepolis Centre Square", area: "MG Road, Kochi, Kerala", lat: 9.97798, lng: 76.28346, imageUrl: "/theatres/cinepolis-logo.jpg", formats: ["IMAX", "4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"] },
  { name: "Shenoys Theatre", area: "MG Road, Kochi, Kerala", lat: 9.97845, lng: 76.28467, imageUrl: "/theatres/shenoys-real.jpg", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"] },
  { name: "Vanitha Vineetha", area: "Edappally, Kochi, Kerala", lat: 10.0383, lng: 76.3064, imageUrl: "/theatres/vanitha-badge.svg", formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos", "DTS:X"] },
  { name: "EVM Dolby Cinema", area: "Fort Kochi, Kochi, Kerala", lat: 9.9658, lng: 76.2421, imageUrl: "/theatres/evm-dolby-badge.svg", formats: ["Dolby Vision", "4K RGB Laser"], soundSystems: ["Dolby Atmos"] },
  { name: "Padma & Sangeetha", area: "MG Road, Kochi, Kerala", lat: 9.9817, lng: 76.2825, imageUrl: "/theatres/padma-real.jpg", formats: ["4K RGB Laser", "EPIQ", "2K Digital"], soundSystems: ["DTS:X", "Auro 11.1", "Dolby 5.1"] }
];
var districtTheatresMap = {
  kollam: [
    { name: "RP Mall Carnival Cinemas", area: "Chinnakada, Kollam, Kerala", formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"], basePrice: 170 },
    { name: "Dhanya & Remya Theatres", area: "Chinnakada, Kollam, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Auro 11.1", "Dolby Atmos"], basePrice: 140 },
    { name: "Seema Cineplex", area: "Pathanapuram, Kollam, Kerala", formats: ["4K RGB Laser", "3D"], soundSystems: ["DTS:X", "Dolby 7.1"], basePrice: 130 },
    { name: "GMAX Cinemas", area: "Kottarakkara, Kollam, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 150 }
  ],
  thiruvananthapuram: [
    { name: "PVR Lulu Mall Trivandrum", area: "Akkulam, Thiruvananthapuram, Kerala", lat: 8.5153, lng: 76.8986, imageUrl: "/theatres/pvr-logo.jpg", formats: ["IMAX", "4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"], basePrice: 210 },
    { name: "Ariesplex SL Cinemas", area: "Thampanoor, Thiruvananthapuram, Kerala", lat: 8.4875, lng: 76.9525, formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"], basePrice: 160 },
    { name: "New Theatre", area: "Thampanoor, Thiruvananthapuram, Kerala", lat: 8.4864, lng: 76.9511, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 140 },
    { name: "SP Cinemas", area: "Peyad, Thiruvananthapuram, Kerala", lat: 8.5082, lng: 77.0189, formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Auro 11.1", "Dolby 7.1"], basePrice: 130 }
  ],
  kozhikode: [
    { name: "Palaxi Cinemas HiLITE", area: "HiLITE Mall, Kozhikode, Kerala", lat: 11.2546, lng: 75.8246, imageUrl: "/theatres/palaxi-logo.jpg", formats: ["EPIQ", "4K RGB Laser", "3D"], soundSystems: ["Dolby Atmos"], basePrice: 200 },
    { name: "Cinepolis Gokulam Galleria", area: "Arayidathupalam, Kozhikode, Kerala", imageUrl: "/theatres/cinepolis-logo.jpg", formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"], basePrice: 180 },
    { name: "E Max Cinemas", area: "Mavoor Road, Kozhikode, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 150 },
    { name: "Crown Theatre", area: "SM Street, Kozhikode, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby 7.1"], basePrice: 130 }
  ],
  thrissur: [
    { name: "Palaxi Cinemas HiLITE Thrissur", area: "Kuttanellur, Thrissur, Kerala", imageUrl: "/theatres/palaxi-logo.jpg", formats: ["EPIQ", "4K RGB Laser", "3D"], soundSystems: ["Dolby Atmos"], basePrice: 190 },
    { name: "INOX Sobha City Mall", area: "Puzhakkal, Thrissur, Kerala", imageUrl: "/theatres/pvr-logo.jpg", formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"], basePrice: 180 },
    { name: "Jos Theatre", area: "Swaraj Round, Thrissur, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 140 },
    { name: "Shivadam Cinemas", area: "Mala, Thrissur, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 130 }
  ],
  kottayam: [
    { name: "Anaswara & Abhilash", area: "TB Road, Kottayam, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"], basePrice: 150 },
    { name: "Dhanya & Remya Kottayam", area: "Shastri Road, Kottayam, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Auro 11.1", "Dolby Atmos"], basePrice: 140 },
    { name: "Aasha Cinemas", area: "Kottayam, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 130 }
  ],
  alappuzha: [
    { name: "Pan Cinemas", area: "Mullakkal, Alappuzha, Kerala", formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 160 },
    { name: "Kairali Sree Theatre", area: "Cullen Road, Alappuzha, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby 7.1"], basePrice: 130 },
    { name: "Raiban Cine House", area: "Cherthala, Alappuzha, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 140 }
  ],
  kannur: [
    { name: "Cinepolis Secura Centre", area: "Thavakkara, Kannur, Kerala", imageUrl: "/theatres/cinepolis-logo.jpg", formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 170 },
    { name: "Savitha Film City", area: "Thana, Kannur, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos", "Dolby 7.1"], basePrice: 150 },
    { name: "Sagara Cinemas", area: "Payyanur, Kannur, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 130 }
  ],
  palakkad: [
    { name: "Sathya Movie House", area: "Court Road, Palakkad, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 140 },
    { name: "Priya & Priyadarshini", area: "GB Road, Palakkad, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby 7.1"], basePrice: 130 },
    { name: "Aroma Cinemas", area: "Ottapalam, Palakkad, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 135 }
  ],
  malappuram: [
    { name: "Mall of Joy Cineplex", area: "Down Hill, Malappuram, Kerala", formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 160 },
    { name: "Naveen Cinemas", area: "Perinthalmanna, Malappuram, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 140 },
    { name: "Kairali Sree Manjeri", area: "Manjeri, Malappuram, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby 7.1"], basePrice: 130 }
  ],
  kasaragod: [
    { name: "Kaveri Cineplex", area: "Kanhangad, Kasaragod, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 140 },
    { name: "Mehboob Theatre", area: "Bank Road, Kasaragod, Kerala", formats: ["2K Digital"], soundSystems: ["Dolby 7.1"], basePrice: 120 }
  ],
  idukki: [
    { name: "Aishwarya Cineplex", area: "Thodupuzha, Idukki, Kerala", formats: ["4K RGB Laser", "3D", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 150 },
    { name: "Aashirvad Cineplexx", area: "Thodupuzha, Idukki, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 140 }
  ],
  pathanamthitta: [
    { name: "Trinity Movie Magic", area: "Central Junction, Pathanamthitta, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 150 },
    { name: "Jacobs Multiplex", area: "Thiruvalla, Pathanamthitta, Kerala", formats: ["4K RGB Laser", "3D"], soundSystems: ["Dolby Atmos", "Dolby 7.1"], basePrice: 160 }
  ],
  wayanad: [
    { name: "Mint Mall Cineplex", area: "Kalpetta, Wayanad, Kerala", formats: ["4K RGB Laser", "2K Digital"], soundSystems: ["Dolby Atmos"], basePrice: 150 },
    { name: "Jaithra Theatre", area: "Kalpetta, Wayanad, Kerala", formats: ["2K Digital"], soundSystems: ["Dolby 7.1"], basePrice: 120 }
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
        `SELECT t.id, t.name, t.slug, t.address, t.lat, t.lng, t.rating, t.formats_json, t.source, t.data_quality, t.last_updated_at,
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
  return (payload.elements ?? []).flatMap((element) => {
    const tags = element.tags;
    if (!tags?.name) return [];
    const hasCoordinates = Number.isFinite(element.lat) && Number.isFinite(element.lon) || Number.isFinite(element.center?.lat) && Number.isFinite(element.center?.lon);
    const parsed = TheatreSchema.safeParse({ id: `osm-${element.id}`, name: tags.name, slug: tags.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), address: tags["addr:street"] ?? tags["addr:city"] ?? "Address not provided", regionId: region.id, lat: element.lat ?? element.center?.lat ?? region.lat, lng: element.lon ?? element.center?.lon ?? region.lng, mapLocationVerified: hasCoordinates, rating: 0, formats: [], facilities: [], verified: false, dataQuality: "directory", source: "openstreetmap", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString(), shows: [] });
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
app.use("*", cors({ origin: (origin) => {
  if (!origin) return "*";
  if (configuredOrigins.length > 0) return configuredOrigins.includes(origin) ? origin : configuredOrigins[0];
  return origin;
} }));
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
  const movie = catalog2.movies.find((item) => item.slug === c.req.param("slug") || item.id === c.req.param("slug"));
  return movie ? c.json({ data: movie }) : jsonError(c, "NOT_FOUND", "Movie not found", 404);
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
  return c.json({
    data: theatres,
    region,
    meta: { dataQuality: extraOsm.length ? "directory" : "demo", source: extraOsm.length ? "curated+openstreetmap" : "demo", lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString() },
    attribution: "\xA9 OpenStreetMap contributors"
  });
});
app.get("/theatres/:slug", (c) => {
  const theatre = createDemoTheatres().find((item) => item.slug === c.req.param("slug"));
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
  const dataQuality = hasOperatorData ? "operator_reported" : "demo";
  const source = hasOperatorData ? "operator" : "demo";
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
    { key: "dolby-7-1", kind: "sound", name: "Dolby 7.1", verified: true, imageUrl: "/formats/dolby-surround.png", bestFor: "8-channel directional surround \xB7 standard modern & regional halls" },
    { key: "dolby-5-1", kind: "sound", name: "Dolby 5.1", verified: true, imageUrl: "/formats/dolby-digital.svg", bestFor: "6-channel digital surround \xB7 classic single screens" }
  ]
}));
app.get("/openapi.json", (c) => c.json({ openapi: "3.0.3", info: { title: "ShowScout API", version: "0.1.0" }, paths: { "/api/v1/compare": { get: { summary: "Compare nearby showtimes and prices" } }, "/api/v1/movies": { get: { summary: "List movies" } }, "/api/v1/theatres": { get: { summary: "List theatres" } }, "/api/v1/feeds/{theatreId}/shows": { post: { summary: "Operator show feed" } }, "/api/v1/community/reports": { post: { summary: "Moderated community report" } } } }));
var index_default = app;
export {
  index_default as default
};
