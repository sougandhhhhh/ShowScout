import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { and, eq, inArray, lt, notInArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/libsql';
import * as schema from '../src/db/schema';
import { translateAddressMl, translateTheatreNameMl } from './theatre-ml';

interface RawCity {
  city_slug: string;
  city_name: string;
  district: string;
  latitude?: number | null;
  longitude?: number | null;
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
  logo_url?: string | null;
  local_logo_path?: string | null;
  source_ids?: Record<string, string>;
  raw_names?: string[];
}

interface RawMovie {
  movie_id: string;
  title: string;
  languages?: string[];
  genres?: string[];
  cbfc_rating?: string | null;
  runtime_minutes?: number | null;
  release_date?: string | null;
  status?: 'now_showing' | 'coming_soon' | 're_release' | null;
  review_rating?: string | null;
  likes_text?: string | null;
  synopsis?: string | null;
  poster_url?: string | null;
  tmdb_id?: number | null;
  cast_crew?: schema.CastCrewMember[] | null;
}

interface RawShowtime {
  show_id: string;
  date?: string;
  show_time?: string;
  start_at?: string;
  theatre_id: string;
  movie_id: string;
  language?: string;
  screen_format?: string;
  audio_projection_tags?: string[];
  screen_name?: string | null;
  prices?: Record<string, number>;
  price_min?: number | null;
  price_max?: number | null;
  status?: Record<string, string>;
  booking_urls?: Record<string, string | undefined>;
  scraped_at?: string;
}

interface RawDataset {
  generated_at?: string;
  cities: RawCity[];
  theatres: RawTheatre[];
  movies: RawMovie[];
  showtimes: RawShowtime[];
}

const CITY_MALAYALAM: Record<string, string> = {
  alappuzha: 'ആലപ്പുഴ',
  chengannur: 'ചെങ്ങന്നൂർ',
  cherthala: 'ചേർത്തല',
  haripad: 'ഹരിപ്പാട്',
  kayamkulam: 'കായംകുളം',
  mavelikkara: 'മാവേലിക്കര',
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
  idukki: 'ഇടുക്കി',
  kattappana: 'കട്ടപ്പന',
  munnar: 'മൂന്നാർ',
  thodupuzha: 'തൊടുപുഴ',
  iritty: 'ഇരിട്ടി',
  kannur: 'കണ്ണൂർ',
  payyanur: 'പയ്യന്നൂർ',
  taliparamba: 'തളിപ്പറമ്പ്',
  thalassery: 'തലശ്ശേരി',
  kanhangad: 'കാഞ്ഞങ്ങാട്',
  kasaragod: 'കാസർകോട്',
  kollam: 'കൊല്ലം',
  kottarakkara: 'കൊട്ടാരക്കര',
  paravur: 'പരവൂർ',
  punalur: 'പുനലൂർ',
  changanassery: 'ചങ്ങനാശ്ശേരി',
  kottayam: 'കോട്ടയം',
  pala: 'പാലാ',
  feroke: 'ഫറോക്ക്',
  kozhikode: 'കോഴിക്കോട്',
  kunnamangalam: 'കുന്ദമംഗലം',
  mukkam: 'മുക്കം',
  ramanattukara: 'രാമനാട്ടുകര',
  thamarassery: 'താമരശ്ശേരി',
  vadakara: 'വടകര',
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
  mannarkkad: 'മണ്ണാർക്കാട്',
  ottapalam: 'ഒറ്റപ്പാലം',
  palakkad: 'പാലക്കാട്',
  pattambi: 'പട്ടാമ്പി',
  shoranur: 'ഷൊർണൂർ',
  pandalam: 'പന്തളം',
  pathanamthitta: 'പത്തനംതിട്ട',
  thiruvalla: 'തിരുവല്ല',
  attingal: 'ആറ്റിങ്ങൽ',
  nedumangad: 'നെടുമങ്ങാട്',
  neyyattinkara: 'നെയ്യാറ്റിൻകര',
  'thiruvananthapuram-trivandrum': 'തിരുവനന്തപുരം',
  thiruvananthapuram: 'തിരുവനന്തപുരം',
  varkala: 'വർക്കല',
  chalakudy: 'ചാലക്കുടി',
  guruvayur: 'ഗുരുവായൂർ',
  irinjalakuda: 'ഇരിങ്ങാലക്കുട',
  kodungallur: 'കൊടുങ്ങല്ലൂർ',
  kunnamkulam: 'കുന്നംകുളം',
  thrissur: 'തൃശ്ശൂർ',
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
  bms: { slug: 'bms', name: 'BookMyShow', baseUrl: 'https://in.bookmyshow.com' },
  bookmyshow: { slug: 'bms', name: 'BookMyShow', baseUrl: 'https://in.bookmyshow.com' },
  district: { slug: 'district', name: 'District', baseUrl: 'https://www.district.in' },
  movieclicks: { slug: 'movieclicks', name: 'MovieClicks', baseUrl: 'https://movieclicks.in' },
};

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeDistrictName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.toLowerCase() === 'thiruvananthapuram') return 'Trivandrum';
  return trimmed;
}

