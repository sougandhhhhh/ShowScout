/**
 * BookMyShow region & city-slug configuration across all 14 districts of Kerala.
 *
 * Configuration presence does NOT imply live operational data coverage.
 * A district becomes `operational` only when real BMS theatre/showtime records
 * are retrieved and persisted.
 */

export function encodeGeohash(lat, lon, precision = 3) {
  const chars = '0123456789bcdefghjkmnpqrstuvwxyz';
  const bits = [16, 8, 4, 2, 1];
  const latR = [-90.0, 90.0];
  const lonR = [-180.0, 180.0];
  let even = true;
  let bit = 0;
  let ch = 0;
  let out = '';

  while (out.length < precision) {
    const rng = even ? lonR : latR;
    const val = even ? lon : lat;
    const mid = (rng[0] + rng[1]) / 2;
    if (val > mid) {
      ch |= bits[bit];
      rng[0] = mid;
    } else {
      rng[1] = mid;
    }
    even = !even;
    if (bit < 4) {
      bit += 1;
    } else {
      out += chars[ch];
      bit = 0;
      ch = 0;
    }
  }
  return out;
}

const RAW_DISTRICTS = [
  {
    district: 'Thiruvananthapuram',
    districtSlug: 'thiruvananthapuram',
    city: 'Thiruvananthapuram',
    citySlugs: ['trivandrum', 'thiruvananthapuram', 'attingal', 'neyyattinkara', 'varkala'],
    regionCodes: ['TRIV', 'TVM'],
    lat: 8.5241,
    lng: 76.9366,
    nativeMonitorSupport: false,
  },
  {
    district: 'Kollam',
    districtSlug: 'kollam',
    city: 'Kollam',
    citySlugs: ['kollam', 'karunagapally', 'kottarakkara', 'punalur'],
    regionCodes: ['KOLL', 'QLN'],
    lat: 8.8932,
    lng: 76.6141,
    nativeMonitorSupport: false,
  },
  {
    district: 'Pathanamthitta',
    districtSlug: 'pathanamthitta',
    city: 'Pathanamthitta',
    citySlugs: ['pathanamthitta', 'thiruvalla', 'adoor', 'pandalam', 'ranni'],
    regionCodes: ['PTHA', 'PATH', 'TVLA'],
    lat: 9.2648,
    lng: 76.787,
    nativeMonitorSupport: false,
  },
  {
    district: 'Alappuzha',
    districtSlug: 'alappuzha',
    city: 'Alappuzha',
    citySlugs: ['alappuzha', 'alleppey', 'cherthala', 'kayamkulam', 'mavelikara', 'chengannur'],
    regionCodes: ['ALAP', 'ALP'],
    lat: 9.4981,
    lng: 76.3388,
    nativeMonitorSupport: false,
  },
  {
    district: 'Kottayam',
    districtSlug: 'kottayam',
    city: 'Kottayam',
    citySlugs: ['kottayam', 'pala', 'changanassery', 'ettumanoor', 'kanjirapally', 'kumarakom'],
    regionCodes: ['KTYM', 'KOTT'],
    lat: 9.5916,
    lng: 76.5222,
    nativeMonitorSupport: false,
  },
  {
    district: 'Idukki',
    districtSlug: 'idukki',
    city: 'Thodupuzha',
    citySlugs: ['idukki', 'thodupuzha', 'kattappana', 'adimali', 'munnar'],
    regionCodes: ['IDUK', 'THOD', 'THDP'],
    lat: 9.9189,
    lng: 77.1025,
    nativeMonitorSupport: false,
  },
  {
    district: 'Ernakulam',
    districtSlug: 'ernakulam',
    city: 'Kochi',
    citySlugs: ['kochi', 'ernakulam', 'aluva', 'angamaly', 'perumbavoor', 'muvattupuzha', 'kothamangalam'],
    regionCodes: ['KOCH'],
    lat: 9.932,
    lng: 76.267,
    nativeMonitorSupport: true,
  },
  {
    district: 'Thrissur',
    districtSlug: 'thrissur',
    city: 'Thrissur',
    citySlugs: ['thrissur', 'chalakudy', 'kodungallur', 'kunnamkulam', 'irinjalakuda', 'guruvayoor'],
    regionCodes: ['THRI', 'TCRI', 'TRSR'],
    lat: 10.5276,
    lng: 76.2144,
    nativeMonitorSupport: false,
  },
  {
    district: 'Palakkad',
    districtSlug: 'palakkad',
    city: 'Palakkad',
    citySlugs: ['palakkad', 'ottapalam', 'pattambi', 'mannarkkad', 'shoranur'],
    regionCodes: ['PALG', 'PKD', 'PLKD'],
    lat: 10.7867,
    lng: 76.6548,
    nativeMonitorSupport: false,
  },
  {
    district: 'Malappuram',
    districtSlug: 'malappuram',
    city: 'Malappuram',
    citySlugs: ['malappuram', 'manjeri', 'perinthalmanna', 'tirur', 'kottakkal', 'ponnani', 'edappal'],
    regionCodes: ['MALP', 'MLP', 'MNJR'],
    lat: 11.051,
    lng: 76.0711,
    nativeMonitorSupport: false,
  },
  {
    district: 'Kozhikode',
    districtSlug: 'kozhikode',
    city: 'Kozhikode',
    citySlugs: ['kozhikode', 'calicut', 'vadakara', 'koyilandy', 'perambra', 'mukkam'],
    regionCodes: ['KOZH', 'CALI', 'CCJ'],
    lat: 11.2588,
    lng: 75.7804,
    nativeMonitorSupport: false,
  },
  {
    district: 'Wayanad',
    districtSlug: 'wayanad',
    city: 'Kalpetta',
    citySlugs: ['wayanad', 'kalpetta', 'sulthan-bathery', 'mananthavady'],
    regionCodes: ['WAYA', 'KALP', 'WYND'],
    lat: 11.6854,
    lng: 76.132,
    nativeMonitorSupport: false,
  },
  {
    district: 'Kannur',
    districtSlug: 'kannur',
    city: 'Kannur',
    citySlugs: ['kannur', 'thalassery', 'payyanur', 'mattanur', 'taliparamba'],
    regionCodes: ['KANN', 'KNR'],
    lat: 11.8745,
    lng: 75.3704,
    nativeMonitorSupport: false,
  },
  {
    district: 'Kasaragod',
    districtSlug: 'kasaragod',
    city: 'Kasaragod',
    citySlugs: ['kasaragod', 'kanhangad', 'nileshwar'],
    regionCodes: ['KSRD', 'KASA', 'KGD'],
    lat: 12.4996,
    lng: 74.9869,
    nativeMonitorSupport: false,
  },
];

export const BMS_KERALA_DISTRICTS = RAW_DISTRICTS.map((entry) => ({
  ...entry,
  primarySlug: entry.citySlugs[0],
  primaryRegionCode: entry.regionCodes[0],
  geohash: encodeGeohash(entry.lat, entry.lng, 3),
}));

export const BMS_DISTRICT_BY_SLUG = new Map(BMS_KERALA_DISTRICTS.map((d) => [d.districtSlug, d]));

export function resolveBmsDistrictEntries(requestedSlugs = []) {
  const filter = (requestedSlugs || []).map((v) => String(v || '').trim().toLowerCase()).filter(Boolean);
  if (!filter.length) return BMS_KERALA_DISTRICTS;
  return BMS_KERALA_DISTRICTS.filter(
    (d) =>
      filter.includes(d.districtSlug) ||
      filter.includes(d.district.toLowerCase()) ||
      d.citySlugs.some((slug) => filter.includes(slug)) ||
      d.regionCodes.some((code) => filter.includes(code.toLowerCase())),
  );
}
