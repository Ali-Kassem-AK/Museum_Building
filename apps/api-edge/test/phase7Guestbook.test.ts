import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  GUESTBOOK_MAX_ENTRIES,
  type GuestbookEntry,
  type Museum,
} from "@our-museum/shared";
import { MemoryMuseumRepository, MemoryPrivateObjectStore } from "../../api/src/core/ports.js";
import { MuseumApiService, type RealtimeRoomAdminPort } from "../../api/src/core/service.js";
import { buildApp } from "../../api/src/app.js";

function makeMuseumDoc(allowGuestbook = true): Museum {
  const raw = JSON.parse(
    readFileSync(
      resolve(process.cwd(), "../../packages/shared/examples/museum.example.json"),
      "utf8",
    ),
  ) as Museum;
  const welcomeSlot = raw.layout.slots.find((s) => s.special === "welcome") ?? raw.layout.slots[0]!;
  return {
    ...raw,
    artworks: [],
    audioNotes: [],
    guestbookEntries: [],
    wallTexts: [
      {
        id: "wt_welcome",
        slotId: welcomeSlot.id,
        role: "welcome",
        text: { en: "Welcome Sara ❤️", ar: "أهلاً سارة ❤️" },
        styleId: "golden-engraved",
        fontId: "amiri",
        color: "#D4A338",
        scale: 1,
        direction: "auto",
        animation: "sparkle",
      },
    ],
    settings: {
      ...(raw.settings ?? {}),
      defaultView: "first",
      allowGuestbook,
    },
  };
}

