import { describe, expect, it, vi } from 'vitest';
import {
  BookMyShowMonitorService,
  KERALA_DISTRICT_DEFS,
  buildIstStartsAt,
  extractLowestPriceInr,
  isExpiredShowtime,
  loadBmsConfig,
  mapKeralasDistrict,
  normalizeBmsPayload,
  normalizeFormatLabel,
  normalizeMovieTitle,
  normalizeShowDate,
  normalizeShowTime,
  normalizeTheatreName,
  parseAvailability,
  parseCsvToBmsItems,
  splitBmsLanguageMetadata,
  theatreMatchKey,
} from './index';
import type { FetchLike } from './client';
import type { BmsConfig } from './types';

function makeConfig(overrides: Partial<BmsConfig> = {}): BmsConfig {
  return {
    enabled: true,
    method: 'monitor_api',
    apiUrl: 'https://monitor.example.internal',
    apiKey: 'test-token-123',
    refreshIntervalSec: 300,
    timeoutMs: 2000,
    maxRetries: 2,
    retryBaseDelayMs: 5,
    ...overrides,
  };
}

describe('BookMyShow-Monitor configuration & parsing', () => {
  it('loads BMS env config without hardcoding secrets and enforces minimum interval', () => {
    const cfg = loadBmsConfig({
      BMS_ENABLED: 'true',
      BMS_METHOD: 'monitor_api',
      BMS_API_URL: 'http://127.0.0.1:8085/',
      BMS_API_KEY: 'secret-token',
      BMS_REFRESH_INTERVAL: '15',
    });
    expect(cfg.enabled).toBe(true);
    expect(cfg.method).toBe('monitor_api');
    expect(cfg.apiUrl).toBe('http://127.0.0.1:8085');
    expect(cfg.apiKey).toBe('secret-token');
    expect(cfg.refreshIntervalSec).toBe(60); // clamped to 60s minimum

    const disabledCfg = loadBmsConfig({});
    expect(disabledCfg.enabled).toBe(false);
    expect(disabledCfg.apiKey).toBe('');
  });

  it('converts YYYYMMDD dates, 12h/24h times, IST startsAt, and formats accurately', () => {
    expect(normalizeShowDate('20261210')).toBe('2026-12-10');
    expect(normalizeShowDate('2026-12-10')).toBe('2026-12-10');
    expect(normalizeShowTime('06:35 PM')?.time24).toBe('18:35');
    expect(normalizeShowTime('18:35')?.time24).toBe('18:35');
    expect(normalizeShowTime('12:15 AM')?.time24).toBe('00:15');
    expect(buildIstStartsAt('2026-12-10', '18:35')?.startsAt).toBe('2026-12-10T18:35:00+05:30');
    expect(normalizeFormatLabel('ATMOS 2D').format).toBe('Dolby Atmos');
    expect(normalizeFormatLabel('IMAX 3D').format).toBe('IMAX 3D');
    expect(normalizeFormatLabel('4DX').format).toBe('4DX');
  });

  it('normalizes price categories and BMS availStatus tiers without fabricating seat counts', () => {
    const avail = parseAvailability([
      { name: 'RECLINER', price: '450.00', status: '1', label: 'Almost Full' },
      { name: 'EXECUTIVE', price: '210', status: '3', label: 'Available' },
    ]);
    expect(avail.status).toBe('selling');
    expect(avail.available).toBe(true);
    expect(avail.availableSeats).toBeNull();
    expect(avail.categories).toHaveLength(2);
    expect(extractLowestPriceInr(avail.categories, null)).toBe(210);

    const soldOut = parseAvailability([{ name: 'CLUB', price: '190', status: '0' }], false);
    expect(soldOut.status).toBe('sold_out');
    expect(soldOut.availableSeats).toBeNull();
  });
});

