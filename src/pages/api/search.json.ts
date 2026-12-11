import { getDb } from '@db/index';
import { searchIndex } from '@db/queries';
import { DEFAULT_CITY_SLUG, normalizeSlug } from '@lib/city';
import type { APIRoute } from 'astro';

export const GET: APIRoute = async ({ url }) => {
  const rawCity = url.searchParams.get('city');
  const citySlug = rawCity?.trim() ? normalizeSlug(rawCity) : DEFAULT_CITY_SLUG;

  try {
    const db = getDb();
    const documents = await searchIndex(db, citySlug);
    return new Response(JSON.stringify({ city: citySlug, documents }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=60, s-maxage=3600, stale-while-revalidate=86400',
        'CDN-Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    });
  } catch (err) {
    console.error('Search index error:', err);
    return new Response(
      JSON.stringify({ city: citySlug, documents: [], error: 'Unable to load search index.' }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      },
    );
  }
};
