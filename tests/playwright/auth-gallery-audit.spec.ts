import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const EXAMPLE_MUSEUM = JSON.parse(
  fs.readFileSync(path.join(ROOT, "packages", "shared", "examples", "museum.example.json"), "utf8"),
) as Record<string, unknown>;

const AUDIT_CAPTURE = process.env.AUDIT_CAPTURE === "1";
const AUDIT_SHOT_DIR =
  process.env.AUDIT_SHOT_DIR ??
  path.join(
    process.env.USERPROFILE ?? process.env.HOME ?? ROOT,
    ".gemini",
    "antigravity",
    "brain",
    "01c46979-245f-427d-a0eb-d9b3cd8318e8",
    "scratch",
    "visual-audit",
  );

const SAMPLE_COVER_SVG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">` +
      `<rect width="800" height="600" fill="#DCD6CB"/>` +
      `<rect x="110" y="90" width="580" height="420" fill="#EFEAE2" stroke="#8C8375" stroke-width="6"/>` +
      `<circle cx="320" cy="240" r="68" fill="#B59B78"/>` +
      `<path d="M160 440 L310 290 L440 390 L530 320 L640 440 Z" fill="#6E7B6D"/>` +
      `</svg>`,
  );

function buildMockMuseum(id = "mus_audit_1") {
  const m = structuredClone(EXAMPLE_MUSEUM) as Record<string, unknown>;
  m.id = id;
  const meta = (m.meta ?? {}) as Record<string, unknown>;
  meta.title = { en: "Summer in Alexandria", ar: "صيف في الإسكندرية" };
  meta.creatorName = "Nadia Mansour";
  m.meta = meta;
  m.artworks = [];
  m.settings = { allowGuestbook: true };
  m.guestbookEntries = [];
  return m;
}

interface MockApiState {
  authenticated: boolean;
  sessionExpired?: boolean;
  isFreshForDelete?: boolean;
  providers?: { google: boolean; github: boolean; canDisconnect: boolean };
  user?: { id: string; name: string; email: string; image: string | null };
  museumsMode?: "populated" | "empty" | "loading" | "error";
  sharedMode?: "populated" | "empty";
  inviteState?: "valid" | "unavailable";
  viewerRole?: "owner" | "viewer" | "not_found";
  peopleList?: Array<{
    id: string;
    kind: "invitation" | "member";
    label: string;
    status: "pending" | "accepted" | "expired";
    userId: string | null;
    name: string | null;
    email: string | null;
    createdAt: string;
    expiresAt: string | null;
    acceptedAt: string | null;
  }>;
  linksList?: Array<{
    id: string;
    createdAt: string;
    expiresAt: string | null;
  }>;
  acceptCallCount?: number;
}

