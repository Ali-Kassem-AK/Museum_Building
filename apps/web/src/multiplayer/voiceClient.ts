import type { VoiceTicketResult } from "../lib/museumApiClient.js";

/**
 * Phase 6 Lazy-Loaded LiveKit Voice Client.
 *
 * Key requirements:
 * - Strictly lazy-loaded (`await import("livekit-client")`) ONLY when the user explicitly taps
 *   Voice, so visitors who do not use voice pay ZERO initial JS bundle cost.
 * - Never requests microphone access until explicit user tap; starts MUTED by default.
 * - Supports mute/unmute toggle AND Push-to-Talk (mouse, touch, keyboard, cancel, blur).
 * - Handles iOS Safari & Android Chrome audio-playback gesture restrictions (`room.startAudio()`).
 * - Gracefully handles unconfigured LiveKit, monthly free quota exhaustion, permission denial,
 *   and network disconnects while keeping text chat 100% functional.
 */

export type VoiceConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected"
  | "permission_denied"
  | "quota_exceeded"
  | "unavailable"
  | "failed";

export interface VoiceClientSnapshot {
  status: VoiceConnectionStatus;
  muted: boolean;
  pttActive: boolean;
  localSpeaking: boolean;
  remoteSpeaking: boolean;
  canPlaybackAudio: boolean;
}

interface LiveKitRoomLike {
  connect(url: string, token: string): Promise<void>;
  disconnect(): Promise<void>;
  startAudio(): Promise<void>;
  canPlaybackAudio: boolean;
  localParticipant: {
    setMicrophoneEnabled(enabled: boolean): Promise<unknown>;
    isMicrophoneEnabled: boolean;
  };
  on(event: string, listener: (...args: unknown[]) => void): unknown;
}

type LiveKitSdkLoader = () => Promise<{
  Room: new (options?: Record<string, unknown>) => LiveKitRoomLike;
  RoomEvent: Record<string, string>;
  Track: { Kind: { Audio: string } };
}>;

const defaultSdkLoader: LiveKitSdkLoader = async () => {
  const mod = await import("livekit-client");
  return mod as unknown as {
    Room: new (options?: Record<string, unknown>) => LiveKitRoomLike;
    RoomEvent: Record<string, string>;
    Track: { Kind: { Audio: string } };
  };
};

export class MuseumVoiceClient {
  private room: LiveKitRoomLike | null = null;
  private attachedAudioEls: HTMLMediaElement[] = [];
  private destroyed = false;
  private snapshot: VoiceClientSnapshot = {
    status: "idle",
    muted: true,
    pttActive: false,
    localSpeaking: false,
    remoteSpeaking: false,
    canPlaybackAudio: true,
  };

  constructor(
    private readonly onChange: (snap: VoiceClientSnapshot) => void,
    private readonly loadSdk: LiveKitSdkLoader = defaultSdkLoader,
  ) {}

  public getSnapshot(): VoiceClientSnapshot {
    return this.snapshot;
  }

  private emit(patch: Partial<VoiceClientSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    this.onChange(this.snapshot);
  }

