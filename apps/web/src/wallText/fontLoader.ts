import {
  WALL_TEXT_FONTS,
  getWallTextFont,
  type WallTextFontId,
  type WallTextFontSpec,
} from "@our-museum/shared";

/**
 * Phase 7 — Deterministic On-Demand Web Font Loader (`apps/web/src/wallText/fontLoader.ts`).
 *
 * - Never downloads extra fonts at initial app startup (respects <8 MB first-load budget).
 * - Injects a single deduplicated Google Fonts stylesheet `<link>` per font family on first use.
 * - Uses `document.fonts.load()` with a bounded timeout so offline/blocked networks never hang
 *   and immediately fall back to deterministic system/Arabic stacks.
 */

const FONT_LOAD_TIMEOUT_MS = 3_500;
const loadedFonts = new Set<WallTextFontId>();
const inFlightLoads = new Map<WallTextFontId, Promise<boolean>>();
const injectedStylesheets = new Set<WallTextFontId>();

/**
 * Returns the complete CSS `font-family` value for Canvas 2D and UI previews,
 * always including an Arabic-capable fallback + color emoji font.
 */
export function getCanvasFontFamily(
  fontId: string | undefined,
  direction: "ltr" | "rtl" = "ltr",
): string {
  const spec = getWallTextFont(fontId, direction);
  return `"${spec.familyName}", ${spec.fallbackStack}, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"`;
}

export function isWallTextFontLoaded(fontId: WallTextFontId): boolean {
  return loadedFonts.has(fontId);
}

function injectFontStylesheet(spec: WallTextFontSpec): void {
  if (typeof document === "undefined") return;
  if (injectedStylesheets.has(spec.id)) return;
  injectedStylesheets.add(spec.id);

  // Fonts already declared in index.html don't need duplicate <link> elements
  const existing = document.querySelector<HTMLLinkElement>(
    `link[data-wall-font="${spec.id}"]`,
  );
  if (existing) return;

  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.dataset.wallFont = spec.id;
  link.href = `https://fonts.googleapis.com/css2?family=${spec.googleFontsSpec}&display=swap`;
  document.head.appendChild(link);
}

async function waitForFontFace(spec: WallTextFontSpec): Promise<boolean> {
  if (typeof document === "undefined" || !("fonts" in document) || !document.fonts) {
    return false;
  }
  const sampleText = spec.scripts.includes("ar") ? "أهلاً وسهلاً Hello 123" : "Hello World 123";
  const fontDescriptor = `${spec.defaultWeight} 32px "${spec.familyName}"`;

  try {
    const loadPromise = document.fonts
      .load(fontDescriptor, sampleText)
      .then((faces) => faces.length > 0);
    const timeoutPromise = new Promise<boolean>((resolve) => {
      globalThis.setTimeout(() => resolve(false), FONT_LOAD_TIMEOUT_MS);
    });
    const ok = await Promise.race([loadPromise, timeoutPromise]);
    if (ok) {
      loadedFonts.add(spec.id);
    }
    return ok;
  } catch {
    return false;
  }
}

/**
 * Ensures the requested font is fetched and ready for Canvas 2D rendering.
 * Safe to call repeatedly; deduplicated and never rejects.
 */
export function ensureWallTextFontLoaded(fontId: string | undefined): Promise<boolean> {
  const spec = getWallTextFont(fontId);
  if (loadedFonts.has(spec.id)) {
    return Promise.resolve(true);
  }
  const existing = inFlightLoads.get(spec.id);
  if (existing) return existing;

  injectFontStylesheet(spec);
  const promise = waitForFontFace(spec).finally(() => {
    inFlightLoads.delete(spec.id);
  });
  inFlightLoads.set(spec.id, promise);
  return promise;
}

export async function ensureWallTextFontsLoaded(
  fontIds: readonly (string | undefined)[],
): Promise<boolean> {
  const unique = new Set<WallTextFontId>();
  for (const id of fontIds) {
    unique.add(getWallTextFont(id).id);
  }
  const results = await Promise.all([...unique].map((id) => ensureWallTextFontLoaded(id)));
  return results.some(Boolean);
}

/**
 * Test-only reset helper so unit tests can verify lazy injection and fallback behavior cleanly.
 */
export function __resetFontLoaderForTests(): void {
  loadedFonts.clear();
  inFlightLoads.clear();
  injectedStylesheets.clear();
}

export function listAllWallTextFonts(): readonly WallTextFontSpec[] {
  return WALL_TEXT_FONTS;
}