async function setupMockApi(page: Page, initial: MockApiState) {
  const state: MockApiState = {
    authenticated: initial.authenticated,
    sessionExpired: initial.sessionExpired ?? false,
    isFreshForDelete: initial.isFreshForDelete ?? true,
    providers: initial.providers ?? { google: true, github: false, canDisconnect: false },
    user: initial.user ?? {
      id: "usr_owner_1",
      name: "Nadia Al-Mansour",
      email: "nadia.almansour.verylongaddress@example-gallery.org",
      image: null,
    },
    museumsMode: initial.museumsMode ?? "populated",
    sharedMode: initial.sharedMode ?? "populated",
    inviteState: initial.inviteState ?? "valid",
    viewerRole: initial.viewerRole ?? "owner",
    peopleList: initial.peopleList ?? [
      {
        id: "mem_1",
        kind: "member",
        label: "Layla",
        status: "accepted",
        userId: "usr_viewer_1",
        name: "Layla Hassan-Abdullah",
        email: "layla.hassan.galleryviewer@example-domain.org",
        createdAt: "2026-12-20T10:00:00.000Z",
        expiresAt: null,
        acceptedAt: "2026-12-21T12:00:00.000Z",
      },
      {
        id: "inv_pending_1",
        kind: "invitation",
        label: "Omar (family)",
        status: "pending",
        userId: null,
        name: null,
        email: null,
        createdAt: "2026-12-29T10:00:00.000Z",
        expiresAt: "2027-01-05T10:00:00.000Z",
        acceptedAt: null,
      },
      {
        id: "inv_expired_1",
        kind: "invitation",
        label: "Old draft invite",
        status: "expired",
        userId: null,
        name: null,
        email: null,
        createdAt: "2026-12-01T10:00:00.000Z",
        expiresAt: "2026-12-08T10:00:00.000Z",
        acceptedAt: null,
      },
    ],
    linksList: initial.linksList ?? [
      {
        id: "lnk_1",
        createdAt: "2026-12-28T09:00:00.000Z",
        expiresAt: "2027-01-04T09:00:00.000Z",
      },
      {
        id: "lnk_2",
        createdAt: "2026-12-15T09:00:00.000Z",
        expiresAt: null,
      },
    ],
    acceptCallCount: 0,
  };

  let ownedMuseums = [
    {
      id: "mus_audit_1",
      title: "Summer in Alexandria",
      updatedAt: "2026-12-31T14:20:00.000Z",
      createdAt: "2026-12-10T10:00:00.000Z",
      themeId: "grand-gallery",
      coverUrl: SAMPLE_COVER_SVG,
      itemCount: 18,
    },
    {
      id: "mus_audit_2",
      title: "A Quiet Winter Exhibition Across Two Cities and Three Years of Photographs",
      updatedAt: "2026-12-24T09:15:00.000Z",
      createdAt: "2026-12-05T10:00:00.000Z",
      themeId: "modern-minimal",
      coverUrl: null,
      itemCount: 0,
    },
    {
      id: "mus_audit_3",
      title: "Cairo Courtyard Studies",
      updatedAt: "2026-12-18T18:00:00.000Z",
      createdAt: "2026-12-01T10:00:00.000Z",
      themeId: "warm-editorial",
      coverUrl: SAMPLE_COVER_SVG,
      itemCount: 12,
    },
  ];

  let sharedMuseums = [
    {
      id: "mus_shared_1",
      title: "Autumn Notes from Kyoto",
      updatedAt: "2026-12-30T11:00:00.000Z",
      themeId: "japanese-zen",
      coverUrl: SAMPLE_COVER_SVG,
      ownerName: "Karim El-Sayed",
      sharedAt: "2026-12-28T11:00:00.000Z",
    },
    {
      id: "mus_shared_2",
      title: "Family Letters & Film Scans",
      updatedAt: "2026-12-19T16:00:00.000Z",
      themeId: "grand-gallery",
      coverUrl: null,
      ownerName: "Yasmine Abdelrahman",
      sharedAt: "2026-12-19T16:00:00.000Z",
    },
  ];

  let sessions = [
    {
      id: "sess_current",
      browser: "Safari",
      os: "iOS",
      lastActiveAt: "2026-12-31T14:20:00.000Z",
      createdAt: "2026-12-31T14:18:00.000Z",
      isCurrent: true,
    },
    {
      id: "sess_other",
      browser: "Chrome",
      os: "Windows",
      lastActiveAt: "2026-12-29T08:10:00.000Z",
      createdAt: "2026-12-27T08:10:00.000Z",
      isCurrent: false,
    },
  ];

  const json = async (route: Route, body: unknown, status = 200) => {
    await route.fulfill({
      status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
    });
  };

  await page.route(/fonts\.googleapis\.com/, (r) =>
    r.fulfill({ status: 200, contentType: "text/css", body: "" }),
  );
  await page.route(/fonts\.gstatic\.com/, (r) =>
    r.fulfill({ status: 200, contentType: "font/woff2", body: Buffer.alloc(0) }),
  );

  await page.route(/\/health(\?.*)?$/, (r) => json(r, { ok: true }));

  await page.route(/\/api\/session(\?.*)?$/, async (r) => {
    if (!state.authenticated) {
      await json(r, {
        ok: true,
        authenticated: false,
        sessionExpired: Boolean(state.sessionExpired),
        authProvidersEnabled: { google: true, github: true },
      });
      return;
    }
    await json(r, {
      ok: true,
      authenticated: true,
      sessionId: "sess_current",
      isFreshForDelete: Boolean(state.isFreshForDelete),
      freshUntil: state.isFreshForDelete ? "2099-01-01T00:00:00.000Z" : "2020-01-01T00:00:00.000Z",
      user: state.user,
      csrfToken: "mock_csrf_token_audit",
      providers: state.providers,
      authProvidersEnabled: { google: true, github: true },
    });
  });

  await page.route(/\/api\/auth\/sign-out(\?.*)?$/, async (r) => {
    state.authenticated = false;
    await json(r, { ok: true });
  });

  await page.route(/\/api\/museums(\?.*)?$/, async (r) => {
    if (r.request().method() === "GET") {
      if (state.museumsMode === "loading") {
        // Never resolve until page navigates away so loading skeleton can be captured cleanly
        await new Promise((resolve) => setTimeout(resolve, 15_000));
        await json(r, { ok: true, museums: [] });
        return;
      }
      if (state.museumsMode === "error") {
        await json(r, { ok: false, code: "INTERNAL", message: "Error" }, 500);
        return;
      }
      await json(r, {
        ok: true,
        museums: state.museumsMode === "empty" ? [] : ownedMuseums,
      });
      return;
    }
    await json(r, { ok: true, museumId: "mus_created_1", updatedAt: "2026-12-31T15:00:00.000Z" });
  });

  await page.route(/\/api\/shared-museums(\?.*)?$/, async (r) => {
    await json(r, {
      ok: true,
      museums: state.sharedMode === "empty" ? [] : sharedMuseums,
    });
  });

  await page.route(/\/api\/shared-museums\/([^/]+)(\?.*)?$/, async (r) => {
    const id = decodeURIComponent(
      r.request().url().split("/api/shared-museums/")[1]!.split("?")[0]!,
    );
    sharedMuseums = sharedMuseums.filter((m) => m.id !== id);
    await json(r, { ok: true });
  });

  await page.route(/\/api\/museums\/([^/]+)$/, async (r) => {
    const id = decodeURIComponent(r.request().url().split("/api/museums/")[1]!.split("?")[0]!);
    const method = r.request().method();
    if (method === "GET") {
      if (state.viewerRole === "not_found" || id === "forbidden-id") {
        await json(r, { ok: false, code: "NOT_FOUND", message: "Not found" }, 404);
        return;
      }
      const museum = buildMockMuseum(id);
      await json(r, {
        ok: true,
        role: state.viewerRole,
        museum,
        title: "Summer in Alexandria",
        updatedAt: "2026-12-31T14:20:00.000Z",
        mediaUrls: {},
      });
      return;
    }
    if (method === "PATCH") {
      const body = (r.request().postDataJSON() ?? {}) as { name?: string; title?: string };
      const title = String(body.name ?? body.title ?? "").trim();
      if (!title) {
        await json(r, { ok: false, code: "INVALID_NAME", message: "Enter a name." }, 400);
        return;
      }
      const updatedAt = "2026-12-31T16:00:00.000Z";
      ownedMuseums = ownedMuseums.map((m) => (m.id === id ? { ...m, title, updatedAt } : m));
      await json(r, { ok: true, museumId: id, title, updatedAt });
      return;
    }
    if (method === "DELETE") {
      ownedMuseums = ownedMuseums.filter((m) => m.id !== id);
      await json(r, { ok: true, museumId: id });
      return;
    }
    await json(r, { ok: true });
  });

  await page.route(/\/api\/museums\/[^/]+\/people(\?.*)?$/, async (r) => {
    await json(r, { ok: true, items: state.peopleList });
  });

  await page.route(/\/api\/museums\/[^/]+\/invitations(\?.*)?$/, async (r) => {
    const body = (r.request().postDataJSON() ?? {}) as { label?: string };
    const label = String(body.label ?? "").trim();
    const id = `inv_${Date.now()}`;
    state.peopleList = [
      {
        id,
        kind: "invitation",
        label,
        status: "pending",
        userId: null,
        name: null,
        email: null,
        createdAt: "2026-12-31T15:00:00.000Z",
        expiresAt: "2027-01-07T15:00:00.000Z",
        acceptedAt: null,
      },
      ...(state.peopleList ?? []),
    ];
    await json(
      r,
      {
        ok: true,
        invitation: { id, label, expiresAt: "2027-01-07T15:00:00.000Z" },
        inviteUrl: "http://127.0.0.1:4173/invite#mock_one_time_invite_token_32bytes",
      },
      201,
    );
  });

  await page.route(/\/api\/museums\/[^/]+\/(invitations|members)\/([^/]+)$/, async (r) => {
    const parts = r.request().url().split("/");
    const targetId = decodeURIComponent(parts[parts.length - 1]!.split("?")[0]!);
    state.peopleList = (state.peopleList ?? []).filter(
      (p) => p.id !== targetId && p.userId !== targetId,
    );
    await json(r, { ok: true });
  });

  await page.route(/\/api\/museums\/[^/]+\/share-links(\?.*)?$/, async (r) => {
    if (r.request().method() === "GET") {
      await json(r, { ok: true, links: state.linksList, maxActive: 5 });
      return;
    }
    const id = `lnk_${Date.now()}`;
    state.linksList = [
      { id, createdAt: "2026-12-31T15:00:00.000Z", expiresAt: "2027-01-07T15:00:00.000Z" },
      ...(state.linksList ?? []),
    ];
    await json(
      r,
      {
        ok: true,
        link: { id, createdAt: "2026-12-31T15:00:00.000Z", expiresAt: "2027-01-07T15:00:00.000Z" },
        shareUrl: "http://127.0.0.1:4173/visit#mock_one_time_share_token_32bytes",
      },
      201,
    );
  });

  await page.route(/\/api\/museums\/[^/]+\/share-links\/([^/]+)$/, async (r) => {
    const parts = r.request().url().split("/");
    const linkId = decodeURIComponent(parts[parts.length - 1]!.split("?")[0]!);
    state.linksList = (state.linksList ?? []).filter((l) => l.id !== linkId);
    await json(r, { ok: true });
  });

  await page.route(/\/api\/invitations\/inspect(\?.*)?$/, async (r) => {
    if (state.inviteState === "unavailable") {
      await json(r, { ok: false, status: "unavailable" }, 404);
      return;
    }
    await json(r, {
      ok: true,
      status: "valid",
      museumTitle: "Summer in Alexandria",
      ownerName: "Nadia Al-Mansour",
      expiresAt: "2027-01-07T15:00:00.000Z",
    });
  });

  await page.route(/\/api\/invitations\/accept(\?.*)?$/, async (r) => {
    state.acceptCallCount = (state.acceptCallCount ?? 0) + 1;
    await json(r, { ok: true, museumId: "mus_audit_1" });
  });

  await page.route(/\/api\/share\/inspect(\?.*)?$/, async (r) => {
    await json(r, {
      ok: true,
      status: "ok",
      expiresAt: "2027-01-07T15:00:00.000Z",
      preview: {
        title: { en: "Summer in Alexandria", ar: "صيف في الإسكندرية" },
        themeId: "grand-gallery",
        language: "en",
      },
    });
  });

  await page.route(/\/api\/share\/open(\?.*)?$/, async (r) => {
    await json(r, {
      ok: true,
      museum: buildMockMuseum("mus_share_visit"),
      mediaUrls: {},
      expiresAt: "2027-01-07T15:00:00.000Z",
    });
  });

  await page.route(/\/api\/share\/guestbook\/list(\?.*)?$/, async (r) => {
    await json(r, { ok: true, allowGuestbook: true, guestbookEntries: [] });
  });

  await page.route(/\/api\/museums\/[^/]+\/guestbook(\?.*)?$/, async (r) => {
    await json(r, { ok: true, allowGuestbook: true, guestbookEntries: [] });
  });

  await page.route(/\/api\/museums\/[^/]+\/realtime\/ticket(\?.*)?$/, async (r) => {
    await json(r, {
      ok: true,
      ticket: "mock_rt_ticket",
      museumId: "mus_audit_1",
      role: state.viewerRole === "owner" ? "host" : "guest",
      participantId: "usr_owner_1",
      displayName: "Nadia",
      characterBase: "female",
      expiresAt: "2099-01-01T00:00:00.000Z",
    });
  });

  await page.route(/\/api\/share\/realtime-ticket(\?.*)?$/, async (r) => {
    await json(r, {
      ok: true,
      ticket: "mock_rt_ticket",
      museumId: "mus_share_visit",
      role: "guest",
      participantId: "lnk_visitor_1",
      displayName: "Guest",
      characterBase: "female",
      expiresAt: "2099-01-01T00:00:00.000Z",
    });
  });

  await page.route(/\/api\/storage\/summary(\?.*)?$/, async (r) => {
    await json(r, {
      ok: true,
      backend: "hf-bucket",
      usedBytes: 12_400_000,
      budgetBytes: 94_700_000_000,
      museumCount: ownedMuseums.length,
    });
  });

  await page.route(/\/api\/account\/profile(\?.*)?$/, async (r) => {
    const body = (r.request().postDataJSON() ?? {}) as { name?: string };
    const name = String(body.name ?? "").trim();
    if (!name) {
      await json(r, { ok: false, code: "INVALID_NAME" }, 400);
      return;
    }
    if (state.user) state.user.name = name;
    await json(r, { ok: true, name });
  });

  await page.route(/\/api\/account\/sessions(\?.*)?$/, async (r) => {
    await json(r, { ok: true, sessions });
  });

  await page.route(/\/api\/account\/sessions\/revoke-others(\?.*)?$/, async (r) => {
    sessions = sessions.filter((s) => s.isCurrent);
    await json(r, { ok: true, revokedCount: 1 });
  });

  await page.route(/\/api\/account\/sessions\/([^/]+)$/, async (r) => {
    const id = decodeURIComponent(r.request().url().split("/api/account/sessions/")[1]!.split("?")[0]!);
    sessions = sessions.filter((s) => s.id !== id);
    await json(r, { ok: true, revokedCurrent: id === "sess_current" });
  });

  await page.route(/\/api\/account(\?.*)?$/, async (r) => {
    if (r.request().method() === "DELETE") {
      if (!state.isFreshForDelete) {
        await json(r, { ok: false, code: "REAUTH_REQUIRED" }, 403);
        return;
      }
      state.authenticated = false;
      await json(r, { ok: true });
      return;
    }
    await json(r, { ok: true });
  });

  await page.routeWebSocket(/\/ws\/museum/, (ws) => {
    ws.onMessage((raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { type?: string };
        if (msg.type === "auth") {
          ws.send(
            JSON.stringify({
              type: "welcome",
              protocolVersion: 2,
              museumId: "mus_audit_1",
              selfRole: state.viewerRole === "owner" ? "host" : "guest",
              selfParticipantId: "usr_owner_1",
              maxPlayers: 2,
              restored: false,
              serverTime: 1760000000000,
              players: [],
            }),
          );
        }
      } catch {
        // ignore
      }
    });
  });

  return state;
}

