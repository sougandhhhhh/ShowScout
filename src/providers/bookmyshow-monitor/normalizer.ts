import { createHash } from 'node:crypto';
import { parseAvailability } from './availabilityParser';
import {
  mapKeralasDistrict,
  normalizeMovieTitle,
  normalizeTheatreName,
  slugifyText,
  splitBmsLanguageMetadata,
  theatreMatchKey,
} from './mappers';
import {
  buildIstStartsAt,
  extractLowestPriceInr,
  isExpiredShowtime,
  normalizeFormatLabel,
  normalizeShowDate,
  normalizeShowTime,
} from './showtimeParser';
import type {
  BmsDatasetSnapshot,
  BmsMonitorDatasetItem,
  BmsMonitorRunSyncResponse,
  BmsMonitorWatch,
  NormalizedBmsMovie,
  NormalizedBmsShow,
  NormalizedBmsTheatre,
} from './types';

function stableHash(shows: NormalizedBmsShow[]): string {
  const lines = shows
    .map((s) => `${s.externalMovieId}|${s.externalTheatreId}|${s.showDate}|${s.showTime}|${s.language}|${s.format}|${s.priceFromPaise}|${s.availability.status}`)
    .sort()
    .join('\n');
  return createHash('sha256').update(lines).digest('hex');
}

function defaultBookingUrl(citySlug: string, eventCode: string, explicit?: string | null): string | null {
  if (explicit && /^https?:\/\//i.test(explicit)) return explicit;
  if (eventCode && /^ET\d{4,}$/i.test(eventCode)) {
    const city = citySlug || 'kochi';
    return `https://in.bookmyshow.com/movies/${encodeURIComponent(city)}/buytickets/${encodeURIComponent(eventCode)}`;
  }
  return null;
}

/** Extracts raw flat items from any supported BMS Monitor shape (dataset[], run-sync, watches[], or feed JSON). */
export function extractRawItems(payload: unknown): {
  items: BmsMonitorDatasetItem[];
  sourceUpdatedAtHint: string | null;
} {
  if (Array.isArray(payload)) {
    // Check if array of watches (from /api/v1/watches) or array of dataset shows
    const first = payload[0] as Record<string, unknown> | undefined;
    if (first && typeof first === 'object' && 'last_result' in first) {
      const watchItems: BmsMonitorDatasetItem[] = [];
      let newest: string | null = null;
      for (const w of payload as BmsMonitorWatch[]) {
        const checked = w.last_checked || null;
        if (checked && (!newest || checked > newest)) newest = checked;
        const lr = w.last_result;
        for (const s of lr?.shows ?? []) {
          watchItems.push({
            ...s,
            watch_id: w.id,
            movie: lr?.movie_name || w.title,
            event_code: w.event_code,
            city: w.city,
            language: s.language || lr?.language,
            booking_url: s.booking_url || lr?.booking_url,
            checked_at: checked || undefined,
          });
        }
      }
      return { items: watchItems, sourceUpdatedAtHint: newest };
    }
    return { items: payload as BmsMonitorDatasetItem[], sourceUpdatedAtHint: null };
  }

  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.shows)) {
      const rs = obj as unknown as BmsMonitorRunSyncResponse;
      const movieTitle = rs.movie_name || rs.movie?.title || '';
      const eventCode = rs.movie?.event_code || '';
      const city = rs.movie?.city || '';
      const items = (rs.shows || []).map((s) => ({
        ...s,
        movie: s.movie || movieTitle,
        event_code: s.event_code || eventCode,
        city: s.city || city,
        language: s.language || rs.language,
        booking_url: s.booking_url || rs.booking_url,
      }));
      return { items, sourceUpdatedAtHint: null };
    }
    if (Array.isArray(obj.items)) {
      return {
        items: obj.items as BmsMonitorDatasetItem[],
        sourceUpdatedAtHint: typeof obj.generatedAt === 'string' ? obj.generatedAt : null,
      };
    }
  }

  return { items: [], sourceUpdatedAtHint: null };
}

