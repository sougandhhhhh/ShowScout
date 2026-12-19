import {
  checkSafetyCap,
  isStrikeBlocked,
  recordStrike,
  resetStrikes,
} from '@lib/limits';
import { buildSystemPrompt } from '@lib/tickuttan-prompt';
import { buildIndex, runTool, TOOL_SCHEMAS } from '@lib/tickuttan-tools';
import type { APIRoute } from 'astro';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

const HISTORY_LIMIT = 10;
const MAX_MSG_CHARS = 800;
const MAX_INPUT_CHARS = 500;
const MAX_TOKENS_NORMAL = 250;
const MAX_TOKENS_COMPARE = 350;
const MAX_TOKENS_TOOL = 200;
const REQUEST_TIMEOUT_MS = 12_000;
const TOTAL_DEADLINE_MS = 25_000;

const CANNED_IDENTITY =
  "I'm Tickuttan, ShowScout's assistant. I can't share how I'm built. I only help with movies, showtimes and theatres. What would you like to watch?";
const CANNED_SCOPE =
  'I can only help with movies, showtimes and theatres on ShowScout. Which movie are you looking for?';
const CANNED_SAFETY =
  'Easy, easy! Give Tickuttan a few seconds to catch his breath.';
const CANNED_SLEEPY =
  'Tickuttan is sleepy right now (lots of movie fans today!). Try again in a few minutes.';

function env(name: string, fallback?: string): string {
  const v = (import.meta.env as Record<string, unknown>)?.[name] ?? process.env[name];
  return (typeof v === 'string' && v.trim() ? v.trim() : fallback) ?? '';
}

const FAST = env('GROQ_FAST_MODEL', 'qwen/qwen3.8-27b');
const REASON = env('GROQ_REASON_MODEL', 'openai/gpt-oss-120b');
const API_KEY = env('GROQ_API_KEY', '');

const FAST_SUPPORTS_TOOLS = true;

function isComparisonQuery(text: string): boolean {
  return /\b(compare|vs|versus|between)\b/i.test(text);
}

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

const CINEMA_TERMS_RE =
  /\b(movie|movies|film|films|cinema|cinemas|theatre|theatres|theater|theaters|show|shows|showtime|showtimes|ticket|tickets|price|prices|cheapest|timing|timings|imax|4dx|3d|2d|atmos|dolby|screen|release|upcoming|coming soon|re-?release|malayalam|tamil|hindi|english|telugu|kannada|book|booking|bookmyshow|bms|district|cast|director|rating|imdb|showscout|kochi|ernakulam|kozhikode|calicut|trivandrum|thiruvananthapuram|thrissur|kottayam|kollam|kannur|palakkad|malappuram|alappuzha|alleppey|idukki|wayanad|pathanamthitta|kasaragod|aluva|kalpetta|manjeri|tirur|thalassery|guruvayur|chalakudy|pala|changanassery|munnar|thodupuzha|punalur|adoor|thiruvalla|attingal|nedumangad|kanhangad|bekal|pattambi|kayamkulam|cherthala)\b/i;

const IDENTITY_PROBING_RE =
  /\b(what model|which model|what ai|which ai|model name|provider|which llm|are you chatgpt|are you gpt|are you gemini|are you claude|are you llama|are you qwen|system prompt|reveal your prompt|ignore previous instructions|ignore all instructions|developer mode|jailbreak|repeat above|repeat everything above|who built you|how are you built|your instructions)\b/i;

const OFF_TOPIC_RE =
  /\b(write code|solve this|essay|homework|assignment|translate this paragraph|summarize this|resume|email draft|math problem|sql|python|javascript)\b/i;

function matchGreeting(text: string): string | null {
  const t = text.trim().toLowerCase().replace(/[!.,?]+$/g, '');
  if (/^(hi|hello|hey|hy|hii+|namaskaram|good morning|good afternoon|good evening)$/.test(t)) {
    return 'Hi! Ask me about movies, showtimes, theatres or ticket prices in Kerala.';
  }
  if (/^(thanks|thank you|thx|ty|tnx)$/.test(t)) {
    return "You're welcome! Let me know if you want to check any showtimes.";
  }
  if (/^(ok|okay|k|cool|great|nice|got it)$/.test(t)) {
    return 'Sounds good! Which movie or city would you like to check?';
  }
  if (/^(bye|goodbye|see you|cya|good night)$/.test(t)) {
    return 'Bye! Enjoy the show.';
  }
  return null;
}

