export const KERALA_DISTRICT_DEFS: Array<{ district: string; slug: string; nativeBmsSupport: boolean; aliases: string[] }> = [
  { district: 'Thiruvananthapuram', slug: 'thiruvananthapuram', nativeBmsSupport: false, aliases: ['trivandrum', 'tvm', 'technopark', 'kazhakootam', 'attingal', 'neyyattinkara', 'nedumangad'] },
  { district: 'Kollam', slug: 'kollam', nativeBmsSupport: false, aliases: ['quilon', 'karunagappally', 'kottarakkara', 'punalur', 'paravur'] },
  { district: 'Pathanamthitta', slug: 'pathanamthitta', nativeBmsSupport: false, aliases: ['thiruvalla', 'adoor', 'pandalam', 'konni', 'ranni'] },
  { district: 'Alappuzha', slug: 'alappuzha', nativeBmsSupport: false, aliases: ['alleppey', 'cherthala', 'kayamkulam', 'mavelikkara', 'chengannur'] },
  { district: 'Kottayam', slug: 'kottayam', nativeBmsSupport: false, aliases: ['changanassery', 'pala', 'palai', 'ettumanoor', 'vaikom', 'kanjirappally'] },
  { district: 'Idukki', slug: 'idukki', nativeBmsSupport: false, aliases: ['thodupuzha', 'kattappana', 'munnar', 'adimali', 'kumily'] },
  { district: 'Ernakulam', slug: 'ernakulam', nativeBmsSupport: true, aliases: ['kochi', 'cochin', 'edappally', 'kaloor', 'fort kochi', 'kakkanad', 'aluva', 'angamaly', 'perumbavoor', 'muvattupuzha', 'tripunithura', 'maradu', 'vyttila', 'kalamassery', 'piravom'] },
  { district: 'Thrissur', slug: 'thrissur', nativeBmsSupport: false, aliases: ['trichur', 'chalakudy', 'kodungallur', 'irinjalakuda', 'guruvayur', 'kunnamkulam', 'wadakkanchery'] },
  { district: 'Palakkad', slug: 'palakkad', nativeBmsSupport: false, aliases: ['palghat', 'ottapalam', 'shoranur', 'chittur', 'pattambi', 'mannarkkad'] },
  { district: 'Malappuram', slug: 'malappuram', nativeBmsSupport: false, aliases: ['manjeri', 'tirur', 'perinthalmanna', 'kottakkal', 'ponnani', 'nilambur', 'valanchery', 'edappal', 'kondotty'] },
  { district: 'Kozhikode', slug: 'kozhikode', nativeBmsSupport: false, aliases: ['calicut', 'clt', 'vadakara', 'koyilandy', 'ramanattukara', 'feroke', 'thamarassery', 'balussery', 'perambra'] },
  { district: 'Wayanad', slug: 'wayanad', nativeBmsSupport: false, aliases: ['kalpetta', 'sulthan bathery', 'sultan bathery', 'mananthavady'] },
  { district: 'Kannur', slug: 'kannur', nativeBmsSupport: false, aliases: ['cannanore', 'thalassery', 'payyannur', 'taliparamba', 'mattannur', 'iritty'] },
  { district: 'Kasaragod', slug: 'kasaragod', nativeBmsSupport: false, aliases: ['kanhangad', 'nileshwar', 'nileshwaram', 'cheruvathur', 'upppala', 'uppala'] },
];

const BMS_THEATRE_STOPWORDS = new Set([
  'mall', 'the', 'cinema', 'cinemas', 'theatre', 'theater', 'multiplex',
  'screen', 'screens', 'and', 'at', 'in', 'of', 'movies', 'cineplex',
  '4k', 'atmos', 'dolby', 'laser', 'rgb', '3d', '2d', 'imax', '70mm',
  'kerala', 'kochi', 'cochin', 'edappally', 'kakkanad', 'ernakulam',
  'trivandrum', 'thiruvananthapuram', 'calicut', 'kozhikode', 'thrissur',
  'kottayam', 'kollam', 'palakkad', 'alappuzha', 'kannur', 'malappuram',
]);

export function slugifyText(value: string): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Normalizes theatre names to collapse BMS spelling variations, punctuation,
 * mall/location suffixes, and projection descriptors cleanly.
 */
