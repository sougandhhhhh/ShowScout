import type { Region, Theatre } from '../../shared/src/index';
import { TheatreSchema } from '../../shared/src/index';

type OsmElement = { id: number; lat?: number; lon?: number; center?: { lat?: number; lon?: number }; tags?: Record<string, string> };
export async function fetchOsmCinemas(region: Region, fetcher: typeof fetch = fetch): Promise<Theatre[]> {
  const query = `[out:json][timeout:3];nwr[amenity=cinema](${region.lat - 0.35},${region.lng - 0.35},${region.lat + 0.35},${region.lng + 0.35});out center tags;`;
  const signal = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(2500) : undefined;
  const response = await fetcher('https://overpass-api.de/api/interpreter', { method: 'POST', body: query, signal, headers: { 'content-type': 'text/plain', 'user-agent': 'ShowScout/0.1 (cinema directory; contact via repository)' } });
  if (!response.ok) throw new Error(`OSM Overpass failed: ${response.status}`);
  const payload = await response.json() as { elements?: OsmElement[] };
  return (payload.elements ?? []).flatMap((element) => { const tags = element.tags; if (!tags?.name) return []; const hasCoordinates = Number.isFinite(element.lat) && Number.isFinite(element.lon) || Number.isFinite(element.center?.lat) && Number.isFinite(element.center?.lon); const parsed = TheatreSchema.safeParse({ id: `osm-${element.id}`, name: tags.name, slug: tags.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), address: tags['addr:street'] ?? tags['addr:city'] ?? 'Address not provided', regionId: region.id, lat: element.lat ?? element.center?.lat ?? region.lat, lng: element.lon ?? element.center?.lon ?? region.lng, mapLocationVerified: hasCoordinates, rating: 0, formats: [], facilities: [], verified: false, dataQuality: 'directory', source: 'openstreetmap', lastUpdatedAt: new Date().toISOString(), shows: [] }); return parsed.success ? [parsed.data] : []; });
}
