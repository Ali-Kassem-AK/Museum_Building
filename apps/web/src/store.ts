import { create } from "zustand";
import type {
  GuestbookEntry,
  Locale,
  MuseumArtwork,
  MuseumLayout,
  MuseumMusicLibrary,
  MuseumMusicSettings,
  MuseumWallText,
  ResolvedAvatarAppearance,
} from "@our-museum/shared";
import { applyLocaleToDocument, ensureLocaleLoaded, isLocaleLoaded } from "@our-museum/ui";
import type { ThemeFrameEntry } from "./artwork/frameStyles.js";
import type { CreatorDraft, CreatorDraftSongRecord } from "./creator/creatorDraft.js";
import type { ArtworkMediaResolver } from "./creator/localMediaResolver.js";
import type {
  GuestbookDeleteResult,
  GuestbookListResult,
  GuestbookSubmitResult,
} from "./lib/museumApiClient.js";
import type { MultiplayerSessionConfig } from "./multiplayer/realtimeClient.js";
import { isDebugModeEnabled, parseHashRoute } from "./lib/viewport.js";
import { parseAppRoute, type AppRoute } from "./router.js";

export interface WalkGuestbookActions {
  viewerRole: "host" | "guest" | "preview";
  submitEntry?: (slotId: string, text: string, color?: string) => Promise<GuestbookSubmitResult>;
  deleteEntry?: (entryId: string) => Promise<GuestbookDeleteResult>;
  refreshEntries?: () => Promise<GuestbookListResult>;
  toggleAllowGuestbook?: (
    allow: boolean,
  ) => Promise<{ ok: true; allowGuestbook: boolean } | { ok: false; code: string }>;
}

export type ViewMode =
  | "home"
  | "sign-in"
  | "museums"
  | "shared"
  | "settings"
  | "privacy"
  | "create"
  | "museum-edit"
  | "museum-view"
  | "invite"
  | "visit"
  | "walk"
  | "spike-a"
  | "layout-debug"
  | "ui-gallery"
  | "not-found";

export type ViewerAccessRole = "owner" | "viewer" | "share_link" | "preview";

export interface GeneratedWalkSession {
  layout: MuseumLayout;
  spawn: {
    x: number;
    z: number;
    yawRad: number;
  };
  /** Server museum ID when viewing an owned or shared museum (enables owner Share button). */
  museumId?: string;
  /** Access role determining Section 9 viewer controls (Back target + Share button visibility). */
  viewerAccessRole?: ViewerAccessRole;
  artworks?: MuseumArtwork[];
  themeId?: string;
  themeFrames?: readonly ThemeFrameEntry[];
  spotlightColor?: string;
  mediaResolver?: ArtworkMediaResolver;
  initialCharacter?: "female" | "male";
  initialAvatar?: ResolvedAvatarAppearance;
  onSaveLocalAvatar?: (next: ResolvedAvatarAppearance) => void;
  museumTitle?: string;
  multiplayer?: MultiplayerSessionConfig;
  wallTexts?: MuseumWallText[];
  guestbookEntries?: GuestbookEntry[];
  allowGuestbook?: boolean;
  guestbookActions?: WalkGuestbookActions;
  /** Shared Music library loaded with the museum (authenticated or share link). */
  music?: MuseumMusicLibrary;
  /** Share-link token used to refresh music metadata and renew the 1-hour media cookie. */
  shareToken?: string;
  /** Unsaved draft songs + settings for Creator 3D Preview. */
  draftMusic?: {
    songs: readonly CreatorDraftSongRecord[];
    settings: MuseumMusicSettings;
  };
}

export function resolveViewFromHash(
  hash: string,
  isDev = Boolean(import.meta.env.DEV),
  search = typeof window !== "undefined" ? window.location.search : "",
): ViewMode {
  const h = parseHashRoute(hash);
  const debugEnabled = isDebugModeEnabled(search, hash);
  if (h === "create" || h === "walk") return h;
  if (h.startsWith("visit/")) return "visit";
  if (import.meta.env.DEV && isDev && (h === "spike-a" || h === "ui-gallery") && (debugEnabled || isDev)) {
    return h;
  }
  if (import.meta.env.DEV && isDev && h === "layout-debug") return "layout-debug";
  return "home";
}

