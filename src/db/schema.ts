import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const siteMeta = sqliteTable('site_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const cities = sqliteTable('cities', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  nameMl: text('name_ml'),
  district: text('district').notNull(),
  latitude: real('latitude'),
  longitude: real('longitude'),
});

export const theatres = sqliteTable(
  'theatres',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    externalId: text('external_id').unique(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    nameMl: text('name_ml'),
    cityId: integer('city_id')
      .notNull()
      .references(() => cities.id, { onDelete: 'cascade' }),
    address: text('address').notNull(),
    addressMl: text('address_ml'),
    lat: real('lat'),
    lng: real('lng'),
    screensCount: integer('screens_count').notNull().default(1),
    amenities: text('amenities', { mode: 'json' }).$type<string[]>().notNull().default([]),
    logoUrl: text('logo_url'),
    localLogoPath: text('local_logo_path'),
    sourceIds: text('source_ids', { mode: 'json' }).$type<Record<string, string>>(),
    rawNames: text('raw_names', { mode: 'json' }).$type<string[]>(),
  },
  (table) => [index('idx_theatres_city_id').on(table.cityId)],
);

export interface CastCrewMember {
  name: string;
  role: string;
  kind?: 'cast' | 'crew';
  profile_url?: string | null;
}

export const movies = sqliteTable('movies', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  externalId: text('external_id').unique(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  titleMl: text('title_ml'),
  tmdbId: integer('tmdb_id'),
  posterUrl: text('poster_url'),
  runtimeMin: integer('runtime_min'),
  certificate: text('certificate'),
  status: text('status', { enum: ['now_showing', 'coming_soon', 're_release'] })
    .notNull()
    .default('now_showing'),
  releaseDate: text('release_date'),
  languages: text('languages', { mode: 'json' }).$type<string[]>().notNull().default([]),
  genres: text('genres', { mode: 'json' }).$type<string[]>().notNull().default([]),
  rating: text('rating'),
  synopsis: text('synopsis'),
  castCrew: text('cast_crew', { mode: 'json' }).$type<CastCrewMember[]>(),
});

export const screens = sqliteTable(
  'screens',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    theatreId: integer('theatre_id')
      .notNull()
      .references(() => theatres.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    formats: text('formats', { mode: 'json' }).$type<string[]>().notNull().default([]),
  },
  (table) => [index('idx_screens_theatre_id').on(table.theatreId)],
);

export const shows = sqliteTable(
  'shows',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    showHash: text('show_hash').unique(),
    movieId: integer('movie_id')
      .notNull()
      .references(() => movies.id, { onDelete: 'cascade' }),
    screenId: integer('screen_id')
      .notNull()
      .references(() => screens.id, { onDelete: 'cascade' }),
    startsAt: text('starts_at').notNull(),
    startTs: integer('start_ts'),
    language: text('language').notNull(),
    format: text('format').notNull(),
    priceMin: integer('price_min'),
    priceMax: integer('price_max'),
    prices: text('prices', { mode: 'json' }).$type<Record<string, number>>(),
    status: text('status', { mode: 'json' }).$type<Record<string, string>>(),
    bookingUrls: text('booking_urls', { mode: 'json' }).$type<Record<string, string>>(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_shows_starts_at').on(table.startsAt),
    index('idx_shows_start_ts').on(table.startTs),
    index('idx_shows_movie_id').on(table.movieId),
    index('idx_shows_screen_id').on(table.screenId),
  ],
);

export const bookingSources = sqliteTable('booking_sources', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  baseUrl: text('base_url').notNull(),
});

export const showPrices = sqliteTable(
  'show_prices',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    showId: integer('show_id')
      .notNull()
      .references(() => shows.id, { onDelete: 'cascade' }),
    sourceId: integer('source_id')
      .notNull()
      .references(() => bookingSources.id, { onDelete: 'cascade' }),
    priceInr: integer('price_inr').notNull(),
    status: text('status').default('available'),
    bookingUrl: text('booking_url').notNull(),
    fetchedAt: text('fetched_at').notNull(),
  },
  (table) => [index('idx_show_prices_show_id').on(table.showId)],
);

export type SiteMetaRow = typeof siteMeta.$inferSelect;
export type CityRow = typeof cities.$inferSelect;
export type TheatreRow = typeof theatres.$inferSelect;
export type MovieRow = typeof movies.$inferSelect;
export type ScreenRow = typeof screens.$inferSelect;
export type ShowRow = typeof shows.$inferSelect;
export type BookingSourceRow = typeof bookingSources.$inferSelect;
export type ShowPriceRow = typeof showPrices.$inferSelect;
