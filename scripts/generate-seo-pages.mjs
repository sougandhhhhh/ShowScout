import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSeoData, GOOGLE_SITE_VERIFICATION, PUBLIC_CITIES, PUBLIC_FORMATS, SEO_ROUTES, SITE_URL } from '../src/seo.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(projectRoot, 'dist');
const template = await readFile(path.join(dist, 'index.html'), 'utf8');
const contentUpdated = (await stat(path.join(projectRoot, 'src/main.jsx'))).mtime.toISOString().slice(0, 10);
const apiBase = (process.env.SHOWSCOUT_DATA_API_URL || process.env.VITE_API_BASE_URL || `${SITE_URL}/api/v1`).replace(/\/$/, '');
const ogImage = `${SITE_URL}/showscout-og.png`;

const escapeHtml = (value = '') => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const slugify = (value = '') => String(value).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const xmlEscape = (value) => escapeHtml(value).replaceAll('&quot;', '&quot;').replaceAll('&#39;', '&apos;');
const formatDateDDMMYY = (value) => {
  if (!value) return value;
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}-${match[2]}-${match[1].slice(2)}` : String(value);
};

async function fetchData(pathname) {
  try {
    const response = await fetch(`${apiBase}${pathname}`, { signal: AbortSignal.timeout(7000), headers: { accept: 'application/json' } });
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.warn(`SEO data unavailable from ${pathname}: ${error.message}`);
    return null;
  }
}

function replaceMeta(html, attribute, key, content) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`<meta\\s+${attribute}="${escapedKey}"[^>]*>`, 'i');
  const replacement = `<meta ${attribute}="${key}" content="${escapeHtml(content)}" />`;
  return pattern.test(html) ? html.replace(pattern, replacement) : html.replace('</head>', `    ${replacement}\n  </head>`);
}

function navLinks() {
  return [['/', 'Home'], ['/movies', 'Movies'], ['/theatres', 'Theatres'], ['/formats', 'Formats'], ['/about', 'About'], ['/data-transparency', 'Data sources']]
    .map(([href, label]) => `<a href="${href}">${label}</a>`).join(' · ');
}

function renderMovieCards(movies) {
  if (!movies.length) return '<p>The current movie catalogue is temporarily unavailable. Browse the movie directory for catalogue information as soon as it is refreshed.</p>';
  return `<ul>${movies.map((movie) => {
    const title = movie.title || 'Untitled movie';
    const language = movie.languages?.[0] || movie.language || 'Language not provided';
    const slug = movie.slug || slugify(title);
    return `<li><a href="/movies/${encodeURIComponent(slug)}">${escapeHtml(title)}</a> — ${escapeHtml(language)}${movie.status === 'now_showing' ? ', listed as now showing in the current catalogue' : ''}${movie.formats?.length ? `; formats: ${escapeHtml(movie.formats.join(', '))}` : ''}</li>`;
  }).join('')}</ul>`;
}

function renderHomepage(movies, formats) {
  const cityLinks = PUBLIC_CITIES.map((city) => `<li><a href="/cities/${city.slug}">${city.name}</a></li>`).join('');
  const formatLinks = formats.slice(0, 12).map((format) => {
    const name = format.name || format.label;
    const slug = format.key || format.slug || slugify(name);
    return `<li><a href="/formats/${encodeURIComponent(slug)}">${escapeHtml(name)}</a></li>`;
  }).join('');
  const text = `<main class="seo-fallback seo-home">
    <p>ShowScout · Kerala cinema discovery</p>
    <h1>Compare movie showtimes across Kerala</h1>
    <p>Explore films, cinema venues and screen formats in one place. ShowScout brings together movie catalogue details and theatre information to help you plan a cinema visit. Published showtimes, ticket prices and availability appear only when a data source provides them. Each listing identifies its source and freshness so you can judge what is current before you travel or book.</p>
    <h2>Now showing in Kerala</h2>
    <p>These titles come from the current movie catalogue. A listing does not confirm a screening at a particular cinema; open a film to review its details.</p>
    ${renderMovieCards(movies)}
    <h2>Browse by city</h2>
    <p>Choose a city or district to explore cinema information for that area, from Kerala’s northern districts to the central and southern regions.</p>
    <ul>${cityLinks}</ul>
    <h2>Browse by format</h2>
    <p>Screen and sound can vary by venue and auditorium. Review the format guide, then confirm details with the cinema before booking.</p>
    <ul>${formatLinks}</ul>
    <h2>How ShowScout works</h2>
    <p>Choose a movie, city or theatre to explore information for your area. ShowScout combines movie catalogue details with cinema directory records and, when sources provide them, schedules and ticket prices. Each listing names its source and update time. Demo inventory is labelled and is not a confirmed screening or ticket offer. ShowScout does not reserve seats or sell tickets. Schedules, availability and checkout prices can change, so confirm time-sensitive details with the cinema or ticketing partner before travelling.</p>
    <h2>Frequently asked questions</h2>
    <h3>How do I compare ticket prices across Kerala cinemas?</h3><p>Select a movie and city to compare published prices. Confirm the final amount and fees with the cinema or booking partner.</p>
    <h3>Which formats does ShowScout cover?</h3><p>The guide covers formats such as IMAX, 4DX, 4K laser, Dolby Atmos and DTS:X. Venue availability varies.</p>
    <h3>Are all showtimes live and confirmed?</h3><p>No. Listings show a source and update time. Demo entries are labelled; only the cinema can confirm its schedule.</p>
    <h3>Can I book tickets on ShowScout?</h3><p>No. Use a cinema or linked ticketing service for purchases and seat reservations.</p>
    <h3>How often is cinema information updated?</h3><p>Timing varies by source. Check the freshness label and confirm time-sensitive details with the venue.</p>
    <h2>Explore ShowScout</h2><nav aria-label="Explore ShowScout">${navLinks()}</nav>
  </main>`;
  return text;
}

function pageSchema(seo, url, extra = {}) {
  if (seo.theatre) {
    const theatre = seo.theatre;
    const address = theatre.address || theatre.area;
    return { '@context': 'https://schema.org', '@graph': [
      { '@type': 'MovieTheater', name: theatre.name, url, ...(address ? { address: { '@type': 'PostalAddress', streetAddress: address, addressCountry: 'IN' } } : {}), areaServed: theatre.city || theatre.region || 'Kerala' },
      { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` }, { '@type': 'ListItem', position: 2, name: 'Theatres', item: `${SITE_URL}/theatres` }, { '@type': 'ListItem', position: 3, name: theatre.name, item: url }] },
    ] };
  }
  if (seo.screening) {
    const show = seo.screening;
    const theatre = show.theatre || {};
    const address = theatre.address || theatre.area;
    const price = show.priceFromPaise != null ? Number(show.priceFromPaise) / 100 : null;
    const movieTitle = show.movie?.title;
    const event = { '@type': 'ScreeningEvent', name: `${movieTitle || 'Movie screening'} at ${theatre.name || 'cinema'}`, startDate: show.startsAt, location: { '@type': 'MovieTheater', name: theatre.name || 'Cinema', ...(address ? { address: { '@type': 'PostalAddress', streetAddress: address, addressCountry: 'IN' } } : {}) }, ...(movieTitle ? { workPresented: { '@type': 'Movie', name: movieTitle } } : {}), ...(price != null ? { offers: { '@type': 'Offer', price, priceCurrency: 'INR', url } } : {}) };
    return { '@context': 'https://schema.org', '@graph': [event, { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` }, { '@type': 'ListItem', position: 2, name: 'Movies', item: `${SITE_URL}/movies` }, { '@type': 'ListItem', position: 3, name: movieTitle || seo.heading, item: url }] }] };
  }
  if (seo.movie) {
    return { '@context': 'https://schema.org', '@graph': [
      { '@type': 'Movie', name: seo.movie.title, ...(seo.movie.synopsis ? { description: seo.movie.synopsis } : {}), ...(seo.movie.languages?.length ? { inLanguage: seo.movie.languages } : {}), ...(seo.movie.genres?.length ? { genre: seo.movie.genres } : {}), url },
      { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` }, { '@type': 'ListItem', position: 2, name: 'Movies', item: `${SITE_URL}/movies` }, { '@type': 'ListItem', position: 3, name: seo.movie.title, item: url }] },
    ] };
  }
  const breadcrumb = url === `${SITE_URL}/` ? [] : [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` }, { '@type': 'ListItem', position: 2, name: seo.heading, item: url }];
  return { '@context': 'https://schema.org', '@type': 'WebPage', name: seo.title, description: seo.description, url, inLanguage: 'en-IN', isPartOf: { '@type': 'WebSite', name: 'ShowScout', url: `${SITE_URL}/` }, ...(breadcrumb.length ? { breadcrumb: { '@type': 'BreadcrumbList', itemListElement: breadcrumb } } : {}), ...extra };
}

function renderJsonLd(schema) {
  return `<script type="application/ld+json" id="page-structured-data">${JSON.stringify(schema).replaceAll('<', '\\u003c')}</script>`;
}

async function writePage(route, seo, body, schema = pageSchema(seo, `${SITE_URL}${route === '/' ? '/' : route}`), dynamicVerification = false) {
  const routeUrl = `${SITE_URL}${route === '/' ? '/' : route}`;
  let html = template
    .replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtml(seo.title)}</title>`)
    .replace(/<link\s+rel="canonical"[^>]*>/i, `<link rel="canonical" href="${routeUrl}" />`)
    .replace(/<div id="root">[\s\S]*?<\/div>/i, `<div id="root">${body}</div>`);
  html = replaceMeta(html, 'name', 'description', seo.description);
  html = replaceMeta(html, 'name', 'robots', seo.robots || 'index,follow');
  for (const [key, value] of Object.entries({
    'og:site_name': 'ShowScout', 'og:type': 'website', 'og:locale': 'en_IN', 'og:title': seo.title,
    'og:description': seo.description, 'og:url': routeUrl, 'og:image': ogImage, 'og:image:alt': 'ShowScout — Compare movie showtimes across Kerala',
    'og:image:width': '1200', 'og:image:height': '630', 'og:image:type': 'image/png',
  })) html = replaceMeta(html, 'property', key, value);
  for (const [key, value] of Object.entries({ 'twitter:card': 'summary_large_image', 'twitter:title': seo.title, 'twitter:description': seo.description, 'twitter:image': ogImage })) html = replaceMeta(html, 'name', key, value);
  if (GOOGLE_SITE_VERIFICATION || process.env.VITE_GOOGLE_SITE_VERIFICATION) html = replaceMeta(html, 'name', 'google-site-verification', GOOGLE_SITE_VERIFICATION || process.env.VITE_GOOGLE_SITE_VERIFICATION);
  const schemaElement = renderJsonLd(schema);
  html = html.replace(/<script[^>]*id="site-structured-data"[^>]*>[\s\S]*?<\/script>/i, '');
  html = html.replace('</head>', `    ${schemaElement}\n  </head>`);
  const outputRoute = route.slice(1).split('/').map((segment) => encodeURIComponent(segment)).join(path.sep);
  const filename = route === '/' ? path.join(dist, 'index.html') : path.join(dist, `${outputRoute}.html`);
  await mkdir(path.dirname(filename), { recursive: true });
  await writeFile(filename, html);
}

