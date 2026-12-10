export const SHOWTIME_PERIODS = [
  { value: 'morning', label: 'Morning (6 AM–12 PM)' },
  { value: 'afternoon', label: 'Afternoon (12–5 PM)' },
  { value: 'evening', label: 'Evening (5–9 PM)' },
  { value: 'night', label: 'Night (9 PM–6 AM)' },
];

export function showtimePeriod(time) {
  const match = /^(\d{2}):(\d{2})/.exec(String(time ?? ''));
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  const hour = Number(match[1]);
  if (hour >= 6 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

export function validIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function normalizeTitle(value) {
  const normalized = String(value ?? '')
    .toLowerCase()
    .replace(/\(\s*\d{4}\s*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return normalized === 'dune part one' ? 'dune' : normalized;
}

function normalizeLocation(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function findKeralaMovieRecord(records, movie) {
  const identifier = String(movie?.slug ?? movie?.id ?? '');
  const byIdentifier = records.find(
    (record) => record.slug === identifier || String(record.id) === identifier,
  );
  if (byIdentifier) return byIdentifier;

  const title = normalizeTitle(movie?.title);
  if (!title) return null;

  const language = normalizeLocation(movie?.language);
  const matches = records.filter((record) => normalizeTitle(record.title) === title);
  return matches.find((record) => language && normalizeLocation(record.language) === language)
    ?? matches[0]
    ?? null;
}

export function findKeralaMovieRecords(records, movie) {
  const identifier = String(movie?.slug ?? movie?.id ?? '');
  const byIdentifier = records.find(
    (record) => record.slug === identifier || String(record.id) === identifier,
  );
  const title = normalizeTitle(movie?.title ?? byIdentifier?.title);
  if (!title) return byIdentifier ? [byIdentifier] : [];
  return records.filter((record) => normalizeTitle(record.title) === title);
}

export function mapKeralaMovieRecord(movie) {
  const languages = movie.languages?.length ? movie.languages : [movie.language].filter(Boolean);
  return {
    ...movie,
    id: String(movie.id),
    language: languages.length > 1 ? 'Multi Lang' : languages[0] ?? 'Not provided',
    languages,
    status: Number(movie.activeShowtimesCount) > 0 ? 'now_showing' : 'upcoming',
    voteAverage: movie.ratingScore ?? null,
    rating: movie.ratingScore == null ? '—' : Number(movie.ratingScore).toFixed(1),
    genre: movie.genres?.join(' · ') || 'Now showing',
    source: 'kerala-live',
    dataQuality: 'live',
  };
}

export function mapKeralaTheatreRecord(theatre) {
  const bmsCount = Number(theatre.bmsShowtimesCount) || 0;
  const districtCount = Number(theatre.districtShowtimesCount) || 0;
  const source = bmsCount > 0 && districtCount > 0
    ? 'combined'
    : bmsCount > 0
      ? 'bms'
      : districtCount > 0
        ? 'district'
        : 'scraped';
  return {
    ...theatre,
    id: String(theatre.id),
    district: theatre.districtName,
    source,
    sourceUrl: theatre.detailUrl ?? null,
    lastUpdatedAt: theatre.lastSeen ?? null,
    formats: theatre.formats ?? [],
    soundSystems: [],
    shows: [],
  };
}

function movieCatalogKey(movie) {
  return normalizeTitle(movie.title);
}

function movieLanguages(movie) {
  const values = movie.languages?.length ? movie.languages : [movie.language];
  return [...new Set(values.filter((language) => language && language !== 'Multi Lang' && language !== 'Not provided'))];
}

function preferredMovieTitle(left, right) {
  const leftTitle = String(left.title ?? '');
  const rightTitle = String(right.title ?? '');
  const titleLength = (title) => title
    .replace(/\(\s*\d{4}\s*\)/g, ' ')
    .replace(/[^a-z0-9]+/gi, '')
    .length;
  return titleLength(leftTitle) <= titleLength(rightTitle) ? leftTitle : rightTitle;
}

function sourcePlatforms(source) {
  const value = String(source ?? '').toLowerCase();
  const platforms = new Set();
  if (value.includes('bms') || value.includes('bookmyshow') || value === 'combined') platforms.add('bms');
  if (value.includes('district') || value === 'combined') platforms.add('district');
  return platforms;
}

function combinedSource(sources, fallback) {
  const platforms = new Set([...sourcePlatforms(sources[0]), ...sourcePlatforms(sources[1])]);
  if (platforms.size > 1) return 'combined';
  return [...platforms][0] ?? fallback ?? 'scraped';
}

function theatreCatalogKey(theatre) {
  return `${normalizeLocation(theatre.district ?? theatre.districtName)}|${normalizeLocation(theatre.name)}`;
}

export function mergeMovieCatalogs(legacyMovies, keralaMovies) {
  const merged = [];
  const indexes = new Map();
  const keralaKeys = new Set();
  for (const movie of legacyMovies) {
    const key = movieCatalogKey(movie);
    if (!key) continue;
    const existingIndex = indexes.get(key);
    if (existingIndex === undefined) {
      indexes.set(key, merged.length);
      merged.push({ ...movie });
      continue;
    }

    const existing = merged[existingIndex];
    const languages = [...new Set([...movieLanguages(existing), ...movieLanguages(movie)])].sort();
    merged[existingIndex] = {
      ...existing,
      ...movie,
      title: preferredMovieTitle(existing, movie),
      id: existing.id ?? movie.id,
      slug: existing.slug ?? movie.slug,
      posterUrl: existing.posterUrl || movie.posterUrl,
      languages,
      language: languages.length > 1 ? 'Multi Lang' : languages[0] ?? existing.language,
    };
  }

  for (const record of keralaMovies) {
    const movie = mapKeralaMovieRecord(record);
    const key = movieCatalogKey(movie);
    if (!key) continue;
    const index = indexes.get(key);
    if (index === undefined) {
      indexes.set(key, merged.length);
      merged.push({ ...movie, relatedKeralaMovieIds: [movie.id] });
      keralaKeys.add(key);
      continue;
    }

    const existing = merged[index];
    const languages = [...new Set([...movieLanguages(existing), ...movieLanguages(movie)])].sort();
    const isAdditionalKeralaRecord = keralaKeys.has(key);
    merged[index] = {
      ...movie,
      ...existing,
      title: preferredMovieTitle(existing, movie),
      id: existing.id ?? movie.id,
      slug: existing.slug ?? movie.slug,
      relatedKeralaMovieIds: [...new Set([...(existing.relatedKeralaMovieIds ?? []), movie.id])],
      posterUrl: movie.posterUrl || existing.posterUrl,
      bannerUrl: movie.bannerUrl || existing.bannerUrl,
      genres: [...new Set([...(existing.genres ?? []), ...(movie.genres ?? [])])],
      languages,
      language: languages.length > 1 ? 'Multi Lang' : languages[0] ?? existing.language,
      voteAverage: movie.voteAverage ?? existing.voteAverage,
      rating: movie.voteAverage == null ? existing.rating ?? movie.rating : movie.rating,
      activeShowtimesCount: isAdditionalKeralaRecord
        ? (Number(existing.activeShowtimesCount) || 0) + (Number(movie.activeShowtimesCount) || 0)
        : movie.activeShowtimesCount,
      bmsShowtimesCount: isAdditionalKeralaRecord
        ? (Number(existing.bmsShowtimesCount) || 0) + (Number(movie.bmsShowtimesCount) || 0)
        : movie.bmsShowtimesCount,
      districtShowtimesCount: isAdditionalKeralaRecord
        ? (Number(existing.districtShowtimesCount) || 0) + (Number(movie.districtShowtimesCount) || 0)
        : movie.districtShowtimesCount,
      status: Number(movie.activeShowtimesCount) > 0 ? 'now_showing' : existing.status ?? movie.status,
      source: existing.source === 'demo' ? movie.source : 'combined',
    };
    keralaKeys.add(key);
  }

  return merged;
}

export function mergeTheatreCatalogs(legacyTheatres, keralaTheatres) {
  const merged = legacyTheatres.map((theatre) => ({ ...theatre }));
  const indexes = new Map(merged.map((theatre, index) => [theatreCatalogKey(theatre), index]));

  for (const record of keralaTheatres) {
    const theatre = mapKeralaTheatreRecord(record);
    const key = theatreCatalogKey(theatre);
    const index = indexes.get(key);
    if (index === undefined) {
      indexes.set(key, merged.length);
      merged.push(theatre);
      continue;
    }

    const existing = merged[index];
    merged[index] = {
      ...existing,
      ...theatre,
      id: theatre.id ?? existing.id,
      slug: theatre.slug ?? existing.slug,
      address: theatre.address ?? existing.address,
      lat: theatre.lat ?? existing.lat,
      lng: theatre.lng ?? existing.lng,
      sourceUrl: theatre.sourceUrl ?? existing.sourceUrl,
      lastUpdatedAt: theatre.lastUpdatedAt ?? existing.lastUpdatedAt,
      formats: [...new Set([...(existing.formats ?? []), ...(theatre.formats ?? [])])],
      soundSystems: [...new Set([...(existing.soundSystems ?? []), ...(theatre.soundSystems ?? [])])],
      shows: existing.shows ?? theatre.shows,
      source: combinedSource([existing.source, theatre.source], theatre.source),
    };
  }

  return merged;
}

export function showSpecificBookingUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const isBookMyShow = url.hostname.toLowerCase() === 'in.bookmyshow.com';
    if (isBookMyShow && (/^\/buytickets\/showtimes-[^/]+\/movie-[^/]+-ET\d+-MT(?:\/\d{8})?\/?$/i.test(url.pathname)
      || /^\/movies\/[^/]+\/buytickets\/ET\d+\/?$/i.test(url.pathname))) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function mapKeralaShowtimesToTheatres(showtimes, existingTheatres = []) {
  const dates = [...new Set(showtimes.map((show) => show.showDate).filter(Boolean))].sort();
  const existingByLocation = new Map(
    existingTheatres.map((theatre) => [
      `${normalizeLocation(theatre.district)}|${normalizeLocation(theatre.name)}`,
      theatre,
    ]),
  );
  const grouped = new Map();

  for (const show of showtimes) {
    const key = String(show.theatreId);
    let theatre = grouped.get(key);
    if (!theatre) {
      const existing = existingByLocation.get(
        `${normalizeLocation(show.districtName)}|${normalizeLocation(show.theatreName)}`,
      );
      theatre = {
        ...(existing ?? {}),
        id: existing?.id ?? key,
        name: show.theatreName,
        slug: show.theatreSlug ?? existing?.slug ?? key,
        address: show.theatreAddress ?? existing?.address ?? null,
        district: show.districtName,
        districtSlug: show.districtSlug,
        formats: new Set(),
        soundSystems: new Set(),
        shows: [],
        platforms: new Set(),
        lastUpdatedAt: existing?.lastUpdatedAt ?? null,
      };
      grouped.set(key, theatre);
    }

    theatre.platforms.add(show.platform);
    if (show.format) theatre.formats.add(show.format);
    if (show.soundFormat) theatre.soundSystems.add(show.soundFormat);
    if (show.lastUpdatedAt && (!theatre.lastUpdatedAt || show.lastUpdatedAt > theatre.lastUpdatedAt)) {
      theatre.lastUpdatedAt = show.lastUpdatedAt;
    }

    const time = String(show.showTime ?? '').slice(0, 5);
    theatre.shows.push({
      id: `${show.platform}-${show.id}`,
      movieId: show.movieId,
      theatreId: show.theatreId,
      startsAt: `${show.showDate}T${time}:00+05:30`,
      date: show.showDate,
      time,
      format: show.formatRaw || show.format,
      formatRaw: show.formatRaw || show.format,
      screen: show.screen,
      language: show.language,
      status: show.status ?? null,
      listingStatus: show.listingStatus ?? null,
      priceFromPaise: show.price == null ? null : Math.round(show.price * 100),
      lowestPrice: show.price,
      currency: show.currency || 'INR',
      availableSeats: null,
      bookingUrl: showSpecificBookingUrl(show.bookingUrl),
      source: show.platform,
      fetchedAt: show.lastUpdatedAt,
      lastUpdatedAt: show.lastUpdatedAt,
      dataQuality: 'live',
    });
  }

  const theatres = [...grouped.values()]
    .map(({ formats, soundSystems, platforms, shows, ...theatre }) => ({
      ...theatre,
      formats: [...formats].sort(),
      soundSystems: [...soundSystems].sort(),
      source: platforms.size > 1 ? 'combined' : [...platforms][0],
      shows: shows.sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { dates, theatres };
}
