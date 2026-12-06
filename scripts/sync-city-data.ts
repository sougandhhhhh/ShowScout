/**
 * Builds the static city data files the web app reads.
 *
 *   npx tsx scripts/sync-city-data.ts                       # kochi, kozhikode
 *   npx tsx scripts/sync-city-data.ts --cities kochi --days 2 --max-cinemas 8
 *
 * Source: District's public server-rendered cinema pages (see
 * kerala-movie-comparison/backend/src/crawlers/districtLive.js). One page per
 * cinema, spaced by DISTRICT_LIVE_DELAY_MS, robots.txt checked. BookMyShow is
 * deliberately not a source: its CDN refuses non-browser clients and working
 * around that would mean evading their bot protection.
 *
 * Writes public/data/<city>.json plus public/data/cities.json. A city whose
 * collection fails keeps its previous file (nothing is overwritten with empty
 * data) and the run exits non-zero so the workflow shows the failure.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import {
  collectDistrictLive,
  DISTRICT_CITIES,
} from '../kerala-movie-comparison/backend/src/crawlers/districtLive.js';

type Show = { date: string; time: string; format: string | null; language: string | null; price: number | null; bookingUrl: string | null };
type Theatre = { id: string | null; name: string; shows: Show[] };
type MovieEntry = { title: string; movieId: string | null; languages: string[]; formats: string[]; dates: string[]; theatres: Theatre[] };

function parseArgs(argv: string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[index + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      index += 1;
    } else {
      args[key] = 'true';
    }
  }
  return args;
}

function unique(values: Array<string | null>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))].sort();
}

function groupMovies(items: Array<Record<string, any>>): MovieEntry[] {
  const movies = new Map<string, MovieEntry>();
  for (const item of items) {
    const title = String(item.movie ?? '').trim();
    if (!title) continue;
    const key = item.movieId ? String(item.movieId) : title.toLowerCase();
    if (!movies.has(key)) {
      movies.set(key, { title, movieId: item.movieId ?? null, languages: [], formats: [], dates: [], theatres: [] });
    }
    const movie = movies.get(key) as MovieEntry;
    const theatreKey = item.theatreId ? String(item.theatreId) : String(item.theatre);
    let theatre = movie.theatres.find((entry) => (entry.id ?? entry.name) === theatreKey);
    if (!theatre) {
      theatre = { id: item.theatreId ?? null, name: String(item.theatre), shows: [] };
      movie.theatres.push(theatre);
    }
    for (const slot of item.showtimes ?? []) {
      theatre.shows.push({
        date: String(item.date),
        time: String(slot.time),
        format: item.format ?? null,
        language: item.language ?? null,
        price: typeof slot.price === 'number' ? slot.price : null,
        bookingUrl: slot.bookingUrl ?? null,
      });
    }
  }

  return [...movies.values()]
    .map((movie) => ({
      ...movie,
      languages: unique(movie.theatres.flatMap((theatre) => theatre.shows.map((show) => show.language))),
      formats: unique(movie.theatres.flatMap((theatre) => theatre.shows.map((show) => show.format))),
      dates: unique(movie.theatres.flatMap((theatre) => theatre.shows.map((show) => show.date))),
      theatres: movie.theatres
        .map((theatre) => ({ ...theatre, shows: theatre.shows.sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const requested = (args.cities ?? process.env.SYNC_CITIES ?? 'kochi,kozhikode')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const maxCinemas = Number(args['max-cinemas'] ?? process.env.SYNC_MAX_CINEMAS ?? 12);
  const days = Number(args.days ?? process.env.SYNC_DATE_WINDOW_DAYS ?? 3);
  const outDir = path.resolve(args.out ?? 'public/data');

  mkdirSync(outDir, { recursive: true });
  const indexFile = path.join(outDir, 'cities.json');
  const previousIndex = existsSync(indexFile)
    ? (JSON.parse(readFileSync(indexFile, 'utf8')) as { cities?: any[] })
    : { cities: [] };
  const indexEntries = new Map<string, any>((previousIndex.cities ?? []).map((entry: any) => [entry.slug, entry]));

  const failures: string[] = [];
  const startedAt = new Date().toISOString();

  for (const slug of requested) {
    const entry = DISTRICT_CITIES.find((candidate) => candidate.slug === slug);
    if (!entry) {
      failures.push(`${slug}: not a District city (known: ${DISTRICT_CITIES.map((c) => c.slug).join(', ')})`);
      continue;
    }

    process.stdout.write(`[sync] ${slug} (max ${maxCinemas} cinemas, ${days + 1} days)\n`);
    let result;
    try {
      result = await collectDistrictLive({ cities: [slug], maxCinemasPerCity: maxCinemas, dateWindowDays: days });
    } catch (error) {
      failures.push(`${slug}: ${(error as Error).message}`);
      process.stderr.write(`[sync] ${slug} failed: ${(error as Error).message}\n`);
      continue;
    }

    const movies = groupMovies(result.items as Array<Record<string, any>>);
    const theatreCount = new Set(result.items.map((item: any) => item.theatreId || item.theatre)).size;
    const showCount = result.items.reduce((total: number, item: any) => total + (item.showtimes?.length ?? 0), 0);

    const payload = {
      city: slug,
      name: entry.city,
      district: entry.district,
      state: 'Kerala',
      lastUpdated: new Date().toISOString(),
      source: 'district',
      sourceUrl: 'https://www.district.in/movies',
      attribution: 'Showtimes and prices from District (district.in). Prices are the lowest listed seat class.',
      priceNote: 'Convenience fees are not included; a missing price means District published none for that show.',
      stats: { movies: movies.length, theatres: theatreCount, shows: showCount },
      movies,
    };

    writeFileSync(path.join(outDir, `${slug}.json`), `${JSON.stringify(payload, null, 2)}\n`);
    indexEntries.set(slug, {
      slug,
      name: entry.city,
      district: entry.district,
      state: 'Kerala',
      file: `/data/${slug}.json`,
      lastUpdated: payload.lastUpdated,
      movies: movies.length,
      theatres: theatreCount,
      shows: showCount,
    });
    process.stdout.write(`[sync] ${slug}: ${movies.length} movies, ${theatreCount} theatres, ${showCount} shows\n`);
    for (const warning of (result.warnings ?? []).slice(0, 3)) process.stdout.write(`[sync] ${slug} warning: ${warning}\n`);
  }

  writeFileSync(
    indexFile,
    `${JSON.stringify(
      {
        lastUpdated: new Date().toISOString(),
        generatedAt: startedAt,
        cities: [...indexEntries.values()].sort((a, b) => a.name.localeCompare(b.name)),
      },
      null,
      2,
    )}\n`,
  );

  if (failures.length) {
    process.stderr.write(`[sync] ${failures.length} city failure(s):\n${failures.map((line) => ` - ${line}`).join('\n')}\n`);
    process.exitCode = 1;
  }
}

await main();
