/**
 * Optional client bridge to the standalone Rust Axum backend (`showscout-server`).
 * Set `SHOWSCOUT_RUST_API_URL=http://127.0.0.1:4322` (or `PUBLIC_RUST_API_URL`)
 * to route API calls to the Rust server; falls back to Astro's local LibSQL routes when unset.
 */
export function getRustApiBaseUrl(): string | null {
  const url =
    (typeof process !== 'undefined' && process.env?.SHOWSCOUT_RUST_API_URL) ||
    (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string> }).env?.PUBLIC_RUST_API_URL) ||
    '';
  const trimmed = String(url).trim().replace(/\/+$/, '');
  return trimmed || null;
}

export async function fetchFromRustApi<T>(pathAndQuery: string, init?: RequestInit): Promise<T | null> {
  const base = getRustApiBaseUrl();
  if (!base) return null;
  const target = `${base}${pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`}`;
  const res = await fetch(target, init);
  if (!res.ok) return null;
  return (await res.json()) as T;
}
