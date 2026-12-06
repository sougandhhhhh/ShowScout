import { describe, expect, it } from 'vitest';
import {
  snapshotCities,
  snapshotShowById,
  snapshotTheatreBySlug,
  snapshotTheatresForRegion,
} from './districtSnapshot';

describe('district snapshot theatre locations', () => {
  it('serves Apsara at its verified OSM footprint without changing its show association', () => {
    const theatre = snapshotTheatresForRegion('kozhikode')?.find((item) => item.id === 'dist-thr-1054725');
    const firstShowId = theatre?.shows[0]?.id;
    expect(firstShowId).toBeTruthy();
    const show = firstShowId ? snapshotShowById(firstShowId) : null;

    expect(theatre).toMatchObject({
      id: 'dist-thr-1054725',
      address: 'Railway Station Link Road, Markazudaawa, Palayam, Kozhikode, Kerala, 673001, India',
      lat: 11.2470412,
      lng: 75.7837173,
      mapLocationVerified: true,
      locationSource: 'OpenStreetMap Nominatim way/798807575 (amenity=cinema); Google Maps cross-check (venue and locality matched, 2026-12-06)',
      locationVerificationStatus: 'verified',
    });
    expect(show?.theatre.id).toBe('dist-thr-1054725');
    expect(theatre?.shows.map((item) => item.id)).toContain(firstShowId);
  });

  it('preserves cross-checked verified locations and keeps unverified theatres unpinned', () => {
    const theatres = snapshotCities().flatMap(({ slug }) => snapshotTheatresForRegion(slug) ?? []);
    const verified = theatres.filter((theatre) => theatre.mapLocationVerified);
    const unverified = theatres.filter((theatre) => !theatre.mapLocationVerified);

    expect(theatres.length).toBeGreaterThanOrEqual(64);
    expect(verified.length).toBeGreaterThanOrEqual(64);
    expect(verified.every((theatre) =>
      theatre.locationVerificationStatus === 'verified' &&
      Boolean(theatre.locationSource) &&
      Boolean(theatre.lastLocationVerifiedAt),
    )).toBe(true);
    expect(unverified.every((theatre) =>
      theatre.mapLocationVerified === false &&
      theatre.locationVerificationStatus !== 'verified',
    )).toBe(true);
  });

  it.each([
    ['dist-thr-1102329', 11.931348, 75.5811754],
    ['dist-thr-1032344', 11.3211345, 75.9942576],
    ['dist-thr-1092638', 10.9095886, 75.9225039],
    ['dist-thr-9557', 10.6192101, 76.1242727],
  ])('uses the cross-checked location for %s', (theatreId, lat, lng) => {
    expect(snapshotTheatreBySlug(theatreId)).toMatchObject({
      id: theatreId,
      lat,
      lng,
      mapLocationVerified: true,
      locationVerificationStatus: 'verified',
    });
  });
});
