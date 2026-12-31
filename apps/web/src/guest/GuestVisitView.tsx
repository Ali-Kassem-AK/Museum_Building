import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  resolveAvatarAppearance,
  type Museum,
  type MuseumMusicLibrary,
  type ResolvedAvatarAppearance,
} from "@our-museum/shared";
import {
  Button,
  Card,
  InvitationSeal,
  Placard,
  ProgressBar,
  t,
} from "@our-museum/ui";
import { loadGuestVisitAvatar, saveGuestVisitAvatar } from "../avatar/guestAvatarStorage.js";
import { getThemePackById } from "../creator/themeCatalog.js";
import { ensureOriginPreconnect, getApiBaseUrl, getRealtimeEndpoints } from "../lib/endpoints.js";
import { lazyWithRetry } from "../lib/lazyWithRetry.js";
import {
  createRemoteMuseumMediaResolver,
  fetchShareGuestbookEntries,
  openShareLink,
  requestShareRealtimeTicket,
  requestShareVoiceTicket,
  submitShareGuestbookEntry,
  wakeBackendWithBackoff,
  type SignedMediaMap,
} from "../lib/museumApiClient.js";
import { useAppStore } from "../store.js";
import { resolveHostSpawn } from "../walk/generatedLayoutMeshData.js";
import "./guest.css";

/**
 * View-only Share-Link Guest Entry Flow (`/visit#{token}`) — No passcodes (Ruling #5).
 * 1. Waking
 * 2. Invitation Reveal
 * 3. Character Choice -> enters 3D museum with Exit going to /
 */

const WAKING_SLOW_TIMEOUT_MS = 10_000;

const CharacterCustomizer = lazyWithRetry(() =>
  import("../avatar/CharacterCustomizer.js").then((m) => ({ default: m.CharacterCustomizer })),
);

type GuestStage =
  | { kind: "waking" }
  | {
      kind: "gift";
      museum: Museum;
      mediaUrls: SignedMediaMap;
      music?: MuseumMusicLibrary;
      unwrapped: boolean;
    }
  | {
      kind: "error";
      reason: "invalid" | "expired" | "revoked" | "offline";
    };

function resolveGuestSpawn(museum: Museum): { x: number; z: number; yawRad: number } {
  const guest = museum.layout.spawnPoints.find((s) => s.role === "guest");
  if (guest) {
    const rad = (guest.rotationY * Math.PI) / 180 - Math.PI;
    return { x: guest.position[0], z: guest.position[2], yawRad: rad };
  }
  const host = resolveHostSpawn(museum.layout);
  return { x: host.x, z: host.z, yawRad: host.yawRad };
}

