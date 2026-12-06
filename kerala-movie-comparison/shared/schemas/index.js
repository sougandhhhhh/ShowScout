/**
 * Shared Zod contracts for the collection pipeline.
 *
 * Feed shape (authorized JSON feed or DEMO fixtures):
 * {
 *   "source": "authorized-feed-v1",
 *   "platform": "bms" | "district",
 *   "collectedAt": "2026-12-02T09:00:00+05:30",
 *   "items": [ { movie, movieId?, theatre, theatreId?, city, district, language,
 *                format, date, showtimes: [{ time, price?, availability?, bookingUrl? }] } ]
 * }
 *
 * A flat row shape ({ ...item, time, price }) is also accepted so an authorized
 * feed that emits one row per show can be plugged in unchanged.
 */
import { z } from 'zod';

const optionalString = z.string().trim().min(1).max(200).optional().nullable();
const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a YYYY-MM-DD date');

export const timeSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected a 24h HH:MM time');

const url = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => value.startsWith('https://') || value.startsWith('http://'), 'Expected an http(s) URL');

export const feedShowtimeSchema = z
  .object({
    time: timeSchema,
    price: z.number().finite().min(0).max(100000).optional().nullable(),
    currency: optionalString,
    screen: optionalString,
    availability: optionalString,
    bookingUrl: url.optional().nullable(),
  })
  .passthrough();

export const feedItemSchema = z
  .object({
    movie: z.string().trim().min(1).max(200),
    rawTitle: optionalString,
    movieId: optionalString,
    releaseYear: z.number().int().min(1900).max(2100).optional().nullable(),
    theatre: z.string().trim().min(1).max(200),
    theatreId: optionalString,
    city: z.string().trim().min(1).max(120),
    district: z.string().trim().min(1).max(120),
    districtConfidence: optionalString,
    sourceHub: optionalString,
    sourceUrl: url.optional().nullable(),
    state: z.string().trim().min(1).max(120).optional().default('Kerala'),
    language: optionalString,
    format: optionalString,
    formatRaw: optionalString,
    formatSlug: optionalString,
    formatMapped: z.boolean().optional(),
    date: isoDate,
    fetchedAt: optionalString,
    showtimes: z.array(feedShowtimeSchema).min(1).max(500).optional(),
    time: timeSchema.optional(),
    price: z.number().finite().min(0).max(100000).optional().nullable(),
    availability: optionalString,
    bookingUrl: url.optional().nullable(),
  })
  .passthrough()
  .refine((item) => Boolean(item.showtimes?.length || item.time), {
    message: 'Each feed item needs either showtimes[] or a flat time field',
  });

export const feedSchema = z.object({
  platform: z.enum(['bms', 'district']).optional(),
  source: z.string().trim().max(200).optional(),
  collectedAt: z.string().trim().max(60).optional(),
  items: z.array(feedItemSchema).min(1).max(200000),
});

export const normalizedShowSchema = z.object({
  platform: z.enum(['bms', 'district']),
  movieName: z.string().trim().min(1),
  movieExternalId: z.string().trim().nullable(),
  theatreName: z.string().trim().min(1),
  theatreExternalId: z.string().trim().nullable(),
  city: z.string().trim().min(1),
  district: z.string().trim().min(1),
  state: z.string().trim().min(1),
  language: z.string().trim().nullable(),
  format: z.string().trim().nullable(),
  showDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  showTime: z.string().regex(/^\d{2}:\d{2}$/),
  price: z.number().finite().min(0).nullable(),
  seatAvailability: z.string().trim().nullable(),
  bookingUrl: z.string().trim().max(2000).nullable(),
  externalShowId: z.string().trim().nullable(),
});

export const settingsUpdateSchema = z
  .object({
    collectionIntervalHours: z.number().int().min(1).max(24).optional(),
    schedulerPaused: z.boolean().optional(),
    matchingAutoMergeThreshold: z.number().min(0.5).max(1).optional(),
    matchingSuggestionThreshold: z.number().min(0.2).max(1).optional(),
    connectorBmsMethod: z.enum(['live', 'demo', 'json', 'html', 'browser']).optional(),
    connectorDistrictMethod: z.enum(['live', 'demo', 'json', 'html', 'browser']).optional(),
    demoMode: z.boolean().optional(),
  })
  .strict();

export const aliasConfirmSchema = z.object({
  aliasId: z.number().int().positive(),
  targetId: z.number().int().positive(),
});

export const cityCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  district: z.string().trim().min(2).max(120),
});

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  search: z.string().trim().max(200).optional(),
  sort: z.string().trim().max(60).optional(),
  order: z.enum(['asc', 'desc']).optional(),
});

export const platformCodes = ['bms', 'district'];
