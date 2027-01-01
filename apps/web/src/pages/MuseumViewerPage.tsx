import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { resolveAvatarAppearance, type Museum } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import { useAuthStore } from "../auth/authStore.js";
import { loadGuestVisitAvatar, saveGuestVisitAvatar } from "../avatar/guestAvatarStorage.js";
import { AppErrorBoundary } from "../components/AppErrorBoundary.js";
import { getThemePackById } from "../creator/themeCatalog.js";
import { ensureOriginPreconnect, getApiBaseUrl, getRealtimeEndpoints } from "../lib/endpoints.js";
import { lazyWithRetry } from "../lib/lazyWithRetry.js";
import {
  createRemoteMuseumMediaResolver,
  deleteOwnerGuestbookEntry,
  fetchUserGuestbookEntries,
  getMuseumForUser,
  requestUserRealtimeTicket,
  requestUserVoiceTicket,
  submitUserGuestbookEntry,
  updateOwnerAllowGuestbook,
} from "../lib/museumApiClient.js";
import { MuseumLoadingScreen } from "../mobile/MuseumLoadingScreen.js";
import { useAppStore } from "../store.js";
import { resolveHostSpawn } from "../walk/generatedLayoutMeshData.js";
import { LOADING_SLOW_THRESHOLD_MS } from "../walk/loadingTelemetry.js";
import { NotFoundPage } from "./ErrorPages.js";

const WalkDemo = lazyWithRetry(() =>
  import("../walk/WalkDemo.js").then((m) => ({ default: m.WalkDemo })),
);

function resolveSpawnForRole(
  museum: Museum,
  role: "owner" | "viewer",
): { x: number; z: number; yawRad: number } {
  if (role === "viewer") {
    const guest = museum.layout.spawnPoints.find((s) => s.role === "guest");
    if (guest) {
      const rad = (guest.rotationY * Math.PI) / 180 - Math.PI;
      return { x: guest.position[0], z: guest.position[2], yawRad: rad };
    }
  }
  const host = resolveHostSpawn(museum.layout);
  return { x: host.x, z: host.z, yawRad: host.yawRad };
}

/**
 * Authenticated Museum Viewer (`/museums/:id`) for Owners and Invited Viewers.
 * - Unauthorized or unknown museumId renders the 404 screen (never 403).
 * - Launches the existing 3D WalkDemo unchanged except for Section 9 top-left back & owner Share controls.
 */
