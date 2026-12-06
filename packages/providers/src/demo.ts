import type { Region, Theatre } from '../../shared/src/index';
import { MovieSchema, TheatreSchema } from '../../shared/src/index';
import { snapshotTheatresForRegion } from './districtSnapshot';

export const demoRegion: Region = { id: 'reg-kochi', state: 'Kerala', district: 'Ernakulam', city: 'Kochi', slug: 'kochi', lat: 9.9312, lng: 76.2673, isActive: true };
const districtMapCenters: Record<string, [number, number]> = {
  alappuzha: [9.4981, 76.3388], ernakulam: [9.9816, 76.2999], idukki: [9.9189, 77.1025],
  kannur: [11.8745, 75.3704], kasaragod: [12.4996, 74.9869], kollam: [8.8932, 76.6141],
  kottayam: [9.5916, 76.5222], kozhikode: [11.2588, 75.7804], malappuram: [11.051, 76.0711],
  palakkad: [10.7867, 76.6548], pathanamthitta: [9.2648, 76.787], thiruvananthapuram: [8.5241, 76.9366],
  thrissur: [10.5276, 76.2144], wayanad: [11.6854, 76.132],
};
export function getDistrictMapCenter(value: string | undefined): [number, number] {
  const key = (value ?? '').trim().toLowerCase().replaceAll(' ', '-');
  return districtMapCenters[key === 'kochi' ? 'ernakulam' : key] ?? [demoRegion.lat, demoRegion.lng];
}
export const demoMovies = [
  MovieSchema.parse({ id: 'mov-rekhachithram', title: 'Rekhachithram', slug: 'rekhachithram', synopsis: 'A mystery unfolds through a forgotten reel and the stories hidden inside it.', runtimeMinutes: 138, certification: 'UA', languages: ['Malayalam'], genres: ['Drama', 'Mystery'], posterUrl: '/posters/rekhachithram.jpg', popularity: 94, voteAverage: 8.1, status: 'now_showing', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
  MovieSchema.parse({ id: 'mov-bhoothaddam', title: 'Bhoothaddam Bhaskar Narayana', slug: 'bhoothaddam-bhaskar-narayana', synopsis: 'A sharp-eyed investigator follows a trail that no one else can see.', runtimeMinutes: 122, certification: 'UA', languages: ['Malayalam'], genres: ['Mystery', 'Thriller'], posterUrl: '/posters/bhoothaddam.jpg', popularity: 87, voteAverage: 7.8, status: 'now_showing', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
  MovieSchema.parse({ id: 'mov-vaazha', title: 'Vaazha', slug: 'vaazha', synopsis: 'A warm comedy about friendship, family and finding your own pace.', runtimeMinutes: 125, certification: 'UA', languages: ['Malayalam'], genres: ['Comedy', 'Drama'], posterUrl: '/posters/vaazha.jpg', popularity: 82, voteAverage: 7.6, status: 'now_showing', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
  MovieSchema.parse({ id: 'mov-last-voyage', title: 'The Last Voyage', slug: 'the-last-voyage', synopsis: 'An impossible journey becomes a last chance to come home.', runtimeMinutes: null, certification: 'UA', languages: ['English'], genres: ['Adventure', 'Sci-fi'], posterUrl: '/posters/last-voyage.jpg', popularity: 91, voteAverage: 8.4, status: 'now_showing', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
  MovieSchema.parse({ id: 'mov-upcoming-1', title: 'L2: Empuraan', slug: 'l2-empuraan', synopsis: 'The sequel continues the saga of Stephen Nedumpally and his empire.', runtimeMinutes: 170, certification: 'UA', languages: ['Malayalam'], genres: ['Action', 'Thriller'], posterUrl: '/posters/upcoming-l2.jpg', popularity: 99, voteAverage: 8.5, status: 'upcoming', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
  MovieSchema.parse({ id: 'mov-upcoming-2', title: 'Vishwambhara', slug: 'vishwambhara', synopsis: 'A fantasy drama set in a mythical world of gods and demons.', runtimeMinutes: 165, certification: 'UA', languages: ['Telugu', 'Malayalam'], genres: ['Fantasy', 'Drama'], posterUrl: '/posters/upcoming-vishwambhara.jpg', popularity: 96, voteAverage: 8.2, status: 'upcoming', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
  MovieSchema.parse({ id: 'mov-upcoming-3', title: 'Devara: Part 2', slug: 'devara-part-2', synopsis: 'The coast awaits the return of its fiercest protector.', runtimeMinutes: 175, certification: 'UA', languages: ['Telugu', 'Malayalam'], genres: ['Action', 'Drama'], posterUrl: '/posters/upcoming-devara2.jpg', popularity: 94, voteAverage: 8.3, status: 'upcoming', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
  MovieSchema.parse({ id: 'mov-upcoming-4', title: 'Thug Life', slug: 'thug-life', synopsis: 'A crime saga following the rise of a reluctant don.', runtimeMinutes: 160, certification: 'A', languages: ['Tamil', 'Malayalam'], genres: ['Crime', 'Action'], posterUrl: '/posters/upcoming-thug-life.jpg', popularity: 92, voteAverage: 8.1, status: 'upcoming', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
  MovieSchema.parse({ id: 'mov-upcoming-5', title: 'Suriya 44', slug: 'suriya-44', synopsis: 'A high-stakes thriller from the actor-producer duo.', runtimeMinutes: 155, certification: 'UA', languages: ['Tamil', 'Malayalam'], genres: ['Thriller', 'Action'], posterUrl: '/posters/upcoming-suriya44.jpg', popularity: 90, voteAverage: 8.0, status: 'upcoming', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
  MovieSchema.parse({ id: 'mov-upcoming-6', title: 'Coolie', slug: 'coolie', synopsis: 'A mass entertainer about a coolie who becomes a legend.', runtimeMinutes: 162, certification: 'UA', languages: ['Tamil', 'Malayalam'], genres: ['Action', 'Drama'], posterUrl: '/posters/upcoming-coolie.jpg', popularity: 93, voteAverage: 8.4, status: 'upcoming', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
  MovieSchema.parse({ id: 'mov-upcoming-7', title: 'Good Bad Ugly', slug: 'good-bad-ugly', synopsis: 'Three fates collide in a town where nothing is as it seems.', runtimeMinutes: 158, certification: 'UA', languages: ['Tamil', 'Malayalam'], genres: ['Comedy', 'Thriller'], posterUrl: '/posters/upcoming-good-bad-ugly.jpg', popularity: 89, voteAverage: 7.9, status: 'upcoming', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
  MovieSchema.parse({ id: 'mov-upcoming-8', title: 'Viduthalai Part 2', slug: 'viduthalai-part-2', synopsis: 'The struggle continues in the second chapter.', runtimeMinutes: 168, certification: 'A', languages: ['Tamil', 'Malayalam'], genres: ['Drama', 'Action'], posterUrl: '/posters/upcoming-viduthalai2.jpg', popularity: 88, voteAverage: 8.2, status: 'upcoming', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
  MovieSchema.parse({ id: 'mov-upcoming-9', title: 'Kanguva 2', slug: 'kanguva-2', synopsis: 'The warrior returns in this epic sequel.', runtimeMinutes: 172, certification: 'UA', languages: ['Tamil', 'Malayalam'], genres: ['Fantasy', 'Action'], posterUrl: '/posters/upcoming-kanguva2.jpg', popularity: 86, voteAverage: 7.7, status: 'upcoming', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
  MovieSchema.parse({ id: 'mov-upcoming-10', title: 'Indian 3', slug: 'indian-3', synopsis: 'Senapathy wages war on corruption once more.', runtimeMinutes: 166, certification: 'UA', languages: ['Tamil', 'Malayalam'], genres: ['Action', 'Drama'], posterUrl: '/posters/upcoming-indian3.jpg', popularity: 85, voteAverage: 7.6, status: 'upcoming', dataQuality: 'demo', source: 'demo', lastUpdatedAt: new Date().toISOString() }),
];

export function dailyRankedDemoMovies(now = new Date()) {
  const dayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const daySeed = dayStr.split('-').reduce((acc, part) => acc + Number(part), 0);
  return demoMovies
    .map((movie, idx) => ({ movie, score: (movie.popularity ?? 80) + ((daySeed + idx * 7) % 15) }))
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.movie);
}
const theatreSpecs = [
  { name: 'PVR Lulu Mall', area: 'Edappally, Kochi, Kerala', lat: 10.027913, lng: 76.3081097, imageUrl: '/theatres/pvr-logo.jpg', formats: ['4DX', '4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'] },
  { name: 'Cinepolis Centre Square', area: 'MG Road, Kochi, Kerala', lat: 9.9778722, lng: 76.2831639, imageUrl: '/theatres/cinepolis-logo.jpg', formats: ['IMAX', '4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'] },
  { name: 'Shenoys Theatre', area: 'MG Road, Kochi, Kerala', lat: 9.9774835, lng: 76.2841154, imageUrl: '/theatres/shenoys-real.jpg', formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'] },
  { name: 'Vanitha Vineetha', area: 'Edappally, Kochi, Kerala', lat: 10.0308958484, lng: 76.3098943102, imageUrl: '/theatres/vanitha-badge.svg', formats: ['4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'DTS:X'] },
  { name: 'EVM Dolby Cinema', area: 'Fort Kochi, Kochi, Kerala', lat: 9.9658, lng: 76.2421, imageUrl: '/theatres/evm-dolby-badge.svg', formats: ['Dolby Vision', '4K RGB Laser'], soundSystems: ['Dolby Atmos'] },
  { name: 'Padma & Sangeetha', area: 'MG Road, Kochi, Kerala', lat: 9.9817, lng: 76.2825, imageUrl: '/theatres/padma-real.jpg', formats: ['4K RGB Laser', 'EPIQ', '2K Digital'], soundSystems: ['DTS:X', 'Auro 11.1', 'Dolby 5.1'] },
];
const districtTheatresMap: Record<string, Array<{ name: string; area: string; lat?: number; lng?: number; formats: string[]; soundSystems: string[]; imageUrl?: string; basePrice?: number }>> = {
  kollam: [
    { name: 'RP Mall Carnival Cinemas', area: 'Chinnakada, Kollam, Kerala', lat: 8.8896, lng: 76.5859, formats: ['4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'], basePrice: 170 },
    { name: 'Dhanya & Remya Theatres', area: 'Chinnakada, Kollam, Kerala', lat: 8.8914, lng: 76.6036, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Auro 11.1', 'Dolby Atmos'], basePrice: 140 },
    { name: 'Seema Cineplex', area: 'Pathanapuram, Kollam, Kerala', lat: 9.0931, lng: 76.8590, formats: ['4K RGB Laser', '3D'], soundSystems: ['DTS:X', 'Dolby 7.1'], basePrice: 130 },
    { name: 'GMAX Cinemas', area: 'Kottarakkara, Kollam, Kerala', lat: 8.9974, lng: 76.7757, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 150 },
  ],
  thiruvananthapuram: [
    { name: 'PVR Lulu Mall Trivandrum', area: 'Akkulam, Thiruvananthapuram, Kerala', lat: 8.5153, lng: 76.8986, imageUrl: '/theatres/pvr-logo.jpg', formats: ['IMAX', '4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'], basePrice: 210 },
    { name: 'Ariesplex SL Cinemas', area: 'Thampanoor, Thiruvananthapuram, Kerala', lat: 8.4875, lng: 76.9525, formats: ['4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'], basePrice: 160 },
    { name: 'New Theatre', area: 'Thampanoor, Thiruvananthapuram, Kerala', lat: 8.4864, lng: 76.9511, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 140 },
    { name: 'SP Cinemas', area: 'Peyad, Thiruvananthapuram, Kerala', lat: 8.5082, lng: 77.0189, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Auro 11.1', 'Dolby 7.1'], basePrice: 130 },
  ],
  kozhikode: [
    { name: 'Palaxi Cinemas HiLITE', area: 'HiLITE Mall, Kozhikode, Kerala', lat: 11.2546, lng: 75.8246, imageUrl: '/theatres/palaxi-logo.jpg', formats: ['EPIQ', '4K RGB Laser', '3D'], soundSystems: ['Dolby Atmos'], basePrice: 200 },
    { name: 'Cinepolis Gokulam Galleria', area: 'Arayidathupalam, Kozhikode, Kerala', lat: 11.2586, lng: 75.7931, imageUrl: '/theatres/cinepolis-logo.jpg', formats: ['4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'], basePrice: 180 },
    { name: 'E Max Cinemas', area: 'Velliparamba, Kozhikode, Kerala', lat: 11.2701, lng: 75.8442, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 150 },
    { name: 'Crown Theatre', area: 'SM Street, Kozhikode, Kerala', lat: 11.2520, lng: 75.7795, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby 7.1'], basePrice: 130 },
  ],
  thrissur: [
    { name: 'Palaxi Cinemas HiLITE Thrissur', area: 'Kuttanellur, Thrissur, Kerala', lat: 10.4958, lng: 76.2571, imageUrl: '/theatres/palaxi-logo.jpg', formats: ['EPIQ', '4K RGB Laser', '3D'], soundSystems: ['Dolby Atmos'], basePrice: 190 },
    { name: 'INOX Sobha City Mall', area: 'Puzhakkal, Thrissur, Kerala', lat: 10.5504, lng: 76.1838, imageUrl: '/theatres/pvr-logo.jpg', formats: ['4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'], basePrice: 180 },
    { name: 'Jos Theatre', area: 'Swaraj Round, Thrissur, Kerala', lat: 10.5224, lng: 76.2155, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 140 },
    { name: 'Shivadam Cinemas', area: 'Mala, Thrissur, Kerala', lat: 10.4560, lng: 76.2130, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 130 },
  ],
  kottayam: [
    { name: 'Anaswara & Abhilash', area: 'TB Road, Kottayam, Kerala', lat: 9.5896, lng: 76.5201, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'], basePrice: 150 },
    { name: 'Dhanya & Remya Kottayam', area: 'Shastri Road, Kottayam, Kerala', lat: 9.5867, lng: 76.5213, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Auro 11.1', 'Dolby Atmos'], basePrice: 140 },
    { name: 'Aasha Cinemas', area: 'Kottayam, Kerala', lat: 9.5910, lng: 76.5280, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 130 },
  ],
  alappuzha: [
    { name: 'Pan Cinemas', area: 'Kaichoondi, Alappuzha, Kerala', lat: 9.5141, lng: 76.3389, formats: ['4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 160 },
    { name: 'Kairali Sree Theatre', area: 'Cullen Road, Alappuzha, Kerala', lat: 9.4920, lng: 76.3335, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby 7.1'], basePrice: 130 },
    { name: 'Raiban Cine House', area: 'Vellakinar, Alappuzha, Kerala', lat: 9.4906, lng: 76.3374, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 140 },
  ],
  kannur: [
    { name: 'Cinepolis Secura Centre', area: 'Thavakkara, Kannur, Kerala', lat: 11.8650, lng: 75.4091, imageUrl: '/theatres/cinepolis-logo.jpg', formats: ['4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 170 },
    { name: 'Savitha Film City', area: 'Thana, Kannur, Kerala', lat: 11.8726, lng: 75.3713, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'], basePrice: 150 },
    { name: 'Sagara Cinemas', area: 'Payyanur, Kannur, Kerala', lat: 12.1065, lng: 75.2045, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 130 },
  ],
  palakkad: [
    { name: 'Sathya Movie House', area: 'Court Road, Palakkad, Kerala', lat: 10.7751, lng: 76.6536, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 140 },
    { name: 'Priya & Priyadarshini', area: 'GB Road, Palakkad, Kerala', lat: 10.7775, lng: 76.6537, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby 7.1'], basePrice: 130 },
    { name: 'Aroma Cinemas', area: 'Parakkunnam, Palakkad, Kerala', lat: 10.7834, lng: 76.6521, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 135 },
  ],
  malappuram: [
    { name: 'Mall of Joy Cineplex', area: 'Down Hill, Malappuram, Kerala', lat: 11.0402, lng: 76.0824, formats: ['4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 160 },
    { name: 'Naveen Cinemas', area: 'Perinthalmanna, Malappuram, Kerala', lat: 10.9750, lng: 76.2300, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 140 },
    { name: 'Kairali Sree Manjeri', area: 'Manjeri, Malappuram, Kerala', lat: 11.1206, lng: 76.1140, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby 7.1'], basePrice: 130 },
  ],
  kasaragod: [
    { name: 'Kaveri Cineplex', area: 'Kanhangad, Kasaragod, Kerala', lat: 12.3094, lng: 75.0961, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 140 },
    { name: 'Mehboob Theatre', area: 'Bank Road, Kasaragod, Kerala', lat: 12.5030, lng: 74.9902, formats: ['2K Digital'], soundSystems: ['Dolby 7.1'], basePrice: 120 },
  ],
  idukki: [
    { name: 'Aishwarya Cineplex', area: 'Thodupuzha, Idukki, Kerala', lat: 9.8920, lng: 76.7220, formats: ['4K RGB Laser', '3D', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 150 },
    { name: 'Aashirvad Cineplexx', area: 'Thodupuzha, Idukki, Kerala', lat: 9.8910, lng: 76.7075, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 140 },
  ],
  pathanamthitta: [
    { name: 'Trinity Movie Magic', area: 'Central Junction, Pathanamthitta, Kerala', lat: 9.2646, lng: 76.7893, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 150 },
    { name: 'Jacobs Multiplex', area: 'Thiruvalla, Pathanamthitta, Kerala', lat: 9.3835, lng: 76.5741, formats: ['4K RGB Laser', '3D'], soundSystems: ['Dolby Atmos', 'Dolby 7.1'], basePrice: 160 },
  ],
  wayanad: [
    { name: 'Mint Mall Cineplex', area: 'Kalpetta, Wayanad, Kerala', lat: 11.6106, lng: 76.0822, formats: ['4K RGB Laser', '2K Digital'], soundSystems: ['Dolby Atmos'], basePrice: 150 },
    { name: 'Jaithra Theatre', area: 'Kalpetta, Wayanad, Kerala', lat: 11.6180, lng: 76.0839, formats: ['2K Digital'], soundSystems: ['Dolby 7.1'], basePrice: 120 },
  ],
};

function buildTheatresForSpecs(specs: Array<{ name: string; area: string; lat?: number; lng?: number; formats: string[]; soundSystems: string[]; imageUrl?: string; basePrice?: number }>, region: Region): Theatre[] {
  const now = new Date();
  const updated = new Date(Date.now() - 4 * 60_000).toISOString();
  const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
  const days = Array.from({ length: 5 }, (_, offset) => dateFmt.format(new Date(now.getTime() + offset * 86_400_000)));
  return specs.map((spec, index) => TheatreSchema.parse({
    id: `thr-${region.slug}-${index + 1}`,
    name: spec.name,
    slug: spec.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    address: spec.area,
    regionId: region.id,
    lat: spec.lat ?? region.lat,
    lng: spec.lng ?? region.lng,
    mapLocationVerified: spec.lat != null && spec.lng != null,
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
          id: `show-${region.slug}-${index}-${dayIndex}-${showIndex}-${movieIndex}`,
          movieId: movie.id,
          theatreId: `thr-${region.slug}-${index + 1}`,
          startsAt: `${day}T${String(hour).padStart(2, '0')}:15:00+05:30`,
          format: spec.formats[showIndex % spec.formats.length],
          soundSystem: spec.soundSystems[showIndex % spec.soundSystems.length],
          language: movie.languages[0],
          status: showIndex === 3 ? 'fast_filling' : 'selling',
          priceFromPaise: ((spec.basePrice ?? 120) + index * 10 + showIndex * 10 + movieIndex * 20) * 100,
          availableSeats: 24 + ((index + dayIndex + 1) * 13) % 70,
          source: 'demo',
          lastUpdatedAt: updated,
          dataQuality: 'demo',
        }))
      )
    ),
  }));
}

export function createDistrictTheatres(region: Region): Theatre[] {
  // Live District showtimes win over generated demo rows whenever the city is
  // covered by the collector snapshot.
  const live = snapshotTheatresForRegion(region.slug);
  if (live && live.length) return live;

  const key = region.slug.toLowerCase();
  if (key === 'ernakulam' || key === 'kochi') return createDemoTheatres();
  const specs = districtTheatresMap[key];
  if (specs?.length) return buildTheatresForSpecs(specs, region);
  return createDemoTheatres();
}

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
    lat: spec.lat ?? demoRegion.lat + index * 0.006,
    lng: spec.lng ?? demoRegion.lng + index * 0.005,
    mapLocationVerified: spec.lat != null && spec.lng != null,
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
