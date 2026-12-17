import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

export const LIMITS = {
  userPerMinute: 5,
  userPerDay: 25,
  userReasonPerDay: 8,
  dayBudget: 188000,
  minuteBudget: 7400,
};

function env(name: string): string {
  const v = (import.meta.env as Record<string, unknown>)?.[name] ?? process.env[name];
  return typeof v === 'string' ? v.trim() : '';
}

const redisUrl = env('UPSTASH_REDIS_REST_URL');
const redisToken = env('UPSTASH_REDIS_REST_TOKEN');

export const redis: Redis | null =
  redisUrl && redisToken ? new Redis({ url: redisUrl, token: redisToken }) : null;

const minuteLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(LIMITS.userPerMinute, '1 m'),
      prefix: 'tk:user:min',
    })
  : null;
const dayLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.fixedWindow(LIMITS.userPerDay, '1 d'),
      prefix: 'tk:user:day',
    })
  : null;
const reasonLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.fixedWindow(LIMITS.userReasonPerDay, '1 d'),
      prefix: 'tk:user:reason',
    })
  : null;

export type LimitResult = 'ok' | 'minute' | 'day';

export async function checkUserLimits(
  ip: string,
  isComplex: boolean,
): Promise<{ result: LimitResult; reasonAllowed: boolean }> {
  if (!redis) return { result: 'ok', reasonAllowed: true };
  if (minuteLimiter) {
    const r = await minuteLimiter.limit(ip);
    if (!r.success) return { result: 'minute', reasonAllowed: false };
  }
  if (dayLimiter) {
    const r = await dayLimiter.limit(ip);
    if (!r.success) return { result: 'day', reasonAllowed: false };
  }
  let reasonAllowed = true;
  if (isComplex && reasonLimiter) {
    const r = await reasonLimiter.limit(ip);
    if (!r.success) reasonAllowed = false;
  }
  return { result: 'ok', reasonAllowed };
}

export async function reserveTokens(tag: 'fast' | 'reason', estimate: number): Promise<boolean> {
  if (!redis) return true;
  const now = Date.now();
  const dateKey = new Date(now).toISOString().slice(0, 10);
  const dayKey = `tk:budget:${tag}:day:${dateKey}`;
  const minKey = `tk:budget:${tag}:min:${Math.floor(now / 60000)}`;
  const dayVal = await redis.incrby(dayKey, estimate);
  const minVal = await redis.incrby(minKey, estimate);
  if (dayVal === estimate) await redis.expire(dayKey, 90000);
  if (minVal === estimate) await redis.expire(minKey, 120);
  if (dayVal > LIMITS.dayBudget || minVal > LIMITS.minuteBudget) {
    await redis.decrby(dayKey, estimate);
    await redis.decrby(minKey, estimate);
    return false;
  }
  return true;
}
