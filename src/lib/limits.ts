/**
 * Tickuttan anti-misuse & hidden safety-cap constants.
 * Set SAFETY_CAP_PER_MIN to 0 to disable the hidden per-IP safety cap.
 */
export const SAFETY_CAP_PER_MIN = 30;
export const STRIKE_THRESHOLD = 3;

const MIN_MS = 60_000;
const MAX_ENTRIES = 5_000;

interface WindowBucket {
  count: number;
  reset: number;
}

const safetyBuckets = new Map<string, WindowBucket>();
const strikeCounts = new Map<string, number>();

function pruneSafetyBuckets(now: number) {
  if (safetyBuckets.size <= MAX_ENTRIES) return;
  for (const [key, b] of safetyBuckets) {
    if (b.reset <= now) safetyBuckets.delete(key);
  }
}

/**
 * Layer E: Hidden per-IP safety cap (invisible to normal users).
 * Returns false only when the IP exceeds SAFETY_CAP_PER_MIN messages in 60 seconds.
 */
export function checkSafetyCap(id: string): boolean {
  if (SAFETY_CAP_PER_MIN <= 0) return true;
  const now = Date.now();
  let b = safetyBuckets.get(id);
  if (!b || b.reset <= now) {
    b = { count: 0, reset: now + MIN_MS };
    safetyBuckets.set(id, b);
    pruneSafetyBuckets(now);
  }
  if (b.count >= SAFETY_CAP_PER_MIN) return false;
  b.count += 1;
  return true;
}

/**
 * Layer D: Consecutive off-topic/probing strike counter (in-memory per IP, no persistence).
 */
export function recordStrike(id: string): number {
  if (strikeCounts.size > MAX_ENTRIES) {
    strikeCounts.clear();
  }
  const next = (strikeCounts.get(id) ?? 0) + 1;
  strikeCounts.set(id, next);
  return next;
}

export function isStrikeBlocked(id: string): boolean {
  return (strikeCounts.get(id) ?? 0) >= STRIKE_THRESHOLD;
}

export function resetStrikes(id: string): void {
  strikeCounts.delete(id);
}