function readInitialRoute(): AppRoute {
  if (typeof window === "undefined") return { kind: "home" };
  return parseAppRoute(window.location.pathname, window.location.search, window.location.hash);
}

function readStoredLocale(): Locale {
  if (typeof window === "undefined") return "en";
  try {
    const saved = window.localStorage.getItem("our-museum:locale");
    if (saved === "ar" || saved === "en") return saved;
  } catch {
    // Ignore storage errors
  }
  return "en";
}

function persistLocale(locale: Locale): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem("our-museum:locale", locale);
  } catch {
    // Ignore
  }
}

interface AppState {
  locale: Locale;
  localeLoadedVersion: number;
  welcomeOpen: boolean;
  pendingMuseumTitle: string | null;
  route: AppRoute;
  view: ViewMode;
  visitToken: string | null;
  walkSession: GeneratedWalkSession | null;
  walkReturnPath: string;
  creatorDraftFallback: CreatorDraft | null;
  navigationGuard: (() => boolean) | null;
  setNavigationGuard: (guard: (() => boolean) | null) => void;
  setWelcomeOpen: (open: boolean) => void;
  setPendingMuseumTitle: (title: string | null) => void;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  navigate: (path: string, options?: { replace?: boolean; preserveWalkSession?: boolean; force?: boolean }) => void;
  syncFromLocation: () => void;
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
      museumId?: string;
      returnPath?: string;
      artworks?: MuseumArtwork[];
      themeId?: string;
      themeFrames?: readonly ThemeFrameEntry[];
      spotlightColor?: string;
      mediaResolver?: ArtworkMediaResolver;
      draftFallback?: CreatorDraft;
      initialCharacter?: "female" | "male";
      initialAvatar?: ResolvedAvatarAppearance;
      onSaveLocalAvatar?: (next: ResolvedAvatarAppearance) => void;
      museumTitle?: string;
      multiplayer?: MultiplayerSessionConfig;
      wallTexts?: MuseumWallText[];
      guestbookEntries?: GuestbookEntry[];
      allowGuestbook?: boolean;
      guestbookActions?: WalkGuestbookActions;
      music?: MuseumMusicLibrary;
      draftMusic?: {
        songs: readonly CreatorDraftSongRecord[];
        settings: MuseumMusicSettings;
      };
    },
  ) => void;
  enterGuestMuseum: (
    layout: MuseumLayout,
    spawn: { x: number; z: number; yawRad: number },
    options?: {
      museumId?: string;
      shareToken?: string;
      music?: MuseumMusicLibrary;
      artworks?: MuseumArtwork[];
      themeId?: string;
      themeFrames?: readonly ThemeFrameEntry[];
      spotlightColor?: string;
      mediaResolver?: ArtworkMediaResolver;
      initialCharacter?: "female" | "male";
      initialAvatar?: ResolvedAvatarAppearance;
      onSaveLocalAvatar?: (next: ResolvedAvatarAppearance) => void;
      museumTitle?: string;
      multiplayer?: MultiplayerSessionConfig;
      wallTexts?: MuseumWallText[];
      guestbookEntries?: GuestbookEntry[];
      allowGuestbook?: boolean;
      guestbookActions?: WalkGuestbookActions;
    },
  ) => void;
  enterAccountMuseum: (
    layout: MuseumLayout,
    spawn: { x: number; z: number; yawRad: number },
    options: {
      museumId: string;
      role: "owner" | "viewer";
      music?: MuseumMusicLibrary;
      artworks?: MuseumArtwork[];
      themeId?: string;
      themeFrames?: readonly ThemeFrameEntry[];
      spotlightColor?: string;
      mediaResolver?: ArtworkMediaResolver;
      initialCharacter?: "female" | "male";
      initialAvatar?: ResolvedAvatarAppearance;
      onSaveLocalAvatar?: (next: ResolvedAvatarAppearance) => void;
      museumTitle?: string;
      multiplayer?: MultiplayerSessionConfig;
      wallTexts?: MuseumWallText[];
      guestbookEntries?: GuestbookEntry[];
      allowGuestbook?: boolean;
      guestbookActions?: WalkGuestbookActions;
    },
  ) => void;
  exitWalk: () => void;
}

