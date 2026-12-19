import type { APIRoute } from 'astro';

export const prerender = false;

const RATE_LIMIT_MAX = 3;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const MAX_BUCKETS = 5_000;

interface RateBucket {
  count: number;
  reset: number;
}

const reportBuckets = new Map<string, RateBucket>();

function env(name: string): string {
  const v = (import.meta.env as Record<string, unknown>)?.[name] ?? process.env[name];
  return typeof v === 'string' ? v.trim() : '';
}

function getClientIp(request: Request, clientAddress?: string): string {
  if (clientAddress?.trim()) return clientAddress.trim();
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0].trim();
    if (first) return first;
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  return realIp || 'unknown';
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  if (reportBuckets.size > MAX_BUCKETS) {
    for (const [key, b] of reportBuckets) {
      if (b.reset <= now) reportBuckets.delete(key);
    }
  }
  let bucket = reportBuckets.get(ip);
  if (!bucket || bucket.reset <= now) {
    bucket = { count: 0, reset: now + RATE_LIMIT_WINDOW_MS };
    reportBuckets.set(ip, bucket);
  }
  if (bucket.count >= RATE_LIMIT_MAX) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((bucket.reset - now) / 1000)) };
  }
  bucket.count += 1;
  return { allowed: true };
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function json(payload: Record<string, unknown>, status = 200, extraHeaders?: Record<string, string>) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

const ALLOWED_TYPES = new Set([
  'Bug Report',
  'Wrong showtime or price',
  'Wrong movie or theatre details',
  'Suggestion',
]);

function reportHeading(type: string): string {
  if (type === 'Suggestion') return '💡 <b>New Suggestion</b>';
  if (type === 'Wrong showtime or price') return '🎟️ <b>Wrong Showtime / Price</b>';
  if (type === 'Wrong movie or theatre details') return '🎬 <b>Wrong Movie / Theatre Details</b>';
  return '🐞 <b>New Bug Report</b>';
}

export const POST: APIRoute = async ({ request, clientAddress }) => {
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return json({ ok: false, error: 'Invalid request body.' }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: 'Invalid JSON payload.' }, 400);
  }

  // Honeypot: silently succeed without sending anything
  const website = typeof body.website === 'string' ? body.website.trim() : '';
  if (website.length > 0) {
    return json({ ok: true }, 200);
  }

  const rawType = typeof body.type === 'string' ? body.type.trim() : '';
  const type = ALLOWED_TYPES.has(rawType) ? rawType : '';
  const whichPage = typeof body.whichPage === 'string' ? body.whichPage.trim() : '';
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const description =
    typeof body.description === 'string'
      ? body.description.trim()
      : typeof body.message === 'string'
        ? body.message.trim()
        : '';
  const email =
    typeof body.email === 'string'
      ? body.email.trim()
      : typeof body.contact === 'string'
        ? body.contact.trim()
        : '';
  const page = typeof body.page === 'string' ? body.page.trim() : '';

  const isStructuredForm = Boolean(rawType || whichPage || title);

  if (isStructuredForm) {
    if (!type) {
      return json({ ok: false, error: 'Please select a report type.' }, 400);
    }
    if (!whichPage || whichPage.length > 160) {
      return json({ ok: false, error: 'Please enter the affected page (up to 160 characters).' }, 400);
    }
    if (!title || title.length > 120) {
      return json({ ok: false, error: 'Please enter a subject (up to 120 characters).' }, 400);
    }
  }

  if (description.length < 10 || description.length > 1500) {
    return json({ ok: false, error: 'Please describe the issue in 10 to 1500 characters.' }, 400);
  }
  if (email.length > 100) {
    return json({ ok: false, error: 'Email / contact must be 100 characters or fewer.' }, 400);
  }
  if (page.length > 300) {
    return json({ ok: false, error: 'Page URL is too long.' }, 400);
  }

  const ip = getClientIp(request, clientAddress);
  const limit = checkRateLimit(ip);
  if (!limit.allowed) {
    return json(
      { ok: false, error: 'Too many reports right now. Please try again in a few minutes.' },
      429,
      limit.retryAfterSec ? { 'Retry-After': String(limit.retryAfterSec) } : undefined,
    );
  }

  const token = env('TELEGRAM_BOT_TOKEN');
  const chatId = env('TELEGRAM_CHAT_ID');
  if (!token || !chatId) {
    console.error('[report-bug] Missing Telegram server configuration');
    return json({ ok: false, error: 'Bug reporting is temporarily unavailable.' }, 502);
  }

  const userAgent = (request.headers.get('user-agent') ?? 'Unknown').slice(0, 200);
  const timestamp = new Date().toISOString();

  const lines = isStructuredForm
    ? [
        reportHeading(type),
        '',
        `<b>Type:</b> ${escapeHtml(type)}`,
        `<b>Subject:</b> ${escapeHtml(title)}`,
        `<b>Affected Page:</b> ${escapeHtml(whichPage)}`,
        '',
        '<b>Description:</b>',
        escapeHtml(description),
        '',
        `<b>URL:</b> ${page ? escapeHtml(page) : 'not given'}`,
        `<b>Email:</b> ${email ? escapeHtml(email) : 'not given'}`,
        `<b>Device:</b> ${escapeHtml(userAgent)}`,
        `<b>Time:</b> ${escapeHtml(timestamp)}`,
      ]
    : [
        '🐞 <b>New Bug Report</b>',
        '',
        escapeHtml(description),
        '',
        `<b>URL:</b> ${page ? escapeHtml(page) : 'not given'}`,
        `<b>Contact:</b> ${email ? escapeHtml(email) : 'not given'}`,
        `<b>Device:</b> ${escapeHtml(userAgent)}`,
        `<b>Time:</b> ${escapeHtml(timestamp)}`,
      ];

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: lines.join('\n'),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });

    if (!res.ok) {
      console.error('[report-bug] Telegram API returned status', res.status);
      return json({ ok: false, error: 'Could not send report right now. Please try again.' }, 502);
    }

    return json({ ok: true }, 200);
  } catch (err) {
    console.error('[report-bug] Telegram request failed', err instanceof Error ? err.name : 'unknown');
    return json({ ok: false, error: 'Could not send report right now. Please try again.' }, 502);
  }
};
