import fs from 'node:fs';
import path from 'node:path';
import { isPathAllowed, assertRobotsAllowed } from './robots.js';
import { extractPinCode, isKeralaEvidence, isNonKeralaLocation, deriveDistrict } from '../models/keralaDistrictMap.js';
import logger from '../lib/logger.js';

export const DISTRICT_ORIGIN = 'https://www.district.in';
export const DISTRICT_HUBS_SITEMAP = 'https://cdn.district.in/sitemap/hubs.xml';
export const DISTRICT_MOVIES_SITEMAP = 'https://cdn.district.in/sitemap/sitemap-movies.xml';
export const DISTRICT_CINEMA_SITEMAP = 'https://cdn.district.in/sitemap/sitemap-cinema-detail-pages.xml';

/**
 * Known Kerala town & district candidates used only as extra probes alongside
 * sitemap discovery (e.g. `wayanad` and `palakkad` exist in sitemap-upcoming-city.xml
 * and serve HTTP 200 `/movies/cinemas-in-*` pages despite missing from
 * sitemap-cinema-city.xml; the four 404 districts are probed too so their status
 * and town-hub alternatives are recorded in kerala_hubs.json).
 */
export const KERALA_EXTRA_HUB_PROBES = [
  'kottayam', 'idukki', 'kasaragod', 'pathanamthitta', 'wayanad', 'palakkad',
  'ernakulam', 'thiruvananthapuram', 'kozhikode', 'thrissur', 'kannur', 'kollam', 'alappuzha', 'malappuram',
  'kochi', 'trivandrum', 'kalpetta', 'mananthavady', 'sultan-bathery',
  'kanhangad', 'cheruvathur', 'pandalam', 'adoor', 'thiruvalla',
  'marayoor', 'thodupuzha', 'munnar', 'kattappana',
  'pala', 'ettumanoor', 'karukachal', 'changanassery', 'vaikom', 'kanjirappally',
  'ottapalam', 'pattambi', 'mannarkkad', 'vadakkencherry', 'kollengode', 'kozhinjampara', 'shoranur',
  'vadakara', 'perambra', 'mukkam', 'kakkattil', 'koyilandy', 'thalassery', 'payyanur', 'mattanur',
  'cherthala', 'kayamkulam', 'mavelikara', 'chengannur', 'haripad',
  'kottarakara', 'punalur', 'karunagappally', 'anchal',
  'varkala', 'attingal', 'neyyattinkara', 'nedumangad',
  'kalady', 'angamaly', 'arakkunnam', 'koothattukulam', 'muvattupuzha', 'kothamangalam', 'north-paravur', 'perumbavoor', 'aluva',
  'chalakudy', 'kunnamkulam', 'guruvayur', 'irinjalakuda', 'kodungallur', 'amballur', 'ashtamichira', 'choondal', 'mala',
  'manjeri', 'perinthalmanna', 'tirur', 'kottakkal', 'ponnani', 'edappal', 'valanchery', 'tanur', 'kondotty', 'pandikkad', 'melattur',
];

const KERALA_TOWN_CANDIDATE_REGEX = new RegExp(
  `\\b(${KERALA_EXTRA_HUB_PROBES.map((s) => s.replace(/-/g, '[- ]?')).join('|')}|perinthalmanna|karukachal|thottilpalam|parappa|nileshwar|payyannur|taliparamba|balussery|thamarassery|feroke|ramanattukara|kalamassery|tripunithura|piravom|chavakkad|wadakkanchery|alathur|chittur|nilambur|paravoor|ranni|konni|kumily|adimali|erattupetta|ponkunnam)\\b`,
  'i',
);

export function parseSitemapXml(xml) {
  const sitemaps = [];
  const urls = [];
  const text = String(xml ?? '');

  for (const match of text.matchAll(/<sitemap>([\s\S]*?)<\/sitemap>/g)) {
    const block = match[1];
    const loc = /<loc>\s*([^<\s]+)\s*<\/loc>/.exec(block)?.[1] ?? null;
    const lastmod = /<lastmod>\s*([^<\s]+)\s*<\/lastmod>/.exec(block)?.[1] ?? null;
    if (loc) sitemaps.push({ loc, lastmod });
  }
  for (const match of text.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const block = match[1];
    const loc = /<loc>\s*([^<\s]+)\s*<\/loc>/.exec(block)?.[1] ?? null;
    const lastmod = /<lastmod>\s*([^<\s]+)\s*<\/lastmod>/.exec(block)?.[1] ?? null;
    if (loc) urls.push({ loc, lastmod });
  }
  // Fallback when bare <loc> tags exist without <url> wrapper
  if (!sitemaps.length && !urls.length) {
    for (const match of text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
      urls.push({ loc: match[1], lastmod: null });
    }
  }
  return { sitemaps, urls };
}

