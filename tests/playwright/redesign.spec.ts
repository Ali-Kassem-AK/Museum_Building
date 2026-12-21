import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const EXAMPLE_MUSEUM = JSON.parse(
  fs.readFileSync(path.join(ROOT, "packages", "shared", "examples", "museum.example.json"), "utf8"),
) as Record<string, unknown>;

const STEP_TABS = ["purpose", "size", "theme", "upload", "arrange", "walls", "preview"] as const;

function buildMockMuseum() {
  const m = structuredClone(EXAMPLE_MUSEUM) as Record<string, unknown>;
  const meta = (m.meta ?? {}) as Record<string, unknown>;
  meta.title = { en: "Summer in Alexandria", ar: "صيف في الإسكندرية" };
  meta.creatorName = "Sara";
  m.meta = meta;
  m.settings = { allowGuestbook: true };
  m.guestbookEntries = [
    {
      id: "gb_qa_1",
      slotId: "slot_guestbook",
      authorRole: "host",
      text: "Every room holds a quiet afternoon by the sea.",
      color: "#8E2F2F",
      createdAt: "2026-08-14T16:20:00.000Z",
    },
    {
      id: "gb_qa_2",
      slotId: "slot_guestbook",
      authorRole: "guest",
      text: "أجمل معرض ذكريات، شكرًا على كل تفصيل دافئ ❤️",
      color: "#8E2F2F",
      createdAt: "2026-08-14T16:28:00.000Z",
    },
  ];
  return m;
}