describe('Booking link provenance', () => {
  it('only returns a valid URL supplied by the source', () => {
    const show = {
      movie: 'Example film', event_code: 'ET00411111', city: 'kochi',
      venue_name: 'Example Cinema', venue_code: 'TEST', date_code: '20261210', time: '18:30',
    };
    const options = { nowMs: Date.parse('2026-12-10T10:00:00+05:30') };
    expect(normalizeBmsPayload([show], options).shows[0].bookingUrl).toBeNull();
    expect(normalizeBmsPayload([{ ...show, booking_url: 'javascript:alert(1)' }], options).shows[0].bookingUrl).toBeNull();
    expect(normalizeBmsPayload([{ ...show, booking_url: 'https://example.com/show/123' }], options).shows[0].bookingUrl).toBe('https://example.com/show/123');
  });
});

describe('Kerala 14-district mapping, movie/theatre matching & duplicate prevention', () => {
  it('defines all 14 Kerala districts and accurately reports Kochi as the sole native city', () => {
    expect(KERALA_DISTRICT_DEFS).toHaveLength(14);
    const native = KERALA_DISTRICT_DEFS.filter((d) => d.nativeBmsSupport);
    expect(native.map((d) => d.slug)).toEqual(['ernakulam']);

    expect(mapKeralasDistrict({ city: 'kochi' }).districtSlug).toBe('ernakulam');
    expect(mapKeralasDistrict({ city: 'trivandrum' }).districtSlug).toBe('thiruvananthapuram');
    expect(mapKeralasDistrict({ city: 'calicut' }).districtSlug).toBe('kozhikode');
    expect(mapKeralasDistrict({ venueName: 'Aries Plex SL Cinemas, Trivandrum' }).districtSlug).toBe('thiruvananthapuram');
  });

  it('normalizes movie titles and venue spelling variations for matching', () => {
    expect(normalizeMovieTitle('Rekhachithram (Malayalam)')).toBe('rekhachithram');
    expect(splitBmsLanguageMetadata('Malayalam • IMAX 3D')).toEqual({
      language: 'Malayalam',
      formatHint: 'IMAX 3D',
    });

    expect(normalizeTheatreName('PVR: LuLu Mall (Gold), Kochi')).toBe(
      normalizeTheatreName('PVR Lulu Edappally'),
    );
    expect(theatreMatchKey('Vanitha Cineplex, Edappally', 'ernakulam')).toBe(
      theatreMatchKey('Vanitha Multiplex Kochi', 'ernakulam'),
    );
  });

  it('prunes expired showtimes, removes duplicate slots, and flags rejected rows', () => {
    const nowMs = Date.parse('2026-12-10T10:00:00+05:30');
    expect(isExpiredShowtime('2026-12-10T09:00:00+05:30', nowMs)).toBe(true);
    expect(isExpiredShowtime('2026-12-10T14:00:00+05:30', nowMs)).toBe(false);

    const payload = [
      {
        movie: 'Rekhachithram',
        event_code: 'ET00411111',
        city: 'kochi',
        venue_name: 'PVR: LuLu Mall, Kochi',
        venue_code: 'PVRL',
        date_code: '20261210',
        time: '09:00 AM', // expired
        screen_attr: '2D',
        language: 'Malayalam',
        categories: [{ name: 'CLASSIC', price: '190', status: '3' }],
      },
      {
        movie: 'Rekhachithram',
        event_code: 'ET00411111',
        city: 'kochi',
        venue_name: 'PVR: LuLu Mall, Kochi',
        venue_code: 'PVRL',
        date_code: '20261210',
        time: '06:30 PM',
        screen_attr: 'IMAX 2D',
        language: 'Malayalam',
        categories: [{ name: 'PRIME', price: '320', status: '3' }],
      },
      // Duplicate of 06:30 PM with spelling variation in venue name
      {
        movie: 'Rekhachithram',
        event_code: 'ET00411111',
        city: 'ernakulam',
        venue_name: 'PVR Lulu',
        venue_code: 'PVRL',
        date_code: '2026-12-10',
        time: '18:30',
        screen_attr: 'IMAX 2D',
        language: 'Malayalam',
        categories: [{ name: 'PRIME', price: '320', status: '3' }],
      },
      {
        // missing timing -> rejected
        movie: 'Incomplete Entry',
        city: 'kochi',
        venue_name: 'Shenoys',
        date_code: '20261210',
        time: '',
      },
    ];

    const normalized = normalizeBmsPayload(payload, { nowMs, pruneExpired: true });
    expect(normalized.expiredRemoved).toBe(1);
    expect(normalized.rejectedCount).toBe(1);
    expect(normalized.shows).toHaveLength(1);
    expect(normalized.theatres).toHaveLength(1);
    expect(normalized.shows[0].priceFromPaise).toBe(32000);
    expect(normalized.shows[0].districtSlug).toBe('ernakulam');
  });

  it('parses CSV manual import rows cleanly', () => {
    const items = parseCsvToBmsItems(
      [
        'movie,theatre,city,date,time,format,language,price,booking_url',
        'Rekhachithram,PVR LuLu,Kochi,2026-12-10,19:15,2D,Malayalam,210,https://in.bookmyshow.com/kochi',
      ].join('\n'),
    );
    expect(items).toHaveLength(1);
    expect(items[0].price).toBe(210);
  });
});

