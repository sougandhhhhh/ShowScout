import { describe, expect, it, vi } from 'vitest';
import type { Movie } from '../../shared/src/index';
import { enrichMoviesWithTmdb, fetchTmdbTrailerUrl } from './tmdbPosters';

function movie(overrides: Partial<Movie> = {}): Movie {
  return {
    id: 'dist-mov-1',
    title: 'Mayan: Beyond the Shadows',
    slug: 'mayan-beyond-the-shadows',
    synopsis: '',
    languages: ['Malayalam'],
    genres: [],
    status: 'now_showing',
    dataQuality: 'live',
    source: 'district',
    lastUpdatedAt: '2026-12-02T00:00:00.000Z',
    ...overrides,
  };
}

function fakeTmdb(searchResults: Array<Record<string, unknown>>) {
  return vi.fn(async (input: URL | string) => {
    const url = String(input);
    const body = url.includes('/search/movie')
      ? { results: searchResults }
      : { overview: 'A mystery in the hills.', genres: [{ name: 'Mystery' }], runtime: 132, release_date: '2026-11-20', vote_average: 7.9, vote_count: 412 };
    return { ok: true, json: async () => body } as unknown as Response;
  }) as unknown as typeof fetch;
}

describe('enrichMoviesWithTmdb', () => {
  it('adds the poster and metadata for an exact title match', async () => {
    const fetcher = fakeTmdb([
      { id: 99, title: 'Mayan: Beyond the Shadows', original_title: 'Mayan', poster_path: '/poster.jpg', popularity: 12 },
    ]);
    const [enriched] = await enrichMoviesWithTmdb([movie()], 'test-key', fetcher);
    expect(enriched.posterUrl).toBe('https://image.tmdb.org/t/p/w500/poster.jpg');
    expect(enriched.synopsis).toBe('A mystery in the hills.');
    expect(enriched.genres).toEqual(['Mystery']);
    expect(enriched.runtimeMinutes).toBe(132);
    expect(enriched.voteAverage).toBe(7.9);
  });

  it('keeps an IMDb rating resolved before the TMDB pass', async () => {
    const fetcher = fakeTmdb([
      { id: 99, title: 'Mayan: Beyond the Shadows', original_title: 'Mayan', poster_path: '/poster.jpg', popularity: 12 },
    ]);
    const [enriched] = await enrichMoviesWithTmdb([movie({ voteAverage: 7.5, voteCount: 3 })], 'test-key', fetcher);
    expect(enriched.voteAverage).toBe(7.5);
    expect(enriched.voteCount).toBe(3);
    expect(enriched.posterUrl).toBe('https://image.tmdb.org/t/p/w500/poster.jpg');
  });

  it('leaves the movie untouched when TMDB has only a different title', async () => {
    const fetcher = fakeTmdb([
      { id: 7, title: 'Something Else Entirely', original_title: 'Something Else Entirely', poster_path: '/wrong.jpg', popularity: 90 },
    ]);
    const [enriched] = await enrichMoviesWithTmdb([movie({ title: 'Unknown Film XYZ', id: 'dist-mov-unknown' })], 'test-key', fetcher);
    expect(enriched.posterUrl).toBeUndefined();
    expect(enriched.synopsis).toBe('');
  });

  it('skips TMDB entirely without a key', async () => {
    const fetcher = vi.fn();
    const [enriched] = await enrichMoviesWithTmdb([movie({ id: 'dist-mov-nokey' })], '', fetcher as unknown as typeof fetch);
    expect(fetcher).not.toHaveBeenCalled();
    expect(enriched.posterUrl).toBeUndefined();
  });

  it('prefers recent Indian release over older movie with same title (Ramayana)', async () => {
    const fetcher = fakeTmdb([
      { id: 1976, title: 'Ramayana', original_title: 'Ramayana', poster_path: '/old-1976.jpg', popularity: 80, release_date: '1976-06-06', original_language: 'hi' },
      { id: 2026, title: 'Ramayana', original_title: 'Ramayana', poster_path: '/new-2026.jpg', popularity: 25, release_date: '2026-11-05', original_language: 'hi' },
    ]);
    const [enriched] = await enrichMoviesWithTmdb([movie({ id: 'dist-mov-ramayana', title: 'Ramayana' })], 'test-key', fetcher);
    expect(enriched.posterUrl).toBe('https://image.tmdb.org/t/p/w500/new-2026.jpg');
  });

  it('resolves AOT via Aakasamlo Oka Tara alias', async () => {
    const fetcher = vi.fn(async (input: URL | string) => {
      const url = String(input);
      const body = url.includes('Aakasamlo')
        ? { results: [{ id: 501, title: 'Aakasamlo Oka Tara', original_title: 'Aakasamlo Oka Tara', poster_path: '/aot.jpg', popularity: 30, release_date: '2026-11-20', original_language: 'te' }] }
        : url.includes('/search/movie')
          ? { results: [] }
          : { overview: 'Sci-fi drama.', genres: [{ name: 'Drama' }], runtime: 135, release_date: '2026-11-20', vote_average: 7.4, vote_count: 50 };
      return { ok: true, json: async () => body } as unknown as Response;
    }) as unknown as typeof fetch;
    const [enriched] = await enrichMoviesWithTmdb([movie({ id: 'dist-mov-aot-alias', title: 'AOT' })], 'test-key', fetcher);
    expect(enriched.posterUrl).toBe('https://image.tmdb.org/t/p/w500/aot.jpg');
  });

  it('uses the curated IMDb identity to find a TMDB poster when the display title differs', async () => {
    const fetcher = vi.fn(async (input: URL | string) => {
      const url = String(input);
      const body = url.includes('/find/')
        ? { movie_results: [{ id: 700, title: 'Chitukurinji (Tamil)', poster_path: '/chitukurinji.jpg', release_date: '2026-12-01' }] }
        : { overview: '', genres: [], runtime: null, release_date: '2026-12-01', vote_average: 0, vote_count: 0 };
      return { ok: true, json: async () => body } as unknown as Response;
    }) as unknown as typeof fetch;

    const [enriched] = await enrichMoviesWithTmdb(
      [movie({ id: 'dist-mov-chitukurinji', title: 'Chitukurinji' })],
      'test-key',
      fetcher,
    );

    expect(enriched.posterUrl).toBe('https://image.tmdb.org/t/p/w500/chitukurinji.jpg');
    expect(String(vi.mocked(fetcher).mock.calls[0][0])).toContain('/find/tt43580360?external_source=imdb_id');
  });

  it('matches a TMDB title when the catalog adds a parenthesized release year', async () => {
    const fetcher = vi.fn(async (input: URL | string) => {
      const url = new URL(String(input));
      const query = url.searchParams.get('query');
      const body = url.pathname.endsWith('/search/movie')
        ? {
            results: query === 'Avengers: Doomsday'
              ? [{ id: 1000, title: 'Avengers: Doomsday', original_title: 'Avengers: Doomsday', poster_path: '/doomsday.jpg', release_date: '2026-12-18' }]
              : [],
          }
        : { overview: '', genres: [], runtime: null, release_date: '2026-12-18', vote_average: 0, vote_count: 0 };
      return { ok: true, json: async () => body } as unknown as Response;
    }) as unknown as typeof fetch;

    const [enriched] = await enrichMoviesWithTmdb(
      [movie({ id: 'dist-mov-avengers-doomsday', title: 'Avengers: Doomsday (2026)' })],
      'test-key',
      fetcher,
    );

    expect(enriched.posterUrl).toBe('https://image.tmdb.org/t/p/w500/doomsday.jpg');
  });
});