async function mockAllApis(page: Page, opts: { passcodeRequired?: boolean } = {}) {
  const museum = buildMockMuseum();
  const museumId = String(museum.id ?? "demo-museum-001");

  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
  };
  const fulfillJson = async (r: Parameters<Parameters<Page["route"]>[1]>[0], body: unknown, status = 200) => {
    if (r.request().method() === "OPTIONS") {
      await r.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    await r.fulfill({
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  };

  await page.route(/fonts\.googleapis\.com/, (r) =>
    r.fulfill({ status: 200, contentType: "text/css", body: "" }),
  );
  await page.route(/fonts\.gstatic\.com/, (r) =>
    r.fulfill({ status: 200, contentType: "font/woff2", body: Buffer.alloc(0) }),
  );
  await page.route(/\/health(\?.*)?$/, (r) => fulfillJson(r, { ok: true }));
  await page.route(/\/api\/ai\/recommend(\?.*)?$/, (r) =>
    fulfillJson(r, {
      ok: true,
      schemaVersion: "1.0.0",
      source: "fallback",
      provider: "rule-based",
      model: "rule-based-v1",
      latencyMs: 12,
      photoAnalysisUsed: false,
      summary: { en: "A quiet seaside gallery.", ar: "معرض هادئ على البحر." },
      detectedOccasion: "anniversary",
      cards: [
        {
          id: "rec_theme_qa",
          category: "theme",
          title: { en: "Grand Gallery", ar: "القاعة الكلاسيكية" },
          description: { en: "Warm museum plaster and soft light.", ar: "جدران هادئة وإضاءة دافئة." },
          reason: { en: "Fits your seaside story.", ar: "يناسب قصتك على البحر." },
          relevanceScore: 96,
          payload: {
            themeId: "grand-gallery",
            occasionTemplateId: "anniversary",
            suggestedTitle: { en: "Summer in Alexandria", ar: "صيف في الإسكندرية" },
          },
        },
      ],
    }),
  );
  await page.route(/\/api\/share\/inspect(\?.*)?$/, (r) =>
    fulfillJson(r, {
      ok: true,
      status: "ok",
      passcodeRequired: Boolean(opts.passcodeRequired),
      expiresAt: null,
      preview: { title: (museum.meta as Record<string, unknown>).title, themeId: "grand-gallery", language: "en" },
    }),
  );
  await page.route(/\/api\/share\/unlock(\?.*)?$/, async (r) => {
    if (r.request().method() === "OPTIONS") {
      await r.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    const reqBody = r.request().postDataJSON() as { passcode?: string } | null;
    if (opts.passcodeRequired && reqBody?.passcode !== "1234") {
      await fulfillJson(r, { ok: false, code: "WRONG_PASSCODE", remainingAttempts: 2 }, 403);
      return;
    }
    await fulfillJson(r, { ok: true, museum, mediaUrls: {}, expiresAt: null });
  });
  await page.route(/\/api\/share\/guestbook\/list(\?.*)?$/, (r) =>
    fulfillJson(r, {
      ok: true,
      allowGuestbook: true,
      guestbookEntries: museum.guestbookEntries,
    }),
  );
  await page.route(/\/api\/share\/realtime-ticket(\?.*)?$/, (r) =>
    fulfillJson(r, {
      ok: true,
      ticket: "mock_qa_ticket",
      museumId,
      role: "guest",
      participantId: "p_guest_qa",
      displayName: "Nour",
      characterBase: "female",
      expiresAt: "2099-01-01T00:00:00.000Z",
    }),
  );
  await page.routeWebSocket(/\/ws\/museum/, (ws) => {
    ws.onMessage((raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { type?: string; t?: number };
        if (msg.type === "auth") {
          ws.send(
            JSON.stringify({
              type: "welcome",
              protocolVersion: 2,
              museumId,
              selfRole: "guest",
              selfParticipantId: "p_guest_qa",
              maxPlayers: 2,
              restored: false,
              serverTime: 1760000000000,
              players: [
                {
                  participantId: "p_guest_qa",
                  role: "guest",
                  displayName: "Nour",
                  characterBase: "female",
                  x: 0,
                  y: 0,
                  z: 2,
                  rotY: 0,
                  vx: 0,
                  vz: 0,
                  lastAckSeq: 0,
                  animState: "idle",
                  cameraMode: "first",
                  voiceConnected: false,
                  voiceMuted: true,
                  voiceSpeaking: false,
                  emoteId: null,
                  emoteUntilMs: 0,
                },
                {
                  participantId: "p_host_qa",
                  role: "host",
                  displayName: "Sara",
                  characterBase: "male",
                  x: 1.2,
                  y: 0,
                  z: 1.5,
                  rotY: 180,
                  vx: 0,
                  vz: 0,
                  lastAckSeq: 0,
                  animState: "idle",
                  cameraMode: "third",
                  voiceConnected: true,
                  voiceMuted: false,
                  voiceSpeaking: true,
                  emoteId: null,
                  emoteUntilMs: 0,
                },
              ],
              followState: {
                status: "idle",
                leaderRole: null,
                followerRole: null,
                leaderParticipantId: null,
                followerParticipantId: null,
                updatedAt: 0,
              },
              pointedArtwork: null,
            }),
          );
        } else if (msg.type === "rtt_ping") {
          ws.send(JSON.stringify({ type: "rtt_pong", t: msg.t ?? 0 }));
        }
      } catch {
        // ignore
      }
    });
  });
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  await page.evaluate(() => document.fonts.ready);
  const diff = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(diff, `Horizontal overflow on ${contextLabel}`).toBeLessThanOrEqual(1);
}

async function assertTouchTargets(page: Page, contextLabel: string) {
  const offenders = await page.evaluate(() => {
    const out: string[] = [];
    const nodes = document.querySelectorAll("button, a[href], input, select, textarea, [role='switch'], [role='tab']");
    for (const el of nodes) {
      if (el.classList.contains("om-skip-link")) continue;
      const st = getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      // Only enforce 44px on visible controls; segmented items extend their hit area to 44px via ::after (inset-block: -6px)
      if (el.closest(".om-landing-footer") || el.classList.contains("om-btn--sm")) continue;
      const effectiveH = el.classList.contains("om-segmented-item") ? r.height + 12 : r.height;
      if (r.width < 43.5 || effectiveH < 43.5) {
        out.push(
          `${el.tagName}.${el.className} "${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 24)}" ${Math.round(r.width)}x${Math.round(effectiveH)}`,
        );
      }
    }
    return out;
  });
  expect(offenders, `Small touch targets on ${contextLabel}`).toEqual([]);
}

async function navigateWizardStep(page: Page, step: (typeof STEP_TABS)[number]) {
  await expect(page.locator('[data-testid="creator-wizard"]')).toBeVisible();
  const desktopTab = page.locator(`[data-testid="wizard-step-tab-${step}"]`).first();
  if (await desktopTab.isVisible().catch(() => false)) {
    await desktopTab.click();
    return;
  }
  await page.locator(".om-stepper-mobile-trigger").first().click();
  await page.locator(`[data-testid="wizard-step-tab-${step}-mobile"]`).first().click();
}

// 1. Cross-browser smoke, overflow, touch targets, keyboard focus & RTL (ALL 6 Playwright projects: Chromium, WebKit, Firefox)
test.describe("Cross-browser Landing, Creator & Guest QA (EN + AR)", () => {
  test("Landing EN & AR: zero console errors, zero overflow, touch targets, focus ring, no 3D chunk", async ({
    page,
  }) => {
    const errors: string[] = [];
    const loadedUrls: string[] = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error" && !m.text().includes("interactive-widget")) {
        errors.push(`console.error: ${m.text()}`);
      }
    });
    page.on("request", (req) => loadedUrls.push(req.url()));

    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.locator("h1")).toBeVisible();
    await assertNoHorizontalOverflow(page, "Landing EN");
    await assertTouchTargets(page, "Landing EN");

    // Verify Landing never loads Three.js or CreatorWizard chunks
    const leaked = loadedUrls.filter((u) => /three\.module|WalkDemo|CreatorWizard|livekit/i.test(u));
    expect(leaked, "Landing must not load 3D or Creator chunks").toEqual([]);

    // Skip to content link is the first focusable DOM element; verify Tab on Chromium/Firefox (WebKit skips links on Tab by default)
    const firstDomFocusable = await page.evaluate(
      () => document.querySelector("a[href], button")?.className ?? "",
    );
    expect(firstDomFocusable).toContain("om-skip-link");
    await page.keyboard.press("Tab");
    const firstFocused = await page.evaluate(() => document.activeElement?.className ?? "");
    expect(firstFocused.includes("om-skip-link") || firstFocused.includes("om-wordmark-btn")).toBe(true);

    // Switch to Arabic (RTL) and verify mirroring
    await page.locator('[data-testid="lang-btn-ar"]').click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await assertNoHorizontalOverflow(page, "Landing AR");
    await assertTouchTargets(page, "Landing AR");

    expect(errors).toEqual([]);
  });

  test("Creator Wizard Steps 1..7 + Suggestions Sheet RTL direction (EN & AR)", async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error" && !m.text().includes("interactive-widget")) {
        errors.push(`console.error: ${m.text()}`);
      }
    });

    await mockAllApis(page);
    await page.goto("/#create", { waitUntil: "domcontentloaded" });
    await expect(page.locator('[data-testid="creator-wizard"]')).toBeVisible();

    for (const step of STEP_TABS) {
      await navigateWizardStep(page, step);
      await page.waitForTimeout(180);
      await assertNoHorizontalOverflow(page, `Creator/${step}/EN`);
    }

    // Return to Step 1, switch to AR, open Suggestions Sheet and confirm RTL mirrored placement
    await navigateWizardStep(page, "purpose");
    await page.locator('[data-testid="lang-btn-ar"]').click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await assertNoHorizontalOverflow(page, "Creator/purpose/AR");

    await page.locator('[data-testid="creator-purpose-input"]').fill("عامان معًا، رحلات البحر، وصباحات القهوة.");
    await page.locator('[data-testid="ai-get-ideas-btn"]').click();
    const sheet = page.locator('[role="dialog"]').first();
    await expect(sheet).toBeVisible();
    if (testInfo.project.name.includes("desktop")) {
      // Desktop side sheet enters from inline-end = physical LEFT in RTL (R-226)
      const box = await sheet.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeLessThanOrEqual(4);
    }
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();

    expect(errors).toEqual([]);
  });

  test("Guest Passcode (error + remaining attempts), Invitation Reveal, Character Choice", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (
        m.type() === "error" &&
        !m.text().includes("interactive-widget") &&
        !m.text().includes("403")
      ) {
        errors.push(`console.error: ${m.text()}`);
      }
    });

    await mockAllApis(page, { passcodeRequired: true });
    await page.goto("/#visit/om_sh_qa_passcode_0123456789abcdef", { waitUntil: "domcontentloaded" });
    await expect(page.locator('[data-testid="guest-passcode-input"]')).toBeVisible();
    await assertNoHorizontalOverflow(page, "Guest/Passcode");

    // Wrong passcode -> plural remaining attempts message
    await page.locator('[data-testid="guest-passcode-input"]').fill("9999");
    await page.locator('[data-testid="guest-passcode-submit"]').click();
    await expect(page.locator('[data-testid="guest-passcode-form"]')).toContainText("2 attempts left");

    // Correct passcode -> Invitation Reveal -> Character Choice
    await page.locator('[data-testid="guest-passcode-input"]').fill("1234");
    await page.locator('[data-testid="guest-passcode-submit"]').click();
    await expect(page.locator('[data-testid="guest-unwrap-btn"]')).toBeVisible();
    await assertNoHorizontalOverflow(page, "Guest/Invitation");

    await page.locator('[data-testid="guest-unwrap-btn"]').click();
    await expect(page.locator('[data-testid="guest-enter-3d-btn"]')).toBeVisible();
    await assertNoHorizontalOverflow(page, "Guest/Character");

    expect(errors).toEqual([]);
  });
});

