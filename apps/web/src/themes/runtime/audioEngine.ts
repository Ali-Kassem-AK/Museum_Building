import type { FootstepStyle, ThemeAudioRecipe } from "@our-museum/shared";

/**
 * Phase 9 Declarative WebAudio Synthesizer & Theme Soundscape Engine (Section 4).
 *
 * Rules enforced:
 * - Synthesizes soundscapes purely from a pack's declarative `audio.recipe`
 *   (drone, noise bed, sequenced tones, rare environmental events, theme footsteps).
 * - One active theme loop at a time with 1.5 s smooth crossfade on theme change.
 * - Starts ONLY after an explicit user gesture (`unlock()`).
 * - Default volume low (0.35), remembered mute & volume slider (`localStorage`).
 * - Ducks to 30% while voice chat is active (`setVoiceDucking(true)`).
 * - Suspends automatically when tab is hidden (`setTabHidden(true)`).
 * - Fully disposes all oscillators, timers, buffers, and AudioContext on scene destroy.
 */

export const AUDIO_PREFS_STORAGE_KEY = "om_audio_prefs_v1";
export const THEME_AUDIO_CROSSFADE_SEC = 1.5;
export const VOICE_DUCK_FACTOR = 0.3;

export interface StoredAudioPrefs {
  muted: boolean;
  volume: number; // 0..1
}

export function loadAudioPrefs(): StoredAudioPrefs {
  if (typeof window === "undefined") return { muted: false, volume: 0.35 };
  try {
    const raw = window.localStorage.getItem(AUDIO_PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredAudioPrefs>;
      const vol =
        typeof parsed.volume === "number" && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(1, parsed.volume))
          : 0.35;
      return { muted: Boolean(parsed.muted), volume: vol };
    }
  } catch {
    // Ignore storage errors
  }
  return { muted: false, volume: 0.35 };
}

export function saveAudioPrefs(prefs: StoredAudioPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AUDIO_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

interface ActiveLayer {
  recipeKey: string;
  layerGain: GainNode;
  nodes: AudioNode[];
  sources: Array<{ stop(): void }>;
  timers: number[];
}

export const DEFAULT_AUDIO_RECIPE: ThemeAudioRecipe = {
  masterGain: 0.16,
  footstepStyle: "wood",
  drone: { freqs: [174.61, 220, 261.63], wave: "sine", filterHz: 420, gain: 0.028 },
};

function createNoiseBuffer(
  ctx: AudioContext,
  color: "pink" | "brown" | "white",
  durationSec = 2.0,
): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let last = 0;

  // Deterministic pseudo-noise so test runs stay repeatable
  let seed = 0x12345678;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 4294967296) * 2 - 1;
  };

  for (let i = 0; i < len; i += 1) {
    const white = rand();
    if (color === "white") {
      data[i] = white * 0.5;
    } else if (color === "pink") {
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
    } else {
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 1.8;
    }
  }
  return buf;
}