const [movieResponse, formatResponse] = await Promise.all([fetchData('/movies'), fetchData('/formats')]);
let localKeralaSnapshot = null;
try {
  const rawSnap = await readFile(path.join(projectRoot, 'packages/providers/src/data/kerala-live-snapshot.json'), 'utf8');
  localKeralaSnapshot = JSON.parse(rawSnap);
} catch {
  localKeralaSnapshot = null;
}
const snapshotFallbackMovies = (localKeralaSnapshot?.movies || []).map((m) => ({
  id: m.id,
  title: m.title,
  slug: m.slug,
  language: m.language,
  languages: m.languages,
  genres: m.genres,
  synopsis: m.synopsis,
  status: 'now_showing',
  source: 'kerala-live-snapshot',
}));
const apiMovies = (movieResponse?.data || []).filter((movie) => movie?.title && movie?.slug && movie?.source !== 'demo');
const movies = apiMovies.length ? apiMovies : snapshotFallbackMovies;
const nowShowingMovies = movies.filter((movie) => movie.status === 'now_showing' || movie.status === 'advance_booking').slice(0, 12);
const formats = formatResponse?.data?.length ? formatResponse.data : PUBLIC_FORMATS;
const theatreResponses = await Promise.all(PUBLIC_CITIES.map((city) => fetchData(`/theatres?region=${encodeURIComponent(city.district)}`)));
const apiTheatres = [...new Map(theatreResponses.flatMap((response) => response?.data || []).filter((item) => item?.id && item?.slug && item?.name && item.source && item.source !== 'demo' && item.dataQuality !== 'demo').map((item) => [item.id, item])).values()];
const snapshotFallbackTheatres = (localKeralaSnapshot?.theatres || []).map((t) => ({
  id: t.id,
  name: t.name,
  slug: t.slug,
  address: t.address,
  city: t.city || t.districtName,
  region: t.districtName,
  district: t.districtName,
  formats: t.formats || [],
  source: 'kerala-live-snapshot',
}));
const theatreRecords = apiTheatres.length ? apiTheatres : snapshotFallbackTheatres;
const todayIndia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const cityMovieListings = (await Promise.all(PUBLIC_CITIES.map(async (city) => {
  const listing = await fetchData(`/catalog/cities/${encodeURIComponent(city.slug)}/movies`);
  if (!listing || listing.source === 'demo') return [];
  return Promise.all((listing.data || []).filter((movie) => movie.slug).slice(0, 12).map(async (movie) => {
    const response = await fetchData(`/catalog/cities/${encodeURIComponent(city.slug)}/movies/${encodeURIComponent(movie.slug)}/theatres?date=${todayIndia}`);
    const venues = (response?.data || []).filter((theatre) => theatre.source && theatre.source !== 'demo' && theatre.dataQuality !== 'demo' && theatre.shows?.some((show) => show.startsAt && show.status !== 'cancelled'));
    return venues.length ? { city, movie, venues } : null;
  }));
}))).flat().filter(Boolean);

