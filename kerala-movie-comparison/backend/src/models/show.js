import {
  normalizeFormat,
  normalizeLanguage,
  normalizeTime,
} from '../lib/normalize.js';
import { resolveGeography } from './geography.js';

/**
 * Converts one validated feed item into normalized per-show records.
 * Missing optional values stay `null` - nothing is fabricated.
 */
export function buildShows({ platform, item, source }) {
  const geo = resolveGeography(item);
  if (!geo) {
    throw new Error(`Unknown Kerala location: city="${item.city}" district="${item.district}"`);
  }

  const showtimes = item.showtimes?.length
    ? item.showtimes
    : [{ time: item.time, price: item.price ?? null, availability: item.availability ?? null, bookingUrl: item.bookingUrl ?? null }];

  return showtimes.map((slot) => {
    const showTime = normalizeTime(slot.time);
    if (!showTime) throw new Error(`Invalid showtime "${slot.time}"`);

    const price = slot.price === null || slot.price === undefined ? null : Number(slot.price);
    if (price !== null && (!Number.isFinite(price) || price < 0)) {
      throw new Error(`Invalid price "${slot.price}"`);
    }

    const language = normalizeLanguage(item.language);
    const format = normalizeFormat(item.format);

    return {
      platform,
      movieName: item.movie.trim(),
      movieExternalId: item.movieId?.trim() || null,
      theatreName: item.theatre.trim(),
      theatreExternalId: item.theatreId?.trim() || null,
      city: geo.city,
      district: geo.district,
      state: geo.state,
      language,
      format,
      showDate: item.date,
      showTime,
      price,
      seatAvailability: slot.availability?.trim() || null,
      bookingUrl: slot.bookingUrl?.trim() || null,
      externalShowId:
        item.showId?.trim() ||
        `${item.theatreId || item.theatre}-${item.movieId || item.movie}-${item.date}-${showTime}`
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-'),
      source: source || null,
    };
  });
}

/** Groups normalized shows by the platform's natural showtime key. */
export function showtimeKey(show) {
  return [
    show.movieName.toLowerCase(),
    show.theatreName.toLowerCase(),
    show.showDate,
    show.showTime,
    show.language || '',
    show.format || '',
  ].join('|');
}