async function setLocale(page: Page, locale: "en" | "ar") {
  await page.addInitScript((loc) => {
    try {
      window.localStorage.setItem("our-museum:locale", loc);
    } catch {
      // ignore
    }
  }, locale);
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    overflow.scrollWidth,
    `[${label}] Horizontal overflow detected: scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`,
  ).toBeLessThanOrEqual(overflow.innerWidth);
}

async function assertMobileTouchTargets(page: Page, label: string) {
  const viewport = page.viewportSize();
  if (!viewport || viewport.width >= 640) return;
  const failures = await page.evaluate(() => {
    const selectors = [
      ".gal-header button",
      ".gal-header a",
      ".gal-creator-subbar button",
      ".gal-page button",
      ".gal-dialog button",
      ".gal-menu [role='menuitem']",
      ".gal-tab",
      ".gal-viewer-btn",
    ];
    const seen = new Set<Element>();
    const bad: string[] = [];
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        if (seen.has(el)) continue;
        seen.add(el);
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        if (rect.width < 43.5 || rect.height < 43.5) {
          bad.push(
            `${el.tagName.toLowerCase()}[data-testid="${el.getAttribute("data-testid") ?? ""}"][class="${el.className}"] => ${Math.round(rect.width)}x${Math.round(rect.height)}`,
          );
        }
      }
    }
    return bad;
  });
  expect(failures, `[${label}] Touch targets below 44x44px:\n${failures.join("\n")}`).toEqual([]);
}

