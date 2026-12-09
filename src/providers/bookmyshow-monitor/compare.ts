import { normalizeMovieTitle, normalizeTheatreName } from './mappers';
import { normalizeFormatLabel } from './showtimeParser';
import type {
  BmsCompareReport,
  BmsCompareSlotMatch,
  BmsConnectionStatus,
  BmsCrossPlatformTheatreComparison,
  NormalizedBmsShow,
} from './types';

export type DistrictComparisonInputTheatre = {
  id: string;
  name: string;
  district?: string;
  districtSlug?: string;
  lastUpdatedAt: string;
  shows: Array<{
    id: string;
    movieId: string;
    startsAt: string;
    format: string;
    formatRaw?: string | null;
    language: string;
    status: string;
    priceFromPaise: number;
    bookingUrl?: string | null;
    lastUpdatedAt: string;
  }>;
};

export type DistrictComparisonInputMovie = {
  id: string;
  title: string;
  slug: string;
};

function hhmmFromIst(startsAt: string): string {
  const match = /T(\d{2}:\d{2})/.exec(startsAt);
  if (match) return match[1];
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(startsAt));
  } catch {
    return '';
  }
}

function dateFromStartsAt(startsAt: string): string {
  return String(startsAt || '').slice(0, 10);
}

/**
 * Aligns District and BookMyShow records across theatres, movies, showtime slots,
 * and price differentials without inventing missing data.
 */
