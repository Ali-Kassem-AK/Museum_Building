import { create } from "zustand";
import type { Locale } from "@our-museum/shared";
import { applyLocaleToDocument } from "@our-museum/ui";

export type ViewMode = "home" | "walk" | "spike-a" | "spike-b";

function readInitialView(): ViewMode {
  if (typeof window === "undefined") return "home";
  const h = window.location.hash.replace(/^#\/?/, "");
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
      window.location.hash = view === "home" ? "" : view;
    }
    set({ view });
  },
}));