export function normalizeTheatreName(name: string): string {
  const raw = String(name ?? '')
    .toLowerCase()
    .replace(/cinépolis/g, 'cinepolis')
    .replace(/&/g, ' and ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]+/g, ' ');
  const tokens = raw.split(/\s+/).filter((t) => t && !BMS_THEATRE_STOPWORDS.has(t));
  const base = tokens.join(' ').trim();
  return base || raw.replace(/\s+/g, ' ').trim();
}

/** Builds a stable deduplicated key combining normalized theatre name + canonical district slug. */
export function theatreMatchKey(name: string, districtSlug: string): string {
  return `${districtSlug || 'unassigned'}::${normalizeTheatreName(name)}`;
}

/** Normalizes movie titles across BMS & District (strips trailing language/format tags and punctuation). */
export function normalizeMovieTitle(title: string): string {
  return String(title ?? '')
    .toLowerCase()
    .replace(/\((malayalam|hindi|tamil|telugu|kannada|english|2d|3d|imax|4dx)[^)]*\)/gi, ' ')
    .replace(/[:\-–—]/g, ' ')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Splits BMS language metadata such as "Malayalam • 2D, Dolby Atmos" -> { language, formatHint }. */
export function splitBmsLanguageMetadata(rawLang: string | undefined): { language: string; formatHint: string } {
  const clean = String(rawLang ?? '').trim();
  if (!clean) return { language: 'Not provided', formatHint: '' };
  const parts = clean.split(/[•|·]/).map((p) => p.trim()).filter(Boolean);
  return {
    language: parts[0] || 'Not provided',
    formatHint: parts.slice(1).join(', '),
  };
}

/** Resolves a BMS city/district/venue name to one of the 14 Kerala districts. */
export function mapKeralasDistrict(params: {
  city?: string;
  district?: string;
  venueName?: string;
}): {
  district: string;
  districtSlug: string;
  city: string;
  citySlug: string;
  confidence: 'exact_city' | 'alias' | 'venue_hint' | 'unassigned';
} {
  const rawDistrict = String(params.district ?? '').trim().toLowerCase();
  const rawCity = String(params.city ?? '').trim().toLowerCase();
  const rawVenue = String(params.venueName ?? '').trim().toLowerCase();

  for (const def of KERALA_DISTRICT_DEFS) {
    if (rawDistrict && (def.district.toLowerCase() === rawDistrict || def.slug === rawDistrict)) {
      return {
        district: def.district,
        districtSlug: def.slug,
        city: params.city?.trim() || def.district,
        citySlug: slugifyText(params.city || def.slug),
        confidence: 'exact_city',
      };
    }
  }

  for (const def of KERALA_DISTRICT_DEFS) {
    if (rawCity && (def.district.toLowerCase() === rawCity || def.slug === rawCity)) {
      return {
        district: def.district,
        districtSlug: def.slug,
        city: params.city?.trim() || def.district,
        citySlug: slugifyText(params.city || def.slug),
        confidence: 'exact_city',
      };
    }
  }

  for (const def of KERALA_DISTRICT_DEFS) {
    if (rawCity && def.aliases.some((alias) => rawCity === alias || rawCity.includes(alias))) {
      return {
        district: def.district,
        districtSlug: def.slug,
        city: params.city?.trim() || def.district,
        citySlug: slugifyText(params.city || def.slug),
        confidence: 'alias',
      };
    }
  }

  for (const def of KERALA_DISTRICT_DEFS) {
    if (rawVenue && (rawVenue.includes(def.district.toLowerCase()) || def.aliases.some((alias) => rawVenue.includes(alias)))) {
      return {
        district: def.district,
        districtSlug: def.slug,
        city: params.city?.trim() || def.district,
        citySlug: slugifyText(params.city || def.district),
        confidence: 'venue_hint',
      };
    }
  }

  const cleanCity = String(params.city ?? '').trim() || 'Unknown';
  return {
    district: 'Unassigned',
    districtSlug: 'unassigned',
    city: cleanCity,
    citySlug: slugifyText(cleanCity) || 'unknown',
    confidence: 'unassigned',
  };
}
