/**
 * Quiet UI Feedback Utility — Procedural Web Audio Sounds & Haptics (Phase 10, Section 3).
 *
 * Preferences key: `om.feedback.v1` -> `{ version: 1, sounds: false, volume: 0.5, haptics: false }`.
 * - Both sounds and haptics default strictly OFF.
 * - Separate from museum music, footsteps, and LiveKit voice.
 * - Soft, woody, short procedural tones: sine/triangle, low-pass 3 kHz, peak -18 dBFS * volume.
 * - 300 ms cooldown, batch events play once, AudioContext resumes ONLY from user gesture,
 *   suspends when document is hidden, disposes cleanly on unmount.
 * - Haptics: never fires while walking, dragging, or hidden; disabled UI when `navigator.vibrate` missing.
 */

export const FEEDBACK_STORAGE_KEY = "om.feedback.v1";
export const CURRENT_FEEDBACK_VERSION = 1;
export const FEEDBACK_COOLDOWN_MS = 300;
/** -18 dBFS linear peak (~0.1259) multiplied by user volume (0..1). */
export const FEEDBACK_PEAK_GAIN = Math.pow(10, -18 / 20);
export const FEEDBACK_LOWPASS_HZ = 3000;

export type FeedbackSoundEvent =
  | "photos_chosen"
  | "uploads_complete"
  | "artwork_placed"
  | "published"
  | "link_shared"
  | "action_failed";

export type FeedbackHapticPattern = "select" | "place" | "success" | "error";

export const HAPTIC_PATTERNS: Readonly<Record<FeedbackHapticPattern, number | readonly number[]>> = {
  select: 10,
  place: 15,
  success: [15, 60, 15],
  error: [30, 50, 30],
};

export interface FeedbackPreferences {
  version: number;
  sounds: boolean;
  volume: number;
  haptics: boolean;
}

let memoryFallbackPrefs: FeedbackPreferences | null = null;
const prefListeners = new Set<() => void>();

let sharedAudioCtx: AudioContext | null = null;
let sharedFilter: BiquadFilterNode | null = null;
let lastSoundPlayedAt = 0;
let visibilityBound = false;

export function createDefaultFeedbackPreferences(): FeedbackPreferences {
  return {
    version: CURRENT_FEEDBACK_VERSION,
    sounds: false,
    volume: 0.5,
    haptics: false,
  };
}

function clampVolume(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return 0.5;
  return Math.max(0, Math.min(1, Math.round(v * 100) / 100));
}

export function parseFeedbackPreferences(raw: string | null): FeedbackPreferences {
  if (!raw) return createDefaultFeedbackPreferences();
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return createDefaultFeedbackPreferences();
    const obj = parsed as Record<string, unknown>;
    return {
      version: CURRENT_FEEDBACK_VERSION,
      sounds: typeof obj.sounds === "boolean" ? obj.sounds : false,
      volume: clampVolume(obj.volume),
      haptics: typeof obj.haptics === "boolean" ? obj.haptics : false,
    };
  } catch {
    return createDefaultFeedbackPreferences();
  }
}

export function loadFeedbackPreferences(): FeedbackPreferences {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = window.localStorage.getItem(FEEDBACK_STORAGE_KEY);
      return parseFeedbackPreferences(raw);
    }
  } catch {
    // Fall back to in-memory
  }
  if (!memoryFallbackPrefs) {
    memoryFallbackPrefs = createDefaultFeedbackPreferences();
  }
  return memoryFallbackPrefs;
}

export function saveFeedbackPreferences(patch: Partial<Omit<FeedbackPreferences, "version">>): FeedbackPreferences {
  const current = loadFeedbackPreferences();
  const next: FeedbackPreferences = {
    version: CURRENT_FEEDBACK_VERSION,
    sounds: typeof patch.sounds === "boolean" ? patch.sounds : current.sounds,
    volume: patch.volume !== undefined ? clampVolume(patch.volume) : current.volume,
    haptics: typeof patch.haptics === "boolean" ? patch.haptics : current.haptics,
  };
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(next));
      memoryFallbackPrefs = null;
    } else {
      memoryFallbackPrefs = next;
    }
  } catch {
    memoryFallbackPrefs = next;
  }
  for (const fn of prefListeners) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
  return next;
}

export function subscribeFeedbackPreferences(listener: () => void): () => void {
  prefListeners.add(listener);
  return () => {
    prefListeners.delete(listener);
  };
}

export function isHapticsSupported(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
}

function isDocumentHidden(): boolean {
  return typeof document !== "undefined" && document.hidden === true;
}

function handleVisibilityChange(): void {
  if (!sharedAudioCtx) return;
  if (isDocumentHidden()) {
    void sharedAudioCtx.suspend?.().catch(() => {});
  }
}

function ensureVisibilityListener(): void {
  if (visibilityBound || typeof document === "undefined") return;
  document.addEventListener("visibilitychange", handleVisibilityChange);
  visibilityBound = true;
}

function getOrCreateAudioNodes(): { ctx: AudioContext; destination: AudioNode } | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
    try {
      sharedAudioCtx = new Ctor();
      const filter = sharedAudioCtx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = FEEDBACK_LOWPASS_HZ;
      filter.connect(sharedAudioCtx.destination);
      sharedFilter = filter;
      ensureVisibilityListener();
    } catch {
      sharedAudioCtx = null;
      sharedFilter = null;
      return null;
    }
  }
  if (!sharedFilter) return null;
  return { ctx: sharedAudioCtx, destination: sharedFilter };
}

