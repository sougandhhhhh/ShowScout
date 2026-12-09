import { describe, expect, it } from 'vitest';
import {
  DISTRICT_GROUPS,
  districtLabel,
  extractHourIST,
  nearestDistrict,
  resolveDistrictQuery,
  timeOfDayBucket,
} from './regions.js';

describe('Kerala districts & Postel alias resolution', () => {
  it('groups all 14 districts cleanly into Northern, Central, and Southern Kerala', () => {
    expect(DISTRICT_GROUPS.map((g) => g.region)).toEqual([
      'Northern Kerala',
      'Central Kerala',
      'Southern Kerala',
    ]);
    const total = DISTRICT_GROUPS.reduce((sum, g) => sum + g.districts.length, 0);
    expect(total).toBe(14);
  });

  it('resolves common spelling, spacing, case, and alias inputs consistently', () => {
    expect(resolveDistrictQuery('trivandrum')).toBe('Thiruvananthapuram');
    expect(resolveDistrictQuery('  TVM  ')).toBe('Thiruvananthapuram');
    expect(resolveDistrictQuery('Calicut')).toBe('Kozhikode');
    expect(resolveDistrictQuery('kochi')).toBe('Ernakulam');
    expect(resolveDistrictQuery('COCHIN')).toBe('Ernakulam');
    expect(resolveDistrictQuery('Vadakara')).toBe('Kozhikode');
    expect(resolveDistrictQuery('Badagara')).toBe('Kozhikode');
    expect(resolveDistrictQuery('Kozhikode District')).toBe('Kozhikode');
    expect(districtLabel('Kochi')).toBe('Ernakulam');
    expect(resolveDistrictQuery('trichur')).toBe('Thrissur');
    expect(resolveDistrictQuery('Palghat')).toBe('Palakkad');
    expect(resolveDistrictQuery('Palakkad')).toBe('Palakkad');
    expect(resolveDistrictQuery('Pala')).toBeNull();
    expect(resolveDistrictQuery('Pal')).toBeNull();
    expect(resolveDistrictQuery('unknown-city')).toBeNull();
  });

  it('maps Kerala coordinates to the closest district center', () => {
    expect(nearestDistrict(9.98, 76.3)).toBe('Ernakulam');
    expect(nearestDistrict(8.52, 76.94)).toBe('Thiruvananthapuram');
    expect(nearestDistrict(11.25, 75.78)).toBe('Kozhikode');
    expect(nearestDistrict(11.6085, 75.5915)).toBe('Kozhikode');
    expect(nearestDistrict(11.64, 75.58)).toBe('Kozhikode');
    expect(nearestDistrict(Number.NaN, 75.5915)).toBeNull();
  });

  it('extracts IST hours and classifies showtime bands cleanly', () => {
    expect(extractHourIST('2026-12-06T09:30:00+05:30')).toBe(9);
    expect(timeOfDayBucket('2026-12-06T09:30:00+05:30')).toBe('morning');
    expect(timeOfDayBucket('2026-12-06T14:15:00+05:30')).toBe('afternoon');
    expect(timeOfDayBucket('2026-12-06T18:45:00+05:30')).toBe('evening');
    expect(timeOfDayBucket('2026-12-06T22:15:00+05:30')).toBe('night');
  });
});