async function assertViewerButtonsNoOverlap(page: Page, label: string) {
  const issues = await page.evaluate(() => {
    const backBtn = document.querySelector('[data-testid="walk-exit-btn"]');
    const shareBtn = document.querySelector('[data-testid="viewer-share-btn"]');
    const topBtns = [backBtn, shareBtn].filter((el): el is Element => {
      if (!el) return false;
      const st = window.getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden") return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });

    const otherControls = Array.from(
      document.querySelectorAll(
        '[data-testid="walk-hud-menu-btn"], [data-testid="walk-camera-toggle"], [data-testid="walk-voice-btn"], [data-testid="walk-joystick"], [data-testid="walk-room-pill"]',
      ),
    ).filter((el) => {
      const st = window.getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden") return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });

    const overlaps: string[] = [];
    const rectsIntersect = (a: DOMRect, b: DOMRect) =>
      a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;

    for (const btn of topBtns) {
      const r = btn.getBoundingClientRect();
      if (r.width < 43.5 || r.height < 43.5) {
        overlaps.push(`Too small: ${btn.getAttribute("data-testid")} ${r.width}x${r.height}`);
      }
      if (r.left < -1 || r.top < -1 || r.right > window.innerWidth + 1 || r.bottom > window.innerHeight + 1) {
        overlaps.push(
          `Clipped offscreen: ${btn.getAttribute("data-testid")} (${Math.round(r.left)},${Math.round(r.top)}..${Math.round(r.right)},${Math.round(r.bottom)}) in ${window.innerWidth}x${window.innerHeight}`,
        );
      }
      for (const other of [...topBtns, ...otherControls]) {
        if (other === btn) continue;
        const or = other.getBoundingClientRect();
        if (rectsIntersect(r, or)) {
          overlaps.push(
            `Overlap: ${btn.getAttribute("data-testid")} intersects ${other.getAttribute("data-testid")}`,
          );
        }
      }
    }
    return overlaps;
  });
  expect(issues, `[${label}] Viewer button layout issues:\n${issues.join("\n")}`).toEqual([]);
}

async function runAxeWcag22AA(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const formatted = results.violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.help} -> ${v.nodes.map((n) => n.target.join(" ")).join("; ")}`,
  );
  expect(formatted, `[${label}] WCAG 2.2 AA violations:\n${formatted.join("\n")}`).toEqual([]);
}

async function captureShot(page: Page, name: string) {
  if (!AUDIT_CAPTURE) return;
  fs.mkdirSync(AUDIT_SHOT_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(AUDIT_SHOT_DIR, `${name}.png`),
    fullPage: false,
  });
}

test.describe("Auth, Gallery UI, Mobile & Accessibility E2E", () => {
  test("Landing signed-out has no footer & header controls; signed-in redirects / -> /museums", async ({
    page,
  }) => {
    await setupMockApi(page, { authenticated: false });
    await page.goto("/");
    await expect(page.getByTestId("app-header")).toBeVisible();
    await expect(page.getByTestId("header-lang-toggle")).toHaveText("العربية");
    await expect(page.getByTestId("header-signin-btn")).toHaveText("Sign in");
    await expect(page.locator("footer")).toHaveCount(0);
    await page.waitForTimeout(350);
    await assertNoHorizontalOverflow(page, "landing-signed-out");
    await assertMobileTouchTargets(page, "landing-signed-out");
    await runAxeWcag22AA(page, "landing-signed-out");

    // Signed-in visiting / redirects immediately to /museums
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await setupMockApi(page, { authenticated: true });
    await page.goto("/");
    await expect(page).toHaveURL(/\/museums$/);
    await expect(page.getByTestId("museums-dashboard-page")).toBeVisible();
  });

  test("Sign-in page states: default, expired, error, and in-app browser notice keeping invite token", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0",
    });
    const page = await context.newPage();
    await setupMockApi(page, { authenticated: false });

    // Seed pending invite token in sessionStorage
    await page.addInitScript(() => {
      window.sessionStorage.setItem("our-museum:pending-invite-token", "tok_keep_me_123");
    });

    await page.goto("/sign-in?expired=1&error=1");
    await expect(page.getByTestId("sign-in-page")).toBeVisible();
    await expect(page.getByTestId("in-app-browser-notice")).toContainText(
      "Open this page in Safari or Chrome to sign in.",
    );
    await expect(page.getByTestId("session-expired-notice")).toContainText(
      "Your session ended. Sign in again.",
    );
    await expect(page.getByTestId("sign-in-error-notice")).toContainText(
      "Sign-in didn’t finish. Try again.",
    );
    await expect(page.getByTestId("signin-google-btn")).toContainText("Continue with Google");
    await expect(page.getByTestId("signin-github-btn")).toContainText("Continue with GitHub");

    await assertNoHorizontalOverflow(page, "sign-in-inapp");
    await assertMobileTouchTargets(page, "sign-in-inapp");
    await runAxeWcag22AA(page, "sign-in-inapp");
    await context.close();
  });

  test("Dashboard CRUD, Share People & Links tabs, keyboard focus trap & dialog rules", async ({
    page,
  }) => {
    await setupMockApi(page, { authenticated: true });
    await page.goto("/museums");
    await expect(page.getByTestId("museums-grid")).toBeVisible();
    await assertNoHorizontalOverflow(page, "dashboard");
    await assertMobileTouchTargets(page, "dashboard");
    await runAxeWcag22AA(page, "dashboard");

    // Open card ellipsis menu -> verify exact 5 actions (Open, Edit, Share, Rename, Delete)
    await page.getByTestId("museum-menu-btn-mus_audit_1").click();
    const menu = page.getByTestId("museum-menu-mus_audit_1");
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem")).toHaveText([
      "Open",
      "Edit",
      "Share",
      "Rename",
      "Delete",
    ]);

    // Rename dialog: validation error on empty, overlay click blocked when text typed, Escape closes
    await page.getByTestId("museum-action-rename-mus_audit_1").click();
    const renameDialog = page.getByTestId("rename-museum-dialog");
    await expect(renameDialog).toBeVisible();
    await page.getByTestId("rename-museum-input").fill("   ");
    await page.getByTestId("rename-museum-save-btn").click();
    await expect(renameDialog).toContainText("Enter a name.");
    await page.getByTestId("rename-museum-input").fill("Alexandria Renamed");
    // Clicking backdrop must NOT close when typed text differs
    await page.locator(".gal-dialog-backdrop").click({ position: { x: 4, y: 4 } });
    await expect(renameDialog).toBeVisible();
    await page.getByTestId("rename-museum-save-btn").click();
    await expect(renameDialog).toBeHidden();
    await expect(page.getByTestId("museum-card-mus_audit_1")).toContainText("Alexandria Renamed");

    // Share dialog: People & Links tabs + inline revoke confirm
    await page.getByTestId("museum-menu-btn-mus_audit_1").click();
    await page.getByTestId("museum-action-share-mus_audit_1").click();
    const shareDialog = page.getByTestId("share-museum-dialog");
    await expect(shareDialog).toBeVisible();
    await page.waitForTimeout(250);
    await runAxeWcag22AA(page, "share-dialog-people");

    await page.getByTestId("share-invite-label-input").fill("Sara");
    await page.getByTestId("share-create-invite-btn").click();
    await expect(page.getByTestId("share-created-invite-box")).toContainText(
      "Copy this now. It works once and expires in 7 days.",
    );

    // Inline row revoke confirm
    await page
      .getByTestId("share-person-row-inv_pending_1")
      .getByRole("button", { name: "Revoke" })
      .click();
    await expect(page.getByTestId("share-person-row-inv_pending_1")).toContainText(
      "Revoke access?",
    );
    await page.getByTestId("share-confirm-revoke-btn").click();
    await expect(page.getByTestId("share-person-row-inv_pending_1")).toHaveCount(0);

    // Switch to Links tab
    await page.getByTestId("share-tab-links").click();
    await expect(page.getByTestId("share-panel-links")).toBeVisible();
    await page.getByTestId("share-create-link-btn").click();
    await expect(page.getByTestId("share-created-link-box")).toContainText(
      "Anyone with this link can view. Copy it now; it won’t be shown again.",
    );
    await runAxeWcag22AA(page, "share-dialog-links");
    await page.keyboard.press("Escape");
    await expect(shareDialog).toBeHidden();

    // Delete dialog: danger button disabled until museum name matches
    await page.getByTestId("museum-menu-btn-mus_audit_1").click();
    await page.getByTestId("museum-action-delete-mus_audit_1").click();
    const deleteDialog = page.getByTestId("delete-museum-dialog");
    await expect(deleteDialog).toBeVisible();
    await expect(page.getByTestId("delete-museum-confirm-btn")).toBeDisabled();
    await page.getByTestId("delete-museum-confirm-input").fill("Alexandria Renamed");
    await expect(page.getByTestId("delete-museum-confirm-btn")).toBeEnabled();
    await page.getByTestId("delete-museum-confirm-btn").click();
    await expect(page.getByTestId("museum-card-mus_audit_1")).toHaveCount(0);
  });

  test("Dashboard empty state has strictly ONE primary button; loading has 6 static blocks", async ({
    page,
  }) => {
    await setupMockApi(page, { authenticated: true, museumsMode: "empty" });
    await page.goto("/museums");
    await expect(page.getByTestId("museums-empty-state")).toBeVisible();
    await expect(page.locator(".gal-btn--primary")).toHaveCount(1);
    await expect(page.getByTestId("museums-empty-state")).toContainText("No museums yet");
    await runAxeWcag22AA(page, "dashboard-empty");

    // Loading state: 6 static blocks, no CSS animation
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await setupMockApi(page, { authenticated: true, museumsMode: "loading" });
    await page.goto("/museums");
    await expect(page.getByTestId("museums-loading-grid")).toBeVisible();
    await expect(page.locator(".gal-skeleton-frame")).toHaveCount(6);
    const animName = await page
      .locator(".gal-skeleton-frame")
      .first()
      .evaluate((el) => getComputedStyle(el).animationName);
    expect(animName).toBe("none");
  });

  test("Shared with me, Accept invite (never auto-accepts), Account settings, 404 & Creator sub-bar", async ({
    page,
  }) => {
    const state = await setupMockApi(page, { authenticated: true, isFreshForDelete: false });

    // Shared with me
    await page.goto("/shared");
    await expect(page.getByTestId("shared-grid")).toBeVisible();
    await expect(page.getByTestId("shared-card-mus_shared_1")).toContainText(
      "Shared by Karim El-Sayed",
    );
    await assertNoHorizontalOverflow(page, "shared");
    await runAxeWcag22AA(page, "shared");

    // Accept invite signed-in: NEVER auto-accepts on load
    await page.goto("/invite#tok_never_auto_accept");
    await expect(page.getByTestId("invite-signed-in")).toBeVisible();
    await expect(page.getByTestId("invite-signed-in")).toContainText("Summer in Alexandria");
    await expect(page.getByTestId("invite-signed-in")).toContainText(
      "Nadia Al-Mansour invited you to view it.",
    );
    expect(state.acceptCallCount).toBe(0);
    await runAxeWcag22AA(page, "invite-signed-in");

    // Account settings: Profile, Sign-in methods (Disconnect disabled when only method), Sessions, Delete reauth
    await page.goto("/settings");
    await expect(page.getByTestId("account-settings-page")).toBeVisible();
    await expect(page.getByTestId("settings-disconnect-google-btn")).toBeDisabled();
    await expect(page.getByTestId("settings-sessions-list")).toContainText("This device");
    await expect(page.getByTestId("settings-signout-others-btn")).toBeVisible();
    await page.getByTestId("settings-delete-account-btn").click();
    await expect(page.getByTestId("delete-account-reauth-notice")).toContainText(
      "Sign in again to continue.",
    );
    await page.keyboard.press("Escape");
    await assertNoHorizontalOverflow(page, "settings");
    await assertMobileTouchTargets(page, "settings");
    await runAxeWcag22AA(page, "settings");

    // 404 screen
    await page.goto("/does-not-exist-anywhere");
    await expect(page.getByTestId("not-found-page")).toBeVisible();
    await expect(page.getByTestId("not-found-page")).toContainText("Page not found");
    await expect(page.getByTestId("not-found-cta-btn")).toHaveText("Go to My museums");
    await runAxeWcag22AA(page, "404");

    // Creator 48px sub-bar stays single-row at 320px
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/create");
    const subbar = page.getByTestId("creator-subbar");
    await expect(subbar).toBeVisible();
    const subbarHeight = await subbar.evaluate((el) => el.getBoundingClientRect().height);
    expect(subbarHeight).toBeLessThanOrEqual(50);
    await expect(page.getByTestId("creator-subbar-step-mobile")).toHaveText("1/7");
    await assertNoHorizontalOverflow(page, "creator-320");
    await assertMobileTouchTargets(page, "creator-320");
  });

  test("Museum viewer controls: owner back + share, viewer back only, share-link Exit only, zero overlap", async ({
    page,
  }) => {
    // 1. Owner view
    await setupMockApi(page, { authenticated: true, viewerRole: "owner" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/museums/mus_audit_1");
    await expect(page.getByTestId("walk-exit-btn")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("viewer-share-btn")).toBeVisible();
    await assertViewerButtonsNoOverlap(page, "viewer-owner-390x844");

    // Landscape 844x390 check
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(250);
    await assertViewerButtonsNoOverlap(page, "viewer-owner-844x390");

    // Narrow 320x568 check
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(250);
    await assertViewerButtonsNoOverlap(page, "viewer-owner-320x568");

    // 2. Invited Viewer: NO share button
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await setupMockApi(page, { authenticated: true, viewerRole: "viewer" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/museums/mus_audit_1");
    await expect(page.getByTestId("walk-exit-btn")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("viewer-share-btn")).toHaveCount(0);
    await assertViewerButtonsNoOverlap(page, "viewer-invited-390x844");

    // 3. Unauthorized museum returns 404 screen (never 403)
    await page.goto("/museums/forbidden-id");
    await expect(page.getByTestId("not-found-page")).toBeVisible();
    await expect(page.getByTestId("app-header")).toBeVisible();

    // 4. Share-link visitor: Exit button -> /, NO share button
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await setupMockApi(page, { authenticated: false });
    await page.goto("/visit#valid_share_token_audit");
    await page.getByTestId("guest-unwrap-btn").click();
    await page.getByTestId("guest-enter-3d-btn").click();
    await expect(page.getByTestId("walk-exit-btn")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("walk-exit-btn")).toHaveAttribute("aria-label", "Exit");
    await expect(page.getByTestId("viewer-share-btn")).toHaveCount(0);
    await assertViewerButtonsNoOverlap(page, "viewer-sharelink-390x844");
  });

  test("CSP permits GitHub (avatars.githubusercontent.com) and Google (*.googleusercontent.com) avatars while blocking unlisted image hosts", async ({
    page,
  }) => {
    const TINY_PNG = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAEklEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    );

    const cspViolations: Array<{ blockedURI: string; violatedDirective: string }> = [];
    await page.addInitScript(() => {
      (window as unknown as { __cspViolations?: Array<{ blockedURI: string; violatedDirective: string }> }).__cspViolations = [];
      document.addEventListener("securitypolicyviolation", (e) => {
        (window as unknown as { __cspViolations: Array<{ blockedURI: string; violatedDirective: string }> }).__cspViolations.push({
          blockedURI: e.blockedURI,
          violatedDirective: e.violatedDirective,
        });
      });
    });

    await page.route("https://avatars.githubusercontent.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "image/png", body: TINY_PNG }),
    );
    await page.route("https://lh3.googleusercontent.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "image/png", body: TINY_PNG }),
    );

    // 1. Signed-in user with GitHub avatar URL
    await setupMockApi(page, {
      authenticated: true,
      user: {
        id: "usr_gh_avatar",
        name: "GitHub User",
        email: "ghuser@example.org",
        image: "https://avatars.githubusercontent.com/u/9919?v=4",
      },
    });
    await page.goto("/museums");
    await expect(page.getByTestId("museums-grid")).toBeVisible();

    const ghImgState = await page.locator(".gal-avatar-img").evaluate(async (img: HTMLImageElement) => {
      if (!img.complete) {
        await new Promise((r) => {
          img.addEventListener("load", r, { once: true });
          img.addEventListener("error", r, { once: true });
        });
      }
      return { src: img.src, complete: img.complete, naturalWidth: img.naturalWidth };
    });
    expect(ghImgState.src).toBe("https://avatars.githubusercontent.com/u/9919?v=4");
    expect(ghImgState.complete).toBe(true);
    expect(ghImgState.naturalWidth).toBe(4);

    // 2. Signed-in user with Google avatar URL
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.route("https://lh3.googleusercontent.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "image/png", body: TINY_PNG }),
    );
    await setupMockApi(page, {
      authenticated: true,
      user: {
        id: "usr_google_avatar",
        name: "Google User",
        email: "guser@example.org",
        image: "https://lh3.googleusercontent.com/a/test-avatar=s96-c",
      },
    });
    await page.goto("/museums");
    await expect(page.getByTestId("museums-grid")).toBeVisible();

    const googleImgState = await page.locator(".gal-avatar-img").evaluate(async (img: HTMLImageElement) => {
      if (!img.complete) {
        await new Promise((r) => {
          img.addEventListener("load", r, { once: true });
          img.addEventListener("error", r, { once: true });
        });
      }
      return { src: img.src, complete: img.complete, naturalWidth: img.naturalWidth };
    });
    expect(googleImgState.src).toBe("https://lh3.googleusercontent.com/a/test-avatar=s96-c");
    expect(googleImgState.complete).toBe(true);
    expect(googleImgState.naturalWidth).toBe(4);

    const allowedViolations = await page.evaluate(
      () => (window as unknown as { __cspViolations: Array<{ blockedURI: string; violatedDirective: string }> }).__cspViolations,
    );
    expect(allowedViolations).toEqual([]);

    // 3. Proof CSP is actively enforced: an unlisted image origin MUST trigger a CSP violation!
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const probe = document.createElement("img");
          probe.addEventListener("error", () => resolve(), { once: true });
          setTimeout(() => resolve(), 500);
          probe.src = "https://untrusted-cdn.example/blocked.png";
          document.body.appendChild(probe);
        }),
    );
    const afterProbe = await page.evaluate(
      () => (window as unknown as { __cspViolations: Array<{ blockedURI: string; violatedDirective: string }> }).__cspViolations,
    );
    cspViolations.push(...afterProbe);
    expect(
      cspViolations.some((v) => v.blockedURI.includes("untrusted-cdn.example")),
      `Expected CSP to block untrusted-cdn.example; got ${JSON.stringify(cspViolations)}`,
    ).toBe(true);
  });

  test("Public /privacy page (EN & AR, signed-out & signed-in, linked from /sign-in, zero icons/images, WCAG 2.2 AA) and Creator video/audio metadata notice", async ({
    page,
  }) => {
    // 1. Signed-out: open /sign-in -> click "Privacy" -> reaches /privacy without sign-in
    await setupMockApi(page, { authenticated: false });
    await page.goto("/sign-in");
    const privacyLink = page.getByTestId("signin-privacy-link");
    await expect(privacyLink).toBeVisible();
    await expect(privacyLink).toHaveText("Privacy");
    await privacyLink.click();

    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByTestId("privacy-page")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy");

    const headings = await page.locator('[data-testid="privacy-page"] h2').allTextContents();
    expect(headings).toEqual([
      "What we store",
      "Why",
      "Services that process it",
      "Cookies",
      "Keeping and deleting data",
      "Contact",
    ]);

    // Zero cards, icons, or images inside the privacy page body
    const mediaInsidePrivacy = await page
      .locator('[data-testid="privacy-page"] svg, [data-testid="privacy-page"] img')
      .count();
    expect(mediaInsidePrivacy).toBe(0);

    // Column max-width <= 640px & contact email present
    const colWidth = await page
      .locator('[data-testid="privacy-page"] .gal-settings-col')
      .evaluate((el) => el.getBoundingClientRect().width);
    expect(colWidth).toBeLessThanOrEqual(640.5);
    await expect(page.getByTestId("privacy-contact-email")).toHaveText(
      "johan.liebert.the.monster.anywhere@gmail.com",
    );
    await expect(page.getByTestId("privacy-page")).toContainText("up to 7 days");
    await expect(page.getByTestId("privacy-page")).toContainText(
      "usually within a few hours of expiring",
    );

    await assertNoHorizontalOverflow(page, "/privacy EN signed-out");
    await assertMobileTouchTargets(page, "/privacy EN signed-out");
    await runAxeWcag22AA(page, "/privacy EN signed-out");

    // 2. Switch to Arabic (RTL) and verify exact headings + cookies phrasing + zero overflow
    await page.getByTestId("header-lang-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("الخصوصية");
    await expect(page.getByTestId("privacy-page")).toContainText(
      "ملف تعريف ارتباط جلسة تسجيل الدخول",
    );
    await expect(page.getByTestId("privacy-page")).toContainText(
      "وملفات تعريف ارتباط مؤقتة لحالة OAuth",
    );
    await assertNoHorizontalOverflow(page, "/privacy AR signed-out");
    await runAxeWcag22AA(page, "/privacy AR signed-out");

    // 3. Signed-in: /privacy stays accessible without redirect, and Creator upload step shows video/audio metadata notice
    await setLocale(page, "en");
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await setupMockApi(page, { authenticated: true });
    await page.goto("/privacy");
    await expect(page.getByTestId("privacy-page")).toBeVisible();

    await page.goto("/create");
    await expect(page.getByTestId("creator-subbar")).toBeVisible();
    // Navigate to the Photos/Videos upload step (step 4)
    const uploadTab = page.getByTestId("wizard-step-tab-upload");
    if (await uploadTab.isVisible()) {
      await uploadTab.click();
    } else {
      for (let i = 0; i < 3; i += 1) {
        await page.getByTestId("creator-next-btn").click();
      }
    }
    const metaNotice = page.getByTestId("video-audio-metadata-notice");
    await expect(metaNotice).toBeVisible();
    await expect(metaNotice).toHaveText(
      "Videos and audio may contain location and device details. Anyone who can view this museum may be able to read them.",
    );
  });
});

test.describe("Exhaustive Visual Screenshot Audit (AUDIT_CAPTURE=1)", () => {
  test.skip(!AUDIT_CAPTURE, "Run with AUDIT_CAPTURE=1 to capture the full screenshot matrix");

  const MATRIX_VIEWPORTS = [
    { name: "320x568", width: 320, height: 568, mobile: true },
    { name: "360x800", width: 360, height: 800, mobile: true },
    { name: "375x812", width: 375, height: 812, mobile: true },
    { name: "390x844", width: 390, height: 844, mobile: true },
    { name: "430x932", width: 430, height: 932, mobile: true },
    { name: "1440x900", width: 1440, height: 900, mobile: false },
  ] as const;

  for (const scheme of ["light", "dark"] as const) {
    for (const locale of ["en", "ar"] as const) {
      test(`Matrix capture [${scheme}] [${locale}]`, async ({ browser }) => {
        test.setTimeout(300_000);
        const context = await browser.newContext({
          colorScheme: scheme,
          viewport: { width: 390, height: 844 },
          hasTouch: true,
        });
        const page = await context.newPage();
        await setLocale(page, locale);

        // 1. Signed-out screens: Landing, Sign-in (default & error/expired), Invite (signed-out & unavailable), 404
        await setupMockApi(page, { authenticated: false });

        for (const vp of MATRIX_VIEWPORTS) {
          await page.setViewportSize({ width: vp.width, height: vp.height });

          await page.goto("/");
          await page.waitForSelector('[data-testid="app-header"]');
          await page.waitForTimeout(350);
          await assertNoHorizontalOverflow(page, `landing-${vp.name}-${scheme}-${locale}`);
          await assertMobileTouchTargets(page, `landing-${vp.name}-${scheme}-${locale}`);
          if (vp.name === "320x568" || vp.name === "375x812" || vp.name === "1440x900") {
            await captureShot(page, `01_landing_${vp.name}_${scheme}_${locale}`);
          }

          await page.goto("/sign-in");
          await page.waitForSelector('[data-testid="sign-in-page"]');
          await assertNoHorizontalOverflow(page, `signin-${vp.name}-${scheme}-${locale}`);
          await assertMobileTouchTargets(page, `signin-${vp.name}-${scheme}-${locale}`);
          await captureShot(page, `02_signin_${vp.name}_${scheme}_${locale}`);
        }

        // Sign-in error + expired at 375 and 1440
        for (const vp of [
          { name: "375x812", width: 375, height: 812 },
          { name: "1440x900", width: 1440, height: 900 },
        ]) {
          await page.setViewportSize({ width: vp.width, height: vp.height });
          await page.goto("/sign-in?expired=1&error=1");
          await page.waitForSelector('[data-testid="session-expired-notice"]');
          await assertNoHorizontalOverflow(page, `signin-notices-${vp.name}-${scheme}-${locale}`);
          await captureShot(page, `02b_signin_notices_${vp.name}_${scheme}_${locale}`);

          await page.goto("/invite#tok_audit_valid_123456");
          await page.waitForSelector('[data-testid="invite-signed-out"]', { timeout: 15_000 });
          await assertNoHorizontalOverflow(page, `invite-out-${vp.name}-${scheme}-${locale}`);
          await captureShot(page, `06a_invite_signedout_${vp.name}_${scheme}_${locale}`);
        }

        // 2. Signed-in screens across ALL 6 viewports
        await page.unrouteAll({ behavior: "ignoreErrors" });
        await setupMockApi(page, {
          authenticated: true,
          isFreshForDelete: true,
          providers: { google: true, github: false, canDisconnect: false },
        });

        for (const vp of MATRIX_VIEWPORTS) {
          await page.setViewportSize({ width: vp.width, height: vp.height });

          // Dashboard populated
          await page.goto("/museums");
          await page.waitForSelector('[data-testid="museums-grid"]');
          await assertNoHorizontalOverflow(page, `museums-${vp.name}-${scheme}-${locale}`);
          await assertMobileTouchTargets(page, `museums-${vp.name}-${scheme}-${locale}`);
          await captureShot(page, `03_museums_${vp.name}_${scheme}_${locale}`);

          // Shared with me
          await page.goto("/shared");
          await page.waitForSelector('[data-testid="shared-grid"]');
          await assertNoHorizontalOverflow(page, `shared-${vp.name}-${scheme}-${locale}`);
          await assertMobileTouchTargets(page, `shared-${vp.name}-${scheme}-${locale}`);
          if (vp.name === "320x568" || vp.name === "375x812" || vp.name === "1440x900") {
            await captureShot(page, `05_shared_${vp.name}_${scheme}_${locale}`);
          }

          // Account Settings
          await page.goto("/settings");
          await page.waitForSelector('[data-testid="account-settings-page"]');
          await assertNoHorizontalOverflow(page, `settings-${vp.name}-${scheme}-${locale}`);
          await assertMobileTouchTargets(page, `settings-${vp.name}-${scheme}-${locale}`);
          if (vp.name === "320x568" || vp.name === "375x812" || vp.name === "1440x900") {
            await captureShot(page, `07_settings_${vp.name}_${scheme}_${locale}`);
          }

          // Creator sub-bar
          await page.goto("/create");
          await page.waitForSelector('[data-testid="creator-subbar"]');
          await assertNoHorizontalOverflow(page, `creator-${vp.name}-${scheme}-${locale}`);
          await assertMobileTouchTargets(page, `creator-${vp.name}-${scheme}-${locale}`);
          if (vp.name === "320x568" || vp.name === "390x844" || vp.name === "1440x900") {
            await captureShot(page, `09_creator_${vp.name}_${scheme}_${locale}`);
          }
        }

        // Dialogs, Menus, Invite signed-in, 404, Empty & Loading states at 320, 375, 1440
        for (const vp of [
          { name: "320x568", width: 320, height: 568 },
          { name: "375x812", width: 375, height: 812 },
          { name: "1440x900", width: 1440, height: 900 },
        ]) {
          await page.setViewportSize({ width: vp.width, height: vp.height });
          await page.goto("/museums");
          await page.waitForSelector('[data-testid="museums-grid"]');

          // Share dialog — People tab with created one-time link & rows
          await page.getByTestId("museum-menu-btn-mus_audit_1").click();
          await page.getByTestId("museum-action-share-mus_audit_1").click();
          await page.waitForSelector('[data-testid="share-museum-dialog"]', { timeout: 15_000 });
          await page.waitForTimeout(250);
          await page.getByTestId("share-invite-label-input").fill("Mona");
          await page.getByTestId("share-create-invite-btn").click();
          await page.waitForSelector('[data-testid="share-created-invite-box"]', { timeout: 15_000 });
          await assertNoHorizontalOverflow(page, `share-people-${vp.name}-${scheme}-${locale}`);
          await assertMobileTouchTargets(page, `share-people-${vp.name}-${scheme}-${locale}`);
          await captureShot(page, `04a_share_people_${vp.name}_${scheme}_${locale}`);

          // Share dialog — Links tab with created one-time link & rows
          await page.getByTestId("share-tab-links").click();
          await page.waitForSelector('[data-testid="share-panel-links"]', { timeout: 15_000 });
          await page.getByTestId("share-create-link-btn").click();
          await page.waitForSelector('[data-testid="share-created-link-box"]', { timeout: 15_000 });
          await assertNoHorizontalOverflow(page, `share-links-${vp.name}-${scheme}-${locale}`);
          await captureShot(page, `04b_share_links_${vp.name}_${scheme}_${locale}`);
          await page.keyboard.press("Escape");

          // Delete dialog
          await page.getByTestId("museum-menu-btn-mus_audit_1").click();
          await page.getByTestId("museum-action-delete-mus_audit_1").click();
          await page.waitForSelector('[data-testid="delete-museum-dialog"]', { timeout: 15_000 });
          await page.waitForTimeout(260);
          await captureShot(page, `04c_delete_dialog_${vp.name}_${scheme}_${locale}`);
          await page.keyboard.press("Escape");

          // Invite signed-in
          await page.goto("/invite#tok_audit_valid_123456");
          await page.waitForSelector('[data-testid="invite-signed-in"]', { timeout: 15_000 });
          await assertNoHorizontalOverflow(page, `invite-in-${vp.name}-${scheme}-${locale}`);
          await captureShot(page, `06b_invite_signedin_${vp.name}_${scheme}_${locale}`);

          // 404 screen
          await page.goto("/no-such-room");
          await page.waitForSelector('[data-testid="not-found-page"]');
          await assertNoHorizontalOverflow(page, `404-${vp.name}-${scheme}-${locale}`);
          await captureShot(page, `08_not_found_${vp.name}_${scheme}_${locale}`);
        }

        // Empty state screenshot at 375 and 1440
        await page.unrouteAll({ behavior: "ignoreErrors" });
        await setupMockApi(page, { authenticated: true, museumsMode: "empty", inviteState: "unavailable" });
        for (const vp of [
          { name: "375x812", width: 375, height: 812 },
          { name: "1440x900", width: 1440, height: 900 },
        ]) {
          await page.setViewportSize({ width: vp.width, height: vp.height });
          await page.goto("/museums");
          await page.waitForSelector('[data-testid="museums-empty-state"]');
          await captureShot(page, `03b_museums_empty_${vp.name}_${scheme}_${locale}`);

          await page.goto("/invite#tok_expired_12345678");
          await page.waitForSelector('[data-testid="invite-unavailable"]', { timeout: 15_000 });
          await captureShot(page, `06c_invite_unavailable_${vp.name}_${scheme}_${locale}`);
        }

        // Museum Viewer at 320x568, 390x844, 844x390 landscape, and 1440x900!
        await page.unrouteAll({ behavior: "ignoreErrors" });
        await setupMockApi(page, { authenticated: true, viewerRole: "owner" });
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto("/museums/mus_audit_1");
        await page.waitForSelector('[data-testid="walk-exit-btn"]', { timeout: 30_000 });
        await page.waitForSelector('[data-testid="walk-loading-overlay"]', {
          state: "detached",
          timeout: 20_000,
        }).catch(() => undefined);
        await page.waitForTimeout(600);
        await assertViewerButtonsNoOverlap(page, `viewer-390x844-${scheme}-${locale}`);
        await captureShot(page, `10_viewer_owner_390x844_${scheme}_${locale}`);

        for (const vp of [
          { name: "320x568", width: 320, height: 568 },
          { name: "844x390", width: 844, height: 390 },
          { name: "1440x900", width: 1440, height: 900 },
        ]) {
          await page.setViewportSize({ width: vp.width, height: vp.height });
          await page.waitForTimeout(300);
          await assertViewerButtonsNoOverlap(page, `viewer-${vp.name}-${scheme}-${locale}`);
          await captureShot(page, `10_viewer_owner_${vp.name}_${scheme}_${locale}`);
        }

        await context.close();
      });
    }
  }
});
