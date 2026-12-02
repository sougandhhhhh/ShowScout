/**
 * Name normalization and fuzzy matching primitives.
 *
 * The same theatre appears as "PVR Lulu Mall", "PVR Cinemas Lulu" and
 * "Lulu PVR" across platforms. Normalization gives a stable comparison key;
 * the score decides whether a merge is safe or only a suggestion.
 */

const GENERIC_TOKENS = new Set([
  'cinema',
  'cinemas',
  'cineplex',
  'theatre',
  'theater',
  'theatres',
  'theaters',
  'multiplex',
  'screen',
  'screens',
  'talkies',
  'movies',
  'movie',
  'hall',
  'halls',
]);

export function stripDiacritics(value) {
  return String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

/** lowercase, de-punctuate, collapse whitespace. */
export function normalizeName(value) {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\bthe\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Movie names additionally drop punctuation noise but keep numeric sequels. */
export function normalizeMovieName(value) {
  return normalizeName(value)
    .replace(/\s+/g, ' ')
    .trim();
}

/** Meaningful tokens for a theatre name (generic words removed). */
export function tokenSet(value) {
  const tokens = normalizeName(value)
    .split(' ')
    .filter(Boolean)
    .filter((token) => !GENERIC_TOKENS.has(token));
  return tokens.length ? tokens : normalizeName(value).split(' ').filter(Boolean);
}

export function levenshtein(a, b) {
  const left = String(a ?? '');
  const right = String(b ?? '');
  if (left === right) return 0;
  if (!left.length) return right.length;
  if (!right.length) return left.length;

  let previous = Array.from({ length: right.length + 1 }, (_, i) => i);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[right.length];
}

export function jaccard(aTokens, bTokens) {
  const a = new Set(aTokens);
  const b = new Set(bTokens);
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

/**
 * Bounded 0..1 similarity combining token overlap (60%) and edit distance (40%).
 * Identical normalized strings always score 1.
 */
export function similarity(a, b) {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;

  const tokenScore = jaccard(tokenSet(a), tokenSet(b));
  const maxLen = Math.max(na.length, nb.length);
  const distanceScore = maxLen ? 1 - levenshtein(na, nb) / maxLen : 0;
  const score = 0.6 * tokenScore + 0.4 * distanceScore;
  return Math.max(0, Math.min(1, Number(score.toFixed(4))));
}

export function roundConfidence(value) {
  return Math.round(Math.max(0, Math.min(1, value)) * 10000) / 10000;
}

/** Splits "HH:MM" and returns minutes since midnight (null when invalid). */
export function minutesFromTime(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? ''));
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** "9:5" -> "09:05"; "21:30" stays. Returns null when the value is unusable. */
export function normalizeTime(value) {
  const match = /^(\d{1,2})[:.]?(\d{1,2})\s*(am|pm)?$/i.exec(String(value ?? '').trim());
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = (match[3] || '').toLowerCase();
  if (meridiem === 'pm' && hours < 12) hours += 12;
  if (meridiem === 'am' && hours === 12) hours = 0;
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function slugify(value) {
  return normalizeName(value).replace(/\s+/g, '-');
}

/** Normalizes "3d", "imax", "4K RGB Laser" into a canonical comparable label. */
export function normalizeFormat(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const cleaned = String(value).trim().replace(/\s+/g, ' ');
  const upper = cleaned.toUpperCase();
  if (/^2\s*D$/i.test(cleaned) || /^2D$/i.test(upper)) return '2D';
  if (/^3\s*D$/i.test(cleaned) || /^3D$/i.test(upper)) return '3D';
  if (/IMAX/i.test(upper)) return 'IMAX';
  if (/4DX/i.test(upper)) return '4DX';
  if (/SCREEN\s*X/i.test(upper)) return 'ScreenX';
  return cleaned;
}

export function normalizeLanguage(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const cleaned = String(value).trim();
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
}
