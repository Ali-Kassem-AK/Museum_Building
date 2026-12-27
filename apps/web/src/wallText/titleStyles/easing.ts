/**
 * Shared motion curves & analytical damped spring (Section 1).
 * - enter  = cubic-bezier(.16, 1, .3, 1)
 * - write  = cubic-bezier(.45, .05, .35, 1)
 * - settle = damped spring, stiffness 120, damping 14
 */

export const CSS_EASE_ENTER = "cubic-bezier(0.16, 1, 0.3, 1)";
export const CSS_EASE_WRITE = "cubic-bezier(0.45, 0.05, 0.35, 1)";

function sampleCubicBezier(p1x: number, p1y: number, p2x: number, p2y: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;

  const cx = 3 * p1x;
  const bx = 3 * (p2x - p1x) - cx;
  const ax = 1 - cx - bx;

  const cy = 3 * p1y;
  const by = 3 * (p2y - p1y) - cy;
  const ay = 1 - cy - by;

  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleDX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;

  let t = x;
  for (let i = 0; i < 6; i += 1) {
    const dx = sampleDX(t);
    if (Math.abs(dx) < 1e-6) break;
    t -= (sampleX(t) - x) / dx;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  return sampleY(t);
}

export function easeEnter(t: number): number {
  return sampleCubicBezier(0.16, 1, 0.3, 1, t);
}

export function easeWrite(t: number): number {
  return sampleCubicBezier(0.45, 0.05, 0.35, 1, t);
}

/**
 * Analytical underdamped spring response y(tSec) from 0 -> 1.
 * Default stiffness = 120, damping = 14 (mass = 1).
 */
export function springSettle(tSec: number, stiffness = 120, damping = 14): number {
  if (tSec <= 0) return 0;
  if (tSec >= 2.4) return 1;
  const w0 = Math.sqrt(stiffness);
  const zeta = damping / (2 * w0);
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * w0 * tSec);
    return 1 - decay * (Math.cos(wd * tSec) + ((zeta * w0) / wd) * Math.sin(wd * tSec));
  }
  const decay = Math.exp(-w0 * tSec);
  return 1 - decay * (1 + w0 * tSec);
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
