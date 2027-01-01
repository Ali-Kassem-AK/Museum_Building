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
  roomName: string | null;
  localIdentity: string | null;
  remoteIdentities: string[];
  localAudioPublished: boolean;
  remoteAudioSubscribedCount: number;
  attachedAudioCount: number;
}

export interface VoiceAudioDiagnostics {
  status: VoiceConnectionStatus;
  roomName: string | null;
  localIdentity: string | null;
  remoteIdentities: string[];
  muted: boolean;
  pttActive: boolean;
  canPlaybackAudio: boolean;
  localAudioPublished: boolean;
  remoteAudioSubscribedCount: number;
  attachedAudioCount: number;
  attachedAudioPlayingCount: number;
  /** Number of LIVE OS-level microphone capture tracks still held by the browser (must be 0 when muted). */
  liveMicCaptureTrackCount: number;
  outboundAudioPacketsSent: number;
  outboundAudioBytesSent: number;
  inboundAudioPacketsReceived: number;
  inboundAudioBytesReceived: number;
  inboundAudioEnergy: number;
}

interface LiveKitTrackLike {
  kind?: string;
  isMuted?: boolean;
  mediaStreamTrack?: MediaStreamTrack;
  stop?: () => void;
  attach?: () => HTMLMediaElement;
  detach?: () => HTMLMediaElement[];
  getRTCStatsReport?: () => Promise<RTCStatsReport | undefined>;
}

interface LiveKitTrackPublicationLike {
  kind?: string;
  isMuted?: boolean;
  isSubscribed?: boolean;
  track?: LiveKitTrackLike;
}

interface LiveKitParticipantLike {
  identity?: string;
  audioTrackPublications?: Map<string, LiveKitTrackPublicationLike>;
}

