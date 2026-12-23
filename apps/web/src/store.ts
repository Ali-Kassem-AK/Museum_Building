import { create } from "zustand";
import type {
  GuestbookEntry,
  Locale,
  MuseumArtwork,
  MuseumLayout,
  MuseumWallText,
  ResolvedAvatarAppearance,
} from "@our-museum/shared";
import { applyLocaleToDocument, ensureLocaleLoaded } from "@our-museum/ui";
import type { ThemeFrameEntry } from "./artwork/frameStyles.js";
import type { CreatorDraft } from "./creator/creatorDraft.js";
import type { ArtworkMediaResolver } from "./creator/localMediaResolver.js";
import type {
  GuestbookDeleteResult,
  GuestbookListResult,
  GuestbookSubmitResult,
} from "./lib/museumApiClient.js";
import type { MultiplayerSessionConfig } from "./multiplayer/realtimeClient.js";
import { isDebugModeEnabled, parseHashRoute, parseVisitTokenFromHash } from "./lib/viewport.js";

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
  | "create"
  | "visit"
  | "walk"
  | "spike-a"
  | "spike-b"
  | "layout-debug"
  | "ui-gallery";

export interface GeneratedWalkSession {
  layout: MuseumLayout;
  spawn: {
    x: number;
    z: number;
    yawRad: number;
  };
  /** Optional Phase 3/4/5 artworks bound to layout.slots (in-memory only, never in URL/storage). */
  artworks?: MuseumArtwork[];
  /** Optional active theme id for frame defaults & spotlight styling. */
  themeId?: string;
  /** Optional ThemePack frame definitions for frame style default resolution. */
  themeFrames?: readonly ThemeFrameEntry[];
  /** Optional ThemePack artwork spotlight color. */
  spotlightColor?: string;
  /** Optional Phase 4/5 local or remote media resolver for real uploaded artworks. */
  mediaResolver?: ArtworkMediaResolver;
  /** Optional guest-selected starting avatar ("female" | "male"). */
  initialCharacter?: "female" | "male";
  /** Phase 9 — Full stylized avatar appearance for the local player. */
  initialAvatar?: ResolvedAvatarAppearance;
  /** Phase 9 — Callback invoked when the user customizes their character during a walk. */
  onSaveLocalAvatar?: (next: ResolvedAvatarAppearance) => void;
  /** Optional museum display title (used on local Selfie Together keepsakes). */
  museumTitle?: string;
  /** Optional Phase 6 authenticated multiplayer + voice session (when visiting a published museum). */
  multiplayer?: MultiplayerSessionConfig;
  /** Optional Phase 7 wall texts rendered in 3D on text slots. */
  wallTexts?: MuseumWallText[];
  /** Optional Phase 7 initial persistent guestbook entries. */
  guestbookEntries?: GuestbookEntry[];
  /** Optional Phase 7 guestbook write permission setting. */
  allowGuestbook?: boolean;
  /** Optional Phase 7 live persistent guestbook API actions. */
  guestbookActions?: WalkGuestbookActions;
}

/**
 * Resolves a hash route segment into a ViewMode.
 * #layout-debug is strictly dev-only (dead-code eliminated in production builds).
 * #visit/<shareToken> opens the private Phase 5 Guest Flow (token stays strictly in URL fragment).
 */
export function resolveViewFromHash(
  hash: string,
  isDev = Boolean(import.meta.env.DEV),
  search = typeof window !== "undefined" ? window.location.search : "",
): ViewMode {
  const h = parseHashRoute(hash);
  const debugEnabled = isDebugModeEnabled(search, hash);
  if (h === "create" || h === "walk") return h;
  if (h.startsWith("visit/")) return "visit";
  if ((h === "spike-a" || h === "spike-b" || h === "ui-gallery") && (debugEnabled || isDev)) {
    return h;
  }
  if (import.meta.env.DEV && isDev && h === "layout-debug") return "layout-debug";
  return "home";
}

function readInitialView(): ViewMode {
  if (typeof window === "undefined") return "home";
  return resolveViewFromHash(window.location.hash);
}

function readInitialVisitToken(): string | null {
  if (typeof window === "undefined") return null;
  return parseVisitTokenFromHash(window.location.hash);
}

function syncWindowHash(view: ViewMode, visitToken?: string | null): void {
  if (typeof window === "undefined") return;
  const currentHash = window.location.hash;
  const qIdx = currentHash.indexOf("?");
  const hashQuery = qIdx >= 0 ? currentHash.slice(qIdx) : "";
  if (view === "visit" && visitToken) {
    window.location.hash = `visit/${encodeURIComponent(visitToken)}`;
    return;
  }
  window.location.hash = view === "home" ? "" : `${view}${hashQuery}`;
}

interface AppState {
  locale: Locale;
  view: ViewMode;
  /** Active Phase 5 guest share token read strictly from `#visit/<token>` fragment. */
  visitToken: string | null;
  /** In-memory only generated layout handoff from Creator Wizard, Guest Flow, or dev-only #layout-debug. */
  walkSession: GeneratedWalkSession | null;
  walkReturnView: "home" | "create" | "visit" | "layout-debug";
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
  enterGuestMuseum: (
    layout: MuseumLayout,
    spawn: { x: number; z: number; yawRad: number },
    options?: {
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

export const useAppStore = create<AppState>((set, get) => ({
  locale: "en",
  view: readInitialView(),
  visitToken: readInitialVisitToken(),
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
    void ensureLocaleLoaded(locale).then(() => {
      applyLocaleToDocument(locale);
      set({ locale });
    });
  },
  toggleLocale: () => {
    const next: Locale = get().locale === "en" ? "ar" : "en";
    void ensureLocaleLoaded(next).then(() => {
      applyLocaleToDocument(next);
      set({ locale: next });
    });
  },
  setView: (view) => {
    syncWindowHash(view);
    // Navigating directly via setView clears any dev-only generated walk session
    // so ordinary #walk always starts cleanly in PHASE1_TEST_ROOM.
    set({
      view,
      visitToken: view === "visit" ? get().visitToken : null,
      walkSession: null,
      walkReturnView: "home",
      creatorDraftFallback: null,
    });
  },
  syncViewFromHash: (hash) => {
    const next = resolveViewFromHash(hash);
    if (next === get().view) {
      if (next !== "visit") return;
      const nextToken = parseVisitTokenFromHash(hash);
      if (nextToken === get().visitToken) return;
    }
    const nextToken = next === "visit" ? parseVisitTokenFromHash(hash) : null;
    set({
      view: next,
      visitToken: nextToken,
      walkSession: null,
      walkReturnView: "home",
      creatorDraftFallback: null,
    });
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
      walkReturnView: "create",
      creatorDraftFallback: options?.draftFallback ?? null,
    });
  },
  enterGuestMuseum: (layout, spawn, options) => {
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
      walkReturnView: "visit",
      creatorDraftFallback: null,
    });
  },
  exitWalk: () => {
    const returnView = get().walkReturnView;
    const visitToken = get().visitToken;
    const target: ViewMode =
      returnView === "create"
        ? "create"
        : returnView === "visit" && visitToken
          ? "visit"
          : import.meta.env.DEV && returnView === "layout-debug"
            ? "layout-debug"
            : "home";
    syncWindowHash(target, target === "visit" ? visitToken : null);
    set({
      view: target,
      walkSession: null,
      walkReturnView: "home",
    });
  },
}));
