import { ZodError } from 'zod';
import logger from '../lib/logger.js';

export function notFoundHandler(req, res) {
  res.status(404).json({ error: 'not_found', message: `No route for ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(error, req, res, next) {
  if (error instanceof ZodError || error?.name === 'ZodError') {
    return res.status(400).json({
      error: 'validation_error',
      message: error.issues[0]?.message || 'Invalid request',
      details: error.issues,
    });
  }

  const status = Number(error.status) || 500;
  if (status >= 500) {
    logger.error('api.error', { path: req.originalUrl, message: error.message, stack: error.stack });
    return res.status(500).json({ error: 'internal_error', message: 'Unexpected server error' });
  }

  return res.status(status).json({
    error: error.code || 'request_error',
    message: error.message,
    details: error.details || undefined,
  });
}

export function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}
