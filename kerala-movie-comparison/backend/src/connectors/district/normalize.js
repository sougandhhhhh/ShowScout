import { buildShows } from '../../models/show.js';
import { applyFieldAliases } from '../support.js';
import districtConfig from './config.js';

/** District field aliasing. Kept separate from BookMyShow on purpose. */
export function toFeedItem(raw) {
  const mapped = applyFieldAliases(raw, districtConfig.fieldAliases);
  if (mapped.price !== undefined && mapped.price !== null && typeof mapped.price !== 'number') {
    const parsed = Number.parseFloat(String(mapped.price).replace(/[₹,\s]/g, ''));
    mapped.price = Number.isFinite(parsed) ? parsed : null;
  }
  if (Array.isArray(mapped.showtimes)) {
    mapped.showtimes = mapped.showtimes.map((slot) => ({
      ...slot,
      price:
        typeof slot.price === 'number'
          ? slot.price
          : slot.price === null || slot.price === undefined
            ? null
            : Number.parseFloat(String(slot.price).replace(/[₹,\s]/g, '')) || null,
    }));
  }
  return mapped;
}

/** District -> normalized shows. */
export function normalizeItem(item) {
  return buildShows({ platform: 'district', item });
}