export function GuestVisitView() {
  const locale = useAppStore((s) => s.locale);
  const visitToken = useAppStore((s) => s.visitToken);
  const navigate = useAppStore((s) => s.navigate);
  const enterGuestMuseum = useAppStore((s) => s.enterGuestMuseum);

  const [stage, setStage] = useState<GuestStage>({ kind: "waking" });
  const [wakingSlow, setWakingSlow] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  const loadShareLink = useCallback(async () => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setWakingSlow(false);

    if (!visitToken) {
      setStage({ kind: "error", reason: "invalid" });
      return;
    }
    const apiBase = getApiBaseUrl();
    if (!apiBase) {
      setStage({ kind: "error", reason: "offline" });
      return;
    }

    setStage({ kind: "waking" });
    const awake = await wakeBackendWithBackoff(apiBase, {
      maxAttempts: 4,
      signal: ac.signal,
    });
    if (ac.signal.aborted) return;
    if (!awake) {
      setStage({ kind: "error", reason: "offline" });
      return;
    }

    const opened = await openShareLink(apiBase, visitToken, ac.signal);
    if (ac.signal.aborted) return;
    if (!opened.ok) {
      const reason =
        opened.code === "SHARE_EXPIRED"
          ? "expired"
          : opened.code === "SHARE_REVOKED"
            ? "revoked"
            : opened.code === "OFFLINE"
              ? "offline"
              : "invalid";
      setStage({ kind: "error", reason });
      return;
    }

    setStage({
      kind: "gift",
      museum: opened.museum,
      mediaUrls: opened.mediaUrls,
      ...(opened.music ? { music: opened.music } : {}),
      unwrapped: false,
    });
  }, [visitToken]);

  useEffect(() => {
    ensureOriginPreconnect(getApiBaseUrl());
    ensureOriginPreconnect(getRealtimeEndpoints()?.healthUrl);
    void loadShareLink();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadShareLink]);

  useEffect(() => {
    if (stage.kind !== "waking") {
      setWakingSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setWakingSlow(true), WAKING_SLOW_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [stage.kind]);

  const stageFocusKey =
    stage.kind === "gift" ? `gift-${stage.unwrapped ? "char" : "invite"}` : stage.kind;
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.requestAnimationFrame(() => {
      headingRef.current?.focus({ preventScroll: true });
    });
  }, [stageFocusKey]);

  const handleEnterMuseum = (chosenAvatar: ResolvedAvatarAppearance) => {
    if (stage.kind !== "gift" || !visitToken) return;
    const apiBase = getApiBaseUrl();
    const { museum, mediaUrls, music } = stage;
    saveGuestVisitAvatar(museum.id, chosenAvatar);
    const theme = getThemePackById(museum.theme.themeId);
    const spawn = resolveGuestSpawn(museum);

    const voiceMediaByNoteId: Record<string, string> = {};
    for (const note of museum.audioNotes ?? []) {
      voiceMediaByNoteId[note.id] = note.mediaId;
    }

    const mediaResolver = createRemoteMuseumMediaResolver({
      initialMediaUrls: mediaUrls,
      voiceMediaByNoteId,
      refreshMediaUrls: apiBase
        ? async () => {
            const refreshed = await openShareLink(apiBase, visitToken);
            return refreshed.ok ? refreshed.mediaUrls : null;
          }
        : undefined,
    });

    const rtEndpoints = getRealtimeEndpoints();
    const titleText =
      (locale === "ar"
        ? museum.meta.title.ar ?? museum.meta.title.en
        : museum.meta.title.en ?? museum.meta.title.ar) ?? t(locale, "app.name");
    const guestDisplayName =
      chosenAvatar.displayName ||
      museum.characters?.guest?.displayName ||
      museum.meta.recipientName ||
      (chosenAvatar.base === "female"
        ? t(locale, "guest.characterHer")
        : t(locale, "guest.characterHim"));

    const multiplayer =
      apiBase && rtEndpoints
        ? {
            museumId: museum.id,
            realtimeWsBaseUrl: rtEndpoints.wsUrl.replace(/\/ws$/, ""),
            selfRole: "guest" as const,
            displayName: guestDisplayName,
            characterBase: chosenAvatar.base,
            avatar: chosenAvatar,
            fetchTicket: (prefs?: { characterBase?: "female" | "male"; displayName?: string }) =>
              requestShareRealtimeTicket(apiBase, visitToken, prefs),
            fetchVoiceTicket: (displayName?: string) =>
              requestShareVoiceTicket(apiBase, visitToken, displayName),
          }
        : undefined;

    const guestbookActions = apiBase
      ? {
          viewerRole: "guest" as const,
          submitEntry: (slotId: string, text: string, color?: string) =>
            submitShareGuestbookEntry(apiBase, visitToken, slotId, text, { color }),
          refreshEntries: () => fetchShareGuestbookEntries(apiBase, visitToken),
        }
      : { viewerRole: "guest" as const };

    enterGuestMuseum(museum.layout, spawn, {
      museumId: museum.id,
      shareToken: visitToken,
      ...(music ? { music } : {}),
      artworks: museum.artworks,
      themeId: museum.theme.themeId,
      themeFrames: theme.frames,
      spotlightColor: theme.lighting.artworkSpot.color,
      mediaResolver,
      initialCharacter: chosenAvatar.base,
      initialAvatar: chosenAvatar,
      onSaveLocalAvatar: (next) => {
        saveGuestVisitAvatar(museum.id, next);
      },
      museumTitle: titleText,
      wallTexts: museum.wallTexts,
      guestbookEntries: museum.guestbookEntries ?? [],
      allowGuestbook: museum.settings?.allowGuestbook === true,
      guestbookActions,
      ...(multiplayer ? { multiplayer } : {}),
    });
  };

  return (
    <div
      data-testid="guest-visit-view"
      dir={locale === "ar" ? "rtl" : "ltr"}
      className="om-guest-shell"
    >
      {/* 1. Waking Screen */}
      {stage.kind === "waking" && (
        <div className="om-guest-waking" data-testid="guest-waking-card">
          <Placard label={t(locale, "guest.wakingPlacard")} />
          <h1 ref={headingRef} tabIndex={-1} className="om-h2 om-h1-focusable">
            {wakingSlow ? t(locale, "guest.wakingSlow") : t(locale, "guest.wakingTitle")}
          </h1>
          {!wakingSlow ? (
            <div className="om-guest-waking-bar">
              <ProgressBar label={t(locale, "guest.wakingTitle")} />
            </div>
          ) : (
            <Button
              variant="primary"
              size="lg"
              data-testid="guest-retry-btn"
              onClick={() => void loadShareLink()}
            >
              {t(locale, "share.retryBtn")}
            </Button>
          )}
        </div>
      )}

      {/* Friendly Error States */}
      {stage.kind === "error" && (
        <Card className="om-guest-error-card" testId={`guest-error-${stage.reason}`}>
          <h1 ref={headingRef} tabIndex={-1} className="om-h2 om-h1-focusable">
            {t(
              locale,
              stage.reason === "expired"
                ? "guest.errExpiredTitle"
                : stage.reason === "revoked"
                  ? "guest.errRevokedTitle"
                  : stage.reason === "offline"
                    ? "guest.errOfflineTitle"
                    : "guest.errInvalidTitle",
            )}
          </h1>
          <p className="om-small om-guest-muted">
            {t(
              locale,
              stage.reason === "expired"
                ? "guest.errExpiredBody"
                : stage.reason === "revoked"
                  ? "guest.errRevokedBody"
                  : stage.reason === "offline"
                    ? "guest.errOfflineBody"
                    : "guest.errInvalidBody",
            )}
          </p>
          <div className="om-guest-error-actions">
            {stage.reason === "offline" && (
              <Button
                variant="primary"
                size="md"
                data-testid="guest-retry-btn"
                onClick={() => void loadShareLink()}
              >
                {t(locale, "share.retryBtn")}
              </Button>
            )}
            <Button
              variant={stage.reason === "offline" ? "secondary" : "primary"}
              size="md"
              onClick={() => navigate("/")}
            >
              {t(locale, "guest.backHomeBtn")}
            </Button>
          </div>
        </Card>
      )}

      {/* 2. Invitation Reveal & 3. Character Choice */}
      {stage.kind === "gift" && (() => {
        const titleText =
          (locale === "ar"
            ? stage.museum.meta.title.ar ?? stage.museum.meta.title.en
            : stage.museum.meta.title.en ?? stage.museum.meta.title.ar) ??
          t(locale, "guest.giftTitle");

        const creatorName =
          stage.museum.meta.creatorName?.trim() ||
          stage.museum.characters?.host?.displayName?.trim() ||
          null;

        if (!stage.unwrapped) {
          return (
            <div className="om-invitation-stage">
              <section className="om-invitation-card" data-testid="guest-gift-box">
                <InvitationSeal animate testId="guest-invitation-seal" />
                <div className="om-invitation-line om-invitation-line--1">
                  <Placard label={t(locale, "guest.invitationPlacard")} />
                </div>
                <h1
                  ref={headingRef}
                  tabIndex={-1}
                  className="om-h1 om-h1-focusable om-invitation-line om-invitation-line--2"
                >
                  {titleText}
                </h1>
                {creatorName && (
                  <p className="om-small om-invitation-from om-invitation-line om-invitation-line--3">
                    {t(locale, "guest.invitationFrom", { name: creatorName })}
                  </p>
                )}
                <div className="om-invitation-cta om-invitation-line om-invitation-line--4">
                  <Button
                    variant="primary"
                    size="lg"
                    fullWidth
                    data-testid="guest-unwrap-btn"
                    onClick={() => setStage({ ...stage, unwrapped: true })}
                  >
                    {t(locale, "guest.giftOpenBtn")}
                  </Button>
                </div>
              </section>
            </div>
          );
        }

        const initialGuestAvatar = loadGuestVisitAvatar(
          stage.museum.id,
          resolveAvatarAppearance(
            {
              ...(stage.museum.characters?.guest ?? { base: "female" }),
              ...(stage.museum.characters?.guest?.displayName || stage.museum.meta.recipientName
                ? {
                    displayName: (
                      stage.museum.characters?.guest?.displayName ??
                      stage.museum.meta.recipientName ??
                      ""
                    ).slice(0, 24),
                  }
                : {}),
            },
            "female",
          ),
        );

        return (
          <div className="om-guest-customizer-wrap" data-testid="guest-character-select">
            <Suspense
              fallback={
                <div className="om-guest-waking">
                  <Placard label={t(locale, "avatar.yourCharacter")} />
                  <div className="om-guest-waking-bar">
                    <ProgressBar label={t(locale, "avatar.yourCharacter")} />
                  </div>
                </div>
              }
            >
              <CharacterCustomizer
                locale={locale}
                mode="guest"
                initialValue={initialGuestAvatar}
                subtitle={titleText}
                headingRef={headingRef}
                onConfirm={handleEnterMuseum}
              />
            </Suspense>
          </div>
        );
      })()}
    </div>
  );
}
