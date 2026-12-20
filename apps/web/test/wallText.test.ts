import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  WALL_TEXT_STYLES,
  type MuseumWallText,
} from "@our-museum/shared";
import { generateLayout } from "@our-museum/layout";
import {
  buildMuseumWallTextsFromDraft,
  createInitialCreatorDraft,
  reconcileWallTextsWithLayout,
  sanitizeLoadedDraft,
} from "../src/creator/creatorDraft.js";
import { CreatorDraftController } from "../src/creator/draftController.js";
import { buildMuseumDocumentFromDraft } from "../src/lib/museumApiClient.js";
import {
  __resetFontLoaderForTests,
  ensureWallTextFontLoaded,
  getCanvasFontFamily,
} from "../src/wallText/fontLoader.js";
import {
  WallTextTextureCache,
  buildWallTextCacheKey,
  computeWallCanvasSize,
  renderGuestbookWallToCanvas,
  renderWallTextToCanvas,
  wrapTextToWidth,
} from "../src/wallText/wallTextCanvas.js";

function installMockCanvas2D() {
  const ops: Array<{ op: string; args: unknown[] }> = [];
  const createCtx = () => {
    const gradient = { addColorStop: vi.fn() };
    const ctx = {
      direction: "ltr",
      font: "",
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      textAlign: "center",
      textBaseline: "middle",
      shadowColor: "",
      shadowBlur: 0,
      save: () => ops.push({ op: "save", args: [] }),
      restore: () => ops.push({ op: "restore", args: [] }),
      translate: (...args: unknown[]) => ops.push({ op: "translate", args }),
      rotate: (...args: unknown[]) => ops.push({ op: "rotate", args }),
      fillRect: (...args: unknown[]) => ops.push({ op: "fillRect", args }),
      strokeRect: (...args: unknown[]) => ops.push({ op: "strokeRect", args }),
      beginPath: () => ops.push({ op: "beginPath", args: [] }),
      closePath: () => ops.push({ op: "closePath", args: [] }),
      moveTo: (...args: unknown[]) => ops.push({ op: "moveTo", args }),
      lineTo: (...args: unknown[]) => ops.push({ op: "lineTo", args }),
      arcTo: (...args: unknown[]) => ops.push({ op: "arcTo", args }),
      quadraticCurveTo: (...args: unknown[]) => ops.push({ op: "quadraticCurveTo", args }),
      arc: (...args: unknown[]) => ops.push({ op: "arc", args }),
      ellipse: (...args: unknown[]) => ops.push({ op: "ellipse", args }),
      fill: () => ops.push({ op: "fill", args: [] }),
      stroke: () => ops.push({ op: "stroke", args: [] }),
      setLineDash: (...args: unknown[]) => ops.push({ op: "setLineDash", args }),
      fillText: (...args: unknown[]) => ops.push({ op: "fillText", args }),
      strokeText: (...args: unknown[]) => ops.push({ op: "strokeText", args }),
      createLinearGradient: () => gradient,
      createRadialGradient: () => gradient,
      measureText: (s: string) => ({ width: Array.from(s).length * 14 }),
    };
    return ctx;
  };

  vi.stubGlobal("document", {
    head: { appendChild: vi.fn() },
    querySelector: vi.fn(() => null),
    createElement: vi.fn((tag: string) => {
      if (tag === "canvas") {
        const ctx = createCtx();
        return {
          width: 0,
          height: 0,
          getContext: () => ctx,
          _ctx: ctx,
        };
      }
      return { rel: "", href: "", dataset: {} };
    }),
  });
  return { ops };
}

