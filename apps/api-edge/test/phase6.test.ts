import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { verifyMuseumRealtimeTicket } from "@our-museum/shared";
import { LiveKitCloudService, mintLiveKitParticipantJwt } from "../../api/src/core/livekit.js";
import { MemoryMuseumRepository, MemoryPrivateObjectStore } from "../../api/src/core/ports.js";
import { MuseumApiService, type RealtimeRoomAdminPort } from "../../api/src/core/service.js";

function loadEmptyFixture(): Record<string, unknown> {
  const raw = JSON.parse(
    readFileSync(resolve(process.cwd(), "../../packages/shared/examples/museum.example.json"), "utf8"),
  ) as Record<string, unknown>;
  return { ...raw, artworks: [], audioNotes: [] };
}

function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const payloadB64 = jwt.split(".")[1]!;
  const padded = payloadB64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (payloadB64.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, "base64").toString("utf8")) as Record<string, unknown>;
}

describe("Phase 6 — Backend Realtime Tickets, LiveKit Voice Tokens & Revocation Integration", () => {
  it("mints verified owner & guest realtime tickets, enforces passcode/revocation/deletion, and triggers room & voice eviction", async () => {
    const repo = new MemoryMuseumRepository();
    const objects = new MemoryPrivateObjectStore();
    const rtSecret = "phase6-rt-secret-0123456789abcdef";
    const nowMs = 1_765_000_000_000;

    const adminCalls: string[] = [];
    const realtimeAdmin: RealtimeRoomAdminPort = {
      async evictGuest(museumId) {
        adminCalls.push(`rt:evict:${museumId}`);
        return true;
      },
      async closeRoom(museumId) {
        adminCalls.push(`rt:close:${museumId}`);
        return true;
      },
    };

    const lkRequests: Array<{ url: string; body: Record<string, unknown> }> = [];
    let lkStatus = 200;
    const livekit = new LiveKitCloudService(
      {
        url: "wss://our-museum-test.livekit.cloud",
        apiKey: "APIkeyTest123",
        apiSecret: "super-secret-livekit-signing-key-0123456789",
      },
      (async (url: string | URL | Request, init?: RequestInit) => {
        lkRequests.push({
          url: String(url),
          body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
        });
        return new Response(JSON.stringify(lkStatus === 200 ? { name: "ok" } : { msg: "quota limit exceeded" }), {
          status: lkStatus,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch,
    );

    const svc = new MuseumApiService({
      repo,
      objects,
      signingSecret: "api-signing-secret-0123456789abcdef",
      realtimeTicketSecret: rtSecret,
      realtimeAdmin,
      livekit,
      nowFn: () => nowMs,
    });

    const created = await svc.createMuseum(loadEmptyFixture(), "127.0.0.1");
    expect(created.status).toBe(201);
    const { museumId, ownerToken } = created.body as { museumId: string; ownerToken: string };

    // 1. Owner ticket mints cleanly with role="host" and verifies with shared secret
    const ownerRt = await svc.issueOwnerRealtimeTicket(
      museumId,
      `Bearer ${ownerToken}`,
      { characterBase: "male", displayName: "Ahmed" },
      "127.0.0.1",
    );
    expect(ownerRt.status).toBe(200);
    const ownerTicket = (ownerRt.body as { ticket: string }).ticket;
    const verifiedOwner = await verifyMuseumRealtimeTicket(rtSecret, ownerTicket, nowMs);
    expect(verifiedOwner.ok).toBe(true);
    if (verifiedOwner.ok) {
      expect(verifiedOwner.payload.role).toBe("host");
      expect(verifiedOwner.payload.museumId).toBe(museumId);
      expect(verifiedOwner.payload.displayName).toBe("Ahmed");
    }

    // Wrong owner token rejected
    expect(
      (await svc.issueOwnerRealtimeTicket(museumId, "Bearer om_own_wrong0000000000", {}, "127.0.0.1")).status,
    ).toBe(403);

    // 2. Passcode-protected share requires valid passcode for guest realtime & voice tickets
    const shareRes = await svc.upsertShareLink(
      museumId,
      `Bearer ${ownerToken}`,
      { passcode: "secret-heart", expiresInHours: 2 },
      "127.0.0.1",
    );
    expect(shareRes.status).toBe(201);
    const { shareToken } = shareRes.body as { shareToken: string };

    expect((await svc.issueGuestRealtimeTicket({ shareToken }, "127.0.0.1")).status).toBe(401);
    expect((await svc.issueGuestRealtimeTicket({ shareToken, passcode: "wrong" }, "127.0.0.1")).status).toBe(401);

    const guestRt = await svc.issueGuestRealtimeTicket(
      { shareToken, passcode: "secret-heart", characterBase: "female", displayName: "Sara" },
      "127.0.0.1",
    );
    expect(guestRt.status).toBe(200);
    const verifiedGuest = await verifyMuseumRealtimeTicket(
      rtSecret,
      (guestRt.body as { ticket: string }).ticket,
      nowMs,
    );
    expect(verifiedGuest.ok).toBe(true);
    if (verifiedGuest.ok) {
      expect(verifiedGuest.payload.role).toBe("guest");
      expect(verifiedGuest.payload.museumId).toBe(museumId);
    }

    // 3. LiveKit voice ticket enforces CreateRoom(max_participants: 2) and minimal audio-only JWT claims
    const voiceRes = await svc.issueOwnerVoiceTicket(
      museumId,
      `Bearer ${ownerToken}`,
      { displayName: "Ahmed" },
      "127.0.0.1",
    );
    expect(voiceRes.status).toBe(200);
    const voiceBody = voiceRes.body as { token: string; livekitUrl: string; roomName: string };
    expect(voiceBody.livekitUrl).toBe("wss://our-museum-test.livekit.cloud");
    expect(lkRequests[0]?.url).toContain("/twirp/livekit.RoomService/CreateRoom");
    expect(lkRequests[0]?.body).toMatchObject({ name: `museum_${museumId}`, max_participants: 2 });

    const jwtPayload = decodeJwtPayload(voiceBody.token);
    expect(jwtPayload.sub).toBe("host");
    expect(jwtPayload.iss).toBe("APIkeyTest123");
    expect(jwtPayload.video).toMatchObject({
      room: `museum_${museumId}`,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
      canPublishSources: ["microphone"],
    });
    expect(jwtPayload.roomConfig).toMatchObject({ maxParticipants: 2 });

    // LiveKit free-plan quota exhaustion returns honest 429 VOICE_QUOTA_EXCEEDED
    lkStatus = 429;
    const quotaVoice = await svc.issueGuestVoiceTicket(
      { shareToken, passcode: "secret-heart" },
      "127.0.0.1",
    );
    expect(quotaVoice.status).toBe(429);
    expect((quotaVoice.body as { code: string }).code).toBe("VOICE_QUOTA_EXCEEDED");
    lkStatus = 200;

    // 4. Stop Sharing triggers BOTH realtime guest eviction AND LiveKit RemoveParticipant, and blocks future guest tickets
    const rev = await svc.revokeShareLink(museumId, `Bearer ${ownerToken}`);
    expect(rev.status).toBe(200);
    expect(adminCalls).toContain(`rt:evict:${museumId}`);
    expect(
      lkRequests.some(
        (r) =>
          r.url.includes("/RemoveParticipant") &&
          r.body.room === `museum_${museumId}` &&
          r.body.identity === "guest",
      ),
    ).toBe(true);
    expect((await svc.issueGuestRealtimeTicket({ shareToken, passcode: "secret-heart" }, "127.0.0.1")).status).toBe(410);
    expect((await svc.issueGuestVoiceTicket({ shareToken, passcode: "secret-heart" }, "127.0.0.1")).status).toBe(410);

    // 5. Delete Everything triggers BOTH realtime closeRoom AND LiveKit DeleteRoom
    const del = await svc.deleteMuseum(museumId, `Bearer ${ownerToken}`);
    expect(del.status).toBe(200);
    expect(adminCalls).toContain(`rt:close:${museumId}`);
    expect(
      lkRequests.some((r) => r.url.includes("/DeleteRoom") && r.body.room === `museum_${museumId}`),
    ).toBe(true);
    expect((await svc.issueOwnerRealtimeTicket(museumId, `Bearer ${ownerToken}`, {}, "127.0.0.1")).status).toBe(404);

    // 6. Unconfigured LiveKit returns honest 503 VOICE_NOT_CONFIGURED (never crashes)
    const noLkSvc = new MuseumApiService({
      repo,
      objects,
      signingSecret: "api-signing-secret-0123456789abcdef",
      livekit: new LiveKitCloudService(null),
      nowFn: () => nowMs,
    });
    const c2 = await noLkSvc.createMuseum(loadEmptyFixture(), "127.0.0.1");
    const m2 = c2.body as { museumId: string; ownerToken: string };
    const noVoice = await noLkSvc.issueOwnerVoiceTicket(m2.museumId, `Bearer ${m2.ownerToken}`, {}, "127.0.0.1");
    expect(noVoice.status).toBe(503);
    expect((noVoice.body as { code: string }).code).toBe("VOICE_NOT_CONFIGURED");

    // Direct JWT mint smoke check
    const direct = await mintLiveKitParticipantJwt(
      { url: "wss://x.livekit.cloud", apiKey: "k", apiSecret: "s" },
      "mus_direct",
      "guest",
      "Sara",
      nowMs,
    );
    expect(direct.token.split(".")).toHaveLength(3);
  });

  it("invokes fetch without binding LiveKitCloudService as `this` (Cloudflare workerd Illegal invocation regression)", async () => {
    function strictWorkerdFetch(this: unknown): Promise<Response> {
      if (this !== undefined && this !== globalThis) {
        throw new TypeError("Illegal invocation");
      }
      return Promise.resolve(new Response("{}", { status: 200 }));
    }

    const lk = new LiveKitCloudService(
      {
        url: "wss://our-museum-test.livekit.cloud",
        apiKey: "APIkeyTest123",
        apiSecret: "super-secret-livekit-test-value-0123456789",
      },
      strictWorkerdFetch as unknown as typeof fetch,
    );
    const res = await lk.issueParticipantToken("mus_workerd", "host", "Host");
    expect(res.ok).toBe(true);
  });
});
