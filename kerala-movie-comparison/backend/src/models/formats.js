/**
 * Lookup table mapping District's raw format strings (`scrnFmt`) to
 * ShowScout's 12 canonical format slugs.
 *
 * Unknown/unmapped format labels are never dropped: they keep `formatRaw`
 * and `formatSlug: null`, and are recorded in the run report's
 * `unmappedFormats` list.
 */

export const SHOWSCOUT_FORMATS = [
  { slug: 'imax', name: 'IMAX with Laser', kind: 'picture' },
  { slug: 'dolby-vision', name: 'Dolby Vision', kind: 'picture' },
  { slug: 'epiq', name: 'EPIQ', kind: 'picture' },
  { slug: '4dx', name: '4DX', kind: 'picture' },
  { slug: '4k-rgb-laser', name: '4K RGB Laser', kind: 'picture' },
  { slug: '3d', name: 'Laser 3D', kind: 'picture' },
  { slug: '2k-digital', name: '2K Digital', kind: 'picture' },
  { slug: 'dolby-atmos', name: 'Dolby Atmos', kind: 'sound' },
  { slug: 'dts-x', name: 'DTS:X', kind: 'sound' },
  { slug: 'auro-11-1', name: 'Auro 11.1', kind: 'sound' },
  { slug: 'dolby-7-1', name: 'Dolby 7.1', kind: 'sound' },
  { slug: 'dolby-5-1', name: 'Dolby 5.1', kind: 'sound' },
];

const FORMAT_NAME_BY_SLUG = new Map(SHOWSCOUT_FORMATS.map((f) => [f.slug, f.name]));

const FORMAT_LOOKUP = new Map([
  ['2d', '2k-digital'],
  ['2k', '2k-digital'],
  ['2k 2d', '2k-digital'],
  ['2k digital', '2k-digital'],
  ['digital 2d', '2k-digital'],
  ['3d', '3d'],
  ['2k 3d', '3d'],
  ['4k 3d', '3d'],
  ['laser 3d', '3d'],
  ['reald 3d', '3d'],
  ['4k', '4k-rgb-laser'],
  ['4k 2d', '4k-rgb-laser'],
  ['4k laser', '4k-rgb-laser'],
  ['4k rgb laser', '4k-rgb-laser'],
  ['rgb laser', '4k-rgb-laser'],
  ['laser', '4k-rgb-laser'],
  ['4dx', '4dx'],
  ['4dx 2d', '4dx'],
  ['4dx 3d', '4dx'],
  ['4dx-3d', '4dx'],
  ['imax', 'imax'],
  ['imax 2d', 'imax'],
  ['imax-2d', 'imax'],
  ['imax 3d', 'imax'],
  ['imax-3d', 'imax'],
  ['imax with laser', 'imax'],
  ['imax laser', 'imax'],
  ['epiq', 'epiq'],
  ['dolby vision', 'dolby-vision'],
  ['dolby cinema', 'dolby-vision'],
  ['dolby atmos', 'dolby-atmos'],
  ['atmos', 'dolby-atmos'],
  ['dts x', 'dts-x'],
  ['dts:x', 'dts-x'],
  ['dtsx', 'dts-x'],
  ['auro 11.1', 'auro-11-1'],
  ['auro-11.1', 'auro-11-1'],
  ['dolby 7.1', 'dolby-7-1'],
  ['dolby surround 7.1', 'dolby-7-1'],
  ['dolby 5.1', 'dolby-5-1'],
  ['dolby digital', 'dolby-5-1'],
]);

function normalizeLookupKey(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ');
}

/**
 * Maps a raw format label from District to ShowScout's 12 format slugs.
 * Never drops an unknown label.
 */
export function resolveFormatSlug(rawFormat) {
  if (rawFormat === null || rawFormat === undefined) {
    return { formatRaw: null, formatSlug: null, formatName: null, mapped: true };
  }
  const cleaned = String(rawFormat).trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return { formatRaw: null, formatSlug: null, formatName: null, mapped: true };
  }

  const key = normalizeLookupKey(cleaned);
  const direct = FORMAT_LOOKUP.get(key) ?? FORMAT_LOOKUP.get(cleaned.toLowerCase());
  if (direct) {
    return {
      formatRaw: cleaned,
      formatSlug: direct,
      formatName: FORMAT_NAME_BY_SLUG.get(direct) ?? cleaned,
      mapped: true,
    };
  }

  return {
    formatRaw: cleaned,
    formatSlug: null,
    formatName: cleaned,
    mapped: false,
  };
}