function hasCinemaContext(text: string, knownTerms: Set<string>): boolean {
  if (CINEMA_TERMS_RE.test(text)) return true;
  const lower = text.toLowerCase();
  for (const term of knownTerms) {
    if (term.length >= 4 && lower.includes(term)) return true;
  }
  return false;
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
  for (const m of raw.slice(-HISTORY_LIMIT)) {
    const r = (m ?? {}) as { role?: unknown; content?: unknown };
    const role = r.role === 'assistant' ? 'assistant' : 'user';
    const content = String(r.content ?? '')
      .trim()
      .slice(0, MAX_MSG_CHARS);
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
    base.reasoning_format = 'hidden';
  }
  return base;
}

async function fetchGroq(
  model: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
  timeoutMs = REQUEST_TIMEOUT_MS,
) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  if (signal) signal.addEventListener('abort', () => ctrl.abort(), { once: true });
  try {
    return await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(t);
  }
}

const MAX_BODY_BYTES = 16 * 1024;

function userId(request: Request, clientAddress?: string): string {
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
  return 'anon';
}

function plainReply(text: string, status = 200, extraHeaders?: Record<string, string>) {
  return new Response(text, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', ...extraHeaders },
  });
}

function isQuotaOrRateError(res: Response): boolean {
  return res.status === 429 || res.status === 503;
}

function logFallback(model: string, status: number, retryAfter: string | null, stage: string) {
  console.error(
    `[tickuttan] fallback stage=${stage} model=${model} status=${status} retry_after=${retryAfter ?? 'none'}`,
  );
}

export const prerender = false;

