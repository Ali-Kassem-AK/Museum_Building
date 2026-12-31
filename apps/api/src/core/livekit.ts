/**
 * Phase 6 — Pure Web-Crypto LiveKit Cloud JWT Token Minter & Twirp RoomService Client.
 *
 * Works natively in Cloudflare Workers Free and Node 22+ with ZERO Node-only dependencies.
 *
 * Security invariants:
 * - API key & secret live ONLY in server-side Worker Secrets (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`).
 * - Participant tokens grant strictly minimal audio-only permissions (`canPublishSources: ["microphone"]`,
 *   `canPublishData: false`, `roomJoin: true`, `roomConfig.maxParticipants: 2`, 10-minute TTL).
 * - Rooms are also created/enforced with `max_participants: 2` via LiveKit's RoomService Twirp API.
 * - Stop Sharing calls `RemoveParticipant(room, "guest")`; Delete Everything calls `DeleteRoom(room)`.
 * - Never invokes AI agents, transcription, recording, telephony, or paid inference.
 */

import type { MuseumRealtimeRole } from "@our-museum/shared";

export interface LiveKitConfig {
  url: string;
  apiKey: string;
  apiSecret: string;
}

export type LiveKitTokenResult =
  | {
      ok: true;
      livekitUrl: string;
      token: string;
      roomName: string;
      identity: string;
      expiresAt: string;
    }
  | {
      ok: false;
      status: 429 | 503;
      code: "VOICE_NOT_CONFIGURED" | "VOICE_QUOTA_EXCEEDED" | "VOICE_UNAVAILABLE";
      message: string;
    };

export interface LiveKitServicePort {
  isConfigured(): boolean;
  issueParticipantToken(
    museumId: string,
    role: MuseumRealtimeRole,
    displayName: string,
    nowMs?: number,
    participantIdentity?: string,
  ): Promise<LiveKitTokenResult>;
  removeParticipant(museumId: string, identity: string): Promise<boolean>;
  deleteRoom(museumId: string): Promise<boolean>;
}

const LIVEKIT_PARTICIPANT_TOKEN_TTL_SEC = 10 * 60; // 10 minutes
const LIVEKIT_ADMIN_TOKEN_TTL_SEC = 60; // 60 seconds

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function jsonToBase64Url(obj: unknown): string {
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(obj)));
}

async function signHs256Jwt(secret: string, payload: Record<string, unknown>): Promise<string> {
  const headerB64 = jsonToBase64Url({ alg: "HS256", typ: "JWT" });
  const payloadB64 = jsonToBase64Url(payload);
  const signingInput = `${headerB64}.${payloadB64}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signingInput));
  return `${signingInput}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

export function getLiveKitRoomName(museumId: string): string {
  return `museum_${museumId}`;
}

export function toLiveKitHttpBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (trimmed.startsWith("wss://")) return `https://${trimmed.slice(6)}`;
  if (trimmed.startsWith("ws://")) return `http://${trimmed.slice(5)}`;
  return trimmed;
}

export function toLiveKitWsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (trimmed.startsWith("https://")) return `wss://${trimmed.slice(8)}`;
  if (trimmed.startsWith("http://")) return `ws://${trimmed.slice(7)}`;
  return trimmed;
}

/**
 * Mints a minimal-privilege LiveKit participant JWT for voice-only museum chat.
 */
export async function mintLiveKitParticipantJwt(
  config: LiveKitConfig,
  museumId: string,
  identity: string,
  displayName: string,
  nowMs: number = Date.now(),
): Promise<{ token: string; roomName: string; expiresAt: string }> {
  const roomName = getLiveKitRoomName(museumId);
  const nowSec = Math.floor(nowMs / 1000);
  const expSec = nowSec + LIVEKIT_PARTICIPANT_TOKEN_TTL_SEC;
  const nonceBytes = new Uint8Array(8);
  crypto.getRandomValues(nonceBytes);
  const jti = `lk_${bytesToBase64Url(nonceBytes)}`;

  const token = await signHs256Jwt(config.apiSecret, {
    iss: config.apiKey,
    sub: identity,
    name: displayName,
    jti,
    nbf: nowSec - 5,
    iat: nowSec,
    exp: expSec,
    video: {
      room: roomName,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
      canPublishSources: ["microphone"],
    },
    roomConfig: {
      name: roomName,
      maxParticipants: 2,
      emptyTimeout: 300,
    },
  });

  return {
    token,
    roomName,
    expiresAt: new Date(expSec * 1000).toISOString(),
  };
}

/**
 * Mints a short-lived admin JWT strictly for server-side LiveKit RoomService Twirp RPCs.
 */
