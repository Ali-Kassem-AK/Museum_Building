import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FEEDBACK_LOWPASS_HZ,
  FEEDBACK_PEAK_GAIN,
  FEEDBACK_STORAGE_KEY,
  HAPTIC_PATTERNS,
  _resetFeedbackForTests,
  disposeFeedbackAudio,
  isHapticsSupported,
  loadFeedbackPreferences,
  playFeedbackSound,
  saveFeedbackPreferences,
  triggerHaptic,
} from "../src/lib/feedback.js";

function createMockAudioContextClass() {
  const calls = {
    created: 0,
    resumed: 0,
    suspended: 0,
    closed: 0,
    oscillators: [] as Array<{ type: string; freq: number }>,
    bufferSources: 0,
    lowpassFreq: 0,
    peakGains: [] as number[],
  };

  class MockAudioContext {
    state: AudioContextState = "suspended";
    currentTime = 1.0;
    sampleRate = 44100;
    destination = {};
    constructor() {
      calls.created += 1;
    }
    resume = vi.fn(async () => {
      calls.resumed += 1;
      this.state = "running";
    });
    suspend = vi.fn(async () => {
      calls.suspended += 1;
      this.state = "suspended";
    });
    close = vi.fn(async () => {
      calls.closed += 1;
      this.state = "closed";
    });
    createBiquadFilter() {
      const node = {
        type: "lowpass",
        frequency: {
          value: 0,
          setValueAtTime: (v: number) => {
            node.frequency.value = v;
          },
        },
        Q: { setValueAtTime: vi.fn() },
        connect: vi.fn(() => {
          if (node.type === "lowpass" && node.frequency.value > 0) {
            calls.lowpassFreq = node.frequency.value;
          }
        }),
      };
      return node;
    }
    createOscillator() {
      const rec = { type: "sine", freq: 0 };
      calls.oscillators.push(rec);
      return {
        get type() {
          return rec.type;
        },
        set type(v: string) {
          rec.type = v;
        },
        frequency: {
          setValueAtTime: (f: number) => {
            rec.freq = f;
          },
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime: vi.fn((val: number) => {
            if (val > 0.001) calls.peakGains.push(val);
          }),
          linearRampToValueAtTime: vi.fn((val: number) => {
            calls.peakGains.push(val);
          }),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      };
    }
    createBuffer(_ch: number, len: number) {
      const data = new Float32Array(len);
      return { getChannelData: () => data };
    }
    createBufferSource() {
      calls.bufferSources += 1;
      return {
        buffer: null,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
    }
  }

  return { MockAudioContext, calls };
}

function installBrowserEnv() {
  const store = new Map<string, string>();
  const visListeners = new Set<() => void>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
  };
  const mockDoc = {
    hidden: false,
    addEventListener: (_evt: string, fn: () => void) => visListeners.add(fn),
    removeEventListener: (_evt: string, fn: () => void) => visListeners.delete(fn),
    dispatchVisibility: () => {
      for (const fn of visListeners) fn();
    },
  };
  const mockWin: Record<string, unknown> = {
    localStorage: mockStorage,
    AudioContext: undefined,
  };
  const mockNav: Record<string, unknown> = {
    vibrate: undefined,
  };
  Object.defineProperty(globalThis, "window", { value: mockWin, configurable: true, writable: true });
  Object.defineProperty(globalThis, "document", { value: mockDoc, configurable: true, writable: true });
  Object.defineProperty(globalThis, "navigator", { value: mockNav, configurable: true, writable: true });
  return { mockStorage, mockDoc, mockWin, mockNav };
}

describe("Phase 10 — Feedback Sounds & Haptics (`om.feedback.v1`)", () => {
  let env: ReturnType<typeof installBrowserEnv>;

  beforeEach(() => {
    env = installBrowserEnv();
    _resetFeedbackForTests();
  });

  afterEach(() => {
    _resetFeedbackForTests();
    vi.restoreAllMocks();
  });

  it("defaults sounds and haptics strictly OFF and persists preferences under om.feedback.v1", () => {
    const def = loadFeedbackPreferences();
    expect(def).toEqual({ version: 1, sounds: false, volume: 0.5, haptics: false });

    saveFeedbackPreferences({ sounds: true, volume: 0.8, haptics: true });
    const raw = env.mockStorage.getItem(FEEDBACK_STORAGE_KEY);
    expect(JSON.parse(raw!)).toEqual({ version: 1, sounds: true, volume: 0.8, haptics: true });
    expect(loadFeedbackPreferences().volume).toBe(0.8);
  });

  it("respects default OFF, gesture-only resume, 300ms cooldown, low-pass 3 kHz, -18 dBFS peak, hidden suspend, and disposal", () => {
    const { MockAudioContext, calls } = createMockAudioContextClass();
    env.mockWin.AudioContext = MockAudioContext;

    expect(playFeedbackSound("photos_chosen", { fromGesture: true, nowMs: 1000 })).toBe(false);
    expect(calls.created).toBe(0);

    saveFeedbackPreferences({ sounds: true, volume: 0.5 });

    expect(playFeedbackSound("photos_chosen", { fromGesture: false, nowMs: 1000 })).toBe(false);
    expect(calls.resumed).toBe(0);

    expect(playFeedbackSound("photos_chosen", { fromGesture: true, nowMs: 1000 })).toBe(true);
    expect(calls.resumed).toBe(1);
    expect(calls.lowpassFreq).toBe(FEEDBACK_LOWPASS_HZ);
    expect(calls.oscillators[0]).toEqual({ type: "sine", freq: 523 });
    expect(calls.peakGains[0]).toBeCloseTo(FEEDBACK_PEAK_GAIN * 0.5, 4);

    // Within 300ms cooldown -> blocked
    expect(playFeedbackSound("uploads_complete", { fromGesture: true, nowMs: 1150 })).toBe(false);

    // All remaining event recipes after cooldown
    expect(playFeedbackSound("uploads_complete", { fromGesture: true, nowMs: 1400 })).toBe(true);
    expect(playFeedbackSound("artwork_placed", { fromGesture: true, nowMs: 1800 })).toBe(true);
    expect(calls.bufferSources).toBe(1);
    expect(playFeedbackSound("published", { fromGesture: true, nowMs: 2200 })).toBe(true);
    expect(playFeedbackSound("link_shared", { fromGesture: true, nowMs: 2600 })).toBe(true);
    expect(playFeedbackSound("action_failed", { fromGesture: true, nowMs: 3000 })).toBe(true);

    // Hidden tab -> suspends & blocks
    env.mockDoc.hidden = true;
    env.mockDoc.dispatchVisibility();
    expect(calls.suspended).toBe(1);
    expect(playFeedbackSound("photos_chosen", { fromGesture: true, nowMs: 3500 })).toBe(false);
    env.mockDoc.hidden = false;

    disposeFeedbackAudio();
    expect(calls.closed).toBe(1);
  });

  it("gates haptics by preference, support, visibility, walking, and dragging", () => {
    const vibrateMock = vi.fn(() => true);
    env.mockNav.vibrate = vibrateMock;

    expect(isHapticsSupported()).toBe(true);
    expect(triggerHaptic("select")).toBe(false);
    expect(vibrateMock).not.toHaveBeenCalled();

    saveFeedbackPreferences({ haptics: true });
    expect(triggerHaptic("select")).toBe(true);
    expect(vibrateMock).toHaveBeenLastCalledWith(HAPTIC_PATTERNS.select);

    expect(triggerHaptic("place")).toBe(true);
    expect(vibrateMock).toHaveBeenLastCalledWith(HAPTIC_PATTERNS.place);

    expect(triggerHaptic("success")).toBe(true);
    expect(vibrateMock).toHaveBeenLastCalledWith([15, 60, 15]);

    expect(triggerHaptic("error")).toBe(true);
    expect(vibrateMock).toHaveBeenLastCalledWith([30, 50, 30]);

    expect(triggerHaptic("select", { isWalking: true })).toBe(false);
    expect(triggerHaptic("place", { isDragging: true })).toBe(false);
    env.mockDoc.hidden = true;
    expect(triggerHaptic("success")).toBe(false);
    env.mockDoc.hidden = false;

    env.mockNav.vibrate = undefined;
    expect(isHapticsSupported()).toBe(false);
    expect(triggerHaptic("select")).toBe(false);
  });
});
