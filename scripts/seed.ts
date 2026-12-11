import fs from 'node:fs';
import path from 'node:path';
import { translateAddressMl, translateTheatreNameMl } from './theatre-ml';

interface RawCity {
  city_slug: string;
  city_name: string;
  district: string;
}

interface RawTheatre {
  theatre_id: string;
  name: string;
  primary_city_slug?: string;
  city_slug?: string;
  address?: string;
  latitude?: number | null;
  longitude?: number | null;
  screen_count?: number | null;
  amenities?: string[];
  supported_formats?: string[];
}

interface RawMovie {
  movie_id: string;
  title: string;
  languages?: string[];
  genres?: string[];
  cbfc_rating?: string | null;
  runtime_minutes?: number | null;
  release_date?: string | null;
  review_rating?: string | null;
  likes_text?: string | null;
  synopsis?: string | null;
  poster_url?: string | null;
}

interface RawShowtime {
  show_id: string;
  date: string;
  show_time: string;
  theatre_id: string;
  movie_id: string;
  language?: string;
  screen_format?: string;
  audio_projection_tags?: string[];
  screen_name?: string | null;
  price_min?: number | null;
  price_max?: number | null;
  booking_urls?: Record<string, string | undefined>;
  scraped_at?: string;
}

interface RawDataset {
  cities: RawCity[];
  theatres: RawTheatre[];
  movies: RawMovie[];
  showtimes: RawShowtime[];
}

const CITY_MALAYALAM: Record<string, string> = {
  // Alappuzha
  alappuzha: 'ആലപ്പുഴ',
  chengannur: 'ചെങ്ങന്നൂർ',
  cherthala: 'ചേർത്തല',
  haripad: 'ഹരിപ്പാട്',
  kayamkulam: 'കായംകുളം',
  mavelikkara: 'മാവേലിക്കര',
  // Ernakulam
  aluva: 'ആലുവ',
  angamaly: 'അങ്കമാലി',
  ernakulam: 'എറണാകുളം',
  kochi: 'കൊച്ചി',
  koothattukulam: 'കൂത്താട്ടുകുളം',
  kothamangalam: 'കോതമംഗലം',
  maradu: 'മരട്',
  muvattupuzha: 'മൂവാറ്റുപുഴ',
  'north-paravur': 'വടക്കൻ പറവൂർ',
  perumbavoor: 'പെരുമ്പാവൂർ',
  piravom: 'പിറവം',
  // Idukki
  idukki: 'ഇടുക്കി',
  kattappana: 'കട്ടപ്പന',
  munnar: 'മൂന്നാർ',
  thodupuzha: 'തൊടുപുഴ',
  // Kannur
  iritty: 'ഇരിട്ടി',
  kannur: 'കണ്ണൂർ',
  payyanur: 'പയ്യന്നൂർ',
  taliparamba: 'തളിപ്പറമ്പ്',
  thalassery: 'തലശ്ശേരി',
  // Kasaragod
  kanhangad: 'കാഞ്ഞങ്ങാട്',
  kasaragod: 'കാസർകോട്',
  // Kollam
  kollam: 'കൊല്ലം',
  kottarakkara: 'കൊട്ടാരക്കര',
  paravur: 'പരവൂർ',
  punalur: 'പുനലൂർ',
  // Kottayam
  changanassery: 'ചങ്ങനാശ്ശേരി',
  kottayam: 'കോട്ടയം',
  pala: 'പാലാ',
  // Kozhikode
  feroke: 'ഫറോക്ക്',
  kozhikode: 'കോഴിക്കോട്',
  kunnamangalam: 'കുന്ദമംഗലം',
  mukkam: 'മുക്കം',
  ramanattukara: 'രാമനാട്ടുകര',
  thamarassery: 'താമരശ്ശേരി',
  vadakara: 'വടകര',
  // Malappuram
  kondotty: 'കൊണ്ടോട്ടി',
  kottakkal: 'കോട്ടയ്ക്കൽ',
  malappuram: 'മലപ്പുറം',
  manjeri: 'മഞ്ചേരി',
  nilambur: 'നിലമ്പൂർ',
  parappanangadi: 'പരപ്പനങ്ങാടി',
  perinthalmanna: 'പെരിന്തൽമണ്ണ',
  ponnani: 'പൊന്നാനി',
  tanur: 'താനൂർ',
  tirur: 'തിരൂർ',
  valanchery: 'വളാഞ്ചേരി',
  // Palakkad
  mannarkkad: 'മണ്ണാർക്കാട്',
  ottapalam: 'ഒറ്റപ്പാലം',
  palakkad: 'പാലക്കാട്',
  pattambi: 'പട്ടാമ്പി',
  shoranur: 'ഷൊർണൂർ',
  // Pathanamthitta
  pandalam: 'പന്തളം',
  pathanamthitta: 'പത്തനംതിട്ട',
  thiruvalla: 'തിരുവല്ല',
  // Thiruvananthapuram
  attingal: 'ആറ്റിങ്ങൽ',
  nedumangad: 'നെടുമങ്ങാട്',
  neyyattinkara: 'നെയ്യാറ്റിൻകര',
  'thiruvananthapuram-trivandrum': 'തിരുവനന്തപുരം',
  thiruvananthapuram: 'തിരുവനന്തപുരം',
  varkala: 'വർക്കല',
  // Thrissur
  chalakudy: 'ചാലക്കുടി',
  guruvayur: 'ഗുരുവായൂർ',
  irinjalakuda: 'ഇരിങ്ങാലക്കുട',
  kodungallur: 'കൊടുങ്ങല്ലൂർ',
  kunnamkulam: 'കുന്നംകുളം',
  thrissur: 'തൃശ്ശൂർ',
  // Wayanad
  kalpetta: 'കൽപ്പറ്റ',
  mananthavady: 'മാനന്തവാടി',
  'sulthan-bathery': 'സുൽത്താൻ ബത്തേരി',
  wayanad: 'വയനാട്',
};

