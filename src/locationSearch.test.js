import { describe, expect, it } from 'vitest';
import { resolvePlaceDistrict } from './locationSearch.js';

describe('place-to-district lookup', () => {
  it('geocodes a non-district place within Kerala and selects the nearest district', async () => {
    let requestUrl = '';
    const fetchImpl = async (url) => {
      requestUrl = url;
      return {
        ok: true,
        json: async () => [{
          lat: '11.6085',
          lon: '75.5915',
          display_name: 'Vadakara, Kozhikode, Kerala',
          address: { state: 'Kerala' },
        }],
      };
    };

    await expect(resolvePlaceDistrict('Vadakara', fetchImpl)).resolves.toMatchObject({
      district: 'Kozhikode',
      displayName: 'Vadakara, Kozhikode, Kerala',
    });
    expect(new URL(requestUrl).searchParams.get('q')).toBe('Vadakara, Kerala, India');
  });

  it('skips results outside Kerala and returns no district for out-of-coverage places', async () => {
    const fetchImpl = async () => ({
      ok: true,
      json: async () => [{
        lat: '12.9716',
        lon: '77.5946',
        display_name: 'Bengaluru, Karnataka',
        address: { state: 'Karnataka' },
      }],
    });

    await expect(resolvePlaceDistrict('Bengaluru', fetchImpl)).resolves.toMatchObject({
      district: null,
      displayName: 'Bengaluru, Karnataka',
    });
  });

  it('prefers the place administrative district when the location is away from district centres', async () => {
    const fetchImpl = async () => ({
      ok: true,
      json: async () => [{
        lat: '11.8745',
        lon: '75.3704',
        display_name: 'Locality, Kozhikode District, Kerala',
        address: { state: 'Kerala', state_district: 'Kozhikode District' },
      }],
    });

    await expect(resolvePlaceDistrict('Locality', fetchImpl)).resolves.toMatchObject({
      district: 'Kozhikode',
    });
  });

  it('surfaces provider errors instead of treating them as no matches', async () => {
    await expect(resolvePlaceDistrict('Provider failure test', async () => ({ ok: false, status: 503 })))
      .rejects.toThrow('Place search failed (503).');
  });
});
