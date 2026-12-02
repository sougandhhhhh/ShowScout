import * as cheerio from 'cheerio';

const FIELD_NAMES = [
  'movie',
  'movieId',
  'theatre',
  'theatreId',
  'city',
  'district',
  'language',
  'format',
  'date',
  'time',
  'price',
  'availability',
  'bookingUrl',
];

export function parsePrice(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const cleaned = String(value).replace(/[₹,\s]/g, '').replace(/^INR/i, '');
  const match = /^\d+(?:\.\d+)?$/.exec(cleaned);
  return match ? Number.parseFloat(cleaned) : null;
}

function readField($, element, field) {
  const node = $(element).find(`[data-field="${field}"]`).first();
  if (!node.length) return null;
  const attribute = field === 'bookingUrl' ? 'href' : field === 'movieId' || field === 'theatreId' ? 'data-id' : null;
  if (attribute) {
    const value = node.attr(attribute) || node.text();
    return value ? value.trim() : null;
  }
  const text = node.text().replace(/\s+/g, ' ').trim();
  return text || null;
}

/**
 * Extracts show rows from authorized static HTML using Cheerio.
 *
 * The provider page must expose a documented DOM contract (agreed with the
 * provider), e.g.:
 *   <li class="show-row">
 *     <span data-field="movie">Title</span>
 *     <a data-field="bookingUrl" href="https://...">Book</a>
 *   </li>
 * `rowSelector` therefore has no default - a guessed selector would silently
 * produce empty or wrong data.
 */
export function extractRowsFromHtml(html, { rowSelector } = {}) {
  if (!rowSelector) {
    throw new Error('An explicit row selector (e.g. HTML_ROW_SELECTOR) is required for HTML extraction.');
  }
  const $ = cheerio.load(html);
  const rows = [];
  $(rowSelector).each((_, element) => {
    const row = {};
    for (const field of FIELD_NAMES) {
      const value = readField($, element, field);
      if (value !== null) row[field] = field === 'price' ? parsePrice(value) : value;
    }
    if (row.movie && row.theatre && row.city && row.date && row.time) rows.push(row);
  });
  return rows;
}

/** Groups flat per-show rows coming from HTML into per-movie/theatre/date rows. */
export function groupExtractedRows(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = [row.movie, row.theatre, row.city, row.district, row.language, row.format, row.date].join('|');
    if (!groups.has(key)) {
      groups.set(key, {
        movie: row.movie,
        movieId: row.movieId || undefined,
        theatre: row.theatre,
        theatreId: row.theatreId || undefined,
        city: row.city,
        district: row.district || row.city,
        language: row.language || undefined,
        format: row.format || undefined,
        date: row.date,
        showtimes: [],
      });
    }
    groups.get(key).showtimes.push({
      time: row.time,
      price: row.price ?? null,
      availability: row.availability || null,
      bookingUrl: row.bookingUrl || null,
    });
  }
  return [...groups.values()];
}
