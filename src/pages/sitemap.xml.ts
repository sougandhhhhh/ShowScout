import { getDb, schema } from '@db/index';
import type { APIRoute } from 'astro';
import { asc, eq } from 'drizzle-orm';

const SITE_URL = 'https://showscoutindia.vercel.app';

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

interface SitemapEntry {
  loc: string;
  lastmod?: string;
  changefreq: 'hourly' | 'daily' | 'weekly' | 'monthly';
  priority: string;
}

export const GET: APIRoute = async () => {
  const db = getDb();

  const [cityRows, movieRows, theatreRows, metaRows] = await Promise.all([
    db.select({ slug: schema.cities.slug }).from(schema.cities).orderBy(asc(schema.cities.slug)),
    db.select({ slug: schema.movies.slug }).from(schema.movies).orderBy(asc(schema.movies.slug)),
    db
      .select({ slug: schema.theatres.slug })
      .from(schema.theatres)
      .orderBy(asc(schema.theatres.slug)),
    db
      .select({ value: schema.siteMeta.value })
      .from(schema.siteMeta)
      .where(eq(schema.siteMeta.key, 'generated_at'))
      .limit(1),
  ]);

  const rawLastMod = metaRows[0]?.value;
  const lastmod =
    rawLastMod && /^\d{4}-\d{2}-\d{2}/.test(rawLastMod) ? rawLastMod.slice(0, 10) : undefined;

  const entries: SitemapEntry[] = [
    { loc: `${SITE_URL}/`, lastmod, changefreq: 'hourly', priority: '1.0' },
    { loc: `${SITE_URL}/movies`, lastmod, changefreq: 'hourly', priority: '0.9' },
    { loc: `${SITE_URL}/theatres`, lastmod, changefreq: 'daily', priority: '0.9' },
    { loc: `${SITE_URL}/compare`, lastmod, changefreq: 'hourly', priority: '0.9' },
    { loc: `${SITE_URL}/about`, changefreq: 'monthly', priority: '0.5' },
    { loc: `${SITE_URL}/privacy`, changefreq: 'monthly', priority: '0.3' },
    { loc: `${SITE_URL}/terms`, changefreq: 'monthly', priority: '0.3' },
    ...cityRows.map((c) => ({
      loc: `${SITE_URL}/city/${encodeURIComponent(c.slug)}`,
      lastmod,
      changefreq: 'hourly' as const,
      priority: '0.8',
    })),
    ...movieRows.map((m) => ({
      loc: `${SITE_URL}/movies/${encodeURIComponent(m.slug)}`,
      lastmod,
      changefreq: 'daily' as const,
      priority: '0.8',
    })),
    ...movieRows.map((m) => ({
      loc: `${SITE_URL}/compare/${encodeURIComponent(m.slug)}`,
      lastmod,
      changefreq: 'hourly' as const,
      priority: '0.8',
    })),
    ...theatreRows.map((t) => ({
      loc: `${SITE_URL}/theatres/${encodeURIComponent(t.slug)}`,
      lastmod,
      changefreq: 'daily' as const,
      priority: '0.7',
    })),
  ];

  const urlsXml = entries
    .map((entry) => {
      const lastmodTag = entry.lastmod ? `<lastmod>${escapeXml(entry.lastmod)}</lastmod>` : '';
      return `  <url><loc>${escapeXml(entry.loc)}</loc>${lastmodTag}<changefreq>${entry.changefreq}</changefreq><priority>${entry.priority}</priority></url>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlsXml}\n</urlset>\n`;

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
};