export async function mintLiveKitAdminJwt(
  config: LiveKitConfig,
  roomName: string,
  nowMs: number = Date.now(),
): Promise<string> {
  const nowSec = Math.floor(nowMs / 1000);
  return signHs256Jwt(config.apiSecret, {
    iss: config.apiKey,
    nbf: nowSec - 5,
    iat: nowSec,
    exp: nowSec + LIVEKIT_ADMIN_TOKEN_TTL_SEC,
    video: {
      room: roomName,
      roomCreate: true,
      roomAdmin: true,
    },
  });
}

export class LiveKitCloudService implements LiveKitServicePort {
  private readonly config: LiveKitConfig | null;
  private readonly fetchImpl: typeof fetch;

  constructor(
    config: Partial<LiveKitConfig> | null | undefined,
    fetchImpl: typeof fetch = (input, init) => fetch(input, init),
  ) {
    if (
      config &&
      typeof config.url === "string" &&
      config.url.trim().length > 0 &&
      typeof config.apiKey === "string" &&
      config.apiKey.trim().length > 0 &&
      typeof config.apiSecret === "string" &&
      config.apiSecret.trim().length > 0
    ) {
      this.config = {
        url: config.url.trim(),
        apiKey: config.apiKey.trim(),
        apiSecret: config.apiSecret.trim(),
      };
    } else {
      this.config = null;
    }
    this.fetchImpl = fetchImpl;
  }

  public isConfigured(): boolean {
    return this.config !== null;
  }

  private async callRoomService(
    method: "CreateRoom" | "RemoveParticipant" | "DeleteRoom",
    roomName: string,
    payload: Record<string, unknown>,
    nowMs: number = Date.now(),
  ): Promise<{ ok: boolean; status: number; quotaExceeded: boolean }> {
    if (!this.config) return { ok: false, status: 503, quotaExceeded: false };
    const adminJwt = await mintLiveKitAdminJwt(this.config, roomName, nowMs);
    const httpBase = toLiveKitHttpBaseUrl(this.config.url);
    const fetcher = this.fetchImpl;
    try {
      const res = await fetcher(`${httpBase}/twirp/livekit.RoomService/${method}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminJwt}`,
        },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        return { ok: true, status: res.status, quotaExceeded: false };
      }
      const errText = (await res.text().catch(() => "")).toLowerCase();
      const quotaExceeded =
        res.status === 402 ||
        res.status === 429 ||
        errText.includes("quota") ||
        errText.includes("limit") ||
        errText.includes("resource_exhausted");
      return { ok: false, status: res.status, quotaExceeded };
    } catch {
      return { ok: false, status: 503, quotaExceeded: false };
    }
  }

  public async issueParticipantToken(
    museumId: string,
    role: MuseumRealtimeRole,
    displayName: string,
    nowMs: number = Date.now(),
    participantIdentity?: string,
  ): Promise<LiveKitTokenResult> {
    if (!this.config) {
      return {
        ok: false,
        status: 503,
        code: "VOICE_NOT_CONFIGURED",
        message: "Voice chat is not configured on this server yet. Text chat is still available.",
      };
    }

    const roomName = getLiveKitRoomName(museumId);
    // Ensure server-side room exists with hard max_participants: 2 before issuing join token
    const createRes = await this.callRoomService(
      "CreateRoom",
      roomName,
      {
        name: roomName,
        max_participants: 2,
        empty_timeout: 300,
      },
      nowMs,
    );
    if (!createRes.ok) {
      if (createRes.quotaExceeded) {
        return {
          ok: false,
          status: 429,
          code: "VOICE_QUOTA_EXCEEDED",
          message: "Monthly free voice minutes have been reached. You can still use text chat.",
        };
      }
      return {
        ok: false,
        status: 503,
        code: "VOICE_UNAVAILABLE",
        message: "Voice server is temporarily unavailable. You can still use text chat.",
      };
    }

    const identity = participantIdentity?.trim() || role;
    const minted = await mintLiveKitParticipantJwt(this.config, museumId, identity, displayName, nowMs);
    return {
      ok: true,
      livekitUrl: toLiveKitWsUrl(this.config.url),
      token: minted.token,
      roomName: minted.roomName,
      identity,
      expiresAt: minted.expiresAt,
    };
  }

  public async removeParticipant(museumId: string, identity: string): Promise<boolean> {
    if (!this.config) return false;
    const roomName = getLiveKitRoomName(museumId);
    const res = await this.callRoomService("RemoveParticipant", roomName, {
      room: roomName,
      identity,
    });
    return res.ok;
  }

  public async deleteRoom(museumId: string): Promise<boolean> {
    if (!this.config) return false;
    const roomName = getLiveKitRoomName(museumId);
    const res = await this.callRoomService("DeleteRoom", roomName, {
      room: roomName,
    });
    return res.ok;
  }
}
