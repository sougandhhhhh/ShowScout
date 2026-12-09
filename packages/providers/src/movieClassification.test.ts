import { describe, expect, it } from 'vitest';
import { isMovieCatalogEntry } from './movieClassification';

describe('movie catalog classification', () => {
  it('filters explicit event listings and clear event titles', () => {
    expect(isMovieCatalogEntry({
      title: 'Chandigarh Comedy Festival 2026',
      detailUrl: 'https://in.bookmyshow.com/events/chandigarh-comedy-festival/ET00315803',
    })).toBe(false);
    expect(isMovieCatalogEntry({ title: 'Fred again.. India Tour 2026' })).toBe(false);
    expect(isMovieCatalogEntry({ title: 'The Hunger Games: Sunrise on the Reaping' })).toBe(true);
  });
});
