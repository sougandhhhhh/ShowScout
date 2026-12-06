import type { Region, Theatre } from '../../shared/src/index';
import { TheatreSchema } from '../../shared/src/index';

type OsmElement = { id: number; type: 'node' | 'way' | 'relation'; lat?: number; lon?: number; center?: { lat?: number; lon?: number }; tags?: Record<string, string> };
export async function fetchOsmCinemas(region: Region, fetcher: typeof fetch = fetch): Promise<Theatre[]> {
  const query = `[out:json][timeout:3];nwr[amenity=cinema](${region.lat - 0.35},${region.lng - 0.35},${region.lat + 0.35},${region.lng + 0.35});out center tags;`;
  const signal = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(2500) : undefined;
  const response = await fetcher('https://overpass-api.de/api/interpreter', { method: 'POST', body: query, signal, headers: { 'content-type': 'text/plain', 'user-agent': 'ShowScout/0.1 (cinema directory; contact via repository)' } });
  if (!response.ok) throw new Error(`OSM Overpass failed: ${response.status}`);
  const payload = await response.json() as { elements?: OsmElement[] };
  const verifiedAt = new Date().toISOString();
  return (payload.elements ?? []).flatMap((element) => {
    const tags = element.tags;
    if (!tags?.name) return [];
    const lat = element.lat ?? element.center?.lat;
    const lng = element.lon ?? element.center?.lon;
    const hasCoordinates = Number.isFinite(lat) && Number.isFinite(lng);
    const parsed = TheatreSchema.safeParse({
      id: `osm-${element.id}`,
      name: tags.name,
      slug: tags.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      address: [tags['addr:housenumber'], tags['addr:street'], tags['addr:city']].filter(Boolean).join(', ') || 'Address not provided',
      regionId: region.id,
      lat: hasCoordinates ? lat : region.lat,
      lng: hasCoordinates ? lng : region.lng,
      mapLocationVerified: hasCoordinates,
      locationSource: hasCoordinates ? `OpenStreetMap Overpass ${element.type}/${element.id}` : null,
      locationVerificationStatus: hasCoordinates ? 'verified' : 'unverified',
      lastLocationVerifiedAt: hasCoordinates ? verifiedAt : null,
      rating: 0,
      formats: [],
      facilities: [],
      verified: false,
      dataQuality: 'directory',
      source: 'openstreetmap',
      lastUpdatedAt: verifiedAt,
      shows: [],
    });
    return parsed.success ? [parsed.data] : [];
  });
}
