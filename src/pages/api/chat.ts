import { checkUserLimits, reserveTokens } from '@lib/limits';
import { getShowtimeContext } from '@lib/showtime-context';
import { buildSystemPrompt } from '@lib/tickuttan-prompt';
import type { APIRoute } from 'astro';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

function env(name: string, fallback?: string): string {
  const v = (import.meta.env as Record<string, unknown>)?.[name] ?? process.env[name];
  return (typeof v === 'string' && v.trim() ? v.trim() : fallback) ?? '';
}

const FAST = env('GROQ_FAST_MODEL', 'qwen/qwen3.8-27b');
const REASON = env('GROQ_REASON_MODEL', 'openai/gpt-oss-120b');
const API_KEY = env('GROQ_API_KEY', '');

function isComplex(text: string, turns: number): boolean {
  return (
    text.length > 280 ||
    (text.match(/\?/g)?.length ?? 0) > 1 ||
    turns > 8 ||
    /\b(compare|vs|versus|best|plan|itinerary|budget|group|family|schedule|recommend|why|explain|between|back[- ]to[- ]back)\b/i.test(
      text,
    )
  );
}

interface Msg {
  role: 'user' | 'assistant';
  content: string;
}

function coerceMessages(raw: unknown): Msg[] {
  if (!Array.isArray(raw)) return [];
  const out: Msg[] = [];
  for (const m of raw.slice(-6)) {
    const r = (m ?? {}) as { role?: unknown; content?: unknown };
    const role = r.role === 'assistant' ? 'assistant' : 'user';
    const content = String(r.content ?? '')
      .trim()
      .slice(0, 800);
    if (content) out.push({ role, content });
  }
  return out;
}

function bodyFor(model: string, messages: unknown[]) {
  const isReason = model === REASON;
  const base: Record<string, unknown> = {
    model,
    stream: true,
    temperature: 0.6,
    max_tokens: isReason ? 700 : 450,
    messages,
  };
  if (isReason) {
    base.reasoning_effort = 'low';
    base.include_reasoning = false;
  } else {
    // Qwen: hide <think> text. If a model rejects this param, remove it and note here.
    base.reasoning_format = 'hidden';
  }
  return base;
}

async function callGroq(model: string, messages: unknown[]) {
  return fetch(GROQ_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify(bodyFor(model, messages)),
  });
}

function tokenEstimate(messages: unknown[], maxTokens: number): number {
  return Math.ceil(JSON.stringify(messages).length / 4) + maxTokens;
}

function ipFrom(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim() || 'anon';
  return 'anon';
}

export const POST: APIRoute = async ({ request }) => {
  if (!API_KEY) {
    return new Response('Tickuttan is not configured.', { status: 503 });
  }

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const messages = coerceMessages((body as { messages?: unknown })?.messages);
  if (messages.length === 0 || !messages.some((m) => m.role === 'user')) {
    return new Response('Please send a message.', { status: 400 });
  }

  const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const turns = messages.length;
  const complex = isComplex(lastUser, turns);

  const ip = ipFrom(request);
  const { result: userResult, reasonAllowed } = await checkUserLimits(ip, complex);
  if (userResult !== 'ok') {
    const msg =
      userResult === 'minute'
        ? 'Easy, easy! Give Tickuttan a few seconds to catch his breath. 🍵'
        : "You've used today's chats with Tickuttan. He'll be back tomorrow, and you can still search shows on ShowScout! 🎬";
    const headerVal = userResult === 'minute' ? 'minute' : 'day';
    return new Response(msg, {
      status: 429,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Tk-Limit': headerVal },
    });
  }

  const showtimeData = await getShowtimeContext(lastUser);

  const today = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

  const system = buildSystemPrompt({ today, showtimeData });
  const fullMessages = [{ role: 'system', content: system }, ...messages];

  // Model order
  const reasonPrimary = complex && reasonAllowed;
  const primary = reasonPrimary ? REASON : FAST;
  const secondary = primary === FAST ? REASON : FAST;

  const primaryMax = primary === REASON ? 700 : 450;

  // Reserve tokens for primary
  const primaryEstimate = tokenEstimate(fullMessages, primaryMax);
  let usePrimary = true;
  if (!(await reserveTokens(primary === REASON ? 'reason' : 'fast', primaryEstimate))) {
    usePrimary = false;
  }

  const order = usePrimary ? [primary, secondary] : [secondary];

  let upstream: Response | null = null;
  let chosenModel = order[0];
  for (const model of order) {
    const tag = model === REASON ? 'reason' : 'fast';
    const maxT = model === REASON ? 700 : 450;
    // Spillover to reasoning model is exempt from reasoning cap
    if (model === REASON && !reasonAllowed && model !== primary) {
      // exempt, allow
    }
    const est = tokenEstimate(fullMessages, maxT);
    if (model !== order[0]) {
      if (!(await reserveTokens(tag, est))) {
        continue;
      }
    }
    upstream = await callGroq(model, fullMessages);
    if (upstream.ok && upstream.body) {
      chosenModel = model;
      break;
    }
    // non-OK: try next; if 429/5xx spillover already handled by loop
    upstream = null;
  }

  if (!upstream?.ok || !upstream.body) {
    // busy
    return new Response(
      'Tickuttan is sleepy right now (lots of movie fans today!). Try again in a few minutes. 😴',
      {
        status: 429,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Tk-Limit': 'busy' },
      },
    );
  }

  const started = Date.now();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = '';
  const stream = upstream.body.pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const l = line.trim();
          if (!l.startsWith('data:')) continue;
          const data = l.slice(5).trim();
          if (data === '[DONE]') continue;
          try {
            const delta = JSON.parse(data).choices?.[0]?.delta?.content;
            if (delta) controller.enqueue(encoder.encode(delta));
          } catch {}
        }
      },
      flush() {
        console.log(`[tickuttan] model=${chosenModel} ms=${Date.now() - started}`);
      },
    }),
  );

  return new Response(stream, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
