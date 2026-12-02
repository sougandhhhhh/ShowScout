import fs from 'node:fs/promises';
import path from 'node:path';
import { loadKeralaConfig } from '../config/index.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function keralaToday(now = new Date()) {
  // Asia/Kolkata is UTC+5:30 with no DST.
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

export function resolveDateToken(value, today = keralaToday()) {
  if (value === null || value === undefined) return null;
  const token = String(value).trim().toUpperCase();
  if (ISO_DATE.test(token)) return token;
  const match = /^TODAY(?:\s*\+\s*(\d+))?$/.exec(token);
  if (match) {
    const offset = Number(match[1] || 0);
    const date = new Date(`${today}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  }
  return null;
}

/**
 * Expands fixture rows that carry a `dates: ["TODAY", "TODAY+1"]` array into
 * one row per date, so demo showtimes always land on the current calendar.
 */
export function expandFixtureRows(rows, today = keralaToday()) {
  const expanded = [];
  for (const row of rows) {
    const dates = Array.isArray(row.dates) && row.dates.length ? row.dates : [row.date];
    const base = { ...row };
    delete base.dates;
    for (const dateToken of dates) {
      const date = resolveDateToken(dateToken, today);
      if (!date) continue;
      expanded.push({ ...base, date });
    }
  }
  return expanded;
}

export function assertKeralaDistrict(district) {
  const kerala = loadKeralaConfig();
  return kerala.districts.some((entry) => entry.name.toLowerCase() === String(district).toLowerCase());
}

/**
 * Reads an authorized local export/fixture from disk.
 * Used by the DEMO connectors only; production connectors use json/html/browser.
 */
export async function loadDemoFeed({ file, platform, today = keralaToday() }) {
  const absolute = path.resolve(file);
  let text;
  try {
    text = await fs.readFile(absolute, 'utf8');
  } catch (error) {
    throw new Error(`Demo fixture not found at ${absolute}: ${error.message}`);
  }
  const payload = JSON.parse(text);
  const rows = Array.isArray(payload) ? payload : payload.items || [];
  return {
    platform,
    source: payload.source || 'demo-fixture',
    collectedAt: payload.collectedAt === 'NOW' ? new Date().toISOString() : payload.collectedAt || new Date().toISOString(),
    items: expandFixtureRows(rows, today),
    isDemo: true,
  };
}
