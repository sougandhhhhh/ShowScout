import { describe, expect, it } from 'vitest';
import { CompareQuerySchema, hasVerifiedTheatreLocation, rupees } from './index';

describe('shared contracts', () => {
  it('normalizes compare defaults', () => expect(CompareQuerySchema.parse({}).sort).toBe('best_value'));
  it('formats Indian rupees from paise', () => expect(rupees(12000)).toContain('120'));
  it('requires source, status, timestamp, and valid coordinates before trusting a pin', () => {
    const location = {
      lat: 11.2470412,
      lng: 75.7837173,
      locationSource: 'OpenStreetMap Nominatim way/798807575',
      locationVerificationStatus: 'verified' as const,
      lastLocationVerifiedAt: '2026-12-06T12:00:00.000Z',
    };

    expect(hasVerifiedTheatreLocation(location)).toBe(true);
    expect(hasVerifiedTheatreLocation({ ...location, locationSource: null })).toBe(false);
    expect(hasVerifiedTheatreLocation({ ...location, locationVerificationStatus: 'needs_review' })).toBe(false);
    expect(hasVerifiedTheatreLocation({ ...location, lastLocationVerifiedAt: 'not-a-date' })).toBe(false);
    expect(hasVerifiedTheatreLocation({ ...location, lat: 100 })).toBe(false);
  });
});
