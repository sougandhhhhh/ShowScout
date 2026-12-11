import type { AstroCookies } from 'astro';

export const DEFAULT_CITY_SLUG = 'kochi';
export const CITY_COOKIE_NAME = 'showscout_city';

export function resolveCitySlug(url: URL, cookies: AstroCookies, explicitSlug?: string): string {
  if (explicitSlug?.trim()) {
    const slug = normalizeSlug(explicitSlug);
    setCityCookie(cookies, slug);
    return slug;
  }

  const queryCity = url.searchParams.get('city');
  if (queryCity?.trim()) {
    const slug = normalizeSlug(queryCity);
    setCityCookie(cookies, slug);
    return slug;
  }

  const cookieCity = cookies.get(CITY_COOKIE_NAME)?.value;
  if (cookieCity?.trim()) {
    return normalizeSlug(cookieCity);
  }

  return DEFAULT_CITY_SLUG;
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