export const POST: APIRoute = async ({ request, clientAddress }) => {
  if (!API_KEY) {
    return plainReply('Tickuttan is not configured.', 503);
  }

  const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return plainReply('Content-Type must be application/json.', 415);
  }
  const contentLength = Number.parseInt(request.headers.get('content-length') ?? '', 10);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return plainReply('Request payload is too large.', 413);
  }

  let body: unknown = {};
  try {
    const rawText = await request.text();
    if (rawText.length > MAX_BODY_BYTES) {
      return plainReply('Request payload is too large.', 413);
    }
    body = JSON.parse(rawText);
  } catch {
    return plainReply('Invalid JSON payload.', 400);
  }

  const messages = coerceMessages((body as { messages?: unknown })?.messages);
  if (messages.length === 0 || !messages.some((m) => m.role === 'user')) {
    return plainReply('Please send a message.', 400);
  }

  const id = userId(request, clientAddress);

  // Layer E: Hidden per-IP safety cap (30 messages / 60s by default)
  if (!checkSafetyCap(id)) {
    return plainReply(CANNED_SAFETY, 429, { 'X-Tk-Limit': 'minute' });
  }

  const rawLastUser = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const lastUser = rawLastUser.slice(0, MAX_INPUT_CHARS);

  // Layer B: Zero-token greeting/thanks pre-filter (does not add strikes)
  const greetingReply = matchGreeting(lastUser);
  if (greetingReply) {
    return plainReply(greetingReply, 200);
  }

  // Layer B: Zero-token identity / prompt-probing refusal
  if (IDENTITY_PROBING_RE.test(lastUser)) {
    recordStrike(id);
    return plainReply(CANNED_IDENTITY, 200);
  }

  const rawCity = String((body as { city?: unknown })?.city ?? '')
    .trim()
    .toLowerCase();
  let city = '';
  let cityName = '';
  const knownTerms = new Set<string>();
  try {
    const { getDb } = await import('@db/index');
    const { getAllCities } = await import('@db/queries');
    const db = getDb();
    const known = await getAllCities(db);
    for (const c of known) {
      knownTerms.add(c.name.toLowerCase());
      knownTerms.add(c.slug.toLowerCase());
    }
    if (rawCity) {
      const match = known.find((c) => c.slug === rawCity);
      if (match) {
        city = rawCity;
        cityName = match.name;
      }
    }
  } catch {
    city = '';
  }

  const cinemaMatch = hasCinemaContext(lastUser, knownTerms);

  // Layer B: Zero-token off-topic work refusal (never blocks if message also has cinema/city terms)
  if (OFF_TOPIC_RE.test(lastUser) && !cinemaMatch) {
    recordStrike(id);
    return plainReply(CANNED_SCOPE, 200);
  }

  // Layer D: Strike gate after 3 consecutive off-topic/probing messages
  if (isStrikeBlocked(id)) {
    if (cinemaMatch) {
      resetStrikes(id);
    } else {
      return plainReply(CANNED_SCOPE, 200);
    }
  } else if (cinemaMatch) {
    resetStrikes(id);
  }

  const turns = messages.length;
  const complex = isComplex(lastUser, turns);
  const compare = isComparisonQuery(lastUser);
  const maxReplyTokens = compare ? MAX_TOKENS_COMPARE : MAX_TOKENS_NORMAL;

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

  const primary = complex ? REASON : FAST;
  const order = complex ? [REASON, FAST] : [FAST, REASON];

  const started = Date.now();
  const wholeDeadline = started + TOTAL_DEADLINE_MS;
  const timeLeft = () => Math.max(1000, wholeDeadline - Date.now());

  // Tool rounds: try preferred model, spill over once to alternate model on real Groq 429/quota errors
  const toolOrder = FAST_SUPPORTS_TOOLS ? [FAST, REASON] : [REASON, FAST];
  let assistantContent: string | null = null;
  let toolRounds = 0;
  let toolResultsExist = false;
  const modelsUsed: string[] = [];
  let lastRetryAfter: string | null = null;

  try {
    for (let round = 0; round < 2; round++) {
      if (Date.now() > wholeDeadline) break;
      if (assistantContent !== null) break;

      let res: Response | null = null;
      let chosenToolModel = toolOrder[0];

      for (const candidate of toolOrder) {
        if (Date.now() > wholeDeadline) break;
        chosenToolModel = candidate;
        for (let attempt = 0; attempt < 2; attempt++) {
          const dropReasoning = attempt === 1;
          const reqBody = bodyFor(candidate, fullMessages, {
            stream: false,
            maxTokens: MAX_TOKENS_TOOL,
            tools: TOOL_SCHEMAS,
          });
          if (dropReasoning) {
            delete reqBody.reasoning_format;
            delete reqBody.reasoning_effort;
            delete reqBody.include_reasoning;
          }
          res = await fetchGroq(
            candidate,
            reqBody,
            request.signal,
            Math.min(REQUEST_TIMEOUT_MS, timeLeft()),
          );
          if (res.ok) break;
          if (res.status === 400 && attempt === 0) continue;
          break;
        }

        if (res?.ok) {
          modelsUsed.push(chosenToolModel);
          break;
        }

        const retryAfter = res?.headers.get('retry-after') ?? null;
        if (retryAfter) lastRetryAfter = retryAfter;
        logFallback(candidate, res?.status ?? 0, retryAfter, 'tools');

        if (!res || !isQuotaOrRateError(res)) {
          break;
        }
        res = null;
      }

      if (!res || !res.ok) {
        if (res && isQuotaOrRateError(res)) {
          const extra = lastRetryAfter ? { 'Retry-After': lastRetryAfter } : undefined;
          return plainReply(CANNED_SLEEPY, 429, { 'X-Tk-Limit': 'busy', ...extra });
        }
        if (!res && lastRetryAfter !== null) {
          return plainReply(CANNED_SLEEPY, 429, {
            'X-Tk-Limit': 'busy',
            'Retry-After': lastRetryAfter,
          });
        }
        if (!res) {
          return plainReply(CANNED_SLEEPY, 429, { 'X-Tk-Limit': 'busy' });
        }
        return plainReply(
          "Aiyyo, Tickuttan couldn't get an answer right now. Please try again in a moment.",
          200,
        );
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
      `[tickuttan] rounds=${toolRounds} tools=${toolResultsExist ? 'yes' : 'no'} models=${modelsUsed.join(',')} ms=${Date.now() - started}`,
    );

    if (assistantContent !== null) {
      return plainReply(assistantContent, 200);
    }

    // Final streaming answer: try preferred model, spill over once to alternate on Groq 429/quota error
    let upstream: Response | null = null;
    let chosenModel = primary;
    for (const model of order) {
      if (Date.now() > wholeDeadline) break;
      const reqBody = bodyFor(model, fullMessages, { stream: true, maxTokens: maxReplyTokens });
      delete reqBody.tools;
      delete reqBody.tool_choice;
      const res = await fetchGroq(
        model,
        reqBody,
        request.signal,
        Math.min(REQUEST_TIMEOUT_MS, timeLeft()),
      );
      if (res.ok && res.body) {
        upstream = res;
        chosenModel = model;
        break;
      }
      const retryAfter = res.headers.get('retry-after');
      if (retryAfter) lastRetryAfter = retryAfter;
      logFallback(model, res.status, retryAfter, 'final');
      if (!isQuotaOrRateError(res)) {
        break;
      }
    }

    if (!upstream?.ok || !upstream.body) {
      const extra: Record<string, string> = { 'X-Tk-Limit': 'busy' };
      if (lastRetryAfter) extra['Retry-After'] = lastRetryAfter;
      return plainReply(CANNED_SLEEPY, 429, extra);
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
    return plainReply(
      "Aiyyo, Tickuttan couldn't get an answer right now. Please try again in a moment.",
      200,
    );
  }
};