const MOVIE_MALAYALAM: Record<string, string> = {
  'aot-aakasamlo-oka-tara': 'എ.ഒ.ടി - ആകാശംലോ ഒക താര',
  'america-aavi': 'അമേരിക്ക ആവി',
  annamalai: 'അണ്ണാമലൈ',
  'annamalai-1992': 'അണ്ണാമലൈ (1992)',
  arivu: 'അറിവ്',
  'avengers-doomsday': 'അവഞ്ചേഴ്സ്: ഡൂംസ്ഡേ',
  'band-of-brothers': 'ബാൻഡ് ഓഫ് ബ്രദേഴ്സ്',
  bouma: 'ബൗമ',
  'club-kid': 'ക്ലബ് കിഡ്',
  'cosmic-samson': 'കോസ്മിക് സാംസൺ',
  dune: 'ഡ്യൂൺ',
  'dune-part-one-2021': 'ഡ്യൂൺ: പാർട്ട് വൺ (2021)',
  'dune-part-three': 'ഡ്യൂൺ: പാർട്ട് ത്രീ',
  'dune-part-two': 'ഡ്യൂൺ: പാർട്ട് ടു',
  'dune-part-two-2024': 'ഡ്യൂൺ: പാർട്ട് ടു (2024)',
  eetha: 'ഈത',
  'ganesh-dust-to-stardust': 'ഗണേഷ്: ഡസ്റ്റ് ടു സ്റ്റാർഡസ്റ്റ്',
  'geng-gila-gila': 'ഗെങ് ഗില ഗില',
  'gentleman-tamil': 'ജന്റിൽമാൻ (തമിഴ്)',
  'ghar-no-666': 'ഘർ നമ്പർ 666',
  'godzilla-minus-zero': 'ഗോഡ്സില്ല മൈനസ് സീറോ',
  'hail-mary': 'ഹെയ്ൽ മേരി',
  'kabhi-khushi-kabhie-gham': 'കഭി ഖുഷി കഭി ഗം',
  'kabhi-khushi-kabhie-gham-2001': 'കഭി ഖുഷി കഭി ഗം (2001)',
  'maatrubhumi-may-war-rest-in-peace': 'മാതൃഭൂമി',
  'magic-magic-moment': 'മാജിക് മാജിക് മൊമെന്റ്',
  'magic-moment': 'മാജിക് മൊമെന്റ്',
  'makkal-kaavalan': 'മക്കൾ കാവലൻ',
  'many-many-happy-returns': 'മെനി മെനി ഹാപ്പി റിട്ടേൺസ്',
  'mayan-beyond-the-shadows': 'മായൻ: ബിയോണ്ട് ദ ഷാഡോസ്',
  'mr-mrs-grey': 'മിസ്റ്റർ & മിസിസ് ഗ്രേ',
  'mr-bhaarath': 'മിസ്റ്റർ ഭാരത്',
  'munnabhai-m-b-b-s': 'മുന്നാഭായ് എം.ബി.ബി.എസ്.',
  'munnabhai-m-b-b-s-2003': 'മുന്നാഭായ് എം.ബി.ബി.എസ്. (2003)',
  'o-m-operation-mole': 'ഓപ്പറേഷൻ മോൾ',
  'pathira-kurukkan': 'പാതിരാ കുറുക്കൻ',
  'pathira-kutukkan': 'പാതിരാ കുതുക്കൻ',
  pinnale: 'പിന്നാലെ',
  prempaatta: 'പ്രേമപാട്ട',
  pyaade: 'പ്യാദേ',
  ramayana: 'രാമായണ',
  'reason-chapter-one': 'റീസൺ: ചാപ്റ്റർ വൺ',
  sangarabharanam: 'ശങ്കരാഭരണം',
  sankarabharanam: 'ശങ്കരാഭരണം',
  sidhu: 'സിദ്ധു',
  'the-hunger-games-sunrise-on-the-reaping': 'ദ ഹംഗർ ഗെയിംസ്: സൺറൈസ് ഓൺ ദ റീപ്പിംഗ്',
  'the-weight': 'ദ വെയിറ്റ്',
  thevar: 'തേവർ',
  train: 'ട്രെയിൻ',
  vrushakarma: 'വൃഷകർമ്മ',
  'you-can-see-everything': 'യു കാൻ സീ എവരിതിംഗ്',
};

