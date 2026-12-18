import { create } from "zustand";
import type { Locale, MuseumArtwork, MuseumLayout } from "@our-museum/shared";
import { applyLocaleToDocument } from "@our-museum/ui";
import type { ThemeFrameEntry } from "./artwork/frameStyles.js";
import type { CreatorDraft } from "./creator/creatorDraft.js";
import type { ArtworkMediaResolver } from "./creator/localMediaResolver.js";
import { parseHashRoute } from "./lib/viewport.js";

export type ViewMode = "home" | "create" | "walk" | "spike-a" | "spike-b" | "layout-debug";

export interface GeneratedWalkSession {
  layout: MuseumLayout;
  spawn: {
    x: number;
    z: number;
    yawRad: number;
  };
  /** Optional Phase 3/4 artworks bound to layout.slots (in-memory only, never in URL/storage). */
  artworks?: MuseumArtwork[];
  /** Optional active theme id for frame defaults & spotlight styling. */
  themeId?: string;
  /** Optional ThemePack frame definitions for frame style default resolution. */
  themeFrames?: readonly ThemeFrameEntry[];
  /** Optional ThemePack artwork spotlight color. */
  spotlightColor?: string;
  /** Optional Phase 4/5 local or remote media resolver for real uploaded artworks. */
  mediaResolver?: ArtworkMediaResolver;
}

/**
 * Resolves a hash route segment into a ViewMode.
 * #layout-debug is strictly dev-only (dead-code eliminated in production builds).
 */
export function resolveViewFromHash(hash: string, isDev = Boolean(import.meta.env.DEV)): ViewMode {
  const h = parseHashRoute(hash);
  if (h === "create" || h === "walk" || h === "spike-a" || h === "spike-b") return h;
  if (import.meta.env.DEV && isDev && h === "layout-debug") return "layout-debug";
  return "home";
}

function readInitialView(): ViewMode {
  if (typeof window === "undefined") return "home";
  return resolveViewFromHash(window.location.hash);
}

function syncWindowHash(view: ViewMode): void {
  if (typeof window === "undefined") return;
  const currentHash = window.location.hash;
  const qIdx = currentHash.indexOf("?");
  const hashQuery = qIdx >= 0 ? currentHash.slice(qIdx) : "";
  window.location.hash = view === "home" ? "" : `${view}${hashQuery}`;
}

interface AppState {
  locale: Locale;
  view: ViewMode;
  /** In-memory only generated layout handoff from Creator Wizard or dev-only #layout-debug (never stored in URL or Web Storage). */
  walkSession: GeneratedWalkSession | null;
  walkReturnView: "home" | "create" | "layout-debug";
  /** Optional in-memory backup of the active creator draft when entering 3D preview after a storage save failure. */
  creatorDraftFallback: CreatorDraft | null;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  setView: (view: ViewMode) => void;
  syncViewFromHash: (hash: string) => void;
  consumeCreatorDraftFallback: () => CreatorDraft | null;
  enterGeneratedWalk: (
    layout: MuseumLayout,
    spawn: { x: number; z: number; yawRad: number },
    options?: { artworks?: MuseumArtwork[]; themeId?: string },
  ) => void;
  enterCreatorPreview: (
    layout: MuseumLayout,
    spawn: { x: number; z: number; yawRad: number },
    options?: {
      artworks?: MuseumArtwork[];
      themeId?: string;
      themeFrames?: readonly ThemeFrameEntry[];
      spotlightColor?: string;
      mediaResolver?: ArtworkMediaResolver;
      draftFallback?: CreatorDraft;
    },
  ) => void;
  exitWalk: () => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  locale: "en",
  view: readInitialView(),
  walkSession: null,
  walkReturnView: "home",
  creatorDraftFallback: null,
  consumeCreatorDraftFallback: () => {
    const fallback = get().creatorDraftFallback;
    if (fallback !== null) {
      set({ creatorDraftFallback: null });
    }
    return fallback;
  },
  setLocale: (locale) => {
    applyLocaleToDocument(locale);
    set({ locale });
  },
  toggleLocale: () => {
    const next: Locale = get().locale === "en" ? "ar" : "en";
    applyLocaleToDocument(next);
    set({ locale: next });
  },
  setView: (view) => {
    syncWindowHash(view);
    // Navigating directly via setView clears any dev-only generated walk session
    // so ordinary #walk always starts cleanly in PHASE1_TEST_ROOM.
    set({ view, walkSession: null, walkReturnView: "home", creatorDraftFallback: null });
  },
  syncViewFromHash: (hash) => {
    const next = resolveViewFromHash(hash);
    if (next === get().view) return;
    set({ view: next, walkSession: null, walkReturnView: "home", creatorDraftFallback: null });
  },
  enterGeneratedWalk: (layout, spawn, options) => {
    if (!import.meta.env.DEV) return;
    syncWindowHash("walk");
    set({
      view: "walk",
      walkSession: {
        layout,
        spawn,
        ...(options?.artworks ? { artworks: options.artworks } : {}),
        ...(options?.themeId ? { themeId: options.themeId } : {}),
      },
      walkReturnView: "layout-debug",
    });
  },
  enterCreatorPreview: (layout, spawn, options) => {
    syncWindowHash("walk");
    set({
      view: "walk",
      walkSession: {
        layout,
        spawn,
        ...(options?.artworks ? { artworks: options.artworks } : {}),
        ...(options?.themeId ? { themeId: options.themeId } : {}),
        ...(options?.themeFrames ? { themeFrames: options.themeFrames } : {}),
        ...(options?.spotlightColor ? { spotlightColor: options.spotlightColor } : {}),
        ...(options?.mediaResolver ? { mediaResolver: options.mediaResolver } : {}),
      },
      walkReturnView: "create",
      creatorDraftFallback: options?.draftFallback ?? null,
    });
  },
  exitWalk: () => {
    const returnView = get().walkReturnView;
    const target: ViewMode =
      returnView === "create"
        ? "create"
        : import.meta.env.DEV && returnView === "layout-debug"
          ? "layout-debug"
          : "home";
    syncWindowHash(target);
    set({
      view: target,
      walkSession: null,
      walkReturnView: "home",
    });
  },
}));
