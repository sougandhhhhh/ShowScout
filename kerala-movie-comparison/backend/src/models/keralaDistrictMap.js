/**
 * Authoritative local Kerala 14-district mapping (address, PIN code, coordinates).
 *
 * District hubs are catchment areas, not revenue districts (e.g. `wayanad` lists
 * cinemas in Perambra and Thottilpalam, which belong to Kozhikode). This module
 * derives ShowScout's `district` field strictly from the cinema's own address,
 * PIN code, or verified coordinates — never guessing from `source_hub` alone.
 */

export const KERALA_DISTRICTS = [
  { name: 'Thiruvananthapuram', slug: 'thiruvananthapuram', lat: 8.5241, lng: 76.9366 },
  { name: 'Kollam', slug: 'kollam', lat: 8.8932, lng: 76.6141 },
  { name: 'Pathanamthitta', slug: 'pathanamthitta', lat: 9.2648, lng: 76.7870 },
  { name: 'Alappuzha', slug: 'alappuzha', lat: 9.4981, lng: 76.3388 },
  { name: 'Kottayam', slug: 'kottayam', lat: 9.5916, lng: 76.5222 },
  { name: 'Idukki', slug: 'idukki', lat: 9.9189, lng: 77.1025 },
  { name: 'Ernakulam', slug: 'ernakulam', lat: 9.9816, lng: 76.2999 },
  { name: 'Thrissur', slug: 'thrissur', lat: 10.5276, lng: 76.2144 },
  { name: 'Palakkad', slug: 'palakkad', lat: 10.7867, lng: 76.6548 },
  { name: 'Malappuram', slug: 'malappuram', lat: 11.0510, lng: 76.0711 },
  { name: 'Kozhikode', slug: 'kozhikode', lat: 11.2588, lng: 75.7804 },
  { name: 'Wayanad', slug: 'wayanad', lat: 11.6854, lng: 76.1320 },
  { name: 'Kannur', slug: 'kannur', lat: 11.8745, lng: 75.3704 },
  { name: 'Kasaragod', slug: 'kasaragod', lat: 12.4996, lng: 74.9869 },
];

export const DISTRICT_BY_SLUG = new Map(KERALA_DISTRICTS.map((d) => [d.slug, d]));
export const DISTRICT_BY_NAME = new Map(KERALA_DISTRICTS.map((d) => [d.name.toLowerCase(), d]));

/**
 * Unambiguous Kerala place/town/taluk/district keywords sorted from most specific
 * to general, mapped to canonical district name.
 * Note: "Vadakkencherry" (Palakkad) vs "Wadakkanchery" / "Wadakanchery" (Thrissur)
 * and "Paravur" (Ernakulam) vs "Paravoor" (Kollam) are kept distinct carefully.
 */