  public async connect(fetchTicket: () => Promise<VoiceTicketResult>): Promise<boolean> {
    if (this.destroyed) return false;
    if (this.snapshot.status === "connecting" || this.snapshot.status === "connected") {
      return this.snapshot.status === "connected";
    }

    this.emit({ status: "connecting", muted: true, pttActive: false });

    const ticketRes = await fetchTicket();
    if (this.destroyed) return false;
    if (!ticketRes.ok) {
      if (ticketRes.code === "VOICE_QUOTA_EXCEEDED") {
        this.emit({ status: "quota_exceeded" });
      } else if (ticketRes.code === "VOICE_NOT_CONFIGURED" || ticketRes.code === "VOICE_UNAVAILABLE") {
        this.emit({ status: "unavailable" });
      } else {
        this.emit({ status: "failed" });
      }
      return false;
    }

    try {
      const sdk = await this.loadSdk();
      if (this.destroyed) return false;

      const room = new sdk.Room({
        adaptiveStream: false,
        dynacast: false,
        audioCaptureDefaults: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      this.room = room;

      const ev = sdk.RoomEvent;
      room.on(ev.Reconnecting ?? "reconnecting", () => {
        if (!this.destroyed) this.emit({ status: "reconnecting" });
      });
      room.on(ev.Reconnected ?? "reconnected", () => {
        if (!this.destroyed) this.emit({ status: "connected" });
      });
      room.on(ev.Disconnected ?? "disconnected", () => {
        this.cleanupAudioElements();
        if (!this.destroyed) {
          this.emit({
            status: "disconnected",
            muted: true,
            pttActive: false,
            localSpeaking: false,
            remoteSpeaking: false,
          });
        }
      });
      room.on(ev.AudioPlaybackStatusChanged ?? "audioPlaybackChanged", () => {
        if (!this.destroyed) {
          this.emit({ canPlaybackAudio: room.canPlaybackAudio !== false });
        }
      });
      room.on(ev.TrackSubscribed ?? "trackSubscribed", (track: unknown) => {
        const t = track as { kind?: string; attach?: () => HTMLMediaElement };
        if (t && t.kind === (sdk.Track?.Kind?.Audio ?? "audio") && typeof t.attach === "function") {
          const el = t.attach();
          el.autoplay = true;
          el.setAttribute("playsinline", "true");
          el.style.display = "none";
          if (typeof document !== "undefined" && document.body) {
            document.body.appendChild(el);
          }
          this.attachedAudioEls.push(el);
        }
      });
      room.on(ev.TrackUnsubscribed ?? "trackUnsubscribed", (track: unknown) => {
        const t = track as { detach?: () => HTMLMediaElement[] };
        if (t && typeof t.detach === "function") {
          for (const el of t.detach()) {
            el.remove();
            this.attachedAudioEls = this.attachedAudioEls.filter((a) => a !== el);
          }
        }
      });
      room.on(ev.ActiveSpeakersChanged ?? "activeSpeakersChanged", (speakers: unknown) => {
        if (!Array.isArray(speakers) || this.destroyed) return;
        const localSpeaking = speakers.some(
          (s) => (s as { isLocal?: boolean }).isLocal === true,
        );
        const remoteSpeaking = speakers.some(
          (s) => (s as { isLocal?: boolean }).isLocal === false,
        );
        this.emit({ localSpeaking, remoteSpeaking });
      });

      await room.connect(ticketRes.livekitUrl, ticketRes.token);
      if (this.destroyed) {
        await room.disconnect();
        return false;
      }

      // Always start strictly muted by default (never silently open microphone!)
      await room.localParticipant.setMicrophoneEnabled(false).catch(() => {});
      // Best-effort unlock playback inside the user's tap gesture
      if (room.canPlaybackAudio === false && typeof room.startAudio === "function") {
        await room.startAudio().catch(() => {});
      }

      this.emit({
        status: "connected",
        muted: true,
        pttActive: false,
        canPlaybackAudio: room.canPlaybackAudio !== false,
      });
      return true;
    } catch (err) {
      const msg = String(err ?? "").toLowerCase();
      if (msg.includes("quota") || msg.includes("limit") || msg.includes("429")) {
        this.emit({ status: "quota_exceeded" });
      } else if (msg.includes("notallowed") || msg.includes("permission")) {
        this.emit({ status: "permission_denied" });
      } else {
        this.emit({ status: "failed" });
      }
      await this.disconnect();
      return false;
    }
  }

  public async setMuted(muted: boolean): Promise<boolean> {
    if (!this.room || this.snapshot.status !== "connected") return false;
    try {
      await this.room.localParticipant.setMicrophoneEnabled(!muted);
      this.emit({ muted, pttActive: muted ? false : this.snapshot.pttActive });
      return true;
    } catch (err) {
      const msg = String(err ?? "").toLowerCase();
      if (msg.includes("notallowed") || msg.includes("permission") || msg.includes("notfound")) {
        this.emit({ status: "permission_denied", muted: true, pttActive: false });
      } else {
        this.emit({ muted: true, pttActive: false });
      }
      return false;
    }
  }

  public async toggleMute(): Promise<boolean> {
    return this.setMuted(!this.snapshot.muted);
  }

  /**
   * Push-to-Talk: transmits microphone ONLY while actively pressed, and immediately mutes
   * on release, pointer cancel, blur, or page visibility loss.
   */
  public async setPushToTalk(active: boolean): Promise<boolean> {
    if (!this.room || this.snapshot.status !== "connected") return false;
    if (this.snapshot.pttActive === active && this.snapshot.muted === !active) {
      return true;
    }
    this.emit({ pttActive: active });
    const ok = await this.setMuted(!active);
    if (!ok) {
      this.emit({ pttActive: false, muted: true });
    }
    return ok;
  }

  public async unlockAudioPlayback(): Promise<boolean> {
    if (!this.room || typeof this.room.startAudio !== "function") return false;
    try {
      await this.room.startAudio();
      this.emit({ canPlaybackAudio: true });
      return true;
    } catch {
      return false;
    }
  }

  private cleanupAudioElements(): void {
    for (const el of this.attachedAudioEls) {
      try {
        el.pause();
        el.remove();
      } catch {
        // Ignore cleanup errors
      }
    }
    this.attachedAudioEls = [];
  }

  public async disconnect(): Promise<void> {
    const r = this.room;
    this.room = null;
    this.cleanupAudioElements();
    if (r) {
      try {
        await r.localParticipant.setMicrophoneEnabled(false).catch(() => {});
        await r.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
    if (!this.destroyed && this.snapshot.status !== "quota_exceeded" && this.snapshot.status !== "unavailable" && this.snapshot.status !== "permission_denied" && this.snapshot.status !== "failed") {
      this.emit({
        status: "idle",
        muted: true,
        pttActive: false,
        localSpeaking: false,
        remoteSpeaking: false,
      });
    }
  }

  public dispose(): void {
    this.destroyed = true;
    void this.disconnect();
  }
}
