import idsJson from './data/imdb-ids.json';
import { normalizeTitle } from './tmdbPosters';

/**
 * Verified IMDb title ids for the films the District snapshot lists.
 *
 * Title matching alone is not enough: District's display title often differs
 * from IMDb's ("Mayan: Beyond the Shadows" is tt40919730 "Mayan: Chapter 1"),
 * and an alias can point at a completely different film of the same name
 * ("Mayan" 2024, tt15310694). Every entry below was checked against IMDb's own
 * suggestion index and cross-checked against the score the film already
 * carried, so a lookup by id can never land on a namesake.
 */
const ID_PATTERN = /^tt\d{6,}$/i;

const byTitle = new Map<string, string>(
  Object.entries(idsJson as Record<string, string>).map(([title, id]) => [normalizeTitle(title), id]),
);

/** IMDb id pinned for a listing title, or null when none is verified yet. */
export function imdbIdForTitle(title: string | null | undefined): string | null {
  if (!title) return null;
  const id = byTitle.get(normalizeTitle(title));
  return id && ID_PATTERN.test(id) ? id : null;
}
