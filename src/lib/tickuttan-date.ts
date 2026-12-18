const IST_TZ = 'Asia/Kolkata';

export function istDateKey(ms: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));
}

export function addDays(key: string, n: number): string {
  const d = new Date(`${key}T12:00:00+05:30`);
  d.setDate(d.getDate() + n);
  return istDateKey(d.getTime());
}

function weekdayOf(key: string): number {
  const d = new Date(`${key}T12:00:00+05:30`);
  return d.getDay();
}

export interface DateRange {
  startKey: string;
  endKey: string;
}

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const monthNames: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

export function parseDateRange(message: string, nowMs: number = Date.now()): DateRange {
  const lower = (message || '').toLowerCase();
  const todayKey = istDateKey(nowMs);
  let startKey = todayKey;
  let endKey = todayKey;

  if (/\bnaale\b/.test(lower)) {
    startKey = addDays(todayKey, 1);
    endKey = addDays(todayKey, 1);
  } else if (/\binnu\b/.test(lower)) {
    startKey = todayKey;
    endKey = todayKey;
  }

  if (/next\s*7\s*days|next\s*week|ee\s*aazhcha|this\s*week/i.test(lower)) {
    startKey = todayKey;
    endKey = addDays(todayKey, 7);
  }

  if (/this\s*weekend|\bweekend\b/i.test(lower)) {
    const todayWd = weekdayOf(todayKey);
    let satOffset = todayWd === 6 ? 0 : (6 - todayWd + 7) % 7;
    if (satOffset === 0 && todayWd !== 6) satOffset = 7;
    const sunOffset = satOffset + 1;
    startKey = addDays(todayKey, satOffset);
    endKey = addDays(todayKey, sunOffset);
    if (startKey < todayKey) startKey = todayKey;
  }

  if (/day\s*after\s*tomorrow/i.test(lower)) {
    startKey = addDays(todayKey, 2);
    endKey = addDays(todayKey, 2);
  }

  if (
    /\btomorrow\b|\btonight\b/i.test(lower) &&
    !/day\s*after/i.test(lower) &&
    !/\bnaale\b/.test(lower)
  ) {
    startKey = addDays(todayKey, 1);
    endKey = addDays(todayKey, 1);
  }

  // weekday names
  for (const [name, wd] of Object.entries(WEEKDAYS)) {
    const reNext = new RegExp(`next\\s+${name}`, 'i');
    const reThis = new RegExp(`this\\s+${name}|\\b${name}\\b`, 'i');
    if (reNext.test(lower)) {
      const todayWd = weekdayOf(todayKey);
      let off = (wd - todayWd + 7) % 7;
      if (off === 0) off = 7;
      off += 7;
      if (off > 7) off = 7;
      startKey = addDays(todayKey, off);
      endKey = startKey;
      break;
    } else if (reThis.test(lower)) {
      const todayWd = weekdayOf(todayKey);
      const off = (wd - todayWd + 7) % 7;
      startKey = addDays(todayKey, off);
      endKey = startKey;
      break;
    }
  }

  // explicit dates
  let m = lower.match(
    /\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)\b/,
  );
  if (m) {
    const day = parseInt(m[1], 10);
    const mon = monthNames[m[2]];
    const year = new Date(nowMs).getFullYear();
    const key = `${year}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (!Number.isNaN(new Date(`${key}T00:00:00+05:30`).getTime())) {
      startKey = key;
      endKey = key;
    }
  }
  m = lower.match(
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)\s+(\d{1,2})\b/,
  );
  if (m) {
    const mon = monthNames[m[1]];
    const day = parseInt(m[2], 10);
    const year = new Date(nowMs).getFullYear();
    const key = `${year}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (!Number.isNaN(new Date(`${key}T00:00:00+05:30`).getTime())) {
      startKey = key;
      endKey = key;
    }
  }
  m = lower.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (m) {
    const day = parseInt(m[1], 10);
    const mon = parseInt(m[2], 10);
    let year = new Date(nowMs).getFullYear();
    if (m[3]) {
      year = parseInt(m[3].length === 2 ? `20${m[3]}` : m[3], 10);
    }
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
      const key = `${year}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (!Number.isNaN(new Date(`${key}T00:00:00+05:30`).getTime())) {
        startKey = key;
        endKey = key;
      }
    }
  }

  const maxKey = addDays(todayKey, 7);
  if (startKey > maxKey) {
    startKey = maxKey;
    endKey = maxKey;
  }
  if (endKey > maxKey) endKey = maxKey;
  if (startKey > endKey) endKey = startKey;
  if (startKey < todayKey) {
    startKey = todayKey;
    if (endKey < todayKey) endKey = todayKey;
  }

  return { startKey, endKey };
}