// 2. Full Section 2A.2 19-Viewport Matrix + Desktop Max-Width Cap (Chromium Desktop project)
test("Full 19-viewport Section 2A.2 matrix (280px..2560px) in EN & AR with zero overflow and capped desktop width", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "Matrix runs once on chromium-desktop");

  const viewports: Array<[string, number, number]> = [
    ["fold-280", 280, 653],
    ["se-320", 320, 568],
    ["android-360", 360, 800],
    ["iphone-375", 375, 667],
    ["phone-390", 390, 844],
    ["phone-393", 393, 852],
    ["pixel-412", 412, 915],
    ["promax-430", 430, 932],
    ["land-667", 667, 375],
    ["land-844", 844, 390],
    ["land-915", 915, 412],
    ["tab-744", 744, 1133],
    ["tab-834", 834, 1194],
    ["tab-1194", 1194, 834],
    ["tab-1024", 1024, 768],
    ["desk-1280", 1280, 720],
    ["desk-1440", 1440, 900],
    ["desk-1920", 1920, 1080],
    ["desk-2560", 2560, 1440],
  ];

  await page.goto("/", { waitUntil: "networkidle" });
  for (const lang of ["en", "ar"] as const) {
    await page.locator(`[data-testid="lang-btn-${lang}"]`).click();
    for (const [label, width, height] of viewports) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(40);
      await assertNoHorizontalOverflow(page, `Landing/${label}/${lang}`);
      if (width >= 1920 && lang === "en") {
        const heroWidth = await page.locator(".om-hero").evaluate((el) => el.getBoundingClientRect().width);
        expect(heroWidth, `Landing hero must stay capped <= 1280px at ${width}px`).toBeLessThanOrEqual(1285);
      }
    }
  }

  await page.goto("/#create", { waitUntil: "networkidle" });
  for (const [label, width, height] of [
    ["fold-280", 280, 653],
    ["se-320", 320, 568],
    ["phone-390", 390, 844],
    ["land-844", 844, 390],
    ["tab-834", 834, 1194],
    ["desk-1440", 1440, 900],
    ["desk-2560", 2560, 1440],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(40);
    await assertNoHorizontalOverflow(page, `Create/${label}`);
  }
});

