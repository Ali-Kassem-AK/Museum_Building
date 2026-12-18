/**
 * Procedural Web Audio API sound engine for Phase 1:
 * - Soft gallery ambient harmonic pad (low volume, gentle, optional)
 * - Warm wooden-floor footsteps matching walk vs run cadence
 * - Strict autoplay compliance (AudioContext only created/resumed after user gesture)
 * - Clean mute/unmute toggle and full disposal
 */

export interface AudioContextLike {
  state: string;
  currentTime: number;
  sampleRate: number;
  destination: AudioNode;
  resume(): Promise<void>;
  close(): Promise<void>;
  createGain(): GainNode;
  createOscillator(): OscillatorNode;
  createBiquadFilter(): BiquadFilterNode;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer;
  createBufferSource(): AudioBufferSourceNode;
}

export type AudioContextFactory = () => AudioContextLike | null;

function defaultAudioContextFactory(): AudioContextLike | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    AudioContext?: new () => AudioContextLike;
    webkitAudioContext?: new () => AudioContextLike;
  };
  const Ctor = win.AudioContext ?? win.webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

export class WalkAudioEngine {
  private ctx: AudioContextLike | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private ambientOscs: OscillatorNode[] = [];
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean;
  private unlocked = false;
  private footstepCount = 0;
  private stepToggle = false;
  private readonly createContext: AudioContextFactory;

  constructor(options?: { initialMuted?: boolean; createContext?: AudioContextFactory }) {
    this.muted = options?.initialMuted ?? false;
    this.createContext = options?.createContext ?? defaultAudioContextFactory;
  }

  isMuted(): boolean {
    return this.muted;
  }

  isUnlocked(): boolean {
    return this.unlocked;
  }

  getFootstepCount(): number {
    return this.footstepCount;
  }

  /**
   * Call from a direct user gesture (pointerdown / keydown / click) to comply with browser autoplay rules.
   */
  unlock(): boolean {
    if (!this.ctx) {
      const created = this.createContext();
      if (!created) return false;
      this.ctx = created;
      this.setupGraph(created);
    }

    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {
        // Ignore browser autoplay rejection until next gesture
      });
    }
    this.unlocked = true;
    this.applyGainState();
    return true;
  }

  setMuted(nextMuted: boolean): void {
    this.muted = nextMuted;
    if (!nextMuted && !this.unlocked) {
      this.unlock();
    } else {
      this.applyGainState();
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private setupGraph(ctx: AudioContextLike): void {
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 1;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Very soft, cozy warm ambient pad (F major 7th low-pass chord at subtle gallery level)
    const ambientFilter = ctx.createBiquadFilter();
    ambientFilter.type = "lowpass";
    ambientFilter.frequency.value = 420;

    const ambGain = ctx.createGain();
    ambGain.gain.value = 0.028;
    ambientFilter.connect(ambGain);
    ambGain.connect(master);
    this.ambientGain = ambGain;

    const freqs = [174.61, 220.0, 261.63]; // F3, A3, C4 gentle triad
    for (const freq of freqs) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      osc.connect(ambientFilter);
      osc.start();
      this.ambientOscs.push(osc);
    }

    // Reusable short filtered-noise buffer for warm wood-floor footsteps
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * 0.09));
    const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) {
      const env = Math.exp((-i / sampleCount) * 6.5);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    this.noiseBuffer = buf;
  }

  private applyGainState(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.muted ? 0 : 1;
    try {
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03);
    } catch {
      this.masterGain.gain.value = target;
    }
  }

  playFootstep(kind: "walk" | "run"): boolean {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain || !this.noiseBuffer) {
      return false;
    }
    if (this.ctx.state === "suspended") {
      return false;
    }

    const now = this.ctx.currentTime;
    this.stepToggle = !this.stepToggle;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    // Alternate left/right step pitch subtly; running sounds slightly crisper and louder
    const baseFreq = kind === "run" ? 310 : 230;
    filter.frequency.value = baseFreq + (this.stepToggle ? 24 : -18);
    filter.Q.value = 1.8;

    const stepGain = this.ctx.createGain();
    const peak = kind === "run" ? 0.16 : 0.095;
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

  dispose(): void {
    for (const osc of this.ambientOscs) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Ignore already-stopped oscillators
      }
    }
    this.ambientOscs = [];
    this.ambientGain = null;
    this.masterGain = null;
    this.noiseBuffer = null;
    if (this.ctx) {
      const toClose = this.ctx;
      this.ctx = null;
      this.unlocked = false;
      void toClose.close().catch(() => {
        // Ignore already-closed context
      });
    }
  }
}
