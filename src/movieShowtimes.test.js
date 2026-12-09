import { describe, expect, it } from 'vitest';
import { findKeralaMovieRecord, mapKeralaShowtimesToTheatres } from './movieShowtimes.js';

describe('movie showtime data', () => {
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
  });
});