// 3. axe-core Accessibility Audit across every screen (R-203)
test("axe-core WCAG 2.1 AA audit has zero serious or critical violations across every screen", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium-phone-primary" && testInfo.project.name !== "chromium-desktop",
    "axe audit runs on primary phone and desktop",
  );

  const runAxe = async (screenName: string) => {
    const res = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const serious = res.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(
      serious.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
      `axe violations on ${screenName}`,
    ).toEqual([]);
  };

  await mockAllApis(page);
  await page.goto("/", { waitUntil: "networkidle" });
  await runAxe("Landing");

  await page.goto("/#create", { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-testid="creator-wizard"]')).toBeVisible();
  for (const step of STEP_TABS) {
    await navigateWizardStep(page, step);
    await page.waitForTimeout(200);
    await runAxe(`Creator/${step}`);
  }

  await page.goto("/#visit/om_sh_qa_axe_0123456789abcdef", { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-testid="guest-unwrap-btn"]')).toBeVisible();
  // Let the 400ms invitation reveal flap & 60ms line stagger finish settling to opacity: 1 before sampling contrast
  await page.waitForTimeout(550);
  await runAxe("Guest/Invitation");
  await page.locator('[data-testid="guest-unwrap-btn"]').click();
  await expect(page.locator('[data-testid="guest-enter-3d-btn"]')).toBeVisible();
  await page.waitForTimeout(250);
  await runAxe("Guest/Character");
  await page.locator('[data-testid="guest-enter-3d-btn"]').click();
  await expect(page.locator('[data-testid="walk-exit-btn"]')).toBeVisible({ timeout: 20000 });
  await page.waitForSelector(".om-hud-layer:not(.om-hud-layer--hidden)", { timeout: 15000 });
  await runAxe("Walk/HUD");

  // Open Menu Sheet & Guestbook
  await page.locator('[data-testid="hud-menu-btn"]').click();
  await expect(page.locator('[data-testid="hud-menu-sheet"]')).toBeVisible();
  await runAxe("Walk/MenuSheet");
  await page.locator('[data-testid="walk-guestbook-btn"]').click();
  await expect(page.locator('[data-testid="guestbook-modal"]')).toBeVisible();
  await runAxe("Walk/Guestbook");
});

