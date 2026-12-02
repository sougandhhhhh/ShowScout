export const SITE_URL = 'https://showscoutindia.vercel.app';

export const SEO_ROUTES = {
  '/': {
    title: 'Kerala Movie Showtimes & Ticket Prices | ShowScout',
    description: 'Compare movie showtimes, cinema formats and ticket prices across Kerala with ShowScout.',
    heading: 'Compare movie showtimes across Kerala',
    intro: 'Find cinema showtimes, compare ticket prices and explore picture and sound formats across Kerala with ShowScout.',
  },
  '/movies': {
    title: 'Movies Showing in Kerala | ShowScout',
    description: 'Browse movies showing across Kerala, explore Malayalam and other language films, and find theatre showtimes.',
    heading: 'Movies showing in Kerala',
    intro: 'Browse films in the current catalogue and choose a movie to compare theatres, showtimes and ticket prices.',
  },
  '/theatres': {
    title: 'Cinema Theatres in Kerala | ShowScout',
    description: 'Explore cinema theatres across Kerala. Compare locations, screen formats, showtimes and ticket prices.',
    heading: 'Find cinema theatres in Kerala',
    intro: 'Explore theatre locations and compare the formats, showtimes and ticket information available for each cinema.',
  },
  '/formats': {
    title: 'IMAX, 4DX & Cinema Formats in Kerala | ShowScout',
    description: 'Learn about cinema picture and sound formats, including IMAX, 4DX, Dolby Atmos and other theatre technologies.',
    heading: 'Compare cinema picture and sound formats',
    intro: 'Understand the picture and sound formats listed by Kerala theatres before choosing your next screening.',
  },
  '/cities': {
    title: 'Kerala Movie Showtimes by City | ShowScout',
    description: 'Choose a Kerala city to browse movies, theatres and available showtimes.',
    heading: 'Browse Kerala cinema by city',
    intro: 'Choose a city to explore its movie catalogue, cinema theatres and available showtimes.',
  },
  '/about': {
    title: 'About ShowScout | Kerala Cinema Discovery',
    description: 'Learn how ShowScout helps moviegoers discover Kerala theatres, compare cinema formats and review showtime information.',
    heading: 'About ShowScout',
    intro: 'ShowScout helps moviegoers explore cinema listings and compare movie-night options across Kerala.',
  },
  '/privacy': {
    title: 'Privacy Policy | ShowScout',
    description: 'Read the ShowScout privacy policy and learn how information is handled when you use the site.',
    heading: 'ShowScout privacy policy',
    intro: 'Review the information ShowScout collects, how it is used and the choices available to you.',
  },
  '/terms': {
    title: 'Terms of Use | ShowScout',
    description: 'Read the terms that apply when using ShowScout cinema discovery and showtime comparison.',
    heading: 'ShowScout terms of use',
    intro: 'Review the terms for using ShowScout movie listings, theatre information and comparison tools.',
  },
  '/data-transparency': {
    title: 'Showtime Data Sources & Freshness | ShowScout',
    description: 'Learn how ShowScout labels cinema data sources, update freshness and demo inventory.',
    heading: 'Showtime data sources and freshness',
    intro: 'Learn how to interpret source labels, update times, prices and availability information on ShowScout.',
  },
  '/alerts': {
    title: 'Showtime Alerts | ShowScout',
    description: 'Manage optional showtime and availability alerts on ShowScout.',
    heading: 'Showtime alerts',
    intro: 'Set a reminder or availability alert for a listed movie showtime.',
    robots: 'noindex,follow',
  },
  '/portal': {
    title: 'Theatre Operator Portal | ShowScout',
    description: 'Operator sign in and show schedule submission for ShowScout.',
    heading: 'ShowScout theatre operator access',
    intro: 'Operator access and schedule submission for participating theatres.',
    robots: 'noindex,follow',
  },
  '/for-theatres': {
    title: 'Theatre Operator Portal | ShowScout',
    description: 'Operator sign in and show schedule submission for ShowScout.',
    heading: 'ShowScout theatre operator access',
    intro: 'Operator access and schedule submission for participating theatres.',
    robots: 'noindex,follow',
  },
};

