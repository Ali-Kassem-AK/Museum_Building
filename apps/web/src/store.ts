import { create } from "zustand";
import type { Locale, MuseumLayout } from "@our-museum/shared";
import { applyLocaleToDocument } from "@our-museum/ui";
import { parseHashRoute } from "./lib/viewport.js";

export type ViewMode = "home" | "walk" | "spike-a" | "spike-b" | "layout-debug";

export interface GeneratedWalkSession {
  layout: MuseumLayout;
  spawn: {
    x: number;
    z: number;
    yawRad: number;
  };
}

/**
 * Resolves a hash route segment into a ViewMode.
 * #layout-debug is strictly dev-only (dead-code eliminated in production builds).
 */
export function resolveViewFromHash(hash: string, isDev = Boolean(import.meta.env.DEV)): ViewMode {
  const h = parseHashRoute(hash);
  if (h === "walk" || h === "spike-a" || h === "spike-b") return h;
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
  /** In-memory only generated layout handoff from dev-only #layout-debug (never stored in URL or Web Storage). */
  walkSession: GeneratedWalkSession | null;
  walkReturnView: "home" | "layout-debug";
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  setView: (view: ViewMode) => void;
  syncViewFromHash: (hash: string) => void;
  enterGeneratedWalk: (layout: MuseumLayout, spawn: { x: number; z: number; yawRad: number }) => void;
  exitWalk: () => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  locale: "en",
  view: readInitialView(),
  walkSession: null,
  walkReturnView: "home",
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
    set({ view, walkSession: null, walkReturnView: "home" });
  },
  syncViewFromHash: (hash) => {
    const next = resolveViewFromHash(hash);
    if (next === get().view) return;
    set({ view: next, walkSession: null, walkReturnView: "home" });
  },
  enterGeneratedWalk: (layout, spawn) => {
    if (!import.meta.env.DEV) return;
    syncWindowHash("walk");
    set({
      view: "walk",
      walkSession: { layout, spawn },
      walkReturnView: "layout-debug",
    });
  },
  exitWalk: () => {
    const target: ViewMode =
      import.meta.env.DEV && get().walkReturnView === "layout-debug" ? "layout-debug" : "home";
    syncWindowHash(target);
    set({
      view: target,
      walkSession: null,
      walkReturnView: "home",
    });
  },
}));
