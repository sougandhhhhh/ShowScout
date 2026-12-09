import { flushSync } from 'react-dom';
import { useSyncExternalStore } from 'react';

const KEY = 'showscout-theme';
const TRANSITION_DURATION = 600;
const TRANSITION_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const listeners = new Set();
const validExplicit = new Set(['light', 'dark']);
const canUseDom = typeof window !== 'undefined';

function systemTheme() {
  if (!canUseDom || !window.matchMedia) return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function prefersReducedMotion() {
  return Boolean(canUseDom && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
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
let transitioning = false;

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

/**
 * The reveal grows from the toggle. Accepts the clicked element or a point.
 */
function originPoint(origin) {
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  if (origin && typeof origin.getBoundingClientRect === 'function') {
    const rect = origin.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }
  if (origin && Number.isFinite(origin.x) && Number.isFinite(origin.y)) {
    return { x: origin.x, y: origin.y };
  }
  return { x: viewportWidth / 2, y: viewportHeight / 2 };
}

function coverageRadius(x, y) {
  const width = window.innerWidth;
  const height = window.innerHeight;
  return Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) + 2;
}

function cleanupTransition() {
  transitioning = false;
  document.documentElement.classList.remove('theme-vt');
}

function runTransition(apply, origin) {
  if (!canUseDom || typeof document.startViewTransition !== 'function' || prefersReducedMotion()) {
    apply();
    return null;
  }
  if (transitioning) {
    // A reveal is already on screen. Apply at once so state stays truthful.
    apply();
    return null;
  }

  const { x, y } = originPoint(origin);
  const radius = coverageRadius(x, y);
  const root = document.documentElement;

  root.classList.add('theme-vt');
  let transition;
  try {
    transition = document.startViewTransition(() => {
      flushSync(apply);
    });
  } catch {
    cleanupTransition();
    apply();
    return null;
  }

  transitioning = true;
  const finish = () => cleanupTransition();

  transition.ready.then(() => {
    root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      {
        duration: TRANSITION_DURATION,
        easing: TRANSITION_EASING,
        pseudoElement: '::view-transition-new(root)',
        fill: 'forwards',
      },
    );
  }).catch(finish);

  transition.finished.then(finish, finish);

  // Safety net: never leave the page stuck if a transition stalls.
  window.setTimeout(() => { if (transitioning) finish(); }, TRANSITION_DURATION + 900);

  return transition;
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
export function setThemeMode(nextMode, origin) {
  runTransition(() => publish(nextMode), origin);
}
export function toggleTheme(origin) {
  runTransition(() => publish(resolved === 'dark' ? 'light' : 'dark'), origin);
}
export function themeStorageKey() { return KEY; }
