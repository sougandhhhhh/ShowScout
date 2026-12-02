import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSeoData, SEO_ROUTES, SITE_URL } from '../src/seo.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(projectRoot, 'dist');
const template = await readFile(path.join(dist, 'index.html'), 'utf8');

function escapeHtml(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function replaceMeta(html, attribute, key, content) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`<meta\\s+${attribute}="${escapedKey}"[^>]*>`, 'i');
  const replacement = `<meta ${attribute}="${key}" content="${escapeHtml(content)}" />`;
  return pattern.test(html) ? html.replace(pattern, replacement) : html.replace('</head>', `    ${replacement}\n  </head>`);
}

function renderFallback(seo) {
  const links = [
    ['/', 'Discover'], ['/movies', 'Movies'], ['/theatres', 'Theatres'],
    ['/formats', 'Formats'], ['/cities', 'Cities'], ['/about', 'About ShowScout'],
  ];
  const navigation = links.map(([href, label]) => `<a href="${href}">${label}</a>`).join(' · ');
  return `<main class="seo-fallback"><p>ShowScout · Kerala cinema discovery</p><h1>${escapeHtml(seo.heading)}</h1><p>${escapeHtml(seo.intro)}</p><nav aria-label="Explore ShowScout">${navigation}</nav></main>`;
}

function renderSchema(seo, url) {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: seo.title,
    description: seo.description,
    url,
    inLanguage: 'en-IN',
    isPartOf: { '@type': 'WebSite', name: 'ShowScout', url: `${SITE_URL}/` },
  };
  return `<script type="application/ld+json" id="page-structured-data">${JSON.stringify(schema).replaceAll('<', '\\u003c')}</script>`;
}

for (const route of Object.keys(SEO_ROUTES)) {
  const seo = getSeoData(route);
  const routeUrl = `${SITE_URL}${route === '/' ? '/' : route}`;
  let html = template
    .replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtml(seo.title)}</title>`)
    .replace(/<link\s+rel="canonical"[^>]*>/i, `<link rel="canonical" href="${routeUrl}" />`)
    .replace(/<div id="root">[\s\S]*?<\/div>/i, `<div id="root">${renderFallback(seo)}</div>`);

  html = replaceMeta(html, 'name', 'description', seo.description);
  html = replaceMeta(html, 'name', 'robots', seo.robots ?? 'index,follow');
  html = replaceMeta(html, 'property', 'og:title', seo.title);
  html = replaceMeta(html, 'property', 'og:description', seo.description);
  html = replaceMeta(html, 'property', 'og:url', routeUrl);
  html = replaceMeta(html, 'property', 'og:image', `${SITE_URL}/showscout-mark.png`);
  html = replaceMeta(html, 'name', 'twitter:title', seo.title);
  html = replaceMeta(html, 'name', 'twitter:description', seo.description);
  html = replaceMeta(html, 'name', 'twitter:image', `${SITE_URL}/showscout-mark.png`);
  html = html.replace('</head>', `    ${renderSchema(seo, routeUrl)}\n  </head>`);

  const output = route === '/' ? path.join(dist, 'index.html') : path.join(dist, `${route.slice(1)}.html`);
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, html);
}