const SOURCE_META: Record<string, { slug: string; name: string; baseUrl: string }> = {
  bookmyshow: { slug: 'bms', name: 'BookMyShow', baseUrl: 'https://in.bookmyshow.com' },
  district: { slug: 'district', name: 'District', baseUrl: 'https://www.district.in' },
  movieclicks: { slug: 'movieclicks', name: 'MovieClicks', baseUrl: 'https://movieclicks.in' },
};

function sqlString(value: string | null | undefined): string {
  if (value == null) return 'NULL';
  return `'${String(value).replace(/'/g, "''")}'`;
}

function sqlNum(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return 'NULL';
  return String(value);
}

function sqlInt(value: number | null | undefined, fallback = 0): string {
  if (value == null || !Number.isFinite(value)) return String(fallback);
  return String(Math.round(value));
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function parseIstToUtcIso(dateStr: string, timeStr: string): string {
  // Expected dateStr: "2026-12-11", timeStr: "01:00 PM"
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) {
    return `${dateStr}T12:00:00.000Z`;
  }
  let hour = Number.parseInt(match[1], 10);
  const minute = Number.parseInt(match[2], 10);
  const period = match[3].toUpperCase();

  if (period === 'PM' && hour !== 12) hour += 12;
  if (period === 'AM' && hour === 12) hour = 0;

  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const istDate = new Date(`${dateStr}T${hh}:${mm}:00+05:30`);
  if (Number.isNaN(istDate.getTime())) {
    return `${dateStr}T12:00:00.000Z`;
  }
  return istDate.toISOString();
}

function inferStatus(
  releaseDate: string | null | undefined,
): 'now_showing' | 'coming_soon' | 're_release' {
  if (!releaseDate) return 'now_showing';
  const released = new Date(`${releaseDate}T00:00:00Z`);
  if (Number.isNaN(released.getTime())) return 'now_showing';
  const today = new Date('2026-12-11T00:00:00Z');
  if (released > today) return 'coming_soon';
  const yearDiff = today.getUTCFullYear() - released.getUTCFullYear();
  if (yearDiff >= 2) return 're_release';
  return 'now_showing';
}

