import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const cities = sqliteTable('cities', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  nameMl: text('name_ml'),
  district: text('district').notNull(),
});

export const theatres = sqliteTable(
  'theatres',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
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
  },
  (table) => [index('idx_theatres_city_id').on(table.cityId)],
);

export const movies = sqliteTable('movies', {
  id: integer('id').primaryKey({ autoIncrement: true }),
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
  rating: text('rating'),
  synopsis: text('synopsis'),
});

export const screens = sqliteTable('screens', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  theatreId: integer('theatre_id')
    .notNull()
    .references(() => theatres.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  formats: text('formats', { mode: 'json' }).$type<string[]>().notNull().default([]),
});

export const shows = sqliteTable(
  'shows',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    movieId: integer('movie_id')
      .notNull()
      .references(() => movies.id, { onDelete: 'cascade' }),
    screenId: integer('screen_id')
      .notNull()
      .references(() => screens.id, { onDelete: 'cascade' }),
    startsAt: text('starts_at').notNull(),
    language: text('language').notNull(),
    format: text('format').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_shows_starts_at').on(table.startsAt),
    index('idx_shows_movie_id').on(table.movieId),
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
    bookingUrl: text('booking_url').notNull(),
    fetchedAt: text('fetched_at').notNull(),
  },
  (table) => [index('idx_show_prices_show_id').on(table.showId)],
);

export type CityRow = typeof cities.$inferSelect;
export type TheatreRow = typeof theatres.$inferSelect;
export type MovieRow = typeof movies.$inferSelect;
export type ScreenRow = typeof screens.$inferSelect;
export type ShowRow = typeof shows.$inferSelect;
export type BookingSourceRow = typeof bookingSources.$inferSelect;
export type ShowPriceRow = typeof showPrices.$inferSelect;