describe("Phase 7 — Persistent Guestbook Security, Concurrency & Broadcast Guarantees", () => {
  it("enforces guest/owner roles, passcode, expiry, revocation, allowGuestbook, slot/length/XSS, rate limit, moderation delete, and zero-broadcast on DB failure", async () => {
    const repo = new MemoryMuseumRepository();
    const objects = new MemoryPrivateObjectStore();
    let nowMs = 1_765_000_000_000;

    const broadcasts: Array<{ kind: "added" | "deleted"; museumId: string; id: string; revision: number }> = [];
    const realtimeAdmin: RealtimeRoomAdminPort = {
      async evictGuest() {
        return true;
      },
      async closeRoom() {
        return true;
      },
      async broadcastGuestbookAdded(museumId, entry, revision) {
        broadcasts.push({ kind: "added", museumId, id: entry.id, revision });
        return true;
      },
      async broadcastGuestbookDeleted(museumId, entryId, revision) {
        broadcasts.push({ kind: "deleted", museumId, id: entryId, revision });
        return true;
      },
    };

    const svc = new MuseumApiService({
      repo,
      objects,
      signingSecret: "phase7-signing-secret-0123456789abcdef",
      realtimeAdmin,
      nowFn: () => nowMs,
    });

    const fixture = makeMuseumDoc(true);
    const guestbookSlotId = fixture.layout.slots.find((s) => s.special === "guestbook")!.id;
    const artworkSlotId = fixture.layout.slots.find((s) => s.kind === "image")!.id;

    // Create museum + passcode-protected share link
    const created = await svc.createMuseum(fixture, "10.0.0.1");
    expect(created.status).toBe(201);
    const { museumId, ownerToken } = created.body as { museumId: string; ownerToken: string };

    const shareRes = await svc.upsertShareLink(
      museumId,
      `Bearer ${ownerToken}`,
      { passcode: "love1234", expiresInHours: 24 },
      "10.0.0.1",
    );
    expect(shareRes.status).toBe(201);
    const { shareToken } = shareRes.body as { shareToken: string };

    // 1. Passcode bypass MUST fail
    const noPass = await svc.submitGuestGuestbookEntry(
      { shareToken, slotId: guestbookSlotId, text: "Trying to bypass passcode" },
      "10.0.0.2",
    );
    expect(noPass.status).toBe(401);
    expect((noPass.body as { code: string }).code).toBe("PASSCODE_REQUIRED");

    const wrongPass = await svc.submitGuestGuestbookEntry(
      { shareToken, passcode: "wrong999", slotId: guestbookSlotId, text: "Wrong passcode" },
      "10.0.0.2",
    );
    expect(wrongPass.status).toBe(401);
    expect((wrongPass.body as { code: string }).code).toBe("WRONG_PASSCODE");
    expect(broadcasts).toHaveLength(0);

    // 2. Client cannot smuggle authorRole or arbitrary fields (strict Zod rejects extra keys)
    const smuggled = await svc.submitGuestGuestbookEntry(
      {
        shareToken,
        passcode: "love1234",
        slotId: guestbookSlotId,
        text: "Spoof attempt",
        authorRole: "host",
      },
      "10.0.0.2",
    );
    expect(smuggled.status).toBe(400);

    // 3. Invalid slot / artwork slot rejected
    const badSlot = await svc.submitGuestGuestbookEntry(
      { shareToken, passcode: "love1234", slotId: artworkSlotId, text: "Wrong slot" },
      "10.0.0.2",
    );
    expect(badSlot.status).toBe(400);
    expect((badSlot.body as { code: string }).code).toBe("INVALID_GUESTBOOK_SLOT");

    // 4. Empty & >500-char payloads rejected
    const emptyMsg = await svc.submitGuestGuestbookEntry(
      { shareToken, passcode: "love1234", slotId: guestbookSlotId, text: "   \n  " },
      "10.0.0.2",
    );
    expect(emptyMsg.status).toBe(400);

    const tooLong = await svc.submitGuestGuestbookEntry(
      { shareToken, passcode: "love1234", slotId: guestbookSlotId, text: "x".repeat(501) },
      "10.0.0.2",
    );
    expect(tooLong.status).toBe(400);
    expect((tooLong.body as { code: string }).code).toBe("GUESTBOOK_TEXT_TOO_LONG");

    // 5. Valid bilingual + XSS-like payload succeeds, persists cleanly as plain text, derives authorRole="guest", and broadcasts ONCE
    const xssText = "أهلاً ❤️ <script>alert('xss')</script><img src=x onerror=alert(1)>";
    const okGuest = await svc.submitGuestGuestbookEntry(
      {
        shareToken,
        passcode: "love1234",
        slotId: guestbookSlotId,
        text: `  ${xssText}  `,
        color: "#D65078",
      },
      "10.0.0.2",
    );
    expect(okGuest.status).toBe(201);
    const guestEntry = (okGuest.body as { entry: GuestbookEntry }).entry;
    expect(guestEntry.authorRole).toBe("guest");
    expect(guestEntry.text).toBe(xssText);
    expect(broadcasts).toHaveLength(1);
    expect(broadcasts[0]).toMatchObject({ kind: "added", museumId, id: guestEntry.id });

    // 6. Duplicate rapid replay within 15 s returns deduplicated=true without duplicating in DB
    const dup = await svc.submitGuestGuestbookEntry(
      { shareToken, passcode: "love1234", slotId: guestbookSlotId, text: xssText },
      "10.0.0.2",
    );
    expect(dup.status).toBe(200);
    expect((dup.body as { deduplicated?: boolean }).deduplicated).toBe(true);
    expect(broadcasts).toHaveLength(1);

    // 7. Owner disables allowGuestbook -> server rejects guest writes even with valid share+passcode
    const disableRes = await svc.updateOwnerMuseumSettings(
      museumId,
      `Bearer ${ownerToken}`,
      { allowGuestbook: false },
    );
    expect(disableRes.status).toBe(200);

    const blockedGuest = await svc.submitGuestGuestbookEntry(
      { shareToken, passcode: "love1234", slotId: guestbookSlotId, text: "Should be blocked" },
      "10.0.0.2",
    );
    expect(blockedGuest.status).toBe(403);
    expect((blockedGuest.body as { code: string }).code).toBe("GUESTBOOK_DISABLED");

    // 8. Owner CAN still write as "host" even when guest writing is off
    const ownerEntryRes = await svc.submitOwnerGuestbookEntry(
      museumId,
      `Bearer ${ownerToken}`,
      { slotId: guestbookSlotId, text: "Host welcome note ★" },
      "10.0.0.1",
    );
    expect(ownerEntryRes.status).toBe(201);
    expect((ownerEntryRes.body as { entry: GuestbookEntry }).entry.authorRole).toBe("host");

    // 9. Re-enable allowGuestbook & verify creator republish (PUT) preserves persisted guestbook entries!
    await svc.updateOwnerMuseumSettings(museumId, `Bearer ${ownerToken}`, { allowGuestbook: true });
    const republishRes = await svc.updateMuseum(museumId, `Bearer ${ownerToken}`, makeMuseumDoc(true));
    expect(republishRes.status).toBe(200);
    const listAfterRepublish = await svc.listOwnerGuestbookEntries(museumId, `Bearer ${ownerToken}`);
    expect((listAfterRepublish.body as { guestbookEntries: GuestbookEntry[] }).guestbookEntries).toHaveLength(2);

    // 10. Guest CANNOT delete entries or update museum fields (requires owner token)
    const guestDeleteAttempt = await svc.deleteOwnerGuestbookEntry(
      museumId,
      guestEntry.id,
      `Bearer ${shareToken}`,
    );
    expect(guestDeleteAttempt.status).toBe(401);

    const guestMutateMuseum = await svc.updateMuseum(
      museumId,
      `Bearer ${shareToken}`,
      makeMuseumDoc(true),
    );
    expect(guestMutateMuseum.status).toBe(401);

    // 11. Owner CAN delete entry -> persists & broadcasts `guestbook_deleted`
    const delRes = await svc.deleteOwnerGuestbookEntry(
      museumId,
      guestEntry.id,
      `Bearer ${ownerToken}`,
    );
    expect(delRes.status).toBe(200);
    expect(broadcasts.some((b) => b.kind === "deleted" && b.id === guestEntry.id)).toBe(true);

    // 12. Rate limiting triggers 429 on rapid burst
    for (let i = 0; i < 12; i += 1) {
      nowMs += 20_000;
      const r = await svc.submitGuestGuestbookEntry(
        { shareToken, passcode: "love1234", slotId: guestbookSlotId, text: `Burst note ${i}` },
        "10.0.0.99",
      );
      if (r.status === 429) {
        expect((r.body as { code: string }).code).toBe("RATE_LIMITED");
        expect(r.headers?.["Retry-After"]).toBeDefined();
        break;
      }
      expect(i).toBeLessThan(10);
    }

    // 13. Revoked share is rejected
    await svc.revokeShareLink(museumId, `Bearer ${ownerToken}`);
    const afterRevoke = await svc.submitGuestGuestbookEntry(
      { shareToken, passcode: "love1234", slotId: guestbookSlotId, text: "After revoke" },
      "10.0.0.5",
    );
    expect(afterRevoke.status).toBe(410);

    // 14. Expired share is rejected
    const freshShare = await svc.upsertShareLink(
      museumId,
      `Bearer ${ownerToken}`,
      { passcode: null, expiresInHours: 1, rotateToken: true },
      "10.0.0.1",
    );
    const expToken = (freshShare.body as { shareToken: string }).shareToken;
    nowMs += 2 * 60 * 60 * 1000;
    const afterExpiry = await svc.submitGuestGuestbookEntry(
      { shareToken: expToken, slotId: guestbookSlotId, text: "After expiry" },
      "10.0.0.6",
    );
    expect(afterExpiry.status).toBe(410);
  });

  it("handles 5 concurrent guestbook writes with CAS retry (zero lost writes), enforces 1,000-entry cap, and NEVER broadcasts on DB failure", async () => {
    const repo = new MemoryMuseumRepository();
    const objects = new MemoryPrivateObjectStore();
    const broadcastEvents: string[] = [];

    const svc = new MuseumApiService({
      repo,
      objects,
      signingSecret: "phase7-concurrency-secret-0123456789",
      realtimeAdmin: {
        async evictGuest() {
          return true;
        },
        async closeRoom() {
          return true;
        },
        async broadcastGuestbookAdded(_m, entry) {
          broadcastEvents.push(entry.text);
          return true;
        },
      },
    });

    const fixture = makeMuseumDoc(true);
    const gbSlot = fixture.layout.slots.find((s) => s.special === "guestbook")!.id;
    const created = await svc.createMuseum(fixture, "10.1.0.1");
    const { museumId, ownerToken } = created.body as { museumId: string; ownerToken: string };
    const shareRes = await svc.upsertShareLink(museumId, `Bearer ${ownerToken}`, {}, "10.1.0.1");
    const { shareToken } = shareRes.body as { shareToken: string };

    // Simulate realistic interleaving: wrap CAS so the first attempt sees a contention miss and retries cleanly
    const origCas = repo.updateMuseumIfRevisionMatches.bind(repo);
    let injectedConflicts = 0;
    repo.updateMuseumIfRevisionMatches = async (expectedRev, rec) => {
      if (injectedConflicts < 2) {
        injectedConflicts += 1;
        return false; // Force optimistic retry
      }
      return origCas(expectedRev, rec);
    };

    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        svc.submitGuestGuestbookEntry(
          { shareToken, slotId: gbSlot, text: `Concurrent note #${n}` },
          `10.1.0.${10 + n}`,
        ),
      ),
    );
    for (const r of results) {
      expect(r.status).toBe(201);
    }

    const stored = await repo.getMuseum(museumId);
    expect(stored?.document.guestbookEntries).toHaveLength(5);
    expect(broadcastEvents).toHaveLength(5);

    // Verify 1,000-entry hard limit returns 409 GUESTBOOK_FULL
    const fullEntries: GuestbookEntry[] = Array.from({ length: GUESTBOOK_MAX_ENTRIES }, (_, i) => ({
      id: `gb_fill_${i}`,
      slotId: gbSlot,
      authorRole: "guest",
      text: `Note ${i}`,
      createdAt: "2026-12-20T12:00:00.000Z",
    }));
    await repo.updateMuseum({
      ...stored!,
      document: { ...stored!.document, guestbookEntries: fullEntries },
    });

    const overCap = await svc.submitGuestGuestbookEntry(
      { shareToken, slotId: gbSlot, text: "1001st note" },
      "10.1.0.50",
    );
    expect(overCap.status).toBe(409);
    expect((overCap.body as { code: string }).code).toBe("GUESTBOOK_FULL");

    // Verify failed DB persistence NEVER emits a false broadcast!
    const failingRepo = new MemoryMuseumRepository();
    const failBroadcasts: string[] = [];
    const failSvc = new MuseumApiService({
      repo: failingRepo,
      objects: new MemoryPrivateObjectStore(),
      signingSecret: "phase7-fail-secret-0123456789abcdef",
      realtimeAdmin: {
        async evictGuest() {
          return true;
        },
        async closeRoom() {
          return true;
        },
        async broadcastGuestbookAdded(_m, entry) {
          failBroadcasts.push(entry.id);
          return true;
        },
      },
    });
    const c2 = await failSvc.createMuseum(makeMuseumDoc(true), "10.2.0.1");
    const m2 = c2.body as { museumId: string; ownerToken: string };
    failingRepo.updateMuseumIfRevisionMatches = async () => false; // Always fails to commit
    const failRes = await failSvc.submitOwnerGuestbookEntry(
      m2.museumId,
      `Bearer ${m2.ownerToken}`,
      { slotId: gbSlot, text: "Must never broadcast" },
      "10.2.0.1",
    );
    expect(failRes.status).toBe(409);
    expect(failBroadcasts).toHaveLength(0);
  });

  it("wires all Phase 7 guestbook routes cleanly in the Fastify app parity server", async () => {
    const app = await buildApp({ signingSecret: "fastify-phase7-secret-0123456789" });
    const fixture = makeMuseumDoc(true);
    const gbSlot = fixture.layout.slots.find((s) => s.special === "guestbook")!.id;

    const createRes = await app.inject({ method: "POST", url: "/api/museums", payload: fixture });
    expect(createRes.statusCode).toBe(201);
    const { museumId, ownerToken } = createRes.json() as { museumId: string; ownerToken: string };

    const shareRes = await app.inject({
      method: "POST",
      url: `/api/museums/${museumId}/share`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: {},
    });
    const { shareToken } = shareRes.json() as { shareToken: string };

    const submitRes = await app.inject({
      method: "POST",
      url: "/api/share/guestbook",
      payload: { shareToken, slotId: gbSlot, text: "مرحباً من Fastify ❤️" },
    });
    expect(submitRes.statusCode).toBe(201);
    const entryId = (submitRes.json() as { entry: GuestbookEntry }).entry.id;

    const listRes = await app.inject({
      method: "POST",
      url: "/api/share/guestbook/list",
      payload: { shareToken },
    });
    expect(listRes.statusCode).toBe(200);
    expect((listRes.json() as { guestbookEntries: GuestbookEntry[] }).guestbookEntries).toHaveLength(1);

    const delRes = await app.inject({
      method: "DELETE",
      url: `/api/museums/${museumId}/guestbook/${entryId}`,
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(delRes.statusCode).toBe(200);
    await app.close();
  });
});

// Keep fixture path reference alive
void readFileSync;
void resolve;
