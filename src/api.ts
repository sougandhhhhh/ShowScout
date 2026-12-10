import type { Movie, Region, Theatre } from '@showscout/shared';

const baseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '/api/v1';

export type CompareResponse = {
  data: {
    movie: Movie;
    region: Region;
    theatres: Array<Theatre & { valueScore: number }>;
    nearestTheatres?: any[];
    crossPlatform?: any;
  };
  meta?: { dataQuality: string; source: string; lastUpdatedAt: string; providers?: any };
};

export type FormatInfo = { key: string; kind?: 'picture' | 'sound'; name: string; verified: boolean; imageUrl?: string; bestFor: string };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const signal = init?.signal ?? (typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(15000) : undefined);
  const response = await fetch(`${baseUrl}${path}`, { ...init, signal, headers: { accept: 'application/json', ...init?.headers } });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const message = (payload as { error?: { message?: string } })?.error?.message ?? `API request failed: ${response.status}`;
    throw new Error(message);
  }
  try {
    return (await response.json()) as T;
  } catch {
    throw new Error('API returned invalid JSON');
  }
}

export const getCompare = (params: Record<string, string | number | undefined>) => {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== '').map(([key, value]) => [key, String(value)]));
  return request<CompareResponse>(`/compare?${query}`);
};
export const getMovies = async () => {
  try {
    return await request<{ data: Movie[]; meta?: { dataQuality: string; source: string; lastUpdatedAt: string } }>('/movies');
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 400));
    return request<{ data: Movie[]; meta?: { dataQuality: string; source: string; lastUpdatedAt: string } }>('/movies');
  }
};
export type MovieDetailResponse = {
  data: Movie;
  details: {
    tmdbId?: number;
    posterUrl?: string | null;
    rating?: number | null;
    ratingSource?: 'imdb' | 'tmdb';
    voteCount?: number | null;
    synopsis?: string;
    genres?: string[];
    runtimeMinutes?: number | null;
    releaseYear?: number | null;
    backdropUrl?: string | null;
    tagline?: string | null;
    director?: string | null;
    cast?: Array<{ name: string; character?: string }>;
    trailerUrl?: string | null;
    rottenTomatoes?: number | string | null;
    metacritic?: number | string | null;
    awards?: string | null;
    imdbId?: string | null;
    tmdbRating?: number | null;
  } | null;
  dates: string[];
  languages?: string[];
  theatres: Theatre[];
};

export const getMovieDetail = (slug: string) => request<MovieDetailResponse>(`/movies/${encodeURIComponent(slug)}`);
export const getCoverage = () => request<{ data: any }>('/coverage');
export const getBmsMonitorStatus = (options: { token?: string; adminSecret?: string } = {}) =>
  request<{ data: any }>('/admin/bms-monitor/status', {
    headers: {
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.adminSecret ? { 'x-admin-secret': options.adminSecret } : {}),
    },
  });
export const syncBmsMonitor = (options: { token?: string; adminSecret?: string } = {}) =>
  request<{ data: any; sync: any }>('/admin/bms-monitor/sync', {
    method: 'POST',
    headers: {
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.adminSecret ? { 'x-admin-secret': options.adminSecret } : {}),
    },
  });
export const importBmsMonitorFeed = (
  body: { format?: 'json' | 'csv'; payload: unknown },
  options: { token?: string; adminSecret?: string } = {},
) =>
  request<{ data: any; imported: any }>('/admin/bms-monitor/import', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.adminSecret ? { 'x-admin-secret': options.adminSecret } : {}),
    },
    body: JSON.stringify(body),
  });
export const getBmsScraperStatus = (options: { token?: string; adminSecret?: string } = {}) =>
  request<{ data: any; fallback?: any }>('/admin/bms-scraper/status', {
    headers: {
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.adminSecret ? { 'x-admin-secret': options.adminSecret } : {}),
    },
  });
export const runBmsScraper = (
  body: { mode?: 'full' | 'movies' | 'showtimes' | 'theatres' | 'retry-failed'; district?: string } = {},
  options: { token?: string; adminSecret?: string } = {},
) =>
  request<{ data: any; result: any }>('/admin/bms-scraper/collect', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.adminSecret ? { 'x-admin-secret': options.adminSecret } : {}),
    },
    body: JSON.stringify(body),
  });
export const getBmsScraperLogs = (options: { token?: string; adminSecret?: string } = {}) =>
  request<{ data: { jobs: any[]; errors: any[] } }>('/admin/bms-scraper/logs', {
    headers: {
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.adminSecret ? { 'x-admin-secret': options.adminSecret } : {}),
    },
  });
export const getDistrictOverview = (slug: string) => request<{ data: any; meta?: { source: string; dataQuality: string; lastUpdatedAt: string } }>(`/districts/${encodeURIComponent(slug)}`);
export const getTheatres = (region = 'Ernakulam') => request<{ data: Theatre[]; nearestTheatres?: any[]; meta?: { dataQuality: string; source: string; lastUpdatedAt: string; emptyReason?: string }; attribution?: string }>(`/theatres?region=${encodeURIComponent(region)}`);
export const getLocationTheatres = (locationId: string, params: Record<string, string | number | boolean | undefined> = {}) =>
  request<{ data: any[]; location: any; pagination: any; meta: any }>(`/locations/${encodeURIComponent(locationId)}/theatres${toQueryString(params)}`);
