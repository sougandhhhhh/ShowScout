import fs from 'fs';
import path from 'path';

const dir = 'C:\\Users\\kpsou\\OneDrive\\Desktop\\ShowScout\\public\\theatres';

const theatres = [
  { name: 'RP Mall Carnival Cinemas', slug: 'carnival-cinemas' },
  { name: 'Dhanya & Remya Theatres', slug: 'dhanya-remya' },
  { name: 'Seema Cineplex', slug: 'seema-cineplex' },
  { name: 'GMAX Cinemas', slug: 'gmax-cinemas' },
  { name: 'Ariesplex SL Cinemas', slug: 'ariesplex' },
  { name: 'New Theatre', slug: 'new-theatre' },
  { name: 'SP Cinemas', slug: 'sp-cinemas' },
  { name: 'E Max Cinemas', slug: 'e-max-cinemas' },
  { name: 'Crown Theatre', slug: 'crown-theatre' },
  { name: 'Jos Theatre', slug: 'jos-theatre' },
  { name: 'Shivadam Cinemas', slug: 'shivadam-cinemas' },
  { name: 'Anaswara & Abhilash', slug: 'anaswara-abhilash' },
  { name: 'Dhanya & Remya Kottayam', slug: 'dhanya-remya-kottayam' },
  { name: 'Aasha Cinemas', slug: 'aasha-cinemas' },
  { name: 'Pan Cinemas', slug: 'pan-cinemas' },
  { name: 'Kairali Sree Theatre', slug: 'kairali-sree' },
  { name: 'Raiban Cine House', slug: 'raiban-cine-house' },
  { name: 'Savitha Film City', slug: 'savitha-film-city' },
  { name: 'Sagara Cinemas', slug: 'sagara-cinemas' },
  { name: 'Sathya Movie House', slug: 'sathya-movie-house' },
  { name: 'Priya & Priyadarshini', slug: 'priya-priyadarshini' },
  { name: 'Aroma Cinemas', slug: 'aroma-cinemas' },
  { name: 'Mall of Joy Cineplex', slug: 'mall-of-joy-cineplex' },
  { name: 'Naveen Cinemas', slug: 'naveen-cinemas' },
  { name: 'Kairali Sree Manjeri', slug: 'kairali-sree-manjeri' },
  { name: 'Kaveri Cineplex', slug: 'kaveri-cineplex' },
  { name: 'Mehboob Theatre', slug: 'mehboob-theatre' },
  { name: 'Aishwarya Cineplex', slug: 'aishwarya-cineplex' },
  { name: 'Aashirvad Cineplexx', slug: 'aashirvad-cineplexx' },
  { name: 'Trinity Movie Magic', slug: 'trinity-movie-magic' },
  { name: 'Jacobs Multiplex', slug: 'jacobs-multiplex' },
  { name: 'Mint Mall Cineplex', slug: 'mint-mall-cineplex' },
  { name: 'Jaithra Theatre', slug: 'jaithra-theatre' },
];

const colors = [
  '#E6006E', '#1BB8C4', '#4A2153', '#C42B2B', '#1D5FD0',
  '#9A5B00', '#137A4B', '#FF1F7D', '#3CD1DA', '#FF4D97',
];

function initials(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('');
}

let created = 0;
for (let i = 0; i < theatres.length; i++) {
  const t = theatres[i];
  const file = path.join(dir, `${t.slug}-logo.svg`);
  if (fs.existsSync(file)) continue;
  const color = colors[i % colors.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 56 56"><rect width="56" height="56" rx="12" fill="${color}"/><text x="28" y="32" font-family="Manrope, sans-serif" font-size="18" font-weight="800" fill="#FFFFFF" text-anchor="middle" dominant-baseline="middle">${initials(t.name)}</text></svg>`;
  fs.writeFileSync(file, svg);
  created += 1;
  console.log(`Created ${file}`);
}

console.log(`\nCreated ${created} theatre logo SVGs.`);
