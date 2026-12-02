import type { Movie, Region } from '../../shared/src/index';
import { MovieSchema } from '../../shared/src/index';

type TmdbMovieRow = { id: number; title: string; overview: string; release_date: string; poster_path?: string; original_language?: string; popularity?: number; vote_average?: number; vote_count?: number };

const LANG_NAMES: Record<string, string> = { ml: 'Malayalam', ta: 'Tamil', hi: 'Hindi', te: 'Telugu', kn: 'Kannada', en: 'English' };
const KERALA_LANG_BOOST: Record<string, number> = { Malayalam: 150, Tamil: 40, English: 20, Hindi: 15, Telugu: 10, Kannada: 10 };

function keralaPopularityScore(movie: Movie): number {
  const lang = movie.languages[0] ?? '';
  const boost = KERALA_LANG_BOOST[lang] ?? 0;
  return (movie.popularity ?? 0) + boost;
}

function mapTmdbMovies(results: TmdbMovieRow[] = [], todayIso?: string): Movie[] {
  const today = todayIso ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return results.flatMap((movie) => {
    try {
      const lang = movie.original_language ? (LANG_NAMES[movie.original_language] ?? movie.original_language.toUpperCase()) : 'English';
      const status = movie.release_date && movie.release_date > today ? 'upcoming' : 'now_showing';
      const parsed = MovieSchema.safeParse({
        id: `tmdb-${movie.id}`,
        title: movie.title,
        slug: movie.title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        synopsis: movie.overview || 'Not available',
        runtimeMinutes: null,
        certification: 'UA',
        languages: [lang],
        genres: [],
        posterUrl: movie.poster_path ? `https://image.tmdb.org/t/p/w500${movie.poster_path}` : undefined,
        releaseDate: movie.release_date || undefined,
        popularity: movie.popularity ?? 0,
        voteAverage: movie.vote_average ?? 0,
        voteCount: movie.vote_count ?? 0,
        status,
        dataQuality: 'live',
        source: 'tmdb',
        lastUpdatedAt: new Date().toISOString(),
      });
      return parsed.success ? [parsed.data] : [];
    } catch {
      return [];
    }
  });
}

export async function fetchTmdbNowPlaying(region: Region, apiKey: string, fetcher: typeof fetch = fetch): Promise<Movie[]> {
  if (!apiKey) return [];
  const url = new URL('https://api.themoviedb.org/3/movie/now_playing');
  url.searchParams.set('region', 'IN');
  url.searchParams.set('language', 'en-IN');
  url.searchParams.set('api_key', apiKey);
  const response = await fetcher(url, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!response.ok) throw new Error(`TMDB request failed: ${response.status}`);
  const payload = await response.json() as { results?: TmdbMovieRow[] };
  return mapTmdbMovies(payload.results ?? []).sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0) || (b.voteAverage ?? 0) - (a.voteAverage ?? 0) || (b.releaseDate ?? '').localeCompare(a.releaseDate ?? ''));
}

export async function fetchTmdbCatalog(region: Region, apiKey: string, fetcher: typeof fetch = fetch): Promise<Movie[]> {
  if (!apiKey) return [];
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
  const today = fmt.format(now);
  const past30 = fmt.format(new Date(now.getTime() - 30 * 86_400_000));
  const next14 = fmt.format(new Date(now.getTime() + 14 * 86_400_000));

  const urls = [
    (() => { const u = new URL('https://api.themoviedb.org/3/discover/movie'); u.searchParams.set('region', 'IN'); u.searchParams.set('with_original_language', 'ml'); u.searchParams.set('primary_release_date.gte', past30); u.searchParams.set('primary_release_date.lte', next14); u.searchParams.set('sort_by', 'popularity.desc'); u.searchParams.set('api_key', apiKey); return u; })(),
    (() => { const u = new URL('https://api.themoviedb.org/3/discover/movie'); u.searchParams.set('region', 'IN'); u.searchParams.set('with_original_language', 'ml|ta|en|hi'); u.searchParams.set('primary_release_date.gte', past30); u.searchParams.set('primary_release_date.lte', next14); u.searchParams.set('sort_by', 'popularity.desc'); u.searchParams.set('api_key', apiKey); return u; })(),
    (() => { const u = new URL('https://api.themoviedb.org/3/movie/now_playing'); u.searchParams.set('region', 'IN'); u.searchParams.set('language', 'en-IN'); u.searchParams.set('api_key', apiKey); return u; })(),
    (() => { const u = new URL('https://api.themoviedb.org/3/movie/upcoming'); u.searchParams.set('region', 'IN'); u.searchParams.set('language', 'en-IN'); u.searchParams.set('api_key', apiKey); return u; })(),
  ];

  const settled = await Promise.allSettled(urls.map(async (u) => {
    const res = await fetcher(u, { headers: { Authorization: `Bearer ${apiKey}` } });
    if (!res.ok) throw new Error(`TMDB ${res.status}`);
    const data = await res.json() as { results?: TmdbMovieRow[] };
    return mapTmdbMovies(data.results ?? [], today);
  }));

  const merged = new Map<string, Movie>();
  for (const result of settled) {
    if (result.status !== 'fulfilled') continue;
    for (const movie of result.value) {
      if (!merged.has(movie.id)) merged.set(movie.id, movie);
    }
  }
  const sorted = Array.from(merged.values()).sort((a, b) =>
    (a.status === 'now_showing' ? 0 : 1) - (b.status === 'now_showing' ? 0 : 1) ||
    keralaPopularityScore(b) - keralaPopularityScore(a) ||
    (b.voteAverage ?? 0) - (a.voteAverage ?? 0) ||
    (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '')
  );
  const trimFive = (list: Movie[]) => list.slice(0, Math.floor(list.length / 5) * 5);
  const nowShowing = trimFive(sorted.filter((m) => m.status === 'now_showing'));
  const upcoming = trimFive(sorted.filter((m) => m.status !== 'now_showing'));
  return [...nowShowing, ...upcoming];
}
