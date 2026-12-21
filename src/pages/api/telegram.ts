import type { APIRoute } from 'astro';

export const prerender = false;

const GITHUB_REPO = 'sougandhhhhh/ShowScout';
const WORKFLOW_FILE = 'scrape.yml';
const TARGET_REF = 'main';
const MAX_BODY_BYTES = 16 * 1024;

function env(name: string): string {
  const v = (import.meta.env as Record<string, unknown>)?.[name] ?? process.env[name];
  return typeof v === 'string' ? v.trim() : '';
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function replyTelegram(botToken: string, chatId: string | number, text: string) {
  if (!botToken) return;
  try {
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        link_preview_options: { is_disabled: true },
      }),
    });
  } catch (err) {
    console.error('[telegram-webhook] Reply failed:', err instanceof Error ? err.name : 'unknown');
  }
}

export const POST: APIRoute = async ({ request }) => {
  const webhookSecret = env('TELEGRAM_WEBHOOK_SECRET');
  const adminId = env('TELEGRAM_ADMIN_ID');
  const botToken = env('TELEGRAM_BOT_TOKEN');
  const ghToken = env('GITHUB_DISPATCH_TOKEN');

  if (!webhookSecret || !adminId || !botToken || !ghToken) {
    console.error('[telegram-webhook] Missing required server env configuration');
    return new Response('Misconfigured', { status: 503 });
  }

  // Verify Telegram secret token header
  const providedSecret = request.headers.get('x-telegram-bot-api-secret-token')?.trim() ?? '';
  if (!providedSecret || !timingSafeEqualStr(providedSecret, webhookSecret)) {
    return new Response('Unauthorized', { status: 401 });
  }

  const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return new Response('Unsupported Media Type', { status: 415 });
  }

  let update: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return new Response('Payload Too Large', { status: 413 });
    }
    update = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return new Response('Bad Request', { status: 400 });
  }

  const message = update.message as
    | { text?: unknown; from?: { id?: unknown }; chat?: { id?: unknown } }
    | undefined;
  const senderId = message?.from?.id != null ? String(message.from.id) : '';
  const chatId = message?.chat?.id != null ? String(message.chat.id) : '';
  const rawText = typeof message?.text === 'string' ? message.text.trim() : '';

  // Allow ONLY TELEGRAM_ADMIN_ID
  if (!senderId || senderId !== adminId) {
    return new Response('OK', { status: 200 });
  }

  // Ignore non-/scrape messages silently
  const cmdMatch = rawText.match(/^\/scrape(?:@\w+)?(?:\s+(\S+))?$/i);
  if (!cmdMatch) {
    return new Response('OK', { status: 200 });
  }

  const arg = (cmdMatch[1] ?? '').trim().toLowerCase();
  let days = 7;
  let reportOnly = false;

  if (arg === '') {
    days = 7;
    reportOnly = false;
  } else if (arg === 'check') {
    days = 7;
    reportOnly = true;
  } else if (/^\d+$/.test(arg)) {
    const n = Number.parseInt(arg, 10);
    if (n < 1 || n > 10) {
      await replyTelegram(botToken, chatId, 'Usage: /scrape [1-10 | check]');
      return new Response('OK', { status: 200 });
    }
    days = n;
    reportOnly = false;
  } else {
    await replyTelegram(botToken, chatId, 'Usage: /scrape [1-10 | check]');
    return new Response('OK', { status: 200 });
  }

  try {
    const ghRes = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${WORKFLOW_FILE}/dispatches`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${ghToken}`,
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ref: TARGET_REF,
          inputs: {
            days: String(days),
            report_only: reportOnly,
          },
        }),
      },
    );

    if (ghRes.status === 204) {
      const modeLabel = reportOnly ? 'report-only' : 'publish if checks + AI say GO';
      await replyTelegram(
        botToken,
        chatId,
        `🚀 Scrape started on main (${days} days, ${modeLabel}). You'll get the report here when it finishes.`,
      );
    } else {
      console.error('[telegram-webhook] GitHub dispatch failed:', ghRes.status);
      await replyTelegram(
        botToken,
        chatId,
        `Could not start scrape workflow (GitHub HTTP ${ghRes.status}).`,
      );
    }
  } catch (err) {
    console.error(
      '[telegram-webhook] GitHub dispatch error:',
      err instanceof Error ? err.name : 'unknown',
    );
    await replyTelegram(botToken, chatId, 'Could not reach GitHub to start the scrape workflow.');
  }

  return new Response('OK', { status: 200 });
};
