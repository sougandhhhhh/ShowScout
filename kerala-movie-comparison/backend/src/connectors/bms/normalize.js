import { buildShows } from '../../models/show.js';
import { applyFieldAliases } from '../support.js';
import bmsConfig from './config.js';

/** BookMyShow field aliasing (export/feed field names -> shared feed shape). */
export function toFeedItem(raw) {
  const mapped = applyFieldAliases(raw, bmsConfig.fieldAliases);
  // BMS exports occasionally send prices like "₹220" or "220.00".
  if (mapped.price !== undefined && mapped.price !== null && typeof mapped.price !== 'number') {
    const parsed = Number.parseFloat(String(mapped.price).replace(/[₹,\s]/g, ''));
    mapped.price = Number.isFinite(parsed) ? parsed : null;
  }
  return mapped;
}

/** BookMyShow -> normalized shows. */
export function normalizeItem(item) {
  return buildShows({ platform: 'bms', item });
}
