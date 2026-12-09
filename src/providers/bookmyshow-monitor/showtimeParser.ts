import { parsePriceRupees } from './availabilityParser';

const FORMAT_PATTERNS: Array<[RegExp, string]> = [
  [/\bimax\s*3d\b/i, 'IMAX 3D'],
  [/\bimax\b/i, 'IMAX'],
  [/\bdolby\s*vision\b/i, 'Dolby Vision'],
  [/\bepiq\b/i, 'EPIQ'],
  [/\b4dx\b/i, '4DX'],
  [/\b(4k|rgb\s*laser|laser)\b/i, '4K RGB Laser'],
  [/\b3d\b/i, '3D'],
  [/\b(dolby\s*)?atmos\b/i, 'Dolby Atmos'],
  [/\bdts[:\s-]*x\b/i, 'DTS:X'],
  [/\bauro\b/i, 'Auro 11.1'],
  [/\b2d\b/i, '2D'],
];

/** Converts YYYYMMDD or YYYY-MM-DD to YYYY-MM-DD. Returns null if unparseable. */
export function normalizeShowDate(dateRaw: string | undefined): string | null {
  const clean = String(dateRaw ?? '').trim();
  if (!clean) return null;
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(clean);
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(clean);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  return null;
}

/** Converts "07:30 PM", "19:30", or time_code "1930" -> { time24: "19:30", displayTime: "7:30 PM" }. */
export function normalizeShowTime(
  timeRaw: string | undefined,
  timeCodeRaw?: string | undefined,
): { time24: string; displayTime: string } | null {
  const raw = String(timeRaw ?? '').trim();
  const twelve = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(raw);
  if (twelve) {
    let hour = Number.parseInt(twelve[1], 10);
    const min = Number.parseInt(twelve[2], 10);
    const mer = twelve[3].toUpperCase();
    if (hour >= 1 && hour <= 12 && min >= 0 && min <= 59) {
      if (mer === 'PM' && hour !== 12) hour += 12;
      if (mer === 'AM' && hour === 12) hour = 0;
      const time24 = `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
      return { time24, displayTime: `${Number(twelve[1])}:${String(min).padStart(2, '0')} ${mer}` };
    }
  }

  const twentyFour = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(raw);
  if (twentyFour) {
    const hour = Number.parseInt(twentyFour[1], 10);
    const min = Number.parseInt(twentyFour[2], 10);
    if (hour >= 0 && hour <= 23 && min >= 0 && min <= 59) {
      const mer = hour >= 12 ? 'PM' : 'AM';
      const h12 = hour % 12 || 12;
      return {
        time24: `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
        displayTime: `${h12}:${String(min).padStart(2, '0')} ${mer}`,
      };
    }
  }

  const code = /^(\d{2})(\d{2})$/.exec(String(timeCodeRaw ?? '').trim());
  if (code) {
    const hour = Number.parseInt(code[1], 10);
    const min = Number.parseInt(code[2], 10);
    if (hour >= 0 && hour <= 23 && min >= 0 && min <= 59) {
      const mer = hour >= 12 ? 'PM' : 'AM';
      const h12 = hour % 12 || 12;
      return {
        time24: `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
        displayTime: `${h12}:${String(min).padStart(2, '0')} ${mer}`,
      };
    }
  }

  return null;
}

/** Builds IST ISO-8601 timestamp from YYYY-MM-DD and HH:MM. */
export function buildIstStartsAt(showDate: string, time24: string): { startsAt: string; ms: number } | null {
  const iso = `${showDate}T${time24}:00+05:30`;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return { startsAt: iso, ms };
}

/** Normalizes screen attribute string into canonical ShowScout format + raw format. */
export function normalizeFormatLabel(rawAttr: string | undefined): { format: string; formatRaw: string } {
  const raw = String(rawAttr ?? '').trim();
  if (!raw) return { format: '2D', formatRaw: '2D' };
  for (const [pattern, label] of FORMAT_PATTERNS) {
    if (pattern.test(raw)) {
      return { format: label, formatRaw: raw };
    }
  }
  return { format: raw, formatRaw: raw };
}

/** Picks lowest non-negative ticket price across BMS categories or explicit price field. */
export function extractLowestPriceInr(
  categories: Array<{ priceInr: number | null }>,
  explicitPrice?: unknown,
): number | null {
  const prices = categories.map((c) => c.priceInr).filter((p): p is number => p !== null && p > 0);
  const explicit = parsePriceRupees(explicitPrice);
  if (explicit !== null && explicit > 0) prices.push(explicit);
  if (!prices.length) return null;
  return Math.min(...prices);
}

export function isExpiredShowtime(startsAtIso: string, nowMs = Date.now(), graceMs = 30 * 60_000): boolean {
  const startMs = Date.parse(startsAtIso);
  if (!Number.isFinite(startMs)) return true;
  return startMs + graceMs < nowMs;
}
