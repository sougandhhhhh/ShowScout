const IST_TIMEZONE = 'Asia/Kolkata';

const timeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

const fullDateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const shortDateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  month: 'short',
  day: 'numeric',
});

const weekdayFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  weekday: 'short',
});

const dayMonthFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  day: 'numeric',
  month: 'short',
});

const istDateKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: IST_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getShowDateKeyIST(isoUtc: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) return '';
  return istDateKeyFormatter.format(date);
}

export function getTodayKeyIST(nowMs = Date.now()): string {
  return istDateKeyFormatter.format(new Date(nowMs));
}

export function getTomorrowKeyIST(nowMs = Date.now()): string {
  return istDateKeyFormatter.format(new Date(nowMs + 86_400_000));
}

export function getTodayEndISTIso(nowMs = Date.now()): string {
  const todayKey = getTodayKeyIST(nowMs);
  return new Date(`${todayKey}T23:59:59.999+05:30`).toISOString();
}

export interface DateBoxLabel {
  relative: string | null;
  weekday: string;
  dayMonth: string;
}

/** Label parts for a date box: Today/Tomorrow, weekday, and day + month. */
export function getDateBoxLabelIST(dateKey: string, nowMs = Date.now()): DateBoxLabel {
  const todayKey = istDateKeyFormatter.format(new Date(nowMs));
  const tomorrowKey = istDateKeyFormatter.format(new Date(nowMs + 86_400_000));
  const d = new Date(`${dateKey}T12:00:00+05:30`);
  const valid = !Number.isNaN(d.getTime());
  return {
    relative: dateKey === todayKey ? 'Today' : dateKey === tomorrowKey ? 'Tomorrow' : null,
    weekday: valid ? weekdayFormatter.format(d) : '',
    dayMonth: valid ? dayMonthFormatter.format(d) : dateKey,
  };
}

export function formatShowTimeIST(isoUtc: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) return isoUtc;
  return timeFormatter.format(date).toUpperCase();
}

export function formatShowDateIST(isoUtc: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) return isoUtc;
  return dateFormatter.format(date);
}

export function formatReleaseDate(dateStr: string | null | undefined): string {
  if (!dateStr) return 'TBA';
  const date = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return dateStr;
  return fullDateFormatter.format(date);
}

export function formatShortReleaseDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const date = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return '';
  return shortDateFormatter.format(date);
}

/**
 * Strip screen and format words (e.g. "Screen 2", "2K Atmos", "4K", "Dolby Atmos",
 * "Audi 4") from theatre display names without modifying the database.
 */
export function cleanTheatreName(name: string | null | undefined): string {
  if (!name) return '';
  const cleaned = name
    // Remove parenthetical screen/format annotations like "(Audi 4, 9-All New 3D Projection)" or "(4K Dolby Atmos)"
    .replace(
      /\s*\([^)]*(?:screen|audi|atmos|dolby|laser|imax|4dx|2k|4k|projection|3d|2d|സ്ക്രീൻ|ഓഡി|അറ്റ്മോസ്|ലേസർ|പ്രൊജക്ഷൻ)[^)]*\)/gi,
      '',
    )
    // Remove trailing separator + screen/format words
    .replace(
      /\s*[-–|,:]?\s*\b(?:screen\s*\d+|audi\s*\d+|dolby\s*atmos|dolby\s*7\.1|rgb\s*laser|4k\s*laser|2k\s*atmos|4k\s*atmos|atmos|dolby|4k|2k|imax|4dx|3d|2d)\b/gi,
      '',
    )
    // Remove Malayalam screen/format words if present
    .replace(/\s*[-–|,:]?\s*(?:സ്ക്രീൻ\s*\d*|ഓഡി\s*\d*|ഡോൾബി\s*അറ്റ്മോസ്|അറ്റ്മോസ്|ലേസർ)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s,\-–|:]+$/g, '')
    .trim();

  return cleaned || name.trim();
}