const ADDRESS_RULES = [
  // Explicit district tokens first
  { district: 'Thiruvananthapuram', patterns: [/\bthiruvananthapuram\b/i, /\btrivandrum\b/i, /\bthampanoor\b/i, /\bakkulam\b/i, /\bkilimanoor\b/i, /\bneyyattinkara\b/i, /\battingal\b/i, /\bvarkala\b/i, /\bnedumangad\b/i, /\bkattakkada\b/i, /\bkazhakkoottam\b/i, /\btechnopark\b/i, /\bpeyad\b/i, /\bpothencode\b/i, /\bvenjaramoodu\b/i, /\bparassala\b/i, /\bkovalam\b/i] },
  { district: 'Kollam', patterns: [/\bkollam\b/i, /\bquilon\b/i, /\bchinnakada\b/i, /\bkarunagappally\b/i, /\bkarunagapally\b/i, /\bkottarakkara\b/i, /\bkottarakara\b/i, /\bpunalur\b/i, /\banchal\b/i, /\bpathanapuram\b/i, /\bchathannoor\b/i, /\bparavoor\b/i, /\boachira\b/i, /\bsasthamkotta\b/i, /\bkundara\b/i] },
  { district: 'Pathanamthitta', patterns: [/\bpathanamthitta\b/i, /\bpandalam\b/i, /\badoor\b/i, /\bthiruvalla\b/i, /\branni\b/i, /\bkonni\b/i, /\bkozhencherry\b/i, /\bmallappally\b/i] },
  { district: 'Alappuzha', patterns: [/\balappuzha\b/i, /\balleppey\b/i, /\bmavelikkara\b/i, /\bmavelikara\b/i, /\bcherthala\b/i, /\bkayamkulam\b/i, /\bchengannur\b/i, /\bharipad\b/i, /\bambalapuzha\b/i, /\bkaichoondi\b/i, /\bmullakkal\b/i, /\bedathua\b/i] },
  { district: 'Kottayam', patterns: [/\bkottayam\b/i, /\bkarukachal\b/i, /\bchanganassery\b/i, /\bettumanoor\b/i, /\bpala\b/i, /\bpalai\b/i, /\bvaikom\b/i, /\bkanjirappally\b/i, /\berattupetta\b/i, /\bpampady\b/i, /\bponkunnam\b/i, /\bmundakayam\b/i, /\bkuravilangad\b/i] },
  { district: 'Idukki', patterns: [/\bidukki\b/i, /\bmarayoor\b/i, /\bthodupuzha\b/i, /\bmunnar\b/i, /\bkattappana\b/i, /\badimali\b/i, /\bkumily\b/i, /\bnedumkandam\b/i, /\bpeermade\b/i, /\bvagamon\b/i, /\bthekkady\b/i] },
  { district: 'Ernakulam', patterns: [/\bernakulam\b/i, /\bkochi\b/i, /\bcochin\b/i, /\bedappally\b/i, /\bkakkanad\b/i, /\bkalady\b/i, /\bangamaly\b/i, /\barakkunnam\b/i, /\bkoothattukulam\b/i, /\baluva\b/i, /\bperumbavoor\b/i, /\bmuvattupuzha\b/i, /\bkothamangalam\b/i, /\bnorth paravur\b/i, /\bparavur\b/i, /\btripunithura\b/i, /\bthrippunithura\b/i, /\bkalamassery\b/i, /\bkacheripady\b/i, /\bfort kochi\b/i, /\bpiravom\b/i, /\bnedumbassery\b/i, /\bvypin\b/i, /\bvyttila\b/i, /\bmaradu\b/i] },
  { district: 'Thrissur', patterns: [/\bthrissur\b/i, /\btrichur\b/i, /\bwadakkanchery\b/i, /\bwadakanchery\b/i, /\bchoondal\b/i, /\bamballur\b/i, /\bpudukkad\b/i, /\bashtamichira\b/i, /\bmala\b/i, /\bchalakudy\b/i, /\bkunnamkulam\b/i, /\bguruvayur\b/i, /\bguruvayoor\b/i, /\birinjalakuda\b/i, /\bkodungallur\b/i, /\bchavakkad\b/i, /\bkechery\b/i, /\bkuttanellur\b/i, /\bpuzhakkal\b/i, /\bswaraj round\b/i] },
  { district: 'Palakkad', patterns: [/\bpalakkad\b/i, /\bpalghat\b/i, /\bvadakkencherry\b/i, /\bvadakkenchery\b/i, /\bkozhinjampara\b/i, /\bkollengode\b/i, /\bkoottanad\b/i, /\bpattambi\b/i, /\bottapalam\b/i, /\bmannarkkad\b/i, /\bchittur\b/i, /\bshoranur\b/i, /\balathur\b/i, /\bcherpulassery\b/i, /\bnenmara\b/i, /\bwalayar\b/i, /\bparakkunnam\b/i] },
  { district: 'Malappuram', patterns: [/\bmalappuram\b/i, /\bmanjeri\b/i, /\bperinthalmanna\b/i, /\btirur\b/i, /\bkottakkal\b/i, /\bponnani\b/i, /\bedappal\b/i, /\bvalanchery\b/i, /\btanur\b/i, /\bkondotty\b/i, /\bpandikkad\b/i, /\bmelattur\b/i, /\bnilambur\b/i, /\bwandoor\b/i, /\bthirurangadi\b/i, /\bkaruvambram\b/i] },
  { district: 'Kozhikode', patterns: [/\bkozhikode\b/i, /\bcalicut\b/i, /\bperambra\b/i, /\bthottilpalam\b/i, /\bmukkam\b/i, /\bkakkattil\b/i, /\bvadakara\b/i, /\bkoyilandy\b/i, /\bquilandy\b/i, /\bbalussery\b/i, /\bthamarassery\b/i, /\bkoduvally\b/i, /\bferoke\b/i, /\bramanattukara\b/i, /\bkunnamangalam\b/i, /\barayidathupalam\b/i, /\bhilite mall.*kozhikode/i, /\bmenhaniam\b/i] },
  { district: 'Wayanad', patterns: [/\bwayanad\b/i, /\bkalpetta\b/i, /\bsulthan bathery\b/i, /\bsultan bathery\b/i, /\bmananthavady\b/i, /\bvythiri\b/i, /\bmeenangadi\b/i, /\bpulpally\b/i, /\bmadiyur\b/i] },
  { district: 'Kannur', patterns: [/\bkannur\b/i, /\bcannanore\b/i, /\bthalassery\b/i, /\btellicherry\b/i, /\bpayyanur\b/i, /\bpayyannur\b/i, /\bmattannur\b/i, /\bmattanur\b/i, /\btaliparamba\b/i, /\biritty\b/i, /\bkuthuparamba\b/i, /\bthavakkara\b/i, /\bthazhachovva\b/i, /\belayavoor\b/i] },
  { district: 'Kasaragod', patterns: [/\bkasaragod\b/i, /\bkasargod\b/i, /\bkanhangad\b/i, /\bcheruvathur\b/i, /\bparappa\b/i, /\bnileshwar\b/i, /\bneeleshwaram\b/i, /\bbekal\b/i, /\bupppala\b/i, /\buppala\b/i, /\bkumbala\b/i, /\btrikkaripur\b/i, /\bthrikaripur\b/i] },
];

