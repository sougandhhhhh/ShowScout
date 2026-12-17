import { getDb } from '@db/index';
import { getAllCities, getShowsStartingSoon } from '@db/queries';
import { formatShowTimeIST } from '@lib/format';

export async function getShowtimeContext(userMessage: string, citySlug?: string): Promise<string> {
  try {
    const db = getDb();
    const allCities = await getAllCities(db);
    const lower = userMessage.toLowerCase();

    let resolvedCity = citySlug && allCities.some((c) => c.slug === citySlug) ? citySlug : '';
    if (!resolvedCity) {
      for (const c of allCities) {
        if (lower.includes(c.name.toLowerCase()) || lower.includes(c.slug)) {
          resolvedCity = c.slug;
          break;
        }
      }
    }
    if (!resolvedCity) return '';
    const citySlugFinal = resolvedCity;

    const shows = await getShowsStartingSoon(db, citySlugFinal, 30, 48);
    if (shows.length === 0) return '';

    const langs = ['malayalam', 'tamil', 'hindi', 'telugu', 'english', 'kannada'];
    const mentionedLang = langs.find((l) => lower.includes(l));

    let filtered = shows;
    const movieHint = shows.find((s) => lower.includes(s.movieTitle.toLowerCase()));
    if (movieHint) {
      filtered = shows.filter((s) => lower.includes(s.movieTitle.toLowerCase()));
    } else {
      const theatreHint = shows.find((s) => lower.includes(s.theatreName.toLowerCase()));
      if (theatreHint) {
        filtered = shows.filter((s) => lower.includes(s.theatreName.toLowerCase()));
      } else if (mentionedLang) {
        filtered = shows.filter((s) => s.language.toLowerCase() === mentionedLang);
      }
    }

    const target = filtered.length > 0 ? filtered : shows;
    const lines = target.slice(0, 40).map((s) => {
      const price =
        s.minPriceInr != null
          ? s.minPriceInr === s.maxPriceInr
            ? `₹${s.minPriceInr}`
            : `₹${s.minPriceInr}-₹${s.maxPriceInr}`
          : 'price N/A';
      const link = s.prices?.[0]?.bookingUrl ?? '';
      return `${s.movieTitle} | ${s.theatreName}, ${s.cityName} | ${formatShowTimeIST(s.startsAt)} | ${s.format} | ${s.language} | ${price}${link ? ` | ${link}` : ''}`;
    });

    return lines.join('\n').slice(0, 3000);
  } catch {
    return '';
  }
}
