import { canUseReasoning, checkUser, reserveTokens } from '@lib/limits';
import { buildSystemPrompt } from '@lib/tickuttan-prompt';
import { buildIndex, runTool, TOOL_SCHEMAS } from '@lib/tickuttan-tools';
import type { APIRoute } from 'astro';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

function env(name: string, fallback?: string): string {
  const v = (import.meta.env as Record<string, unknown>)?.[name] ?? process.env[name];
  return (typeof v === 'string' && v.trim() ? v.trim() : fallback) ?? '';
}

const FAST = env('GROQ_FAST_MODEL', 'qwen/qwen3.8-27b');
const REASON = env('GROQ_REASON_MODEL', 'openai/gpt-oss-120b');
const API_KEY = env('GROQ_API_KEY', '');

// Both models support tool use on Groq; fast (qwen) supports parallel tool use.
const FAST_SUPPORTS_TOOLS = true;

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
  role: string;
  content: string | null;
  tool_calls?: unknown[];
  tool_call_id?: string;
  name?: string;
}

function coerceMessages(raw: unknown): { role: 'user' | 'assistant'; content: string }[] {
  if (!Array.isArray(raw)) return [];
  const out: { role: 'user' | 'assistant'; content: string }[] = [];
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

function bodyFor(
  model: string,
  messages: unknown[],
  opts: { stream: boolean; maxTokens: number; tools?: unknown },
) {
  const isReason = model === REASON;
  const base: Record<string, unknown> = {
    model,
    stream: opts.stream,
    temperature: 0.6,
    max_tokens: opts.maxTokens,
    messages,
  };
  if (opts.tools) base.tools = opts.tools;
  if (opts.tools) base.tool_choice = 'auto';
  if (isReason) {
    base.reasoning_effort = 'low';
    base.include_reasoning = false;
  } else {
    // reasoning_format can conflict with tool use on some models; dropped on 400 retry
    base.reasoning_format = 'hidden';
  }
  return base;
}

async function fetchGroq(
  model: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
  timeoutMs = 12000,
) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  if (signal) signal.addEventListener('abort', () => ctrl.abort(), { once: true });
  try {
    const res = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    return res;
  } finally {
    clearTimeout(t);
  }
}

