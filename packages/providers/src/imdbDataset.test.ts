import { describe, expect, it, vi } from 'vitest';
import type { Movie } from '../../shared/src/index';
import { enrichMoviesWithImdbDataset, resolveImdbDatasetConfig } from './imdbDataset';

const CONFIG = { baseUrl: 'http://127.0.0.1:8810', token: 's3cret' };

function movie(overrides: Partial<Movie> = {}): Movie {
  return {
    id: 'dist-mov-imdb-1',
    title: 'Ramayana',
    slug: 'ramayana',
    synopsis: '',
    languages: ['Malayalam'],
    genres: [],
    status: 'now_showing',
    dataQuality: 'live',
    source: 'district',
    lastUpdatedAt: '2026-12-05T00:00:00.000Z',
    ...overrides,
  };
}

function searchResponse(items: unknown[]) {
  return new Response(JSON.stringify({ query: 'x', items }), { status: 200 });
}

describe('enrichMoviesWithImdbDataset', () => {
  it('applies the IMDb rating of an exact title match and sends the bearer token', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      searchResponse([
        {
          id: 'tt1234567',
          type: 'movie',
          title: 'Ramayana',
          original_title: 'Ramayana',
          year: 2026,
          runtime_minutes: 168,
          genres: ['Action', 'Adventure'],
          rating: { value: 7.9, votes: 4120 },
        },
      ]),
    );

    const [enriched] = await enrichMoviesWithImdbDataset([movie()], fetcher, CONFIG);

    expect(enriched.voteAverage).toBe(7.9);
    expect(enriched.voteCount).toBe(4120);
    expect(enriched.runtimeMinutes).toBe(168);
    expect(enriched.genres).toEqual(['Action', 'Adventure']);
    const [url, init] = fetcher.mock.calls[0];
    expect(String(url)).toMatch(/^http:\/\/127\.0\.0\.1:8810\/api\/v1\/titles\/search\?q=.+&type=movie&limit=10$/);
    expect((init?.headers as Record<string, string>).authorization).toBe('Bearer s3cret');
  });

  it('never borrows another film’s rating when the titles differ', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      searchResponse([
        { id: 'tt7654321', title: 'Ramayana: The Legend of Prince Rama', year: 1992, rating: { value: 8.6, votes: 900 } },
      ]),
    );

    const [enriched] = await enrichMoviesWithImdbDataset([movie({ title: 'Ramayanam' })], fetcher, CONFIG);

    expect(enriched.voteAverage).toBeUndefined();
    expect(enriched.voteCount).toBeUndefined();
  });

  it('prefers the release-year match over an older film with the same title', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      searchResponse([
        { id: 'tt0000001', title: 'Ramayana', year: 1976, rating: { value: 6.1, votes: 120 } },
        { id: 'tt0000002', title: 'Ramayana', year: 2026, rating: { value: 8.4, votes: 5400 } },
      ]),
    );

    const [enriched] = await enrichMoviesWithImdbDataset(
      [movie({ releaseDate: '2026-04-10' })],
      fetcher,
      CONFIG,
    );

    expect(enriched.voteAverage).toBe(8.4);
  });

  it('does nothing when the dataset service is not configured', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const movies = [movie()];

    const result = await enrichMoviesWithImdbDataset(movies, fetcher, null);

    expect(result).toBe(movies);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('resolveImdbDatasetConfig', () => {
  it('reads the URL and token from bindings and trims a Bearer prefix', () => {
    expect(resolveImdbDatasetConfig({ IMDB_MCP_URL: 'https://imdb.example.com/', IMDB_MCP_TOKEN: 'Bearer abc' })).toEqual({
      baseUrl: 'https://imdb.example.com',
      token: 'abc',
    });
  });

  it('returns null without a URL', () => {
    expect(resolveImdbDatasetConfig({})).toBeNull();
  });
});
