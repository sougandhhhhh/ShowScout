const EVENT_DETAIL_PATH = /\/events\//i;
const EVENT_TITLE_MARKERS = /\b(?:festival(?:\s+\d{4})?|concert|tour|stand[\s-]?up|comedy\s+(?:show|night)|presents?:)\b/i;

export function isMovieCatalogEntry(movie: { title: string; detailUrl?: string | null }): boolean {
  return !EVENT_DETAIL_PATH.test(movie.detailUrl ?? '') && !EVENT_TITLE_MARKERS.test(movie.title);
}
