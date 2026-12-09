import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputPath = path.join(repoRoot, 'packages', 'providers', 'src', 'data', 'kerala-locations.json');

const DISTRICT_CANONICAL = new Map([
  ['alappuzha', 'Alappuzha'],
  ['ernakulum', 'Ernakulam'],
  ['ernakulam', 'Ernakulam'],
  ['idukki', 'Idukki'],
  ['kannur', 'Kannur'],
  ['kasaragod', 'Kasaragod'],
  ['kasaragod district', 'Kasaragod'],
  ['kollam', 'Kollam'],
  ['kottayam', 'Kottayam'],
  ['kozhikode', 'Kozhikode'],
  ['malappuram', 'Malappuram'],
  ['palakkad', 'Palakkad'],
  ['palakkad district', 'Palakkad'],
  ['pathanamthitta', 'Pathanamthitta'],
  ['pattanamtitta', 'Pathanamthitta'],
  ['thiruvananthapuram', 'Thiruvananthapuram'],
  ['thrissur', 'Thrissur'],
  ['thrissur district', 'Thrissur'],
  ['wayanad', 'Wayanad'],
]);

function option(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? null : process.argv[index + 1] ?? null;
}

function normalize(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function parseLocationType(featureCode, population) {
  if (featureCode === 'ADM1') return 'STATE';
  if (featureCode === 'ADM2') return 'DISTRICT';
  if (featureCode === 'PPLC' || featureCode === 'PPLA') return 'CITY';
  if (/^PPLA[234]$/.test(featureCode)) return 'TOWN';
  if (featureCode === 'PPLF') return 'VILLAGE';
  if (featureCode === 'PPLX') return 'NEIGHBOURHOOD';
  if (featureCode === 'PPLR') return 'LANDMARK';
  if (population >= 100_000) return 'CITY';
  return 'LOCALITY';
}

function finiteCoordinate(value, minimum, maximum) {
  const coordinate = Number(value);
  return Number.isFinite(coordinate) && coordinate >= minimum && coordinate <= maximum ? coordinate : null;
}

function parseFeature(row, districtIds, stateId) {
  if (row.length < 19 || row[8] !== 'IN' || row[10] !== '13') return null;
  const featureClass = row[6];
  const featureCode = row[7];
  if (!(featureClass === 'P' || (featureClass === 'A' && ['ADM1', 'ADM2'].includes(featureCode)))) return null;

  const geonameId = row[0];
  const id = `geonames-${geonameId}`;
  const districtRecord = featureCode === 'ADM2';
  const canonicalName = districtRecord
    ? districtIds.get(row[11])?.canonicalName ?? row[1] ?? row[2]
    : featureCode === 'ADM1'
      ? 'Kerala'
      : row[1] || row[2];
  const latitude = finiteCoordinate(row[4], 8, 13);
  const longitude = finiteCoordinate(row[5], 74, 78);
  if (!geonameId || !canonicalName || latitude === null || longitude === null) return null;

  const admin2Id = row[11] ? districtIds.get(row[11]) : null;
  const district = admin2Id?.canonicalName ?? null;
  const parentLocationId = featureCode === 'ADM1'
    ? null
    : featureCode === 'ADM2'
      ? stateId
      : admin2Id?.locationId ?? stateId;
  const alternateNames = [...new Set([
    row[2],
    ...(row[3] ? row[3].split(',') : []),
  ].map((name) => name.trim()).filter((name) =>
    name && normalize(name) !== normalize(canonicalName) && name.length <= 120,
  ))].slice(0, 40);
  const population = Number.parseInt(row[14], 10);

  return {
    location_id: id,
    canonical_name: canonicalName,
    alternative_names: alternateNames,
    location_type: parseLocationType(featureCode, Number.isFinite(population) ? population : 0),
    district_id: districtRecord ? id : admin2Id?.locationId ?? null,
    district_name: districtRecord ? canonicalName : district,
    state: 'Kerala',
    latitude,
    longitude,
    parent_location_id: parentLocationId,
    pincode: null,
    population: Number.isFinite(population) && population > 0 ? population : null,
    geographic_boundary: null,
    source: 'GeoNames IN.txt (CC BY 4.0)',
    verification_status: featureCode === 'ADM1' || featureCode === 'ADM2' || district
      ? 'source_verified'
      : 'needs_review',
    verification_method: featureCode === 'ADM1' || featureCode === 'ADM2'
      ? 'GeoNames administrative feature'
      : admin2Id
        ? 'GeoNames India state and district codes'
        : 'GeoNames India state code; district code unavailable',
    geonames_feature_code: featureCode,
    geonames_id: geonameId,
  };
}

async function main() {
  const inputDir = option('input-dir');
  if (!inputDir) {
    throw new Error('Provide --input-dir with GeoNames IN.txt, admin1CodesASCII.txt, and admin2Codes.txt.');
  }

  const [indiaText, admin1Text, admin2Text] = await Promise.all([
    readFile(path.join(inputDir, 'IN.txt'), 'utf8'),
    readFile(path.join(inputDir, 'admin1CodesASCII.txt'), 'utf8'),
    readFile(path.join(inputDir, 'admin2Codes.txt'), 'utf8'),
  ]);
  const stateRow = admin1Text.split(/\r?\n/).find((row) => row.startsWith('IN.13\t'));
  if (!stateRow) throw new Error('GeoNames admin1CodesASCII.txt does not contain Kerala (IN.13).');
  const stateGeonameId = stateRow.split('\t')[3];
  const stateId = `geonames-${stateGeonameId}`;
  const districtIds = new Map();

  for (const row of admin2Text.split(/\r?\n/)) {
    const [code, name, asciiName, geonameId] = row.split('\t');
    if (!code?.startsWith('IN.13.') || !geonameId) continue;
    const adminCode = code.slice('IN.13.'.length);
    const canonicalName = DISTRICT_CANONICAL.get(normalize(asciiName || name));
    if (canonicalName) {
      districtIds.set(adminCode, {
        canonicalName,
        locationId: `geonames-${geonameId}`,
      });
    }
  }
  if (districtIds.size !== 14) {
    throw new Error(`Expected all 14 Kerala district codes, found ${districtIds.size}.`);
  }

  const locations = indiaText.split(/\r?\n/)
    .map((line) => parseFeature(line.split('\t'), districtIds, stateId))
    .filter(Boolean);
  const ids = new Set(locations.map((location) => location.location_id));
  if (ids.size !== locations.length) throw new Error('GeoNames input contains duplicate location IDs.');
  for (const district of districtIds.values()) {
    if (!ids.has(district.locationId)) {
      throw new Error(`GeoNames input is missing district record ${district.canonicalName}.`);
    }
  }

  locations.sort((left, right) =>
    left.district_name?.localeCompare(right.district_name ?? '') ||
    left.canonical_name.localeCompare(right.canonical_name) ||
    left.location_id.localeCompare(right.location_id),
  );
  const output = {
    generated_at: new Date().toISOString(),
    state: 'Kerala',
    source: 'GeoNames geographical database',
    license: 'Creative Commons Attribution 4.0',
    attribution: 'GeoNames geographical database (https://www.geonames.org/), CC BY 4.0. Data is provided as-is; OpenStreetMap Nominatim is used to resolve locations absent from this gazetteer.',
    district_count: districtIds.size,
    location_count: locations.length,
    locations,
  };

  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(output)}\n`, 'utf8');
  console.log(`Imported ${locations.length} Kerala locations from GeoNames to ${path.relative(repoRoot, outputPath)}.`);
  console.log(`Districts: ${districtIds.size}; with district assignment: ${locations.filter((location) => location.district_id && location.location_type !== 'DISTRICT').length}.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