export function normalizeBmsPayload(
  payload: unknown,
  options: {
    sourceType?: 'monitor_api' | 'authorized_feed' | 'manual_import';
    nowMs?: number;
    pruneExpired?: boolean;
  } = {},
): BmsDatasetSnapshot {
  const nowMs = options.nowMs ?? Date.now();
  const fetchedAt = new Date(nowMs).toISOString();
  const sourceType = options.sourceType ?? 'monitor_api';
  const pruneExpired = options.pruneExpired ?? true;

  const { items, sourceUpdatedAtHint } = extractRawItems(payload);
  let newestSourceUpdated = sourceUpdatedAtHint || fetchedAt;

  const dedupedShows = new Map<string, NormalizedBmsShow>();
  const rejectedReasons: string[] = [];
  let expiredRemoved = 0;

  for (let i = 0; i < items.length; i += 1) {
    const raw = items[i];
    const movieTitle = String(raw.movie ?? raw.movieName ?? '').trim();
    const theatreName = String(raw.venue_name ?? raw.venueName ?? raw.theatre ?? raw.theatreName ?? '').trim();
    if (!movieTitle || !theatreName) {
      rejectedReasons.push(`row[${i}]: missing movie title or venue name`);
      continue;
    }

    const showDate = normalizeShowDate(raw.date_code ?? raw.dateCode ?? raw.date ?? raw.showDate);
    if (!showDate) {
      rejectedReasons.push(`row[${i}]: invalid show date`);
      continue;
    }

    const parsedTime = normalizeShowTime(raw.time ?? raw.showTime, raw.time_code);
    if (!parsedTime) {
      rejectedReasons.push(`row[${i}]: invalid show time`);
      continue;
    }

    const ist = buildIstStartsAt(showDate, parsedTime.time24);
    if (!ist) {
      rejectedReasons.push(`row[${i}]: invalid IST timestamp`);
      continue;
    }

    if (pruneExpired && isExpiredShowtime(ist.startsAt, nowMs)) {
      expiredRemoved += 1;
      continue;
    }

    const geo = mapKeralasDistrict({
      city: raw.city,
      district: raw.district,
      venueName: theatreName,
    });

    const { language, formatHint } = splitBmsLanguageMetadata(raw.language);
    const { format, formatRaw } = normalizeFormatLabel(raw.screen_attr ?? raw.format ?? formatHint);
    const availability = parseAvailability(raw.categories, raw.available);
    const lowestInr = extractLowestPriceInr(availability.categories, raw.price);
    const priceFromPaise = lowestInr !== null ? Math.round(lowestInr * 100) : 0;

    const externalMovieId = String(raw.event_code ?? raw.eventCode ?? slugifyText(movieTitle)).trim();
    const externalTheatreId = String(raw.venue_code ?? raw.venueCode ?? slugifyText(theatreName)).trim();
    const externalShowId = String(raw.session_id ?? raw.sessionId ?? `${externalTheatreId}-${showDate}-${parsedTime.time24}`).trim();
    const sourceUpdatedAt = String(raw.source_updated_at ?? raw.checked_at ?? fetchedAt).trim() || fetchedAt;
    if (sourceUpdatedAt > newestSourceUpdated) newestSourceUpdated = sourceUpdatedAt;

    const normMovie = normalizeMovieTitle(movieTitle);
    const normTheatre = normalizeTheatreName(theatreName);
    const dedupKey = `${externalTheatreId}|${externalMovieId}|${showDate}|${parsedTime.time24}|${language}|${format}`;

    const show: NormalizedBmsShow = {
      id: `bms-show-${slugifyText(dedupKey) || i}`,
      provider: 'bookmyshow',
      source: 'bookmyshow',
      sourceType,
      sourceUpdatedAt,
      fetchedAt,
      externalMovieId,
      externalTheatreId,
      externalShowId,
      movieTitle,
      normalizedMovieTitle: normMovie,
      language,
      posterUrl: raw.poster_url || raw.posterUrl || null,
      theatreName,
      normalizedTheatreName: normTheatre,
      city: geo.city,
      citySlug: geo.citySlug,
      district: geo.district,
      districtSlug: geo.districtSlug,
      districtConfidence: geo.confidence,
      showDate,
      showTime: parsedTime.time24,
      displayTime: parsedTime.displayTime,
      startsAt: ist.startsAt,
      format,
      formatRaw,
      screen: raw.screen ? String(raw.screen).trim() : null,
      priceInr: lowestInr,
      priceFromPaise,
      currency: 'INR',
      availability,
      bookingUrl: defaultBookingUrl(geo.citySlug, externalMovieId, raw.booking_url ?? raw.bookingUrl),
      expiresAtMs: ist.ms,
    };

    dedupedShows.set(dedupKey, show);
  }

  const shows = [...dedupedShows.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  const moviesMap = new Map<string, NormalizedBmsMovie>();
  const theatresMap = new Map<string, NormalizedBmsTheatre>();

  for (const s of shows) {
    const movieKey = `${s.normalizedMovieTitle}::${s.externalMovieId}`;
    if (!moviesMap.has(movieKey)) {
      moviesMap.set(movieKey, {
        id: `bms-mov-${slugifyText(s.externalMovieId || s.movieTitle)}`,
        slug: slugifyText(s.movieTitle) || slugifyText(s.externalMovieId),
        title: s.movieTitle,
        externalMovieId: s.externalMovieId,
        languages: s.language !== 'Not provided' ? [s.language] : [],
        posterUrl: s.posterUrl,
        formats: [s.format],
        source: 'bookmyshow',
        sourceUpdatedAt: s.sourceUpdatedAt,
        fetchedAt: s.fetchedAt,
      });
    } else {
      const m = moviesMap.get(movieKey)!;
      if (s.language !== 'Not provided' && !m.languages.includes(s.language)) m.languages.push(s.language);
      if (!m.formats.includes(s.format)) m.formats.push(s.format);
      if (!m.posterUrl && s.posterUrl) m.posterUrl = s.posterUrl;
    }

    const tKey = theatreMatchKey(s.theatreName, s.districtSlug);
    if (!theatresMap.has(tKey)) {
      theatresMap.set(tKey, {
        id: `bms-thr-${slugifyText(s.externalTheatreId || tKey)}`,
        slug: slugifyText(`${s.theatreName}-${s.districtSlug}`),
        name: s.theatreName,
        normalizedName: s.normalizedTheatreName,
        externalTheatreId: s.externalTheatreId,
        city: s.city,
        district: s.district,
        districtSlug: s.districtSlug,
        formats: [s.format],
        source: 'bookmyshow',
        sourceUpdatedAt: s.sourceUpdatedAt,
        lastUpdatedAt: s.sourceUpdatedAt,
      });
    } else {
      const t = theatresMap.get(tKey)!;
      if (!t.formats.includes(s.format)) t.formats.push(s.format);
    }
  }

  return {
    provider: 'bookmyshow',
    sourceType,
    fetchedAt,
    sourceUpdatedAt: newestSourceUpdated,
    snapshotHash: stableHash(shows),
    movies: [...moviesMap.values()],
    theatres: [...theatresMap.values()],
    shows,
    expiredRemoved,
    rejectedCount: rejectedReasons.length,
    rejectedReasons,
  };
}
