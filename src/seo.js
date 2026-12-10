const environment = import.meta.env ?? {};
const nodeEnvironment = typeof process !== 'undefined' ? process.env : {};

export const SITE_URL = (environment.VITE_SITE_URL || nodeEnvironment.VITE_SITE_URL || 'https://showscoutindia.vercel.app').replace(/\/$/, '');
export const GOOGLE_SITE_VERIFICATION = environment.VITE_GOOGLE_SITE_VERIFICATION || nodeEnvironment.VITE_GOOGLE_SITE_VERIFICATION || '';

export const PUBLIC_CITIES = [
  { name: 'Ernakulam', slug: 'ernakulam', district: 'Ernakulam' },
  { name: 'Thiruvananthapuram', slug: 'thiruvananthapuram', district: 'Thiruvananthapuram' },
  { name: 'Kozhikode', slug: 'kozhikode', district: 'Kozhikode' },
  { name: 'Thrissur', slug: 'thrissur', district: 'Thrissur' },
  { name: 'Kollam', slug: 'kollam', district: 'Kollam' },
  { name: 'Kottayam', slug: 'kottayam', district: 'Kottayam' },
  { name: 'Alappuzha', slug: 'alappuzha', district: 'Alappuzha' },
  { name: 'Kannur', slug: 'kannur', district: 'Kannur' },
  { name: 'Palakkad', slug: 'palakkad', district: 'Palakkad' },
  { name: 'Malappuram', slug: 'malappuram', district: 'Malappuram' },
  { name: 'Kasaragod', slug: 'kasaragod', district: 'Kasaragod' },
  { name: 'Idukki', slug: 'idukki', district: 'Idukki' },
  { name: 'Pathanamthitta', slug: 'pathanamthitta', district: 'Pathanamthitta' },
  { name: 'Wayanad', slug: 'wayanad', district: 'Wayanad' },
];

export const PUBLIC_FORMATS = [
  { name: 'IMAX with Laser', slug: 'imax' },
  { name: 'Dolby Vision', slug: 'dolby-vision' },
  { name: 'EPIQ', slug: 'epiq' },
  { name: '4DX', slug: '4dx' },
  { name: '4K RGB Laser', slug: '4k-rgb-laser' },
  { name: 'Laser 3D', slug: '3d' },
  { name: '2K Digital', slug: '2k-digital' },
  { name: 'Dolby Atmos', slug: 'dolby-atmos' },
  { name: 'DTS:X', slug: 'dts-x' },
  { name: 'Auro 11.1', slug: 'auro-11-1' },
];

