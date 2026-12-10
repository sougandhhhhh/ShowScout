import React, { useEffect, useRef, useState } from 'react';
import { useTheme } from '../theme.js';

const TARGET_FPS_MS = 1000 / 30;
const GRID_SPACING = 28;
const HALFTONE_SPACING = 18;
const MOBILE_BREAKPOINT = 768;
const DARK_ALPHAS = [0.28, 0.48, 0.68, 0.86];
const LIGHT_ALPHAS = [0.24, 0.34, 0.45, 0.56];

function isLowEndDevice(nav = typeof navigator !== 'undefined' ? navigator : undefined) {
  if (!nav) return false;
  const cores = nav.hardwareConcurrency;
  const mem = nav.deviceMemory;
  return (typeof cores === 'number' && cores <= 4) || (typeof mem === 'number' && mem <= 2);
}

function readToken(name, fallback) {
  if (typeof document === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function fillBuckets(ctx, buckets, baseColor, accentColor, alphas) {
  const bucketCount = alphas.length;
  for (let i = 0; i < buckets.length; i += 1) {
    const pts = buckets[i];
    if (pts.length === 0) continue;
    const isAccent = i >= bucketCount;
    const alphaIdx = isAccent ? i - bucketCount : i;
    ctx.globalAlpha = alphas[alphaIdx];
    ctx.fillStyle = isAccent ? accentColor : baseColor;
    ctx.beginPath();
    for (let j = 0; j < pts.length; j += 3) {
      const x = pts[j];
      const y = pts[j + 1];
      const r = pts[j + 2];
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawDotGridWave(ctx, width, height, t, scrollY, dotColor, accentColor) {
  ctx.clearRect(0, 0, width, height);
  const cols = Math.ceil(width / GRID_SPACING) + 1;
  const rows = Math.ceil(height / GRID_SPACING) + 1;
  const offsetY = scrollY % GRID_SPACING;
  const bucketCount = DARK_ALPHAS.length;
  const buckets = Array.from({ length: bucketCount * 2 }, () => []);

  for (let row = -1; row < rows; row += 1) {
    const y = row * GRID_SPACING + GRID_SPACING * 0.5 - offsetY;
    if (y < -GRID_SPACING || y > height + GRID_SPACING) continue;
    const worldY = y + scrollY;
    for (let col = 0; col < cols; col += 1) {
      const x = col * GRID_SPACING + GRID_SPACING * 0.5;
      if (x > width + GRID_SPACING) continue;
      const w1 = Math.sin(x * 0.012 + worldY * 0.008 - t * 0.75);
      const w2 = Math.cos(x * 0.007 - worldY * 0.014 + t * 0.55);
      const energy = 0.5 + 0.5 * ((w1 + w2) * 0.5);
      const radius = 0.9 + energy * 1.85;
      const bucket = Math.min(bucketCount - 1, Math.floor(energy * bucketCount));
      const idx = energy > 0.72 ? bucket + bucketCount : bucket;
      buckets[idx].push(x, y, radius);
    }
  }

  fillBuckets(ctx, buckets, dotColor, accentColor, DARK_ALPHAS);
}

function drawHalftone(ctx, width, height, t, scrollY, inkColor, accentColor) {
  ctx.clearRect(0, 0, width, height);
  const angle = (15 * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const cx = width * 0.5;
  const cy = height * 0.5;

  // Tight rotated bounding box for the visible viewport [0..width, 0..height]
  const corners = [
    [-cx, -cy],
    [width - cx, -cy],
    [-cx, height - cy],
    [width - cx, height - cy],
  ];
  let minGx = Infinity;
  let maxGx = -Infinity;
  let minGy = Infinity;
  let maxGy = -Infinity;
  for (const [dx, dy] of corners) {
    const gx = dx * cos + dy * sin;
    const gy = -dx * sin + dy * cos;
    if (gx < minGx) minGx = gx;
    if (gx > maxGx) maxGx = gx;
    if (gy < minGy) minGy = gy;
    if (gy > maxGy) maxGy = gy;
  }

  const startGy = Math.floor((minGy - HALFTONE_SPACING) / HALFTONE_SPACING) * HALFTONE_SPACING;
  const endGy = Math.ceil((maxGy + HALFTONE_SPACING) / HALFTONE_SPACING) * HALFTONE_SPACING;
  const startGx = Math.floor((minGx - HALFTONE_SPACING) / HALFTONE_SPACING) * HALFTONE_SPACING;
  const endGx = Math.ceil((maxGx + HALFTONE_SPACING) / HALFTONE_SPACING) * HALFTONE_SPACING;

  const bucketCount = LIGHT_ALPHAS.length;
  const buckets = Array.from({ length: bucketCount * 2 }, () => []);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  for (let gy = startGy; gy <= endGy; gy += HALFTONE_SPACING) {
    for (let gx = startGx; gx <= endGx; gx += HALFTONE_SPACING) {
      const vx = cx + gx * cos - gy * sin;
      const vy = cy + gx * sin + gy * cos;
      if (vx < -HALFTONE_SPACING || vx > width + HALFTONE_SPACING || vy < -HALFTONE_SPACING || vy > height + HALFTONE_SPACING) {
        continue;
      }

      const wy = vy + scrollY;
      const f1 = Math.sin(vx * 0.0045 + wy * 0.0035 - t * 0.35);
      const f2 = Math.cos(vx * 0.003 - wy * 0.005 + t * 0.25);
      const field = 0.5 + 0.5 * ((f1 + f2) * 0.5);
      const area = 0.12 + field * 0.72;
      const radius = 0.75 + Math.sqrt(area) * 2.15;
      const bucket = Math.min(bucketCount - 1, Math.floor(field * bucketCount));
      const idx = field > 0.78 ? bucket + bucketCount : bucket;
      buckets[idx].push(gx, gy, radius);
    }
  }

  fillBuckets(ctx, buckets, inkColor, accentColor, LIGHT_ALPHAS);
  ctx.restore();
}

export function ThemedBackground() {
  const { resolved } = useTheme();
  const canvasRef = useRef(null);
  const [useCssFallback, setUseCssFallback] = useState(() => isLowEndDevice());

  useEffect(() => {
    if (useCssFallback) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setUseCssFallback(true);
      return undefined;
    }

    const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let reducedMotion = Boolean(motionQuery?.matches);
    let isMobile = window.innerWidth < MOBILE_BREAKPOINT;
    let isVisible = true;
    let isHidden = document.hidden;
    let disposed = false;
    let rafId = 0;
    let resizeTimer = 0;
    let idleId = 0;
    let idleTimeout = 0;
    let lastFrameTime = 0;
    let width = 0;
    let height = 0;

    let colors = null;
    const getColors = () => {
      if (!colors) {
        colors = {
          dot: readToken('--bg-dot', resolved === 'dark' ? '#DCE5E2' : '#183335'),
          ink: readToken('--bg-ink', resolved === 'dark' ? '#DCE5E2' : '#183335'),
          accent: readToken('--bg-accent-dot', resolved === 'dark' ? '#B87352' : '#8F5338'),
        };
      }
      return colors;
    };

    const canAnimate = () => !disposed && !reducedMotion && !isMobile && !isHidden && isVisible;

    const renderFrame = (timeMs) => {
      if (disposed || width <= 0 || height <= 0) return;
      const palette = getColors();
      const t = reducedMotion || isMobile ? 0 : timeMs * 0.001;
      const scrollY = typeof window !== 'undefined' ? window.scrollY || 0 : 0;
      const drawHeight = Math.min(height, Math.ceil(height * 0.75));
      if (resolved === 'dark') {
        drawDotGridWave(ctx, width, drawHeight, t, scrollY, palette.dot, palette.accent);
      } else {
        drawHalftone(ctx, width, drawHeight, t, scrollY, palette.ink, palette.accent);
      }
    };

    const sizeCanvas = () => {
      isMobile = window.innerWidth < MOBILE_BREAKPOINT;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderFrame(performance.now());
    };

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const tick = (now) => {
      if (!canAnimate()) {
        rafId = 0;
        return;
      }
      if (now - lastFrameTime >= TARGET_FPS_MS) {
        lastFrameTime = now;
        renderFrame(now);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (!canAnimate() || rafId) return;
      lastFrameTime = 0;
      rafId = window.requestAnimationFrame(tick);
    };

    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        sizeCanvas();
        if (canAnimate()) startLoop();
        else stopLoop();
      }, 150);
    };

    const onVisibility = () => {
      isHidden = document.hidden;
      if (isHidden) stopLoop();
      else startLoop();
    };

    const onMotionChange = () => {
      reducedMotion = Boolean(motionQuery?.matches);
      if (reducedMotion) {
        stopLoop();
        renderFrame(0);
      } else {
        startLoop();
      }
    };

    const observer = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver((entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
        if (isVisible) startLoop();
        else stopLoop();
      })
      : null;

    const initDesktop = () => {
      if (disposed) return;
      sizeCanvas();
      startLoop();
    };

    const initStatic = () => {
      if (disposed) return;
      if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(() => {
          if (!disposed) sizeCanvas();
        });
      } else {
        idleTimeout = window.setTimeout(() => {
          if (!disposed) sizeCanvas();
        }, 50);
      }
    };

    const onLoad = () => {
      if (disposed) return;
      if (isMobile || reducedMotion) initStatic();
      else initDesktop();
    };

    observer?.observe(canvas);
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);
    motionQuery?.addEventListener?.('change', onMotionChange);

    if (document.readyState === 'complete') {
      if (isMobile || reducedMotion) initStatic();
      else idleTimeout = window.setTimeout(initDesktop, 0);
    } else {
      window.addEventListener('load', onLoad, { once: true });
    }

    return () => {
      disposed = true;
      stopLoop();
      window.clearTimeout(resizeTimer);
      window.clearTimeout(idleTimeout);
      if (idleId && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      window.removeEventListener('load', onLoad);
      observer?.disconnect();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      motionQuery?.removeEventListener?.('change', onMotionChange);
    };
  }, [resolved, useCssFallback]);

  if (useCssFallback) {
    return <div className="themed-bg-fallback" aria-hidden="true" />;
  }

  return <canvas ref={canvasRef} className="themed-bg-canvas" aria-hidden="true" />;
}
