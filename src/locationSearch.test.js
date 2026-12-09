import { describe, expect, it } from 'vitest';
import { searchKeralaLocations } from './locationSearch.js';

describe('Kerala location search client', () => {
  it('sends explicit searches to the location API and returns resolved places', async () => {
    let requestUrl = '';
    const fetchImpl = async (url) => {
      requestUrl = url;
      return {
        ok: true,
        json: async () => ({ data: [{ canonical_name: 'Pala', district_name: 'Kottayam' }] }),
      };
    };

    await expect(searchKeralaLocations('Pala', fetchImpl)).resolves.toEqual([
      { canonical_name: 'Pala', district_name: 'Kottayam' },
    ]);
    expect(new URL(requestUrl, 'https://showscout.test').pathname).toBe('/api/v1/locations/search');
    expect(new URL(requestUrl, 'https://showscout.test').searchParams.get('q')).toBe('Pala');
  });

  it('does not request the API for queries shorter than two characters', async () => {
    const fetchImpl = async () => { throw new Error('should not fetch'); };
    await expect(searchKeralaLocations('P', fetchImpl)).resolves.toEqual([]);
  });

  it('can request debounced gazetteer-only suggestions without a remote geocoder request', async () => {
    let requestUrl = '';
    const fetchImpl = async (url) => {
      requestUrl = url;
      return { ok: true, json: async () => ({ data: [] }) };
    };
    await searchKeralaLocations('Aluva', fetchImpl, { localOnly: true });
    expect(new URL(requestUrl, 'https://showscout.test').searchParams.get('localOnly')).toBe('true');
  });

  it('surfaces location API errors', async () => {
    await expect(searchKeralaLocations('Pala', async () => ({
      ok: false,
      status: 503,
      json: async () => ({ error: { message: 'Location provider unavailable.' } }),
    }))).rejects.toThrow('Location provider unavailable.');
  });
});