export const SEO_ROUTES = {
  '/': {
    title: 'Kerala Movie Showtimes & Ticket Prices | ShowScout',
    description: 'Compare Kerala movie showtimes, theatre locations, ticket prices and screen formats. Browse current film listings and plan a cinema visit with ShowScout.',
    heading: 'Compare movie showtimes across Kerala',
    intro: 'Find cinema listings, compare published ticket information and explore picture and sound formats across Kerala with ShowScout.',
  },
  '/movies': {
    title: 'Now Showing Movies Across Kerala & Details | ShowScout',
    description: 'Browse the current film catalogue for Kerala, check languages and release details, then explore available cinema listings on ShowScout.',
    heading: 'Movies showing in Kerala',
    intro: 'Browse the current movie catalogue and open a film to see its available details. Theatre showtimes and prices are shown only when published by a data source.',
  },
  '/theatres': {
    title: 'Kerala Cinema Theatres, Locations & Details | ShowScout',
    description: 'Explore cinema theatres and venue information across Kerala. Compare listed locations, screen formats and showtime details on ShowScout.',
    heading: 'Find cinema theatres in Kerala',
    intro: 'Explore theatre locations and compare the screen formats and showtime information available for each cinema.',
  },
  '/showtimes': {
    title: 'Compare Kerala Movie Showtimes & Ticket Prices | ShowScout',
    description: 'Compare movie showtimes, ticket prices, projection formats and theatre locations across Kerala districts on ShowScout.',
    heading: 'Compare showtimes across Kerala',
    intro: 'Filter showtimes by district, movie, date, format and time of day.',
  },
  '/kerala': {
    title: 'Kerala Live Movie Showtimes Across 14 Districts | ShowScout',
    description: 'Browse live BookMyShow and District movie showtimes across all 14 Kerala districts with IST dates, formats and pricing.',
    heading: 'Kerala live cinema showtimes',
    intro: 'Explore live BookMyShow and District by Zomato showtimes across all 14 Kerala districts.',
  },
  '/search': {
    title: 'Search Movies, Theatres & Formats in Kerala | ShowScout',
    description: 'Search movies, theatres, screen formats and districts across Kerala on ShowScout.',
    heading: 'Search ShowScout',
    intro: 'Find films, cinema venues, screen formats and district listings across Kerala.',
    robots: 'noindex,follow',
  },
  '/formats': {
    title: 'Kerala Cinema Formats: IMAX, 4DX & Laser | ShowScout',
    description: 'Learn about picture and sound formats listed by Kerala cinemas, including IMAX, 4DX, Dolby Atmos and 4K laser projection.',
    heading: 'Compare cinema picture and sound formats',
    intro: 'Understand the picture and sound formats listed by Kerala theatres before choosing your next screening.',
  },
  '/about': {
    title: 'About ShowScout | Kerala Cinema Discovery & Listings',
    description: 'Learn how ShowScout helps moviegoers explore Kerala cinema listings, compare screen formats and understand showtime data sources.',
    heading: 'About ShowScout',
    intro: 'ShowScout helps moviegoers explore cinema listings and compare movie-night options across Kerala.',
  },
  '/privacy': {
    title: 'ShowScout Privacy Policy for Kerala Cinema Visitors',
    description: 'Read the ShowScout privacy policy to learn how information is handled when you browse movie, theatre and showtime listings.',
    heading: 'ShowScout privacy policy',
    intro: 'Review the information ShowScout collects, how it is used and the choices available to you.',
  },
  '/terms': {
    title: 'ShowScout Terms of Use for Kerala Movie & Cinema Listings',
    description: 'Read the terms that apply when using ShowScout movie listings, theatre information and cinema comparison features.',
    heading: 'ShowScout terms of use',
    intro: 'Review the terms for using ShowScout movie listings, theatre information and comparison tools.',
  },
  '/data-transparency': {
    title: 'ShowScout Data Sources & Freshness for Movie Listings',
    description: 'See how ShowScout identifies listing sources, data quality and update times so you can interpret cinema information clearly.',
    heading: 'Showtime data sources and freshness',
    intro: 'Learn how to interpret source labels, update times, prices and availability information on ShowScout.',
  },
  '/alerts': { title: 'Showtime Alerts | ShowScout', description: 'Manage optional showtime and availability alerts on ShowScout.', heading: 'Showtime alerts', intro: 'Set an alert for a listed movie showtime.', robots: 'noindex,follow' },
  '/portal': { title: 'Theatre Operator Portal | ShowScout', description: 'Theatre operator sign in and schedule submission for ShowScout.', heading: 'ShowScout theatre operator access', intro: 'Operator access and schedule submission for participating theatres.', robots: 'noindex,follow' },
  '/for-theatres': { title: 'Theatre Operator Portal | ShowScout', description: 'Theatre operator sign in and schedule submission for ShowScout.', heading: 'ShowScout theatre operator access', intro: 'Operator access and schedule submission for participating theatres.', robots: 'noindex,follow' },
};

function cleanPath(pathname) {
  let path = pathname || '/';
  try { path = decodeURIComponent(path); } catch { /* Keep malformed encoded paths stable. */ }
  path = path.replace(/\/{2,}/g, '/');
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return path || '/';
}

function seoTitle(value) {
  const suffix = ' | ShowScout';
  let title = value || `Kerala cinema listings${suffix}`;
  if (title.length > 60) {
    const ending = title.endsWith(suffix) ? suffix : '';
    title = `${title.slice(0, 60 - ending.length - 1).trimEnd()}…${ending}`;
  }
  return title;
}

function seoDescription(value) {
  let description = value || 'Explore movie catalogue and cinema information across Kerala with ShowScout. Review source and update details before planning a cinema visit.';
  if (description.length < 120) description = `${description.replace(/[. ]+$/, '')}. Review source and freshness details before planning a cinema visit with ShowScout.`;
  if (description.length > 160) {
    const shortened = description.slice(0, 157);
    let trimmed = shortened.slice(0, shortened.lastIndexOf(' ')).replace(/[,. ]+$/, '');
    trimmed = trimmed.replace(/\s+\b(?:and|or|for|with|in|on|at|to|of|the|a|an)\b$/i, '');
    description = `${trimmed.replace(/[,. ]+$/, '')}.`;
  }
  return description;
}

