import { z } from 'zod';
import { keralaToday } from '../crawlers/demoFeed.js';

export const filterSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(25),
    search: z.string().trim().max(200).optional(),
    sort: z.string().trim().max(40).optional(),
    order: z.enum(['asc', 'desc']).optional(),
    district: z.string().trim().max(120).optional(),
    city: z.string().trim().max(120).optional(),
    platform: z.enum(['bms', 'district']).optional(),
    matchingStatus: z.enum(['matched', 'bms_only', 'district_only', 'pending_review', 'all']).optional(),
    status: z.enum(['both', 'bms_only', 'district_only', 'all']).optional(),
    language: z.string().trim().max(80).optional(),
    date: z.string().trim().max(20).optional(),
    movie: z.string().trim().max(200).optional(),
    theatre: z.string().trim().max(200).optional(),
    format: z.string().trim().max(60).optional(),
  })
  .passthrough();

export function parseFilters(query = {}) {
  const parsed = filterSchema.safeParse(query);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const error = new Error(`Invalid filter "${issue.path.join('.')}": ${issue.message}`);
    error.status = 400;
    error.code = 'validation_error';
    error.details = parsed.error.issues;
    throw error;
  }
  return parsed.data;
}

export function paginationMeta(total, page, pageSize) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return {
    page,
    pageSize,
    total,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1,
  };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Date scope: `all`, `today`, an explicit `YYYY-MM-DD`, or `upcoming` (default).
 */
export function dateClause(filters, column) {
  const date = filters.date || 'upcoming';
  if (date === 'all') return { sql: '', params: [] };
  if (date === 'today') return { sql: ` AND ${column} = ?`, params: [keralaToday()] };
  if (ISO_DATE.test(date)) return { sql: ` AND ${column} = ?`, params: [date] };
  return { sql: ` AND ${column} >= ?`, params: [keralaToday()] };
}

/**
 * Shared district / city / language / free-text filters.
 * Column names are injected from code (never from user input); values bind.
 */
export function geoClause(filters, { city = 'c.name', district = 'd.name', language = 'm.language', searchColumns = [] } = {}) {
  const clauses = [];
  const params = [];
  if (filters.district) {
    clauses.push(`${district} = ? COLLATE NOCASE`);
    params.push(filters.district);
  }
  if (filters.city) {
    clauses.push(`${city} = ? COLLATE NOCASE`);
    params.push(filters.city);
  }
  if (filters.language && language) {
    clauses.push(`${language} = ? COLLATE NOCASE`);
    params.push(filters.language);
  }
  if (filters.search && searchColumns.length) {
    clauses.push(`(${searchColumns.map((column) => `${column} LIKE ? COLLATE NOCASE`).join(' OR ')})`);
    for (let index = 0; index < searchColumns.length; index += 1) params.push(`%${filters.search}%`);
  }
  return { sql: clauses.length ? ` AND ${clauses.join(' AND ')}` : '', params };
}

/** Whitelisted ORDER BY so a query parameter can never inject SQL. */
export function orderClause(sortMap, filters, defaultSort) {
  const key = filters.sort && sortMap[filters.sort] ? filters.sort : defaultSort;
  const expression = sortMap[key];
  const direction = (filters.order || 'asc').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
  return `ORDER BY ${expression} ${direction}, ${sortMap.__tiebreak || '1'} ASC`;
}

export function toBool(value) {
  return value === 1 || value === true;
}
