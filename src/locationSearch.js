const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/$/, '');

export async function searchKeralaLocations(query, fetchImpl = globalThis.fetch, options = {}) {
  const place = String(query ?? '').trim();
  if (place.length < 2) return [];
  if (typeof fetchImpl !== 'function') throw new Error('Location search is unavailable.');

  const searchParams = new URLSearchParams({ q: place });
  if (options.localOnly) searchParams.set('localOnly', 'true');
  if (Number.isFinite(options.latitude) && Number.isFinite(options.longitude)) {
    searchParams.set('lat', String(options.latitude));
    searchParams.set('lon', String(options.longitude));
  }
  const response = await fetchImpl(`${apiBaseUrl}/locations/search?${searchParams}`, {
    headers: { Accept: 'application/json' },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload?.error?.message ?? `Location search failed (${response.status}).`;
    throw new Error(message);
  }
  if (!Array.isArray(payload?.data)) throw new Error('Location search returned invalid data.');
  if (!options.localOnly && payload.meta?.externalSearch === 'unavailable') {
    throw new Error(payload.meta.providerError ?? 'OpenStreetMap location search is unavailable.');
  }
  return payload.data;
}
