import { afterEach, describe, expect, it, vi } from 'vitest';

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

describe('theme transition cleanup', () => {
  afterEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  it('keeps transition styles disabled until both the reveal and view transition finish', async () => {
    const ready = deferred();
    const viewTransitionFinished = deferred();
    const revealFinished = deferred();
    const classes = new Set();
    const animation = { finished: revealFinished.promise, cancel: vi.fn() };
    const root = {
      dataset: {},
      style: {},
      classList: {
        add: (value) => classes.add(value),
        remove: (value) => classes.delete(value),
        contains: (value) => classes.has(value),
      },
      animate: vi.fn(() => animation),
    };
    const window = {
      innerWidth: 1000,
      innerHeight: 800,
      localStorage: { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() },
      matchMedia: () => ({ matches: false, addEventListener: vi.fn() }),
      addEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
      setTimeout: vi.fn(),
    };
    const document = {
      documentElement: root,
      querySelectorAll: () => [],
      startViewTransition: vi.fn(() => ({
        ready: ready.promise,
        finished: viewTransitionFinished.promise,
      })),
    };

    vi.stubGlobal('window', window);
    vi.stubGlobal('document', document);
    vi.resetModules();
    const { toggleTheme } = await import('./theme.js');

    toggleTheme({ x: 100, y: 100 });
    ready.resolve();
    await Promise.resolve();
    await Promise.resolve();
    viewTransitionFinished.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(root.classList.contains('theme-vt')).toBe(true);

    revealFinished.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(root.classList.contains('theme-vt')).toBe(false);
    expect(animation.cancel).toHaveBeenCalledOnce();
  });
});