export function MuseumViewerPage({ museumId }: { museumId: string }) {
  const locale = useAppStore((s) => s.locale);
  const enterAccountMuseum = useAppStore((s) => s.enterAccountMuseum);
  const walkSession = useAppStore((s) => s.walkSession);
  const pendingMuseumTitle = useAppStore((s) => s.pendingMuseumTitle);
  const user = useAuthStore((s) => s.user);

  const [status, setStatus] = useState<"loading" | "ready" | "not-found" | "error">("loading");
  const [isSlow, setIsSlow] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  // Keep locale and user name in refs so language toggles or profile refreshes NEVER reload the
  // museum or reset the walking player back to spawn!
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const userNameRef = useRef(user?.name);
  userNameRef.current = user?.name;

  useEffect(() => {
    if (status !== "loading") {
      setIsSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setIsSlow(true), LOADING_SLOW_THRESHOLD_MS);
    return () => window.clearTimeout(timer);
  }, [status]);

  const loadMuseum = useCallback(async () => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    const apiBase = getApiBaseUrl();
    if (!apiBase) {
      setStatus("error");
      return;
    }

    setStatus("loading");
    ensureOriginPreconnect(apiBase);
    ensureOriginPreconnect(getRealtimeEndpoints()?.healthUrl);

    try {
      const res = await getMuseumForUser(apiBase, museumId, ac.signal);
      if (ac.signal.aborted) return;

      if (!res.ok) {
        if (res.code === "NOT_FOUND") {
          setStatus("not-found");
        } else if (res.code !== "UNAUTHORIZED") {
          setStatus("error");
        }
        return;
      }

      const { museum, role, mediaUrls } = res;
      const theme = getThemePackById(museum.theme.themeId);
      const spawn = resolveSpawnForRole(museum, role);

      const voiceMediaByNoteId: Record<string, string> = {};
      for (const note of museum.audioNotes ?? []) {
        voiceMediaByNoteId[note.id] = note.mediaId;
      }

      const mediaResolver = createRemoteMuseumMediaResolver({
        initialMediaUrls: mediaUrls,
        voiceMediaByNoteId,
        refreshMediaUrls: async () => {
          const refreshed = await getMuseumForUser(apiBase, museumId);
          return refreshed.ok ? refreshed.mediaUrls : null;
        },
      });

      const defaultBase = role === "owner" ? "male" : "female";
      const resolvedAvatar = loadGuestVisitAvatar(
        `${museum.id}:${role}`,
        resolveAvatarAppearance(
          role === "owner"
            ? (museum.characters?.host ?? { base: "male" })
            : (museum.characters?.guest ?? { base: "female" }),
          defaultBase,
        ),
      );
      const activeLocale = localeRef.current;
      const displayName =
        userNameRef.current?.trim().slice(0, 24) ||
        resolvedAvatar.displayName ||
        (role === "owner" ? t(activeLocale, "guest.characterHim") : t(activeLocale, "guest.characterHer"));

      const titleText =
        res.title ||
        (activeLocale === "ar"
          ? museum.meta.title.ar ?? museum.meta.title.en
          : museum.meta.title.en ?? museum.meta.title.ar) ||
        t(activeLocale, "app.name");

      const rtEndpoints = getRealtimeEndpoints();
      const multiplayer = rtEndpoints
        ? {
            museumId: museum.id,
            realtimeWsBaseUrl: rtEndpoints.wsUrl.replace(/\/ws$/, ""),
            selfRole: role === "owner" ? ("host" as const) : ("guest" as const),
            displayName,
            characterBase: resolvedAvatar.base,
            avatar: resolvedAvatar,
            fetchTicket: (prefs?: { characterBase?: "female" | "male"; displayName?: string }) =>
              requestUserRealtimeTicket(apiBase, museum.id, prefs),
            fetchVoiceTicket: (name?: string) =>
              requestUserVoiceTicket(apiBase, museum.id, name),
          }
        : undefined;

      const guestbookActions =
        role === "owner"
          ? {
              viewerRole: "host" as const,
              submitEntry: (slotId: string, text: string, color?: string) =>
                submitUserGuestbookEntry(apiBase, museum.id, slotId, text, color),
              deleteEntry: (entryId: string) =>
                deleteOwnerGuestbookEntry(apiBase, museum.id, entryId),
              refreshEntries: () => fetchUserGuestbookEntries(apiBase, museum.id),
              toggleAllowGuestbook: (allow: boolean) =>
                updateOwnerAllowGuestbook(apiBase, museum.id, allow),
            }
          : {
              viewerRole: "guest" as const,
              submitEntry: (slotId: string, text: string, color?: string) =>
                submitUserGuestbookEntry(apiBase, museum.id, slotId, text, color),
              refreshEntries: () => fetchUserGuestbookEntries(apiBase, museum.id),
            };

      enterAccountMuseum(museum.layout, spawn, {
        museumId: museum.id,
        role,
        ...(res.music ? { music: res.music } : {}),
        artworks: museum.artworks,
        themeId: museum.theme.themeId,
        themeFrames: theme.frames,
        spotlightColor: theme.lighting.artworkSpot.color,
        mediaResolver,
        initialCharacter: resolvedAvatar.base,
        initialAvatar: resolvedAvatar,
        onSaveLocalAvatar: (next) => {
          saveGuestVisitAvatar(`${museum.id}:${role}`, next);
        },
        museumTitle: titleText,
        wallTexts: museum.wallTexts,
        guestbookEntries: museum.guestbookEntries ?? [],
        allowGuestbook: museum.settings?.allowGuestbook === true,
        guestbookActions,
        ...(multiplayer ? { multiplayer } : {}),
      });
      setStatus("ready");
    } catch {
      if (!ac.signal.aborted) {
        setStatus("error");
      }
    }
  }, [enterAccountMuseum, museumId]);

  useEffect(() => {
    void loadMuseum();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadMuseum]);

  if (status === "not-found") {
    return <NotFoundPage />;
  }

  const displayTitle =
    (walkSession?.museumId === museumId ? walkSession.museumTitle : null) ||
    pendingMuseumTitle ||
    t(locale, "app.name");

  if (status === "error") {
    return (
      <MuseumLoadingScreen
        locale={locale}
        title={displayTitle}
        stage="opening"
        percent={0}
        failed
        onRetry={() => void loadMuseum()}
      />
    );
  }

  if (status === "loading" || !walkSession || walkSession.museumId !== museumId) {
    return (
      <MuseumLoadingScreen
        locale={locale}
        title={displayTitle}
        stage="opening"
        percent={0}
        isSlow={isSlow}
      />
    );
  }

  return (
    <AppErrorBoundary resetKey={museumId}>
      <Suspense
        fallback={
          <MuseumLoadingScreen
            locale={locale}
            title={displayTitle}
            stage="opening"
            percent={0}
            isSlow={isSlow}
          />
        }
      >
        <WalkDemo />
      </Suspense>
    </AppErrorBoundary>
  );
}
