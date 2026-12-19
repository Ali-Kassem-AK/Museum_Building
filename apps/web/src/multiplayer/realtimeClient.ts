import {
  MUSEUM_RT_SEND_INTERVAL_MS,
  type MuseumAnimState,
  type MuseumCameraMode,
  type MuseumCharacterBase,
  type MuseumEmoteId,
  type MuseumRealtimeRole,
  type MuseumRtChatItem,
  type MuseumRtErrorCode,
  type MuseumRtFollowState,
  type MuseumRtPlayerSnapshot,
  type MuseumRtPointedArtwork,
  type MuseumRtServerMessage,
} from "@our-museum/shared";
import type { RealtimeTicketResult } from "../lib/museumApiClient.js";

/**
 * Phase 6 Authenticated Museum Multiplayer WebSocket Client.
 *
 * Security & network design:
 * - Zero credentials in WebSocket URLs: connects to `/ws/museum?m=<museumId>` and immediately
 *   authenticates using a short-lived signed backend ticket inside the initial `auth` JSON frame.
 * - Requests a fresh single-use ticket on every connect and reconnect attempt.
 * - Throttles outbound movement to ~13.3 Hz (`MUSEUM_RT_SEND_INTERVAL_MS = 75 ms`, within the
 *   10-15 Hz budget) and skips redundant stationary frames.
 * - Uses exponential backoff with jitter (`800 ms .. 15 s`) and stops cleanly on terminal
 *   revocation (`share_revoked`, `museum_deleted`, `room_full`) or intentional disconnect.
 */

export type MultiplayerConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "revoked"
  | "deleted"
  | "room_full"
  | "disconnected";

export interface MultiplayerSessionConfig {
  museumId: string;
  realtimeWsBaseUrl: string;
  selfRole: MuseumRealtimeRole;
  displayName: string;
  characterBase: MuseumCharacterBase;
  fetchTicket: (prefs?: {
    characterBase?: MuseumCharacterBase;
    displayName?: string;
  }) => Promise<RealtimeTicketResult>;
  fetchVoiceTicket: (displayName?: string) => Promise<
    | { ok: true; livekitUrl: string; token: string; roomName: string; identity: MuseumRealtimeRole; expiresAt: string }
    | { ok: false; code: string; status: number }
  >;
}

export interface MultiplayerClientState {
  status: MultiplayerConnectionStatus;
  selfRole: MuseumRealtimeRole;
  restored: boolean;
  partner: MuseumRtPlayerSnapshot | null;
  followState: MuseumRtFollowState;
  pointedArtwork: MuseumRtPointedArtwork | null;
  chatMessages: MuseumRtChatItem[];
  lastHeart: { senderRole: MuseumRealtimeRole; senderName: string; ts: number; nonce: number } | null;
  lastEmote: {
    senderRole: MuseumRealtimeRole;
    senderName: string;
    emoteId: MuseumEmoteId;
    ts: number;
    nonce: number;
  } | null;
  lastError: { code: MuseumRtErrorCode; message: string } | null;
  rttMs: number | null;
  avgRttMs: number | null;
  movesSentCount: number;
  reconnectCount: number;
}

export interface MultiplayerClientListeners {
  onStateChange?: (state: MultiplayerClientState) => void;
  onRemotePlayerSnapshot?: (partner: MuseumRtPlayerSnapshot | null, serverTime: number) => void;
  onRestoredPose?: (selfPlayer: MuseumRtPlayerSnapshot) => void;
}

const DEFAULT_FOLLOW: MuseumRtFollowState = {
  status: "idle",
  leaderRole: null,
  followerRole: null,
  updatedAt: 0,
};

function toWebSocketBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (trimmed.startsWith("https://")) return `wss://${trimmed.slice(8)}`;
  if (trimmed.startsWith("http://")) return `ws://${trimmed.slice(7)}`;
  return trimmed;
}

export class MuseumMultiplayerClient {
  private ws: WebSocket | null = null;
  private destroyed = false;
  private intentionalClose = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempt = 0;

  private seq = 0;
  private lastMoveSentAt = 0;
  private lastSentPose: {
    x: number;
    y: number;
    z: number;
    rotY: number;
    animState: MuseumAnimState;
    cameraMode: MuseumCameraMode;
  } | null = null;
  private rttSamples: number[] = [];
  private currentCharacterBase: MuseumCharacterBase;
  private currentDisplayName: string;
  private eventNonce = 0;

