import { flushSync } from 'react-dom';
import { useSyncExternalStore } from 'react';

const KEY = 'showscout-theme';
const TRANSITION_DURATION = 340;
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
let transitionSequence = 0;
let activeTransition = null;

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
function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function originPoint(origin) {
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  if (origin && typeof origin.getBoundingClientRect === 'function') {
    const rect = origin.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      return {
        x: clamp(rect.left + rect.width / 2, 0, viewportWidth),
        y: clamp(rect.top + rect.height / 2, 0, viewportHeight),
      };
    }
  }
  if (origin && Number.isFinite(origin.x) && Number.isFinite(origin.y) && (origin.x > 0 || origin.y > 0)) {
    return {
      x: clamp(origin.x, 0, viewportWidth),
      y: clamp(origin.y, 0, viewportHeight),
    };
  }
  return { x: viewportWidth / 2, y: viewportHeight / 2 };
}

function coverageRadius(x, y) {
  const width = window.innerWidth;
  const height = window.innerHeight;
  return Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) + 2;
}

function cleanupTransition(id) {
  if (activeTransition?.id !== id) return;
  (window.clearTimeout ?? globalThis.clearTimeout)?.(activeTransition.timerId);
  activeTransition.animation?.cancel();
  activeTransition.transition?.skipTransition?.();
  activeTransition = null;
  document.documentElement.classList.remove('theme-vt');
}

function runTransition(apply, origin) {
  if (!canUseDom || document.hidden || typeof document.startViewTransition !== 'function' || prefersReducedMotion()) {
    if (activeTransition) cleanupTransition(activeTransition.id);
    apply();
    return null;
  }
  if (activeTransition) {
    cleanupTransition(activeTransition.id);
  }

  const { x, y } = originPoint(origin);
  const radius = coverageRadius(x, y);
  const root = document.documentElement;
  const id = ++transitionSequence;

  root.classList.add('theme-vt');
  const timerId = window.setTimeout(() => cleanupTransition(id), TRANSITION_DURATION + 250);
  activeTransition = { id, animation: null, transition: null, timerId };
  let transition;
  try {
    transition = document.startViewTransition(() => {
      flushSync(apply);
    });
    if (activeTransition?.id === id) activeTransition.transition = transition;
  } catch {
    cleanupTransition(id);
    apply();
    return null;
  }

  let viewTransitionFinished = false;
  let revealFinished = false;
  const finish = () => cleanupTransition(id);
  const finishWhenReady = () => {
    if (viewTransitionFinished && revealFinished) finish();
  };

  transition.ready.then(() => {
    if (activeTransition?.id !== id) return;
    activeTransition.animation = root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      {
        duration: TRANSITION_DURATION,
        easing: TRANSITION_EASING,
        fill: 'forwards',
        pseudoElement: '::view-transition-new(root)',
      },
    );
    return activeTransition.animation.finished;
  }).then(
    () => { revealFinished = true; finishWhenReady(); },
    () => { revealFinished = true; finishWhenReady(); },
  );

  transition.finished.then(
    () => { viewTransitionFinished = true; finishWhenReady(); },
    () => { viewTransitionFinished = true; finishWhenReady(); },
  );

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
function themeStorageKey() { return KEY; }