function cleanPath(pathname) {
  let path = pathname || '/';
  try { path = decodeURIComponent(path); } catch { /* Keep the encoded path if malformed. */ }
  path = path.replace(/\/{2,}/g, '/');
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return path || '/';
}

export function getSeoData(pathname) {
  const path = cleanPath(pathname);
  if (SEO_ROUTES[path]) return { ...SEO_ROUTES[path], path };

  const cityMovie = path.match(/^\/cities\/([^/]+)\/movies\/([^/]+)$/);
  if (cityMovie) {
    const city = cityMovie[1].replace(/-/g, ' ');
    const movie = cityMovie[2].replace(/-/g, ' ');
    const cityTitle = city.replace(/\b\w/g, (char) => char.toUpperCase());
    const movieTitle = movie.replace(/\b\w/g, (char) => char.toUpperCase());
    return {
      path,
      title: `${movieTitle} Showtimes in ${cityTitle} | ShowScout`,
      description: `Find theatres and showtime information for ${movieTitle} in ${cityTitle}, Kerala.`,
      heading: `${movieTitle} showtimes in ${cityTitle}`,
      intro: `Explore theatres and showtime information for ${movieTitle} in ${cityTitle}.`,
    };
  }

  const city = path.match(/^\/cities\/([^/]+)$/);
  if (city) {
    const cityTitle = city[1].replace(/-/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
    return {
      path,
      title: `Movies in ${cityTitle} | Kerala Showtimes | ShowScout`,
      description: `Browse movies, theatres and showtimes in ${cityTitle}, Kerala.`,
      heading: `Movies and theatres in ${cityTitle}`,
      intro: `Browse movie and theatre information for ${cityTitle}, Kerala.`,
    };
  }

  if (/^\/shows\/[^/]+$/.test(path)) {
    return {
      path,
      title: 'Cinema Showtime Details | ShowScout',
      description: 'View theatre, showtime, format and ticket price details for this cinema listing.',
      heading: 'Cinema showtime details',
      intro: 'View the theatre, screening time, picture and sound formats, and ticket price information for this listing.',
    };
  }

  return {
    path,
    title: 'Page Not Found | ShowScout',
    description: 'The ShowScout page you requested could not be found.',
    heading: 'Page not found',
    intro: 'This ShowScout page could not be found. Browse movies, theatres or cinema formats instead.',
    robots: 'noindex,follow',
  };
}

export function updateSeoMetadata(pathname) {
  const seo = getSeoData(pathname);
  const canonicalUrl = `${SITE_URL}${seo.path === '/' ? '/' : seo.path}`;
  document.title = seo.title;

  const setMeta = (key, value, content) => {
    let element = document.head.querySelector(`meta[${key}="${value}"]`);
    if (!element) {
      element = document.createElement('meta');
      element.setAttribute(key, value);
      document.head.append(element);
    }
    element.setAttribute('content', content);
  };

  setMeta('name', 'description', seo.description);
  setMeta('name', 'robots', seo.robots ?? 'index,follow');
  setMeta('property', 'og:type', 'website');
  setMeta('property', 'og:title', seo.title);
  setMeta('property', 'og:description', seo.description);
  setMeta('property', 'og:url', canonicalUrl);
  setMeta('property', 'og:image', `${SITE_URL}/showscout-mark.png`);
  setMeta('name', 'twitter:title', seo.title);
  setMeta('name', 'twitter:description', seo.description);
  setMeta('name', 'twitter:image', `${SITE_URL}/showscout-mark.png`);

  let canonical = document.head.querySelector('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.append(canonical);
  }
  canonical.href = canonicalUrl;

  const pageSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: seo.title,
    description: seo.description,
    url: canonicalUrl,
    inLanguage: 'en-IN',
    isPartOf: { '@type': 'WebSite', name: 'ShowScout', url: `${SITE_URL}/` },
  };
  let schema = document.head.querySelector('#page-structured-data');
  if (!schema) {
    schema = document.createElement('script');
    schema.id = 'page-structured-data';
    schema.type = 'application/ld+json';
    document.head.append(schema);
  }
  schema.textContent = JSON.stringify(pageSchema);
}
