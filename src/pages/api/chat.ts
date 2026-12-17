import { canUseReasoning, checkUser, reserveTokens } from '@lib/limits';
import { getContext } from '@lib/tickuttan-context';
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
    /\b(compare|vs|versus|best|plan|itinerary|budget|group|family|schedule|recommend|why|explain|between|back[- ]to[- ]back|upcoming|coming soon|next week|weekend)\b/i.test(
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

function userId(request: Request, clientAddress?: string): string {
  if (clientAddress?.trim()) return clientAddress.trim();
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0].trim();
    if (first) return first;
  }
  return 'anon';
}

export const prerender = false;

export const POST: APIRoute = async ({ request, clientAddress }) => {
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

  const rawCity = String((body as { city?: unknown })?.city ?? '')
    .trim()
    .toLowerCase();
  // validate city against known cities
  let city = '';
  let cityName = '';
  if (rawCity) {
    try {
      const { getDb } = await import('@db/index');
      const { getAllCities } = await import('@db/queries');
      const db = getDb();
      const known = await getAllCities(db);
      const match = known.find((c) => c.slug === rawCity);
      if (match) {
        city = rawCity;
        cityName = match.name;
      }
    } catch {
      city = '';
    }
  }

  const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const turns = messages.length;
  const complex = isComplex(lastUser, turns);

  const id = userId(request, clientAddress);
  const { result: userResult } = await checkUser(id);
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

  let reasonAllowed = true;
  if (complex) {
    reasonAllowed = await canUseReasoning(id);
  }

  const ctx = await getContext({ message: lastUser, city, history: messages });
  const showtimeData = ctx.context;

  const today = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

  const system = buildSystemPrompt({ today, showtimeData, selectedCity: cityName || city });
  const fullMessages = [{ role: 'system', content: system }, ...messages];

  const reasonPrimary = complex && reasonAllowed;
  const primary = reasonPrimary ? REASON : FAST;
  const order = reasonPrimary ? [REASON, FAST] : [FAST, REASON];

  let upstream: Response | null = null;
  let chosenModel = order[0];
  for (const model of order) {
    const tag = model === REASON ? 'reason' : 'fast';
    const maxT = model === REASON ? 700 : 450;
    // reasoning cap applies only to complex primary; spillover exempt
    if (model === REASON && model === primary && complex && !reasonAllowed) {
      continue;
    }
    const est = tokenEstimate(fullMessages, maxT);
    if (!(await reserveTokens(tag, est))) {
      continue;
    }
    upstream = await callGroq(model, fullMessages);
    if (upstream.ok && upstream.body) {
      chosenModel = model;
      break;
    }
    upstream = null;
  }

  if (!upstream?.ok || !upstream.body) {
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
        console.log(
          `[tickuttan] intent=${ctx.intent.upcoming ? 'upcoming' : ''}${ctx.intent.showtimes ? 'showtimes' : ''} range=${ctx.dateRange.startKey}..${ctx.dateRange.endKey} lines=${ctx.lines} model=${chosenModel} ms=${Date.now() - started}`,
        );
      },
    }),
  );

  return new Response(stream, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
