import type { BmsCategoryRaw, NormalizedAvailability } from './types';

/** Availability codes in BookMyShow-Monitor (app/parse.py AVAIL mapping). */
const BMS_AVAIL_MAP: Record<string, { status: 'selling' | 'fast_filling' | 'sold_out'; label: string }> = {
  '0': { status: 'sold_out', label: 'Sold out' },
  '1': { status: 'fast_filling', label: 'Almost full' },
  '2': { status: 'fast_filling', label: 'Filling fast' },
  '3': { status: 'selling', label: 'Available' },
};

export function parsePriceRupees(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const cleaned = String(value).replace(/[^\d.]/g, '');
  if (!cleaned) return null;
  const num = Number.parseFloat(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100) / 100;
}

function mapStatusCode(code: unknown, labelHint?: unknown): { status: 'selling' | 'fast_filling' | 'sold_out'; label: string } {
  const key = String(code ?? '').trim();
  if (BMS_AVAIL_MAP[key]) return BMS_AVAIL_MAP[key];

  const hint = String(labelHint ?? '').trim().toUpperCase();
  if (hint.includes('SOLD')) return { status: 'sold_out', label: 'Sold out' };
  if (hint.includes('ALMOST')) return { status: 'fast_filling', label: 'Almost full' };
  if (hint.includes('FILL')) return { status: 'fast_filling', label: 'Filling fast' };
  if (hint.includes('AVAIL') || hint.includes('OPEN')) return { status: 'selling', label: 'Available' };
  return { status: 'selling', label: 'Available' };
}

/**
 * Parses BookMyShow-Monitor categories[] + available flag without fabricating seat counts.
 * BMS Monitor exposes status tiers ("0".."3"), never remaining seat counts, so availableSeats stays null.
 */
export function parseAvailability(
  categoriesRaw: BmsCategoryRaw[] | undefined,
  availableFlag?: boolean,
): NormalizedAvailability {
  const categories = (Array.isArray(categoriesRaw) ? categoriesRaw : []).map((cat) => {
    const mapped = mapStatusCode(cat.status ?? cat.availStatus, cat.label);
    const priceInr = parsePriceRupees(cat.price ?? cat.curPrice);
    return {
      name: String(cat.name ?? cat.priceDesc ?? 'Standard').trim() || 'Standard',
      priceInr,
      pricePaise: priceInr !== null ? Math.round(priceInr * 100) : null,
      status: mapped.status,
      label: mapped.label,
    };
  });

  if (!categories.length) {
    const soldOut = availableFlag === false;
    return {
      status: soldOut ? 'sold_out' : 'selling',
      label: soldOut ? 'Sold out' : 'Available',
      available: !soldOut,
      availableSeats: null,
      categories: [],
    };
  }

  const anyAvailable = categories.some((c) => c.status !== 'sold_out');
  const anySelling = categories.some((c) => c.status === 'selling');
  const anyAlmostFull = categories.some((c) => c.status === 'fast_filling' && c.label === 'Almost full');

  const status: NormalizedAvailability['status'] = !anyAvailable
    ? 'sold_out'
    : anySelling
      ? 'selling'
      : 'fast_filling';

  const label = !anyAvailable
    ? 'Sold out'
    : anySelling
      ? 'Available'
      : anyAlmostFull
        ? 'Almost full'
        : 'Filling fast';

  return {
    status,
    label,
    available: anyAvailable,
    availableSeats: null,
    categories,
  };
}
