import React, { useEffect, useRef, useState } from 'react';
import { useTheme } from '../theme.js';

const TARGET_FPS_MS = 1000 / 30;
const GRID_SPACING = 28;

export function isLowEndDevice(nav = typeof navigator !== 'undefined' ? navigator : undefined) {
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

function drawDotGridWave(ctx, width, height, t, scrollY, dotColor, accentColor) {
  ctx.clearRect(0, 0, width, height);
  const cols = Math.ceil(width / GRID_SPACING) + 1;
  const rows = Math.ceil(height / GRID_SPACING) + 1;
  const offsetY = scrollY % GRID_SPACING;

  for (let row = -1; row < rows; row += 1) {
    const y = row * GRID_SPACING + GRID_SPACING * 0.5 - offsetY;
    const worldY = y + scrollY;
    for (let col = 0; col < cols; col += 1) {
      const x = col * GRID_SPACING + GRID_SPACING * 0.5;
      const w1 = Math.sin(x * 0.012 + worldY * 0.008 - t * 0.75);
      const w2 = Math.cos(x * 0.007 - worldY * 0.014 + t * 0.55);
      const energy = 0.5 + 0.5 * ((w1 + w2) * 0.5);
      const radius = 0.9 + energy * 1.85;

      ctx.globalAlpha = 0.25 + energy * 0.65;
      ctx.fillStyle = energy > 0.72 ? accentColor : dotColor;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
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
    let isVisible = true;
    let isHidden = document.hidden;
    let rafId = 0;
    let resizeTimer = 0;
    let lastFrameTime = 0;
    let width = 0;
    let height = 0;

    const colors = {
      dot: readToken('--bg-dot', resolved === 'dark' ? '#DCE5E2' : '#183335'),
      accent: readToken('--bg-accent-dot', resolved === 'dark' ? '#B87352' : '#8F5338'),
    };

    const renderFrame = (timeMs) => {
      const t = reducedMotion ? 0 : timeMs * 0.001;
      const scrollY = typeof window !== 'undefined' ? window.scrollY || 0 : 0;
      drawDotGridWave(ctx, width, height, t, scrollY, colors.dot, colors.accent);
    };

    const sizeCanvas = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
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
      if (reducedMotion || isHidden || !isVisible) {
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
      if (reducedMotion || isHidden || !isVisible || rafId) return;
      lastFrameTime = 0;
      rafId = window.requestAnimationFrame(tick);
    };

    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(sizeCanvas, 150);
    };

    const onScroll = () => {
      if (reducedMotion) renderFrame(0);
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

    sizeCanvas();
    observer?.observe(canvas);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    motionQuery?.addEventListener?.('change', onMotionChange);

    if (!reducedMotion && !isHidden && isVisible) {
      startLoop();
    }

    return () => {
      stopLoop();
      window.clearTimeout(resizeTimer);
      observer?.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onVisibility);
      motionQuery?.removeEventListener?.('change', onMotionChange);
    };
  }, [resolved, useCssFallback]);

  if (useCssFallback) {
    return <div className="themed-bg-fallback" aria-hidden="true" />;
  }

  return <canvas ref={canvasRef} className="themed-bg-canvas" aria-hidden="true" />;
}
