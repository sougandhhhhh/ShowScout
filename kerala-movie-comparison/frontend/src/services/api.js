const env = import.meta.env || {};
const API_BASE = (env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');
const ADMIN_KEY_STORAGE = 'kerala-admin-key';

export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

export function getAdminKey() {
  try {
    return sessionStorage.getItem(ADMIN_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function setAdminKey(value) {
  try {
    if (value) sessionStorage.setItem(ADMIN_KEY_STORAGE, value);
    else sessionStorage.removeItem(ADMIN_KEY_STORAGE);
  } catch {
    /* storage unavailable - requests will fall back to loopback auth */
  }
}

/** Removes empty values so the backend sees only meaningful filters. */
export function cleanParams(params = {}) {
  return Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '' && value !== 'all'),
  );
}

export function buildQuery(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(cleanParams(params))) search.set(key, String(value));
  const query = search.toString();
  return query ? `?${query}` : '';
}

async function request(path, { method = 'GET', body, params, signal, admin = false } = {}) {
  const headers = { accept: 'application/json' };
  if (body) headers['content-type'] = 'application/json';
  if (admin) {
    const key = getAdminKey();
    if (key) headers['x-admin-key'] = key;
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}${buildQuery(params)}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('Cannot reach the API. Is the backend running on the configured port?', 0);
  }

  if (!response.ok) {
    let payload = {};
    try {
      payload = await response.json();
    } catch {
      payload = {};
    }
    throw new ApiError(payload.message || `Request failed with status ${response.status}`, response.status, payload.details);
  }
  return response.json();
}

export const api = {
  summary: (options) => request('/dashboard/summary', options),
  meta: (options) => request('/meta', options),
  movies: (params, options) => request('/movies', { ...options, params }),
  theatres: (params, options) => request('/theatres/comparison', { ...options, params }),
  showtimes: (params, options) => request('/showtimes/comparison', { ...options, params }),
  rawShowtimes: (params, options) => request('/showtimes', { ...options, params }),
  mismatches: (params, options) => request('/showtimes/mismatches', { ...options, params }),
  prices: (params, options) => request('/prices/comparison', { ...options, params }),
  differences: (params, options) => request('/platform-differences', { ...options, params }),
  history: (params, options) => request('/collection/history', { ...options, params }),
  settings: (options) => request('/settings', options),
  sources: (options) => request('/sources', options),
  importPreview: (body) => request('/import/preview', { method: 'POST', body, admin: true }),
  importCommit: (body) => request('/import/commit', { method: 'POST', body, admin: true }),
  aliases: (params, options) => request('/aliases', { ...options, params }),
  aliasCandidates: (params, options) => request('/aliases/candidates', { ...options, params }),
  runCollection: (body) => request('/collection/run', { method: 'POST', body, admin: true }),
  pauseCollection: () => request('/collection/pause', { method: 'POST', admin: true }),
  resumeCollection: () => request('/collection/resume', { method: 'POST', admin: true }),
  updateSettings: (body) => request('/settings', { method: 'PUT', body, admin: true }),
  addCity: (body) => request('/settings/cities', { method: 'POST', body, admin: true }),
  confirmAlias: (body) => request('/aliases/confirm', { method: 'POST', body, admin: true }),
  createAlias: (body) => request('/aliases', { method: 'POST', body, admin: true }),
  deleteAlias: (id, kind) => request(`/aliases/${id}`, { method: 'DELETE', params: { kind }, admin: true }),
};

export function exportUrl(dataset, format, params = {}) {
  return `${API_BASE}/export/${dataset}${buildQuery({ ...params, format })}`;
}

export default api;