// 4. 200% Text Scaling, 400% Zoom, Reduced Motion, Forced Colors, Keyboard & Orientation (R-037..R-039, R-077, R-227)
test("Phone resilience: 200% text scaling, 400% zoom, reduced motion, forced-colors, keyboard & orientation", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-phone-primary", "Phone resilience runs on primary phone");

  // 200% text scaling on 390px phone
  await page.goto("/", { waitUntil: "networkidle" });
  const scaleTag = await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  await page.waitForTimeout(100);
  await assertNoHorizontalOverflow(page, "Landing @ 200% text");
  await expect(page.locator('[data-testid="home-create-card"]')).toBeVisible();
  await scaleTag.evaluate((el) => el.remove());

  // 400% zoom equivalent (320px CSS viewport)
  await page.goto("/#create", { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-testid="creator-wizard"]')).toBeVisible();
  await page.setViewportSize({ width: 320, height: 568 });
  await assertNoHorizontalOverflow(page, "Create @ 320px (400% zoom equiv)");

  // Reduced motion
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockAllApis(page);
  await page.goto("/#visit/om_sh_qa_rm_0123456789abcdef", { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-testid="guest-unwrap-btn"]')).toBeVisible();

  // Forced colors mode: buttons keep visible borders
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "no-preference" });
  await page.goto("/", { waitUntil: "networkidle" });
  const borderInfo = await page.locator('[data-testid="home-create-card"]').evaluate((el) => {
    const st = getComputedStyle(el);
    return { borderWidth: st.borderTopWidth, borderStyle: st.borderTopStyle };
  });
  expect(borderInfo.borderStyle).not.toBe("none");
  await page.emulateMedia({ forcedColors: "none" });

  // On-screen keyboard simulation (reduced viewport height on Step 1)
  await page.goto("/#create", { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-testid="creator-purpose-input"]')).toBeVisible();
  await page.locator('[data-testid="creator-purpose-input"]').click();
  await page.setViewportSize({ width: 390, height: 420 });
  await page.waitForTimeout(120);
  await expect(page.locator('[data-testid="creator-purpose-input"]')).toBeVisible();
  await expect(page.locator('[data-testid="creator-next-btn"]')).toBeVisible();

  // Orientation change: portrait -> landscape (compact 48px bar, hint hidden) -> portrait
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(120);
  await assertNoHorizontalOverflow(page, "Create/Landscape 844x390");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(120);
  await assertNoHorizontalOverflow(page, "Create/Portrait Restored");
});