export function buildCrossPlatformComparison(params: {
  districtTheatres: DistrictComparisonInputTheatre[];
  districtMovies: DistrictComparisonInputMovie[];
  bmsShows: NormalizedBmsShow[];
  bmsStatus: BmsConnectionStatus;
  bmsSourceType?: 'monitor_api' | 'authorized_feed' | 'manual_import' | null;
  bmsLastUpdatedAt: string | null;
  bmsSourceUpdatedAt?: string | null;
  districtLastUpdatedAt: string | null;
  movieTitleFilter?: string;
  districtSlugFilter?: string;
}): BmsCompareReport {
  const nowIso = new Date().toISOString();
  const targetMovieNorm = params.movieTitleFilter ? normalizeMovieTitle(params.movieTitleFilter) : '';
  const targetDistrictSlug = params.districtSlugFilter ? params.districtSlugFilter.toLowerCase() : '';

  const districtMovieById = new Map(params.districtMovies.map((m) => [m.id, m]));

  // Collect normalized BMS movies & District movies to find intersection
  const distMovieNorms = new Map<string, DistrictComparisonInputMovie>();
  for (const m of params.districtMovies) {
    distMovieNorms.set(normalizeMovieTitle(m.title), m);
  }

  const bmsMovieNorms = new Map<string, { title: string; eventCode: string }>();
  for (const s of params.bmsShows) {
    if (!bmsMovieNorms.has(s.normalizedMovieTitle)) {
      bmsMovieNorms.set(s.normalizedMovieTitle, { title: s.movieTitle, eventCode: s.externalMovieId });
    }
  }

  const commonMovies: BmsCompareReport['commonMovies'] = [];
  for (const [norm, dm] of distMovieNorms) {
    const bm = bmsMovieNorms.get(norm);
    if (bm) {
      commonMovies.push({
        title: dm.title,
        districtMovieId: dm.id,
        bmsEventCode: bm.eventCode,
      });
    }
  }

  type Bucket = {
    canonicalName: string;
    normalizedName: string;
    district: string;
    districtSlug: string;
    districtTheatreId: string | null;
    districtTheatreName: string | null;
    bmsTheatreId: string | null;
    bmsTheatreName: string | null;
    slots: Map<string, BmsCompareSlotMatch>;
  };

  const buckets = new Map<string, Bucket>();

  for (const dt of params.districtTheatres) {
    const dSlug = (dt.districtSlug || 'ernakulam').toLowerCase();
    if (targetDistrictSlug && dSlug !== targetDistrictSlug) continue;
    const normT = normalizeTheatreName(dt.name);
    const key = `${dSlug}::${normT}`;
    if (!buckets.has(key)) {
      buckets.set(key, {
        canonicalName: dt.name,
        normalizedName: normT,
        district: dt.district || dSlug,
        districtSlug: dSlug,
        districtTheatreId: dt.id,
        districtTheatreName: dt.name,
        bmsTheatreId: null,
        bmsTheatreName: null,
        slots: new Map(),
      });
    }
    const bucket = buckets.get(key)!;
    for (const s of dt.shows) {
      const dm = districtMovieById.get(s.movieId);
      if (targetMovieNorm && dm && normalizeMovieTitle(dm.title) !== targetMovieNorm) continue;
      const showDate = dateFromStartsAt(s.startsAt);
      const showTime = hhmmFromIst(s.startsAt);
      const fmt = normalizeFormatLabel(s.formatRaw || s.format).format;
      const slotKey = `${showDate}|${showTime}|${fmt.toLowerCase()}|${s.language.toLowerCase()}`;
      bucket.slots.set(slotKey, {
        showDate,
        showTime,
        format: fmt,
        language: s.language,
        availabilityMode: 'district_only',
        districtShow: {
          id: s.id,
          startsAt: s.startsAt,
          priceFromPaise: s.priceFromPaise,
          status: s.status,
          bookingUrl: s.bookingUrl ?? null,
          lastUpdatedAt: s.lastUpdatedAt,
        },
        bmsShow: null,
        priceDiffPaise: null,
        cheaperProvider: null,
      });
    }
  }

  for (const bs of params.bmsShows) {
    if (targetDistrictSlug && bs.districtSlug !== targetDistrictSlug) continue;
    if (targetMovieNorm && bs.normalizedMovieTitle !== targetMovieNorm) continue;
    const key = `${bs.districtSlug}::${bs.normalizedTheatreName}`;
    if (!buckets.has(key)) {
      buckets.set(key, {
        canonicalName: bs.theatreName,
        normalizedName: bs.normalizedTheatreName,
        district: bs.district,
        districtSlug: bs.districtSlug,
        districtTheatreId: null,
        districtTheatreName: null,
        bmsTheatreId: bs.externalTheatreId,
        bmsTheatreName: bs.theatreName,
        slots: new Map(),
      });
    }
    const bucket = buckets.get(key)!;
    bucket.bmsTheatreId = bs.externalTheatreId;
    bucket.bmsTheatreName = bs.theatreName;

    const slotKey = `${bs.showDate}|${bs.showTime}|${bs.format.toLowerCase()}|${bs.language.toLowerCase()}`;
    const existing = bucket.slots.get(slotKey);
    const bmsEntry: BmsCompareSlotMatch['bmsShow'] = {
      id: bs.id,
      startsAt: bs.startsAt,
      priceFromPaise: bs.priceFromPaise,
      status: bs.availability.status,
      availabilityLabel: bs.availability.label,
      bookingUrl: bs.bookingUrl,
      sourceUpdatedAt: bs.sourceUpdatedAt,
      fetchedAt: bs.fetchedAt,
    };

    if (existing && existing.districtShow) {
      const distPrice = existing.districtShow.priceFromPaise;
      const bmsPrice = bs.priceFromPaise;
      let priceDiffPaise: number | null = null;
      let cheaperProvider: BmsCompareSlotMatch['cheaperProvider'] = null;
      if (distPrice > 0 && bmsPrice > 0) {
        priceDiffPaise = bmsPrice - distPrice; // >0 means District is cheaper
        cheaperProvider = priceDiffPaise > 0 ? 'district' : priceDiffPaise < 0 ? 'bookmyshow' : 'same';
      }
      existing.availabilityMode = 'both';
      existing.bmsShow = bmsEntry;
      existing.priceDiffPaise = priceDiffPaise;
      existing.cheaperProvider = cheaperProvider;
    } else {
      bucket.slots.set(slotKey, {
        showDate: bs.showDate,
        showTime: bs.showTime,
        format: bs.format,
        language: bs.language,
        availabilityMode: 'bookmyshow_only',
        districtShow: null,
        bmsShow: bmsEntry,
        priceDiffPaise: null,
        cheaperProvider: null,
      });
    }
  }

  const theatres: BmsCrossPlatformTheatreComparison[] = [];
  let commonTheatresCount = 0;
  let districtOnlyTheatresCount = 0;
  let bmsOnlyTheatresCount = 0;
  let bothSlotsCount = 0;
  let districtOnlySlotsCount = 0;
  let bmsOnlySlotsCount = 0;

  for (const b of buckets.values()) {
    const slots = [...b.slots.values()].sort((a, c) =>
      `${a.showDate}${a.showTime}`.localeCompare(`${c.showDate}${c.showTime}`),
    );
    if (!slots.length) continue;

    const presence: BmsCrossPlatformTheatreComparison['presence'] =
      b.districtTheatreId && b.bmsTheatreId
        ? 'common'
        : b.districtTheatreId
          ? 'district_only'
          : 'bookmyshow_only';

    if (presence === 'common') commonTheatresCount += 1;
    else if (presence === 'district_only') districtOnlyTheatresCount += 1;
    else bmsOnlyTheatresCount += 1;

    for (const sl of slots) {
      if (sl.availabilityMode === 'both') bothSlotsCount += 1;
      else if (sl.availabilityMode === 'district_only') districtOnlySlotsCount += 1;
      else bmsOnlySlotsCount += 1;
    }

    theatres.push({
      canonicalName: b.canonicalName,
      normalizedName: b.normalizedName,
      district: b.district,
      districtSlug: b.districtSlug,
      presence,
      districtTheatreId: b.districtTheatreId,
      districtTheatreName: b.districtTheatreName,
      bmsTheatreId: b.bmsTheatreId,
      bmsTheatreName: b.bmsTheatreName,
      slots,
    });
  }

  theatres.sort((a, b) => {
    const rank = (p: BmsCrossPlatformTheatreComparison['presence']) => (p === 'common' ? 0 : p === 'district_only' ? 1 : 2);
    return rank(a.presence) - rank(b.presence) || a.canonicalName.localeCompare(b.canonicalName);
  });

  return {
    generatedAt: nowIso,
    providers: {
      district: {
        active: params.districtTheatres.length > 0,
        source: 'District by Zomato',
        lastUpdatedAt: params.districtLastUpdatedAt,
      },
      bookmyshow: {
        active: params.bmsShows.length > 0,
        status: params.bmsStatus,
        source: 'BookMyShow (via BMS Monitor)',
        sourceType: params.bmsSourceType ?? null,
        lastUpdatedAt: params.bmsLastUpdatedAt,
        sourceUpdatedAt: params.bmsSourceUpdatedAt ?? params.bmsLastUpdatedAt,
      },
    },
    summary: {
      commonTheatresCount,
      districtOnlyTheatresCount,
      bmsOnlyTheatresCount,
      commonMoviesCount: commonMovies.length,
      bothSlotsCount,
      districtOnlySlotsCount,
      bmsOnlySlotsCount,
    },
    commonMovies,
    theatres,
  };
}