export const getTheatresNearby = (latitude: number, longitude: number, params: Record<string, string | number | boolean | undefined> = {}) =>
  request<{ data: any[]; meta: any }>(`/locations/theatres/nearby${toQueryString({ lat: latitude, lon: longitude, ...params })}`);
export const getSuggestions = (query: string) => request<{ data: Array<{ type: string; title: string; slug: string }> }>(`/search/suggest?q=${encodeURIComponent(query)}`);
export const getFormats = () => request<{ data: FormatInfo[] }>('/formats');
export const getCities = () => request<{ data: any[]; meta?: { dataQuality: string; source: string; lastUpdatedAt: string } }>('/catalog/cities');
export const getCityMovies = (slug: string) => request<{ data: any[]; meta?: { dataQuality: string; source: string; lastUpdatedAt: string } }>(`/catalog/cities/${encodeURIComponent(slug)}/movies`);
export const getCityMovieTheatres = (slug: string, movieSlug: string, date?: string) => {
  const query = date ? `?date=${encodeURIComponent(date)}` : '';
  return request<{ data: any[]; meta?: { dataQuality: string; source: string; lastUpdatedAt: string; date: string } }>(`/catalog/cities/${encodeURIComponent(slug)}/movies/${encodeURIComponent(movieSlug)}/theatres${query}`);
};
export const getShow = (id: string) => request<{ data: any; meta?: { dataQuality: string; source: string; lastUpdatedAt: string } }>(`/catalog/shows/${encodeURIComponent(id)}`);
export const createAlert = (body: { email: string; showId: string; kind?: 'price_drop' | 'availability' | 'reminder' }) =>
  request<{ data: { id: string }; message: string }>('/alerts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
export const submitClaim = (body: { theatreId: string; operatorName: string; email: string }) =>
  request<{ data: { id: string; status: string }; message: string }>('/operator/claims', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
export const operatorSignup = (body: { email: string; password: string; theatreId: string }) =>
  request<{ data: { id: string; email: string; theatreId: string; claimStatus: string }; message: string }>('/operator/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
export const operatorLogin = (body: { email: string; password: string }) =>
  request<{ data: { token: string; expiresAt: string; operatorId: string; theatreId: string; claimStatus: string } }>('/operator/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
export const getOperatorMe = (token: string) =>
  request<{ data: { id: string; email: string; theatreId: string; claimStatus: string } }>('/operator/me', { headers: { authorization: `Bearer ${token}` } });
export const importOperatorCsv = (token: string, csv: string) =>
  request<{ data: { accepted: number; rejected: number } }>('/portal/import', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ csv }) });

const keralaBaseUrl = baseUrl.endsWith('/api/v1')
  ? `${baseUrl.slice(0, -'/api/v1'.length)}/api/kerala`
  : `${baseUrl}/kerala`;

async function keralaRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const signal = init?.signal ?? (typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(15000) : undefined);
  const response = await fetch(`${keralaBaseUrl}${path}`, { ...init, signal, headers: { accept: 'application/json', ...init?.headers } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = (payload as { error?: { message?: string } })?.error?.message ?? `Kerala API request failed: ${response.status}`;
    throw new Error(message);
  }
  return payload as T;
}

function toQueryString(params: Record<string, string | number | boolean | undefined>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '' && v !== 'all' && v !== 'All') {
      sp.set(k, String(v));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export const getKeralaHealth = () => keralaRequest<any>('/health');
export const getKeralaDistricts = () => keralaRequest<{ data: any[]; meta: any }>('/districts');
export const getKeralaDistrictDetail = (district: string, params: Record<string, string | number | boolean | undefined> = {}) =>
  keralaRequest<{ data: any; pagination: any; facets: any; meta: any }>(`/districts/${encodeURIComponent(district)}${toQueryString(params)}`);
export const getKeralaMovies = (params: Record<string, string | number | boolean | undefined> = {}) =>
  keralaRequest<{ data: any[]; pagination: any; meta: any }>(`/movies${toQueryString(params)}`);
export const getKeralaMovieDetail = (movieId: string | number, params: Record<string, string | number | boolean | undefined> = {}) =>
  keralaRequest<{ data: any; pagination: any; facets: any; meta: any }>(`/movies/${encodeURIComponent(String(movieId))}${toQueryString(params)}`);
export const getKeralaTheatres = (params: Record<string, string | number | boolean | undefined> = {}) =>
  keralaRequest<{ data: any[]; pagination: any; meta: any }>(`/theatres${toQueryString(params)}`);
export async function getAllKeralaTheatres(params: Record<string, string | number | boolean | undefined> = {}) {
  const firstPage = await getKeralaTheatres({ ...params, page: 1, limit: 200 });
  const totalPages = Math.max(1, Number(firstPage.pagination?.totalPages) || 1);
  const remainingPages = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, index) => getKeralaTheatres({ ...params, page: index + 2, limit: 200 })),
  );
  return { ...firstPage, data: [...firstPage.data, ...remainingPages.flatMap((page) => page.data)] };
}
export const getKeralaTheatreDetail = (theatreId: string | number, params: Record<string, string | number | boolean | undefined> = {}) =>
  keralaRequest<{ data: any; pagination: any; facets: any; meta: any }>(`/theatres/${encodeURIComponent(String(theatreId))}${toQueryString(params)}`);
export const getKeralaShowtimes = (params: Record<string, string | number | boolean | undefined> = {}) =>
  keralaRequest<{ data: any[]; pagination: any; facets: any; meta: any }>(`/showtimes${toQueryString(params)}`);
