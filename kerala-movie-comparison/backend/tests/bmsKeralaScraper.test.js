import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { closeDb, platformIdByCode } from '../src/database/index.js';
import { BMS_KERALA_DISTRICTS } from '../src/models/bmsKeralaRegions.js';
import {
  collectBmsKeralaAllDistricts,
  discoverBmsMovies,
  expireOutdatedBmsShowtimes,
  parsePrimaryDynamicResponse,
} from '../src/crawlers/bmsKeralaScraper.js';
import { getBmsOperationalStatus } from '../src/services/bmsStatus.js';
import { ingestShows } from '../src/services/ingest.js';
import { freshDb, makeShow } from './helpers.js';

let db;

beforeEach(() => {
  db = freshDb();
});

afterEach(() => {
  closeDb();
});

test('BMS_KERALA_DISTRICTS covers all 14 Kerala districts with valid coordinates and geohashes', () => {
  assert.equal(BMS_KERALA_DISTRICTS.length, 14);
  for (const d of BMS_KERALA_DISTRICTS) {
    assert.ok(d.district);
    assert.ok(d.districtSlug);
    assert.ok(d.regionCodes.length >= 1);
    assert.equal(d.geohash.length, 3);
  }
});

test('parsePrimaryDynamicResponse extracts venues, showtimes, availability tiers, and sibling format codes', () => {
  const payload = {
    data: {
      topStickyWidgets: [
        {
          type: 'horizontal-text-list',
          data: [{ leftText: { data: [{ components: [{ text: 'Malayalam • 2D' }] }] } }],
        },
        {
          type: 'horizontal-block-list',
          data: [
            { id: '20261210', styleId: 'date-selected' },
            { id: '20261211', styleId: 'date-disabled' },
          ],
        },
      ],
      bottomSheetData: {
        'format-selector': {
          widgets: [{ type: 'vertical-text-list', data: [{ styleId: 'bottomsheet-subtitle', text: 'Ramayana' }] }],
          metaData: [{ eventCode: 'ET00493077', dimension: 'IMAX 2D', language: 'Malayalam' }],
        },
      },
      showtimeWidgets: [
        {
          type: 'groupList',
          data: [
            {
              type: 'venueGroup',
              data: [
                {
                  type: 'venue-card',
                  additionalData: { venueCode: 'TGNT', venueName: 'New Theatre: Trivandrum' },
                  showtimes: [
                    {
                      title: '06:30 PM',
                      screenAttr: 'Dolby Atmos',
                      additionalData: {
                        sessionId: '5511',
                        showDateCode: '20261210',
                        categories: [
                          { priceDesc: 'ROYAL', curPrice: '220.00', availStatus: '3' },
                          { priceDesc: 'FAMILY', curPrice: '150.00', availStatus: '2' },
                        ],
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  };

  const parsed = parsePrimaryDynamicResponse(payload, {
    eventCode: 'ET00493076',
    city: 'Thiruvananthapuram',
    district: 'Thiruvananthapuram',
  });

  assert.equal(parsed.movieName, 'Ramayana');
  assert.equal(parsed.dates[0].status, 'BOOKABLE');
  assert.equal(parsed.dates[1].status, 'NOT_OPEN');
  assert.equal(parsed.siblingFormats[0].eventCode, 'ET00493077');
  assert.equal(parsed.venues.length, 1);
  assert.equal(parsed.venues[0].externalTheatreId, 'TGNT');
  assert.equal(parsed.shows.length, 1);
  assert.equal(parsed.shows[0].price, 150);
  assert.equal(parsed.shows[0].availability, 'AVAILABLE');
  assert.equal(parsed.shows[0].time, '18:30');
});

test('discoverBmsMovies discovers from sitemap/HTML and halts cleanly without retry on 403 challenge', async () => {
  let sitemapHits = 0;
  const fetchMock = async (url) => {
    if (String(url).includes('sitemap/movies.xml')) {
      sitemapHits += 1;
      return new Response('<urlset><url><loc>https://in.bookmyshow.com/movies/kochi/ramayana/ET00493076</loc></url></urlset>', { status: 200 });
    }
    if (String(url).includes('sitemap/upcoming-movies.xml')) {
      return new Response('<html>Just a moment...</html>', { status: 403 });
    }
    return new Response('Forbidden', { status: 403 });
  };

  const res = await discoverBmsMovies({
    database: db,
    rateLimitMs: 0,
    fetchFn: fetchMock,
  });

  assert.equal(sitemapHits, 1);
  assert.equal(res.htmlBlocked, true);
  assert.equal(res.movies.length, 1);
  assert.equal(res.movies[0].eventCode, 'ET00493076');
  assert.equal(res.discoveryStatus, 'partial');
});

test('collectBmsKeralaAllDistricts distinguishes operational vs source_unavailable, preserves District rows, and expires past shows', async () => {
  const districtId = platformIdByCode('district', db);
  ingestShows(db, {
    platformId: districtId,
    shows: [makeShow({ platform: 'district', showDate: '2099-12-10', price: 195 })],
  });

  const bmsId = platformIdByCode('bms', db);
  ingestShows(db, {
    platformId: bmsId,
    shows: [makeShow({ platform: 'bms', showDate: '2020-01-01', price: 160 })],
  });

  // Pre-seed one active discovered BMS movie so primary-dynamic queries execute
  db.prepare(
    `INSERT INTO bms_movie_registry (event_code, title, slug, discovery_source, status, first_seen_at, last_seen_at)
     VALUES ('ET00493076', 'Ramayana', 'ramayana', 'test', 'active', '2026-12-09T00:00:00Z', '2026-12-09T00:00:00Z')`,
  ).run();

  const fetchMock = async (url) => {
    const s = String(url);
    if (s.includes('robots.txt')) return new Response('User-agent: *\nAllow: /', { status: 200 });
    if (s.includes('sitemap') || s.includes('/explore/')) return new Response('<html>Just a moment</html>', { status: 403 });
    if (s.includes('regionCode=TRIV')) {
      return new Response(
        JSON.stringify({
          data: {
            showtimeWidgets: [
              {
                type: 'groupList',
                data: [
                  {
                    type: 'venueGroup',
                    data: [
                      {
                        type: 'venue-card',
                        additionalData: { venueCode: 'TGNT', venueName: 'New Theatre: Trivandrum' },
                        showtimes: [
                          {
                            title: '07:00 PM',
                            screenAttr: '2D',
                            additionalData: {
                              sessionId: '9911',
                              showDateCode: '20991210',
                              categories: [{ priceDesc: 'CLASSIC', curPrice: '210', availStatus: '3' }],
                            },
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response('<html>Just a moment</html>', { status: 403 });
  };

  const out = await collectBmsKeralaAllDistricts({
    database: db,
    districts: ['thiruvananthapuram', 'kozhikode'],
    rateLimitMs: 0,
    dateWindowDays: 1,
    today: '2026-12-09',
    enableMonitorBridge: false,
    fetchFn: fetchMock,
    reportPath: null,
  });

  assert.equal(out.items.length, 1);
  const { normalizeItem } = await import('../src/connectors/bms/normalize.js');
  const normalizedShows = out.items.flatMap((it) => normalizeItem(it));
  ingestShows(db, { platformId: bmsId, shows: normalizedShows });

  const status = getBmsOperationalStatus(db);
  assert.equal(status.totalConfiguredDistricts, 14);
  assert.equal(status.operationalDistrictsCount, 1);
  assert.equal(status.unavailableDistrictsCount, 1);

  const triv = status.districts.find((d) => d.districtSlug === 'thiruvananthapuram');
  const kozh = status.districts.find((d) => d.districtSlug === 'kozhikode');
  assert.equal(triv.status, 'operational');
  assert.equal(triv.showtimesCollected, 1);
  assert.equal(kozh.status, 'source_unavailable');

  // Expired 2020 BMS row is stale while District row remains active
  const expiredBms = db.prepare(`SELECT status FROM showtimes WHERE platform_id = ? AND show_date = '2020-01-01'`).get(bmsId);
  const activeDist = db.prepare(`SELECT status FROM showtimes WHERE platform_id = ?`).get(districtId);
  assert.equal(expiredBms.status, 'stale');
  assert.equal(activeDist.status, 'active');

  const expiredCount = expireOutdatedBmsShowtimes(db, '2026-12-09');
  assert.equal(expiredCount, 0);
});