for (const [route, data] of Object.entries(SEO_ROUTES)) {
  const seo = getSeoData(route);
  let body = route === '/' ? renderHomepage(nowShowingMovies, formats) : `<main class="seo-fallback"><p>ShowScout · Kerala cinema discovery</p><h1>${escapeHtml(seo.heading)}</h1><p>${escapeHtml(seo.intro)}</p><nav aria-label="Explore ShowScout">${navLinks()}</nav></main>`;
  if (route === '/movies' && movies.length) body = `<main class="seo-fallback"><p>ShowScout · Kerala movie catalogue</p><h1>${escapeHtml(seo.heading)}</h1><p>${escapeHtml(seo.intro)}</p>${renderMovieCards(movies)}<nav aria-label="Explore ShowScout">${navLinks()}</nav></main>`;
  if (route === '/formats') body = `<main class="seo-fallback"><p>ShowScout · Kerala cinema discovery</p><h1>${escapeHtml(seo.heading)}</h1><p>${escapeHtml(seo.intro)}</p><ul>${formats.map((format) => `<li><a href="/formats/${encodeURIComponent(format.key || slugify(format.name))}">${escapeHtml(format.name)}</a></li>`).join('')}</ul><nav aria-label="Explore ShowScout">${navLinks()}</nav></main>`;
  const schema = route === '/' ? {
    '@context': 'https://schema.org', '@graph': [
      { '@type': 'Organization', name: 'ShowScout', url: `${SITE_URL}/`, logo: { '@type': 'ImageObject', url: `${SITE_URL}/showscout-mark.png` } },
      { '@type': 'WebSite', name: 'ShowScout', url: `${SITE_URL}/`, inLanguage: 'en-IN', potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${SITE_URL}/movies?q={search_term_string}` }, 'query-input': 'required name=search_term_string' } },
    ],
  } : pageSchema(seo, `${SITE_URL}${route}`);
  await writePage(route, seo, body, schema);
}

for (const city of PUBLIC_CITIES) {
  const route = `/cities/${city.slug}`;
  const seo = getSeoData(route);
  const movieLinks = cityMovieListings.filter((entry) => entry.city.slug === city.slug).map((entry) => `<li><a href="/cities/${city.slug}/movies/${encodeURIComponent(entry.movie.slug)}">${escapeHtml(entry.movie.title)} showtimes</a></li>`).join('');
  await writePage(route, seo, `<main class="seo-fallback"><p>ShowScout · ${escapeHtml(city.district)}, Kerala</p><h1>${escapeHtml(seo.heading)}</h1><p>${escapeHtml(seo.intro)} Browse published theatre details and current catalogue information for the area. Showtimes, seat availability and prices appear only when a source has provided them; check the source and update time before relying on a listing.</p>${movieLinks ? `<h2>Published movie listings</h2><ul>${movieLinks}</ul>` : ''}<nav aria-label="Explore ShowScout">${navLinks()}</nav></main>`);
}

for (const entry of cityMovieListings) {
  const route = `/cities/${entry.city.slug}/movies/${entry.movie.slug}`;
  const seo = getSeoData(route);
  const eventSchemas = [];
  const theatreMarkup = entry.venues.map((theatre) => {
    const venueAddress = theatre.address || theatre.area;
    const showMarkup = (theatre.shows || []).filter((show) => show.startsAt && show.status !== 'cancelled').map((show) => {
      const minPrice = show.prices?.length ? Math.min(...show.prices.map((price) => price.price)) : (show.priceFromPaise != null ? show.priceFromPaise / 100 : null);
      const screening = { '@type': 'ScreeningEvent', name: `${entry.movie.title} at ${theatre.name}`, startDate: show.startsAt, location: { '@type': 'MovieTheater', name: theatre.name, ...(venueAddress ? { address: { '@type': 'PostalAddress', streetAddress: venueAddress, addressCountry: 'IN' } } : {}) }, workPresented: { '@type': 'Movie', name: entry.movie.title }, ...(minPrice != null ? { offers: { '@type': 'Offer', price: minPrice, priceCurrency: 'INR' } } : {}) };
      eventSchemas.push(screening);
      return `<li><a href="/shows/${encodeURIComponent(show.id)}">${escapeHtml(show.startsAt)}${show.language ? ` · ${escapeHtml(show.language)}` : ''}${show.format ? ` · ${escapeHtml(show.format)}` : ''}${minPrice != null ? ` · ₹${escapeHtml(String(minPrice))}` : ''}</a></li>`;
    }).join('');
    return `<article><h2>${escapeHtml(theatre.name)}</h2>${venueAddress ? `<p>${escapeHtml(venueAddress)}</p>` : ''}<ul>${showMarkup}</ul></article>`;
  }).join('');
  const body = `<main class="seo-fallback"><p>ShowScout · ${escapeHtml(entry.city.name)}, Kerala</p><h1>${escapeHtml(seo.heading)}</h1><p>Published theatre and showtime information for ${escapeHtml(entry.movie.title)} in ${escapeHtml(entry.city.name)}. Listings below use source data; check their freshness before travelling.</p>${theatreMarkup}<nav aria-label="Explore ShowScout">${navLinks()}</nav></main>`;
  const breadcrumb = { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` }, { '@type': 'ListItem', position: 2, name: entry.city.name, item: `${SITE_URL}/cities/${entry.city.slug}` }, { '@type': 'ListItem', position: 3, name: entry.movie.title, item: `${SITE_URL}${route}` }] };
  await writePage(route, seo, body, { '@context': 'https://schema.org', '@graph': [...eventSchemas, breadcrumb] });
}

