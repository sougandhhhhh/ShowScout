import { describe, expect, it } from 'vitest';
import { searchKeralaLocations, type NominatimLocation } from './locationIntelligence';

function osmPlace(
  name: string,
  district: string,
  lat: number,
  lon: number,
  type: string = 'town',
  osmId = 1,
): NominatimLocation {
  return {
    osm_type: 'node',
    osm_id: osmId,
    name,
    lat: String(lat),
    lon: String(lon),
    display_name: `${name}, ${district}, Kerala, India`,
    category: 'place',
    type,
    addresstype: type,
    address: { state: 'Kerala', state_district: district, [type]: name },
  };
}

describe('Kerala location entity resolution', () => {
  it('resolves Pala to the Kottayam town before similarly named places', () => {
    const results = searchKeralaLocations('Pala', [
      osmPlace('Pala', 'Kottayam', 9.71307, 76.68313, 'town', 10),
    ]);

    expect(results[0]).toMatchObject({
      canonical_name: 'Pala',
      district_name: 'Kottayam',
      location_type: 'TOWN',
      district_assignment: 'administrative',
    });
  });

  it('does not resolve Pala as Palakkad', () => {
    const results = searchKeralaLocations('Pala', [
      osmPlace('Palakkad', 'Palakkad', 10.7867, 76.6548, 'city', 11),
    ]);
    expect(results[0]?.canonical_name).not.toBe('Palakkad');
  });

  it('resolves Palakkad as its district', () => {
    expect(searchKeralaLocations('Palakkad')[0]).toMatchObject({
      canonical_name: 'Palakkad',
      location_type: 'DISTRICT',
      district_name: 'Palakkad',
    });
  });

  it.each([
    ['Aluva', 'Ernakulam'],
    ['Perumbavoor', 'Ernakulam'],
    ['Muvattupuzha', 'Ernakulam'],
    ['Kottarakkara', 'Kollam'],
    ['Changanassery', 'Kottayam'],
    ['Tripunithura', 'Ernakulam'],
    ['Sulthan Bathery', 'Wayanad'],
    ['Thalassery', 'Kannur'],
    ['Koyilandy', 'Kozhikode'],
  ])('resolves %s to %s from provider location data', (name, district) => {
    const results = searchKeralaLocations(name, [
      osmPlace(name, district, 10.1, 76.3, 'town'),
    ]);
    expect(results[0]).toMatchObject({ canonical_name: name, district_name: district });
  });

  it('uses GeoNames alternatives and typo matching for local searches', () => {
    expect(searchKeralaLocations('Badagara')[0]).toMatchObject({
      canonical_name: 'Badagara',
      district_name: 'Kozhikode',
    });
    expect(searchKeralaLocations('Kottaym')[0]).toMatchObject({
      canonical_name: 'Kottayam',
      district_name: 'Kottayam',
    });
  });

  it('keeps same-name places from different districts disambiguated', () => {
    const results = searchKeralaLocations('Kottayam', [
      osmPlace('Kottayam', 'Kottayam', 9.5916, 76.5222, 'city', 12),
      osmPlace('Kottayam', 'Ernakulam', 10.2, 76.5, 'village', 13),
    ]);
    const sameNamePlaces = results.filter((result) => result.canonical_name === 'Kottayam');
    expect(sameNamePlaces.length).toBeGreaterThanOrEqual(2);
    expect(new Set(sameNamePlaces.map((result) => result.district_name)).size).toBeGreaterThan(1);
    expect(sameNamePlaces.map((result) => result.district_name)).toContain('Ernakulam');
  });

  it('keeps both local Pala records disambiguated by district', () => {
    const results = searchKeralaLocations('Pala');
    const sameNamePlaces = results.filter((result) => result.canonical_name === 'Pāla');
    expect(sameNamePlaces.map((result) => result.district_name)).toEqual(expect.arrayContaining(['Kottayam', 'Kannur']));
  });

  it('uses the selected coordinates to rank equally named places by geographic relevance', () => {
    const results = searchKeralaLocations('Pala', [
      osmPlace('Pala', 'Kottayam', 9.713, 76.683, 'town', 21),
      osmPlace('Pala', 'Kannur', 11.8, 75.5, 'town', 22),
    ], { latitude: 11.8, longitude: 75.5 });
    expect(results[0]?.district_name).toBe('Kannur');
  });

  it('supports village and locality records from the imported gazetteer', () => {
    expect(searchKeralaLocations('Aroor')[0]).toMatchObject({
      canonical_name: 'Aroor',
      district_name: 'Alappuzha',
      location_type: 'LOCALITY',
    });
  });
});