describe('API connectivity, exponential backoff, Cloudflare block handling & comparison', () => {
  it('retries transient 502 errors with backoff and avoids overwriting existing data on duplicate hashes', async () => {
    const nowMs = Date.parse('2026-12-10T10:00:00+05:30');
    let calls = 0;
    const fetchMock: FetchLike = vi.fn(async (url, init) => {
      calls += 1;
      const hdrs = (init?.headers ?? {}) as Record<string, string>;
      expect(hdrs.authorization ?? hdrs.Authorization).toBe('Bearer test-token-123');
      expect(String(url)).toContain('/api/v1/dataset');
      if (calls === 1) {
        return new Response('Bad Gateway', { status: 502 });
      }
      return new Response(
        JSON.stringify([
          {
            movie: 'Rekhachithram',
            event_code: 'ET00411111',
            city: 'kochi',
            venue_name: 'PVR: LuLu Mall, Kochi',
            venue_code: 'PVRL',
            date_code: '20991210',
            time: '18:30',
            screen_attr: '2D',
            language: 'Malayalam',
            categories: [{ name: 'PRIME', price: '220', status: '3' }],
          },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    const service = new BookMyShowMonitorService({ config: makeConfig(), fetchFn: fetchMock });
    const first = await service.syncNow({ nowMs });
    expect(first.ok).toBe(true);
    expect(first.status).toBe('connected');
    expect(first.fetched).toBe(1);
    expect(first.duplicate).toBe(false);
    expect(calls).toBe(2);

    const second = await service.syncNow({ nowMs: nowMs + 60_000 });
    expect(second.ok).toBe(true);
    expect(second.duplicate).toBe(true);
    expect(service.getStatus().duplicateSkips).toBe(1);
  });

  it('halts immediately without bypassing Cloudflare when receiving 403/503 challenge', async () => {
    let calls = 0;
    const blockedFetch: FetchLike = vi.fn(async () => {
      calls += 1;
      return new Response('<html>Just a moment... Cloudflare Turnstile</html>', { status: 403 });
    });

    const service = new BookMyShowMonitorService({ config: makeConfig(), fetchFn: blockedFetch });
    const result = await service.syncNow();
    expect(result.ok).toBe(false);
    expect(result.status).toBe('blocked');
    expect(calls).toBe(1); // zero retries on Cloudflare block
    expect(service.getStatus().failedRequests).toBe(1);
    expect(service.getStatus().lastSuccessAt).toBeNull();
  });

  it('never claims successful sync or sets lastSuccessAt when 0 shows are returned', async () => {
    const emptyFetch: FetchLike = vi.fn(async () => new Response('[]', { status: 200 }));
    const service = new BookMyShowMonitorService({ config: makeConfig(), fetchFn: emptyFetch });
    const emptyRes = await service.syncNow();
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.fetched).toBe(0);
    expect(service.getStatus().connectionStatus).not.toBe('connected');
    expect(service.getStatus().lastSuccessAt).toBeNull();
    expect(service.getStatus().operationalDistrictsCount).toBe(0);

    const blockedWatchFetch: FetchLike = vi.fn(async (url) => {
      if (String(url).includes('/api/v1/dataset')) return new Response('[]', { status: 200 });
      return new Response(JSON.stringify([{ id: 1, title: 'Test', event_code: 'ET00439706', city: 'kochi', status: 'blocked', last_result: { status: 'blocked', detail: 'Cloudflare 403', shows: [] } }]), { status: 200 });
    });
    const blockedService = new BookMyShowMonitorService({ config: makeConfig(), fetchFn: blockedWatchFetch });
    const blockedRes = await blockedService.syncNow();
    expect(blockedRes.ok).toBe(false);
    expect(blockedRes.status).toBe('blocked');
    expect(blockedService.getStatus().lastSuccessAt).toBeNull();
  });

  it('compares District vs BookMyShow showtimes, common theatres, and price differences', () => {
    const nowMs = Date.parse('2026-12-10T10:00:00+05:30');
    const service = new BookMyShowMonitorService({ config: makeConfig({ method: 'manual', apiUrl: '', apiKey: '' }) });
    service.importAuthorizedPayload(
      [
        {
          movie: 'Rekhachithram',
          event_code: 'ET00411111',
          city: 'kochi',
          venue_name: 'PVR: LuLu Mall, Kochi',
          venue_code: 'PVRL',
          date_code: '20261211',
          time: '18:30',
          screen_attr: '2D',
          language: 'Malayalam',
          categories: [{ name: 'PRIME', price: '250', status: '3' }],
        },
        {
          movie: 'Rekhachithram',
          event_code: 'ET00411111',
          city: 'kochi',
          venue_name: 'Cinepolis Centre Square Mall',
          venue_code: 'CNCS',
          date_code: '20261211',
          time: '21:15',
          screen_attr: '2D',
          language: 'Malayalam',
          categories: [{ name: 'GOLD', price: '280', status: '2' }],
        },
      ],
      { nowMs },
    );

    const report = service.compareWithDistrict({
      districtMovies: [
        {
          id: 'mov-rekha',
          slug: 'rekhachithram',
          title: 'Rekhachithram',
        },
      ],
      districtTheatres: [
        {
          id: 'thr-lulu',
          name: 'PVR Lulu Edappally',
          district: 'Ernakulam',
          districtSlug: 'ernakulam',
          lastUpdatedAt: '2026-12-10T09:50:00+05:30',
          shows: [
            {
              id: 'shw-1',
              movieId: 'mov-rekha',
              startsAt: '2026-12-11T18:30:00+05:30',
              format: '2D',
              language: 'Malayalam',
              priceFromPaise: 21000,
              status: 'selling',
              bookingUrl: 'https://district.in/book',
              lastUpdatedAt: '2026-12-10T09:50:00+05:30',
            },
          ],
        },
      ],
      districtLastUpdatedAt: '2026-12-10T09:50:00+05:30',
      movieTitleFilter: 'Rekhachithram',
    });

    expect(report.summary.commonTheatresCount).toBe(1);
    expect(report.summary.bmsOnlyTheatresCount).toBe(1);
    expect(report.summary.commonMoviesCount).toBe(1);
    expect(report.summary.bothSlotsCount).toBe(1);
    expect(report.summary.bmsOnlySlotsCount).toBe(1);

    const lulu = report.theatres.find((t) => t.presence === 'common');
    expect(lulu?.slots[0].availabilityMode).toBe('both');
    expect(lulu?.slots[0].priceDiffPaise).toBe(4000); // BMS 250 vs District 210 -> +40 INR
    expect(lulu?.slots[0].cheaperProvider).toBe('district');
  });
});