function tokenEstimate(messages: unknown[], extra: unknown, maxTokens: number): number {
  return (
    Math.ceil((JSON.stringify(messages).length + JSON.stringify(extra || '').length) / 4) +
    maxTokens
  );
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

  const index = await buildIndex(city);

  const today = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

  const system = buildSystemPrompt({ today, showtimeData: index, selectedCity: cityName || city });

  const fullMessages: Msg[] = [{ role: 'system', content: system }, ...messages];

  const reasonPrimary = complex && reasonAllowed;
  const primary = reasonPrimary ? REASON : FAST;
  const order = reasonPrimary ? [REASON, FAST] : [FAST, REASON];

  const started = Date.now();
  const wholeDeadline = started + 25000;

  function timeLeft() {
    return Math.max(1000, wholeDeadline - Date.now());
  }

  // Tool rounds
  const toolModel = FAST_SUPPORTS_TOOLS ? FAST : REASON;
  let assistantContent: string | null = null;
  let toolRounds = 0;
  let toolResultsExist = false;
  const modelsUsed: string[] = [];
  let lastEstimate = 0;

  try {
    for (let round = 0; round < 2; round++) {
      if (Date.now() > wholeDeadline) break;
      // check if we should stop (no pending tool need). We'll break when assistantContent set.
      if (assistantContent !== null) break;

      // Build body with tools
      const est = tokenEstimate(fullMessages, TOOL_SCHEMAS, 200);
      lastEstimate = est;

      // reserve tokens with spillover
      let chosenToolModel = toolModel;
      const tagFor = (m: string) => (m === REASON ? 'reason' : 'fast');
      let reserved = false;
      for (const m of [toolModel, toolModel === FAST ? REASON : FAST]) {
        if (Date.now() > wholeDeadline) break;
        if (await reserveTokens(tagFor(m) as 'fast' | 'reason', est)) {
          chosenToolModel = m;
          reserved = true;
          break;
        }
      }
      if (!reserved) {
        return new Response(
          'Tickuttan is sleepy right now (lots of movie fans today!). Try again in a few minutes. 😴',
          {
            status: 429,
            headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Tk-Limit': 'busy' },
          },
        );
      }

      modelsUsed.push(chosenToolModel);

      // call non-streaming with tools, retry on 400 by dropping reasoning params
      let res: Response | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        const dropReasoning = attempt === 1;
        const body = bodyFor(chosenToolModel, fullMessages, {
          stream: false,
          maxTokens: 200,
          tools: TOOL_SCHEMAS,
        });
        if (dropReasoning) {
          delete body.reasoning_format;
          delete body.reasoning_effort;
          delete body.include_reasoning;
        }
        res = await fetchGroq(chosenToolModel, body, request.signal, Math.min(12000, timeLeft()));
        if (res.ok) break;
        if (res.status === 400 && attempt === 0) {
          // retry dropping conflicting params
          continue;
        }
        break;
      }

      if (!res || !res.ok) {
        if (res && res.status === 429) {
          return new Response(
            'Tickuttan is sleepy right now (lots of movie fans today!). Try again in a few minutes. 😴',
            {
              status: 429,
              headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Tk-Limit': 'busy' },
            },
          );
        }
        // friendly
        return new Response('Tickuttan is having a hiccup. Try again in a moment. 🍵', {
          status: 200,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }

      const json = (await res.json()) as {
        choices?: {
          message?: {
            content?: string;
            tool_calls?: { id: string; function: { name: string; arguments: string } }[];
          };
        }[];
      };
      const msg = json.choices?.[0]?.message;
      if (!msg) break;

      const calls = msg.tool_calls || [];
      if (calls.length === 0) {
        assistantContent = msg.content ?? '';
        toolRounds = round + 1;
        break;
      }

      // execute up to 3
      const execCalls = calls.slice(0, 3);
      fullMessages.push({ role: 'assistant', content: msg.content ?? null, tool_calls: execCalls });
      const results = await Promise.all(
        execCalls.map(async (tc) => {
          let args: unknown = {};
          try {
            args = JSON.parse(tc.function.arguments || '{}');
          } catch {
            args = {};
          }
          const result = await runTool(tc.function.name, args);
          return { tc, result };
        }),
      );
      for (const { tc, result } of results) {
        fullMessages.push({
          role: 'tool',
          tool_call_id: tc.id,
          name: tc.function.name,
          content: JSON.stringify(result),
        });
      }
      toolResultsExist = true;
      toolRounds = round + 1;
    }

    console.log(
      `[tickuttan] rounds=${toolRounds} tools=${toolResultsExist ? 'yes' : 'no'} models=${modelsUsed.join(',')} est=${lastEstimate} ms=${Date.now() - started}`,
    );

    // If model answered directly, stream as one chunk
    if (assistantContent !== null) {
      return new Response(assistantContent, {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    // Final answer streaming (when tool results exist or fallback)
    const finalMessages = fullMessages;
    let upstream: Response | null = null;
    let chosenModel = primary;
    for (const model of order) {
      if (Date.now() > wholeDeadline) break;
      const maxT = model === REASON ? 700 : 450;
      const est = tokenEstimate(finalMessages, [], maxT);
      const tag = model === REASON ? 'reason' : 'fast';
      if (!(await reserveTokens(tag as 'fast' | 'reason', est))) continue;
      // complex primary reasoning gate
      if (model === REASON && model === primary && complex && !reasonAllowed) continue;
      const body = bodyFor(model, finalMessages, { stream: true, maxTokens: maxT });
      // tools not sent
      delete body.tools;
      delete body.tool_choice;
      upstream = await fetchGroq(model, body, request.signal, Math.min(12000, timeLeft()));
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
          console.log(`[tickuttan] final model=${chosenModel} ms=${Date.now() - started}`);
        },
      }),
    );

    return new Response(stream, {
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') {
      return new Response(null, { status: 499 });
    }
    console.error('[tickuttan] error', (e as Error)?.message);
    return new Response('Tickuttan is having a hiccup. Try again in a moment. 🍵', {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
};
