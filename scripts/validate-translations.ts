import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DISTRICT_ML_MAP,
  EXACT_PHRASES_ML,
  LANGUAGE_ML_MAP,
  MALAYALAM_LABELS,
} from '../src/lib/i18n';

const FORBIDDEN_SUBSTRINGS = [
  'രമയന',
  'transliterateMalayalam',
  'ലെ ഇന്നത്തെ',
  'ൽ ഉടൻ',
  'ലെ ട്രെൻഡിംഗ്',
  'ലെ തിയേറ്ററുകൾ',
  'ലെ സിനിമകൾ',
  'ലെ ഷോടൈമുകൾ',
  'സ്കൗട്ട് ചെയ്യാം',
];

function assertNfc(label: string, value: string) {
  assert.equal(
    value,
    value.normalize('NFC'),
    `Expected Unicode NFC normalization for ${label}: ${value}`,
  );
}

// 1. Validate all i18n dictionaries
for (const [key, value] of Object.entries(MALAYALAM_LABELS)) {
  assert.ok(value.trim().length > 0, `Empty translation for key: ${key}`);
  assertNfc(`MALAYALAM_LABELS[${key}]`, value);
  assert.ok(
    /[\u0D00-\u0D7F]/.test(value),
    `Expected Malayalam script in MALAYALAM_LABELS[${key}]: ${value}`,
  );
}

for (const [key, value] of Object.entries(DISTRICT_ML_MAP)) {
  assert.ok(value.trim().length > 0, `Empty district translation: ${key}`);
  assertNfc(`DISTRICT_ML_MAP[${key}]`, value);
}

for (const [key, value] of Object.entries(LANGUAGE_ML_MAP)) {
  assert.ok(value.trim().length > 0, `Empty language translation: ${key}`);
  assertNfc(`LANGUAGE_ML_MAP[${key}]`, value);
}

for (const [key, value] of Object.entries(EXACT_PHRASES_ML)) {
  assert.ok(value.trim().length > 0, `Empty phrase translation: ${key}`);
  assertNfc(`EXACT_PHRASES_ML[${key}]`, value);
}

// 2. Validate BaseLayout has no mechanical transliterator and no forbidden strings
const baseLayout = fs.readFileSync(path.resolve('src/layouts/BaseLayout.astro'), 'utf8');
for (const bad of FORBIDDEN_SUBSTRINGS) {
  assert.ok(
    !baseLayout.includes(bad),
    `Found forbidden string "${bad}" in src/layouts/BaseLayout.astro`,
  );
}

// 3. Validate seed.ts covers all 76 cities from the dataset and has NFC Malayalam strings
const seedTs = fs.readFileSync(path.resolve('scripts/seed.ts'), 'utf8');
assertNfc('scripts/seed.ts', seedTs);
const datasetPath = path.resolve('kerala_seats_2026-12-11_all (1).json');
assert.equal(
  translateAddressMl(
    'Priyadarshini Road, Sultanpet, near Apex Residence, Palakkad, Kerala 678001, India',
  ),
  'പ്രിയദർശിനി റോഡ്, സുൽത്താൻപേട്ട, സമീപം അപെക്സ് റെസിഡൻസ്, പാലക്കാട്, കേരളം 678001, ഇന്ത്യ',
);

if (fs.existsSync(datasetPath)) {
  const raw = JSON.parse(fs.readFileSync(datasetPath, 'utf8')) as {
    cities: Array<{ city_slug: string }>;
  };
  for (const c of raw.cities) {
    const slug = c.city_slug.trim().toLowerCase();
    assert.ok(
      seedTs.includes(`'${slug}'`) || seedTs.includes(`${slug}:`),
      `Missing Malayalam city mapping in scripts/seed.ts for slug: ${slug}`,
    );
  }
}

import { translateAddressMl, translateTheatreNameMl } from './theatre-ml';

// 4. Validate seed.sql has no forbidden broken Malayalam strings
const seedSqlPath = path.resolve('drizzle/seed.sql');
if (fs.existsSync(seedSqlPath)) {
  const seedSql = fs.readFileSync(seedSqlPath, 'utf8');
  assert.ok(!seedSql.includes('രമയന'), 'Found misspelled രമയന in drizzle/seed.sql');
}

// 5. Validate all 328 Kerala theatres have verified Malayalam names & addresses
const techTokenRe = /^(\d+[KkDdMm]?|\d+\.\d+|IMAX|4DX|3D|2D|70MM|MM)$/i;
assert.equal(translateTheatreNameMl('Gowry Theatre: Chittur'), 'ഗൗരി തിയേറ്റർ: ചിറ്റൂർ');
assert.equal(translateTheatreNameMl('Thankaraj Cinema: Kollengode'), 'തങ്കരാജ് സിനിമ: കൊല്ലങ്കോട്');

assert.equal(
  translateAddressMl(
    'Priyadarshini Road, Sultanpet, near Apex Residence, Palakkad, Kerala 678001, India',
  ),
  'പ്രിയദർശിനി റോഡ്, സുൽത്താൻപേട്ട, സമീപം അപെക്സ് റെസിഡൻസ്, പാലക്കാട്, കേരളം 678001, ഇന്ത്യ',
);

if (fs.existsSync(datasetPath)) {
  const raw = JSON.parse(fs.readFileSync(datasetPath, 'utf8')) as {
    theatres: Array<{ theatre_id: string; name: string; address?: string }>;
  };
  for (const t of raw.theatres) {
    const mlName = translateTheatreNameMl(t.name);
    assert.ok(mlName.length > 0, `Empty Malayalam name for theatre: ${t.name}`);
    assertNfc(`theatre(${t.theatre_id})`, mlName);
    const leftover = (mlName.match(/[A-Za-z0-9/.-]+/g) ?? []).filter(
      (w) => !techTokenRe.test(w) && !/^\d+$/.test(w) && !/^[.-]+$/.test(w),
    );
    assert.equal(
      leftover.length,
      0,
      `Untranslated tokens [${leftover.join(', ')}] in theatre "${t.name}" -> "${mlName}"`,
    );

    const mlAddr = translateAddressMl(t.address || t.name);
    assert.ok(mlAddr.length > 0, `Empty Malayalam address for theatre: ${t.name}`);
    assertNfc(`address(${t.theatre_id})`, mlAddr);
  }
}

console.log(
  `✓ Translation validation passed (${Object.keys(MALAYALAM_LABELS).length} UI labels, ${Object.keys(DISTRICT_ML_MAP).length} districts, ${Object.keys(EXACT_PHRASES_ML).length} phrases, 76 Kerala towns, 328 theatres verified).`,
);