describe("Phase 7 — Wall-Text Renderer, Cache, Fonts & Creator Draft Integration", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    __resetFontLoaderForTests();
  });

  it("wraps multiline English, Arabic, mixed text, and emoji within max width", () => {
    const measure = (s: string) => Array.from(s).length * 12;
    const lines = wrapTextToWidth(
      measure,
      "أهلاً وسهلاً بكم في متحفنا ❤️\nكل ذكرى هنا لها حكاية جميلة معاً",
      180,
    );
    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const line of lines) {
      expect(measure(line)).toBeLessThanOrEqual(180);
    }
  });

  it("renders all 11 visual styles with Arabic RTL and English LTR without errors", () => {
    const { ops } = installMockCanvas2D();

    for (const style of WALL_TEXT_STYLES) {
      const arCanvas = renderWallTextToCanvas({
        text: "أهلاً وسهلاً بكم في متحفنا ❤️",
        direction: "rtl",
        styleId: style.id,
        fontId: style.defaultFontAr,
        slotWidth: 2.0,
        slotHeight: 1.2,
      });
      expect(arCanvas.width).toBeGreaterThanOrEqual(384);
      expect(arCanvas.height).toBeGreaterThanOrEqual(256);

      const enCanvas = renderWallTextToCanvas({
        text: "I love you forever ❤️",
        direction: "ltr",
        styleId: style.id,
        fontId: style.defaultFontEn,
        slotWidth: 2.0,
        slotHeight: 1.2,
      });
      expect(enCanvas.width).toBeGreaterThanOrEqual(384);
      expect(enCanvas.height).toBeGreaterThanOrEqual(256);
    }

    // Verify Arabic & English text draw calls happened
    const fillTextCalls = ops.filter((o) => o.op === "fillText");
    expect(fillTextCalls.some((c) => String(c.args[0]).includes("متحفنا"))).toBe(true);
    expect(fillTextCalls.some((c) => String(c.args[0]).includes("forever"))).toBe(true);
  });

  it("renders the 3D Guestbook Wall canvas with Host and Guest cards in EN & AR", () => {
    const { ops } = installMockCanvas2D();
    const canvas = renderGuestbookWallToCanvas({
      title: "دفتر الزوار ✍️",
      titleDirection: "rtl",
      styleId: "handwritten-ink",
      entries: [
        {
          id: "gb_1",
          slotId: "slot_guestbook",
          authorRole: "guest",
          text: "أجمل متحف في العالم ❤️",
          color: "#D65078",
          createdAt: "2026-12-20T12:00:00.000Z",
        },
        {
          id: "gb_2",
          slotId: "slot_guestbook",
          authorRole: "host",
          text: "So glad you loved it! ✨",
          color: "#C48A28",
          createdAt: "2026-12-20T12:01:00.000Z",
        },
      ],
      page: 0,
      pageSize: 6,
      locale: "ar",
      allowGuestbook: true,
      slotWidth: 2.2,
      slotHeight: 1.4,
    });
    expect(canvas.width).toBeGreaterThan(500);
    const drawnText = ops
      .filter((o) => o.op === "fillText")
      .map((o) => String(o.args[0]))
      .join(" ");
    expect(drawnText).toContain("دفتر الزوار");
    expect(drawnText).toContain("أجمل متحف");
  });

  it("bounds texture cache size, reuses cached textures, and disposes evicted/unused GPU textures", () => {
    installMockCanvas2D();
    const cache = new WallTextTextureCache(4);

    const a1 = cache.acquire({
      text: "Hello",
      direction: "ltr",
      styleId: "neon",
      slotWidth: 2,
      slotHeight: 1.2,
    });
    const a2 = cache.acquire({
      text: "Hello",
      direction: "ltr",
      styleId: "neon",
      slotWidth: 2,
      slotHeight: 1.2,
    });
    expect(a1.texture).toBe(a2.texture);
    expect(cache.size).toBe(1);

    const disposeSpy = vi.spyOn(a1.texture, "dispose");
    cache.release(a1.key);
    cache.release(a2.key);

    // Fill beyond maxEntries=4 so unreferenced LRU entry `a1` is evicted & disposed
    for (let i = 0; i < 5; i += 1) {
      const item = cache.acquire({
        text: `Msg ${i}`,
        direction: "ltr",
        styleId: "chalkboard",
        slotWidth: 2,
        slotHeight: 1.2,
      });
      cache.release(item.key);
    }

    expect(cache.size).toBeLessThanOrEqual(4);
    expect(disposeSpy).toHaveBeenCalledTimes(1);

    cache.disposeAll();
    expect(cache.size).toBe(0);
    expect(buildWallTextCacheKey({ text: "A", direction: "ltr", styleId: "neon", slotWidth: 2, slotHeight: 1 }))
      .not.toBe(buildWallTextCacheKey({ text: "A", direction: "rtl", styleId: "neon", slotWidth: 2, slotHeight: 1 }));
    expect(computeWallCanvasSize(2, 1).width).toBeLessThanOrEqual(1024);
  });

  it("handles font loading fallback safely when document.fonts is absent or offline", async () => {
    installMockCanvas2D();
    const ok = await ensureWallTextFontLoaded("amiri");
    expect(ok).toBe(false);
    expect(getCanvasFontFamily("amiri", "rtl")).toContain("Amiri");
    expect(getCanvasFontFamily("amiri", "rtl")).toContain("Noto Color Emoji");
  });

  it("reconciles wall texts across layout changes, supports undo/redo, and builds valid Museum documents", () => {
    const layoutSmall = generateLayout(
      { photoCount: 4, videosEnabled: false, videoCount: 0 },
      undefined,
      202640,
    );
    const layoutLarge = generateLayout(
      { photoCount: 40, videosEnabled: true, videoCount: 2 },
      undefined,
      202641,
    );

    const welcomeSlot = layoutSmall.slots.find((s) => s.special === "welcome")!;
    const finalSlot = layoutSmall.slots.find((s) => s.special === "message")!;
    const guestbookSlot = layoutSmall.slots.find((s) => s.special === "guestbook")!;

    expect(welcomeSlot).toBeDefined();
    expect(finalSlot).toBeDefined();
    expect(guestbookSlot).toBeDefined();
    expect(new Set([welcomeSlot.id, finalSlot.id, guestbookSlot.id]).size).toBe(3);

    const wtWelcome: MuseumWallText = {
      id: "wt_welcome",
      slotId: welcomeSlot.id,
      role: "welcome",
      text: { en: "Welcome Sara ❤️", ar: "أهلاً سارة ❤️" },
      styleId: "golden-engraved",
      fontId: "amiri",
      color: "#D4A338",
      scale: 1.1,
      direction: "auto",
      animation: "sparkle",
    };
    const wtFinal: MuseumWallText = {
      id: "wt_final",
      slotId: finalSlot.id,
      role: "loveLetter",
      text: { en: "Forever yours", ar: "إلى الأبد" },
      styleId: "flower-wreath",
      direction: "auto",
    };

    const controller = new CreatorDraftController({
      ...createInitialCreatorDraft(202640),
      layout: layoutSmall,
      occasionTemplateId: "valentine",
      recipientName: "Sara",
      allowGuestbook: true,
    });

    controller.commitUndoable("add-walls", (prev) => ({
      ...prev,
      wallTexts: [wtWelcome, wtFinal],
    }));
    expect(controller.draft.wallTexts).toHaveLength(2);
    expect(controller.getState().canUndo).toBe(true);

    controller.undo();
    expect(controller.draft.wallTexts).toHaveLength(0);
    controller.redo();
    expect(controller.draft.wallTexts).toHaveLength(2);

    // Layout regeneration reconciles wall texts cleanly onto the new layout's special slots
    const reconciled = reconcileWallTextsWithLayout(controller.draft.wallTexts, layoutLarge);
    expect(reconciled).toHaveLength(2);
    expect(reconciled.find((w) => w.role === "welcome")?.slotId).toBe("slot_welcome");
    expect(reconciled.find((w) => w.role === "loveLetter")?.slotId).toBe("slot_message");

    // Draft sanitization preserves backward compatibility
    const sanitized = sanitizeLoadedDraft(controller.draft);
    expect(sanitized?.wallTexts).toHaveLength(2);
    expect(sanitized?.allowGuestbook).toBe(true);
    expect(sanitized?.occasionTemplateId).toBe("valentine");

    const builtWallTexts = buildMuseumWallTextsFromDraft(controller.draft);
    expect(builtWallTexts).toHaveLength(2);

    const doc = buildMuseumDocumentFromDraft(controller.draft, "en", "mus_test_1");
    expect(doc.wallTexts).toHaveLength(2);
    expect(doc.meta.occasion).toBe("valentine");
    expect(doc.meta.recipientName).toBe("Sara");
    expect(doc.settings?.allowGuestbook).toBe(true);
  });
});
