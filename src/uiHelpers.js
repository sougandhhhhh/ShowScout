export const PALETTE = {
  cyan: 'var(--brand)',
  pink: 'var(--accent)',
  magenta: 'var(--accent-text)',
  plum: 'var(--brand)',
  gray: 'var(--text-subtle)',
};

export function formatShowTime(iso) {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso)).toUpperCase();
  } catch {
    return iso;
  }
}

export const formatTimeHM = formatShowTime;

export function getTodayIstIso() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function normalizeDateIso(value) {
  if (!value) return null;
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

export function isFutureReleaseDate(value) {
  const iso = normalizeDateIso(value);
  return Boolean(iso && iso > getTodayIstIso());
}

/** Formats a YYYY-MM-DD or ISO date string as dd-mm-yy. */
export function formatDateDDMMYY(value) {
  if (!value) return value;
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[3]}-${match[2]}-${match[1].slice(2)}`;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  const parts = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  }).formatToParts(parsed);
  const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}-${get('month')}-${get('year')}`;
}

export function formatDateChipLabel(isoDate) {
  if (!isoDate) return '';
  const parsed = new Date(`${isoDate}T00:00:00+05:30`);
  if (Number.isNaN(parsed.getTime())) return formatDateDDMMYY(isoDate);
  const weekday = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
  }).format(parsed);
  return `${weekday} · ${formatDateDDMMYY(isoDate)}`;
}

export function movieLanguageLabel(movie) {
  const languages = movie?.languages ?? (movie?.language ? [movie.language] : []);
  return languages.length > 1 ? 'Multi Lang' : languages[0] ?? 'Not provided';
}

export function mapStatusToAvailability(status) {
  if (status === 'fast_filling') return 'Filling fast';
  if (status === 'sold_out') return 'Sold out';
  if (status === 'cancelled') return 'Cancelled';
  return null;
}

export function formatSourceLabel(source) {
  if (source === 'bms' || source === 'bookmyshow') return 'BookMyShow';
  if (source === 'district') return 'District by Zomato';
  if (source === 'combined') return 'BookMyShow + District by Zomato';
  if (source === 'scraped') return 'Scraped listing';
  if (source === 'operator' || source === 'operator_csv') return 'Operator Reported';
  if (source === 'openstreetmap' || source === 'curated+openstreetmap') return 'OpenStreetMap';
  return 'Demo';
}

export function hasMapCoords(theatre) {
  const lat = Number(theatre?.lat);
  const lng = Number(theatre?.lng);
  return Boolean(theatre) && Number.isFinite(lat) && lat >= 7 && lat <= 13.5 &&
    Number.isFinite(lng) && lng >= 74 && lng <= 78.5;
}

export function googleMapsUrl(theatre) {
  if (hasMapCoords(theatre)) {
    const coordinates = `${Number(theatre.lat)},${Number(theatre.lng)}`;
    const params = new URLSearchParams({ api: '1', destination: coordinates });
    return `https://www.google.com/maps/dir/?${params.toString()}`;
  }
  const address = [theatre?.address, theatre?.area, theatre?.cityName, theatre?.district]
    .find((value) => value && !/^(address not provided|directory only)$/i.test(value));
  const placeQuery = [theatre?.name, address, 'Kerala', 'India'].filter(Boolean).join(', ');
  const params = new URLSearchParams({ api: '1', query: placeQuery || 'cinema in Kerala, India' });
  if (theatre?.googlePlaceId) params.set('query_place_id', theatre.googlePlaceId);
  return `https://www.google.com/maps/search/?${params.toString()}`;
}

export function mapLiveMovies(list) {
  return list.map((movie, index) => ({
    ...movie,
    language: movieLanguageLabel(movie),
    rating: movie.voteAverage ? Number(movie.voteAverage).toFixed(1) : '—',
    genre: movie.genres?.join(' · ') || movie.genre || 'Now showing',
    accent: [PALETTE.cyan, PALETTE.pink, PALETTE.magenta, PALETTE.plum][index % 4],
    icon: ['◉', '✦', '◇', '✺'][index % 4],
  }));
}
