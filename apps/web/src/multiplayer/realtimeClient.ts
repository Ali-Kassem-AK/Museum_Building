import {
  MUSEUM_RT_MAX_PLAYERS,
  MUSEUM_RT_PROFILE_COOLDOWN_MS,
  MUSEUM_RT_SEND_INTERVAL_MS,
  MUSEUM_RT_TRANSITION_MIN_INTERVAL_MS,
  normalizeAngleDeg,
  shortestAngleDeltaDeg,
  type AvatarAppearance,
  type MusicRepeatMode,
  type MusicRoomState,
  type MuseumAnimState,
  type MuseumCameraMode,
  type MuseumCharacterBase,
  type MuseumEmoteId,
  type MuseumRealtimeRole,
  type MuseumRtChatItem,
  type MuseumRtErrorCode,
  type MuseumRtFollowState,
  type MuseumRtGuestbookEntry,
  type MuseumRtHoldState,
  type MuseumRtPlayerSnapshot,
  type MuseumRtPointedArtwork,
  type MuseumRtPoseDelta,
  type MuseumRtServerMessage,
} from "@our-museum/shared";
import type { RealtimeTicketResult } from "../lib/museumApiClient.js";

/**
 * Phase 6 Authenticated Museum Multiplayer WebSocket Client (Protocol v2).
 *
 * Low-Latency, Zero-Re-Render & Scalable Multi-Player Architecture:
 * - Zero credentials in WebSocket URLs: connects to `/ws/museum?m=<museumId>` and authenticates
 *   with a short-lived signed single-use ticket inside the initial `auth` frame (`protocolVersion: 2`).
 * - Hot-path movement (`pose` / `poses`) updates the mutable remote-player map and invokes
 *   `onRemotePoseUpdate` directly into 3D interpolator refs with ZERO React re-renders.
 *   React state (`onStateChange`) is emitted ONLY when HUD-visible metadata changes (join/leave,
 *   cameraMode 1P/3P, displayName, avatar base, voice indicators, emotes, chat, follow, pointer, RTT).
 * - Outbound movement normalizes `rotY` into `[-180, 180)`, streams velocity `(vx, vz)` at ~20 Hz
 *   (`50 ms`) while moving (0 Hz when stationary), and flushes critical transitions (`walk/run -> idle`
 *   stops, starts, 1P/3P toggles, sharp turns > 25°) within `20 ms`.
 * - Tracks an arbitrary number of remote visitors (`remotePlayers[]` keyed by `participantId`)
 *   while exposing `partner` as the primary remote visitor for 2-player HUD compatibility.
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
  avatar?: AvatarAppearance;
  fetchTicket: (prefs?: {
    characterBase?: MuseumCharacterBase;
    displayName?: string;
  }) => Promise<RealtimeTicketResult>;
  fetchVoiceTicket: (displayName?: string) => Promise<
    | {
        ok: true;
        livekitUrl: string;
        token: string;
        roomName: string;
        identity: string;
        expiresAt: string;
      }
    | { ok: false; code: string; status: number }
  >;
}

export interface MultiplayerTelemetry {
  movesSentCount: number;
  posesReceivedCount: number;
  stateEmitsCount: number;
  invalidMessageCount: number;
  lastPoseReceivedAtMs: number | null;
}

export interface MultiplayerClientState {
  status: MultiplayerConnectionStatus;
  selfRole: MuseumRealtimeRole;
  selfParticipantId: string;
  maxPlayers: number;
  restored: boolean;
  /** Primary remote visitor (first remote participant) for 2-player HUD & Selfie compatibility. */
  partner: MuseumRtPlayerSnapshot | null;
  /** All currently connected remote visitors (supports 2..32 players seamlessly). */
  remotePlayers: MuseumRtPlayerSnapshot[];
  followState: MuseumRtFollowState;
  holdState: MuseumRtHoldState;
  holdEventNonce: number;
  pointedArtwork: MuseumRtPointedArtwork | null;
  chatMessages: MuseumRtChatItem[];
  lastHeart: {
    senderRole: MuseumRealtimeRole;
    senderParticipantId?: string;
    senderName: string;
    ts: number;
    nonce: number;
  } | null;
  lastEmote: {
    senderRole: MuseumRealtimeRole;
    senderParticipantId?: string;
    senderName: string;
    emoteId: MuseumEmoteId;
    startedAt: number;
    ts: number;
    nonce: number;
  } | null;
  lastError: { code: MuseumRtErrorCode; message: string } | null;
  musicState: MusicRoomState | null;
  serverTimeOffsetMs: number;
  rttMs: number | null;
  avgRttMs: number | null;
  movesSentCount: number;
  reconnectCount: number;
}

