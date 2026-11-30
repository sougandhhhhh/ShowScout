const BATCH_SIZE = 200;

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function postBatch(apiBase: string, apiKey: string, batch: unknown[], source: string, city: string): Promise<{ ok: boolean; status: number; body?: unknown }> {
  const response = await fetch(`${apiBase}/api/v1/ingest`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ city, items: batch, source }),
  });
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, body };
}

function validateItem(item: unknown): { ok: boolean; item?: unknown; reason?: string } {
  const required = ['city', 'theatre', 'movie', 'starts_at', 'language', 'format', 'screen', 'category', 'price'];
  const obj = item as Record<string, unknown>;
  for (const field of required) {
    if (obj[field] === undefined || obj[field] === null || obj[field] === '') {
      return { ok: false, reason: `Missing or empty field: ${field}` };
    }
  }
  if (typeof obj.price !== 'number' || !Number.isFinite(obj.price) || obj.price < 0) {
    return { ok: false, reason: 'price must be a non-negative number' };
  }
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(obj.starts_at))) {
    return { ok: false, reason: 'starts_at must be YYYY-MM-DD HH:MM:SS' };
  }
  return { ok: true, item };
}

async function main(): Promise<void> {
  const feedUrl = requiredEnv('FEED_URL');
  const apiBase = process.env.API_BASE_URL ?? 'http://localhost:8787';
  const apiKey = requiredEnv('INGESTION_API_KEY');
  const source = process.env.FEED_SOURCE ?? 'scheduled-feed';

  let fetched: unknown;
  try {
    const response = await fetch(feedUrl, {
      headers: { 'user-agent': 'ShowScout-ingest/1.0 (scheduled feed fetcher)' },
    });
    if (!response.ok) {
      throw new Error(`Feed fetch failed: HTTP ${response.status}`);
    }
    fetched = await response.json();
  } catch (err) {
    // A failed, empty, partial or invalid fetch must not delete or hide anything.
    console.error(JSON.stringify({ event: 'feed_fetch_failed', error: err instanceof Error ? err.message : String(err), source, timestamp: new Date().toISOString() }));
    process.exit(0);
  }

  if (!fetched || Array.isArray(fetched) === false || fetched.length === 0) {
    // Empty feed: do nothing. Never treat missing records as cancelled.
    console.error(JSON.stringify({ event: 'feed_empty_or_invalid', source, count: 0, timestamp: new Date().toISOString() }));
    process.exit(0);
  }

  // Group items by city for ingestion. Each batch is max 200 items.
  const byCity = new Map<string, unknown[]>();
  let skipped = 0;

  for (const raw of fetched as unknown[]) {
    const checked = validateItem(raw);
    if (!checked.ok || !checked.item) {
      skipped += 1;
      console.error(JSON.stringify({ event: 'feed_item_rejected', reason: checked.reason, source, timestamp: new Date().toISOString() }));
      continue;
    }
    const item = checked.item as Record<string, unknown>;
    const city = String(item.city ?? 'Unknown');
    const list = byCity.get(city) ?? [];
    list.push(item);
    byCity.set(city, list);
  }

  let totalAccepted = 0;
  let totalSkipped = skipped;

  for (const [city, items] of byCity) {
    for (let offset = 0; offset < items.length; offset += BATCH_SIZE) {
      const batch = items.slice(offset, offset + BATCH_SIZE);
      let attempts = 0;
      let success = false;
      while (attempts < 3 && !success) {
        attempts += 1;
        try {
          const result = await postBatch(apiBase, apiKey, batch, source, city);
          if (result.ok) {
            success = true;
            totalAccepted += batch.length;
            console.error(JSON.stringify({ event: 'batch_accepted', city, batchSize: batch.length, attempt: attempts, source, timestamp: new Date().toISOString(), body: result.body }));
          } else if (result.status === 401) {
            // Bad API key: do not retry, stop processing.
            console.error(JSON.stringify({ event: 'ingestion_unauthorized', city, status: result.status, source, timestamp: new Date().toISOString() }));
            process.exit(1);
          } else {
            console.error(JSON.stringify({ event: 'batch_rejected', city, status: result.status, attempt: attempts, source, timestamp: new Date().toISOString(), body: result.body }));
            if (attempts < 3) await sleep(2_000 * attempts);
          }
        } catch (err) {
          console.error(JSON.stringify({ event: 'batch_error', city, error: err instanceof Error ? err.message : String(err), attempt: attempts, source, timestamp: new Date().toISOString() }));
          if (attempts < 3) await sleep(2_000 * attempts);
        }
      }
      if (!success) {
        totalSkipped += batch.length;
        console.error(JSON.stringify({ event: 'batch_abandoned', city, batchSize: batch.length, source, timestamp: new Date().toISOString() }));
      }
    }
  }

  console.error(JSON.stringify({ event: 'ingestion_complete', source, totalAccepted, totalSkipped, cities: byCity.size, timestamp: new Date().toISOString() }));
}

main().catch((err) => {
  // Never exit non-zero on unexpected errors — a failed run must not wipe data.
  console.error(JSON.stringify({ event: 'ingestion_fatal', error: err instanceof Error ? err.message : String(err), timestamp: new Date().toISOString() }));
  process.exit(0);
});