export function getSeoData(pathname, entity) {
  const path = cleanPath(pathname);
  if (SEO_ROUTES[path]) return { ...SEO_ROUTES[path], title: seoTitle(SEO_ROUTES[path].title), description: seoDescription(SEO_ROUTES[path].description), path };

  const moviePage = path.match(/^\/movies\/([^/]+)$/);
  if (moviePage) {
    const movie = entity;
    const slug = moviePage[1];
    const title = movie?.title || slug.replace(/-/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
    const language = movie?.languages?.[0] || movie?.language;
    return {
      path,
      title: seoTitle(`${title} | Kerala Movie Guide & Catalogue | ShowScout`),
      description: seoDescription(`${title}${language ? ` (${language})` : ''}: view film catalogue details and explore cinema listings across Kerala with ShowScout. Check the catalogue source and updates; screening availability and prices depend on each cinema.`),
      heading: `${title} in Kerala`,
      intro: movie?.synopsis || `Explore catalogue information for ${title} and check ShowScout for current cinema listings in Kerala. Showtime details appear only when supplied by a source.`,
      movie,
    };
  }

  const formatPage = path.match(/^\/formats\/([^/]+)$/);
  if (formatPage) {
    const name = entity?.name || formatPage[1].replace(/-/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
    return { path, title: seoTitle(`${name} Format Guide for Kerala Cinemas | ShowScout`), description: seoDescription(`Learn what ${name} means for a cinema screening and explore the format information listed by Kerala theatres on ShowScout. Review venue notes and confirm screen availability with the cinema.`), heading: `${name} cinema format`, intro: entity?.bestFor || `Explore catalogue information about ${name} and check which Kerala theatres list this format. Venue and screen availability can vary.`, format: entity };
  }

  const theatrePage = path.match(/^\/theatres\/([^/]+)$/);
  if (theatrePage) {
    const name = entity?.name || theatrePage[1].replace(/-/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
    return { path, title: seoTitle(`${name} Cinema Venue Details in Kerala | ShowScout`), description: seoDescription(`Find address and cinema information for ${name} in Kerala. Check ShowScout for current venue details, published screen formats, source and freshness information before planning your visit.`), heading: `${name} cinema details`, intro: entity?.address || `Explore cinema venue and format information for ${name}.`, theatre: entity };
  }

  const cityMovie = path.match(/^\/cities\/([^/]+)\/movies\/([^/]+)$/);
  if (cityMovie) {
    const city = cityMovie[1].replace(/-/g, ' ');
    const movieTitle = cityMovie[2].replace(/-/g, ' ');
    const cityTitle = city.replace(/\b\w/g, (char) => char.toUpperCase());
    const filmTitle = movieTitle.replace(/\b\w/g, (char) => char.toUpperCase());
    return { path, title: seoTitle(`Showtimes for ${filmTitle} in ${cityTitle}, Kerala | ShowScout`), description: seoDescription(`Find published theatre and showtime information for ${filmTitle} in ${cityTitle}, Kerala. Review the listing source and update time, and confirm the schedule with the cinema before travelling.`), heading: `${filmTitle} showtimes in ${cityTitle}`, intro: `Explore current theatre and showtime information for ${filmTitle} in ${cityTitle}.` };
  }

  const city = path.match(/^\/cities\/([^/]+)$/);
  if (city) {
    const cityTitle = city[1].replace(/-/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
    return { path, title: seoTitle(`Movie Catalogue & Cinemas in ${cityTitle}, Kerala | ShowScout`), description: seoDescription(`Browse movie listings, theatres and published showtimes in ${cityTitle}, Kerala with source and freshness details on ShowScout.`), heading: `Movies and theatres in ${cityTitle}`, intro: `Browse movie catalogue and theatre information for ${cityTitle}, Kerala.` };
  }

  if (/^\/shows\/[^/]+$/.test(path)) {
    const movieTitle = entity?.movie?.title;
    const theatreName = entity?.theatre?.name;
    const titlePrefix = [movieTitle, theatreName].filter(Boolean).join(' at ') || 'Cinema Showtime Details';
    const showTitle = movieTitle && theatreName ? `${movieTitle} at ${theatreName}, Kerala | ShowScout` : 'Cinema Showtimes & Ticket Details in Kerala | ShowScout';
    return { path, title: seoTitle(showTitle), description: seoDescription(`Review published showtime, venue, format and ticket information${movieTitle ? ` for ${movieTitle}` : ''}${theatreName ? ` at ${theatreName}` : ''}. Check the source and update time, and confirm availability with the cinema before travelling.`), heading: movieTitle ? `${movieTitle} at ${theatreName || 'the cinema'}` : 'Cinema showtime details', intro: 'View the theatre, screening time, picture and sound formats, and ticket price information supplied for this listing.', screening: entity };
  }

  return { path, title: seoTitle('Page Not Found | ShowScout'), description: seoDescription('The ShowScout page you requested could not be found.'), heading: 'Page not found', intro: 'This ShowScout page could not be found. Browse movies, theatres or cinema formats instead.', robots: 'noindex,follow' };
}

export function updateSeoMetadata(pathname, entity) {
  const seo = getSeoData(pathname, entity);
  const canonicalUrl = `${SITE_URL}${seo.path === '/' ? '/' : seo.path}`;
  document.title = seo.title;
  const setMeta = (key, value, content) => {
    let element = document.head.querySelector(`meta[${key}="${value}"]`);
    if (!element) { element = document.createElement('meta'); element.setAttribute(key, value); document.head.append(element); }
    element.setAttribute('content', content);
  };
  setMeta('name', 'description', seo.description);
  setMeta('name', 'robots', seo.robots ?? 'index,follow');
  setMeta('property', 'og:type', 'website');
  setMeta('property', 'og:site_name', 'ShowScout');
  setMeta('property', 'og:locale', 'en_IN');
  setMeta('property', 'og:title', seo.title);
  setMeta('property', 'og:description', seo.description);
  setMeta('property', 'og:url', canonicalUrl);
  setMeta('property', 'og:image', `${SITE_URL}/showscout-og.png`);
  setMeta('property', 'og:image:width', '1200');
  setMeta('property', 'og:image:height', '630');
  setMeta('property', 'og:image:type', 'image/png');
  setMeta('property', 'og:image:alt', 'ShowScout — Compare movie showtimes across Kerala');
  setMeta('name', 'twitter:card', 'summary_large_image');
  setMeta('name', 'twitter:title', seo.title);
  setMeta('name', 'twitter:description', seo.description);
  setMeta('name', 'twitter:image', `${SITE_URL}/showscout-og.png`);
  if (GOOGLE_SITE_VERIFICATION) setMeta('name', 'google-site-verification', GOOGLE_SITE_VERIFICATION);
  let canonical = document.head.querySelector('link[rel="canonical"]');
  if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.append(canonical); }
  canonical.href = canonicalUrl;
  const breadcrumbs = canonicalUrl === `${SITE_URL}/` ? undefined : { '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
    { '@type': 'ListItem', position: 2, name: seo.heading, item: canonicalUrl },
  ] };
  const schema = seo.movie
    ? { '@context': 'https://schema.org', '@graph': [
      { '@type': 'Movie', name: seo.movie.title, ...(seo.movie.synopsis ? { description: seo.movie.synopsis } : {}), ...(seo.movie.languages?.length ? { inLanguage: seo.movie.languages } : {}), ...(seo.movie.genres?.length ? { genre: seo.movie.genres } : {}), url: canonicalUrl },
      { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` }, { '@type': 'ListItem', position: 2, name: 'Movies', item: `${SITE_URL}/movies` }, { '@type': 'ListItem', position: 3, name: seo.movie.title, item: canonicalUrl }] },
    ] }
    : seo.theatre
      ? { '@context': 'https://schema.org', '@graph': [
        { '@type': 'MovieTheater', name: seo.theatre.name, url: canonicalUrl, ...(seo.theatre.address ? { address: { '@type': 'PostalAddress', streetAddress: seo.theatre.address, addressCountry: 'IN' } } : {}), areaServed: seo.theatre.city || 'Kerala' },
        ...(breadcrumbs ? [breadcrumbs] : []),
      ] }
      : seo.screening
        ? { '@context': 'https://schema.org', '@graph': [
          { '@type': 'ScreeningEvent', name: seo.title, startDate: seo.screening.startsAt, location: { '@type': 'MovieTheater', name: seo.screening.theatre?.name || 'Cinema' }, ...(seo.screening.movie?.title ? { workPresented: { '@type': 'Movie', name: seo.screening.movie.title } } : {}), ...(seo.screening.priceFromPaise != null ? { offers: { '@type': 'Offer', price: seo.screening.priceFromPaise / 100, priceCurrency: 'INR', url: canonicalUrl } } : {}) },
          ...(breadcrumbs ? [breadcrumbs] : []),
        ] }
        : { '@context': 'https://schema.org', '@type': 'WebPage', name: seo.title, description: seo.description, url: canonicalUrl, inLanguage: 'en-IN', isPartOf: { '@type': 'WebSite', name: 'ShowScout', url: `${SITE_URL}/` }, ...(breadcrumbs ? { breadcrumb: breadcrumbs } : {}) };
  let schemaElement = document.head.querySelector('#page-structured-data');
  if (!schemaElement) { schemaElement = document.createElement('script'); schemaElement.id = 'page-structured-data'; schemaElement.type = 'application/ld+json'; document.head.append(schemaElement); }
  schemaElement.textContent = JSON.stringify(schema);
}