const initialRoute = readInitialRoute();

export const useAppStore = create<AppState>((set, get) => ({
  locale: readStoredLocale(),
  localeLoadedVersion: 0,
  welcomeOpen: false,
  pendingMuseumTitle: null,
  route: initialRoute,
  view: initialRoute.kind,
  visitToken: initialRoute.kind === "visit" ? initialRoute.token : null,
  walkSession: null,
  walkReturnPath: "/",
  creatorDraftFallback: null,
  navigationGuard: null,

  setNavigationGuard: (guard) => set({ navigationGuard: guard }),
  setWelcomeOpen: (open) => set({ welcomeOpen: open }),
  setPendingMuseumTitle: (title) => set({ pendingMuseumTitle: title }),

  consumeCreatorDraftFallback: () => {
    const fallback = get().creatorDraftFallback;
    if (fallback !== null) {
      set({ creatorDraftFallback: null });
    }
    return fallback;
  },

  setLocale: (locale) => {
    persistLocale(locale);
    applyLocaleToDocument(locale);
    const inWelcome = get().welcomeOpen;
    if (inWelcome || isLocaleLoaded(locale)) {
      set({ locale });
    }
    const load = () => {
      void ensureLocaleLoaded(locale).then(() => {
        applyLocaleToDocument(locale);
        set((s) => ({ locale, localeLoadedVersion: s.localeLoadedVersion + 1 }));
      });
    };
    if (inWelcome && typeof window !== "undefined") {
      window.setTimeout(load, 0);
    } else {
      load();
    }
  },

  toggleLocale: () => {
    const next: Locale = get().locale === "en" ? "ar" : "en";
    persistLocale(next);
    applyLocaleToDocument(next);
    const inWelcome = get().welcomeOpen;
    if (inWelcome || isLocaleLoaded(next)) {
      set({ locale: next });
    }
    const load = () => {
      void ensureLocaleLoaded(next).then(() => {
        applyLocaleToDocument(next);
        set((s) => ({ locale: next, localeLoadedVersion: s.localeLoadedVersion + 1 }));
      });
    };
    if (inWelcome && typeof window !== "undefined") {
      window.setTimeout(load, 0);
    } else {
      load();
    }
  },

  navigate: (path, options) => {
    const guard = get().navigationGuard;
    if (!options?.force && guard && !guard()) {
      return;
    }
    if (typeof window !== "undefined") {
      const target = path.startsWith("/") || path.startsWith("#") ? path : `/${path}`;
      if (options?.replace) {
        window.history.replaceState(null, "", target);
      } else {
        window.history.pushState(null, "", target);
      }
      const parsed = parseAppRoute(
        window.location.pathname,
        window.location.search,
        window.location.hash,
      );
      set({
        route: parsed,
        view: parsed.kind,
        visitToken: parsed.kind === "visit" ? parsed.token : null,
        walkSession: options?.preserveWalkSession ? get().walkSession : null,
        creatorDraftFallback: parsed.kind === "create" || parsed.kind === "museum-edit"
          ? get().creatorDraftFallback
          : null,
      });
      return;
    }
    const url = new URL(path.startsWith("/") ? path : `/${path}`, "http://localhost");
    const parsed = parseAppRoute(url.pathname, url.search, url.hash);
    set({
      route: parsed,
      view: parsed.kind,
      visitToken: parsed.kind === "visit" ? parsed.token : null,
      walkSession: options?.preserveWalkSession ? get().walkSession : null,
    });
  },

  syncFromLocation: () => {
    if (typeof window === "undefined") return;
    const parsed = parseAppRoute(
      window.location.pathname,
      window.location.search,
      window.location.hash,
    );
    const currentWalk = get().walkSession;
    const keepWalk =
      currentWalk !== null &&
      (parsed.kind === "walk" ||
        (parsed.kind === "museum-view" && currentWalk.museumId === parsed.museumId));
    set({
      route: parsed,
      view: parsed.kind,
      visitToken: parsed.kind === "visit" ? parsed.token : null,
      walkSession: keepWalk ? currentWalk : null,
      creatorDraftFallback:
        parsed.kind === "create" || parsed.kind === "museum-edit"
          ? get().creatorDraftFallback
          : null,
    });
  },

  setView: (view) => {
    const pathMap: Partial<Record<ViewMode, string>> = {
      home: "/",
      "sign-in": "/sign-in",
      museums: "/museums",
      shared: "/shared",
      settings: "/settings",
      privacy: "/privacy",
      create: "/create",
      walk: "/#walk",
      ...(import.meta.env.DEV
        ? {
            "spike-a": "/#spike-a",
            "ui-gallery": "/#ui-gallery",
            "layout-debug": "/#layout-debug",
          }
        : {}),
    };
    const path = pathMap[view] ?? "/";
    get().navigate(path);
  },

  syncViewFromHash: (hash) => {
    const parsed = parseAppRoute("/", "", hash);
    const currentWalk = get().walkSession;
    const keepWalk =
      currentWalk !== null &&
      (parsed.kind === "walk" ||
        (parsed.kind === "museum-view" && currentWalk.museumId === parsed.museumId));
    set({
      route: parsed,
      view: parsed.kind,
      visitToken: parsed.kind === "visit" ? parsed.token : null,
      walkSession: keepWalk ? currentWalk : null,
    });
  },

  enterGeneratedWalk: (layout, spawn, options) => {
    if (!import.meta.env.DEV) return;
    set({
      walkSession: {
        layout,
        spawn,
        viewerAccessRole: "preview",
        ...(options?.artworks ? { artworks: options.artworks } : {}),
        ...(options?.themeId ? { themeId: options.themeId } : {}),
      },
      walkReturnPath: "/#layout-debug",
    });
    get().navigate("/#walk", { preserveWalkSession: true });
  },

  enterCreatorPreview: (layout, spawn, options) => {
    const returnPath = options?.returnPath ?? "/create";
    set({
      walkSession: {
        layout,
        spawn,
        viewerAccessRole: options?.museumId ? "owner" : "preview",
        ...(options?.museumId ? { museumId: options.museumId } : {}),
        ...(options?.artworks ? { artworks: options.artworks } : {}),
        ...(options?.themeId ? { themeId: options.themeId } : {}),
        ...(options?.themeFrames ? { themeFrames: options.themeFrames } : {}),
        ...(options?.spotlightColor ? { spotlightColor: options.spotlightColor } : {}),
        ...(options?.mediaResolver ? { mediaResolver: options.mediaResolver } : {}),
        ...(options?.initialCharacter ? { initialCharacter: options.initialCharacter } : {}),
        ...(options?.initialAvatar ? { initialAvatar: options.initialAvatar } : {}),
        ...(options?.onSaveLocalAvatar ? { onSaveLocalAvatar: options.onSaveLocalAvatar } : {}),
        ...(options?.museumTitle ? { museumTitle: options.museumTitle } : {}),
        ...(options?.multiplayer ? { multiplayer: options.multiplayer } : {}),
        ...(options?.wallTexts ? { wallTexts: options.wallTexts } : {}),
        ...(options?.guestbookEntries ? { guestbookEntries: options.guestbookEntries } : {}),
        ...(options?.allowGuestbook !== undefined ? { allowGuestbook: options.allowGuestbook } : {}),
        ...(options?.guestbookActions ? { guestbookActions: options.guestbookActions } : {}),
        ...(options?.music ? { music: options.music } : {}),
        ...(options?.draftMusic ? { draftMusic: options.draftMusic } : {}),
      },
      walkReturnPath: returnPath,
      creatorDraftFallback: options?.draftFallback ?? null,
    });
    get().navigate("/#walk", { preserveWalkSession: true });
  },

  enterGuestMuseum: (layout, spawn, options) => {
    set({
      walkSession: {
        layout,
        spawn,
        viewerAccessRole: "share_link",
        ...(options?.museumId ? { museumId: options.museumId } : {}),
        ...(options?.shareToken ? { shareToken: options.shareToken } : {}),
        ...(options?.music ? { music: options.music } : {}),
        ...(options?.artworks ? { artworks: options.artworks } : {}),
        ...(options?.themeId ? { themeId: options.themeId } : {}),
        ...(options?.themeFrames ? { themeFrames: options.themeFrames } : {}),
        ...(options?.spotlightColor ? { spotlightColor: options.spotlightColor } : {}),
        ...(options?.mediaResolver ? { mediaResolver: options.mediaResolver } : {}),
        ...(options?.initialCharacter ? { initialCharacter: options.initialCharacter } : {}),
        ...(options?.initialAvatar ? { initialAvatar: options.initialAvatar } : {}),
        ...(options?.onSaveLocalAvatar ? { onSaveLocalAvatar: options.onSaveLocalAvatar } : {}),
        ...(options?.museumTitle ? { museumTitle: options.museumTitle } : {}),
        ...(options?.multiplayer ? { multiplayer: options.multiplayer } : {}),
        ...(options?.wallTexts ? { wallTexts: options.wallTexts } : {}),
        ...(options?.guestbookEntries ? { guestbookEntries: options.guestbookEntries } : {}),
        ...(options?.allowGuestbook !== undefined ? { allowGuestbook: options.allowGuestbook } : {}),
        ...(options?.guestbookActions ? { guestbookActions: options.guestbookActions } : {}),
      },
      // Ruling #3: Share-link visitors' Exit button goes to /
      walkReturnPath: "/",
      creatorDraftFallback: null,
    });
    get().navigate("/#walk", { preserveWalkSession: true });
  },

  enterAccountMuseum: (layout, spawn, options) => {
    const returnPath = options.role === "owner" ? "/museums" : "/shared";
    set({
      walkSession: {
        layout,
        spawn,
        museumId: options.museumId,
        viewerAccessRole: options.role,
        ...(options.music ? { music: options.music } : {}),
        ...(options.artworks ? { artworks: options.artworks } : {}),
        ...(options.themeId ? { themeId: options.themeId } : {}),
        ...(options.themeFrames ? { themeFrames: options.themeFrames } : {}),
        ...(options.spotlightColor ? { spotlightColor: options.spotlightColor } : {}),
        ...(options.mediaResolver ? { mediaResolver: options.mediaResolver } : {}),
        ...(options.initialCharacter ? { initialCharacter: options.initialCharacter } : {}),
        ...(options.initialAvatar ? { initialAvatar: options.initialAvatar } : {}),
        ...(options.onSaveLocalAvatar ? { onSaveLocalAvatar: options.onSaveLocalAvatar } : {}),
        ...(options.museumTitle ? { museumTitle: options.museumTitle } : {}),
        ...(options.multiplayer ? { multiplayer: options.multiplayer } : {}),
        ...(options.wallTexts ? { wallTexts: options.wallTexts } : {}),
        ...(options.guestbookEntries ? { guestbookEntries: options.guestbookEntries } : {}),
        ...(options.allowGuestbook !== undefined ? { allowGuestbook: options.allowGuestbook } : {}),
        ...(options.guestbookActions ? { guestbookActions: options.guestbookActions } : {}),
      },
      walkReturnPath: returnPath,
      creatorDraftFallback: null,
    });
  },

  exitWalk: () => {
    const target = get().walkReturnPath || "/";
    set({
      walkSession: null,
      walkReturnPath: "/",
    });
    get().navigate(target);
  },
}));
