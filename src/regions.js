export const DISTRICT_GROUPS = [
  {
    region: 'Northern Kerala',
    districts: [
      { name: 'Kasaragod', slug: 'kasaragod', lat: 12.4996, lng: 74.9869 },
      { name: 'Kannur', slug: 'kannur', lat: 11.8745, lng: 75.3704 },
      { name: 'Wayanad', slug: 'wayanad', lat: 11.6854, lng: 76.1320 },
      { name: 'Kozhikode', slug: 'kozhikode', lat: 11.2588, lng: 75.7804 },
      { name: 'Malappuram', slug: 'malappuram', lat: 11.0510, lng: 76.0711 },
    ],
  },
  {
    region: 'Central Kerala',
    districts: [
      { name: 'Palakkad', slug: 'palakkad', lat: 10.7867, lng: 76.6548 },
      { name: 'Thrissur', slug: 'thrissur', lat: 10.5276, lng: 76.2144 },
      { name: 'Ernakulam', slug: 'ernakulam', lat: 9.9816, lng: 76.2999 },
      { name: 'Idukki', slug: 'idukki', lat: 9.9189, lng: 77.1025 },
      { name: 'Kottayam', slug: 'kottayam', lat: 9.5916, lng: 76.5222 },
    ],
  },
  {
    region: 'Southern Kerala',
    districts: [
      { name: 'Alappuzha', slug: 'alappuzha', lat: 9.4981, lng: 76.3388 },
      { name: 'Pathanamthitta', slug: 'pathanamthitta', lat: 9.2648, lng: 76.7870 },
      { name: 'Kollam', slug: 'kollam', lat: 8.8932, lng: 76.6141 },
      { name: 'Thiruvananthapuram', slug: 'thiruvananthapuram', lat: 8.5241, lng: 76.9366 },
    ],
  },
];

export const ALL_DISTRICTS = DISTRICT_GROUPS.flatMap((group) => group.districts);

const LOCALITY_DISTRICT_CENTERS = [
  { name: 'Vadakara', district: 'Kozhikode', lat: 11.6085, lng: 75.5915 },
];

export const DISTRICT_ALIASES = {
  kochi: 'Ernakulam',
  cochin: 'Ernakulam',
  ernakulam: 'Ernakulam',
  trivandrum: 'Thiruvananthapuram',
  tvm: 'Thiruvananthapuram',
  thiruvananthapuram: 'Thiruvananthapuram',
  calicut: 'Kozhikode',
  clt: 'Kozhikode',
  kozhikode: 'Kozhikode',
  vadakara: 'Kozhikode',
  vatakara: 'Kozhikode',
  badagara: 'Kozhikode',
  alleppey: 'Alappuzha',
  alappuzha: 'Alappuzha',
  trichur: 'Thrissur',
  thrissur: 'Thrissur',
  quilon: 'Kollam',
  kollam: 'Kollam',
  cannanore: 'Kannur',
  kannur: 'Kannur',
  palghat: 'Palakkad',
  palakkad: 'Palakkad',
  kottyam: 'Kottayam',
  kottayam: 'Kottayam',
  malappuram: 'Malappuram',
  kasaragod: 'Kasaragod',
  idukki: 'Idukki',
  pathanamthitta: 'Pathanamthitta',
  wayanad: 'Wayanad',
};

export const DISTRICT_SEARCH_HINTS = {
  Ernakulam: 'kochi cochin',
  Thiruvananthapuram: 'trivandrum tvm',
  Kozhikode: 'calicut clt vadakara vatakara badagara',
  Alappuzha: 'alleppey',
  Thrissur: 'trichur',
  Kollam: 'quilon',
  Kannur: 'cannanore',
  Palakkad: 'palghat',
  Kottayam: 'kottyam',
};

export function resolveDistrictQuery(value) {
  const clean = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^district of /, '')
    .replace(/ district$/, '');
  if (!clean) return null;
  if (DISTRICT_ALIASES[clean]) return DISTRICT_ALIASES[clean];
  const prefixAlias = Object.entries(DISTRICT_ALIASES).find(([alias]) => alias.startsWith(clean) && clean.length >= 3);
  if (prefixAlias) return prefixAlias[1];
  const exact = ALL_DISTRICTS.find((d) => d.name.toLowerCase() === clean);
  if (exact) return exact.name;
  const partial = ALL_DISTRICTS.find((d) => d.name.toLowerCase().startsWith(clean) && clean.length >= 3);
  return partial ? partial.name : null;
}

export function districtLabel(value) {
  return resolveDistrictQuery(value) ?? String(value ?? '');
}

export function nearestDistrict(lat, lng) {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    return null;
  }

  const distanceKm = (pointLat, pointLng) => {
    const toRadians = (degrees) => degrees * Math.PI / 180;
    const dLat = toRadians(pointLat - latitude);
    const dLng = toRadians(pointLng - longitude);
    const a = Math.sin(dLat / 2) ** 2
      + Math.cos(toRadians(latitude)) * Math.cos(toRadians(pointLat)) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  const nearbyLocality = LOCALITY_DISTRICT_CENTERS.find(
    (locality) => distanceKm(locality.lat, locality.lng) <= 15,
  );
  if (nearbyLocality) return nearbyLocality.district;

  let best = ALL_DISTRICTS[0];
  let minDistance = Number.POSITIVE_INFINITY;
  for (const item of ALL_DISTRICTS) {
    const distance = distanceKm(item.lat, item.lng);
    if (distance < minDistance) {
      minDistance = distance;
      best = item;
    }
  }
  return best.name;
}

export const TIME_OF_DAY_GROUPS = [
  { key: 'all', label: 'All times', range: '' },
  { key: 'morning', label: 'Morning', range: 'Before 12 PM' },
  { key: 'afternoon', label: 'Afternoon', range: '12 – 4 PM' },
  { key: 'evening', label: 'Evening', range: '4 – 8 PM' },
  { key: 'night', label: 'Night', range: 'After 8 PM' },
];

/** Extracts IST hour (0-23) from an ISO string or "1:30 PM" display label. */
export function extractHourIST(startsAtOrTime) {
  const raw = String(startsAtOrTime ?? '').trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      const hourStr = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        hour12: false,
      }).format(parsed);
      const hr = Number.parseInt(hourStr, 10);
      if (Number.isFinite(hr)) return hr % 24;
    }
  }
  const match = raw.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!match) return null;
  let hr = Number.parseInt(match[1], 10);
  const ampm = (match[3] ?? '').toUpperCase();
  if (ampm === 'PM' && hr < 12) hr += 12;
  if (ampm === 'AM' && hr === 12) hr = 0;
  return hr;
}

export function timeOfDayBucket(startsAtOrTime) {
  const hr = extractHourIST(startsAtOrTime);
  if (hr === null) return 'evening';
  if (hr < 12) return 'morning';
  if (hr < 16) return 'afternoon';
  if (hr < 20) return 'evening';
  return 'night';
}