/** Extracts 6-digit Indian PIN code when present in address. */
export function extractPinCode(address) {
  const match = /\b(6[789]\d{4})\b/.exec(String(address ?? ''));
  return match ? match[1] : null;
}

/**
 * Excludes neighbouring states / union territories (Mahe 673310, Lakshadweep 68255x,
 * Tamil Nadu / Karnataka).
 */
export function isNonKeralaLocation({ address, state, pin, lat = null, lng = null } = {}) {
  const addr = String(address ?? '').toLowerCase();
  const st = String(state ?? '').trim().toLowerCase();
  if (st && st !== 'kerala') return true;
  if (/\b(tamil nadu|karnataka|puducherry|pondicherry|lakshadweep|maharashtra|andhra pradesh|telangana|goa)\b/i.test(addr)) {
    return true;
  }
  if (pin) {
    if (pin === '673310') return true; // Mahe (Puducherry)
    if (/^68255\d$/.test(pin)) return true; // Lakshadweep
    if (!/^6(?:7\d|8\d|9[0-5])\d{3}$/.test(pin)) return true;
  }
  const hasLat = lat !== null && lat !== undefined && lat !== '' && Number.isFinite(Number(lat));
  const hasLng = lng !== null && lng !== undefined && lng !== '' && Number.isFinite(Number(lng));
  if (hasLat && hasLng) {
    const nLat = Number(lat);
    const nLng = Number(lng);
    if (nLat < 8.15 || nLat > 12.85 || nLng < 74.80 || nLng > 77.60) return true;
  }
  return false;
}

export function isInsideKeralaBounds(lat, lng) {
  if (lat === null || lat === undefined || lat === '' || lng === null || lng === undefined || lng === '') return false;
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return false;
  return nLat >= 8.15 && nLat <= 12.85 && nLng >= 74.80 && nLng <= 77.55;
}

/** Checks whether text/coordinates show Kerala provenance. */
export function isKeralaEvidence({ address, state, pin, lat, lng } = {}) {
  if (isNonKeralaLocation({ address, state, pin, lat, lng })) return false;
  const st = String(state ?? '').trim().toLowerCase();
  if (st === 'kerala') return true;
  const addr = String(address ?? '');
  if (/\bkerala\b/i.test(addr)) return true;
  const resolvedPin = pin || extractPinCode(addr);
  if (resolvedPin && /^6(?:7[0-9]|8[0-9]|9[0-5])\d{3}$/.test(resolvedPin) && resolvedPin !== '673310' && !/^68255\d$/.test(resolvedPin)) {
    return true;
  }
  if (isInsideKeralaBounds(lat, lng)) {
    // Reject obvious Karnataka/Tamil Nadu inland corners inside bounding box
    if (lat > 12.25 && lng > 75.75) return false; // Kodagu / Mysore plateau
    if (lat > 11.75 && lng > 76.40) return false; // Bandipur / Gundlupet / Nanjangud / Chamarajanagara
    if (lat >= 10.42 && lat <= 12.25 && lng > 76.90) return false; // Coimbatore / Pollachi / Udumalpet / Nilgiris
    if (lat < 10.42 && lng > 77.26) return false; // Theni / Bodi / Tenkasi / Tirunelveli
    if (lat < 8.45 && lng > 77.19) return false; // Kanyakumari / Nagercoil
    return true;
  }
  return false;
}

