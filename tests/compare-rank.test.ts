import assert from 'node:assert/strict';
import test from 'node:test';
import { rankTheatres, type CompareTheatreInput } from '../src/lib/compare-rank.ts';

const SAMPLE: CompareTheatreInput[] = [
  {
    name: 'Ladder Cinemas Ottapalam / 7.1',
    showtimes: ['09:15 PM'],
    lowestPrice: 180,
    appPrices: [{ app: 'BookMyShow', price: 180 }],
    formats: '3D · 4K',
    languages: ['English'],
  },
  {
    name: 'Kairali Sree Theatre Chittur',
    showtimes: ['09:00 PM'],
    lowestPrice: 155,
    appPrices: [{ app: 'BookMyShow', price: 155 }],
    formats: '3D',
    languages: ['English'],
  },
  {
    name: 'Magic Frames Cinemas',
    showtimes: ['07:00 PM', '10:00 PM'],
    lowestPrice: 170,
    appPrices: [{ app: 'BookMyShow', price: 170 }],
    formats: '3D · Dolby Atmos',
    languages: ['English'],
  },
];

test('ranks sample theatres across every category and overall (Magic Frames 1st)', () => {
  const ranked = rankTheatres(SAMPLE);
  const byName = new Map(ranked.map((r) => [r.theatre.name, r]));

  const ladder = byName.get('Ladder Cinemas Ottapalam / 7.1')!;
  const kairali = byName.get('Kairali Sree Theatre Chittur')!;
  const magic = byName.get('Magic Frames Cinemas')!;

  // Distance unavailable -> skipped and weight redistributed
  assert.equal(ladder.categories.distance.score, null);
  assert.equal(kairali.categories.distance.score, null);
  assert.equal(magic.categories.distance.score, null);

  // Showtimes: Magic has 2 shows + 07:00 PM (10) -> 10.0; Ladder/Kairali 1 show + 9PM band (7) -> 5.8
  assert.equal(magic.categories.showtimes.score, 10);
  assert.equal(magic.categories.showtimes.rank, 1);
  assert.equal(ladder.categories.showtimes.score, 5.8);
  assert.equal(kairali.categories.showtimes.score, 5.8);

  // Lowest price: Kairali ₹155 (10.0) > Magic ₹170 (9.1) > Ladder ₹180 (8.6)
  assert.equal(kairali.categories.lowestPrice.score, 10);
  assert.equal(kairali.categories.lowestPrice.rank, 1);
  assert.equal(magic.categories.lowestPrice.score, 9.1);
  assert.equal(ladder.categories.lowestPrice.score, 8.6);

  // Formats: Magic (Atmos 10, 2K 6, 3D 10 -> 8.4) > Ladder (7.1 8, 4K 8, 3D 10 -> 8.4) > Kairali (unknown 4, 2K 6, 3D 10 -> 6.0)
  assert.equal(magic.categories.formats.score, 8.4);
  assert.equal(ladder.categories.formats.score, 8.4);
  assert.equal(kairali.categories.formats.score, 6);

  // Languages: all tie at 10
  assert.equal(magic.categories.languages.score, 10);
  assert.equal(kairali.categories.languages.score, 10);
  assert.equal(ladder.categories.languages.score, 10);

  // Overall winner is Magic Frames Cinemas
  assert.equal(magic.overallRank, 1);
  assert.equal(kairali.overallRank, 2);
  assert.equal(ladder.overallRank, 3);
});

test('distance category activates and redistributes cleanly when distanceKm is provided', () => {
  const withDist = SAMPLE.map((t, i) => ({ ...t, distanceKm: [2, 10, 4][i] }));
  const ranked = rankTheatres(withDist);
  assert.equal(ranked[0].categories.distance.score, 10);
  assert.equal(ranked[0].categories.distance.rank, 1);
  assert.equal(ranked[2].categories.distance.score, 5);
  assert.equal(ranked[1].categories.distance.score, 2);
});

test('app price bonus and penalty clamp properly to 0-10', () => {
  const ranked = rankTheatres([
    {
      name: 'A',
      showtimes: ['07:00 PM'],
      lowestPrice: 100,
      appPrices: [
        { app: 'BookMyShow', price: 100 },
        { app: 'District', price: 100 },
        { app: 'Paytm', price: 100 },
      ],
      formats: '2D',
      languages: ['Malayalam'],
    },
    {
      name: 'B',
      showtimes: ['07:00 PM'],
      lowestPrice: 100,
      appPrices: [{ app: 'BookMyShow', price: 150 }],
      formats: '2D',
      languages: ['Malayalam'],
    },
  ]);
  assert.equal(ranked[0].categories.appPrices.score, 10); // clamped max
  assert.ok(ranked[1].categories.appPrices.score! < 6); // 10*(100/150) - 1 = 5.7
});
