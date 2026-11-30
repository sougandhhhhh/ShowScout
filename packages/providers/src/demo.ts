import type { Region, Theatre } from '../../shared/src/index';
import { MovieSchema, TheatreSchema } from '../../shared/src/index';

export const demoRegion: Region = { id: 'reg-kochi', state: 'Kerala', district: 'Ernakulam', city: 'Kochi', slug: 'kochi', lat: 9.9312, lng: 76.2673, isActive: true };
export const demoMovies = [
  MovieSchema.parse({ id: 'mov-rekhachithram', title: 'Rekhachithram', slug: 'rekhachithram', synopsis: 'A mystery unfolds through a forgotten reel and the stories hidden inside it.', runtimeMinutes: 138, certification: 'UA', languages: ['Malayalam'], genres: ['Drama', 'Mystery'], posterUrl: '/posters/rekhachithram.jpg', status: 'now_showing', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
  MovieSchema.parse({ id: 'mov-bhoothaddam', title: 'Bhoothaddam Bhaskar Narayana', slug: 'bhoothaddam-bhaskar-narayana', synopsis: 'A sharp-eyed investigator follows a trail that no one else can see.', runtimeMinutes: 122, certification: 'UA', languages: ['Malayalam'], genres: ['Mystery', 'Thriller'], posterUrl: '/posters/bhoothaddam.jpg', status: 'now_showing', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
  MovieSchema.parse({ id: 'mov-vaazha', title: 'Vaazha', slug: 'vaazha', synopsis: 'A warm comedy about friendship, family and finding your own pace.', runtimeMinutes: 125, certification: 'UA', languages: ['Malayalam'], genres: ['Comedy', 'Drama'], posterUrl: '/posters/vaazha.jpg', status: 'now_showing', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
  MovieSchema.parse({ id: 'mov-last-voyage', title: 'The Last Voyage', slug: 'the-last-voyage', synopsis: 'An impossible journey becomes a last chance to come home.', runtimeMinutes: null, certification: 'UA', languages: ['English'], genres: ['Adventure', 'Sci-fi'], posterUrl: '/posters/last-voyage.jpg', status: 'now_showing', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
];
const theatreSpecs = [
  { name: 'PVR Lulu Mall', area: 'Edappally, Kochi, Kerala', imageUrl: '/theatres/pvr-inox-logo.svg', formats: ['4DX', '4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'] },
  { name: 'Cinepolis Centre Square', area: 'MG Road, Kochi, Kerala', imageUrl: '/theatres/cinepolis-logo.svg', formats: ['IMAX', '4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'] },
  { name: 'Shenoys Theatre', area: 'MG Road, Kochi, Kerala', imageUrl: '/theatres/shenoys-real.jpg', formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'] },
  { name: 'Vanitha Vineetha', area: 'Edappally, Kochi, Kerala', imageUrl: '/theatres/vanitha-badge.svg', formats: ['4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'DTS:X'] },
  { name: 'EVM Dolby Cinema', area: 'Fort Kochi, Kochi, Kerala', imageUrl: '/theatres/evm-dolby-badge.svg', formats: ['Dolby Vision', '4K RGB Laser'], soundSystems: ['Dolby Atmos'] },
  { name: 'Padma & Sangeetha', area: 'MG Road, Kochi, Kerala', imageUrl: '/theatres/padma-real.jpg', formats: ['4K RGB Laser', 'EPIQ', '2K Digital'], soundSystems: ['DTS:X', 'Auro 11.1', 'Dolby 5.1'] },
];
export function createDemoTheatres(): Theatre[] {
  const now = new Date();
  const updated = new Date(Date.now() - 4 * 60_000).toISOString();
  const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
  const days = Array.from({ length: 5 }, (_, offset) => dateFmt.format(new Date(now.getTime() + offset * 86_400_000)));
  return theatreSpecs.map((spec, index) => TheatreSchema.parse({
    id: `thr-${index + 1}`,
    name: spec.name,
    slug: spec.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    address: spec.area,
    regionId: demoRegion.id,
    lat: demoRegion.lat + index * 0.006,
    lng: demoRegion.lng + index * 0.005,
    rating: 4.1 + (index % 5) / 10,
    imageUrl: spec.imageUrl,
    formats: spec.formats,
    soundSystems: spec.soundSystems,
    facilities: ['Parking', 'F&B', index % 2 ? 'Wheelchair access' : 'Recliner'],
    verified: index !== 2,
    dataQuality: 'demo',
    source: 'demo',
    lastUpdatedAt: updated,
    shows: days.flatMap((day, dayIndex) =>
      [10, 13, 16, 19].flatMap((hour, showIndex) =>
        demoMovies.map((movie, movieIndex) => ({
          id: `show-${index}-${dayIndex}-${showIndex}-${movieIndex}`,
          movieId: movie.id,
          theatreId: `thr-${index + 1}`,
          startsAt: `${day}T${String(hour).padStart(2, '0')}:15:00+05:30`,
          format: spec.formats[showIndex % spec.formats.length],
          soundSystem: spec.soundSystems[showIndex % spec.soundSystems.length],
          language: movie.languages[0],
          status: showIndex === 3 ? 'fast_filling' : 'selling',
          priceFromPaise: (120 + index * 20 + showIndex * 10 + movieIndex * 20) * 100,
          availableSeats: 24 + ((index + dayIndex + 1) * 13) % 70,
          source: 'demo',
          lastUpdatedAt: updated,
          dataQuality: 'demo',
        }))
      )
    ),
  }));
}
