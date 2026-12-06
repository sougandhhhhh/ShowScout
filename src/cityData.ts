import { useEffect, useState } from 'react';

/**
 * Static city data written by `scripts/sync-city-data.ts` (daily via
 * .github/workflows/daily-district-sync.yml) and served from public/data.
 *
 * Every read is lazy and cached. A missing file is not an error: callers get
 * `null` and the UI keeps whatever it already shows.
 */

export type CityShow = {
  date: string;
  time: string;
  format: string | null;
  language: string | null;
  price: number | null;
  bookingUrl: string | null;
};

export type CityTheatre = { id: string | null; name: string; shows: CityShow[] };

export type CityMovie = {
  title: string;
  movieId: string | null;
  languages: string[];
  formats: string[];
  dates: string[];
  theatres: CityTheatre[];
};

export type CityDataFile = {
  city: string;
  name: string;
  district: string;
  state: string;
  lastUpdated: string;
  source: string;
  sourceUrl: string;
  attribution: string;
  priceNote: string;
  stats: { movies: number; theatres: number; shows: number };
  movies: CityMovie[];
};

export type CityIndexEntry = {
  slug: string;
  name: string;
  district: string;
  state: string;
  file: string;
  lastUpdated: string;
  movies: number;
  theatres: number;
  shows: number;
};

export type CityIndexFile = { lastUpdated: string; generatedAt: string; cities: CityIndexEntry[] };

export type CityDataState = {
  data: CityDataFile | null;
  loading: boolean;
  error: string | null;
};

const base = (import.meta.env.BASE_URL ?? '/').replace(/\/$/, '');
const cache = new Map<string, Promise<unknown>>();

function loadJson<T>(path: string): Promise<T | null> {
  if (!cache.has(path)) {
    const request = fetch(`${base}${path}`, { headers: { accept: 'application/json' } })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as T;
      })
      .catch(() => {
        cache.delete(path);
        return null;
      });
    cache.set(path, request);
  }
  return cache.get(path) as Promise<T | null>;
}

/** Every city the daily job has published; null when the index is unavailable. */
export const loadCityIndex = () => loadJson<CityIndexFile>('/data/cities.json');

/** One city's showtime file; null when that city has not been published. */
export const loadCityData = (slug: string) =>
  slug ? loadJson<CityDataFile>(`/data/${encodeURIComponent(slug.toLowerCase())}.json`) : Promise.resolve(null);

/** Drops the in-memory cache so the next read hits the network. */
export function clearCityDataCache() {
  cache.clear();
}

/**
 * React hook around loadCityData. Renders immediately with `data: null`, then
 * fills in; a failed or missing file leaves `data` null instead of throwing.
 */
export function useCityData(slug: string | undefined): CityDataState {
  const [state, setState] = useState<CityDataState>({ data: null, loading: Boolean(slug), error: null });

  useEffect(() => {
    if (!slug) {
      setState({ data: null, loading: false, error: null });
      return;
    }

    let active = true;
    setState({ data: null, loading: true, error: null });

    loadCityData(slug)
      .then((data) => {
        if (!active) return;
        setState({
          data,
          loading: false,
          error: data ? null : `No published showtimes for ${slug} yet`,
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setState({ data: null, loading: false, error: error instanceof Error ? error.message : 'Could not load showtimes' });
      });

    return () => {
      active = false;
    };
  }, [slug]);

  return state;
}
