import { describe, expect, it } from 'vitest';
import { createMoviePosterDataUri } from './moviePoster.js';

describe('movie poster fallback', () => {
  it('creates a poster image for movies without artwork', () => {
    const poster = createMoviePosterDataUri({
      title: 'Film & <Story>',
      languages: ['Malayalam', 'Tamil'],
    });

    expect(poster).toMatch(/^data:image\/svg\+xml;charset=UTF-8,/);
    expect(decodeURIComponent(poster)).toContain('Film &amp; &lt;Story&gt;');
    expect(decodeURIComponent(poster)).toContain('MULTI LANG');
  });
});
