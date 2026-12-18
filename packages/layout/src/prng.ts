/**
 * Deterministic PRNG (FNV-1a 32-bit string hash + Mulberry32) and stable float rounding.
 * Guarantees byte-identical layouts for identical (inputs, themePrefs, seed).
 */

export function hashSeed(seed: number | string): number {
  if (typeof seed === "number" && Number.isFinite(seed)) {
    return (Math.trunc(seed) ^ 0x9e3779b9) >>> 0;
  }
  const str = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export interface SeededRng {
  /** Uniform float in [0, 1) */
  next(): number;
  /** Uniform float in [min, max) */
  range(min: number, max: number): number;
  /** Uniform integer in [min, max] inclusive */
  int(min: number, max: number): number;
  /** Deterministic Fisher-Yates shuffle copy */
  shuffle<T>(items: readonly T[]): T[];
}

export function createRng(seed: number | string): SeededRng {
  let state = hashSeed(seed) || 0x1a2b3c4d;

  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    range(min: number, max: number): number {
      return min + next() * (max - min);
    },
    int(min: number, max: number): number {
      const lo = Math.ceil(min);
      const hi = Math.floor(max);
      if (hi <= lo) return lo;
      return lo + Math.floor(next() * (hi - lo + 1));
    },
    shuffle<T>(items: readonly T[]): T[] {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(next() * (i + 1));
        const tmp = out[i]!;
        out[i] = out[j]!;
        out[j] = tmp;
      }
      return out;
    },
  };
}

/** Rounds floats to 1e-3 (millimeter precision) and normalizes -0 to 0 for deterministic JSON. */
export function round3(n: number): number {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? 0 : r;
}

/** Snaps room dimensions/coordinates cleanly to 0.2 m grid increments (matches occupancy grid). */
export function snapGrid(n: number): number {
  const s = Math.round(n * 5) / 5;
  return round3(s);
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
