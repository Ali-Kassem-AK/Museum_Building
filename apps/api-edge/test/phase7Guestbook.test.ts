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
import { makeSessionContext } from "./testHelpers.js";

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
        text: { en: "Welcome Sara", ar: "أهلاً سارة" },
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
  it("enforces owner/viewer/share-link roles, expiry, revocation, allowGuestbook, slot/length/XSS, rate limit, and owner-only moderation delete", async () => {
    const repo = new MemoryMuseumRepository();
    const objects = new MemoryPrivateObjectStore();
    let nowMs = 1_765_000_000_000;

    const owner = makeSessionContext("usr_owner_gb", { name: "Owner", createdAtMs: nowMs });
    const viewer = makeSessionContext("usr_viewer_gb", { name: "Viewer", createdAtMs: nowMs });
    const outsider = makeSessionContext("usr_outsider_gb", { name: "Outsider", createdAtMs: nowMs });

    const broadcasts: Array<{ kind: "added" | "deleted"; museumId: string; id: string; revision: number }> = [];
    const realtimeAdmin: RealtimeRoomAdminPort = {
      async evictGuest() {
        return true;
      },
      async evictGrant() {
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

    const created = await svc.createMuseum(fixture, owner, "10.0.0.1");
    expect(created.status).toBe(201);
    const { museumId } = created.body as { museumId: string };

    // Invite viewer & accept
    const inv = await svc.createMuseumInvitation(museumId, owner, { label: "Viewer" }, "10.0.0.1", "https://app.test");
    expect(inv.status).toBe(201);
    const invToken = (inv.body as { token: string }).token;
    expect((await svc.acceptInvitation({ token: invToken }, viewer, "10.0.0.3")).status).toBe(200);

    // Create share link (no passcode)
    const shareRes = await svc.createShareLink(museumId, owner, { expiresIn: "1d" }, "10.0.0.1", "https://app.test");
    expect(shareRes.status).toBe(201);
    const { shareToken, link } = shareRes.body as { shareToken: string; link: { id: string } };

    // 1. Client cannot smuggle authorRole or arbitrary fields (strict Zod rejects extra keys)
    const smuggled = await svc.submitShareGuestbookEntry(
      {
        shareToken,
        slotId: guestbookSlotId,
        text: "Spoof attempt",
        authorRole: "host",
      },
      "10.0.0.2",
    );
    expect(smuggled.status).toBe(400);

    // 2. Invalid slot / artwork slot rejected
    const badSlot = await svc.submitShareGuestbookEntry(
      { shareToken, slotId: artworkSlotId, text: "Wrong slot" },
      "10.0.0.2",
    );
    expect(badSlot.status).toBe(400);
    expect((badSlot.body as { code: string }).code).toBe("INVALID_GUESTBOOK_SLOT");

    // 3. Empty & >500-char payloads rejected
    expect(
      (await svc.submitShareGuestbookEntry({ shareToken, slotId: guestbookSlotId, text: "   \n  " }, "10.0.0.2")).status,
    ).toBe(400);
    const tooLong = await svc.submitShareGuestbookEntry(
      { shareToken, slotId: guestbookSlotId, text: "x".repeat(501) },
      "10.0.0.2",
    );
    expect(tooLong.status).toBe(400);
    expect((tooLong.body as { code: string }).code).toBe("GUESTBOOK_TEXT_TOO_LONG");

    // 4. Valid bilingual + XSS-like payload succeeds via share link, derives authorRole="guest", broadcasts ONCE
    const xssText = "أهلاً ❤️ <script>alert('xss')</script><img src=x onerror=alert(1)>";
    const okGuest = await svc.submitShareGuestbookEntry(
      {
        shareToken,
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

    // 5. Invited viewer can also sign guestbook (rate limited), outsider gets 404
    const okViewer = await svc.submitUserGuestbookEntry(
      museumId,
      viewer,
      { slotId: guestbookSlotId, text: "Signed by invited viewer" },
      "10.0.0.3",
    );
    expect(okViewer.status).toBe(201);
    expect((okViewer.body as { entry: GuestbookEntry }).entry.authorRole).toBe("guest");

    expect(
      (await svc.submitUserGuestbookEntry(museumId, outsider, { slotId: guestbookSlotId, text: "Nope" }, "10.0.0.4")).status,
    ).toBe(404);

    // 6. Duplicate rapid replay within 15 s returns deduplicated=true without duplicating in DB
    const dup = await svc.submitShareGuestbookEntry(
      { shareToken, slotId: guestbookSlotId, text: xssText },
      "10.0.0.2",
    );
    expect(dup.status).toBe(200);
    expect((dup.body as { deduplicated?: boolean }).deduplicated).toBe(true);

    // 7. Owner disables allowGuestbook -> server rejects share-link & viewer writes
    const disableRes = await svc.updateOwnerMuseumSettings(museumId, owner, { allowGuestbook: false });
    expect(disableRes.status).toBe(200);

    const blockedGuest = await svc.submitShareGuestbookEntry(
      { shareToken, slotId: guestbookSlotId, text: "Should be blocked" },
      "10.0.0.2",
    );
    expect(blockedGuest.status).toBe(403);
    expect((blockedGuest.body as { code: string }).code).toBe("GUESTBOOK_DISABLED");

    const blockedViewer = await svc.submitUserGuestbookEntry(
      museumId,
      viewer,
      { slotId: guestbookSlotId, text: "Blocked viewer" },
      "10.0.0.3",
    );
    expect(blockedViewer.status).toBe(403);

    // 8. Owner CAN still write as "host" even when guest writing is off
    const ownerEntryRes = await svc.submitUserGuestbookEntry(
      museumId,
      owner,
      { slotId: guestbookSlotId, text: "Host welcome note" },
      "10.0.0.1",
    );
    expect(ownerEntryRes.status).toBe(201);
    expect((ownerEntryRes.body as { entry: GuestbookEntry }).entry.authorRole).toBe("host");

    // 9. Re-enable allowGuestbook & verify creator republish preserves persisted guestbook entries
    await svc.updateOwnerMuseumSettings(museumId, owner, { allowGuestbook: true });
    expect((await svc.updateMuseum(museumId, owner, makeMuseumDoc(true))).status).toBe(200);
    const listAfterRepublish = await svc.listUserGuestbookEntries(museumId, owner);
    expect((listAfterRepublish.body as { guestbookEntries: GuestbookEntry[] }).guestbookEntries).toHaveLength(3);

    // 10. Viewer & outsider CANNOT delete entries or mutate museum (404, never 403)
    expect((await svc.deleteOwnerGuestbookEntry(museumId, guestEntry.id, viewer)).status).toBe(404);
    expect((await svc.deleteOwnerGuestbookEntry(museumId, guestEntry.id, outsider)).status).toBe(404);
    expect((await svc.updateMuseum(museumId, viewer, makeMuseumDoc(true))).status).toBe(404);

    // 11. Owner CAN delete entry -> persists & broadcasts `guestbook_deleted`
    const delRes = await svc.deleteOwnerGuestbookEntry(museumId, guestEntry.id, owner);
    expect(delRes.status).toBe(200);
    expect(broadcasts.some((b) => b.kind === "deleted" && b.id === guestEntry.id)).toBe(true);

    // 12. Rate limiting triggers 429 on rapid burst
    for (let i = 0; i < 12; i += 1) {
      nowMs += 20_000;
      const r = await svc.submitShareGuestbookEntry(
        { shareToken, slotId: guestbookSlotId, text: `Burst note ${i}` },
        "10.0.0.99",
      );
      if (r.status === 429) {
        expect((r.body as { code: string }).code).toBe("RATE_LIMITED");
        expect(r.headers?.["Retry-After"]).toBeDefined();
        break;
      }
      expect(i).toBeLessThan(10);
    }

    // 13. Revoked share returns 404
    await svc.revokeShareLinkById(museumId, link.id, owner);
    expect(
      (await svc.submitShareGuestbookEntry({ shareToken, slotId: guestbookSlotId, text: "After revoke" }, "10.0.0.5")).status,
    ).toBe(404);

    // 14. Expired share returns 404
    const freshShare = await svc.createShareLink(museumId, owner, { expiresIn: "1d" }, "10.0.0.1", "https://app.test");
    const expToken = (freshShare.body as { shareToken: string }).shareToken;
    nowMs += 25 * 60 * 60 * 1000;
    expect(
      (await svc.submitShareGuestbookEntry({ shareToken: expToken, slotId: guestbookSlotId, text: "After expiry" }, "10.0.0.6")).status,
    ).toBe(404);
  });

  it("handles 5 concurrent guestbook writes with CAS retry (zero lost writes), enforces 1,000-entry cap, and NEVER broadcasts on DB failure", async () => {
    const repo = new MemoryMuseumRepository();
    const objects = new MemoryPrivateObjectStore();
    const broadcastEvents: string[] = [];
    const owner = makeSessionContext("usr_owner_cas");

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
    const created = await svc.createMuseum(fixture, owner, "10.1.0.1");
    const { museumId } = created.body as { museumId: string };
    const shareRes = await svc.createShareLink(museumId, owner, { expiresIn: "7d" }, "10.1.0.1", "https://app.test");
    const { shareToken } = shareRes.body as { shareToken: string };

    const origCas = repo.updateMuseumIfRevisionMatches.bind(repo);
    let injectedConflicts = 0;
    repo.updateMuseumIfRevisionMatches = async (expectedRev, rec) => {
      if (injectedConflicts < 2) {
        injectedConflicts += 1;
        return false;
      }
      return origCas(expectedRev, rec);
    };

    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        svc.submitShareGuestbookEntry(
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

    const overCap = await svc.submitShareGuestbookEntry(
      { shareToken, slotId: gbSlot, text: "1001st note" },
      "10.1.0.50",
    );
    expect(overCap.status).toBe(409);
    expect((overCap.body as { code: string }).code).toBe("GUESTBOOK_FULL");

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
    const c2 = await failSvc.createMuseum(makeMuseumDoc(true), owner, "10.2.0.1");
    const m2 = c2.body as { museumId: string };
    failingRepo.updateMuseumIfRevisionMatches = async () => false;
    const failRes = await failSvc.submitUserGuestbookEntry(
      m2.museumId,
      owner,
      { slotId: gbSlot, text: "Must never broadcast" },
      "10.2.0.1",
    );
    expect(failRes.status).toBe(409);
    expect(failBroadcasts).toHaveLength(0);
  });

  it("wires all Phase 7 guestbook routes cleanly in the Fastify app parity server", async () => {
    const owner = makeSessionContext("usr_fastify_gb");
    const app = await buildApp({
      signingSecret: "fastify-phase7-secret-0123456789",
      sessionResolver: (req) => (req.headers["x-test-user"] === "owner" ? owner : null),
    });
    const fixture = makeMuseumDoc(true);
    const gbSlot = fixture.layout.slots.find((s) => s.special === "guestbook")!.id;

    const createRes = await app.inject({
      method: "POST",
      url: "/api/museums",
      headers: { "x-test-user": "owner" },
      payload: fixture,
    });
    expect(createRes.statusCode).toBe(201);
    const { museumId } = createRes.json() as { museumId: string };

    const shareRes = await app.inject({
      method: "POST",
      url: `/api/museums/${museumId}/share-links`,
      headers: { "x-test-user": "owner" },
      payload: { expiresIn: "7d" },
    });
    const { shareToken } = shareRes.json() as { shareToken: string };

    const submitRes = await app.inject({
      method: "POST",
      url: "/api/share/guestbook",
      payload: { shareToken, slotId: gbSlot, text: "مرحباً من Fastify" },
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
      headers: { "x-test-user": "owner" },
    });
    expect(delRes.statusCode).toBe(200);
    await app.close();
  });
});
