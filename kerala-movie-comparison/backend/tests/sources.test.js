import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryDb, closeDb, setDbForTests } from '../src/database/index.js';
import { syncKeralaGeography } from '../src/lib/logger.js';
import {
  cinemaPageToFeedItems,
  extractCinemaPage,
  extractCinemaUrlsFromSitemap,
  extractCinemas,
  parseNextData,
  sessionTime,
  lowestPrice,
} from '../src/crawlers/districtLive.js';
import { looksChallenged } from '../src/crawlers/bmsLive.js';
import { isPathAllowed, parseRobots, rulesForUserAgent } from '../src/crawlers/robots.js';
import { normalizeDate, normalizePrice, parseImportContent, runManualImport } from '../src/services/import.js';

function htmlWithNextData(payload) {
  return `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(payload)}</script></body></html>`;
}

const listingPayload = {
  props: {
    pageProps: {
      data: {
        serverState: {
          EDSResponse: {
            rails: [
              {
                items: [
                  {
                    ItemDetails: {
                      CinemaData: {
                        cinema_name: 'Cinepolis Centre Square Mall',
                        cinema_id: '122',
                        address: 'MG Road, Ernakulam',
                        p_city_id: 14,
                        chain: 'Cinepolis',
                        lat: 9.97,
                        lon: 76.28,
                      },
                    },
                  },
                  {
                    ItemDetails: {
                      CinemaData: { cinema_name: 'Cinepolis Centre Square Mall', cinema_id: '122' },
                    },
                  },
                ],
              },
            ],
          },
        },
      },
    },
  },
};

const cinemaPayload = {
  props: {
    pageProps: {
      data: {
        serverState: {
          122: {
            meta: { cinema: { id: 122, name: 'Cinepolis Centre Square Mall, Kochi', city: 'Kochi' } },
            data: { sessionDates: ['2026-12-05'] },
            arrangedSessions: [
              {
                data: { contentId: 238110, name: 'Sidhu', lang: 'Malayalam', scrnFmt: ['2D'] },
                entityCode: 238110,
                sessions: [
                  {
                    showDate: '2026-12-05',
                    showTimeISO: '2026-12-05T13:50:00+05:30',
                    showTimeText: '01:50 PM',
                    scrnFmt: '2D',
                    lang: 'Malayalam',
                    areas: [{ price: 210 }, { price: 170 }],
                    avail: 20,
                    total: 40,
                  },
                  {
                    showDate: '2026-12-05',
                    showTimeISO: '2026-12-05T22:10:00+05:30',
                    showTimeText: '10:10 PM',
                    scrnFmt: '3D',
                    lang: 'Malayalam',
                    areas: [{ price: 250 }, { price: null }],
                    avail: 0,
                    total: 30,
                  },
                  {
                    showDate: '2026-12-05',
                    showTimeISO: '2026-12-05T09:00:00+05:30',
                    scrnFmt: '2D',
                    lang: 'Malayalam',
                    areas: [{ price: 190 }],
                  },
                ],
              },
              {
                data: { contentId: 237240, name: 'Mayan: Beyond the Shadows', lang: 'English', scrnFmt: ['IMAX 3D'] },
                entityCode: 237240,
                sessions: [
                  {
                    showDate: '2026-12-20',
                    showTimeISO: '2026-12-20T18:00:00+05:30',
                    scrnFmt: 'IMAX 3D',
                    lang: 'English',
                    areas: [{ price: 600 }],
                  },
                ],
              },
            ],
          },
        },
      },
    },
  },
};

afterEach(() => closeDb());

test('district listing payload yields unique cinemas', () => {
  const cinemas = extractCinemas(parseNextData(htmlWithNextData(listingPayload)));
  assert.equal(cinemas.length, 1);
  assert.equal(cinemas[0].id, '122');
  assert.equal(cinemas[0].name, 'Cinepolis Centre Square Mall');
  assert.equal(cinemas[0].cityId, 14);
});

test('parseNextData returns null for a page without the payload', () => {
  assert.equal(parseNextData('<html><body>Just a moment...</body></html>'), null);
  assert.equal(parseNextData('<script id="__NEXT_DATA__" type="application/json">{oops}</script>'), null);
});

test('cinema page is converted into per-format items inside the date window', () => {
  const page = extractCinemaPage(parseNextData(htmlWithNextData(cinemaPayload)));
  assert.ok(page);
  assert.equal(page.arrangements.length, 2);

  const items = cinemaPageToFeedItems({
    page,
    city: 'Kochi',
    district: 'Ernakulam',
    sourceUrl: 'https://www.district.in/movies/cinepolis-CD122',
    today: '2026-12-01',
    maxDate: '2026-12-07',
  });

  assert.equal(items.length, 2, 'the 2026-12-20 session is outside the window');
  const twoD = items.find((item) => item.format === '2D');
  assert.equal(twoD.movie, 'Sidhu');
  assert.equal(twoD.district, 'Ernakulam');
  assert.equal(twoD.showtimes.length, 2);
  assert.deepEqual(twoD.showtimes.map((slot) => slot.time).sort(), ['09:00', '13:50']);
  const first = twoD.showtimes.find((slot) => slot.time === '13:50');
  assert.equal(first.price, 170, 'the lowest seat class is stored');
  assert.equal(first.availability, '20/40');
  assert.equal(first.bookingUrl, 'https://www.district.in/movies/cinepolis-CD122');

  const threeD = items.find((item) => item.format === '3D');
  assert.equal(threeD.showtimes[0].time, '22:10');
  assert.equal(threeD.showtimes[0].availability, '0/30');
});

