import { describe, expect, it } from 'vitest';
import { findNominatimCinemaMatches, matchNominatimCinema } from './theatreLocations';

const apsara = {
  id: 'dist-thr-1054725',
  name: 'Magic Frames Apsara 70 MM 4K 3D Dolby Atmos, Railway Station Link Road, Calicut',
  address: 'Railway Station Link Road, Kozhikode, Kerala 673001, India',
  cityName: 'Kozhikode',
  districtSlug: 'kozhikode',
  lat: 11.248182,
  lng: 75.785297,
};

const apsaraPlace = {
  osm_type: 'way',
  osm_id: 798807575,
  lat: '11.2470412',
  lon: '75.7837173',
  name: 'Magic Frames Apsara 4K Theatre',
  display_name: 'Magic Frames Apsara 4K Theatre, Railway Station Link Road, Palayam, Kozhikode, Kerala, 673001, India',
  category: 'amenity',
  type: 'cinema',
  address: { road: 'Railway Station Link Road', city: 'Kozhikode', state: 'Kerala', postcode: '673001', country: 'India' },
};

describe('theatre location matching', () => {
  it('matches an exact OSM cinema POI in the same district and measures the offset', () => {
    const match = matchNominatimCinema(apsara, [apsaraPlace]);

    expect(match?.candidate.osm_id).toBe(798807575);
    expect(match?.lat).toBe(11.2470412);
    expect(match?.lng).toBe(75.7837173);
    expect(match?.distanceMeters).toBeGreaterThan(150);
  });

  it('rejects similarly named cinemas in a different district', () => {
    const wrongDistrict = {
      ...apsaraPlace,
      osm_id: 99,
      display_name: 'Magic Frames Apsara, Kannur, Kerala, India',
      address: { city: 'Kannur', state: 'Kerala', country: 'India' },
    };

    expect(matchNominatimCinema(apsara, [wrongDistrict])).toBeNull();
  });

  it('leaves multiple plausible POIs ambiguous', () => {
    const secondMatch = { ...apsaraPlace, osm_id: 100, lat: '11.248', lon: '75.784' };

    expect(findNominatimCinemaMatches(apsara, [apsaraPlace, secondMatch])).toHaveLength(2);
    expect(matchNominatimCinema(apsara, [apsaraPlace, secondMatch])).toBeNull();
  });

  it('matches a theatre using a city alias in another Kerala district', () => {
    const theatre = {
      id: 'kochi-pvr',
      name: 'PVR Lulu Mall',
      address: 'Edappally, Kochi, Kerala',
      cityName: 'Kochi',
      districtSlug: 'ernakulam',
      lat: 10.027913,
      lng: 76.3081097,
    };
    const place = {
      ...apsaraPlace,
      osm_id: 101,
      name: 'PVR Lulu Mall',
      display_name: 'PVR Lulu Mall, Kochi, Ernakulam, Kerala, India',
      address: { city: 'Kochi', state_district: 'Ernakulam', state: 'Kerala' },
      lat: '10.0279',
      lon: '76.3081',
    };

    expect(matchNominatimCinema(theatre, [place])?.candidate.osm_id).toBe(101);
  });
});
