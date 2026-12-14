import type { AstroCookies } from 'astro';

export const DEFAULT_CITY_SLUG = 'kochi';
export const CITY_COOKIE_NAME = 'showscout_city';

export function resolveCitySlug(url: URL, cookies: AstroCookies, explicitSlug?: string): string {
  if (explicitSlug?.trim()) {
    return normalizeSlug(explicitSlug);
  }

  const queryCity = url.searchParams.get('city');
  if (queryCity?.trim()) {
    return normalizeSlug(queryCity);
  }

  const cookieCity = cookies.get(CITY_COOKIE_NAME)?.value;
  if (cookieCity?.trim()) {
    return normalizeSlug(cookieCity);
  }

  return DEFAULT_CITY_SLUG;
}

/** Seconds remaining until next 00:00:00 IST so CDN caches never cross midnight. */
export function secondsUntilMidnightIST(nowMs = Date.now()): number {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istMs = nowMs + istOffsetMs;
  const msIntoDay = ((istMs % 86_400_000) + 86_400_000) % 86_400_000;
  return Math.max(0, Math.floor((86_400_000 - msIntoDay) / 1000));
}

/**
 * Sets browser no-store headers on all SSR HTML pages so refreshes always pick
 * up new deployments and day rollovers immediately. Home & city pages stay
 * uncached on the Edge CDN so IST midnight transitions and live countdowns
 * are always fresh; filterable directory routes use a short midnight-bounded TTL.
 */
export function applyEdgeCache(headers: Headers, url: URL): void {
  headers.set('Cache-Control', 'no-cache, no-store, must-revalidate, max-age=0');
  headers.set('Pragma', 'no-cache');
  headers.set('Expires', '0');

  const isHomeRoute = url.pathname === '/' || url.pathname.startsWith('/city/');
  if (!isHomeRoute && url.searchParams.has('city')) {
    const untilMidnight = secondsUntilMidnightIST();
    const ttl = Math.min(120, Math.max(0, untilMidnight - 5));
    const swr = Math.min(300, Math.max(0, untilMidnight - ttl - 5));
    if (ttl >= 5) {
      headers.set(
        'Vercel-CDN-Cache-Control',
        swr >= 10 ? `public, s-maxage=${ttl}, stale-while-revalidate=${swr}` : `public, s-maxage=${ttl}`,
      );
      return;
    }
  }

  headers.set('Vercel-CDN-Cache-Control', 'no-store');
}

export function setCityCookie(cookies: AstroCookies, slug: string): void {
  cookies.set(CITY_COOKIE_NAME, normalizeSlug(slug), {
    path: '/',
    httpOnly: false,
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 30,
  });
}

export function normalizeSlug(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
