export const LIMITS = {
  userPerMinute: 5,
  userPerDay: 25,
  userReasonPerDay: 8,
  dayBudget: 188000,
  minuteBudget: 7400,
};

const MIN = 60_000;
const DAY = 86_400_000;

interface Bucket {
  count: number;
  reset: number;
}

const buckets = new Map<string, Bucket>();

function prune() {
  if (buckets.size <= 5000) return;
  const now = Date.now();
  for (const [key, b] of buckets) {
    if (b.reset <= now) buckets.delete(key);
  }
}

function bucket(key: string, windowMs: number): Bucket {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset <= now) {
    b = { count: 0, reset: now + windowMs };
    buckets.set(key, b);
    prune();
  }
  return b;
}

export function hit(key: string, limit: number, windowMs: number): boolean {
  const b = bucket(key, windowMs);
  if (b.count >= limit) return false;
  b.count += 1;
  return true;
}

export type UserCheck = 'ok' | 'minute' | 'day';

export async function checkUser(
  id: string,
): Promise<{ result: UserCheck; reasonAllowed: boolean }> {
  // reasonAllowed determined separately via canUseReasoning; default true
  if (!hit(`user:min:${id}`, LIMITS.userPerMinute, MIN)) {
    return { result: 'minute', reasonAllowed: false };
  }
  if (!hit(`user:day:${id}`, LIMITS.userPerDay, DAY)) {
    return { result: 'day', reasonAllowed: false };
  }
  return { result: 'ok', reasonAllowed: true };
}

export async function canUseReasoning(id: string): Promise<boolean> {
  return hit(`user:reason:${id}`, LIMITS.userReasonPerDay, DAY);
}

// Global per-model budget buckets
export async function reserveTokens(tag: 'fast' | 'reason', est: number): Promise<boolean> {
  const dayKey = `budget:${tag}:day`;
  const minKey = `budget:${tag}:min`;
  const dayB = bucket(dayKey, DAY);
  const minB = bucket(minKey, MIN);
  if (dayB.count + est > LIMITS.dayBudget) return false;
  if (minB.count + est > LIMITS.minuteBudget) return false;
  dayB.count += est;
  minB.count += est;
  return true;
}