for (const format of formats) {
  const slug = format.key || format.slug || slugify(format.name);
  if (!slug || !format.name) continue;
  const route = `/formats/${slug}`;
  const seo = getSeoData(route, format);
  const verified = format.verified ? 'This catalogue lists the specification as verified.' : 'This specification is not marked verified in the catalogue; confirm the screen details with the cinema.';
  const body = `<main class="seo-fallback"><p>ShowScout · Format guide</p><h1>${escapeHtml(seo.heading)}</h1><p>${escapeHtml(format.bestFor || seo.intro)}</p><p>${escapeHtml(verified)}</p><nav aria-label="Explore ShowScout">${navLinks()} · <a href="/formats">All formats</a></nav></main>`;
  await writePage(route, seo, body);
}

for (const theatre of theatreRecords) {
  const route = `/theatres/${theatre.slug}`;
  const seo = getSeoData(route, theatre);
  const formatsText = [...(theatre.formats || []), ...(theatre.soundSystems || [])].filter(Boolean).join(', ');
  const address = theatre.address || theatre.area;
  const body = `<main class="seo-fallback"><p>ShowScout · Cinema directory</p><h1>${escapeHtml(seo.heading)}</h1>${address ? `<p>${escapeHtml(address)}</p>` : ''}${formatsText ? `<p>Formats listed: ${escapeHtml(formatsText)}</p>` : ''}<p>Directory source: ${escapeHtml(theatre.source)}${theatre.lastUpdatedAt ? ` · Updated ${escapeHtml(theatre.lastUpdatedAt)}` : ''}. Confirm schedules and venue details directly with the cinema.</p><nav aria-label="Explore ShowScout">${navLinks()}</nav></main>`;
  const schema = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'MovieTheater', name: theatre.name, url: `${SITE_URL}${route}`, ...(address ? { address: { '@type': 'PostalAddress', streetAddress: address, addressCountry: 'IN' } } : {}), areaServed: theatre.city || theatre.region || 'Kerala' },
    { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` }, { '@type': 'ListItem', position: 2, name: 'Theatres', item: `${SITE_URL}/theatres` }, { '@type': 'ListItem', position: 3, name: theatre.name, item: `${SITE_URL}${route}` }] },
  ] };
  await writePage(route, seo, body, schema);
}

const allPublicShows = theatreRecords.flatMap((theatre) => (theatre.shows || [])
  .filter((show) => show?.id && show.startsAt && show.status !== 'cancelled' && show.source && show.source !== 'demo' && Date.parse(show.startsAt) >= Date.now())
  .map((show) => ({ ...show, movie: movies.find((movie) => movie.id === show.movieId) || show.movie, theatre })))
  .concat(cityMovieListings.flatMap((entry) => entry.venues.flatMap((theatre) => (theatre.shows || [])
    .filter((show) => show?.id && show.startsAt && show.status !== 'cancelled' && Date.parse(show.startsAt) >= Date.now())
    .map((show) => ({ ...show, source: show.source || theatre.source, movie: entry.movie, theatre })))));
const publicShows = [...new Map(allPublicShows.map((show) => [show.id, show])).values()];
for (const show of publicShows) {
  const route = `/shows/${show.id}`;
  const seo = getSeoData(route, show);
  const movieTitle = show.movie?.title || 'Movie screening';
  const venueAddress = show.theatre.address || show.theatre.area;
  const price = show.priceFromPaise != null ? Number(show.priceFromPaise) / 100 : null;
  const body = `<main class="seo-fallback"><p>ShowScout · Published screening information</p><h1>${escapeHtml(movieTitle)} at ${escapeHtml(show.theatre.name)}</h1><p>${escapeHtml(show.startsAt)}${show.language ? ` · ${escapeHtml(show.language)}` : ''}${show.format ? ` · ${escapeHtml(show.format)}` : ''}</p>${venueAddress ? `<p>${escapeHtml(venueAddress)}</p>` : ''}${price != null ? `<p>Ticket price from ₹${escapeHtml(String(price))}</p>` : ''}<p>Source: ${escapeHtml(show.source)}${show.lastUpdatedAt ? ` · Updated ${escapeHtml(show.lastUpdatedAt)}` : ''}. Confirm the current schedule and price with the cinema.</p><nav aria-label="Explore ShowScout">${navLinks()}</nav></main>`;
  const screening = { '@type': 'ScreeningEvent', name: `${movieTitle} at ${show.theatre.name}`, startDate: show.startsAt, location: { '@type': 'MovieTheater', name: show.theatre.name, ...(venueAddress ? { address: { '@type': 'PostalAddress', streetAddress: venueAddress, addressCountry: 'IN' } } : {}) }, ...(show.movie?.title ? { workPresented: { '@type': 'Movie', name: show.movie.title } } : {}), ...(price != null ? { offers: { '@type': 'Offer', price, priceCurrency: 'INR', url: `${SITE_URL}${route}` } } : {}) };
  const schema = { '@context': 'https://schema.org', '@graph': [screening, { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` }, { '@type': 'ListItem', position: 2, name: 'Movies', item: `${SITE_URL}/movies` }, { '@type': 'ListItem', position: 3, name: movieTitle, item: `${SITE_URL}/movies/${show.movie?.slug || ''}` }, { '@type': 'ListItem', position: 4, name: show.theatre.name, item: `${SITE_URL}/theatres/${show.theatre.slug}` }] }] };
  await writePage(route, seo, body, schema);
}

