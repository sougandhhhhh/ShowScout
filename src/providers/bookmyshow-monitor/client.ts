import type {
  BmsConfig,
  BmsMonitorDatasetItem,
  BmsMonitorRunSyncResponse,
  BmsMonitorWatch,
} from './types';

export type BmsErrorCode = 'DISABLED' | 'CONFIG' | 'UNAUTHORIZED' | 'BLOCKED' | 'HTTP' | 'NETWORK' | 'INVALID_RESPONSE';

export class BmsMonitorError extends Error {
  readonly code: BmsErrorCode;
  readonly status?: number;
  readonly retryable: boolean;

  constructor(code: BmsErrorCode, message: string, options: { status?: number; retryable?: boolean } = {}) {
    super(message);
    this.name = 'BmsMonitorError';
    this.code = code;
    this.status = options.status;
    this.retryable = Boolean(options.retryable);
  }
}

export type FetchLike = typeof fetch;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isCloudflareOrBotChallenge(status: number, bodyText: string): boolean {
  if (status === 403 || status === 503) {
    return /just a moment|cf-chl|cloudflare|challenge-platform|attention required|you have been blocked/i.test(bodyText);
  }
  return false;
}

export class BmsMonitorClient {
  private readonly config: BmsConfig;
  private readonly fetchFn: FetchLike;

  constructor(config: BmsConfig, fetchFn: FetchLike = fetch) {
    this.config = config;
    this.fetchFn = fetchFn;
  }

  private headers(): Record<string, string> {
    const out: Record<string, string> = {
      accept: 'application/json',
      'user-agent': 'ShowScout/1.0 (+https://showscoutindia.vercel.app; bms-monitor-client)',
    };
    if (this.config.apiKey) {
      out.authorization = `Bearer ${this.config.apiKey}`;
    }
    return out;
  }

  private async requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
    if (!this.config.enabled || this.config.method === 'disabled') {
      throw new BmsMonitorError('DISABLED', 'BookMyShow Monitor integration is disabled (BMS_ENABLED=false).');
    }
    if (!url) {
      throw new BmsMonitorError('CONFIG', 'BMS_API_URL is not configured.');
    }

    let lastErr: unknown;
    const attempts = Math.max(1, this.config.maxRetries + 1);

    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (attempt > 0) {
        const jitter = Math.floor(Math.random() * 150);
        const waitMs = this.config.retryBaseDelayMs * 2 ** (attempt - 1) + jitter;
        await sleep(waitMs);
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);

      try {
        const resp = await this.fetchFn(url, {
          ...init,
          headers: { ...this.headers(), ...init.headers },
          signal: controller.signal,
        });
        clearTimeout(timeout);

        const text = await resp.text();
        if (isCloudflareOrBotChallenge(resp.status, text)) {
          throw new BmsMonitorError(
            'BLOCKED',
            `BookMyShow / Monitor upstream returned HTTP ${resp.status} challenge. Refusing to bypass protections; use an authorized local feed or manual import.`,
            { status: resp.status, retryable: false },
          );
        }
        if (resp.status === 401 || resp.status === 403) {
          throw new BmsMonitorError(
            'UNAUTHORIZED',
            `BookMyShow Monitor rejected credentials (HTTP ${resp.status}). Check BMS_API_KEY.`,
            { status: resp.status, retryable: false },
          );
        }
        if (resp.status === 429 || resp.status >= 500) {
          lastErr = new BmsMonitorError('HTTP', `BookMyShow Monitor HTTP ${resp.status}`, {
            status: resp.status,
            retryable: true,
          });
          continue;
        }
        if (!resp.ok) {
          throw new BmsMonitorError('HTTP', `BookMyShow Monitor HTTP ${resp.status}: ${text.slice(0, 180)}`, {
            status: resp.status,
            retryable: false,
          });
        }
        try {
          return JSON.parse(text) as T;
        } catch {
          throw new BmsMonitorError('INVALID_RESPONSE', 'BookMyShow Monitor returned non-JSON payload.');
        }
      } catch (err) {
        clearTimeout(timeout);
        if (err instanceof BmsMonitorError && !err.retryable) {
          throw err;
        }
        lastErr = err instanceof BmsMonitorError
          ? err
          : new BmsMonitorError('NETWORK', err instanceof Error ? err.message : 'Network error connecting to BMS Monitor', {
              retryable: true,
            });
      }
    }

    throw lastErr instanceof Error ? lastErr : new BmsMonitorError('NETWORK', 'Request to BMS Monitor failed.');
  }

  async checkHealth(): Promise<{ ok: boolean }> {
    return this.requestJson<{ ok: boolean }>(`${this.config.apiUrl}/healthz`);
  }

  async fetchDataset(): Promise<BmsMonitorDatasetItem[]> {
    const raw = await this.requestJson<BmsMonitorDatasetItem[] | { items?: BmsMonitorDatasetItem[]; shows?: BmsMonitorDatasetItem[] }>(
      `${this.config.apiUrl}/api/v1/dataset`,
    );
    if (Array.isArray(raw)) return raw;
    if (Array.isArray(raw?.items)) return raw.items;
    if (Array.isArray(raw?.shows)) return raw.shows;
    return [];
  }

  async fetchWatches(): Promise<BmsMonitorWatch[]> {
    const raw = await this.requestJson<BmsMonitorWatch[]>(`${this.config.apiUrl}/api/v1/watches`);
    return Array.isArray(raw) ? raw : [];
  }

  async runOneShotSync(params: {
    movie: string;
    city: string;
    theatre?: string;
    dates?: string;
    periods?: string;
    region?: string;
  }): Promise<BmsMonitorRunSyncResponse> {
    const res = await this.requestJson<BmsMonitorRunSyncResponse>(`${this.config.apiUrl}/api/v1/run-sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (res?.status === 'blocked') {
      throw new BmsMonitorError('BLOCKED', res.detail || 'BookMyShow-Monitor reported upstream Cloudflare block.');
    }
    return res;
  }

  /** Reads an authorized ShowScout-compatible JSON feed directly (when BMS_METHOD=feed). */
  async fetchAuthorizedFeed(): Promise<unknown> {
    return this.requestJson<unknown>(this.config.apiUrl);
  }
}
