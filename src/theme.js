import { useSyncExternalStore } from 'react';

const KEY = 'showscout-theme';
const listeners = new Set();
const validExplicit = new Set(['light', 'dark']);
const canUseDom = typeof window !== 'undefined';

function systemTheme() {
  if (!canUseDom || !window.matchMedia) return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function readMode() {
  try {
    const value = window.localStorage.getItem(KEY);
    return validExplicit.has(value) ? value : 'system';
  } catch {
    return 'system';
  }
}

let mode = canUseDom ? readMode() : 'system';
let resolved = mode === 'system' ? systemTheme() : mode;
let snapshot = { mode, resolved };

function applyTheme(nextResolved) {
  if (!canUseDom) return;
  document.documentElement.dataset.theme = nextResolved;
  document.documentElement.style.colorScheme = nextResolved;
  const themeColor = nextResolved === 'dark' ? '#101B1C' : '#F3F6F5';
  document.querySelectorAll('[data-theme-color], meta[name="theme-color"]').forEach((element) => element.setAttribute('content', themeColor));
}

function publish(nextMode, announce = true) {
  mode = validExplicit.has(nextMode) ? nextMode : 'system';
  resolved = mode === 'system' ? systemTheme() : mode;
  snapshot = { mode, resolved };
  applyTheme(resolved);
  try {
    if (mode === 'system') window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, mode);
  } catch { /* private mode is still fully functional */ }
  listeners.forEach((listener) => listener());
  if (announce && canUseDom) window.dispatchEvent(new CustomEvent('showscout:theme-change', { detail: { mode, resolved } }));
}

if (canUseDom) {
  applyTheme(resolved);
  window.addEventListener('storage', (event) => {
    if (event.key === KEY) publish(event.newValue || 'system', false);
  });
  const media = window.matchMedia?.('(prefers-color-scheme: dark)');
  media?.addEventListener?.('change', () => {
    if (mode === 'system') publish('system', false);
  });
}

export function useTheme() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => snapshot,
    () => ({ mode: 'system', resolved: 'dark' }),
  );
}
export function setThemeMode(nextMode) { publish(nextMode); }
export function toggleTheme() { publish(resolved === 'dark' ? 'light' : 'dark'); }
export function themeStorageKey() { return KEY; }
