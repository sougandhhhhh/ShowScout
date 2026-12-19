// >>> rust-anything: districts-rs is on. `rust-anything disable ../../rust/districts-rs` removes this block.
// @ts-ignore
const __rustAnything_districts_rs = ((p) => p && p.env.RUST_ANYTHING_MODE !== 'old' && p.env.RUST_ANYTHING_UNIT_DISTRICTS !== 'original' && (() => { try { const m = p.getBuiltinModule('node:module'); const at = p.getBuiltinModule('node:path').join(import.meta.dirname, "../../rust/districts-rs/index.cjs"); return m.createRequire(at)(at) } catch (e) { if (p.env.RUST_ANYTHING_MODE === 'new') throw e } })())(globalThis.process)
// @ts-ignore
if (__rustAnything_districts_rs) { toDistrictSlug = __rustAnything_districts_rs.toDistrictSlug; toCanonicalDistrictSlug = __rustAnything_districts_rs.toCanonicalDistrictSlug; getNearestDistricts = __rustAnything_districts_rs.getNearestDistricts }
// <<< rust-anything: districts-rs
export type KeralaRegion = 'North Kerala' | 'Central Kerala' | 'South Kerala';

export interface DistrictMeta {
  slug: string;
  name: string;
  region: KeralaRegion;
  cue: string;
  lat: number;
  lng: number;
  svgPath: string;
}

export const DISTRICT_REGIONS: KeralaRegion[] = ['North Kerala', 'Central Kerala', 'South Kerala'];