export function extractNextData(html) {
  const match = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(String(html ?? ''));
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

/** Extracts unique cinemas from a District hub page `__NEXT_DATA__` payload. */
export function extractHubCinemas(nextData) {
  const rails = nextData?.props?.pageProps?.data?.serverState?.EDSResponse?.rails;
  if (!Array.isArray(rails)) return [];

  const byId = new Map();
  for (const rail of rails) {
    for (const item of rail?.items || []) {
      const cinema = item?.ItemDetails?.CinemaData;
      if (!cinema?.cinema_id) continue;
      const id = String(cinema.cinema_id);
      if (byId.has(id)) continue;
      const lat = Number(cinema.lat);
      const lon = Number(cinema.lon);
      byId.set(id, {
        id,
        name: String(cinema.cinema_name || '').trim(),
        address: cinema.address ? String(cinema.address).trim() : null,
        chain: cinema.chain ? String(cinema.chain).trim() : null,
        cityId: cinema.p_city_id ?? null,
        latitude: Number.isFinite(lat) ? lat : null,
        longitude: Number.isFinite(lon) ? lon : null,
      });
    }
  }
  return [...byId.values()];
}

/** Extracts any public pagination links from a hub page (`rel="next"`, `?` disallowed by robots). */
export function extractHubPaginationUrls(html, currentUrl, robots) {
  const found = new Set();
  const text = String(html ?? '');
  for (const match of text.matchAll(/<a[^>]+href="([^"]+)"[^>]*>/gi)) {
    const href = match[1];
    if (!href || !/cinemas-in-/i.test(href)) continue;
    try {
      const resolved = new URL(href, currentUrl).toString();
      if (resolved !== currentUrl && (!robots || isPathAllowed(resolved, robots.rules))) {
        found.add(resolved);
      }
    } catch {
      // ignore invalid href
    }
  }
  return [...found];
}

/** Extracts hub metadata (hub coordinates, city name, state evidence) from hub `__NEXT_DATA__`. */
export function extractHubMetadata(nextData, fallbackSlug) {
  const data = nextData?.props?.pageProps?.data;
  const reqCfg = data?.footerSeoData?.items?.[0]?.configs?.city?.req_configs ?? null;
  const placeholder = data?.footerSeoData?.items?.[0]?.configs?.city?.place_holder_data?.[0] ?? null;
  const lat = Number(reqCfg?.lat);
  const lng = Number(reqCfg?.long);
  const name = String(placeholder?.name || data?.cityName || fallbackSlug || '').trim();
  const cityId = reqCfg?.city_id ? String(reqCfg.city_id) : null;
  return {
    name,
    cityKey: reqCfg?.city_key || data?.cityName || fallbackSlug,
    cityId,
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
  };
}

/** Decides whether a hub page belongs to Kerala from its coordinates, addresses, or state. */
export function classifyHubPageAsKerala({ hubMeta, cinemas }) {
  const hasHubCoords = Number.isFinite(hubMeta?.lat) && Number.isFinite(hubMeta?.lng);
  const hubInKerala = hasHubCoords ? isKeralaEvidence({ lat: hubMeta.lat, lng: hubMeta.lng }) : false;

  const keralaCinemas = (cinemas || []).filter((c) => {
    const pin = extractPinCode(c.address);
    return !isNonKeralaLocation({ address: c.address, pin, lat: c.latitude, lng: c.longitude }) &&
      isKeralaEvidence({ address: c.address, pin, lat: c.latitude, lng: c.longitude });
  });

  if (hasHubCoords) {
    if (hubInKerala && (!cinemas?.length || keralaCinemas.length > 0)) {
      const nonKeralaCount = (cinemas?.length || 0) - keralaCinemas.length;
      if (cinemas?.length >= 3 && nonKeralaCount > keralaCinemas.length && keralaCinemas.length / cinemas.length <= 0.25) {
        return {
          isKerala: false,
          evidence: `non_kerala_hub_majority(${keralaCinemas.length}/${cinemas.length} in Kerala)`,
          keralaCinemaCount: keralaCinemas.length,
        };
      }
      return {
        isKerala: true,
        evidence: keralaCinemas.length ? 'coordinates+cinema_addresses' : 'hub_coordinates',
        keralaCinemaCount: keralaCinemas.length,
      };
    }
    return {
      isKerala: false,
      evidence: `non_kerala_coordinates(${hubMeta.lat?.toFixed(3)},${hubMeta.lng?.toFixed(3)}, keralaCinemas=${keralaCinemas.length})`,
      keralaCinemaCount: keralaCinemas.length,
    };
  }

  if (keralaCinemas.length > 0 && keralaCinemas.length >= Math.ceil((cinemas?.length || 1) / 2)) {
    return {
      isKerala: true,
      evidence: 'cinema_addresses_majority_kerala',
      keralaCinemaCount: keralaCinemas.length,
    };
  }

  return {
    isKerala: false,
    evidence: cinemas?.length ? 'non_kerala_cinemas' : 'empty_hub',
    keralaCinemaCount: keralaCinemas.length,
  };
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, payload) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, filePath);
}