describe('fetchTmdbTrailerUrl', () => {
  it('returns the direct URL for an official YouTube trailer', async () => {
    const fetcher = vi.fn(async (input: URL | string) => {
      const url = new URL(String(input));
      const body = url.pathname.endsWith('/search/movie')
        ? { results: [{ id: 881204, title: 'Official Trailer Test Film', original_title: 'Official Trailer Test Film', poster_path: '/test.jpg', release_date: '2026-11-20' }] }
        : {
            overview: '',
            genres: [],
            videos: { results: [
              { key: 'fan-upload', site: 'YouTube', type: 'Trailer', official: false },
              { key: 'official-trailer', site: 'YouTube', type: 'Trailer', official: true },
              { key: 'official-teaser', site: 'YouTube', type: 'Teaser', official: true },
            ] },
          };
      return { ok: true, json: async () => body } as unknown as Response;
    }) as unknown as typeof fetch;

    await expect(fetchTmdbTrailerUrl('Official Trailer Test Film', 'trailer-test-key', fetcher))
      .resolves.toBe('https://www.youtube.com/watch?v=official-trailer');
    expect(String(vi.mocked(fetcher).mock.calls.at(-1)?.[0])).toContain('append_to_response=videos');
  });

  it('does not return unofficial videos or non-trailers', async () => {
    const fetcher = vi.fn(async (input: URL | string) => {
      const url = new URL(String(input));
      const body = url.pathname.endsWith('/search/movie')
        ? { results: [{ id: 881205, title: 'No Official Trailer Test Film', original_title: 'No Official Trailer Test Film', poster_path: '/test.jpg', release_date: '2026-11-20' }] }
        : { videos: { results: [{ key: 'fan-upload', site: 'YouTube', type: 'Trailer', official: false }] } };
      return { ok: true, json: async () => body } as unknown as Response;
    }) as unknown as typeof fetch;

    await expect(fetchTmdbTrailerUrl('No Official Trailer Test Film', 'trailer-test-key', fetcher)).resolves.toBeNull();
  });
});
