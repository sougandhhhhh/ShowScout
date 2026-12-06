import { describe, expect, it } from 'vitest';
import { snapshotShowById, snapshotTheatresForRegion } from './districtSnapshot';

describe('district snapshot theatre locations', () => {
  it('serves Apsara at its verified OSM footprint without changing its show association', () => {
    const theatre = snapshotTheatresForRegion('kozhikode')?.find((item) => item.id === 'dist-thr-1054725');
    const show = snapshotShowById('dist-show-1517');

    expect(theatre).toMatchObject({
      id: 'dist-thr-1054725',
      address: 'Railway Station Link Road, Markazudaawa, Palayam, Kozhikode, Kerala, 673001, India',
      lat: 11.2470412,
      lng: 75.7837173,
      mapLocationVerified: true,
      locationSource: 'OpenStreetMap Nominatim way/798807575 (amenity=cinema)',
      locationVerificationStatus: 'verified',
    });
    expect(show?.theatre.id).toBe('dist-thr-1054725');
    expect(theatre?.shows.map((item) => item.id)).toContain('dist-show-1517');
  });
});