export interface MultiplayerClientListeners {
  onStateChange?: (state: MultiplayerClientState) => void;
  /** Hot-path single-player pose update (called with ZERO React re-renders). */
  onRemotePoseUpdate?: (player: MuseumRtPlayerSnapshot, serverTime: number) => void;
  /** Full roster sync on welcome/state/join/leave (updates 3D interpolator registry directly). */
  onRemoteRosterSync?: (players: MuseumRtPlayerSnapshot[], serverTime: number) => void;
  /** Phase 7 — Confirmed persisted guestbook entry broadcast from D1 -> realtime room. */
  onGuestbookAdded?: (entry: MuseumRtGuestbookEntry, revision: number) => void;
  /** Phase 7 — Confirmed owner guestbook entry deletion broadcast from D1 -> realtime room. */
  onGuestbookDeleted?: (entryId: string, revision: number) => void;
  /** Shared Music — Authoritative room playback state update. */
  onMusicState?: (musicState: MusicRoomState, serverTime: number) => void;
  /** Shared Music — Server notified that museum songs or music settings changed. */
  onMusicLibraryChanged?: (revision: number) => void;
  /** Fired on every successful room join/rejoin so clients can refresh persistent guestbook state. */
  onRoomSynced?: (reconnected: boolean) => void;
  /** Legacy 2-player callback kept for backward compatibility. */
  onRemotePlayerSnapshot?: (partner: MuseumRtPlayerSnapshot | null, serverTime: number) => void;
  onRestoredPose?: (selfPlayer: MuseumRtPlayerSnapshot) => void;
}

const DEFAULT_FOLLOW: MuseumRtFollowState = {
  status: "idle",
  leaderRole: null,
  followerRole: null,
  leaderParticipantId: null,
  followerParticipantId: null,
  updatedAt: 0,
};

const DEFAULT_HOLD: MuseumRtHoldState = {
  status: "idle",
  requestId: null,
  requesterParticipantId: null,
  targetParticipantId: null,
  expiresAt: null,
};

function toWebSocketBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (trimmed.startsWith("https://")) return `wss://${trimmed.slice(8)}`;
  if (trimmed.startsWith("http://")) return `ws://${trimmed.slice(7)}`;
  return trimmed;
}

function getPlayerKey(p: Pick<MuseumRtPlayerSnapshot, "participantId" | "role">): string {
  return p.participantId && p.participantId.length > 0 ? p.participantId : p.role;
}

function hasAvatarChanged(a?: AvatarAppearance, b?: AvatarAppearance): boolean {
  if (!a && !b) return false;
  if (!a || !b) return true;
  return (
    a.base !== b.base ||
    a.presetId !== b.presetId ||
    a.skinTone !== b.skinTone ||
    a.hairStyleId !== b.hairStyleId ||
    a.hairColor !== b.hairColor ||
    a.outfitId !== b.outfitId ||
    a.outfitColor !== b.outfitColor ||
    a.hijabColor !== b.hijabColor ||
    a.displayName !== b.displayName
  );
}

