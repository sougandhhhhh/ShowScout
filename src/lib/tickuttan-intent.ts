export interface Intent {
  upcoming: boolean;
  showtimes: boolean;
}

export function detectIntent(
  message: string,
  known: { movies?: string[]; theatres?: string[] } = {},
): Intent {
  const lower = (message || '').toLowerCase();
  const upcomingKw =
    /\b(upcoming|coming soon|new releases?|release(?:s|d|ing)?|next movies?|what'?s new|any new)\b/i.test(
      lower,
    );
  const showKw =
    /show|timing|tickets?|price|cheapest|tonight|tomorrow|theatre|theater|cinema/i.test(lower);
  let knownEntity = false;
  for (const m of known.movies || []) {
    if (m && lower.includes(m.toLowerCase())) {
      knownEntity = true;
      break;
    }
  }
  if (!knownEntity) {
    for (const t of known.theatres || []) {
      if (t && lower.includes(t.toLowerCase())) {
        knownEntity = true;
        break;
      }
    }
  }
  const showtimes = showKw || knownEntity;
  const upcoming = upcomingKw;
  return { upcoming, showtimes };
}
