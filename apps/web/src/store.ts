import { create } from "zustand";
import type { Locale } from "@our-museum/shared";
import { applyLocaleToDocument } from "@our-museum/ui";
import { parseHashRoute } from "./lib/viewport.js";

export type ViewMode = "home" | "walk" | "spike-a" | "spike-b";

function readInitialView(): ViewMode {
  if (typeof window === "undefined") return "home";
  const h = parseHashRoute(window.location.hash);
  if (h === "walk" || h === "spike-a" || h === "spike-b") return h;
  return "home";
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
