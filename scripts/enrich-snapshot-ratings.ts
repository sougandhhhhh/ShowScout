/**
 * Bakes IMDb ratings into the committed District snapshot.
 *
 * Ratings are looked up by a verified IMDb id (data/imdb-ids.json), never by
 * title: District's display title differs from IMDb's for several listings
 * ("Mayan: Beyond the Shadows" is tt40919730 "Mayan: Chapter 1"), and a title
 * search otherwise lands on a namesake ("Mayan" 2024, tt15310694) and borrows
 * its score.
 *
 * Two sources, in order of freshness:
 *   1. Cinemeta (https://cinemeta-live.strem.io), IMDb's live mirror, by id.
 *   2. IMDb's own published ratings dataset (title.ratings.tsv.gz), which is
 *      authoritative and complete but updated about once a day, so it covers
 *      films the mirror has not picked up yet (Alias Rukmini, Mayan).
 *
 *   npm run snapshot:ratings            # report only
 *   npx tsx scripts/enrich-snapshot-ratings.ts --write
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { imdbIdForTitle } from '../packages/providers/src/imdbIds';
import { fetchImdbRatingById } from '../packages/providers/src/orcaMcp';

const SNAPSHOT = 'packages/providers/src/data/district-snapshot.json';
const DATASET = 'https://datasets.imdbws.com/title.ratings.tsv.gz';
const write = process.argv.includes('--write');

type SnapshotMovie = {
  id: string;
  title: string;
  voteAverage?: number | null;
  voteCount?: number | null;
  ratingSource?: 'imdb' | 'tmdb';
  imdbId?: string;
};

const snapshot = JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as { movies: SnapshotMovie[] };

const wanted = new Map<string, string>();
for (const movie of snapshot.movies) {
  const imdbId = imdbIdForTitle(movie.title);
  if (imdbId) wanted.set(imdbId, movie.id);
}

/** rating + votes for every pinned id, straight from IMDb's own dataset. */
const dataset = new Map<string, { rating: number; votes: number }>();
if (wanted.size) {
  const response = await fetch(DATASET, { signal: AbortSignal.timeout(180_000) });
  if (!response.ok || !response.body) throw new Error(`IMDb dataset download failed: ${response.status}`);
  const lines = createInterface({ input: Readable.fromWeb(response.body as never).pipe(createGunzip()) });
  let header = true;
  for await (const line of lines) {
    if (header) {
      header = false;
      continue;
    }
    const [imdbId, rating, votes] = line.split('\t');
    if (!imdbId || !wanted.has(imdbId)) continue;
    const parsed = Number.parseFloat(rating);
    if (!Number.isFinite(parsed) || parsed <= 0) continue;
    dataset.set(imdbId, { rating: parsed, votes: Number.parseInt(votes ?? '', 10) || 0 });
  }
}

const width = Math.max(...snapshot.movies.map((movie) => movie.title.length), 5);
let rated = 0;

for (const movie of snapshot.movies) {
  const imdbId = wanted.has(imdbIdForTitle(movie.title) ?? '') ? (imdbIdForTitle(movie.title) as string) : null;
  const before = typeof movie.voteAverage === 'number' ? movie.voteAverage.toFixed(1) : '—';
  if (!imdbId) {
    console.log(`${movie.title.padEnd(width)}  ${before.padStart(5)} -> no verified IMDb id (kept)`);
    continue;
  }

  // The mirror is current; the dataset is a daily file and lags a few hours.
  const live = await fetchImdbRatingById(imdbId, fetch);
  const baked = dataset.get(imdbId);
  const rating = live ?? baked?.rating ?? null;
  const votes = live ? null : baked?.votes ?? null;
  const source = live ? 'cinemeta' : baked ? 'imdb-dataset' : 'none';

  if (rating === null) {
    console.log(`${movie.title.padEnd(width)}  ${before.padStart(5)} -> ${imdbId} has no score yet (kept)`);
    continue;
  }

  rated += 1;
  console.log(`${movie.title.padEnd(width)}  ${before.padStart(5)} -> ${rating.toFixed(1).padStart(5)}  ${imdbId}  ${source}`);
  if (write) {
    movie.voteAverage = rating;
    movie.ratingSource = 'imdb';
    movie.imdbId = imdbId;
    if (votes) movie.voteCount = votes;
  }
}

console.log(`\n${rated}/${snapshot.movies.length} films have an IMDb rating${write ? ' (snapshot rewritten)' : ' (dry run: pass --write)'}`);

if (write) writeFileSync(SNAPSHOT, `${JSON.stringify(snapshot, null, 2)}\n`);