/** Maps unambiguous Kerala PIN prefixes/ranges to a district name. */
export function districtFromPin(pin) {
  if (!pin || !/^\d{6}$/.test(pin)) return null;
  if (pin === '673310' || /^68255\d$/.test(pin)) return null;
  const num = Number.parseInt(pin, 10);
  if (pin.startsWith('695')) return 'Thiruvananthapuram';
  if (pin.startsWith('691')) return 'Kollam';
  if (pin.startsWith('688')) return 'Alappuzha';
  if (pin.startsWith('685')) return 'Idukki';
  if (pin.startsWith('682')) return 'Ernakulam';
  if (pin.startsWith('680')) return 'Thrissur';
  if (pin.startsWith('678')) return 'Palakkad';
  if (pin.startsWith('676')) return 'Malappuram';
  if (pin.startsWith('671')) return 'Kasaragod';
  if (pin.startsWith('670')) return 'Kannur';
  if (pin.startsWith('673')) {
    if ((num >= 673121 && num <= 673124) || (num >= 673575 && num <= 673596)) return 'Wayanad';
    if (num >= 673631 && num <= 673659) return null; // Shared Kozhikode/Malappuram border
    return 'Kozhikode';
  }
  if (pin.startsWith('686')) {
    if (num === 686662) return 'Ernakulam'; // Koothattukulam
    return 'Kottayam';
  }
  if (pin.startsWith('689')) {
    if (num >= 689121 && num <= 689126) return 'Alappuzha'; // Chengannur
    return 'Pathanamthitta';
  }
  if (pin.startsWith('690')) {
    if (num >= 690101 && num <= 690576) return 'Alappuzha';
    return null;
  }
  return null;
}

/** Haversine distance in kilometres. */
export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Derives ShowScout's canonical Kerala district from a cinema's address, PIN code,
 * or coordinates. Returns `'unassigned'` when none resolves cleanly inside Kerala.
 */
export function deriveDistrict({ address = '', name = '', state = '', pin: explicitPin = null, lat = null, lng = null } = {}) {
  const pin = explicitPin || extractPinCode(address);
  if (isNonKeralaLocation({ address, state, pin, lat, lng })) {
    return {
      district: 'unassigned',
      districtSlug: 'unassigned',
      confidence: null,
      pin,
      reason: 'outside_kerala_bounds_or_state',
    };
  }

  // 1. Address (plus venue locality text when address is partial)
  const hay = [address, name].filter(Boolean).join(', ');
  for (const rule of ADDRESS_RULES) {
    if (rule.patterns.some((pattern) => pattern.test(hay))) {
      const entry = DISTRICT_BY_NAME.get(rule.district.toLowerCase());
      return {
        district: entry.name,
        districtSlug: entry.slug,
        confidence: 'address',
        pin,
        reason: `matched address token (${entry.name})`,
      };
    }
  }

  // 2. PIN code
  if (pin) {
    const byPin = districtFromPin(pin);
    if (byPin) {
      const entry = DISTRICT_BY_NAME.get(byPin.toLowerCase());
      return {
        district: entry.name,
        districtSlug: entry.slug,
        confidence: 'pin',
        pin,
        reason: `matched PIN ${pin}`,
      };
    }
  }

  // 3. Coordinates (nearest district centroid inside Kerala bounds)
  const hasCoords = lat !== null && lat !== undefined && lat !== '' && lng !== null && lng !== undefined && lng !== '';
  const numLat = hasCoords ? Number(lat) : NaN;
  const numLng = hasCoords ? Number(lng) : NaN;
  if (Number.isFinite(numLat) && Number.isFinite(numLng) && isKeralaEvidence({ address, state, pin, lat: numLat, lng: numLng })) {
    let best = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const d of KERALA_DISTRICTS) {
      const dist = haversineKm(numLat, numLng, d.lat, d.lng);
      if (dist < bestDist) {
        bestDist = dist;
        best = d;
      }
    }
    if (best) {
      return {
        district: best.name,
        districtSlug: best.slug,
        confidence: 'coordinates',
        pin,
        reason: `nearest district centroid (${bestDist.toFixed(1)} km)`,
      };
    }
  }

  return {
    district: 'unassigned',
    districtSlug: 'unassigned',
    confidence: null,
    pin,
    reason: 'no address, PIN or Kerala coordinate match',
  };
}

/** Computes nearest listed theatres for a district with 0 own District theatres. */
export function nearestTheatresForDistrict(districtSlug, theatres, limit = 5) {
  const target = DISTRICT_BY_SLUG.get(String(districtSlug || '').toLowerCase());
  if (!target || !Array.isArray(theatres) || !theatres.length) return [];

  return theatres
    .filter((t) => t && t.districtSlug !== target.slug && t.district !== 'unassigned')
    .map((t) => {
      const hasCoords = Number.isFinite(t.lat) && Number.isFinite(t.lng) && t.lat !== 0 && t.lng !== 0;
      const distKm = hasCoords ? haversineKm(target.lat, target.lng, t.lat, t.lng) : Number.POSITIVE_INFINITY;
      return {
        ...t,
        distanceKm: Number.isFinite(distKm) ? Number(distKm.toFixed(1)) : null,
      };
    })
    .sort((a, b) => (a.distanceKm ?? Number.POSITIVE_INFINITY) - (b.distanceKm ?? Number.POSITIVE_INFINITY))
    .slice(0, limit);
}
