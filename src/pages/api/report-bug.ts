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

const MAX_BODY_BYTES = 16 * 1024;

function getClientIp(request: Request, clientAddress?: string): string {
  const vercelFwd = request.headers.get('x-vercel-forwarded-for');
  if (vercelFwd) {
    const first = vercelFwd.split(',')[0].trim();
    if (first) return first;
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  if (clientAddress?.trim()) return clientAddress.trim();
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0].trim();
    if (first) return first;
  }
  return 'unknown';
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

function escapeAttr(value: string): string {
  return escapeHtml(value).replaceAll('"', '&quot;');
}

function formatIstTimestamp(date: Date): string {
  const datePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
  const timePart = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(date)
    .toUpperCase();
  return `${datePart} · ${timePart} IST`;
}

function getHeadingParts(type: string): { emoji: string; title: string } {
  const t = type.trim().toLowerCase();
  if (t.includes('bug')) return { emoji: '🐞', title: 'New Bug Report' };
  if (t.includes('suggestion')) return { emoji: '💡', title: 'New Suggestion' };
  if (t.includes('feedback')) return { emoji: '💬', title: 'New Feedback' };
  return { emoji: '📩', title: 'New Report' };
}

function buildMessage(input: {
  type: string;
  title: string;
  description: string;
  whichPage: string;
  page: string;
  email: string;
  date?: Date;
}): string {
  const { emoji, title } = getHeadingParts(input.type);
  const blocks: string[] = [`${emoji} <b>${title}</b>\n━━━━━━━━━━━━━━━`];

  if (input.title) {
    blocks.push(`<b>${escapeHtml(input.title)}</b>`);
  }

  blocks.push(`<blockquote>${escapeHtml(input.description)}</blockquote>`);

  const metaLines: string[] = [];
  if (input.whichPage) {
    metaLines.push(`📍 <b>Page</b> · ${escapeHtml(input.whichPage)}`);
  }
  if (input.page) {
    const label = input.page.replace(/^https?:\/\//i, '');
    metaLines.push(
      `🔗 <b>Link</b> · <a href="${escapeAttr(input.page)}">${escapeHtml(label)}</a>`,
    );
  }
  if (input.email) {
    metaLines.push(`✉️ <b>From</b> · ${escapeHtml(input.email)}`);
  }
  if (metaLines.length > 0) {
    blocks.push(metaLines.join('\n'));
  }

  blocks.push(`🕐 ${formatIstTimestamp(input.date ?? new Date())}`);
  return blocks.join('\n\n');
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

export const POST: APIRoute = async ({ request, clientAddress }) => {
  const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return json({ ok: false, error: 'Content-Type must be application/json.' }, 415);
  }
  const contentLength = Number.parseInt(request.headers.get('content-length') ?? '', 10);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return json({ ok: false, error: 'Request payload is too large.' }, 413);
  }

  let body: Record<string, unknown>;
  try {
    const rawText = await request.text();
    if (rawText.length > MAX_BODY_BYTES) {
      return json({ ok: false, error: 'Request payload is too large.' }, 413);
    }
    const parsed = JSON.parse(rawText);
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

  const text = buildMessage({
    type,
    title,
    description,
    whichPage,
    page,
    email,
  });

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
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