export function formatRuntime(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return 'TBA';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

export function formatInr(amount: number | null | undefined): string {
  if (amount == null || Number.isNaN(amount)) return '—';
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function getMinutesUntil(isoUtc: string, nowMs = Date.now()): number {
  const targetMs = new Date(isoUtc).getTime();
  if (Number.isNaN(targetMs)) return Number.POSITIVE_INFINITY;
  return Math.round((targetMs - nowMs) / 60_000);
}

export function getShowTimingStatus(
  isoUtc: string,
  nowMs = Date.now(),
): { label: string; kind: 'starting' | 'today' | 'later' | 'ended'; ariaLabel: string } {
  const mins = getMinutesUntil(isoUtc, nowMs);
  if (mins < -15) {
    return { label: 'Ended', kind: 'ended', ariaLabel: 'Show has ended' };
  }
  if (mins >= -15 && mins <= 90) {
    const label = mins <= 0 ? 'Starting now' : `In ${mins}m`;
    return { label, kind: 'starting', ariaLabel: `Starting soon: ${label}` };
  }
  if (mins <= 24 * 60) {
    return { label: 'On time', kind: 'today', ariaLabel: 'Scheduled today' };
  }
  return { label: 'Upcoming', kind: 'later', ariaLabel: 'Upcoming show' };
}

/** Parses movie rating strings (e.g. "imdb:7.3/10(105)", "bms:8.5/10(8.9k)", or "45.2K+") into a sortable numeric score. */
export function parseRatingScore(raw: string | null | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/^(?:imdb|bms):/i, '').trim();
  const num = cleaned.match(/^(\d+(?:\.\d+)?)\s*\/\s*10/);
  if (num) return Number.parseFloat(num[1]) * 100_000;
  const likes = cleaned.match(/^([\d.,]+)([KM]?)\+?/i);
  if (!likes) return 0;
  const base = Number.parseFloat(likes[1].replace(/,/g, '')) || 0;
  const mult =
    likes[2].toUpperCase() === 'M' ? 1_000_000 : likes[2].toUpperCase() === 'K' ? 1_000 : 1;
  return base * mult;
}

const FORMAT_ORDER: Record<string, number> = {
  imax: 1,
  '4dx': 2,
  '3d': 3,
  '2d': 4,
  '4k laser': 5,
  'rgb laser': 6,
  '4k': 7,
  'dolby atmos': 8,
  'dolby 7.1': 9,
};

/**
 * Deduplicate format + amenity pills case-insensitively on theatre cards,
 * preventing repeats like "2D, 3D, 3D, 4K".
 */
export function dedupeTheatreBadges(
  formats: string[],
  amenities: string[],
): { formats: string[]; amenities: string[] } {
  const seen = new Set<string>();
  const cleanFormats: string[] = [];

  for (const raw of formats) {
    const label = raw.trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleanFormats.push(label);
  }
  cleanFormats.sort(
    (a, b) =>
      (FORMAT_ORDER[a.toLowerCase()] ?? 50) - (FORMAT_ORDER[b.toLowerCase()] ?? 50) ||
      a.localeCompare(b),
  );

  const cleanAmenities: string[] = [];
  for (const raw of amenities) {
    const label = raw.trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    // Also skip "4K" if "4K Laser" or "4K" is already in formats
    if (key === '4k' && [...seen].some((s) => s.includes('4k'))) continue;
    seen.add(key);
    cleanAmenities.push(label);
  }

  return { formats: cleanFormats, amenities: cleanAmenities };
}

/**
 * Returns true when an unreleased movie already has open showtimes (advance booking).
 */
export function isAdvanceBookingMovie(
  movie: { status: string; releaseDate?: string | null; showCount: number; todayShowCount?: number },
  todayKey = getTodayKeyIST(),
): boolean {
  if (movie.showCount <= 0 || movie.status === 're_release') return false;
  // A movie with shows today is already showing, so it is not advance booking.
  if ((movie.todayShowCount ?? 0) > 0) return false;
  if (movie.status === 'coming_soon') return true;
  return Boolean(movie.releaseDate && movie.releaseDate > todayKey);
}