// 5. Memory Hygiene Heap Growth Test (3x Landing -> Create Steps 1..7 -> Landing <= 15% growth, R-071)
test("Memory hygiene: 3 full cycles Landing -> Create Steps 1..7 -> Landing stays <= 15% JS heap growth", async ({
  page,
  context,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "CDP heap measurement runs on chromium-desktop");

  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  await cdp.send("HeapProfiler.enable");

  const measureHeap = async (): Promise<number> => {
    await cdp.send("HeapProfiler.collectGarbage");
    await page.waitForTimeout(120);
    await cdp.send("HeapProfiler.collectGarbage");
    const { metrics } = await cdp.send("Performance.getMetrics");
    const m = metrics.find((x) => x.name === "JSHeapUsedSize");
    return m?.value ?? 0;
  };

  await page.goto("/", { waitUntil: "networkidle" });
  const heaps: number[] = [];

  for (let cycle = 0; cycle < 3; cycle += 1) {
    await page.goto("/#create", { waitUntil: "domcontentloaded" });
    await expect(page.locator('[data-testid="creator-wizard"]')).toBeVisible();
    for (const step of STEP_TABS) {
      await navigateWizardStep(page, step);
      await page.waitForTimeout(80);
    }
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("h1")).toBeVisible();
    heaps.push(await measureHeap());
  }

  const first = heaps[0]!;
  const last = heaps[2]!;
  const growthPct = ((last - first) / Math.max(1, first)) * 100;
  console.log(
    `[memory-hygiene] cycle heaps (MB): ${heaps.map((b) => (b / (1024 * 1024)).toFixed(2)).join(" -> ")} | growth=${growthPct.toFixed(1)}%`,
  );
  expect(growthPct, `JS heap grew ${growthPct.toFixed(1)}% (> 15%)`).toBeLessThanOrEqual(15);
});

// 6. Visual Regression Snapshot Baselines (R-204)
test("Visual regression snapshot baselines: Landing & Wizard Steps 1..7", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-phone-primary", "Visual baselines pinned to primary phone 390x844");

  await page.goto("/", { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot("landing-390x844.png", {
    animations: "disabled",
    maxDiffPixelRatio: 0.02,
  });

  await page.goto("/#create", { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-testid="creator-wizard"]')).toBeVisible();
  for (const step of STEP_TABS) {
    await navigateWizardStep(page, step);
    await page.waitForTimeout(220);
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot(`wizard-${step}-390x844.png`, {
      animations: "disabled",
      maxDiffPixelRatio: 0.03,
    });
  }

  // Walk HUD baseline (R-204)
  await mockAllApis(page);
  await page.goto("/#visit/om_sh_qa_hud_0123456789abcdef", { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-testid="guest-unwrap-btn"]')).toBeVisible();
  await page.locator('[data-testid="guest-unwrap-btn"]').click();
  await expect(page.locator('[data-testid="guest-enter-3d-btn"]')).toBeVisible();
  await page.locator('[data-testid="guest-enter-3d-btn"]').click();
  await expect(page.locator('[data-testid="walk-exit-btn"]')).toBeVisible({ timeout: 20000 });
  await page.waitForSelector(".om-hud-layer:not(.om-hud-layer--hidden)", { timeout: 15000 });
  await page.waitForTimeout(350);
  await expect(page).toHaveScreenshot("walk-hud-390x844.png", {
    animations: "disabled",
    maxDiffPixelRatio: 0.04,
  });
});
