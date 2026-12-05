import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractCinemaLinks,
  extractMovieLinks,
  extractVenueShowtimes,
  looksChallenged,
  lowestPrice,
  parseInitialState,
  parseShowDateTime,
  venueNameFromTitle,
  venueShowtimesToFeedItems,
} from '../src/crawlers/bmsLive.js';

const venueState = {
  venueShowtimesFunctionalApi: {
    queries: {
      'getShowtimesByVenue-PCNM-20261206': {
        data: {
          showDetailsTransformed: {
            Date: '20261206',
            Event: [
              {
                EventTitle: 'Mayan - Beyond The Shadows',
                ChildEvents: [
                  {
                    EventName: 'Mayan - Beyond The Shadows - Malayalam',
                    EventCode: 'ET00526481',
                    EventLanguage: 'Malayalam',
                    EventDimension: '2D',
                    ShowTimes: [
                      { ShowDateTime: '202612060900', ShowTime: '09:00 AM', MinPrice: '180.00', Categories: [{ CurPrice: '180.00' }, { CurPrice: '260.00' }] },
                      { ShowDateTime: '202612061100', ShowTime: '11:00 AM', MinPrice: '200.00' },
                    ],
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

function htmlWithState(state) {
  return `<html><head><title>PAN Cinemas Nucleus Mall 4K ATMOS | Movie Showtimes &amp; Ticket Booking</title></head><body><script>window.__INITIAL_STATE__ = ${JSON.stringify(state)};</script></body></html>`;
}

test('parseInitialState reads the embedded store payload', () => {
  const state = parseInitialState(htmlWithState(venueState));
  assert.ok(state);
  assert.equal(state.venueShowtimesFunctionalApi.queries['getShowtimesByVenue-PCNM-20261206'].data.showDetailsTransformed.Date, '20261206');
});

test('parseInitialState returns null when the page has no payload', () => {
  assert.equal(parseInitialState('<html><body>nothing</body></html>'), null);
});

test('looksChallenged recognises the Cloudflare interstitial', () => {
  assert.equal(looksChallenged(403, ''), true);
  assert.equal(looksChallenged(200, '<title>Just a moment...</title>'), true);
  assert.equal(looksChallenged(200, '<title>Kochi Movie Tickets</title>'), false);
});

test('extractMovieLinks de-duplicates movie cards', () => {
  const html = '<a href="/movies/mayan-beyond-the-shadows/ET00526481">Mayan</a><a href="/movies/mayan-beyond-the-shadows/ET00526481">Mayan</a><a href="/movies/hail-mary/ET00526356">Hail Mary</a>';
  assert.deepEqual(extractMovieLinks(html), [
    { code: 'ET00526481', slug: 'mayan-beyond-the-shadows' },
    { code: 'ET00526356', slug: 'hail-mary' },
  ]);
});

test('extractCinemaLinks keeps the requested city only', () => {
  const html = 'href="/cinemas/kochi/pan-cinemas-nucleus-mall-4k-atmos/PCNM" href="/cinemas/kochi/k-cinemas-4k-dolby-atmos-tripplebeam-3d-cherai/KCTK" href="/cinemas/mumbai/some-cinema/ABCD"';
  assert.deepEqual(extractCinemaLinks(html, 'kochi'), [
    { code: 'PCNM', slug: 'pan-cinemas-nucleus-mall-4k-atmos', city: 'kochi' },
    { code: 'KCTK', slug: 'k-cinemas-4k-dolby-atmos-tripplebeam-3d-cherai', city: 'kochi' },
  ]);
});

test('extractVenueShowtimes finds the showtime block in any query slot', () => {
  const showtimes = extractVenueShowtimes(venueState);
  assert.equal(showtimes.date, '20261206');
  assert.equal(showtimes.events.length, 1);
  assert.equal(extractVenueShowtimes({}), null);
});

test('parseShowDateTime converts the BMS stamp into date and 24h time', () => {
  assert.deepEqual(parseShowDateTime('202612060900'), { date: '2026-12-06', time: '09:00' });
  assert.deepEqual(parseShowDateTime('202612062145'), { date: '2026-12-06', time: '21:45' });
  assert.equal(parseShowDateTime('nonsense'), null);
});

test('lowestPrice takes the cheapest seat class and never invents one', () => {
  assert.equal(lowestPrice({ MinPrice: '180.00', Categories: [{ CurPrice: '260.00' }] }), 180);
  assert.equal(lowestPrice({ Categories: [{ CurPrice: '150.50' }, { CurPrice: '300' }] }), 150.5);
  assert.equal(lowestPrice({}), null);
});

test('venueNameFromTitle reads the cinema name before the pipe', () => {
  assert.equal(venueNameFromTitle(htmlWithState(venueState)), 'PAN Cinemas Nucleus Mall 4K ATMOS');
  assert.equal(venueNameFromTitle('<html></html>'), null);
});

test('venueShowtimesToFeedItems groups shows and leaves availability null', () => {
  const items = venueShowtimesToFeedItems({
    showtimes: extractVenueShowtimes(venueState),
    cinema: { name: 'PAN Cinemas Nucleus Mall 4K ATMOS', code: 'PCNM' },
    city: 'Kochi',
    district: 'Ernakulam',
    sourceUrl: 'https://in.bookmyshow.com/cinemas/kochi/pan-cinemas-nucleus-mall-4k-atmos/buytickets/PCNM/20261206',
    today: '2026-12-06',
    maxDate: '2026-12-08',
  });

  assert.equal(items.length, 1);
  const [item] = items;
  assert.equal(item.movie, 'Mayan - Beyond The Shadows');
  assert.equal(item.movieId, 'ET00526481');
  assert.equal(item.theatre, 'PAN Cinemas Nucleus Mall 4K ATMOS');
  assert.equal(item.theatreId, 'PCNM');
  assert.equal(item.city, 'Kochi');
  assert.equal(item.district, 'Ernakulam');
  assert.equal(item.language, 'Malayalam');
  assert.equal(item.format, '2D');
  assert.equal(item.date, '2026-12-06');
  assert.deepEqual(item.showtimes.map((slot) => slot.time), ['09:00', '11:00']);
  assert.deepEqual(item.showtimes.map((slot) => slot.price), [180, 200]);
  assert.equal(item.showtimes[0].availability, null);
  assert.ok(item.showtimes[0].bookingUrl.startsWith('https://in.bookmyshow.com/'));
});

test('venueShowtimesToFeedItems drops shows outside the date window', () => {
  const items = venueShowtimesToFeedItems({
    showtimes: extractVenueShowtimes(venueState),
    cinema: { name: 'PAN Cinemas', code: 'PCNM' },
    city: 'Kochi',
    district: 'Ernakulam',
    today: '2026-12-07',
    maxDate: '2026-12-09',
  });
  assert.equal(items.length, 0);
});