test('sessions without a published seat count keep availability null', () => {
  const page = extractCinemaPage(parseNextData(htmlWithNextData(cinemaPayload)));
  const items = cinemaPageToFeedItems({ page, city: 'Kochi', district: 'Ernakulam', today: '2026-12-01', maxDate: '2026-12-07' });
  const slot = items.find((item) => item.format === '2D').showtimes.find((entry) => entry.time === '09:00');
  assert.equal(slot.availability, null);
  assert.equal(slot.price, 190);
});

test('session time prefers the IST ISO timestamp', () => {
  assert.equal(sessionTime({ showTimeISO: '2026-12-05T13:50:00+05:30', showTime: '2026-12-05T08:20' }), '13:50');
  assert.equal(sessionTime({ showTimeText: '09:05 PM' }), '21:05');
  assert.equal(sessionTime({}), null);
  assert.equal(lowestPrice({ areas: [{ price: 'x' }, { price: 300 }] }), 300);
  assert.equal(lowestPrice({ areas: [] }), null);
});

test('cinema sitemap maps ids to public URLs', () => {
  const xml = `<urlset><url><loc>https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122</loc></url>
    <url><loc>https://www.district.in/sitemap/other.xml</loc></url></urlset>`;
  const map = extractCinemaUrlsFromSitemap(xml);
  assert.equal(map.size, 1);
  assert.equal(map.get('122'), 'https://www.district.in/movies/cinepolis-centre-square-mall-ernakulam-kochi-CD122');
});

test('robots rules deny query strings and allow listing paths', () => {
  const groups = parseRobots(`
User-Agent: *
Allow: /
Disallow: /profile
Disallow: /*?
Disallow: /checkout
`);
  const rules = rulesForUserAgent(groups, 'ShowScoutKerala/1.0');
  assert.equal(isPathAllowed('https://www.district.in/movies/cinemas-in-kochi', rules), true);
  assert.equal(isPathAllowed('https://www.district.in/movies/x?date=1', rules), false);
  assert.equal(isPathAllowed('https://www.district.in/profile', rules), false);
});

test('BookMyShow challenge responses are recognised, not parsed', () => {
  assert.equal(looksChallenged(403, '<title>Just a moment...</title>'), true);
  assert.equal(looksChallenged(200, '<html><body>showtime</body></html>'), false);
  assert.equal(looksChallenged(429, ''), true);
});

test('manual import accepts local dates, rupee prices and 12h times', () => {
  assert.equal(normalizeDate('05/12/2026'), '2026-12-05');
  assert.equal(normalizeDate('2026-12-05'), '2026-12-05');
  assert.equal(normalizeDate('not a date'), null);
  assert.equal(normalizePrice('₹ 210'), 210);
  assert.equal(normalizePrice('Rs. 1,250'), 1250);
  assert.equal(normalizePrice(''), null);
});

test('CSV import groups rows into shows and reports bad rows', () => {
  const csv = [
    'movie,language,theatre,city,district,date,time,price,format,availability,url',
    'Aadu 4,Malayalam,PVR Lulu Mall,Kochi,,05/12/2026,6:30 PM,₹210,2D,96/120,',
    'Aadu 4,Malayalam,PVR Lulu Mall,Kochi,,2026-12-05,21:45,250,3D,,',
    'Broken Row,Malayalam,PVR Lulu Mall,Kochi,,2026-12-05,25:99,100,2D,,',
    'Unknown,Malayalam,Somewhere Cinema,Atlantis,,2026-12-05,18:00,100,2D,,',
  ].join('\n');

  const parsed = parseImportContent({ format: 'csv', content: csv });
  assert.equal(parsed.rowCount, 4);
  // Two valid rows with different formats become two items, one showtime each.
  assert.equal(parsed.items.length, 2);
  assert.ok(parsed.items.every((item) => item.district === 'Ernakulam'));
  assert.deepEqual(parsed.items.map((item) => item.showtimes.length), [1, 1]);
  assert.deepEqual(parsed.items.map((item) => item.format).sort(), ['2D', '3D']);
  assert.equal(parsed.errors.length, 2);
  assert.match(parsed.errors.map((entry) => entry.message).join(' '), /time|Kerala city/);
});

test('manual import ingests rows and records provenance on the run', () => {
  const db = createMemoryDb();
  syncKeralaGeography(db);
  setDbForTests(db);

  const result = runManualImport({
    platform: 'bms',
    format: 'csv',
    content: [
      'movie,language,theatre,city,date,time,price,format',
      'Aadu 4,Malayalam,PVR Lulu Mall,Kochi,2026-12-05,18:30,210,2D',
      'Aadu 4,Malayalam,PVR Lulu Mall,Kochi,2026-12-05,21:45,250,3D',
    ].join('\n'),
    database: db,
  });

  assert.equal(result.status, 'success');
  assert.equal(result.inserted, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM showtimes').get().count, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM price_history').get().count, 2);

  const run = db.prepare('SELECT * FROM collection_runs WHERE id = ?').get(result.runId);
  assert.equal(run.status, 'success');
  assert.match(run.note, /Manual CSV import/);
  assert.equal(run.data_mode, 'live');

  const movie = db.prepare("SELECT name, language FROM movies WHERE name = 'Aadu 4'").get();
  assert.equal(movie.language, 'Malayalam');
});

test('manual import refuses input with no usable rows', () => {
  const db = createMemoryDb();
  syncKeralaGeography(db);
  setDbForTests(db);

  assert.throws(
    () =>
      runManualImport({
        platform: 'bms',
        format: 'csv',
        content: 'movie,time\nOnly a name,18:00',
        database: db,
      }),
    /No usable rows/,
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM collection_runs').get().count, 0);
});
