import { describe, expect, it } from 'vitest';
import {
  findKeralaMovieRecord,
  findKeralaMovieRecords,
  mergeMovieCatalogs,
  mergeTheatreCatalogs,
  mapKeralaMovieRecord,
  mapKeralaShowtimesToTheatres,
  mapKeralaTheatreRecord,
  showtimePeriod,
  validIsoDate,
} from './movieShowtimes.js';

describe('movie showtime data', () => {
  it('classifies source times without inventing a period for invalid times', () => {
    expect(['05:59', '06:00', '11:59', '12:00', '17:00', '21:00'].map(showtimePeriod))
      .toEqual(['night', 'morning', 'morning', 'afternoon', 'evening', 'night']);
    expect(showtimePeriod('25:00')).toBeNull();
    expect(showtimePeriod(null)).toBeNull();
  });

  it('validates shared dates including calendar boundaries', () => {
    expect(validIsoDate('2028-02-29')).toBe(true);
    expect(validIsoDate('2026-02-29')).toBe(false);
    expect(validIsoDate('2026-12-40')).toBe(false);
    expect(validIsoDate('2026-12-10T00:00')).toBe(false);
  });
  it('matches movie titles across punctuation and year differences, preferring the language', () => {
    const records = [
      { id: 2, title: 'Mayan: Beyond the Shadows', language: 'Tamil' },
      { id: 1, title: 'Mayan - Beyond The Shadows (2026)', language: 'Malayalam' },
    ];

    expect(findKeralaMovieRecord(records, { title: 'Mayan: Beyond the Shadows', language: 'Malayalam' })).toBe(records[1]);
  });

  it('does not associate a sequel with a similarly named movie', () => {
    expect(findKeralaMovieRecord(
      [{ id: 1, title: 'Violent Night', language: 'English' }],
      { title: 'Violent Night 2', language: 'English' },
    )).toBeNull();
  });

  it('adapts newly scraped movie and theatre records for the existing directories', () => {
    const rawMovie = {
      id: 8,
      slug: 'new-film',
      title: 'New Film',
      language: 'Malayalam',
      languages: ['Malayalam'],
      genres: ['Drama'],
      ratingScore: 7.6,
      activeShowtimesCount: 3,
    };
    const movie = mapKeralaMovieRecord(rawMovie);
    const theatre = mapKeralaTheatreRecord({
      id: 5,
      name: 'New Cinema',
      districtName: 'Ernakulam',
      bmsShowtimesCount: 3,
      districtShowtimesCount: 2,
      formats: ['2D'],
      lastSeen: '2026-12-09T12:00:00Z',
    });

    expect(movie).toMatchObject({ id: '8', title: 'New Film', status: 'now_showing', voteAverage: 7.6 });
    expect(findKeralaMovieRecord([rawMovie], { slug: 'new-film', id: 'new-film' })).toBe(rawMovie);
    expect(theatre).toMatchObject({
      id: '5',
      district: 'Ernakulam',
      source: 'combined',
      formats: ['2D'],
      lastUpdatedAt: '2026-12-09T12:00:00Z',
    });
    expect(mapKeralaTheatreRecord({ id: 6, districtName: 'Kollam' }).source).toBe('scraped');
  });

  it('merges scraped records with the District catalog without duplicates', () => {
    const movies = mergeMovieCatalogs(
      [{ id: 1, title: 'New Film', language: 'Malayalam', status: 'upcoming', source: 'district' }],
      [
        { id: 8, slug: 'new-film', title: 'New Film (2026)', language: 'Malayalam', activeShowtimesCount: 2, bmsShowtimesCount: 2 },
        { id: 9, slug: 'bms-only', title: 'BMS Only', language: 'Tamil', activeShowtimesCount: 1, bmsShowtimesCount: 1 },
      ],
    );
    const theatres = mergeTheatreCatalogs(
      [{ id: 2, name: 'Central Cinema', district: 'Ernakulam', source: 'district', shows: [{ id: 1 }] }],
      [
        { id: 5, slug: 'central-cinema', name: 'Central Cinema', districtName: 'Ernakulam', bmsShowtimesCount: 1 },
        { id: 6, slug: 'new-cinema', name: 'New Cinema', districtName: 'Ernakulam', bmsShowtimesCount: 1 },
      ],
    );

    expect(movies).toHaveLength(2);
    expect(movies[0]).toMatchObject({ id: 1, status: 'now_showing', source: 'combined', activeShowtimesCount: 2 });
    expect(movies[1]).toMatchObject({ id: '9', title: 'BMS Only', source: 'kerala-live' });
    expect(theatres).toHaveLength(2);
    expect(theatres[0]).toMatchObject({ id: '5', source: 'combined', shows: [{ id: 1 }] });
    expect(theatres[1]).toMatchObject({ id: '6', name: 'New Cinema', source: 'bms' });
  });

  it('combines language variants and Dune Part One aliases while keeping Dune Part Two separate', () => {
    const records = [
      { id: 11, slug: 'ramayana-ml', title: 'Ramayana', language: 'Malayalam', activeShowtimesCount: 2, bmsShowtimesCount: 2 },
      { id: 12, slug: 'ramayana-ta', title: 'Ramayana', language: 'Tamil', activeShowtimesCount: 3, districtShowtimesCount: 3 },
      { id: 13, slug: 'dune-part-one', title: 'Dune: Part One', language: 'English', activeShowtimesCount: 1 },
      { id: 14, slug: 'dune', title: 'Dune', language: 'English', activeShowtimesCount: 2 },
      { id: 15, slug: 'dune-part-two', title: 'Dune: Part Two', language: 'English', activeShowtimesCount: 1 },
    ];
    const merged = mergeMovieCatalogs([], records);
    const ramayana = merged.find((item) => item.title === 'Ramayana');
    const dune = merged.find((item) => item.title === 'Dune');

    expect(merged).toHaveLength(3);
    expect(ramayana).toMatchObject({
      language: 'Multi Lang',
      languages: ['Malayalam', 'Tamil'],
      activeShowtimesCount: 5,
      relatedKeralaMovieIds: ['11', '12'],
    });
    expect(dune).toMatchObject({
      activeShowtimesCount: 3,
      relatedKeralaMovieIds: ['13', '14'],
    });
    expect(findKeralaMovieRecords(records, dune)).toHaveLength(2);
    expect(merged.some((item) => item.title === 'Dune: Part Two')).toBe(true);
  });

  it('does not treat generated movie-level links as show-specific booking links', () => {
    const base = { platform: 'bms', theatreId: 9, theatreName: 'Cinema', districtName: 'Ernakulam', showDate: '2026-12-10', showTime: '18:30' };
    const shows = [
      { ...base, id: 1, bookingUrl: 'https://in.bookmyshow.com/buytickets/showtimes-kochi/movie-kochi-ET00526290-MT/20261210' },
      { ...base, id: 2, bookingUrl: 'https://in.bookmyshow.com/movies/kochi/buytickets/ET00526290' },
      { ...base, id: 3, bookingUrl: 'https://example.com/shows/3' },
      { ...base, id: 4, bookingUrl: 'javascript:alert(1)' },
    ];
    expect(mapKeralaShowtimesToTheatres(shows).theatres[0].shows.map((show) => show.bookingUrl))
      .toEqual([null, null, 'https://example.com/shows/3', null]);
  });

  it('uses the live show dates and retains both platform sources per theatre', () => {
    const result = mapKeralaShowtimesToTheatres([
      {
        id: 12, platform: 'bms', movieId: 4, theatreId: 9, districtName: 'Ernakulam',
        districtSlug: 'ernakulam', theatreName: 'Central Cinema', theatreSlug: 'central-cinema',
        theatreAddress: 'Kochi', showDate: '2026-12-09', showTime: '18:30',
        language: 'Malayalam', format: '2D', formatRaw: '2D', price: 150,
        currency: 'INR', bookingUrl: 'https://example.com/bms', lastUpdatedAt: '2026-12-09T10:00:00Z',
      },
      {
        id: 13, platform: 'district', movieId: 4, theatreId: 9, districtName: 'Ernakulam',
        districtSlug: 'ernakulam', theatreName: 'Central Cinema', theatreSlug: 'central-cinema',
        theatreAddress: 'Kochi', showDate: '2026-12-10', showTime: '19:00',
        language: 'Malayalam', format: '2D', formatRaw: '2D', price: 180,
        currency: 'INR', bookingUrl: 'https://example.com/district', lastUpdatedAt: '2026-12-09T11:00:00Z',
      },
    ]);

    expect(result.dates).toEqual(['2026-12-09', '2026-12-10']);
    expect(result.theatres).toHaveLength(1);
    expect(result.theatres[0].source).toBe('combined');
    expect(result.theatres[0].shows.map((show) => show.source)).toEqual(['bms', 'district']);
    expect(result.theatres[0].shows.map((show) => show.priceFromPaise)).toEqual([15000, 18000]);
    expect(result.theatres[0].shows[0]).toMatchObject({ status: null, listingStatus: null, bookingUrl: 'https://example.com/bms' });
  });
});
