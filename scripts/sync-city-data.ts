/**
 * Builds the static city data files in `public/data/` from the discovered
 * Kerala District hubs (uncapped by default).
 *
 *   npx tsx scripts/sync-city-data.ts
 *   npx tsx scripts/sync-city-data.ts --cities kochi,calicut --max-cinemas 0 --days 0
 *
 * Writes `public/data/<hub>.json` plus `public/data/cities.json`. A hub whose
 * collection fails keeps its previous file (nothing is overwritten with empty data).
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { collectDistrictLive } from '../kerala-movie-comparison/backend/src/crawlers/districtLive.js';

type Show = { date: string; time: string; format: string | null; formatSlug: string | null; language: string | null; price: number | null; bookingUrl: string | null };
type Theatre = { id: string | null; name: string; district: string; sourceHub: string | null; shows: Show[] };
type MovieEntry = { title: string; rawTitle?: string; movieId: string | null; languages: string[]; formats: string[]; dates: string[]; theatres: Theatre[] };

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
    const lang = String(item.language ?? '').trim().toLowerCase();
    const key = `${item.movieId ? String(item.movieId) : title.toLowerCase()}|${lang}`;
    if (!movies.has(key)) {
      movies.set(key, { title, rawTitle: item.rawTitle ?? title, movieId: item.movieId ?? null, languages: [], formats: [], dates: [], theatres: [] });
    }
    const movie = movies.get(key) as MovieEntry;
    const theatreKey = item.theatreId ? String(item.theatreId) : String(item.theatre);
    let theatre = movie.theatres.find((entry) => (entry.id ?? entry.name) === theatreKey);
    if (!theatre) {
      theatre = { id: item.theatreId ?? null, name: String(item.theatre), district: String(item.district ?? 'unassigned'), sourceHub: item.sourceHub ?? null, shows: [] };
      movie.theatres.push(theatre);
    }
    for (const slot of item.showtimes ?? []) {
      theatre.shows.push({
        date: String(item.date),
        time: String(slot.time),
        format: item.formatRaw ?? item.format ?? null,
        formatSlug: item.formatSlug ?? null,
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
  const requested = (args.cities ?? process.env.SYNC_CITIES ?? '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const maxCinemas = Number(args['max-cinemas'] ?? process.env.SYNC_MAX_CINEMAS ?? 0);
  const days = Number(args.days ?? process.env.SYNC_DATE_WINDOW_DAYS ?? 0);
  const outDir = path.resolve(args.out ?? 'public/data');

  mkdirSync(outDir, { recursive: true });
  const indexFile = path.join(outDir, 'cities.json');
  const previousIndex = existsSync(indexFile)
    ? (JSON.parse(readFileSync(indexFile, 'utf8')) as { cities?: any[] })
    : { cities: [] };
  const indexEntries = new Map<string, any>((previousIndex.cities ?? []).map((entry: any) => [entry.slug, entry]));

  const startedAt = new Date().toISOString();
  process.stdout.write(`[sync] collecting District Kerala hubs (cities=${requested.length ? requested.join(',') : 'auto-discovered'}, maxCinemas=${maxCinemas || 'unlimited'}, days=${days || 'unlimited'})\n`);

  const result = await collectDistrictLive({
    cities: requested,
    maxCinemasPerCity: maxCinemas,
    dateWindowDays: days,
  });

  // Group items by resolved Kerala district slug so every district page has static fallback JSON
  const itemsByDistrict = new Map<string, Array<Record<string, any>>>();
  for (const item of result.items as Array<Record<string, any>>) {
    const slug = String(item.district ?? 'unassigned').toLowerCase().replace(/\s+/g, '-');
    if (!itemsByDistrict.has(slug)) itemsByDistrict.set(slug, []);
    itemsByDistrict.get(slug)!.push(item);
  }

  for (const [slug, items] of itemsByDistrict) {
    const movies = groupMovies(items);
    const theatreCount = new Set(items.map((item) => item.theatreId || item.theatre)).size;
    const showCount = items.reduce((total, item) => total + (item.showtimes?.length ?? 0), 0);
    const districtName = String(items[0]?.district ?? slug);

    const payload = {
      city: slug,
      name: districtName,
      district: districtName,
      state: 'Kerala',
      lastUpdated: result.collectedAt,
      source: 'district',
      sourceUrl: 'https://www.district.in/movies',
      attribution: 'Showtimes and lowest listed prices from District by Zomato public listings.',
      priceNote: 'Convenience fees are not included; a missing price means District published none for that show.',
      stats: { movies: movies.length, theatres: theatreCount, shows: showCount },
      movies,
    };

    writeFileSync(path.join(outDir, `${slug}.json`), `${JSON.stringify(payload, null, 2)}\n`);
    indexEntries.set(slug, {
      slug,
      name: districtName,
      district: districtName,
      state: 'Kerala',
      file: `/data/${slug}.json`,
      lastUpdated: payload.lastUpdated,
      movies: movies.length,
      theatres: theatreCount,
      shows: showCount,
    });
    process.stdout.write(`[sync] ${slug}: ${movies.length} movies, ${theatreCount} theatres, ${showCount} shows\n`);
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

  for (const warning of result.warnings ?? []) {
    process.stdout.write(`[sync] warning: ${warning}\n`);
  }
}

await main();