/**
 * Discovers every Kerala hub from District's public sitemaps (`hubs.xml` + `sitemap-movies.xml`)
 * and verifies each candidate hub from its page's state/address/coordinates.
 */
export async function discoverKeralaHubs({
  http,
  robots,
  hubsFile,
  classificationCacheFile,
  onlySlugs = [],
  fullRescan = false,
  nonKeralaCacheDays = 14,
} = {}) {
  const discoveredAt = new Date().toISOString();
  const date = discoveredAt.slice(0, 10);
  const sitemapsRead = [];
  const listedSitemaps = new Set(robots?.sitemaps || []);

  // 1. Read hubs.xml & sitemap-movies.xml (listed in robots.txt)
  const fetchSitemap = async (url) => {
    const res = await http.fetchText(url, { accept: 'application/xml,text/xml,*/*' });
    sitemapsRead.push({ url, status: res.status, cached: Boolean(res.cached) });
    return parseSitemapXml(res.text);
  };

  let hubsIndex = { sitemaps: [], urls: [] };
  if (!listedSitemaps.size || listedSitemaps.has(DISTRICT_HUBS_SITEMAP)) {
    try {
      hubsIndex = await fetchSitemap(DISTRICT_HUBS_SITEMAP);
      for (const child of hubsIndex.sitemaps) {
        await fetchSitemap(child.loc).catch((err) => logger.warn('hubs.child.failed', { url: child.loc, message: err.message }));
      }
    } catch (err) {
      logger.warn('sitemap.hubs.failed', { message: err.message });
    }
  }

  let moviesIndex = { sitemaps: [], urls: [] };
  try {
    moviesIndex = await fetchSitemap(DISTRICT_MOVIES_SITEMAP);
  } catch (err) {
    logger.warn('sitemap.movies.failed', { message: err.message });
  }

  const childByName = new Map();
  for (const child of moviesIndex.sitemaps) {
    childByName.set(path.basename(new URL(child.loc).pathname), child.loc);
  }

  const cinemaCityUrl = childByName.get('sitemap-cinema-city.xml') || 'https://cdn.district.in/sitemap/sitemap-cinema-city.xml';
  const moviesCityUrl = childByName.get('sitemap-movies-city.xml') || 'https://cdn.district.in/sitemap/sitemap-movies-city.xml';
  const upcomingCityUrl = childByName.get('sitemap-upcoming-city.xml') || 'https://cdn.district.in/sitemap/sitemap-upcoming-city.xml';
  const cinemaDetailUrl = childByName.get('sitemap-cinema-detail-pages.xml') || DISTRICT_CINEMA_SITEMAP;

  const [cinemaCityParsed, moviesCityParsed, upcomingCityParsed, cinemaDetailParsed] = await Promise.all([
    fetchSitemap(cinemaCityUrl).catch(() => ({ urls: [] })),
    fetchSitemap(moviesCityUrl).catch(() => ({ urls: [] })),
    fetchSitemap(upcomingCityUrl).catch(() => ({ urls: [] })),
    fetchSitemap(cinemaDetailUrl).catch(() => ({ urls: [] })),
  ]);

  const cinemaUrls = new Map();
  for (const entry of cinemaDetailParsed.urls) {
    const idMatch = /-CD(\d+)$/.exec(entry.loc);
    if (idMatch) cinemaUrls.set(idMatch[1], entry.loc);
  }

  const sitemapSlugs = new Map(); // slug -> { sources: [], lastmod }
  const addCandidate = (slug, source, lastmod = null) => {
    const clean = String(slug || '').trim().toLowerCase();
    if (!clean) return;
    if (!sitemapSlugs.has(clean)) sitemapSlugs.set(clean, { sources: new Set(), lastmod });
    const item = sitemapSlugs.get(clean);
    item.sources.add(source);
    if (lastmod && (!item.lastmod || lastmod > item.lastmod)) item.lastmod = lastmod;
  };

  for (const entry of cinemaCityParsed.urls) {
    const m = /\/movies\/cinemas-in-([^/?#]+)$/.exec(entry.loc);
    if (m) addCandidate(m[1], 'sitemap-cinema-city', entry.lastmod);
  }
  for (const entry of moviesCityParsed.urls) {
    const m = /\/movies\/([^/?#]+)-movie-tickets$/.exec(entry.loc);
    if (m) addCandidate(m[1], 'sitemap-movies-city', entry.lastmod);
  }
  for (const entry of upcomingCityParsed.urls) {
    const m = /\/movies\/upcoming-movies-in-([^/?#]+)$/.exec(entry.loc);
    if (m && KERALA_TOWN_CANDIDATE_REGEX.test(m[1])) {
      addCandidate(m[1], 'sitemap-upcoming-city', entry.lastmod);
    }
  }
  for (const probe of KERALA_EXTRA_HUB_PROBES) {
    addCandidate(probe, 'kerala-district-town-probe');
  }

  const cache = classificationCacheFile
    ? readJsonSafe(classificationCacheFile, { version: 1, entries: {} })
    : { version: 1, entries: {} };
  const entries = cache.entries || {};
  const maxCacheAgeMs = nonKeralaCacheDays * 86_400_000;
  const nowMs = Date.now();

  const targetSlugs = onlySlugs.length
    ? onlySlugs.map((s) => String(s).trim().toLowerCase()).filter(Boolean)
    : [...sitemapSlugs.keys()].sort();

  const keralaHubs = [];
  const failedHubs = [];
  const fourZeroFourProbes = [];
  let nonKeralaCachedCount = 0;

  for (const slug of targetSlugs) {
    const meta = sitemapSlugs.get(slug);
    const cached = entries[slug];
    const cacheFresh =
      !fullRescan &&
      !onlySlugs.length &&
      cached &&
      cached.checkedAt &&
      nowMs - Date.parse(cached.checkedAt) < maxCacheAgeMs &&
      (!meta?.lastmod || !cached.lastmod || cached.lastmod >= meta.lastmod);

    // Non-Kerala slugs verified recently don't need re-fetching on every run;
    // Kerala hubs and 404/uncached/new slugs are always fetched.
    if (cacheFresh && cached.isKerala === false) {
      nonKeralaCachedCount += 1;
      if (cached.status === 404 && ['kottayam', 'idukki', 'kasaragod', 'pathanamthitta'].includes(slug)) {
        fourZeroFourProbes.push({ slug, url: `${DISTRICT_ORIGIN}/movies/cinemas-in-${slug}`, status: 404, cached: true });
      }
      continue;
    }

    const hubUrl = `${DISTRICT_ORIGIN}/movies/cinemas-in-${slug}`;
    try {
      assertRobotsAllowed(hubUrl, robots);
      const res = await http.fetchText(hubUrl, {
        beforeRequest: (u) => assertRobotsAllowed(u, robots),
      });
      const nextData = extractNextData(res.text);
      const hubMeta = extractHubMetadata(nextData, slug);
      const initialCinemas = extractHubCinemas(nextData);
      const cinemaMap = new Map(initialCinemas.map((c) => [c.id, c]));

      // Follow any public pagination links on the hub page if present
      const pageUrls = extractHubPaginationUrls(res.text, hubUrl, robots).filter(
        (u) => /cinemas-in-[^/]+\/\d+/.test(u) || /page/i.test(u),
      );
      for (const pageUrl of pageUrls) {
        const extraRes = await http.fetchText(pageUrl, {
          beforeRequest: (u) => assertRobotsAllowed(u, robots),
        }).catch(() => null);
        if (extraRes?.text) {
          for (const c of extractHubCinemas(extractNextData(extraRes.text))) {
            if (!cinemaMap.has(c.id)) cinemaMap.set(c.id, c);
          }
        }
      }

      const cinemas = [...cinemaMap.values()];
      const classification = classifyHubPageAsKerala({ hubMeta, cinemas });

      entries[slug] = {
        slug,
        status: res.status,
        isKerala: classification.isKerala,
        evidence: classification.evidence,
        name: hubMeta.name,
        cityId: hubMeta.cityId,
        lat: hubMeta.lat,
        lng: hubMeta.lng,
        cinemasCount: cinemas.length,
        lastmod: meta?.lastmod || null,
        checkedAt: new Date().toISOString(),
      };

      if (classification.isKerala) {
        const cinemasWithUrls = cinemas.map((c) => {
          const districtInfo = deriveDistrict({
            address: c.address || '',
            name: c.name,
            lat: c.latitude,
            lng: c.longitude,
          });
          return {
            ...c,
            sourceUrl: cinemaUrls.get(c.id) || null,
            derivedDistrict: districtInfo.district,
            districtConfidence: districtInfo.confidence,
            pin: districtInfo.pin,
          };
        });
        keralaHubs.push({
          slug,
          name: hubMeta.name,
          cityId: hubMeta.cityId,
          url: hubUrl,
          lat: hubMeta.lat,
          lng: hubMeta.lng,
          stateEvidence: classification.evidence,
          sources: meta ? [...meta.sources] : ['manual'],
          cinemasListed: cinemasWithUrls.length,
          cinemas: cinemasWithUrls,
          fetchedAt: new Date().toISOString(),
        });
      }
    } catch (error) {
      if (error?.name === 'RepeatedBlockError') throw error;
      const status = error?.status ?? null;
      if (status === 404 || status === 410) {
        entries[slug] = {
          slug,
          status,
          isKerala: false,
          evidence: `http_${status}`,
          lastmod: meta?.lastmod || null,
          checkedAt: new Date().toISOString(),
        };
        fourZeroFourProbes.push({ slug, url: hubUrl, status, cached: false });
      } else {
        failedHubs.push({ slug, url: hubUrl, status, error: error.message });
      }
    }
  }

  if (classificationCacheFile) {
    writeJsonAtomic(classificationCacheFile, { version: 1, updatedAt: new Date().toISOString(), entries });
  }

  // Cross-reference cinemaUrls for Kerala town URLs not yet seen under any hub
  const seenCinemaIds = new Set(keralaHubs.flatMap((h) => h.cinemas.map((c) => c.id)));
  const extraSitemapCinemaUrls = [];
  for (const [cinemaId, url] of cinemaUrls) {
    if (seenCinemaIds.has(cinemaId)) continue;
    const slugPart = url.replace(/^https:\/\/www\.district\.in\/movies\//, '').replace(/-CD\d+$/, '');
    if (KERALA_TOWN_CANDIDATE_REGEX.test(slugPart)) {
      extraSitemapCinemaUrls.push({ cinemaId, url });
    }
  }

  const hubsReport = {
    date,
    discoveredAt,
    sitemapsRead,
    totalSitemapSlugs: sitemapSlugs.size,
    cinemaDetailSitemapCount: cinemaUrls.size,
    keralaHubCount: keralaHubs.length,
    nonKeralaCachedCount,
    fourZeroFourProbes,
    failedHubs,
    extraSitemapCinemaUrlsCount: extraSitemapCinemaUrls.length,
    hubs: keralaHubs.map((h) => ({
      slug: h.slug,
      name: h.name,
      cityId: h.cityId,
      url: h.url,
      lat: h.lat,
      lng: h.lng,
      stateEvidence: h.stateEvidence,
      sources: h.sources,
      cinemasListed: h.cinemasListed,
      cinemas: h.cinemas.map((c) => ({
        id: c.id,
        name: c.name,
        address: c.address,
        pin: c.pin,
        lat: c.latitude,
        lng: c.longitude,
        derivedDistrict: c.derivedDistrict,
        districtConfidence: c.districtConfidence,
        sourceUrl: c.sourceUrl,
      })),
    })),
  };

  if (hubsFile) {
    writeJsonAtomic(hubsFile, hubsReport);
  }

  return {
    hubsReport,
    keralaHubs,
    failedHubs,
    cinemaUrls,
    extraSitemapCinemaUrls,
  };
}
