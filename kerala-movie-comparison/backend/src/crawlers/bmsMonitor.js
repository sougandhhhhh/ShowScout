import { deriveDistrict } from '../models/keralaDistrictMap.js';
import { resolveFormatSlug } from '../models/formats.js';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeDateCode(raw) {
  const clean = String(raw ?? '').trim();
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(clean);
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(clean);
  return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : null;
}

function parseTime12or24(timeRaw, timeCodeRaw) {
  const raw = String(timeRaw ?? '').trim();
  const twelve = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(raw);
  if (twelve) {
    let h = Number.parseInt(twelve[1], 10);
    const m = twelve[2];
    const mer = twelve[3].toUpperCase();
    if (mer === 'PM' && h !== 12) h += 12;
    if (mer === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${m}`;
  }
  const twentyFour = /^(\d{1,2}):(\d{2})/.exec(raw);
  if (twentyFour) return `${String(twentyFour[1]).padStart(2, '0')}:${twentyFour[2]}`;
  const code = /^(\d{2})(\d{2})$/.exec(String(timeCodeRaw ?? '').trim());
  if (code) return `${code[1]}:${code[2]}`;
  return null;
}

function lowestPrice(categories = [], explicitPrice = null) {
  const prices = [];
  for (const cat of categories) {
    const n = Number.parseFloat(String(cat.price ?? cat.curPrice ?? '').replace(/[^\d.]/g, ''));
    if (Number.isFinite(n) && n > 0) prices.push(n);
  }
  const exp = Number.parseFloat(String(explicitPrice ?? '').replace(/[^\d.]/g, ''));
  if (Number.isFinite(exp) && exp > 0) prices.push(exp);
  return prices.length ? Math.min(...prices) : null;
}

function formatSeatStatus(categories = [], availableFlag) {
  if (!categories.length) return availableFlag === false ? 'Sold out' : 'Available';
  const codes = categories.map((c) => String(c.status ?? c.availStatus ?? '').trim());
  if (codes.every((c) => c === '0')) return 'Sold out';
  if (codes.some((c) => c === '3')) return 'Available';
  return 'Filling fast';
}

export async function collectBmsMonitor({
  apiUrl = process.env.BMS_API_URL || '',
  apiKey = process.env.BMS_API_KEY || '',
  timeoutMs = 15000,
  maxRetries = 3,
  fetchFn = fetch,
} = {}) {
  const errors = [];
  const baseUrl = String(apiUrl || '').trim().replace(/\/+$/, '');
  if (!baseUrl) {
    errors.push({ stage: 'fetch', message: 'BMS_API_URL is not configured for monitor_api mode.' });
    return { items: [], source: 'bookmyshow-monitor', errors };
  }

  const headers = {
    accept: 'application/json',
    'user-agent': 'ShowScout/1.0 (+https://showscoutindia.vercel.app; bms-monitor)',
    ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
  };

  let payload = null;
  let lastError = null;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (attempt > 0) await sleep(500 * 2 ** (attempt - 1));
    try {
      const resp = await fetchFn(`${baseUrl}/api/v1/dataset`, {
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (resp.status === 401 || resp.status === 403) {
        throw new Error(`BMS Monitor authentication/access denied (HTTP ${resp.status})`);
      }
      if (resp.status === 429 || resp.status >= 500) {
        lastError = new Error(`BMS Monitor HTTP ${resp.status}`);
        continue;
      }
      if (!resp.ok) throw new Error(`BMS Monitor HTTP ${resp.status}`);
      payload = await resp.json();
      lastError = null;
      break;
    } catch (err) {
      lastError = err;
      if (/authentication|access denied/i.test(err.message)) break;
    }
  }

  if (lastError || !Array.isArray(payload)) {
    errors.push({
      stage: 'fetch',
      message: lastError ? lastError.message : 'Unexpected non-array dataset payload from BMS Monitor.',
    });
    return { items: [], source: 'bookmyshow-monitor', errors };
  }

  const nowIso = new Date().toISOString();
  const items = [];
  for (const row of payload) {
    const movie = String(row.movie ?? row.movieName ?? '').trim();
    const theatre = String(row.venue_name ?? row.venueName ?? row.theatre ?? '').trim();
    const showDate = normalizeDateCode(row.date_code ?? row.dateCode ?? row.date);
    const showTime = parseTime12or24(row.time ?? row.showTime, row.time_code);
    if (!movie || !theatre || !showDate || !showTime) continue;

    const city = String(row.city || 'Kochi').trim();
    const derived = deriveDistrict({ address: `${city}, Kerala`, sourceHub: city });
    const district = derived.districtSlug !== 'unassigned' ? derived.district : 'Ernakulam';
    const rawFormat = String(row.screen_attr ?? row.format ?? '2D').trim() || '2D';
    const fmt = resolveFormatSlug(rawFormat);
    const rawLang = String(row.language ?? '').split(/[•|·]/)[0].trim() || 'Malayalam';

    items.push({
      platform: 'bms',
      provider: 'bookmyshow',
      sourceType: 'monitor_api',
      sourceUpdatedAt: row.checked_at || nowIso,
      fetchedAt: nowIso,
      movieName: movie,
      movieExternalId: row.event_code || null,
      theatreName: theatre,
      theatreExternalId: row.venue_code || null,
      city,
      district,
      showDate,
      showTime,
      language: rawLang,
      format: fmt.formatSlug || rawFormat,
      formatRaw: rawFormat,
      formatSlug: fmt.formatSlug,
      price: lowestPrice(row.categories, row.price),
      seatAvailability: formatSeatStatus(row.categories, row.available),
      bookingUrl: row.booking_url || (row.event_code ? `https://in.bookmyshow.com/movies/${city.toLowerCase()}/buytickets/${row.event_code}` : null),
      externalShowId: row.session_id ? String(row.session_id) : null,
    });
  }

  return { items, source: 'BookMyShow-Monitor (/api/v1/dataset)', errors };
}
