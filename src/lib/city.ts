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

/**
 * Sets Vercel Edge caching headers for read-only SSR pages when the city is
 * explicitly encoded in the URL, avoiding cross-user cookie collisions.
 */
export function applyEdgeCache(headers: Headers, url: URL): void {
  if (url.searchParams.has('city') || url.pathname.startsWith('/city/')) {
    headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
    headers.set('CDN-Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  }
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