function normalizeCityName(slug: string, name: string): string {
  const trimmed = name.trim();
  if (slug === 'thiruvananthapuram-trivandrum' || /^thiruvananthapuram\s*\(/i.test(trimmed)) {
    return 'Trivandrum';
  }
  return trimmed;
}

function parseStartTimestamp(s: RawShowtime): { iso: string; ts: number } | null {
  if (s.start_at) {
    const d = new Date(s.start_at);
    if (!Number.isNaN(d.getTime())) {
      return { iso: d.toISOString(), ts: d.getTime() };
    }
  }
  if (s.date && s.show_time) {
    const match = s.show_time.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (match) {
      let hour = Number.parseInt(match[1], 10);
      const minute = Number.parseInt(match[2], 10);
      const period = match[3].toUpperCase();
      if (period === 'PM' && hour !== 12) hour += 12;
      if (period === 'AM' && hour === 12) hour = 0;
      const hh = String(hour).padStart(2, '0');
      const mm = String(minute).padStart(2, '0');
      const istDate = new Date(`${s.date}T${hh}:${mm}:00+05:30`);
      if (!Number.isNaN(istDate.getTime())) {
        return { iso: istDate.toISOString(), ts: istDate.getTime() };
      }
    }
  }
  return null;
}

function inferStatus(
  explicit: RawMovie['status'],
  releaseDate: string | null | undefined,
): 'now_showing' | 'coming_soon' | 're_release' {
  if (explicit === 'now_showing' || explicit === 'coming_soon' || explicit === 're_release') {
    return explicit;
  }
  if (!releaseDate) return 'now_showing';
  const released = new Date(`${releaseDate}T00:00:00Z`);
  if (Number.isNaN(released.getTime())) return 'now_showing';
  const today = new Date();
  if (released > today) return 'coming_soon';
  const yearDiff = today.getUTCFullYear() - released.getUTCFullYear();
  if (yearDiff >= 2) return 're_release';
  return 'now_showing';
}

interface Counter {
  inserted: number;
  updated: number;
  skipped: number;
  reasons: Record<string, number>;
}

function addSkip(counter: Counter, reason: string) {
  counter.skipped += 1;
  counter.reasons[reason] = (counter.reasons[reason] ?? 0) + 1;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const argPath = args.find((a) => !a.startsWith('--')) || 'showscout_data.json';
  const datasetPath = path.isAbsolute(argPath) ? argPath : path.resolve(process.cwd(), argPath);
  if (!fs.existsSync(datasetPath)) {
    throw new Error(`Dataset file not found: ${datasetPath}`);
  }

  console.log(`Reading dataset from: ${datasetPath}${dryRun ? ' [DRY RUN]' : ''}`);
  const raw = JSON.parse(fs.readFileSync(datasetPath, 'utf8')) as RawDataset;

  const dbUrl =
    process.env.TURSO_DATABASE_URL ?? process.env.DATABASE_URL ?? 'file:./data/showscout.db';
  const authToken = process.env.TURSO_AUTH_TOKEN ?? process.env.DATABASE_AUTH_TOKEN;
  const client = createClient({
    url: dbUrl,
    ...(authToken ? { authToken } : {}),
  });
  const db = drizzle(client, { schema });

  if (dryRun) {
    const jsonTheatreIds = new Set(
      (raw.theatres ?? []).map((t) => t.theatre_id).filter((id): id is string => Boolean(id)),
    );
    const dbTheatres = await db
      .select({
        id: schema.theatres.id,
        externalId: schema.theatres.externalId,
        name: schema.theatres.name,
      })
      .from(schema.theatres);
    const staleTheatres = dbTheatres.filter(
      (t) => !t.externalId || !jsonTheatreIds.has(t.externalId),
    );
    let staleShowsCount = 0;
    if (staleTheatres.length > 0) {
      const staleIds = staleTheatres.map((t) => t.id);
      const res = await db
        .select({ id: schema.shows.id })
        .from(schema.shows)
        .innerJoin(schema.screens, eq(schema.shows.screenId, schema.screens.id))
        .where(inArray(schema.screens.theatreId, staleIds));
      staleShowsCount = res.length;
    }
    console.log(`\n=== Dry Run: Stale Theatres Not in ${path.basename(datasetPath)} ===`);
    console.log(
      `Would remove ${staleTheatres.length} theatre(s) and ${staleShowsCount} showtime(s):`,
    );
    for (const t of staleTheatres) {
      console.log(`  - [id=${t.id}, ext=${t.externalId ?? 'NULL'}] ${t.name}`);
    }
    return;
  }

  const stats: Record<string, Counter> = {
    cities: { inserted: 0, updated: 0, skipped: 0, reasons: {} },
    theatres: { inserted: 0, updated: 0, skipped: 0, reasons: {} },
    movies: { inserted: 0, updated: 0, skipped: 0, reasons: {} },
    screens: { inserted: 0, updated: 0, skipped: 0, reasons: {} },
    shows: { inserted: 0, updated: 0, skipped: 0, reasons: {} },
  };

  // 1. Ensure booking sources
  const sourceIdBySlug = new Map<string, number>();
  const existingSources = await db.select().from(schema.bookingSources);
  for (const s of existingSources) {
    sourceIdBySlug.set(s.slug, s.id);
  }
  for (const meta of Object.values(SOURCE_META)) {
    if (!sourceIdBySlug.has(meta.slug)) {
      const [inserted] = await db
        .insert(schema.bookingSources)
        .values({ slug: meta.slug, name: meta.name, baseUrl: meta.baseUrl })
        .returning({ id: schema.bookingSources.id });
      sourceIdBySlug.set(meta.slug, inserted.id);
    }
  }

  // 2. Upsert cities by slug
  const cityIdBySlug = new Map<string, number>();
  const existingCities = await db.select().from(schema.cities);
  for (const c of existingCities) {
    cityIdBySlug.set(c.slug, c.id);
  }

  const seenCitySlugs = new Set<string>();
  for (const city of raw.cities ?? []) {
    const slug = city.city_slug?.trim().toLowerCase();
    if (!slug || !city.city_name?.trim()) {
      addSkip(stats.cities, 'missing_slug_or_name');
      continue;
    }
    if (seenCitySlugs.has(slug)) {
      addSkip(stats.cities, 'duplicate_city_slug_in_file');
      continue;
    }
    seenCitySlugs.add(slug);

    const name = normalizeCityName(slug, city.city_name);
    const district = normalizeDistrictName(city.district || city.city_name);
    const nameMl = CITY_MALAYALAM[slug] ?? null;
    const latitude =
      typeof city.latitude === 'number' && Number.isFinite(city.latitude) ? city.latitude : null;
    const longitude =
      typeof city.longitude === 'number' && Number.isFinite(city.longitude) ? city.longitude : null;

    const existingId = cityIdBySlug.get(slug);
    if (existingId != null) {
      await db
        .update(schema.cities)
        .set({ name, nameMl, district, latitude, longitude })
        .where(eq(schema.cities.id, existingId));
      stats.cities.updated += 1;
    } else {
      const [inserted] = await db
        .insert(schema.cities)
        .values({ slug, name, nameMl, district, latitude, longitude })
        .returning({ id: schema.cities.id });
      cityIdBySlug.set(slug, inserted.id);
      stats.cities.inserted += 1;
    }
  }

  // 3. Upsert theatres by external_id (or fallback slug)
  const theatreIdByExtId = new Map<string, number>();
  const theatreBySlug = new Map<string, number>();
  const existingTheatres = await db.select().from(schema.theatres);
  const usedTheatreSlugs = new Set<string>();
  for (const t of existingTheatres) {
    if (t.externalId) theatreIdByExtId.set(t.externalId, t.id);
    theatreBySlug.set(t.slug, t.id);
    usedTheatreSlugs.add(t.slug);
  }

  const seenTheatres = new Set<string>();
  for (const t of raw.theatres ?? []) {
    if (!t.theatre_id || !t.name?.trim()) {
      addSkip(stats.theatres, 'missing_theatre_id_or_name');
      continue;
    }
    if (seenTheatres.has(t.theatre_id)) {
      addSkip(stats.theatres, 'duplicate_theatre_id_in_file');
      continue;
    }
    seenTheatres.add(t.theatre_id);

    const rawCitySlug = (t.primary_city_slug || t.city_slug || '').trim().toLowerCase();
    const mappedCityId = cityIdBySlug.get(rawCitySlug);
    if (!mappedCityId) {
      addSkip(stats.theatres, `unknown_city:${rawCitySlug || 'empty'}`);
      continue;
    }

    const name = t.name.trim();
    const address = (t.address || `${name}, Kerala`).trim();
    const screensCount = Math.max(1, Math.round(t.screen_count ?? 1));
    const amenities = Array.isArray(t.amenities) ? t.amenities.filter(Boolean) : [];
    const lat = typeof t.latitude === 'number' && Number.isFinite(t.latitude) ? t.latitude : null;
    const lng =
      typeof t.longitude === 'number' && Number.isFinite(t.longitude) ? t.longitude : null;
    const logoUrl = t.logo_url?.trim() || null;
    const rawLocalLogoPath = t.local_logo_path?.trim() || null;
    const localLogoPath =
      rawLocalLogoPath &&
      fs.existsSync(path.resolve(process.cwd(), 'public', rawLocalLogoPath.replace(/^\/+/, '')))
        ? rawLocalLogoPath
        : null;
    const sourceIds = t.source_ids && typeof t.source_ids === 'object' ? t.source_ids : null;
    const rawNames = Array.isArray(t.raw_names) ? t.raw_names.filter(Boolean) : null;
    const nameMl = translateTheatreNameMl(name);
    const addressMl = translateAddressMl(address);

    const candidateSlug = slugify(`${name}-${t.theatre_id}`);
    const existingId = theatreIdByExtId.get(t.theatre_id) ?? theatreBySlug.get(candidateSlug);

    if (existingId != null) {
      await db
        .update(schema.theatres)
        .set({
          externalId: t.theatre_id,
          name,
          nameMl,
          cityId: mappedCityId,
          address,
          addressMl,
          lat,
          lng,
          screensCount,
          amenities,
          logoUrl,
          localLogoPath,
          sourceIds,
          rawNames,
        })
        .where(eq(schema.theatres.id, existingId));
      theatreIdByExtId.set(t.theatre_id, existingId);
      stats.theatres.updated += 1;
    } else {
      let slug = candidateSlug || `theatre-${t.theatre_id.toLowerCase()}`;
      let suffix = 2;
      while (usedTheatreSlugs.has(slug)) {
        slug = `${candidateSlug}-${suffix++}`;
      }
      usedTheatreSlugs.add(slug);
      const [inserted] = await db
        .insert(schema.theatres)
        .values({
          externalId: t.theatre_id,
          slug,
          name,
          nameMl,
          cityId: mappedCityId,
          address,
          addressMl,
          lat,
          lng,
          screensCount,
          amenities,
          logoUrl,
          localLogoPath,
          sourceIds,
          rawNames,
        })
        .returning({ id: schema.theatres.id });
      theatreIdByExtId.set(t.theatre_id, inserted.id);
      theatreBySlug.set(slug, inserted.id);
      stats.theatres.inserted += 1;
    }
  }

  // 4. Upsert movies by external_id (or fallback slug)
  const movieIdByExtId = new Map<string, number>();
  const movieBySlug = new Map<string, number>();
  const usedMovieSlugs = new Set<string>();
  const existingMovies = await db.select().from(schema.movies);
  for (const m of existingMovies) {
    if (m.externalId) movieIdByExtId.set(m.externalId, m.id);
    movieBySlug.set(m.slug, m.id);
    usedMovieSlugs.add(m.slug);
  }

  const seenMovies = new Set<string>();
  for (const m of raw.movies ?? []) {
    if (!m.movie_id || !m.title?.trim()) {
      addSkip(stats.movies, 'missing_movie_id_or_title');
      continue;
    }
    if (seenMovies.has(m.movie_id)) {
      addSkip(stats.movies, 'duplicate_movie_id_in_file');
      continue;
    }
    seenMovies.add(m.movie_id);

    const title = m.title.trim();
    const languages =
      Array.isArray(m.languages) && m.languages.length > 0
        ? m.languages.filter(Boolean)
        : ['Malayalam'];
    const genres = Array.isArray(m.genres) ? m.genres.filter(Boolean) : [];
    const status = inferStatus(m.status, m.release_date);
    const rating = m.review_rating?.trim() || m.likes_text?.trim() || null;
    const synopsis =
      m.synopsis?.trim() ||
      (Array.isArray(m.genres) && m.genres.length > 0
        ? m.genres.join(' · ')
        : status === 'coming_soon'
          ? 'Upcoming theatrical release.'
          : 'Now screening across theatres in Kerala.');
    const tmdbId =
      typeof m.tmdb_id === 'number' && Number.isFinite(m.tmdb_id) ? Math.round(m.tmdb_id) : null;
    const runtimeMin =
      typeof m.runtime_minutes === 'number' && Number.isFinite(m.runtime_minutes)
        ? Math.round(m.runtime_minutes)
        : null;
    const titleMl = MOVIE_MALAYALAM[slugify(title)]?.normalize('NFC') ?? null;
    const castCrew = Array.isArray(m.cast_crew) && m.cast_crew.length > 0 ? m.cast_crew : null;

    const candidateSlug = slugify(m.movie_id);
    const existingId = movieIdByExtId.get(m.movie_id) ?? movieBySlug.get(candidateSlug);

    if (existingId != null) {
      await db
        .update(schema.movies)
        .set({
          externalId: m.movie_id,
          title,
          titleMl,
          tmdbId,
          posterUrl: m.poster_url ?? null,
          runtimeMin,
          certificate: m.cbfc_rating ?? null,
          status,
          releaseDate: m.release_date ?? null,
          languages,
          genres,
          rating,
          synopsis,
          castCrew,
        })
        .where(eq(schema.movies.id, existingId));
      movieIdByExtId.set(m.movie_id, existingId);
      stats.movies.updated += 1;
    } else {
      let slug = candidateSlug || `movie-${Date.now()}`;
      let suffix = 2;
      while (usedMovieSlugs.has(slug)) {
        slug = `${candidateSlug}-${suffix++}`;
      }
      usedMovieSlugs.add(slug);
      const [inserted] = await db
        .insert(schema.movies)
        .values({
          externalId: m.movie_id,
          slug,
          title,
          titleMl,
          tmdbId,
          posterUrl: m.poster_url ?? null,
          runtimeMin,
          certificate: m.cbfc_rating ?? null,
          status,
          releaseDate: m.release_date ?? null,
          languages,
          genres,
          rating,
          synopsis,
          castCrew,
        })
        .returning({ id: schema.movies.id });
      movieIdByExtId.set(m.movie_id, inserted.id);
      movieBySlug.set(slug, inserted.id);
      stats.movies.inserted += 1;
    }
  }

  // 5. Upsert screens
  const screenIdByKey = new Map<string, number>();
  const existingScreens = await db.select().from(schema.screens);
  for (const scr of existingScreens) {
    screenIdByKey.set(`${scr.theatreId}::${scr.name}`, scr.id);
  }

  const screenFormats = new Map<string, Set<string>>();
  for (const s of raw.showtimes ?? []) {
    const tid = theatreIdByExtId.get(s.theatre_id);
    if (!tid) continue;
    const screenName = (s.screen_name || 'Screen 1').trim();
    const key = `${tid}::${screenName}`;
    if (!screenFormats.has(key)) screenFormats.set(key, new Set());
    const fset = screenFormats.get(key)!;
    if (s.screen_format) fset.add(s.screen_format.trim());
    if (Array.isArray(s.audio_projection_tags)) {
      for (const tag of s.audio_projection_tags) {
        if (tag?.trim()) fset.add(tag.trim());
      }
    }
  }

  for (const [key, formats] of screenFormats.entries()) {
    const [tidStr, ...nameParts] = key.split('::');
    const tid = Number.parseInt(tidStr, 10);
    const name = nameParts.join('::');
    const fmtArr = [...formats];
    const existingId = screenIdByKey.get(key);
    if (existingId != null) {
      await db
        .update(schema.screens)
        .set({ formats: fmtArr })
        .where(eq(schema.screens.id, existingId));
      stats.screens.updated += 1;
    } else {
      const [inserted] = await db
        .insert(schema.screens)
        .values({ theatreId: tid, name, formats: fmtArr })
        .returning({ id: schema.screens.id });
      screenIdByKey.set(key, inserted.id);
      stats.screens.inserted += 1;
    }
  }

  // 6. Upsert showtimes by deterministic show_id (show_hash)
  const existingShows = await db
    .select({ id: schema.shows.id, showHash: schema.shows.showHash })
    .from(schema.shows);
  const showIdByHash = new Map<string, number>();
  for (const sh of existingShows) {
    if (sh.showHash) showIdByHash.set(sh.showHash, sh.id);
  }

  const nowIso = new Date().toISOString();
  const seenShowHashes = new Set<string>();

  for (const s of raw.showtimes ?? []) {
    if (!s.show_id?.trim()) {
      addSkip(stats.shows, 'missing_show_id');
      continue;
    }
    if (seenShowHashes.has(s.show_id)) {
      addSkip(stats.shows, 'duplicate_show_id_in_file');
      continue;
    }
    const mappedTheatreId = theatreIdByExtId.get(s.theatre_id);
    if (!mappedTheatreId) {
      addSkip(stats.shows, `unknown_theatre:${s.theatre_id}`);
      continue;
    }
    const mappedMovieId = movieIdByExtId.get(s.movie_id);
    if (!mappedMovieId) {
      addSkip(stats.shows, `unknown_movie:${s.movie_id}`);
      continue;
    }
    const parsedTime = parseStartTimestamp(s);
    if (!parsedTime) {
      addSkip(stats.shows, 'invalid_start_time');
      continue;
    }
    const screenName = (s.screen_name || 'Screen 1').trim();
    const mappedScreenId = screenIdByKey.get(`${mappedTheatreId}::${screenName}`);
    if (!mappedScreenId) {
      addSkip(stats.shows, 'missing_screen');
      continue;
    }

    seenShowHashes.add(s.show_id);

    const language = (s.language || 'Malayalam').trim();
    const audioTag = s.audio_projection_tags?.[0]?.trim();
    const baseFormat = (s.screen_format || '2D').trim();
    const format = audioTag ? `${baseFormat} · ${audioTag}` : baseFormat;
    const updatedAt = s.scraped_at || nowIso;

    const pricesObj: Record<string, number> = {};
    if (s.prices && typeof s.prices === 'object') {
      for (const [k, v] of Object.entries(s.prices)) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          const slug = SOURCE_META[k.toLowerCase()]?.slug ?? k.toLowerCase();
          pricesObj[slug] = Math.round(v);
        }
      }
    }
    const statusObj: Record<string, string> = {};
    if (s.status && typeof s.status === 'object') {
      for (const [k, v] of Object.entries(s.status)) {
        if (typeof v === 'string' && v.trim()) {
          const slug = SOURCE_META[k.toLowerCase()]?.slug ?? k.toLowerCase();
          statusObj[slug] = v.trim();
        }
      }
    }
    const urlsObj: Record<string, string> = {};
    if (s.booking_urls && typeof s.booking_urls === 'object') {
      for (const [k, v] of Object.entries(s.booking_urls)) {
        if (typeof v === 'string' && v.trim()) {
          const slug = SOURCE_META[k.toLowerCase()]?.slug ?? k.toLowerCase();
          urlsObj[slug] = v.trim();
        }
      }
    }

    const priceValues = Object.values(pricesObj);
    const priceMin =
      typeof s.price_min === 'number' && Number.isFinite(s.price_min)
        ? Math.round(s.price_min)
        : priceValues.length > 0
          ? Math.min(...priceValues)
          : null;
    const priceMax =
      typeof s.price_max === 'number' && Number.isFinite(s.price_max)
        ? Math.round(s.price_max)
        : priceValues.length > 0
          ? Math.max(...priceValues)
          : priceMin;

    let targetShowId = showIdByHash.get(s.show_id);
    if (targetShowId != null) {
      await db
        .update(schema.shows)
        .set({
          movieId: mappedMovieId,
          screenId: mappedScreenId,
          startsAt: parsedTime.iso,
          startTs: parsedTime.ts,
          language,
          format,
          priceMin,
          priceMax,
          prices: Object.keys(pricesObj).length ? pricesObj : null,
          status: Object.keys(statusObj).length ? statusObj : null,
          bookingUrls: Object.keys(urlsObj).length ? urlsObj : null,
          updatedAt,
        })
        .where(eq(schema.shows.id, targetShowId));
      stats.shows.updated += 1;
    } else {
      const [inserted] = await db
        .insert(schema.shows)
        .values({
          showHash: s.show_id,
          movieId: mappedMovieId,
          screenId: mappedScreenId,
          startsAt: parsedTime.iso,
          startTs: parsedTime.ts,
          language,
          format,
          priceMin,
          priceMax,
          prices: Object.keys(pricesObj).length ? pricesObj : null,
          status: Object.keys(statusObj).length ? statusObj : null,
          bookingUrls: Object.keys(urlsObj).length ? urlsObj : null,
          updatedAt,
        })
        .returning({ id: schema.shows.id });
      targetShowId = inserted.id;
      showIdByHash.set(s.show_id, targetShowId);
      stats.shows.inserted += 1;
    }

    // Sync show_prices per source present in prices/booking_urls
    const activeSlugs = new Set([...Object.keys(urlsObj), ...Object.keys(pricesObj)]);
    const activeSourceIds: number[] = [];

    for (const slug of activeSlugs) {
      const srcId = sourceIdBySlug.get(slug);
      const url = urlsObj[slug];
      if (!srcId || !url) continue;
      activeSourceIds.push(srcId);
      const priceInr = pricesObj[slug] ?? priceMin ?? 180;
      const srcStatus = statusObj[slug] ?? 'available';

      const existingPrice = await db
        .select({ id: schema.showPrices.id })
        .from(schema.showPrices)
        .where(
          and(eq(schema.showPrices.showId, targetShowId), eq(schema.showPrices.sourceId, srcId)),
        )
        .limit(1);

      if (existingPrice.length > 0) {
        await db
          .update(schema.showPrices)
          .set({ priceInr, status: srcStatus, bookingUrl: url, fetchedAt: updatedAt })
          .where(eq(schema.showPrices.id, existingPrice[0].id));
      } else {
        await db.insert(schema.showPrices).values({
          showId: targetShowId,
          sourceId: srcId,
          priceInr,
          status: srcStatus,
          bookingUrl: url,
          fetchedAt: updatedAt,
        });
      }
    }

    if (activeSourceIds.length > 0) {
      await db
        .delete(schema.showPrices)
        .where(
          and(
            eq(schema.showPrices.showId, targetShowId),
            notInArray(schema.showPrices.sourceId, activeSourceIds),
          ),
        );
    }
  }

  // 7. Remove past showtimes that are no longer in the file
  const nowMs = Date.now();
  const seenList = [...seenShowHashes];
  let removedPastShows = 0;
  if (seenList.length > 0) {
    const staleRows = await db
      .select({ id: schema.shows.id })
      .from(schema.shows)
      .where(and(lt(schema.shows.startTs, nowMs), notInArray(schema.shows.showHash, seenList)));
    if (staleRows.length > 0) {
      await db.delete(schema.shows).where(
        inArray(
          schema.shows.id,
          staleRows.map((r) => r.id),
        ),
      );
      removedPastShows = staleRows.length;
    }
  }

  // Also remove legacy pre-hash rows that are in the past
  const legacyPast = await db
    .select({ id: schema.shows.id })
    .from(schema.shows)
    .where(lt(schema.shows.startsAt, nowIso));
  const legacyOnlyPast = legacyPast.filter(async () => false);
  void legacyOnlyPast;
  const legacyRows = await client.execute({
    sql: 'DELETE FROM shows WHERE show_hash IS NULL AND starts_at < ?',
    args: [nowIso],
  });
  removedPastShows += legacyRows.rowsAffected ?? 0;

  // 7b. Delete every theatre whose theatre_id (external_id) is NOT in the JSON file, and its showtimes
  const staleTheatres = (
    await db
      .select({
        id: schema.theatres.id,
        externalId: schema.theatres.externalId,
        name: schema.theatres.name,
      })
      .from(schema.theatres)
  ).filter((t) => !t.externalId || !seenTheatres.has(t.externalId));

  let removedStaleTheatreShows = 0;
  if (staleTheatres.length > 0) {
    const staleTheatreIds = staleTheatres.map((t) => t.id);
    const staleTheatreShowRows = await db
      .select({ id: schema.shows.id })
      .from(schema.shows)
      .innerJoin(schema.screens, eq(schema.shows.screenId, schema.screens.id))
      .where(inArray(schema.screens.theatreId, staleTheatreIds));

    if (staleTheatreShowRows.length > 0) {
      const staleShowIds = staleTheatreShowRows.map((r) => r.id);
      await db.delete(schema.shows).where(inArray(schema.shows.id, staleShowIds));
      removedStaleTheatreShows = staleShowIds.length;
    }

    await db.delete(schema.theatres).where(inArray(schema.theatres.id, staleTheatreIds));
  }

  // 7c. Delete stale coming_soon movies whose external_id is NOT in the JSON file and that have 0 shows
  const activeComingShowRows = await db
    .select({ movieId: schema.shows.movieId })
    .from(schema.shows);
  const movieIdsWithShows = new Set(activeComingShowRows.map((r) => r.movieId));
  const staleComingMovies = (
    await db
      .select({
        id: schema.movies.id,
        externalId: schema.movies.externalId,
        title: schema.movies.title,
        status: schema.movies.status,
      })
      .from(schema.movies)
      .where(eq(schema.movies.status, 'coming_soon'))
  ).filter((m) => (!m.externalId || !seenMovies.has(m.externalId)) && !movieIdsWithShows.has(m.id));

  if (staleComingMovies.length > 0) {
    await db.delete(schema.movies).where(
      inArray(
        schema.movies.id,
        staleComingMovies.map((m) => m.id),
      ),
    );
  }

  // 8. Save generated_at in site_meta
  const generatedAt = raw.generated_at || nowIso;
  await db
    .insert(schema.siteMeta)
    .values({ key: 'generated_at', value: generatedAt, updatedAt: nowIso })
    .onConflictDoUpdate({
      target: schema.siteMeta.key,
      set: { value: generatedAt, updatedAt: nowIso },
    });

  // 9. Print summary
  console.log('\n=== ShowScout Seed Summary ===');
  console.log(`generated_at: ${generatedAt}`);
  for (const [table, c] of Object.entries(stats)) {
    const reasonsStr =
      Object.keys(c.reasons).length > 0 ? ` | skip reasons: ${JSON.stringify(c.reasons)}` : '';
    console.log(
      `${table.padEnd(9)} -> inserted: ${c.inserted}, updated: ${c.updated}, skipped: ${c.skipped}${reasonsStr}`,
    );
  }
  console.log(`shows     -> removed stale past shows: ${removedPastShows}`);
  console.log(
    `theatres  -> removed ${staleTheatres.length} stale theatre(s) and ${removedStaleTheatreShows} showtime(s):`,
  );
  for (const t of staleTheatres) {
    console.log(`  - [id=${t.id}, ext=${t.externalId ?? 'NULL'}] ${t.name}`);
  }
  console.log(`coming    -> removed ${staleComingMovies.length} stale coming_soon movie(s)`);

  // Ensure SQLite WAL is flushed cleanly into data/showscout.db before exit
  try {
    await client.execute('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Ignore on remote LibSQL/Turso connections where PRAGMA wal_checkpoint may be unsupported
  }
  client.close();
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