/** Resume the UI feedback AudioContext strictly inside a user gesture handler. */
export function unlockFeedbackAudioFromGesture(): void {
  const prefs = loadFeedbackPreferences();
  if (!prefs.sounds || isDocumentHidden()) return;
  const nodes = getOrCreateAudioNodes();
  if (!nodes) return;
  if (nodes.ctx.state === "suspended") {
    void nodes.ctx.resume?.().catch(() => {});
  }
}

function scheduleTone(
  ctx: AudioContext,
  destination: AudioNode,
  type: "sine" | "triangle",
  freqHz: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number,
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqHz, now);

  // Soft woody envelope: fast 4ms attack, gentle exponential decay
  const attackEnd = now + Math.min(0.006, durationSec * 0.25);
  const stopAt = now + durationSec;
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), attackEnd);
  gain.gain.exponentialRampToValueAtTime(0.0001, stopAt);

  osc.connect(gain);
  gain.connect(destination);
  osc.start(now);
  osc.stop(stopAt + 0.005);
}

function scheduleNoiseTap(
  ctx: AudioContext,
  destination: AudioNode,
  durationSec: number,
  peakGain: number,
): void {
  const now = ctx.currentTime;
  const sampleRate = ctx.sampleRate || 44100;
  const frameCount = Math.max(64, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, frameCount, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frameCount; i += 1) {
    // Deterministic woody decay tap
    const env = Math.pow(1 - i / frameCount, 2.2);
    data[i] = (Math.sin(i * 0.41) * 0.5 + (Math.random() * 2 - 1) * 0.5) * env;
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = "bandpass";
  bandpass.frequency.setValueAtTime(920, now);
  bandpass.Q.setValueAtTime(1.4, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(Math.max(0.0002, peakGain), now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  source.connect(bandpass);
  bandpass.connect(gain);
  gain.connect(destination);
  source.start(now);
  source.stop(now + durationSec + 0.005);
}

/**
 * Plays one of the 6 permitted quiet UI sounds when preferences.sounds is true.
 * Returns true if scheduled, false if muted, hidden, on cooldown, or unsupported.
 */
export function playFeedbackSound(
  event: FeedbackSoundEvent,
  options: { fromGesture?: boolean; nowMs?: number } = {},
): boolean {
  const prefs = loadFeedbackPreferences();
  if (!prefs.sounds || prefs.volume <= 0 || isDocumentHidden()) return false;

  const nowMs = options.nowMs ?? Date.now();
  if (nowMs - lastSoundPlayedAt < FEEDBACK_COOLDOWN_MS) return false;

  const nodes = getOrCreateAudioNodes();
  if (!nodes) return false;

  if (nodes.ctx.state === "suspended") {
    if (!options.fromGesture) return false;
    void nodes.ctx.resume?.().catch(() => {});
  }

  const peak = FEEDBACK_PEAK_GAIN * prefs.volume;
  lastSoundPlayedAt = nowMs;

  switch (event) {
    case "photos_chosen":
      scheduleTone(nodes.ctx, nodes.destination, "sine", 523, 0, 0.06, peak);
      break;
    case "uploads_complete":
      scheduleTone(nodes.ctx, nodes.destination, "triangle", 523, 0, 0.07, peak);
      scheduleTone(nodes.ctx, nodes.destination, "triangle", 659, 0.075, 0.07, peak);
      break;
    case "artwork_placed":
      scheduleNoiseTap(nodes.ctx, nodes.destination, 0.03, peak);
      break;
    case "published":
      scheduleTone(nodes.ctx, nodes.destination, "triangle", 392, 0, 0.09, peak);
      scheduleTone(nodes.ctx, nodes.destination, "triangle", 523, 0.13, 0.09, peak);
      scheduleTone(nodes.ctx, nodes.destination, "triangle", 659, 0.26, 0.09, peak);
      break;
    case "link_shared":
      scheduleTone(nodes.ctx, nodes.destination, "sine", 659, 0, 0.05, peak);
      scheduleTone(nodes.ctx, nodes.destination, "sine", 784, 0.06, 0.05, peak);
      break;
    case "action_failed":
      scheduleTone(nodes.ctx, nodes.destination, "triangle", 220, 0, 0.12, peak);
      break;
  }

  return true;
}

/**
 * Triggers a quiet haptic pattern if enabled, supported, visible, and not walking/dragging.
 * Note: `navigator.vibrate` returning true does not prove hardware vibration occurred.
 */
export function triggerHaptic(
  pattern: FeedbackHapticPattern,
  context: { isWalking?: boolean; isDragging?: boolean } = {},
): boolean {
  const prefs = loadFeedbackPreferences();
  if (!prefs.haptics) return false;
  if (isDocumentHidden() || context.isWalking || context.isDragging) return false;
  if (!isHapticsSupported()) return false;
  try {
    const raw = HAPTIC_PATTERNS[pattern];
    const arg = typeof raw === "number" ? raw : [...raw];
    return Boolean(navigator.vibrate(arg));
  } catch {
    return false;
  }
}

/** Suspend & close the UI feedback AudioContext cleanly on unmount. */
export function disposeFeedbackAudio(): void {
  if (visibilityBound && typeof document !== "undefined") {
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    visibilityBound = false;
  }
  if (sharedAudioCtx) {
    const ctx = sharedAudioCtx;
    sharedAudioCtx = null;
    sharedFilter = null;
    void ctx.close?.().catch(() => {});
  }
}

/** Test-only reset for unit test isolation. */
export function _resetFeedbackForTests(): void {
  disposeFeedbackAudio();
  memoryFallbackPrefs = null;
  lastSoundPlayedAt = 0;
}
