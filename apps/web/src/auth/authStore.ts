import { create } from "zustand";
import { getApiBaseUrl } from "../lib/endpoints.js";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
}

export interface ConnectedProvidersState {
  google: boolean;
  github: boolean;
  canDisconnect: boolean;
}

export interface EnabledAuthProviders {
  google: boolean;
  github: boolean;
}

const PENDING_INVITE_STORAGE_KEY = "our-museum:pending-invite-token";

export function savePendingInviteToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, token);
  } catch {
    // Ignore restricted sessionStorage errors
  }
}

export function readPendingInviteToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
    return raw && raw.trim().length >= 16 ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function clearPendingInviteToken(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Strictly validates that a post-sign-in return address is a same-site relative path
 * (never protocol-relative `//`, never absolute `https://`, never backslash `\\`).
 */
export function sanitizeReturnPath(raw: string | null | undefined, fallback = "/museums"): string {
  if (!raw || typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  if (/[\r\n\0]/.test(trimmed)) return fallback;
  // Never loop back to /sign-in or /api/*
  if (trimmed === "/sign-in" || trimmed.startsWith("/sign-in?") || trimmed.startsWith("/api/")) {
    return fallback;
  }
  return trimmed;
}

interface AuthState {
  initialized: boolean;
  loading: boolean;
  user: SessionUser | null;
  sessionId: string | null;
  csrfToken: string | null;
  isFreshForDelete: boolean;
  freshUntil: string | null;
  sessionExpired: boolean;
  providers: ConnectedProvidersState;
  authProvidersEnabled: EnabledAuthProviders;
  loadError: boolean;
  refreshSession: () => Promise<SessionUser | null>;
  updateLocalUserName: (name: string) => void;
  startSocialSignIn: (
    provider: "google" | "github",
    returnPath?: string,
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  startLinkSocial: (
    provider: "google" | "github",
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  unlinkSocial: (
    provider: "google" | "github",
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  signOut: () => Promise<void>;
  handleUnauthorized: (currentPath?: string) => void;
  clearLocalSession: () => void;
}

let onSessionExpiredRedirect: ((signInUrl: string) => void) | null = null;

export function registerSessionExpiredNavigator(fn: (signInUrl: string) => void): void {
  onSessionExpiredRedirect = fn;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  initialized: false,
  loading: true,
  user: null,
  sessionId: null,
  csrfToken: null,
  isFreshForDelete: false,
  freshUntil: null,
  sessionExpired: false,
  providers: { google: false, github: false, canDisconnect: false },
  authProvidersEnabled: { google: true, github: true },
  loadError: false,

  refreshSession: async () => {
    const apiBase = getApiBaseUrl();
    if (!apiBase) {
      set({ initialized: true, loading: false, user: null, csrfToken: null, loadError: true });
      return null;
    }
    set({ loading: true, loadError: false });
    try {
      const res = await fetch(`${apiBase}/api/session`, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        set({ initialized: true, loading: false, user: null, csrfToken: null, loadError: true });
        return null;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        authenticated?: boolean;
        sessionExpired?: boolean;
        sessionId?: string;
        csrfToken?: string;
        isFreshForDelete?: boolean;
        freshUntil?: string;
        user?: SessionUser;
        providers?: ConnectedProvidersState;
        authProvidersEnabled?: EnabledAuthProviders;
      };
      if (data.authenticated && data.user) {
        set({
          initialized: true,
          loading: false,
          user: data.user,
          sessionId: data.sessionId ?? null,
          csrfToken: data.csrfToken ?? null,
          isFreshForDelete: Boolean(data.isFreshForDelete),
          freshUntil: data.freshUntil ?? null,
          sessionExpired: false,
          providers: data.providers ?? { google: false, github: false, canDisconnect: false },
          authProvidersEnabled: data.authProvidersEnabled ?? { google: true, github: true },
          loadError: false,
        });
        return data.user;
      }
      set({
        initialized: true,
        loading: false,
        user: null,
        sessionId: null,
        csrfToken: null,
        isFreshForDelete: false,
        freshUntil: null,
        sessionExpired: Boolean(data.sessionExpired),
        providers: { google: false, github: false, canDisconnect: false },
        authProvidersEnabled: data.authProvidersEnabled ?? { google: true, github: true },
        loadError: false,
      });
      return null;
    } catch {
      set({ initialized: true, loading: false, user: null, csrfToken: null, loadError: true });
      return null;
    }
  },

  updateLocalUserName: (name) => {
    const current = get().user;
    if (!current) return;
    set({ user: { ...current, name } });
  },

  startSocialSignIn: async (provider, returnPath) => {
    const apiBase = getApiBaseUrl();
    if (!apiBase) return { ok: false, message: "Sign-in didn’t finish. Try again." };
    const safeReturn = sanitizeReturnPath(returnPath, "/museums");
    const errorCallback = `/sign-in?error=1${safeReturn !== "/museums" ? `&next=${encodeURIComponent(safeReturn)}` : ""}`;
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-Requested-With": "our-museum",
      };
      const csrf = get().csrfToken;
      if (csrf) headers["X-CSRF-Token"] = csrf;
      const res = await fetch(`${apiBase}/api/auth/sign-in/social`, {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({
          provider,
          callbackURL: safeReturn,
          errorCallbackURL: errorCallback,
          disableRedirect: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; message?: string };
      if (!res.ok || !data.url) {
        return { ok: false, message: "Sign-in didn’t finish. Try again." };
      }
      window.location.assign(data.url);
      return { ok: true };
    } catch {
      return { ok: false, message: "Sign-in didn’t finish. Try again." };
    }
  },

  startLinkSocial: async (provider) => {
    const apiBase = getApiBaseUrl();
    const csrf = get().csrfToken;
    if (!apiBase || !csrf) return { ok: false, message: "Sign-in didn’t finish. Try again." };
    try {
      const res = await fetch(`${apiBase}/api/auth/link-social`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
          "X-Requested-With": "our-museum",
        },
        body: JSON.stringify({
          provider,
          callbackURL: "/settings",
          errorCallbackURL: "/settings?linkError=1",
          disableRedirect: true,
        }),
      });
      if (res.status === 401) {
        get().handleUnauthorized("/settings");
        return { ok: false, message: "Your session ended. Sign in again." };
      }
      const data = (await res.json().catch(() => ({}))) as { url?: string };
      if (!res.ok || !data.url) {
        return { ok: false, message: "Sign-in didn’t finish. Try again." };
      }
      window.location.assign(data.url);
      return { ok: true };
    } catch {
      return { ok: false, message: "Sign-in didn’t finish. Try again." };
    }
  },

  unlinkSocial: async (provider) => {
    const apiBase = getApiBaseUrl();
    const csrf = get().csrfToken;
    if (!apiBase || !csrf) return { ok: false, message: "Something went wrong" };
    try {
      const res = await fetch(`${apiBase}/api/auth/unlink-account`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
          "X-Requested-With": "our-museum",
        },
        body: JSON.stringify({ providerId: provider }),
      });
      if (res.status === 401) {
        get().handleUnauthorized("/settings");
        return { ok: false, message: "Your session ended. Sign in again." };
      }
      if (!res.ok) {
        return { ok: false, message: "Something went wrong" };
      }
      await get().refreshSession();
      return { ok: true };
    } catch {
      return { ok: false, message: "Something went wrong" };
    }
  },

  signOut: async () => {
    const apiBase = getApiBaseUrl();
    const csrf = get().csrfToken;
    if (apiBase) {
      try {
        await fetch(`${apiBase}/api/auth/sign-out`, {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "X-Requested-With": "our-museum",
            ...(csrf ? { "X-CSRF-Token": csrf } : {}),
          },
          body: JSON.stringify({}),
        });
      } catch {
        // Proceed clearing local session state even if network fails
      }
    }
    set({
      user: null,
      sessionId: null,
      csrfToken: null,
      isFreshForDelete: false,
      freshUntil: null,
      sessionExpired: false,
      providers: { google: false, github: false, canDisconnect: false },
    });
  },

  handleUnauthorized: (currentPath) => {
    const path =
      currentPath ??
      (typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search}`
        : "/museums");
    const safeNext = sanitizeReturnPath(path, "/museums");
    set({
      user: null,
      sessionId: null,
      csrfToken: null,
      isFreshForDelete: false,
      sessionExpired: true,
    });
    const target = `/sign-in?expired=1&next=${encodeURIComponent(safeNext)}`;
    if (onSessionExpiredRedirect) {
      onSessionExpiredRedirect(target);
    } else if (typeof window !== "undefined") {
      window.location.assign(target);
    }
  },

  clearLocalSession: () => {
    set({
      user: null,
      sessionId: null,
      csrfToken: null,
      isFreshForDelete: false,
      freshUntil: null,
      sessionExpired: false,
      providers: { google: false, github: false, canDisconnect: false },
    });
  },
}));
