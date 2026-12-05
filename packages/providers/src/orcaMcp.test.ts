import { describe, expect, it, vi } from 'vitest';
import type { Movie } from '../../shared/src/index';
import { enrichMoviesWithOrca } from './orcaMcp';

function movie(overrides: Partial<Movie> = {}): Movie {
  return {
    id: 'dist-mov-orca-1',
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

function sseResponse(payload: unknown) {
  const rpc = {
    jsonrpc: '2.0',
    id: 1,
    result: { content: [{ type: 'text', text: JSON.stringify(payload) }] },
  };
  return new Response(`event: message\ndata: ${JSON.stringify(rpc)}\n\n`, { status: 200 });
}

describe('enrichMoviesWithOrca', () => {
  it('enriches poster and prefers IMDb rating from Orca MCP SSE responses', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      // Answer the pinned-id mirror lookup with its live score.
      if (String(input).includes('/meta/movie/tt27988879')) {
        return new Response(JSON.stringify({ meta: { id: 'tt27988879', name: 'Ramayana', releaseInfo: '2026', imdbRating: '8.2' } }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.params?.name === 'movies_search') {
        return sseResponse({
          items: [
            { id: 1252019, title: 'Ramayana', year: 1976, rating: 0, poster: 'https://image.tmdb.org/t/p/w500/old.jpg' },
            { id: 656908, title: 'Ramayana: Rise of a Legend', year: 2026, rating: 7.4, votes: 81, poster: 'https://image.tmdb.org/t/p/w500/ramayana2026.jpg' },
          ],
        });
      }
      return sseResponse({
        id: 656908,
        title: 'Ramayana: Rise of a Legend',
        year: 2026,
        overview: 'Epic saga.',
        genres: ['Action', 'Adventure'],
        rating: 7.4,
        imdb_rating: 8.2,
        imdb_votes: 1200,
        poster: 'https://image.tmdb.org/t/p/w500/ramayana2026.jpg',
        runtime_min: 175,
      });
    });

    const [enriched] = await enrichMoviesWithOrca([movie()], fetcher);
    expect(enriched.posterUrl).toBe('https://image.tmdb.org/t/p/w500/ramayana2026.jpg');
    expect(enriched.voteAverage).toBe(8.2);
    expect(enriched.voteCount).toBe(1200);
    expect(enriched.genres).toEqual(['Action', 'Adventure']);
    expect(enriched.runtimeMinutes).toBe(175);
  });

  it('fills rating via Orca MCP even when posterUrl already exists', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      if (!String(input).includes('/mcp')) return new Response('{}', { status: 404 });
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.params?.name === 'movies_search') {
        return sseResponse({
          items: [{ id: 1322273, title: 'Aakasamlo Oka Tara', year: 2026, rating: 9, votes: 2, poster: 'https://image.tmdb.org/t/p/w500/aot.jpg' }],
        });
      }
      return sseResponse({
        id: 1322273,
        title: 'Aakasamlo Oka Tara',
        year: 2026,
        rating: 9,
        votes: 2,
        imdb_rating: null,
        poster: 'https://image.tmdb.org/t/p/w500/aot.jpg',
      });
    });

    const [enriched] = await enrichMoviesWithOrca(
      [movie({ id: 'dist-mov-aot', title: 'AOT', posterUrl: 'https://image.tmdb.org/t/p/w500/aot.jpg', voteAverage: 0 })],
      fetcher,
    );
    expect(enriched.voteAverage).toBe(9);
    // The mirror answers 404 here, and the pipeline retries a failed lookup
    // before giving up, so this case runs past the 5s default.
  }, 20_000);

  it('takes the score of the pinned IMDb id, not of a namesake matched through an alias', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (!url.includes('/mcp')) {
        // IMDb's mirror: tt40919730 is "Mayan: Chapter 1" (District sells it as
        // "Mayan: Beyond the Shadows"), while tt15310694 is the 2024 namesake.
        if (url.includes('tt40919730')) {
          return new Response(JSON.stringify({ meta: { id: 'tt40919730', name: 'Mayan: Chapter 1', releaseInfo: '2026', imdbRating: '7.8' } }), { status: 200 });
        }
        return new Response(JSON.stringify({ meta: { id: 'tt15310694', name: 'Mayan', releaseInfo: '2024', imdbRating: '8.6' } }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.params?.name === 'movies_search') {
        return sseResponse({ items: [{ id: 15310694, title: 'Mayan', year: 2024, rating: 8.6 }] });
      }
      return sseResponse({
        id: 15310694,
        title: 'Mayan',
        year: 2024,
        rating: 8.6,
        imdb_id: 'tt15310694',
        imdb_rating: 8.6,
        poster: 'https://image.tmdb.org/t/p/w500/mayan.jpg',
      });
    });

    const [enriched] = await enrichMoviesWithOrca([movie({ title: 'Mayan: Beyond the Shadows' })], fetcher);

    expect(enriched.voteAverage).toBe(7.8);
    // The alias match still supplies artwork, but never the score.
    expect(enriched.posterUrl).toBe('https://image.tmdb.org/t/p/w500/mayan.jpg');
  });

  it('never borrows a score from a same-titled film of an earlier year', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/mcp')) return sseResponse({ items: [] });
      if (url.includes('/catalog/movie/top/search=')) {
        return new Response(JSON.stringify({
          metas: [{ id: 'tt15310694', name: 'Mayan', releaseInfo: '2024', imdbRating: '8.6' }],
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ meta: { id: 'tt15310694', name: 'Mayan', releaseInfo: '2024', imdbRating: '8.6' } }), { status: 200 });
    });

    // No pinned id for this spelling, so the alias search is all that is left.
    const [enriched] = await enrichMoviesWithOrca([movie({ title: 'Mayan Shadows' })], fetcher);

    expect(enriched.voteAverage).toBeUndefined();
  });

  it('uses the Cinemeta IMDb record when Orca has no match for the title', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes('/api/') || url.endsWith('/mcp')) {
        return sseResponse({ items: [] });
      }
      if (url.includes('/catalog/movie/top/search=')) {
        return new Response(JSON.stringify({
          metas: [
            { id: 'tt1111111', name: 'Cosmic Samson Returns', releaseInfo: '2026' },
            { id: 'tt43580360', name: 'Chitukurinji', releaseInfo: '2026' },
          ],
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ meta: { id: 'tt43580360', name: 'Chitukurinji', releaseInfo: '2026', imdbRating: '9.6' } }), { status: 200 });
    });

    const [enriched] = await enrichMoviesWithOrca([movie({ title: 'Chitukurinji' })], fetcher);

    expect(enriched.voteAverage).toBe(9.6);
    expect(enriched.posterUrl).toBeUndefined();
  });

  it('never takes a Cinemeta rating from a different title', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/mcp')) return sseResponse({ items: [] });
      if (url.includes('/catalog/movie/top/search=')) {
        return new Response(JSON.stringify({
          metas: [{ id: 'tt7654321', name: 'Ramayana: The Legend of Prince Rama', releaseInfo: '1992', imdbRating: '8.6' }],
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ meta: { imdbRating: '8.6' } }), { status: 200 });
    });

    const [enriched] = await enrichMoviesWithOrca([movie({ title: 'Ramayanam' })], fetcher);

    expect(enriched.voteAverage).toBeUndefined();
  });

  it('falls back to Cinemeta IMDb rating when Orca imdb_rating is null', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.includes('cinemeta')) {
        return new Response(JSON.stringify({ meta: { imdbRating: '8.4' } }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.params?.name === 'movies_search') {
        return sseResponse({
          items: [{ id: 1733518, title: 'Bouma', year: 2026, rating: 4, votes: 2, poster: 'https://image.tmdb.org/t/p/w500/bouma.jpg' }],
        });
      }
      return sseResponse({
        id: 1733518,
        title: 'Bouma',
        year: 2026,
        rating: 4,
        votes: 2,
        imdb_id: 'tt44878818',
        imdb_rating: null,
        poster: 'https://image.tmdb.org/t/p/w500/bouma.jpg',
      });
    });

    const [enriched] = await enrichMoviesWithOrca([movie({ id: 'dist-mov-bouma', title: 'Bouma' })], fetcher);
    expect(enriched.voteAverage).toBe(8.4);
  });
});
