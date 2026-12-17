import { getDb } from '@db/index';
import {
  getComingSoonMovies,
  getGeneratedAt,
  getShowsStartingSoon,
  getTrendingMovies,
} from '@db/queries';
import { formatShowTimeIST } from '@lib/format';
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

function pickModel(text: string, turns: number) {
  const complex =
    text.length > 280 ||
    /\b(compare|vs|versus|best|plan|itinerary|budget|group|family|schedule|which should|recommend|why|explain|between|combo|back[- ]to[- ]back|after .* before)\b/i.test(
      text,
    ) ||
    (text.match(/\?/g)?.length ?? 0) > 1 ||
    turns > 8;
  return complex ? REASON : FAST;
}

function bodyFor(model: string, messages: unknown[]) {
  const base: Record<string, unknown> = {
    model,
    stream: true,
    temperature: 0.6,
    max_tokens: 700,
    messages,
  };
  if (model === REASON) {
    base.reasoning_effort = 'medium';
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

async function buildShowtimeData(citySlug: string): Promise<string> {
  try {
    const db = getDb();
    const [generatedAt, soon, trending, comingSoon] = await Promise.all([
      getGeneratedAt(db),
      getShowsStartingSoon(db, citySlug, 18, 24),
      getTrendingMovies(db, citySlug, 12),
      getComingSoonMovies(db, citySlug, 6),
    ]);

    const lines: string[] = [];
    lines.push(`City: ${citySlug}`);
    if (generatedAt) lines.push(`Data generated at: ${generatedAt}`);

    lines.push('');
    lines.push('SHOWS STARTING SOON (next 24h):');
    if (soon.length === 0) {
      lines.push('(none)');
    } else {
      for (const s of soon) {
        const time = formatShowTimeIST(s.startsAt);
        const price =
          s.minPriceInr != null
            ? s.minPriceInr === s.maxPriceInr
              ? `₹${s.minPriceInr}`
              : `₹${s.minPriceInr}-₹${s.maxPriceInr}`
            : 'price N/A';
        lines.push(
          `${s.movieTitle} | ${s.theatreName} (${s.cityName}) | ${time} | ${s.format} | ${s.language} | ${price}`,
        );
      }
    }

    lines.push('');
    lines.push('TRENDING MOVIES (with upcoming shows):');
    if (trending.length === 0) {
      lines.push('(none)');
    } else {
      for (const m of trending) {
        lines.push(
          `${m.title} | status=${m.status} | langs=${m.languages.join(', ')} | rating=${m.rating ?? 'N/A'} | shows=${m.todayShowCount} today / ${m.showCount} total | theatres=${m.theatreCount} | from ₹${m.minPriceInr ?? 'N/A'}`,
        );
      }
    }

    lines.push('');
    lines.push('COMING SOON:');
    if (comingSoon.length === 0) {
      lines.push('(none)');
    } else {
      for (const m of comingSoon) {
        lines.push(
          `${m.title} | release=${m.releaseDate ?? 'TBA'} | langs=${m.languages.join(', ')} | rating=${m.rating ?? 'N/A'}`,
        );
      }
    }

    return lines.join('\n').slice(0, 7000);
  } catch (err) {
    console.error('Tickuttan showtime data error:', err);
    return '(Showtime data could not be loaded.)';
  }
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

  const messages = Array.isArray((body as { messages?: unknown })?.messages)
    ? (body as { messages: unknown[] }).messages
    : [];
  const cityField = (body as { city?: unknown })?.city;
  const citySlug = typeof cityField === 'string' && cityField.trim() ? cityField.trim() : 'kochi';

  const history = messages.slice(-12).map((m) => {
    const r = (m ?? {}) as { role?: unknown; content?: unknown };
    return {
      role: r.role === 'assistant' ? 'assistant' : 'user',
      content: String(r.content ?? '').slice(0, 2000),
    };
  });
  const lastUser = [...history].reverse().find((m) => m.role === 'user')?.content ?? '';

  const showtimeData = await buildShowtimeData(citySlug);

  const today = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

  const system = buildSystemPrompt({ today, showtimeData });
  const full = [{ role: 'system', content: system }, ...history];

  const primary = pickModel(lastUser, history.length);
  const secondary = primary === FAST ? REASON : FAST;

  let upstream = await callGroq(primary, full);
  if (!upstream.ok) upstream = await callGroq(secondary, full);
  if (!upstream.ok || !upstream.body) {
    return new Response('Tickuttan is busy, try again in a moment.', { status: 503 });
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
    }),
  );

  return new Response(stream, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
