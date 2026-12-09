import { z } from 'zod';

export const DataQuality = z.enum(['live', 'directory', 'operator_reported', 'community_reported', 'demo', 'unavailable']);
export type DataQuality = z.infer<typeof DataQuality>;
export const ShowStatus = z.enum(['scheduled', 'selling', 'fast_filling', 'sold_out', 'cancelled']);
export type ShowStatus = z.infer<typeof ShowStatus>;

export const RegionSchema = z.object({ id: z.string(), state: z.string(), district: z.string(), city: z.string(), slug: z.string(), lat: z.number(), lng: z.number(), isActive: z.boolean() });
export type Region = z.infer<typeof RegionSchema>;
export const MovieSchema = z.object({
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
  ratingSource: z.enum(['imdb', 'tmdb']).optional(),
  status: z.enum(['now_showing', 'advance_booking', 'upcoming', 'ended']),
  dataQuality: DataQuality,
  source: z.string(),
  lastUpdatedAt: z.string(),
});
export type Movie = z.infer<typeof MovieSchema>;
export const ShowSchema = z.object({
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
  listingStatus: z.enum(['active', 'stale']).optional(),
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
  externalTheatreId: z.string().optional(),
});
export type Show = z.infer<typeof ShowSchema>;
export const LocationVerificationStatus = z.enum(['unverified', 'needs_review', 'verified']);
export type LocationVerificationStatus = z.infer<typeof LocationVerificationStatus>;
export const TheatreSchema = z.object({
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
  shows: z.array(ShowSchema),
});
export type Theatre = z.infer<typeof TheatreSchema>;
export function hasVerifiedTheatreLocation(theatre: Pick<Theatre, 'lat' | 'lng' | 'locationSource' | 'locationVerificationStatus' | 'lastLocationVerifiedAt'>): boolean {
  return theatre.locationVerificationStatus === 'verified' &&
    Boolean(theatre.locationSource?.trim()) &&
    Boolean(theatre.lastLocationVerifiedAt && Number.isFinite(Date.parse(theatre.lastLocationVerifiedAt))) &&
    Number.isFinite(theatre.lat) && theatre.lat >= -90 && theatre.lat <= 90 &&
    Number.isFinite(theatre.lng) && theatre.lng >= -180 && theatre.lng <= 180;
}
export const CompareQuerySchema = z.object({ movie: z.string().default('rekhachithram'), region: z.string().default('kochi'), date: z.string().optional(), sort: z.enum(['best_value', 'lowest_price', 'nearest', 'earliest', 'most_available']).default('best_value'), language: z.string().optional(), format: z.string().optional(), sound: z.string().optional(), maxPrice: z.coerce.number().nonnegative().optional(), lat: z.coerce.number().optional(), lng: z.coerce.number().optional() });
export type CompareQuery = z.infer<typeof CompareQuerySchema>;

export const OperatorShowInputSchema = z.object({ movieId: z.string(), startsAt: z.string().datetime(), format: z.string().min(1), language: z.string().min(1), priceFromPaise: z.number().int().nonnegative(), availableSeats: z.number().int().nonnegative().nullable().default(null) });
export type OperatorShowInput = z.infer<typeof OperatorShowInputSchema>;
export const OperatorFeedSchema = z.object({ shows: z.array(OperatorShowInputSchema).min(1).max(500) });
export type OperatorFeed = z.infer<typeof OperatorFeedSchema>;
export const CommunityReportSchema = z.object({ theatreId: z.string(), note: z.string().min(10).max(500), observedAt: z.string().datetime() });
export type CommunityReport = z.infer<typeof CommunityReportSchema>;
export const AlertSchema = z.object({ email: z.string().email(), showId: z.string(), kind: z.enum(['price_drop', 'availability', 'reminder']).default('availability') });
export type Alert = z.infer<typeof AlertSchema>;
export const TheatreClaimSchema = z.object({ theatreId: z.string(), operatorName: z.string().min(2).max(120), email: z.string().email() });
export type TheatreClaim = z.infer<typeof TheatreClaimSchema>;
export const OperatorSignupSchema = z.object({ email: z.string().email(), password: z.string().min(8).max(128), theatreId: z.string() });
export const OperatorLoginSchema = z.object({ email: z.string().email(), password: z.string().min(8).max(128) });
export const CsvImportSchema = z.object({ csv: z.string().min(10).max(2_000_000) });

export const API_VERSION = 'v1';
export function rupees(paise: number) { return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(paise / 100); }
export function minutesAgo(iso: string, now = Date.now()) { const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000)); return minutes < 1 ? 'just now' : `${minutes} min ago`; }
