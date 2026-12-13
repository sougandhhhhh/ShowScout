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
 * Sets browser no-store headers on all SSR HTML pages so refreshes always pick
 * up new deployments immediately, while preserving Vercel Edge CDN caching on
 * URL-scoped routes (auto-purged by Vercel on each deployment).
 */
export function applyEdgeCache(headers: Headers, url: URL): void {
  headers.set('Cache-Control', 'no-cache, no-store, must-revalidate, max-age=0');
  headers.set('Pragma', 'no-cache');
  headers.set('Expires', '0');
  if (url.searchParams.has('city') || url.pathname.startsWith('/city/')) {
    headers.set('Vercel-CDN-Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  } else {
    headers.set('Vercel-CDN-Cache-Control', 'no-store');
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