interface LiveKitRoomLike {
  name?: string;
  connect(url: string, token: string): Promise<void>;
  disconnect(): Promise<void>;
  startAudio(): Promise<void>;
  canPlaybackAudio: boolean;
  remoteParticipants?: Map<string, LiveKitParticipantLike>;
  localParticipant: {
    identity?: string;
    setMicrophoneEnabled(enabled: boolean): Promise<unknown>;
    unpublishTrack?(track: unknown, stopOnUnpublish?: boolean): Promise<unknown>;
    isMicrophoneEnabled: boolean;
    audioTrackPublications?: Map<string, LiveKitTrackPublicationLike>;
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
  /** Serializes every mic hardware operation so rapid taps / PTT can never race or leave the mic open. */
  private opChain: Promise<unknown> = Promise.resolve();
  private micBusy = false;
  private lifecycleCleanup: (() => void) | null = null;
  private snapshot: VoiceClientSnapshot = {
    status: "idle",
    muted: true,
    pttActive: false,
    localSpeaking: false,
    remoteSpeaking: false,
    canPlaybackAudio: true,
    roomName: null,
    localIdentity: null,
    remoteIdentities: [],
    localAudioPublished: false,
    remoteAudioSubscribedCount: 0,
    attachedAudioCount: 0,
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

  private computeParticipantTelemetry(room: LiveKitRoomLike | null): Pick<
    VoiceClientSnapshot,
    "remoteIdentities" | "localAudioPublished" | "remoteAudioSubscribedCount" | "attachedAudioCount"
  > {
    if (!room) {
      return {
        remoteIdentities: [],
        localAudioPublished: false,
        remoteAudioSubscribedCount: 0,
        attachedAudioCount: this.attachedAudioEls.length,
      };
    }

    const remoteIdentities: string[] = [];
    let remoteAudioSubscribedCount = 0;
    if (room.remoteParticipants && typeof room.remoteParticipants.values === "function") {
      for (const p of room.remoteParticipants.values()) {
        if (p.identity) remoteIdentities.push(p.identity);
        if (p.audioTrackPublications && typeof p.audioTrackPublications.values === "function") {
          for (const pub of p.audioTrackPublications.values()) {
            if (pub.isSubscribed !== false && pub.track) {
              remoteAudioSubscribedCount += 1;
            }
          }
        }
      }
    }

    let localAudioPublished = false;
    if (
      room.localParticipant.audioTrackPublications &&
      typeof room.localParticipant.audioTrackPublications.values === "function"
    ) {
      for (const pub of room.localParticipant.audioTrackPublications.values()) {
        if (pub.track && pub.isMuted !== true && pub.track.isMuted !== true) {
          localAudioPublished = true;
          break;
        }
      }
    } else {
      localAudioPublished = Boolean(room.localParticipant.isMicrophoneEnabled);
    }

    return {
      remoteIdentities,
      localAudioPublished,
      remoteAudioSubscribedCount: Math.max(remoteAudioSubscribedCount, this.attachedAudioEls.length),
      attachedAudioCount: this.attachedAudioEls.length,
    };
  }

  private syncRoomTelemetry(): void {
    if (this.destroyed) return;
    this.emit(this.computeParticipantTelemetry(this.room));
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.opChain.then(fn, fn);
    this.opChain = run.catch(() => undefined);
    return run;
  }

  /** Count of local audio capture tracks whose underlying OS microphone stream is still LIVE. */
  private countLiveMicCaptureTracks(room: LiveKitRoomLike | null): number {
    if (!room) return 0;
    const pubs = room.localParticipant.audioTrackPublications;
    if (!pubs || typeof pubs.values !== "function") return 0;
    let live = 0;
    for (const pub of pubs.values()) {
      const ms = pub.track?.mediaStreamTrack;
      if (ms && ms.readyState === "live") live += 1;
    }
    return live;
  }

  /**
   * TRULY turns the microphone off: mutes AND unpublishes AND stops every local capture track so the
   * browser/OS releases the hardware (the phone's orange/green mic indicator disappears and no app is
   * "listening" in system privacy settings). A soft mute alone keeps the capture stream open.
   */
  private async releaseMicHardware(room: LiveKitRoomLike | null, skipUnpublish = false): Promise<void> {
    if (!room) return;
    const lp = room.localParticipant;
    if (!skipUnpublish && lp.isMicrophoneEnabled) {
      await lp.setMicrophoneEnabled(false).catch(() => {});
    }
    const pubs = lp.audioTrackPublications;
    if (!pubs || typeof pubs.values !== "function") return;
    for (const pub of Array.from(pubs.values())) {
      const track = pub.track;
      if (!track) continue;
      if (!skipUnpublish) {
        try {
          if (typeof lp.unpublishTrack === "function") await lp.unpublishTrack(track, true);
        } catch {
          // Ignore unpublish errors; hard-stop below still releases the device
        }
      }
      try {
        track.stop?.();
      } catch {
        // Ignore
      }
      try {
        track.mediaStreamTrack?.stop?.();
      } catch {
        // Ignore
      }
    }
  }

  private installLifecycleGuards(): void {
    if (typeof document === "undefined" || typeof window === "undefined") return;
    this.removeLifecycleGuards();
    // Backgrounding the tab/app must never leave the phone microphone open.
    const onVisibility = () => {
      if (document.visibilityState === "hidden" && !this.snapshot.muted) {
        void this.setMuted(true);
      }
    };
    const onPageHide = () => {
      void this.disconnect();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    this.lifecycleCleanup = () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
  }

  private removeLifecycleGuards(): void {
    this.lifecycleCleanup?.();
    this.lifecycleCleanup = null;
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
        stopLocalTrackOnUnpublish: true,
        stopMicTrackOnMute: true,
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
            remoteIdentities: [],
            localAudioPublished: false,
            remoteAudioSubscribedCount: 0,
            attachedAudioCount: 0,
          });
        }
      });
      room.on(ev.AudioPlaybackStatusChanged ?? "audioPlaybackChanged", () => {
        if (!this.destroyed) {
          this.emit({ canPlaybackAudio: room.canPlaybackAudio !== false });
        }
      });
      room.on(ev.ParticipantConnected ?? "participantConnected", () => this.syncRoomTelemetry());
      room.on(ev.ParticipantDisconnected ?? "participantDisconnected", () =>
        this.syncRoomTelemetry(),
      );
      room.on(ev.LocalTrackPublished ?? "localTrackPublished", () => this.syncRoomTelemetry());
      room.on(ev.LocalTrackUnpublished ?? "localTrackUnpublished", () => this.syncRoomTelemetry());
      room.on(ev.TrackMuted ?? "trackMuted", () => this.syncRoomTelemetry());
      room.on(ev.TrackUnmuted ?? "trackUnmuted", () => this.syncRoomTelemetry());
      room.on(ev.TrackSubscribed ?? "trackSubscribed", (track: unknown) => {
        const t = track as LiveKitTrackLike;
        if (t && t.kind === (sdk.Track?.Kind?.Audio ?? "audio") && typeof t.attach === "function") {
          const el = t.attach();
          el.autoplay = true;
          el.muted = false;
          el.setAttribute("playsinline", "true");
          el.style.display = "none";
          if (typeof document !== "undefined" && document.body) {
            document.body.appendChild(el);
          }
          if (typeof el.play === "function") {
            void el.play().catch(() => {});
          }
          this.attachedAudioEls.push(el);
          this.syncRoomTelemetry();
        }
      });
      room.on(ev.TrackUnsubscribed ?? "trackUnsubscribed", (track: unknown) => {
        const t = track as LiveKitTrackLike;
        if (t && typeof t.detach === "function") {
          for (const el of t.detach()) {
            el.remove();
            this.attachedAudioEls = this.attachedAudioEls.filter((a) => a !== el);
          }
          this.syncRoomTelemetry();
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
        if (
          localSpeaking !== this.snapshot.localSpeaking ||
          remoteSpeaking !== this.snapshot.remoteSpeaking
        ) {
          this.emit({ localSpeaking, remoteSpeaking });
        }
      });

      await room.connect(ticketRes.livekitUrl, ticketRes.token);
      if (this.destroyed) {
        await room.disconnect();
        return false;
      }

      // Always start strictly muted by default (never silently open microphone!)
      await this.releaseMicHardware(room);
      this.installLifecycleGuards();
      // Best-effort unlock playback inside the user's tap gesture
      if (room.canPlaybackAudio === false && typeof room.startAudio === "function") {
        await room.startAudio().catch(() => {});
      }

      this.emit({
        status: "connected",
        muted: true,
        pttActive: false,
        canPlaybackAudio: room.canPlaybackAudio !== false,
        roomName: room.name ?? ticketRes.roomName,
        localIdentity: room.localParticipant.identity ?? ticketRes.identity,
        ...this.computeParticipantTelemetry(room),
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

  /**
   * One-tap join: connects to voice AND turns the mic on in a single user gesture.
   * If permission is denied the mic stays truly off and status becomes `permission_denied`.
   */
  public async joinAndUnmute(fetchTicket: () => Promise<VoiceTicketResult>): Promise<boolean> {
    const connected = await this.connect(fetchTicket);
    if (!connected) return false;
    return this.setMuted(false);
  }

  public setMuted(muted: boolean): Promise<boolean> {
    return this.enqueue(() => this.applyMuted(muted));
  }

  private async applyMuted(muted: boolean): Promise<boolean> {
    if (!this.room || this.snapshot.status !== "connected") return false;
    const room = this.room;
    this.micBusy = true;
    try {
      if (muted) {
        await this.releaseMicHardware(room);
      } else {
        await room.localParticipant.setMicrophoneEnabled(true);
        // If disconnected/destroyed while the OS mic permission prompt was open, immediately release hardware.
        if (this.destroyed || this.room !== room) {
          await this.releaseMicHardware(room, true);
          return false;
        }
      }
      this.emit({
        muted,
        pttActive: muted ? false : this.snapshot.pttActive,
        ...this.computeParticipantTelemetry(room),
      });
      return true;
    } catch (err) {
      await this.releaseMicHardware(room).catch(() => {});
      const msg = String(err ?? "").toLowerCase();
      if (msg.includes("notallowed") || msg.includes("permission") || msg.includes("notfound")) {
        this.emit({ status: "permission_denied", muted: true, pttActive: false });
      } else {
        this.emit({ muted: true, pttActive: false });
      }
      return false;
    } finally {
      this.micBusy = false;
    }
  }

  public async toggleMute(): Promise<boolean> {
    // Ignore taps while a mic operation is in flight (permission prompt / device start-up)
    if (this.micBusy) return false;
    return this.enqueue(() => this.applyMuted(!this.snapshot.muted));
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

  public async getAudioDiagnostics(): Promise<VoiceAudioDiagnostics> {
    const telemetry = this.computeParticipantTelemetry(this.room);
    let attachedAudioPlayingCount = 0;
    for (const el of this.attachedAudioEls) {
      if (!el.paused && !el.muted && (typeof el.readyState !== "number" || el.readyState >= 2)) {
        attachedAudioPlayingCount += 1;
      }
    }

    let outboundAudioPacketsSent = 0;
    let outboundAudioBytesSent = 0;
    let inboundAudioPacketsReceived = 0;
    let inboundAudioBytesReceived = 0;
    let inboundAudioEnergy = 0;

    const r = this.room;
    if (r) {
      if (
        r.localParticipant.audioTrackPublications &&
        typeof r.localParticipant.audioTrackPublications.values === "function"
      ) {
        for (const pub of r.localParticipant.audioTrackPublications.values()) {
          try {
            const report = await pub.track?.getRTCStatsReport?.();
            report?.forEach((stat: Record<string, unknown>) => {
              if (stat.type === "outbound-rtp" && (stat.kind === "audio" || stat.mediaType === "audio")) {
                outboundAudioPacketsSent += Number(stat.packetsSent ?? 0);
                outboundAudioBytesSent += Number(stat.bytesSent ?? 0);
              }
            });
          } catch {
            // Ignore transient WebRTC stats read error
          }
        }
      }

      if (r.remoteParticipants && typeof r.remoteParticipants.values === "function") {
        for (const p of r.remoteParticipants.values()) {
          if (!p.audioTrackPublications || typeof p.audioTrackPublications.values !== "function") {
            continue;
          }
          for (const pub of p.audioTrackPublications.values()) {
            try {
              const report = await pub.track?.getRTCStatsReport?.();
              report?.forEach((stat: Record<string, unknown>) => {
                if (stat.type === "inbound-rtp" && (stat.kind === "audio" || stat.mediaType === "audio")) {
                  inboundAudioPacketsReceived += Number(stat.packetsReceived ?? 0);
                  inboundAudioBytesReceived += Number(stat.bytesReceived ?? 0);
                  inboundAudioEnergy += Number(stat.totalAudioEnergy ?? stat.audioLevel ?? 0);
                }
              });
            } catch {
              // Ignore transient WebRTC stats read error
            }
          }
        }
      }
    }

    return {
      status: this.snapshot.status,
      roomName: this.snapshot.roomName,
      localIdentity: this.snapshot.localIdentity,
      remoteIdentities: telemetry.remoteIdentities,
      muted: this.snapshot.muted,
      pttActive: this.snapshot.pttActive,
      canPlaybackAudio: this.snapshot.canPlaybackAudio,
      localAudioPublished: telemetry.localAudioPublished,
      remoteAudioSubscribedCount: telemetry.remoteAudioSubscribedCount,
      attachedAudioCount: telemetry.attachedAudioCount,
      attachedAudioPlayingCount,
      liveMicCaptureTrackCount: this.countLiveMicCaptureTracks(this.room),
      outboundAudioPacketsSent,
      outboundAudioBytesSent,
      inboundAudioPacketsReceived,
      inboundAudioBytesReceived,
      inboundAudioEnergy,
    };
  }

  public async disconnect(): Promise<void> {
    const r = this.room;
    this.room = null;
    this.removeLifecycleGuards();
    this.cleanupAudioElements();
    if (r) {
      try {
        // Hard-stop local capture tracks immediately without sending a doomed unpublish into teardown.
        await this.releaseMicHardware(r, true);
        await r.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
    if (
      !this.destroyed &&
      this.snapshot.status !== "quota_exceeded" &&
      this.snapshot.status !== "unavailable" &&
      this.snapshot.status !== "permission_denied" &&
      this.snapshot.status !== "failed"
    ) {
      this.emit({
        status: "idle",
        muted: true,
        pttActive: false,
        localSpeaking: false,
        remoteSpeaking: false,
        roomName: null,
        localIdentity: null,
        remoteIdentities: [],
        localAudioPublished: false,
        remoteAudioSubscribedCount: 0,
        attachedAudioCount: 0,
      });
    }
  }

  public dispose(): void {
    this.destroyed = true;
    void this.disconnect();
  }
}
