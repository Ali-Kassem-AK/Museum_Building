import { create } from "zustand";
import type { Locale } from "@our-museum/shared";
import { applyLocaleToDocument } from "@our-museum/ui";
import { parseHashRoute } from "./lib/viewport.js";

export type ViewMode = "home" | "walk" | "spike-a" | "spike-b" | "layout-debug";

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

interface AppState {
  locale: Locale;
  view: ViewMode;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  setView: (view: ViewMode) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  locale: "en",
  view: readInitialView(),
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
    if (typeof window !== "undefined") {
      const currentHash = window.location.hash;
      const qIdx = currentHash.indexOf("?");
      const hashQuery = qIdx >= 0 ? currentHash.slice(qIdx) : "";
      window.location.hash = view === "home" ? "" : `${view}${hashQuery}`;
    }
    set({ view });
  },
}));
