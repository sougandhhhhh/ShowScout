/**
 * Bakes IMDb ratings into the committed District snapshot.
 *
 * The snapshot is built from TMDB metadata, whose score for a brand-new film
 * comes from a handful of votes (Cosmic Samson: 4.83 from 3 votes, against 7.5
 * on IMDb). The API prefers IMDb at request time, but a slow upstream can make
 * that lookup miss, so the last known IMDb score is also stored here and marked
 * with `ratingSource: "imdb"`. The API then refreshes it and never replaces it
 * with a TMDB estimate.
 *
 *   npx tsx scripts/enrich-snapshot-ratings.ts           # report only
 *   npx tsx scripts/enrich-snapshot-ratings.ts --write   # rewrite the snapshot
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { enrichMoviesWithOrca } from '../packages/providers/src/orcaMcp';
import { snapshotMovies } from '../packages/providers/src/districtSnapshot';

const SNAPSHOT = 'packages/providers/src/data/district-snapshot.json';
const write = process.argv.includes('--write');

type SnapshotMovie = {
  id: string;
  title: string;
  voteAverage?: number | null;
  voteCount?: number | null;
  ratingSource?: 'imdb' | 'tmdb';
};

const snapshot = JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as { movies: SnapshotMovie[] };
// Slow and sequential: Cinemeta throttles bursts, and this runs offline.
const enriched = await enrichMoviesWithOrca(snapshotMovies(), fetch, 1);
const byId = new Map(enriched.map((movie) => [movie.id, movie]));

const width = Math.max(...snapshot.movies.map((movie) => movie.title.length), 5);
let updated = 0;

for (const movie of snapshot.movies) {
  const found = byId.get(movie.id);
  const before = typeof movie.voteAverage === 'number' ? movie.voteAverage.toFixed(1) : '—';
  if (!found || found.ratingSource !== 'imdb' || !(typeof found.voteAverage === 'number' && found.voteAverage > 0)) {
    console.log(`${movie.title.padEnd(width)}  ${before.padStart(5)} -> no IMDb rating (kept)`);
    continue;
  }
  updated += 1;
  console.log(`${movie.title.padEnd(width)}  ${before.padStart(5)} -> ${found.voteAverage.toFixed(1).padStart(5)}  imdb`);
  if (write) {
    movie.voteAverage = found.voteAverage;
    movie.ratingSource = 'imdb';
    if (typeof found.voteCount === 'number' && found.voteCount > 0) movie.voteCount = found.voteCount;
  }
}

console.log(`\n${updated}/${snapshot.movies.length} films have an IMDb rating${write ? ' (snapshot rewritten)' : ' (dry run: pass --write)'}`);

if (write) writeFileSync(SNAPSHOT, `${JSON.stringify(snapshot, null, 2)}\n`);