function findDatasetPath(): string {
  const candidates = [
    path.resolve(process.cwd(), 'kerala_seats_2026-12-11_all (1).json'),
    path.resolve(process.cwd(), 'data', 'kerala_seats.json'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error('Could not find kerala_seats_2026-12-11_all (1).json in workspace root.');
}

function main() {
  const datasetPath = findDatasetPath();
  console.log(`Reading dataset from: ${datasetPath}`);
  const raw = JSON.parse(fs.readFileSync(datasetPath, 'utf8')) as RawDataset;

  const outDir = path.resolve(process.cwd(), 'drizzle');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'seed.sql');

  const lines: string[] = [
    '-- Auto-generated by scripts/seed.ts from local Kerala dataset.',
    '-- Re-runnable: clears existing rows in FK-safe order then inserts.',
    'DELETE FROM show_prices;',
    'DELETE FROM shows;',
    'DELETE FROM screens;',
    'DELETE FROM booking_sources;',
    'DELETE FROM movies;',
    'DELETE FROM theatres;',
    'DELETE FROM cities;',
  ];

  // 1. Booking sources
  const sourceIdByKey = new Map<string, number>();
  let sourceId = 1;
  for (const [key, meta] of Object.entries(SOURCE_META)) {
    sourceIdByKey.set(key, sourceId);
    lines.push(
      `INSERT INTO booking_sources (id, slug, name, base_url) VALUES (${sourceId}, ${sqlString(meta.slug)}, ${sqlString(meta.name)}, ${sqlString(meta.baseUrl)});`,
    );
    sourceId++;
  }

  // 2. Cities (deduplicated by slug)
  const cityIdBySlug = new Map<string, number>();
  let cityId = 1;
  for (const city of raw.cities) {
    const slug = city.city_slug.trim().toLowerCase();
    if (!slug || cityIdBySlug.has(slug)) continue;
    cityIdBySlug.set(slug, cityId);
    const nameMl = CITY_MALAYALAM[slug] ?? null;
    lines.push(
      `INSERT INTO cities (id, slug, name, name_ml, district) VALUES (${cityId}, ${sqlString(slug)}, ${sqlString(city.city_name.trim())}, ${sqlString(nameMl)}, ${sqlString((city.district || city.city_name).trim())});`,
    );
    cityId++;
  }

  // Ensure default "kochi" exists
  if (!cityIdBySlug.has('kochi')) {
    cityIdBySlug.set('kochi', cityId);
    lines.push(
      `INSERT INTO cities (id, slug, name, name_ml, district) VALUES (${cityId}, 'kochi', 'Kochi', 'കൊച്ചി', 'Ernakulam');`,
    );
    cityId++;
  }

  // 3. Theatres (deduplicated by theatre_id and unique slug)
  const theatreIdByRawId = new Map<string, number>();
  const usedTheatreSlugs = new Set<string>();
  let theatreId = 1;
  for (const t of raw.theatres) {
    if (!t.theatre_id || theatreIdByRawId.has(t.theatre_id)) continue;
    const rawCitySlug = (t.primary_city_slug || t.city_slug || 'kochi').trim().toLowerCase();
    const mappedCityId = cityIdBySlug.get(rawCitySlug) ?? cityIdBySlug.get('kochi') ?? 1;
    let slug = slugify(`${t.name}-${t.theatre_id}`);
    if (usedTheatreSlugs.has(slug)) {
      slug = `${slug}-${theatreId}`;
    }
    usedTheatreSlugs.add(slug);
    theatreIdByRawId.set(t.theatre_id, theatreId);

    const amenities = Array.isArray(t.amenities) ? t.amenities.filter(Boolean) : [];
    const address = (t.address || `${t.name}, Kerala`).trim();
    const screensCount = Math.max(1, Math.round(t.screen_count ?? 1));
    const nameMl = translateTheatreNameMl(t.name.trim());
    const addressMl = translateAddressMl(address);

    lines.push(
      `INSERT INTO theatres (id, slug, name, name_ml, city_id, address, address_ml, lat, lng, screens_count, amenities) VALUES (${theatreId}, ${sqlString(slug)}, ${sqlString(t.name.trim())}, ${sqlString(nameMl)}, ${mappedCityId}, ${sqlString(address)}, ${sqlString(addressMl)}, ${sqlNum(t.latitude)}, ${sqlNum(t.longitude)}, ${screensCount}, ${sqlString(JSON.stringify(amenities))});`,
    );
    theatreId++;
  }

  // 4. Movies (deduplicated by movie_id and unique slug)
  const movieIdByRawId = new Map<string, number>();
  const usedMovieSlugs = new Set<string>();
  let movieId = 1;
  for (const m of raw.movies) {
    if (!m.movie_id || movieIdByRawId.has(m.movie_id)) continue;
    let slug = slugify(m.movie_id);
    if (!slug || usedMovieSlugs.has(slug)) {
      slug = `${slug || 'movie'}-${movieId}`;
    }
    usedMovieSlugs.add(slug);
    movieIdByRawId.set(m.movie_id, movieId);

    const languages = Array.isArray(m.languages) ? m.languages.filter(Boolean) : ['Malayalam'];
    const status = inferStatus(m.release_date);
    const defaultSynopsis =
      m.synopsis?.trim() ||
      (Array.isArray(m.genres) && m.genres.length > 0
        ? m.genres.join(' · ')
        : 'Now screening across theatres in Kerala.');

    const rating = m.review_rating?.trim() || m.likes_text?.trim() || null;
    const baseTitleSlug = slugify(m.title);
    const titleMl = MOVIE_MALAYALAM[baseTitleSlug]?.normalize('NFC') ?? null;

    lines.push(
      `INSERT INTO movies (id, slug, title, title_ml, tmdb_id, poster_url, runtime_min, certificate, status, release_date, languages, rating, synopsis) VALUES (${movieId}, ${sqlString(slug)}, ${sqlString(m.title.trim())}, ${sqlString(titleMl)}, NULL, ${sqlString(m.poster_url ?? null)}, ${m.runtime_minutes != null ? sqlInt(m.runtime_minutes) : 'NULL'}, ${sqlString(m.cbfc_rating ?? null)}, ${sqlString(status)}, ${sqlString(m.release_date ?? null)}, ${sqlString(JSON.stringify(languages))}, ${sqlString(rating)}, ${sqlString(defaultSynopsis)});`,
    );
    movieId++;
  }

  // 5. Screens (derived uniquely from theatre + screen_name)
  const screenIdByKey = new Map<string, number>();
  let screenId = 1;
  const screenFormats = new Map<string, Set<string>>();

  for (const s of raw.showtimes) {
    const mappedTheatreId = theatreIdByRawId.get(s.theatre_id);
    if (!mappedTheatreId) continue;
    const screenName = (s.screen_name || 'Screen 1').trim();
    const key = `${mappedTheatreId}::${screenName}`;
    if (!screenFormats.has(key)) {
      screenFormats.set(key, new Set<string>());
    }
    const formatSet = screenFormats.get(key) ?? new Set<string>();
    screenFormats.set(key, formatSet);
    if (s.screen_format) formatSet.add(s.screen_format.trim());
    if (Array.isArray(s.audio_projection_tags)) {
      for (const tag of s.audio_projection_tags) {
        if (tag?.trim()) formatSet.add(tag.trim());
      }
    }
  }

  for (const [key, formats] of screenFormats.entries()) {
    const [tidStr, ...nameParts] = key.split('::');
    const tid = Number.parseInt(tidStr, 10);
    const name = nameParts.join('::');
    screenIdByKey.set(key, screenId);
    lines.push(
      `INSERT INTO screens (id, theatre_id, name, formats) VALUES (${screenId}, ${tid}, ${sqlString(name)}, ${sqlString(JSON.stringify([...formats]))});`,
    );
    screenId++;
  }

  // 6. Shows and Show Prices
  let showId = 1;
  let priceId = 1;
  const nowIso = new Date().toISOString();

  for (const s of raw.showtimes) {
    const mappedTheatreId = theatreIdByRawId.get(s.theatre_id);
    const mappedMovieId = movieIdByRawId.get(s.movie_id);
    if (!mappedTheatreId || !mappedMovieId) continue;

    const screenName = (s.screen_name || 'Screen 1').trim();
    const mappedScreenId = screenIdByKey.get(`${mappedTheatreId}::${screenName}`);
    if (!mappedScreenId) continue;

    const startsAtUtc = parseIstToUtcIso(s.date, s.show_time);
    const language = (s.language || 'Malayalam').trim();
    const audioTag = s.audio_projection_tags?.[0]?.trim();
    const baseFormat = (s.screen_format || '2D').trim();
    const format = audioTag ? `${baseFormat} · ${audioTag}` : baseFormat;
    const updatedAt = s.scraped_at || nowIso;

    lines.push(
      `INSERT INTO shows (id, movie_id, screen_id, starts_at, language, format, updated_at) VALUES (${showId}, ${mappedMovieId}, ${mappedScreenId}, ${sqlString(startsAtUtc)}, ${sqlString(language)}, ${sqlString(format)}, ${sqlString(updatedAt)});`,
    );

    const minPrice = Math.max(0, Math.round(s.price_min ?? s.price_max ?? 180));
    const maxPrice = Math.max(minPrice, Math.round(s.price_max ?? minPrice));
    const bookingUrls = s.booking_urls ?? {};
    const urlEntries = Object.entries(bookingUrls).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].length > 0,
    );

    if (urlEntries.length > 0) {
      let idx = 0;
      for (const [sourceKey, bookingUrl] of urlEntries) {
        const mappedSourceId = sourceIdByKey.get(sourceKey.toLowerCase());
        if (!mappedSourceId) continue;
        // If multiple sources exist, show base price for first and slight variant or max for comparison
        const priceInr = idx === 0 ? minPrice : maxPrice;
        lines.push(
          `INSERT INTO show_prices (id, show_id, source_id, price_inr, booking_url, fetched_at) VALUES (${priceId}, ${showId}, ${mappedSourceId}, ${priceInr}, ${sqlString(bookingUrl)}, ${sqlString(updatedAt)});`,
        );
        priceId++;
        idx++;
      }
    }

    showId++;
  }

  fs.writeFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');
  console.log(
    `Generated ${outPath}: ${cityId - 1} cities, ${theatreId - 1} theatres, ${movieId - 1} movies, ${screenId - 1} screens, ${showId - 1} shows, ${priceId - 1} prices.`,
  );
}

main();