export const KERALA_DISTRICTS: DistrictMeta[] = [
  // North Kerala
  {
    slug: 'kasaragod',
    name: 'Kasaragod',
    region: 'North Kerala',
    cue: 'Bekal · Kanhangad',
    lat: 12.4996,
    lng: 74.9869,
    svgPath:
      '<path d="M4 20h16M6 20V9l6-4 6 4v11M9 20v-4a3 3 0 0 1 6 0v4M9 11h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    slug: 'kannur',
    name: 'Kannur',
    region: 'North Kerala',
    cue: 'Thalassery · Payyanur',
    lat: 11.8745,
    lng: 75.3704,
    svgPath:
      '<path d="M3 19h18M7 19l2-11h6l2 11M9 8h6M10 5h4M9 12h6M8 15.5h8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    slug: 'wayanad',
    name: 'Wayanad',
    region: 'North Kerala',
    cue: 'Kalpetta · Bathery',
    lat: 11.6854,
    lng: 76.132,
    svgPath:
      '<path d="M3 19l5.5-9 4 5.5 3-4.5L21 19H3ZM7 7a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    slug: 'kozhikode',
    name: 'Kozhikode',
    region: 'North Kerala',
    cue: 'Calicut · Vadakara',
    lat: 11.2588,
    lng: 75.7804,
    svgPath:
      '<path d="M3 17c2 1.5 4 1.5 6 0s4-1.5 6 0 4 1.5 6 0M6 13c1.5-4.5 5-7 9.5-7L14 13H6Z" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    slug: 'malappuram',
    name: 'Malappuram',
    region: 'North Kerala',
    cue: 'Manjeri · Tirur',
    lat: 11.051,
    lng: 76.0711,
    svgPath:
      '<path d="M4 19h16M5 15c2.5-5 5-8 7-8s4.5 3 7 8M12 7V4M8 19v-4h8v4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  },

  // Central Kerala
  {
    slug: 'palakkad',
    name: 'Palakkad',
    region: 'Central Kerala',
    cue: 'Fort · Pattambi',
    lat: 10.7867,
    lng: 76.6548,
    svgPath:
      '<path d="M12 20v-9M12 11c-2-3-5-3-7-1 2.5 0 4.5 1 7 1ZM12 11c2-3 5-3 7-1-2.5 0-4.5 1-7 1ZM12 11c-1.5-3.5-1-6 1-7 .5 2.5 0 5-1 7ZM5 20h14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    slug: 'thrissur',
    name: 'Thrissur',
    region: 'Central Kerala',
    cue: 'Chalakudy · Guruvayur',
    lat: 10.5276,
    lng: 76.2144,
    svgPath:
      '<path d="M4 20h16M7 20v-7h10v7M5 13h14l-2-4H7l-2 4ZM9 9V6h6v3M11 6V4h2v2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    slug: 'ernakulam',
    name: 'Ernakulam',
    region: 'Central Kerala',
    cue: 'Kochi · Aluva',
    lat: 9.9312,
    lng: 76.2673,
    svgPath:
      '<path d="M3 18c2 1 4 1 6 0s4-1 6 0 4 1 6 0M6 18V9l6-4 6 4v9M12 5v4M9 12h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    slug: 'idukki',
    name: 'Idukki',
    region: 'Central Kerala',
    cue: 'Thodupuzha · Munnar',
    lat: 9.9189,
    lng: 77.1025,
    svgPath:
      '<path d="M4 19c1-7 4-12 8-12s7 5 8 12M3 19h18M7 14h10M8.5 10.5h7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    slug: 'kottayam',
    name: 'Kottayam',
    region: 'Central Kerala',
    cue: 'Changanassery · Pala',
    lat: 9.5916,
    lng: 76.5222,
    svgPath:
      '<path d="M4 19h16M6 19v-8a6 6 0 0 1 12 0v8M12 5v3M10 6.5h4M9 19v-4h6v4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  },

  // South Kerala
  {
    slug: 'alappuzha',
    name: 'Alappuzha',
    region: 'South Kerala',
    cue: 'Kayamkulam · Cherthala',
    lat: 9.4981,
    lng: 76.3388,
    svgPath:
      '<path d="M3 17c2 1.2 4 1.2 6 0s4-1.2 6 0 4 1.2 6 0M5 13h14l-2 3H7l-2-3ZM8 13c1-4 2.5-6 4-6s3 2 4 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    slug: 'pathanamthitta',
    name: 'Pathanamthitta',
    region: 'South Kerala',
    cue: 'Thiruvalla · Adoor',
    lat: 9.2648,
    lng: 76.787,
    svgPath:
      '<path d="M12 3l6 7h-3l4 6H5l4-6H6l6-7ZM12 16v4M8 20h8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    slug: 'kollam',
    name: 'Kollam',
    region: 'South Kerala',
    cue: 'Punalur · Karunagappally',
    lat: 8.8932,
    lng: 76.6141,
    svgPath:
      '<path d="M3 18h18M6 18V7h4v11M14 18V9h4v9M10 11h4M7 14h2M15 14h2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    slug: 'thiruvananthapuram',
    name: 'Trivandrum',
    region: 'South Kerala',
    cue: 'Attingal · Nedumangad',
    lat: 8.5241,
    lng: 76.9366,
    svgPath:
      '<path d="M5 20h14M7 20v-6h10v6M8 14l1-5h6l1 5M10 9l2-5 2 5M12 4V2.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  },
];

export function toDistrictSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const DISTRICT_SLUG_ALIASES: Record<string, string> = {
  'thiruvananthapuram-trivandrum': 'thiruvananthapuram',
  trivandrum: 'thiruvananthapuram',
  cochin: 'ernakulam',
  calicut: 'kozhikode',
  alleppey: 'alappuzha',
  trichur: 'thrissur',
  palghat: 'palakkad',
  quilon: 'kollam',
  cannanore: 'kannur',
};

export function toCanonicalDistrictSlug(nameOrSlug: string): string {
  const slug = toDistrictSlug(nameOrSlug);
  return DISTRICT_SLUG_ALIASES[slug] ?? slug;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Returns all other Kerala districts sorted from geographically nearest to farthest
 * relative to the provided district/city name or slug.
 */
export function getNearestDistricts(originSlugOrName: string): DistrictMeta[] {
  const raw = toCanonicalDistrictSlug(originSlugOrName);
  const canonical = raw === 'kochi' ? 'ernakulam' : raw;
  const origin =
    KERALA_DISTRICTS.find((d) => d.slug === canonical) ??
    KERALA_DISTRICTS.find((d) => d.slug === 'ernakulam') ??
    KERALA_DISTRICTS[0];

  return KERALA_DISTRICTS.filter((d) => d.slug !== origin.slug)
    .map((d) => ({
      district: d,
      dist: haversineKm(origin.lat, origin.lng, d.lat, d.lng),
    }))
    .sort((a, b) => a.dist - b.dist)
    .map((item) => item.district);
}
