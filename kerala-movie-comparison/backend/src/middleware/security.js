import config from '../config/index.js';
import logger from '../lib/logger.js';

const LOOPBACK = new Set(['::1', '127.0.0.1', '::ffff:127.0.0.1']);

function isLoopback(req) {
  const address = req.socket?.remoteAddress || req.ip || '';
  return LOOPBACK.has(address) || address.startsWith('127.') || address === 'localhost';
}

/**
 * Protects administrative endpoints (collection controls, settings writes,
 * alias confirmation).
 *
 * - ADMIN_API_KEY set: require `x-admin-key` or `Authorization: Bearer`.
 * - No key: allow loopback only (local development), never in production.
 */
export function requireAdmin(req, res, next) {
  const configured = config.security.adminKey;
  if (configured) {
    const header = req.get('x-admin-key') || '';
    const bearer = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (timingSafeEqual(header, configured) || timingSafeEqual(bearer, configured)) return next();
    logger.warn('security.admin.denied', { path: req.originalUrl, ip: req.ip });
    return res.status(401).json({ error: 'unauthorized', message: 'A valid admin key is required for this endpoint.' });
  }

  if (config.security.allowLocalAdmin && config.env !== 'production' && isLoopback(req)) return next();

  logger.warn('security.admin.denied', { path: req.originalUrl, ip: req.ip, reason: 'no_key_configured' });
  return res
    .status(401)
    .json({ error: 'unauthorized', message: 'Administrative endpoints require ADMIN_API_KEY to be configured.' });
}

function timingSafeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let mismatch = 0;
  for (let index = 0; index < a.length; index += 1) mismatch |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return mismatch === 0;
}

const buckets = new Map();

/** Small in-memory rate limiter (per client address). */
export function rateLimit({ windowMs = config.security.rateLimitWindowMs, max = config.security.rateLimitMax } = {}) {
  return (req, res, next) => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt < now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    bucket.count += 1;
    if (bucket.count > max) {
      res.set('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
      return res.status(429).json({ error: 'rate_limited', message: 'Too many requests. Slow down.' });
    }
    return next();
  };
}

export function requestLogger(req, res, next) {
  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    logger.debug('api.request', {
      method: req.method,
      path: req.originalUrl,
      status: res.statusCode,
      durationMs: Math.round(durationMs),
    });
  });
  next();
}