export class ThemeAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private ambientMusicGain: GainNode | null = null;
  private footstepBuf: AudioBuffer | null = null;
  private activeLayer: ActiveLayer | null = null;
  private fadingLayers: ActiveLayer[] = [];

  private currentRecipe: ThemeAudioRecipe = DEFAULT_AUDIO_RECIPE;
  private currentRecipeKey = "default";
  private muted: boolean;
  private volume: number;
  private voiceActive = false;
  private ambientPaused = false;
  private tabHidden = false;
  private unlocked = false;
  private disposed = false;
  private footstepCount = 0;
  private stepToggle = false;

  constructor(initialPrefs?: Partial<StoredAudioPrefs>) {
    const stored = loadAudioPrefs();
    this.muted = initialPrefs?.muted ?? stored.muted;
    this.volume = initialPrefs?.volume ?? stored.volume;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
  }

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  public isVoiceDucked(): boolean {
    return this.voiceActive;
  }

  public isAmbientPaused(): boolean {
    return this.ambientPaused;
  }

  public getFootstepCount(): number {
    return this.footstepCount;
  }

  public getCurrentRecipeKey(): string {
    return this.currentRecipeKey;
  }

  private deferredStartTimer: number | null = null;

  /**
   * Unlocks WebAudio strictly from a direct user gesture.
   * Creates & resumes AudioContext synchronously (<1 ms for iOS/Android gesture compliance),
   * and defers noise buffer + ambient synthesis off the pointerdown event so thumb-down never stalls!
   */
  public unlock(): boolean {
    if (this.disposed) return false;
    if (!this.ctx && typeof window !== "undefined") {
      const win = window as unknown as {
        AudioContext?: new () => AudioContext;
        webkitAudioContext?: new () => AudioContext;
      };
      const Ctor = win.AudioContext ?? win.webkitAudioContext;
      if (!Ctor) return false;
      try {
        const ctx = new Ctor();
        this.ctx = ctx;
        const ambientMusic = ctx.createGain();
        ambientMusic.gain.value = this.ambientPaused ? 0 : 1.0;
        const duck = ctx.createGain();
        duck.gain.value = this.voiceActive ? VOICE_DUCK_FACTOR : 1.0;
        const master = ctx.createGain();
        master.gain.value = this.muted ? 0 : this.volume;
        ambientMusic.connect(duck);
        duck.connect(master);
        master.connect(ctx.destination);
        this.ambientMusicGain = ambientMusic;
        this.duckGain = duck;
        this.masterGain = master;
      } catch {
        return false;
      }
    }

    if (!this.ctx) return false;
    if (this.ctx.state === "suspended" && !this.tabHidden) {
      void this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    this.applyMasterGain();
    if (!this.activeLayer && this.deferredStartTimer === null && typeof window !== "undefined") {
      this.deferredStartTimer = window.setTimeout(() => {
        this.deferredStartTimer = null;
        if (this.disposed || !this.ctx || !this.unlocked) return;
        if (!this.footstepBuf) {
          try {
            this.footstepBuf = createNoiseBuffer(this.ctx, "pink", 0.1);
          } catch {
            // Ignore buffer init failure
          }
        }
        if (!this.activeLayer) {
          this.startLayer(this.currentRecipeKey, this.currentRecipe, 0.35);
        }
      }, 60);
    }
    return true;
  }

  /**
   * Sets or crossfades (1.5 s) to a theme's declarative audio recipe.
   */
  public setThemeRecipe(recipeKey: string, recipe?: ThemeAudioRecipe): void {
    const nextRecipe = recipe ?? DEFAULT_AUDIO_RECIPE;
    if (recipeKey === this.currentRecipeKey && this.activeLayer) return;
    this.currentRecipeKey = recipeKey;
    this.currentRecipe = nextRecipe;
    if (!this.unlocked || !this.ctx || !this.duckGain || this.disposed) return;
    this.crossfadeTo(recipeKey, nextRecipe);
  }

  public setMuted(nextMuted: boolean): void {
    this.muted = nextMuted;
    saveAudioPrefs({ muted: this.muted, volume: this.volume });
    if (!nextMuted && !this.unlocked) {
      this.unlock();
    } else {
      this.applyMasterGain();
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setVolume(nextVolume: number): void {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(nextVolume) ? nextVolume : 0.35));
    if (this.volume > 0 && this.muted) {
      this.muted = false;
    }
    saveAudioPrefs({ muted: this.muted, volume: this.volume });
    this.applyMasterGain();
  }

  /** Ducks theme ambient audio cleanly to 30% while LiveKit voice is active. */
  public setVoiceDucking(active: boolean): void {
    if (this.voiceActive === active) return;
    this.voiceActive = active;
    if (!this.ctx || !this.duckGain) return;
    const target = active ? VOICE_DUCK_FACTOR : 1.0;
    try {
      this.duckGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.12);
    } catch {
      this.duckGain.gain.value = target;
    }
  }

  /**
   * Pauses ONLY the theme's ambient soundscape while shared music plays, keeping footsteps
   * (which route directly to `masterGain`) completely audible. Restores smoothly when music stops.
   */
  public setAmbientPaused(paused: boolean): void {
    if (this.ambientPaused === paused) return;
    this.ambientPaused = paused;
    if (!this.ctx || !this.ambientMusicGain) return;
    const target = paused ? 0 : 1.0;
    try {
      this.ambientMusicGain.gain.setTargetAtTime(target, this.ctx.currentTime, paused ? 0.08 : 0.14);
    } catch {
      this.ambientMusicGain.gain.value = target;
    }
  }

  /** Suspends AudioContext when browser tab is hidden and resumes when visible again. */
  public setTabHidden(hidden: boolean): void {
    if (this.tabHidden === hidden) return;
    this.tabHidden = hidden;
    if (!this.ctx) return;
    if (hidden) {
      if (this.ctx.state === "running") {
        void this.ctx.suspend().catch(() => {});
      }
    } else if (this.unlocked && !this.muted && this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
  }

  private applyMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.muted ? 0 : this.volume;
    try {
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
    } catch {
      this.masterGain.gain.value = target;
    }
  }

  private crossfadeTo(recipeKey: string, recipe: ThemeAudioRecipe): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const outgoing = this.activeLayer;
    if (outgoing) {
      this.activeLayer = null;
      this.fadingLayers.push(outgoing);
      const now = ctx.currentTime;
      try {
        outgoing.layerGain.gain.cancelScheduledValues(now);
        outgoing.layerGain.gain.setValueAtTime(outgoing.layerGain.gain.value, now);
        outgoing.layerGain.gain.linearRampToValueAtTime(0.0001, now + THEME_AUDIO_CROSSFADE_SEC);
      } catch {
        outgoing.layerGain.gain.value = 0;
      }
      const cleanupTimer = window.setTimeout(() => {
        this.teardownLayer(outgoing);
        this.fadingLayers = this.fadingLayers.filter((l) => l !== outgoing);
      }, THEME_AUDIO_CROSSFADE_SEC * 1000 + 120);
      outgoing.timers.push(cleanupTimer);
    }

    this.startLayer(recipeKey, recipe, THEME_AUDIO_CROSSFADE_SEC);
  }

  private startLayer(recipeKey: string, recipe: ThemeAudioRecipe, fadeInSec: number): void {
    const ctx = this.ctx;
    const ambientDest = this.ambientMusicGain ?? this.duckGain;
    if (!ctx || !ambientDest) return;

    const layerGain = ctx.createGain();
    const targetGain = Math.min(0.45, recipe.masterGain ?? 0.16);
    const now = ctx.currentTime;
    try {
      layerGain.gain.setValueAtTime(0.0001, now);
      layerGain.gain.linearRampToValueAtTime(targetGain, now + fadeInSec);
    } catch {
      layerGain.gain.value = targetGain;
    }
    layerGain.connect(ambientDest);

    const layer: ActiveLayer = {
      recipeKey,
      layerGain,
      nodes: [layerGain],
      sources: [],
      timers: [],
    };

    // 1. Harmonic drone bed
    if (recipe.drone && recipe.drone.freqs.length > 0 && recipe.drone.gain > 0) {
      const filt = ctx.createBiquadFilter();
      filt.type = "lowpass";
      filt.frequency.value = recipe.drone.filterHz;
      const g = ctx.createGain();
      g.gain.value = recipe.drone.gain;
      filt.connect(g);
      g.connect(layerGain);
      layer.nodes.push(filt, g);

      for (const freq of recipe.drone.freqs) {
        const osc = ctx.createOscillator();
        osc.type = recipe.drone.wave;
        osc.frequency.value = freq;
        osc.connect(filt);
        osc.start();
        layer.nodes.push(osc);
        layer.sources.push(osc);
      }
    }

    // 2. Filtered noise bed (wind, distant water, rain, room air, city hum)
    if (recipe.noise && recipe.noise.gain > 0) {
      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, recipe.noise.color, 2.5);
      src.loop = true;
      const filt = ctx.createBiquadFilter();
      filt.type = recipe.noise.filterType;
      filt.frequency.value = recipe.noise.filterHz;
      if (recipe.noise.q) filt.Q.value = recipe.noise.q;
      const g = ctx.createGain();
      g.gain.value = recipe.noise.gain;
      src.connect(filt);
      filt.connect(g);
      g.connect(layerGain);
      src.start();
      layer.nodes.push(src, filt, g);
      layer.sources.push(src);

      if (recipe.noise.modHz && recipe.noise.modDepth) {
        const lfo = ctx.createOscillator();
        lfo.type = "sine";
        lfo.frequency.value = recipe.noise.modHz;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = recipe.noise.gain * recipe.noise.modDepth * 0.45;
        lfo.connect(lfoGain);
        lfoGain.connect(g.gain);
        lfo.start();
        layer.nodes.push(lfo, lfoGain);
        layer.sources.push(lfo);
      }
    }

    // 3. Sparse sequenced melodic tones (felt piano, harp/plucked strings, mallets, glass)
    if (recipe.sequence && recipe.sequence.scaleHz.length >= 2 && recipe.sequence.gain > 0) {
      const seq = recipe.sequence;
      let stepIdx = 0;
      const scheduleNextNote = () => {
        if (this.disposed || this.activeLayer !== layer) return;
        const intervalMs =
          (seq.minIntervalSec + Math.random() * Math.max(0.1, seq.maxIntervalSec - seq.minIntervalSec)) *
          1000;
        const tid = window.setTimeout(() => {
          if (
            this.disposed ||
            this.activeLayer !== layer ||
            !this.ctx ||
            this.tabHidden ||
            this.muted ||
            this.ambientPaused
          ) {
            scheduleNextNote();
            return;
          }
          const t0 = this.ctx.currentTime;
          const noteCount = seq.arpeggio ? 3 : 1;
          for (let n = 0; n < noteCount; n += 1) {
            const freq = seq.scaleHz[(stepIdx + n) % seq.scaleHz.length]!;
            const osc = this.ctx.createOscillator();
            osc.type = seq.wave;
            osc.frequency.value = freq;
            const filt = this.ctx.createBiquadFilter();
            filt.type = "lowpass";
            filt.frequency.value = Math.min(2200, freq * 3.2);
            const env = this.ctx.createGain();
            const start = t0 + n * 0.14;
            const tail = seq.decaySec + (seq.reverbTailSec ?? 0);
            env.gain.setValueAtTime(0.0001, start);
            env.gain.linearRampToValueAtTime(seq.gain, start + 0.025);
            env.gain.exponentialRampToValueAtTime(0.0001, start + tail);
            osc.connect(filt);
            filt.connect(env);
            env.connect(layerGain);
            osc.start(start);
            osc.stop(start + tail + 0.05);
          }
          stepIdx = (stepIdx + (seq.arpeggio ? 2 : 1)) % seq.scaleHz.length;
          scheduleNextNote();
        }, intervalMs);
        layer.timers.push(tid);
      };
      scheduleNextNote();
    }

    // 4. Environmental event sounds (water drops, temple bells, birds, fire crackle, drums, oud)
    if (recipe.events && recipe.events.gain > 0) {
      const ev = recipe.events;
      const scheduleNextEvent = () => {
        if (this.disposed || this.activeLayer !== layer) return;
        const intervalMs =
          (ev.minIntervalSec + Math.random() * Math.max(0.1, ev.maxIntervalSec - ev.minIntervalSec)) *
          1000;
        const tid = window.setTimeout(() => {
          if (
            this.disposed ||
            this.activeLayer !== layer ||
            !this.ctx ||
            this.tabHidden ||
            this.muted ||
            this.ambientPaused
          ) {
            scheduleNextEvent();
            return;
          }
          this.triggerEventSound(this.ctx, layerGain, ev.kind, ev.gain);
          scheduleNextEvent();
        }, intervalMs);
        layer.timers.push(tid);
      };
      scheduleNextEvent();
    }

    this.activeLayer = layer;
  }

  private triggerEventSound(
    ctx: AudioContext,
    dest: AudioNode,
    kind: NonNullable<ThemeAudioRecipe["events"]>["kind"],
    gainVal: number,
  ): void {
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    if (kind === "water-drop") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(680, t0);
      osc.frequency.exponentialRampToValueAtTime(1420, t0 + 0.09);
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(gainVal, t0 + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
      osc.connect(env);
      env.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.16);
    } else if (kind === "bell" || kind === "glass") {
      osc.type = "sine";
      osc.frequency.value = kind === "bell" ? 528 : 1046;
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(gainVal, t0 + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.4);
      osc.connect(env);
      env.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 2.5);
    } else if (kind === "bird") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(1850, t0);
      osc.frequency.exponentialRampToValueAtTime(2420, t0 + 0.07);
      osc.frequency.exponentialRampToValueAtTime(1950, t0 + 0.15);
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(gainVal * 0.65, t0 + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);
      osc.connect(env);
      env.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.2);
    } else if (kind === "drum") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(125, t0);
      osc.frequency.exponentialRampToValueAtTime(58, t0 + 0.18);
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(gainVal, t0 + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.26);
      osc.connect(env);
      env.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.28);
    } else if (kind === "oud-pluck") {
      osc.type = "triangle";
      const notes = [293.66, 329.63, 369.99, 440, 493.88];
      osc.frequency.value = notes[Math.floor(Math.random() * notes.length)]!;
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(gainVal, t0 + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.85);
      osc.connect(env);
      env.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.9);
    } else {
      // crackle / vinyl soft micro-pop
      osc.type = "triangle";
      osc.frequency.value = kind === "crackle" ? 1200 + Math.random() * 900 : 2100 + Math.random() * 800;
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(gainVal * 0.5, t0 + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.025);
      osc.connect(env);
      env.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.03);
    }
  }

  public playFootstep(kind: "walk" | "run"): boolean {
    if (
      this.muted ||
      !this.unlocked ||
      this.tabHidden ||
      !this.ctx ||
      !this.masterGain ||
      !this.footstepBuf ||
      this.ctx.state === "suspended"
    ) {
      return false;
    }

    const style: FootstepStyle = this.currentRecipe.footstepStyle ?? "wood";
    const freqByStyle: Record<FootstepStyle, number> = {
      wood: 230,
      stone: 440,
      marble: 520,
      tatami: 170,
      grass: 620,
      concrete: 390,
      carpet: 150,
    };
    const gainByStyle: Record<FootstepStyle, number> = {
      wood: 0.095,
      stone: 0.09,
      marble: 0.085,
      tatami: 0.055,
      grass: 0.06,
      concrete: 0.085,
      carpet: 0.05,
    };

    const now = this.ctx.currentTime;
    this.stepToggle = !this.stepToggle;

    const src = this.ctx.createBufferSource();
    src.buffer = this.footstepBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    const base = freqByStyle[style] * (kind === "run" ? 1.25 : 1);
    filter.frequency.value = base + (this.stepToggle ? 24 : -18);
    filter.Q.value = style === "grass" ? 0.9 : 1.9;

    const stepGain = this.ctx.createGain();
    const peak = gainByStyle[style] * (kind === "run" ? 1.5 : 1);
    stepGain.gain.setValueAtTime(0.001, now);
    stepGain.gain.exponentialRampToValueAtTime(peak, now + 0.012);
    stepGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.085);

    src.connect(filter);
    filter.connect(stepGain);
    stepGain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.09);

    this.footstepCount += 1;
    return true;
  }

  private teardownLayer(layer: ActiveLayer): void {
    for (const tid of layer.timers) {
      window.clearTimeout(tid);
    }
    layer.timers = [];
    for (const s of layer.sources) {
      try {
        s.stop();
      } catch {
        // Ignore stopped source
      }
    }
    layer.sources = [];
    for (const n of layer.nodes) {
      try {
        n.disconnect();
      } catch {
        // Ignore already disconnected node
      }
    }
    layer.nodes = [];
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.deferredStartTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.deferredStartTimer);
      this.deferredStartTimer = null;
    }
    if (this.activeLayer) {
      this.teardownLayer(this.activeLayer);
      this.activeLayer = null;
    }
    for (const l of this.fadingLayers) {
      this.teardownLayer(l);
    }
    this.fadingLayers = [];
    this.footstepBuf = null;
    this.ambientMusicGain = null;
    this.duckGain = null;
    this.masterGain = null;
    if (this.ctx) {
      const c = this.ctx;
      this.ctx = null;
      this.unlocked = false;
      void c.close().catch(() => {});
    }
  }
}