function hasHudMetadataChanged(
  prev: MuseumRtPlayerSnapshot | undefined,
  next: MuseumRtPlayerSnapshot,
): boolean {
  if (!prev) return true;
  return (
    prev.role !== next.role ||
    prev.displayName !== next.displayName ||
    prev.characterBase !== next.characterBase ||
    hasAvatarChanged(prev.avatar, next.avatar) ||
    prev.cameraMode !== next.cameraMode ||
    prev.emoteId !== next.emoteId ||
    prev.emoteUntilMs !== next.emoteUntilMs ||
    prev.voiceConnected !== next.voiceConnected ||
    prev.voiceMuted !== next.voiceMuted ||
    prev.voiceSpeaking !== next.voiceSpeaking
  );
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
  private offsetSamples: number[] = [];
  private serverTimeOffsetMs = 0;
  private currentCharacterBase: MuseumCharacterBase;
  private currentDisplayName: string;
  private currentAvatar: AvatarAppearance | null;
  private lastProfileSentAt = 0;
  private pendingProfileTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingProfilePayload: {
    characterBase?: MuseumCharacterBase;
    displayName?: string;
    cameraMode?: MuseumCameraMode;
    avatar?: AvatarAppearance;
  } | null = null;
  private eventNonce = 0;

  /** Mutable hot-path store of latest remote player poses (updated without triggering React re-renders). */
  private readonly liveRemotePlayers = new Map<string, MuseumRtPlayerSnapshot>();
  private readonly telemetry: MultiplayerTelemetry = {
    movesSentCount: 0,
    posesReceivedCount: 0,
    stateEmitsCount: 0,
    invalidMessageCount: 0,
    lastPoseReceivedAtMs: null,
  };

  private state: MultiplayerClientState;

  constructor(
    private readonly config: MultiplayerSessionConfig,
    private readonly listeners: MultiplayerClientListeners = {},
    private readonly webSocketFactory: (url: string) => WebSocket = (u) => new WebSocket(u),
  ) {
    this.currentCharacterBase = config.characterBase;
    this.currentDisplayName = config.displayName;
    this.currentAvatar = config.avatar ?? null;
    this.state = {
      status: "idle",
      selfRole: config.selfRole,
      selfParticipantId: config.selfRole,
      maxPlayers: MUSEUM_RT_MAX_PLAYERS,
      restored: false,
      partner: null,
      remotePlayers: [],
      followState: { ...DEFAULT_FOLLOW },
      holdState: { ...DEFAULT_HOLD },
      holdEventNonce: 0,
      pointedArtwork: null,
      chatMessages: [],
      lastHeart: null,
      lastEmote: null,
      lastError: null,
      musicState: null,
      serverTimeOffsetMs: 0,
      rttMs: null,
      avgRttMs: null,
      movesSentCount: 0,
      reconnectCount: 0,
    };
  }

  public getState(): MultiplayerClientState {
    return this.state;
  }

  /**
   * Returns a live snapshot merging React-facing state with the latest hot-path remote poses
   * and counters (ideal for `window.__WALK_DIAGNOSTICS__` and imperative reads without re-renders).
   */
  public getLiveState(): MultiplayerClientState {
    const remotePlayers = Array.from(this.liveRemotePlayers.values());
    return {
      ...this.state,
      remotePlayers,
      partner: remotePlayers[0] ?? null,
      movesSentCount: this.telemetry.movesSentCount,
    };
  }

  public getTelemetry(): MultiplayerTelemetry {
    return { ...this.telemetry };
  }

  public getServerTimeOffsetMs(): number {
    return this.serverTimeOffsetMs;
  }

  private recordServerClockSample(serverTime: number, rttMs = 0): void {
    const estimatedNow = Date.now() - rttMs / 2;
    const sample = Math.round(serverTime - estimatedNow);
    this.offsetSamples.push(sample);
    if (this.offsetSamples.length > 9) this.offsetSamples.shift();
    const sorted = [...this.offsetSamples].sort((a, b) => a - b);
    this.serverTimeOffsetMs = sorted[Math.floor(sorted.length / 2)] ?? sample;
  }

  private emitState(patch: Partial<MultiplayerClientState>): void {
    this.telemetry.stateEmitsCount += 1;
    this.state = {
      ...this.state,
      ...patch,
      movesSentCount: this.telemetry.movesSentCount,
    };
    this.listeners.onStateChange?.(this.state);
  }

  private buildRosterPatch(): Pick<MultiplayerClientState, "remotePlayers" | "partner"> {
    const remotePlayers = Array.from(this.liveRemotePlayers.values()).map((p) => ({ ...p }));
    return {
      remotePlayers,
      partner: remotePlayers[0] ?? null,
    };
  }

  private clearLiveRemotes(serverTime: number): void {
    if (this.liveRemotePlayers.size > 0) {
      this.liveRemotePlayers.clear();
      this.listeners.onRemoteRosterSync?.([], serverTime);
      this.listeners.onRemotePlayerSnapshot?.(null, serverTime);
    }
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
        this.clearLiveRemotes(Date.now());
        this.emitState({ status: "revoked", partner: null, remotePlayers: [] });
        return;
      }
      if (ticketRes.code === "MUSEUM_NOT_FOUND" || ticketRes.code === "SHARE_INVALID") {
        this.clearLiveRemotes(Date.now());
        this.emitState({ status: "deleted", partner: null, remotePlayers: [] });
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
      // Send signed ticket strictly inside the first JSON frame (NEVER in URL) with protocolVersion 2
      this.rawSend({
        type: "auth",
        ticket: ticketRes.ticket,
        characterBase: this.currentCharacterBase,
        displayName: this.currentDisplayName,
        protocolVersion: 2,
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
        this.clearLiveRemotes(Date.now());
        this.emitState({ status: "revoked", partner: null, remotePlayers: [] });
        return;
      }
      if (ev.code === 4004 || reason === "museum_deleted") {
        this.clearLiveRemotes(Date.now());
        this.emitState({ status: "deleted", partner: null, remotePlayers: [] });
        return;
      }
      if (ev.code === 4001 || reason === "room_full") {
        this.clearLiveRemotes(Date.now());
        this.emitState({ status: "room_full", partner: null, remotePlayers: [] });
        return;
      }
      if (ev.code === 4005 || reason === "replaced_by_reconnect") {
        this.clearLiveRemotes(Date.now());
        this.emitState({ status: "disconnected", partner: null, remotePlayers: [] });
        return;
      }

      this.scheduleReconnect();
    };
  }

  private applyPoseDelta(delta: MuseumRtPoseDelta, serverTime: number): boolean {
    if (delta.participantId === this.state.selfParticipantId) return false;

    const existing = this.liveRemotePlayers.get(delta.participantId);
    let uiChanged = false;
    let next: MuseumRtPlayerSnapshot;

    if (existing) {
      if (existing.cameraMode !== delta.cameraMode) {
        uiChanged = true;
      }
      next = {
        ...existing,
        participantId: delta.participantId,
        role: delta.role,
        x: delta.x,
        y: delta.y,
        z: delta.z,
        rotY: delta.rotY,
        vx: delta.vx,
        vz: delta.vz,
        animState: delta.animState,
        cameraMode: delta.cameraMode,
        lastAckSeq: delta.seq,
        ...(typeof delta.ts === "number" ? { ts: delta.ts } : {}),
      };
    } else {
      uiChanged = true;
      next = {
        participantId: delta.participantId,
        role: delta.role,
        displayName: delta.role === "host" ? "Host" : "Guest",
        characterBase: delta.role === "host" ? "male" : "female",
        cameraMode: delta.cameraMode,
        animState: delta.animState,
        x: delta.x,
        y: delta.y,
        z: delta.z,
        rotY: delta.rotY,
        vx: delta.vx,
        vz: delta.vz,
        lastAckSeq: delta.seq,
        ...(typeof delta.ts === "number" ? { ts: delta.ts } : {}),
        emoteId: null,
        emoteUntilMs: 0,
        voiceConnected: false,
        voiceMuted: true,
        voiceSpeaking: false,
      };
    }

    this.liveRemotePlayers.set(delta.participantId, next);
    this.telemetry.posesReceivedCount += 1;
    this.telemetry.lastPoseReceivedAtMs =
      typeof performance !== "undefined" ? performance.now() : Date.now();

    this.listeners.onRemotePoseUpdate?.(next, serverTime);
    const primary = this.liveRemotePlayers.values().next().value as
      | MuseumRtPlayerSnapshot
      | undefined;
    if (primary && getPlayerKey(primary) === delta.participantId) {
      this.listeners.onRemotePlayerSnapshot?.(primary, serverTime);
    }

    return uiChanged;
  }

  private handleServerMessage(msg: MuseumRtServerMessage): void {
    if (msg.type === "pose") {
      const uiChanged = this.applyPoseDelta(msg.pose, msg.serverTime);
      if (uiChanged) {
        this.emitState(this.buildRosterPatch());
      }
      return;
    }

    if (msg.type === "poses") {
      let uiChanged = false;
      for (const delta of msg.poses) {
        if (this.applyPoseDelta(delta, msg.serverTime)) {
          uiChanged = true;
        }
      }
      if (uiChanged) {
        this.emitState(this.buildRosterPatch());
      }
      return;
    }

    if (msg.type === "welcome") {
      const wasReconnecting = this.reconnectAttempt > 0;
      this.reconnectAttempt = 0;
      this.seq = 0;
      this.lastSentPose = null;

      const selfParticipantId = msg.selfParticipantId ?? msg.selfRole;
      let selfPlayer: MuseumRtPlayerSnapshot | null = null;
      this.liveRemotePlayers.clear();

      for (const p of msg.players) {
        const pid = getPlayerKey(p);
        const normalized: MuseumRtPlayerSnapshot = { ...p, participantId: pid };
        if (pid === selfParticipantId) {
          selfPlayer = normalized;
        } else {
          this.liveRemotePlayers.set(pid, normalized);
        }
      }

      const roster = this.buildRosterPatch();
      this.recordServerClockSample(msg.serverTime, 0);
      const nextMusicState = msg.musicState ?? this.state.musicState;
      this.emitState({
        status: "connected",
        selfRole: msg.selfRole,
        selfParticipantId,
        maxPlayers: msg.maxPlayers ?? MUSEUM_RT_MAX_PLAYERS,
        restored: msg.restored,
        ...roster,
        followState: msg.followState,
        holdState: msg.holdState ?? { ...DEFAULT_HOLD },
        pointedArtwork: msg.pointedArtwork,
        musicState: nextMusicState,
        serverTimeOffsetMs: this.serverTimeOffsetMs,
        lastError: null,
        reconnectCount: wasReconnecting ? this.state.reconnectCount + 1 : this.state.reconnectCount,
      });

      if (msg.musicState) {
        this.listeners.onMusicState?.(msg.musicState, msg.serverTime);
      }

      if (msg.restored && selfPlayer) {
        this.listeners.onRestoredPose?.(selfPlayer);
      }
      this.listeners.onRemoteRosterSync?.(roster.remotePlayers, msg.serverTime);
      this.listeners.onRemotePlayerSnapshot?.(roster.partner, msg.serverTime);
      this.listeners.onRoomSynced?.(wasReconnecting);
      // Post-auth validated profile sync (Section 7.5): replays full avatar on join & reconnect
      if (this.currentAvatar) {
        this.lastProfileSentAt = Date.now();
        this.rawSend({
          type: "profile",
          characterBase: this.currentAvatar.base,
          ...(this.currentAvatar.displayName ? { displayName: this.currentAvatar.displayName } : {}),
          avatar: this.currentAvatar,
        });
      }
      this.startPingLoop();
      return;
    }

    if (msg.type === "state") {
      const selfPid = this.state.selfParticipantId;
      const incomingKeys = new Set<string>();
      let uiChanged = false;

      for (const p of msg.players) {
        const pid = getPlayerKey(p);
        if (pid === selfPid) continue;
        incomingKeys.add(pid);
        const normalized: MuseumRtPlayerSnapshot = { ...p, participantId: pid };
        const prev = this.liveRemotePlayers.get(pid);
        if (hasHudMetadataChanged(prev, normalized)) {
          uiChanged = true;
        }
        this.liveRemotePlayers.set(pid, normalized);
        this.listeners.onRemotePoseUpdate?.(normalized, msg.serverTime);
      }

      for (const existingKey of Array.from(this.liveRemotePlayers.keys())) {
        if (!incomingKeys.has(existingKey)) {
          this.liveRemotePlayers.delete(existingKey);
          uiChanged = true;
        }
      }

      const remoteList = Array.from(this.liveRemotePlayers.values());
      this.listeners.onRemoteRosterSync?.(remoteList, msg.serverTime);
      this.listeners.onRemotePlayerSnapshot?.(remoteList[0] ?? null, msg.serverTime);

      if (uiChanged) {
        this.emitState(this.buildRosterPatch());
      }
      return;
    }

    if (msg.type === "player_joined") {
      const pid = getPlayerKey(msg.player);
      if (pid !== this.state.selfParticipantId) {
        const normalized: MuseumRtPlayerSnapshot = { ...msg.player, participantId: pid };
        this.liveRemotePlayers.set(pid, normalized);
        const roster = this.buildRosterPatch();
        this.emitState(roster);
        this.listeners.onRemoteRosterSync?.(roster.remotePlayers, msg.serverTime);
        this.listeners.onRemotePlayerSnapshot?.(roster.partner, msg.serverTime);
      }
      return;
    }

    if (msg.type === "player_left") {
      const pid = msg.participantId ?? msg.role;
      if (pid !== this.state.selfParticipantId && this.liveRemotePlayers.delete(pid)) {
        const roster = this.buildRosterPatch();
        this.emitState(roster);
        this.listeners.onRemoteRosterSync?.(roster.remotePlayers, msg.serverTime);
        this.listeners.onRemotePlayerSnapshot?.(roster.partner, msg.serverTime);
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
      const startedAt = msg.startedAt ?? msg.ts;
      this.emitState({
        lastEmote: {
          senderRole: msg.senderRole,
          ...(msg.senderParticipantId ? { senderParticipantId: msg.senderParticipantId } : {}),
          senderName: msg.senderName,
          emoteId: msg.emoteId,
          startedAt,
          ts: msg.ts,
          nonce: this.eventNonce,
        },
      });
      return;
    }

    if (msg.type === "hold_state") {
      this.eventNonce += 1;
      this.emitState({
        holdState: {
          status: msg.status,
          requestId: msg.requestId,
          requesterParticipantId: msg.requesterParticipantId ?? null,
          targetParticipantId: msg.targetParticipantId ?? null,
          expiresAt: msg.expiresAt ?? null,
          ...(msg.reason ? { reason: msg.reason } : {}),
        },
        holdEventNonce: this.eventNonce,
      });
      return;
    }

    if (msg.type === "heart") {
      this.eventNonce += 1;
      this.emitState({
        lastHeart: {
          senderRole: msg.senderRole,
          ...(msg.senderParticipantId ? { senderParticipantId: msg.senderParticipantId } : {}),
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

    if (msg.type === "guestbook_added") {
      this.listeners.onGuestbookAdded?.(msg.entry, msg.revision);
      return;
    }

    if (msg.type === "guestbook_deleted") {
      this.listeners.onGuestbookDeleted?.(msg.entryId, msg.revision);
      return;
    }

    if (msg.type === "music_state") {
      // Server is the only writer; ignore stale revisions
      if (this.state.musicState && msg.musicState.revision < this.state.musicState.revision) {
        return;
      }
      this.emitState({ musicState: msg.musicState });
      this.listeners.onMusicState?.(msg.musicState, msg.serverTime);
      return;
    }

    if (msg.type === "music_library_changed") {
      this.listeners.onMusicLibraryChanged?.(msg.revision);
      return;
    }

    if (msg.type === "rtt_pong") {
      // Discard samples queued while the tab was hidden so wake spikes don't pollute ping for a minute
      if (typeof document !== "undefined" && document.hidden) return;
      const rtt = Math.max(0, Math.round(performance.now() - msg.t));
      this.rttSamples.push(rtt);
      if (this.rttSamples.length > 9) this.rttSamples.shift();
      // Use median of recent samples so a single GC/wake outlier doesn't skew reported ping
      const sorted = [...this.rttSamples].sort((a, b) => a - b);
      const avg = sorted[Math.floor(sorted.length / 2)] ?? rtt;
      this.recordServerClockSample(msg.serverTime, avg);
      // Update RTT telemetry in place WITHOUT triggering a full React WalkDemo re-render every 2.5s!
      this.state.rttMs = rtt;
      this.state.avgRttMs = avg;
      this.state.serverTimeOffsetMs = this.serverTimeOffsetMs;
      return;
    }

    if (msg.type === "error") {
      if (msg.code === "invalid_message") {
        this.telemetry.invalidMessageCount += 1;
      }
      if (msg.code === "share_revoked") {
        this.clearLiveRemotes(Date.now());
        this.emitState({
          status: "revoked",
          partner: null,
          remotePlayers: [],
          lastError: { code: msg.code, message: msg.message },
        });
      } else if (msg.code === "museum_deleted") {
        this.clearLiveRemotes(Date.now());
        this.emitState({
          status: "deleted",
          partner: null,
          remotePlayers: [],
          lastError: { code: msg.code, message: msg.message },
        });
      } else if (msg.code === "room_full") {
        this.clearLiveRemotes(Date.now());
        this.emitState({
          status: "room_full",
          partner: null,
          remotePlayers: [],
          lastError: { code: msg.code, message: msg.message },
        });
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
    if (this.pendingProfileTimer !== null) {
      clearTimeout(this.pendingProfileTimer);
      this.pendingProfileTimer = null;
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
   * Forces an immediate outbound pose sync (used right after reconnect so the server converges
   * to the player's true local position instead of teleporting the player backwards).
   */
  public forceSendPose(
    pose: {
      x: number;
      y: number;
      z: number;
      rotY: number;
      vx?: number;
      vz?: number;
      animState: MuseumAnimState;
      cameraMode: MuseumCameraMode;
    },
    nowMs: number = performance.now(),
  ): boolean {
    this.lastSentPose = null;
    this.lastMoveSentAt = 0;
    return this.sendMoveIfDue(pose, nowMs);
  }

  /**
   * Sends local player pose + velocity at 12 Hz (83 ms) ONLY when changed (0 Hz when stationary)
   * with sequence number & timestamp, plus fast 20 ms transition flushes on stop/start/cameraMode/sharp turn.
   * Never triggers React re-renders.
   */
  public sendMoveIfDue(
    pose: {
      x: number;
      y: number;
      z: number;
      rotY: number;
      vx?: number;
      vz?: number;
      animState: MuseumAnimState;
      cameraMode: MuseumCameraMode;
    },
    nowMs: number = performance.now(),
  ): boolean {
    if (this.state.status !== "connected" || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }

    const normRotY = normalizeAngleDeg(pose.rotY);
    const prev = this.lastSentPose;
    const rotDelta = prev ? Math.abs(shortestAngleDeltaDeg(prev.rotY, normRotY)) : 180;
    const posDelta = prev ? Math.hypot(pose.x - prev.x, pose.z - prev.z) : Infinity;
    const yDelta = prev ? Math.abs(pose.y - prev.y) : Infinity;

    const animChanged = !prev || pose.animState !== prev.animState;
    const cameraChanged = !prev || pose.cameraMode !== prev.cameraMode;
    const changed = posDelta > 0.01 || yDelta > 0.01 || rotDelta > 1.0 || animChanged || cameraChanged;
    if (!changed) return false;

    const isCriticalTransition = animChanged || cameraChanged || rotDelta > 25;
    const minIntervalMs = isCriticalTransition
      ? MUSEUM_RT_TRANSITION_MIN_INTERVAL_MS
      : MUSEUM_RT_SEND_INTERVAL_MS;
    if (nowMs - this.lastMoveSentAt < minIntervalMs) {
      return false;
    }

    const vx =
      pose.animState === "idle" || typeof pose.vx !== "number" || !Number.isFinite(pose.vx)
        ? 0
        : Number(Math.max(-20, Math.min(20, pose.vx)).toFixed(2));
    const vz =
      pose.animState === "idle" || typeof pose.vz !== "number" || !Number.isFinite(pose.vz)
        ? 0
        : Number(Math.max(-20, Math.min(20, pose.vz)).toFixed(2));

    this.seq += 1;
    this.lastMoveSentAt = nowMs;
    this.lastSentPose = {
      x: pose.x,
      y: pose.y,
      z: pose.z,
      rotY: normRotY,
      animState: pose.animState,
      cameraMode: pose.cameraMode,
    };

    const sent = this.rawSend({
      type: "move",
      x: Number(pose.x.toFixed(3)),
      y: Number(pose.y.toFixed(3)),
      z: Number(pose.z.toFixed(3)),
      rotY: Number(normRotY.toFixed(2)),
      vx,
      vz,
      animState: pose.animState,
      cameraMode: pose.cameraMode,
      seq: this.seq,
      clientTime: Math.round(nowMs),
    });
    if (sent) {
      this.telemetry.movesSentCount += 1;
      // Keep counter fresh on state object without invoking React onStateChange
      this.state.movesSentCount = this.telemetry.movesSentCount;
    }
    return sent;
  }

  public sendProfile(update: {
    characterBase?: MuseumCharacterBase;
    displayName?: string;
    cameraMode?: MuseumCameraMode;
    avatar?: AvatarAppearance;
  }): boolean {
    if (update.avatar) {
      this.currentAvatar = update.avatar;
      this.currentCharacterBase = update.avatar.base;
      if (update.avatar.displayName) this.currentDisplayName = update.avatar.displayName;
    } else {
      if (update.characterBase) this.currentCharacterBase = update.characterBase;
      if (update.displayName) this.currentDisplayName = update.displayName;
    }
    if (this.state.status !== "connected") return false;

    const isIdentityChange =
      update.avatar !== undefined ||
      update.characterBase !== undefined ||
      update.displayName !== undefined;
    const now = Date.now();
    if (isIdentityChange && now - this.lastProfileSentAt < MUSEUM_RT_PROFILE_COOLDOWN_MS) {
      // Queue latest profile update so rapid edits respect the server 1/2s rate limit without dropping changes
      this.pendingProfilePayload = { ...(this.pendingProfilePayload ?? {}), ...update };
      if (this.pendingProfileTimer === null) {
        const waitMs = Math.max(50, MUSEUM_RT_PROFILE_COOLDOWN_MS - (now - this.lastProfileSentAt) + 40);
        this.pendingProfileTimer = setTimeout(() => {
          this.pendingProfileTimer = null;
          const queued = this.pendingProfilePayload;
          this.pendingProfilePayload = null;
          if (queued && this.state.status === "connected") {
            this.lastProfileSentAt = Date.now();
            this.rawSend({ type: "profile", ...queued });
          }
        }, waitMs);
      }
      return true;
    }
    if (isIdentityChange) this.lastProfileSentAt = now;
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

  public cancelEmote(): boolean {
    if (this.state.status !== "connected") return false;
    return this.rawSend({ type: "emote_cancel" });
  }

  public requestHoldHands(losClear = true): boolean {
    if (this.state.status !== "connected") return false;
    return this.rawSend({ type: "hold_request", losClear });
  }

  public respondHoldHands(requestId: string, accept: boolean, losClear = true): boolean {
    if (this.state.status !== "connected") return false;
    return this.rawSend({ type: "hold_respond", requestId, accept, losClear });
  }

  public cancelHoldHands(): boolean {
    if (this.state.status !== "connected") return false;
    return this.rawSend({ type: "hold_cancel" });
  }

  public endHoldHands(reason: "user" | "wall_blocked" = "user"): boolean {
    if (this.state.status !== "connected") return false;
    return this.rawSend({ type: "hold_end", reason });
  }

  public sendHeart(): boolean {
    if (this.state.status !== "connected") return false;
    return this.rawSend({ type: "heart" });
  }

  public requestFollow(targetParticipantId?: string): boolean {
    if (this.state.status !== "connected") return false;
    return this.rawSend(
      targetParticipantId ? { type: "follow_request", targetParticipantId } : { type: "follow_request" },
    );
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

  public sendMusicAction(payload: {
    action:
      | "play"
      | "pause"
      | "select"
      | "play_next"
      | "next"
      | "prev"
      | "seek"
      | "set_shuffle"
      | "set_repeat"
      | "join_start"
      | "song_ended"
      | "song_error";
    songId?: string;
    position?: number;
    shuffle?: boolean;
    repeat?: MusicRepeatMode;
    baseRevision?: number;
  }): boolean {
    if (this.state.status !== "connected") return false;
    return this.rawSend({ type: "music_action", ...payload });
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
      this.clearLiveRemotes(Date.now());
      this.emitState({ status: "disconnected", partner: null, remotePlayers: [] });
    } else if (!this.destroyed) {
      this.scheduleReconnect();
    }
  }

  public dispose(): void {
    this.destroyed = true;
    this.disconnect("client_leave");
  }
}