const sitemapRoutes = [
  ...Object.keys(SEO_ROUTES).filter((route) => !['/alerts', '/portal', '/for-theatres'].includes(route)),
  ...PUBLIC_CITIES.map((city) => `/cities/${city.slug}`),
  ...formats.map((format) => `/formats/${format.key || format.slug || slugify(format.name)}`),
  ...cityMovieListings.map((entry) => `/cities/${entry.city.slug}/movies/${entry.movie.slug}`),
  ...theatreRecords.map((theatre) => `/theatres/${theatre.slug}`),
  ...publicShows.map((show) => `/shows/${show.id}`),
  ...movies.map((movie) => `/movies/${movie.slug}`),
];
for (const movie of movies) {
  const route = `/movies/${movie.slug}`;
  const seo = getSeoData(route, movie);
  const body = `<main class="seo-fallback"><p>ShowScout · Movie catalogue</p><h1>${escapeHtml(seo.heading)}</h1>${movie.posterUrl ? `<img src="${escapeHtml(movie.posterUrl)}" alt="${escapeHtml(movie.title)} poster" width="300" height="450" loading="eager" />` : ''}<p>${escapeHtml(seo.intro)}</p><p>Language: ${escapeHtml((movie.languages || []).join(', ') || 'Not provided')}. ${movie.releaseDate ? `Release date: ${escapeHtml(formatDateDDMMYY(movie.releaseDate))}.` : ''}</p><p>Catalogue source: ${escapeHtml(movie.source)}${movie.lastUpdatedAt ? ` · Updated ${escapeHtml(movie.lastUpdatedAt)}` : ''}. Catalogue information does not confirm a screening or ticket price.</p><nav aria-label="Explore ShowScout">${navLinks()}</nav></main>`;
  await writePage(route, seo, body, pageSchema(seo, `${SITE_URL}${route}`));
}

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...new Set(sitemapRoutes)].map((route) => {
  const isDetail = route.startsWith('/movies/') || route.startsWith('/cities/');
  const isShowtime = route.startsWith('/shows/') || route.startsWith('/cities/') && route.includes('/movies/');
  const priority = route === '/' ? '1.0' : isDetail ? '0.6' : ['/', '/movies', '/theatres', '/formats'].includes(route) ? '0.8' : '0.6';
  return `  <url><loc>${xmlEscape(`${SITE_URL}${route === '/' ? '/' : route}`)}</loc><lastmod>${contentUpdated}</lastmod><changefreq>${isShowtime ? 'daily' : 'weekly'}</changefreq><priority>${priority}</priority></url>`;
}).join('\n')}\n</urlset>\n`;
await writeFile(path.join(dist, 'sitemap.xml'), sitemap);
await writeFile(path.join(dist, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`);
const rssPath = path.join(dist, 'rss', 'new-releases.xml');
try {
  const rss = await readFile(rssPath, 'utf8');
  await writeFile(rssPath, rss.replaceAll('{{SITE_URL}}', SITE_URL));
} catch { /* The RSS feed is optional for deployments that do not include it. */ }

const notFound = `<main class="seo-fallback"><h1>Page not found</h1><p>We couldn’t find that ShowScout page. Browse the current movie catalogue, theatres, cities and cinema formats.</p><nav aria-label="Explore ShowScout">${navLinks()}</nav></main>`;
const notFoundSeo = { title: 'Page Not Found | ShowScout', description: 'The ShowScout page you requested could not be found.', robots: 'noindex,follow' };
await writePage('/404', notFoundSeo, notFound);
console.log(`Generated SEO pages for ${movies.length} catalog movies, ${PUBLIC_CITIES.length} cities, and ${formats.length} formats.`);
