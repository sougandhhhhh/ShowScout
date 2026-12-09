import React, { useEffect, useRef, useState } from 'react';
import { useTheme } from '../theme.js';

const TARGET_FPS_MS = 1000 / 30;
const DARK_SPACING = 28;
const LIGHT_SPACING = 20;
const LIGHT_ANGLE_PRIMARY = (15 * Math.PI) / 180;
const LIGHT_ANGLE_SECONDARY = (-25 * Math.PI) / 180;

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

function drawDotGridWave(ctx, width, height, t, dotColor, accentColor) {
  ctx.clearRect(0, 0, width, height);
  const cols = Math.ceil(width / DARK_SPACING) + 1;
  const rows = Math.ceil(height / DARK_SPACING) + 1;

  for (let row = 0; row < rows; row += 1) {
    const y = row * DARK_SPACING + DARK_SPACING * 0.5;
    for (let col = 0; col < cols; col += 1) {
      const x = col * DARK_SPACING + DARK_SPACING * 0.5;
      const w1 = Math.sin(x * 0.012 + y * 0.008 - t * 0.75);
      const w2 = Math.cos(x * 0.007 - y * 0.014 + t * 0.55);
      const energy = 0.5 + 0.5 * ((w1 + w2) * 0.5);
      const radius = 0.9 + energy * 1.9;

      ctx.globalAlpha = 0.25 + energy * 0.65;
      ctx.fillStyle = energy > 0.72 ? accentColor : dotColor;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function drawHalftoneField(ctx, width, height, t, color, angle, spacing, maxRadius, alphaScale) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const cx = width * 0.5;
  const cy = height * 0.5;
  const diag = Math.hypot(width, height);
  const half = Math.ceil(diag / 2 / spacing) + 1;

  ctx.fillStyle = color;
  for (let gy = -half; gy <= half; gy += 1) {
    const ly = gy * spacing;
    for (let gx = -half; gx <= half; gx += 1) {
      const lx = gx * spacing;
      const x = cx + lx * cos - ly * sin;
      const y = cy + lx * sin + ly * cos;
      if (x < -spacing || x > width + spacing || y < -spacing || y > height + spacing) continue;

      const f1 = Math.sin(x * 0.0065 + t * 0.38);
      const f2 = Math.cos(y * 0.0075 - t * 0.31);
      const f3 = Math.sin((x + y) * 0.0045 + t * 0.24);
      const lum = Math.max(0.08, Math.min(1, 0.45 + ((f1 + f2 + f3) / 3) * 0.48));
      const radius = maxRadius * Math.sqrt(lum);

      ctx.globalAlpha = alphaScale * (0.35 + lum * 0.65);
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function drawHalftone(ctx, width, height, t, inkColor, accentColor) {
  ctx.clearRect(0, 0, width, height);
  drawHalftoneField(ctx, width, height, t, inkColor, LIGHT_ANGLE_PRIMARY, LIGHT_SPACING, 4.2, 0.72);
  drawHalftoneField(ctx, width, height, t + 1.4, accentColor, LIGHT_ANGLE_SECONDARY, LIGHT_SPACING * 1.35, 2.5, 0.28);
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
      dot: readToken('--bg-dot', '#DCE5E2'),
      ink: readToken('--bg-ink', '#183335'),
      accent: readToken('--bg-accent-dot', '#B87352'),
    };

    const renderFrame = (timeMs) => {
      const t = reducedMotion ? 0 : timeMs * 0.001;
      if (resolved === 'dark') {
        drawDotGridWave(ctx, width, height, t, colors.dot, colors.accent);
      } else {
        drawHalftone(ctx, width, height, t, colors.ink, colors.accent);
      }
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
      document.removeEventListener('visibilitychange', onVisibility);
      motionQuery?.removeEventListener?.('change', onMotionChange);
    };
  }, [resolved, useCssFallback]);

  if (useCssFallback) {
    return <div className="themed-bg-fallback" aria-hidden="true" />;
  }

  return <canvas ref={canvasRef} className="themed-bg-canvas" aria-hidden="true" />;
}