  private state: MultiplayerClientState;

  constructor(
    private readonly config: MultiplayerSessionConfig,
    private readonly listeners: MultiplayerClientListeners = {},
    private readonly webSocketFactory: (url: string) => WebSocket = (u) => new WebSocket(u),
  ) {
    this.currentCharacterBase = config.characterBase;
    this.currentDisplayName = config.displayName;
    this.state = {
      status: "idle",
      selfRole: config.selfRole,
      restored: false,
      partner: null,
      followState: { ...DEFAULT_FOLLOW },
      pointedArtwork: null,
      chatMessages: [],
      lastHeart: null,
      lastEmote: null,
      lastError: null,
      rttMs: null,
      avgRttMs: null,
      movesSentCount: 0,
      reconnectCount: 0,
    };
  }

  public getState(): MultiplayerClientState {
    return this.state;
  }

  private emitState(patch: Partial<MultiplayerClientState>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.onStateChange?.(this.state);
  }

  public connect(): void {
    if (this.destroyed) return;
    this.intentionalClose = false;
    this.clearTimers();
    this.emitState({
      status: this.reconnectAttempt > 0 ? "reconnecting" : "connecting",
      lastError: null,
    });
    void this.openWithFreshTicket();
  }

  private async openWithFreshTicket(): Promise<void> {
    if (this.destroyed || this.intentionalClose) return;

    const ticketRes = await this.config.fetchTicket({
      characterBase: this.currentCharacterBase,
      displayName: this.currentDisplayName,
    });
    if (this.destroyed || this.intentionalClose) return;

    if (!ticketRes.ok) {
      if (ticketRes.code === "SHARE_REVOKED" || ticketRes.code === "SHARE_EXPIRED") {
        this.emitState({ status: "revoked", partner: null });
        return;
      }
      if (ticketRes.code === "MUSEUM_NOT_FOUND" || ticketRes.code === "SHARE_INVALID") {
        this.emitState({ status: "deleted", partner: null });
        return;
      }
      this.scheduleReconnect();
      return;
    }

    const wsBase = toWebSocketBase(this.config.realtimeWsBaseUrl);
    const wsUrl = `${wsBase}/ws/museum?m=${encodeURIComponent(ticketRes.museumId)}`;

    let socket: WebSocket;
    try {
      socket = this.webSocketFactory(wsUrl);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = socket;

    socket.onopen = () => {
      if (this.destroyed || this.ws !== socket) {
        socket.close(1000, "client_leave");
        return;
      }
      // Send signed ticket strictly inside the first JSON frame (NEVER in URL)
      this.rawSend({
        type: "auth",
        ticket: ticketRes.ticket,
        characterBase: this.currentCharacterBase,
        displayName: this.currentDisplayName,
      });
    };

    socket.onmessage = (ev) => {
      if (this.destroyed || this.ws !== socket) return;
      const text = typeof ev.data === "string" ? ev.data : "";
      if (!text) return;
      let msg: MuseumRtServerMessage;
      try {
        msg = JSON.parse(text) as MuseumRtServerMessage;
      } catch {
        return;
      }
      this.handleServerMessage(msg);
    };

    socket.onerror = () => {
      // Close handler manages reconnect scheduling
    };

    socket.onclose = (ev) => {
      if (this.ws === socket) {
        this.ws = null;
      }
      this.stopPingLoop();
      if (this.destroyed || this.intentionalClose) return;

      const reason = ev.reason || "";
      if (ev.code === 4003 || reason === "share_revoked") {
        this.emitState({ status: "revoked", partner: null });
        return;
      }
      if (ev.code === 4004 || reason === "museum_deleted") {
        this.emitState({ status: "deleted", partner: null });
        return;
      }
      if (ev.code === 4001 || reason === "room_full") {
        this.emitState({ status: "room_full", partner: null });
        return;
      }
      if (ev.code === 4005 || reason === "replaced_by_reconnect") {
        this.emitState({ status: "disconnected", partner: null });
        return;
      }

      this.scheduleReconnect();
    };
  }

  private handleServerMessage(msg: MuseumRtServerMessage): void {
    if (msg.type === "welcome") {
      const wasReconnecting = this.reconnectAttempt > 0;
      this.reconnectAttempt = 0;
      this.seq = 0;
      this.lastSentPose = null;

      const selfPlayer = msg.players.find((p) => p.role === msg.selfRole) ?? null;
      const partner = msg.players.find((p) => p.role !== msg.selfRole) ?? null;

      this.emitState({
        status: "connected",
        selfRole: msg.selfRole,
        restored: msg.restored,
        partner,
        followState: msg.followState,
        pointedArtwork: msg.pointedArtwork,
        lastError: null,
        reconnectCount: wasReconnecting ? this.state.reconnectCount + 1 : this.state.reconnectCount,
      });

      if (msg.restored && selfPlayer) {
        this.listeners.onRestoredPose?.(selfPlayer);
      }
      this.listeners.onRemotePlayerSnapshot?.(partner, msg.serverTime);
      this.startPingLoop();
      return;
    }

    if (msg.type === "state") {
      const partner = msg.players.find((p) => p.role !== this.state.selfRole) ?? null;
      this.emitState({ partner });
      this.listeners.onRemotePlayerSnapshot?.(partner, msg.serverTime);
      return;
    }

    if (msg.type === "player_joined") {
      if (msg.player.role !== this.state.selfRole) {
        this.emitState({ partner: msg.player });
        this.listeners.onRemotePlayerSnapshot?.(msg.player, msg.serverTime);
      }
      return;
    }

    if (msg.type === "player_left") {
      if (msg.role !== this.state.selfRole) {
        this.emitState({ partner: null });
        this.listeners.onRemotePlayerSnapshot?.(null, msg.serverTime);
      }
      return;
    }

    if (msg.type === "chat") {
      const next = [...this.state.chatMessages, msg.message].slice(-80);
      this.emitState({ chatMessages: next });
      return;
    }

    if (msg.type === "emote") {
      this.eventNonce += 1;
      this.emitState({
        lastEmote: {
          senderRole: msg.senderRole,
          senderName: msg.senderName,
          emoteId: msg.emoteId,
          ts: msg.ts,
          nonce: this.eventNonce,
        },
      });
      return;
    }

    if (msg.type === "heart") {
      this.eventNonce += 1;
      this.emitState({
        lastHeart: {
          senderRole: msg.senderRole,
          senderName: msg.senderName,
          ts: msg.ts,
          nonce: this.eventNonce,
        },
      });
      return;
    }

    if (msg.type === "follow_state") {
      this.emitState({ followState: msg.followState });
      return;
    }

    if (msg.type === "artwork_pointer") {
      this.emitState({ pointedArtwork: msg.pointedArtwork });
      return;
    }

    if (msg.type === "rtt_pong") {
      const rtt = Math.max(0, Math.round(performance.now() - msg.t));
      this.rttSamples.push(rtt);
      if (this.rttSamples.length > 20) this.rttSamples.shift();
      const avg = Math.round(
        this.rttSamples.reduce((acc, v) => acc + v, 0) / this.rttSamples.length,
      );
      this.emitState({ rttMs: rtt, avgRttMs: avg });
      return;
    }

    if (msg.type === "error") {
      if (msg.code === "share_revoked") {
        this.emitState({ status: "revoked", partner: null, lastError: { code: msg.code, message: msg.message } });
      } else if (msg.code === "museum_deleted") {
        this.emitState({ status: "deleted", partner: null, lastError: { code: msg.code, message: msg.message } });
      } else if (msg.code === "room_full") {
        this.emitState({ status: "room_full", partner: null, lastError: { code: msg.code, message: msg.message } });
      } else {
        this.emitState({ lastError: { code: msg.code, message: msg.message } });
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.intentionalClose || this.reconnectTimer !== null) return;
    this.reconnectAttempt += 1;
    this.emitState({ status: "reconnecting" });
    const baseDelay = Math.min(15_000, 800 * Math.pow(1.8, Math.min(this.reconnectAttempt - 1, 6)));
    const jitter = Math.round(baseDelay * (0.75 + Math.random() * 0.5));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.openWithFreshTicket();
    }, jitter);
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.rawSend({ type: "rtt_ping", t: performance.now() });
    this.pingTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.rawSend({ type: "rtt_ping", t: performance.now() });
      }
    }, 2_500);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearTimers(): void {
    this.stopPingLoop();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private rawSend(payload: unknown): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Sends local player pose at ~13.3 Hz (within 10-15 Hz budget) strictly when connected
   * and when movement, rotation, animation state, or camera mode changed.
   */
  public sendMoveIfDue(
    pose: {
      x: number;
      y: number;
      z: number;
      rotY: number;
      animState: MuseumAnimState;
      cameraMode: MuseumCameraMode;
    },
    nowMs: number = performance.now(),
  ): boolean {
    if (this.state.status !== "connected" || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    if (nowMs - this.lastMoveSentAt < MUSEUM_RT_SEND_INTERVAL_MS) {
      return false;
    }

    const prev = this.lastSentPose;
    const changed =
      !prev ||
      Math.hypot(pose.x - prev.x, pose.z - prev.z) > 0.015 ||
      Math.abs(pose.y - prev.y) > 0.015 ||
      Math.abs(pose.rotY - prev.rotY) > 1.2 ||
      pose.animState !== prev.animState ||
      pose.cameraMode !== prev.cameraMode;
    if (!changed) return false;

    this.seq += 1;
    this.lastMoveSentAt = nowMs;
    this.lastSentPose = { ...pose };
    const sent = this.rawSend({
      type: "move",
      x: Number(pose.x.toFixed(3)),
      y: Number(pose.y.toFixed(3)),
      z: Number(pose.z.toFixed(3)),
      rotY: Number(pose.rotY.toFixed(2)),
      animState: pose.animState,
      cameraMode: pose.cameraMode,
      seq: this.seq,
      clientTime: Math.round(nowMs),
    });
    if (sent) {
      this.state = { ...this.state, movesSentCount: this.state.movesSentCount + 1 };
    }
    return sent;
  }

  public sendProfile(update: {
    characterBase?: MuseumCharacterBase;
    displayName?: string;
    cameraMode?: MuseumCameraMode;
  }): boolean {
    if (update.characterBase) this.currentCharacterBase = update.characterBase;
    if (update.displayName) this.currentDisplayName = update.displayName;
    if (this.state.status !== "connected") return false;
    return this.rawSend({ type: "profile", ...update });
  }

  public sendChat(text: string): boolean {
    const trimmed = text.trim();
    if (!trimmed || this.state.status !== "connected") return false;
    return this.rawSend({ type: "chat", text: trimmed });
  }

  public sendEmote(emoteId: MuseumEmoteId): boolean {
    if (this.state.status !== "connected") return false;
    return this.rawSend({ type: "emote", emoteId });
  }

  public sendHeart(): boolean {
    if (this.state.status !== "connected") return false;
    return this.rawSend({ type: "heart" });
  }

  public requestFollow(): boolean {
    if (this.state.status !== "connected") return false;
    return this.rawSend({ type: "follow_request" });
  }

  public respondFollow(accept: boolean): boolean {
    if (this.state.status !== "connected") return false;
    return this.rawSend({ type: "follow_respond", accept });
  }

  public stopFollow(): boolean {
    if (this.state.status !== "connected") return false;
    return this.rawSend({ type: "follow_stop" });
  }

  public pointArtwork(artworkId: string | null): boolean {
    if (this.state.status !== "connected") return false;
    return this.rawSend({ type: "point_artwork", artworkId });
  }

  public sendVoiceState(connected: boolean, muted: boolean, speaking = false): boolean {
    if (this.state.status !== "connected") return false;
    return this.rawSend({ type: "voice_state", connected, muted, speaking });
  }

  public disconnect(reason: "client_leave" | "network_drop" = "client_leave"): void {
    this.intentionalClose = reason === "client_leave";
    this.clearTimers();
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        // Browser WebSocket.close() only allows 1000 or 3000-4999
        sock.close(reason === "client_leave" ? 1000 : 4000, reason);
      } catch {
        // Ignore already-closed socket
      }
    }
    if (this.intentionalClose) {
      this.emitState({ status: "disconnected", partner: null });
    } else if (!this.destroyed) {
      this.scheduleReconnect();
    }
  }

  public dispose(): void {
    this.destroyed = true;
    this.disconnect("client_leave");
  }
}
