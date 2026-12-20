import { useCallback, useEffect, useRef, useState } from "react";
import type { Museum } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import { getThemePackById } from "../creator/themeCatalog.js";
import { getApiBaseUrl, getRealtimeEndpoints } from "../lib/endpoints.js";
import {
  createRemoteMuseumMediaResolver,
  fetchGuestGuestbookEntries,
  inspectGuestShareLink,
  requestGuestRealtimeTicket,
  requestGuestVoiceTicket,
  submitGuestGuestbookEntry,
  unlockGuestShareLink,
  wakeBackendWithBackoff,
  type SignedMediaMap,
} from "../lib/museumApiClient.js";
import { useAppStore } from "../store.js";
import { resolveHostSpawn } from "../walk/generatedLayoutMeshData.js";

/**
 * Phase 5 Guest Entry Flow (`#visit/<shareToken>`).
 *
 * Experience flow:
 * 1. Waking screen ("Opening the museum doors…") pinging `/health` with backoff.
 * 2. Friendly error screen if invalid, expired, revoked, or offline (zero raw status codes).
 * 3. Optional passcode prompt with wrong-passcode & rate-limit handling.
 * 4. Gift-box reveal showing museum title + theme colors.
 * 5. Character picker (Her / Him) -> enters the REAL Phase 1 + 2 + 3 3D museum with signed remote media.
 */

type GuestStage =
  | { kind: "waking" }
  | {
      kind: "passcode";
      title: { en?: string; ar?: string };
      themeId: string;
      errorKey: "guest.passcodeWrong" | "guest.passcodeRateLimited" | null;
    }
  | {
      kind: "gift";
      museum: Museum;
      mediaUrls: SignedMediaMap;
      passcodeUsed?: string;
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
  const setView = useAppStore((s) => s.setView);
  const enterGuestMuseum = useAppStore((s) => s.enterGuestMuseum);

  const [stage, setStage] = useState<GuestStage>({ kind: "waking" });
  const [passcodeInput, setPasscodeInput] = useState("");
  const [submittingPasscode, setSubmittingPasscode] = useState(false);
  const [selectedCharacter, setSelectedCharacter] = useState<"female" | "male">("female");
  const abortRef = useRef<AbortController | null>(null);

  const loadShareLink = useCallback(async () => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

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

    const inspect = await inspectGuestShareLink(apiBase, visitToken, ac.signal);
    if (ac.signal.aborted) return;

    if (inspect.status !== "ok" && inspect.status !== "passcode_required") {
      setStage({ kind: "error", reason: inspect.status });
      return;
    }

    if (inspect.passcodeRequired) {
      setStage({
        kind: "passcode",
        title: inspect.preview.title,
        themeId: inspect.preview.themeId,
        errorKey: null,
      });
      return;
    }

    const unlocked = await unlockGuestShareLink(apiBase, visitToken, undefined, ac.signal);
    if (ac.signal.aborted) return;
    if (!unlocked.ok) {
      const reason =
        unlocked.code === "SHARE_EXPIRED"
          ? "expired"
          : unlocked.code === "SHARE_REVOKED"
            ? "revoked"
            : unlocked.code === "OFFLINE"
              ? "offline"
              : "invalid";
      setStage({ kind: "error", reason });
      return;
    }

    setStage({
      kind: "gift",
      museum: unlocked.museum,
      mediaUrls: unlocked.mediaUrls,
      unwrapped: false,
    });
  }, [visitToken]);

  useEffect(() => {
    void loadShareLink();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadShareLink]);

  const handleUnlockWithPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (stage.kind !== "passcode" || !visitToken) return;
    const apiBase = getApiBaseUrl();
    if (!apiBase) {
      setStage({ kind: "error", reason: "offline" });
      return;
    }
    setSubmittingPasscode(true);
    const res = await unlockGuestShareLink(apiBase, visitToken, passcodeInput.trim());
    setSubmittingPasscode(false);

    if (res.ok) {
      setStage({
        kind: "gift",
        museum: res.museum,
        mediaUrls: res.mediaUrls,
        passcodeUsed: passcodeInput.trim(),
        unwrapped: false,
      });
      return;
    }

    if (res.code === "WRONG_PASSCODE" || res.code === "PASSCODE_REQUIRED") {
      setStage({ ...stage, errorKey: "guest.passcodeWrong" });
    } else if (res.code === "PASSCODE_RATE_LIMITED") {
      setStage({ ...stage, errorKey: "guest.passcodeRateLimited" });
    } else if (res.code === "SHARE_EXPIRED") {
      setStage({ kind: "error", reason: "expired" });
    } else if (res.code === "SHARE_REVOKED") {
      setStage({ kind: "error", reason: "revoked" });
    } else if (res.code === "OFFLINE") {
      setStage({ kind: "error", reason: "offline" });
    } else {
      setStage({ kind: "error", reason: "invalid" });
    }
  };

  const handleEnterMuseum = () => {
    if (stage.kind !== "gift" || !visitToken) return;
    const apiBase = getApiBaseUrl();
    const { museum, mediaUrls, passcodeUsed } = stage;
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
            const refreshed = await unlockGuestShareLink(apiBase, visitToken, passcodeUsed);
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
      museum.characters?.guest?.displayName ||
      museum.meta.recipientName ||
      (selectedCharacter === "female" ? t(locale, "guest.characterHer") : t(locale, "guest.characterHim"));

    const multiplayer =
      apiBase && rtEndpoints
        ? {
            museumId: museum.id,
            realtimeWsBaseUrl: rtEndpoints.wsUrl.replace(/\/ws$/, ""),
            selfRole: "guest" as const,
            displayName: guestDisplayName,
            characterBase: selectedCharacter,
            fetchTicket: (prefs?: { characterBase?: "female" | "male"; displayName?: string }) =>
              requestGuestRealtimeTicket(apiBase, visitToken, passcodeUsed, prefs),
            fetchVoiceTicket: (displayName?: string) =>
              requestGuestVoiceTicket(apiBase, visitToken, passcodeUsed, displayName),
          }
        : undefined;

    const guestbookActions = apiBase
      ? {
          viewerRole: "guest" as const,
          submitEntry: (slotId: string, text: string, color?: string) =>
            submitGuestGuestbookEntry(apiBase, visitToken, slotId, text, {
              passcode: passcodeUsed,
              color,
            }),
          refreshEntries: () => fetchGuestGuestbookEntries(apiBase, visitToken, passcodeUsed),
        }
      : { viewerRole: "guest" as const };

    enterGuestMuseum(museum.layout, spawn, {
      artworks: museum.artworks,
      themeId: museum.theme.themeId,
      themeFrames: theme.frames,
      spotlightColor: theme.lighting.artworkSpot.color,
      mediaResolver,
      initialCharacter: selectedCharacter,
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
      className="max-w-lg mx-auto px-4 py-10 flex flex-col items-center gap-6"
    >
      {/* Waking / Loading State */}
      {stage.kind === "waking" && (
        <div
          data-testid="guest-waking-card"
          className="w-full rounded-3xl p-8 text-center flex flex-col items-center gap-4"
          style={{
            background: "var(--om-surface)",
            border: "1px solid var(--om-border-soft)",
            boxShadow: "var(--om-shadow-soft)",
          }}
        >
          <div className="text-5xl animate-pulse" aria-hidden="true">
            🏛️✨
          </div>
          <h1 className="text-xl font-bold m-0" style={{ color: "var(--om-ink)" }}>
            {t(locale, "guest.wakingTitle")}
          </h1>
          <p className="text-sm m-0" style={{ color: "var(--om-ink-muted)" }}>
            {t(locale, "guest.wakingSubtitle")}
          </p>
        </div>
      )}

      {/* Friendly Error States */}
      {stage.kind === "error" && (
        <div
          data-testid={`guest-error-${stage.reason}`}
          className="w-full rounded-3xl p-8 text-center flex flex-col items-center gap-4"
          style={{
            background: "var(--om-surface)",
            border: "1px solid var(--om-border-soft)",
            boxShadow: "var(--om-shadow-soft)",
          }}
        >
          <div className="text-5xl" aria-hidden="true">
            {stage.reason === "offline" ? "☁️" : stage.reason === "revoked" ? "🔒" : "💌"}
          </div>
          <h1 className="text-xl font-bold m-0" style={{ color: "var(--om-ink)" }}>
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
          <p className="text-sm m-0 leading-relaxed" style={{ color: "var(--om-ink-muted)" }}>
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
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {stage.reason === "offline" && (
              <button
                type="button"
                data-testid="guest-retry-btn"
                onClick={() => void loadShareLink()}
                className="min-h-[48px] rounded-full px-6 text-sm font-bold text-white"
                style={{ background: "var(--om-primary-deep)" }}
              >
                {t(locale, "share.retryBtn")}
              </button>
            )}
            <button
              type="button"
              onClick={() => setView("home")}
              className="min-h-[48px] rounded-full px-6 text-sm font-bold border"
              style={{
                background: "#ffffff",
                borderColor: "var(--om-border-soft)",
                color: "var(--om-ink)",
              }}
            >
              {t(locale, "guest.backHomeBtn")}
            </button>
          </div>
        </div>
      )}

      {/* Passcode Entry Screen */}
      {stage.kind === "passcode" && (
        <form
          data-testid="guest-passcode-form"
          onSubmit={(e) => void handleUnlockWithPasscode(e)}
          className="w-full rounded-3xl p-7 text-center flex flex-col items-center gap-4"
          style={{
            background: "var(--om-surface)",
            border: "2px solid var(--om-primary)",
            boxShadow: "var(--om-shadow-soft)",
          }}
        >
          <div className="text-4xl" aria-hidden="true">
            🔐💌
          </div>
          <h1 className="text-xl font-bold m-0" style={{ color: "var(--om-ink)" }}>
            {(locale === "ar"
              ? stage.title.ar ?? stage.title.en
              : stage.title.en ?? stage.title.ar) ?? t(locale, "app.name")}
          </h1>
          <p className="text-sm m-0" style={{ color: "var(--om-ink-muted)" }}>
            {t(locale, "guest.passcodeSubtitle")}
          </p>

          <input
            type="password"
            data-testid="guest-passcode-input"
            value={passcodeInput}
            onChange={(e) => setPasscodeInput(e.target.value)}
            placeholder={t(locale, "guest.passcodePlaceholder")}
            autoComplete="off"
            className="w-full max-w-xs min-h-[48px] rounded-2xl px-4 text-center text-base border outline-none"
            style={{
              background: "#ffffff",
              borderColor: "var(--om-border-soft)",
              color: "var(--om-ink)",
            }}
          />

          {stage.errorKey && (
            <div
              role="alert"
              data-testid="guest-passcode-error"
              className="w-full rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-semibold"
              style={{
                background: "#fff1f2",
                border: "1px solid #fda4af",
                color: "#9f1239",
              }}
            >
              {t(locale, stage.errorKey)}
            </div>
          )}

          <button
            type="submit"
            data-testid="guest-passcode-submit"
            disabled={submittingPasscode || passcodeInput.trim().length === 0}
            className="min-h-[48px] rounded-full px-8 text-sm sm:text-base font-bold text-white disabled:opacity-45"
            style={{ background: "var(--om-primary-deep)" }}
          >
            {t(locale, "guest.passcodeSubmit")}
          </button>
        </form>
      )}

      {/* Gift-Box Reveal & Character Picker */}
      {stage.kind === "gift" && (() => {
        const theme = getThemePackById(stage.museum.theme.themeId);
        const titleText =
          (locale === "ar"
            ? stage.museum.meta.title.ar ?? stage.museum.meta.title.en
            : stage.museum.meta.title.en ?? stage.museum.meta.title.ar) ??
          t(locale, "app.name");

        if (!stage.unwrapped) {
          return (
            <div
              data-testid="guest-gift-box"
              className="w-full rounded-3xl p-8 text-center flex flex-col items-center gap-5"
              style={{
                background: `linear-gradient(160deg, ${theme.palette.secondary}, ${theme.palette.wall})`,
                border: `2px solid ${theme.palette.primary}`,
                boxShadow: "var(--om-shadow-soft)",
              }}
            >
              <button
                type="button"
                data-testid="guest-unwrap-btn"
                onClick={() => setStage({ ...stage, unwrapped: true })}
                className="w-28 h-28 rounded-3xl flex items-center justify-center text-6xl shadow-md transition-transform hover:scale-105 active:scale-95"
                style={{ background: "#ffffff", border: `2px solid ${theme.palette.primary}` }}
                aria-label={t(locale, "guest.giftOpenBtn")}
              >
                🎁
              </button>
              <h1 className="text-xl sm:text-2xl font-bold m-0" style={{ color: "var(--om-ink)" }}>
                {t(locale, "guest.giftTitle")}
              </h1>
              <p className="text-sm m-0" style={{ color: "var(--om-ink-muted)" }}>
                {t(locale, "guest.giftTapHint")}
              </p>
              <button
                type="button"
                onClick={() => setStage({ ...stage, unwrapped: true })}
                className="min-h-[50px] rounded-full px-8 text-base font-bold text-white shadow-md transition-transform active:scale-95"
                style={{ background: "var(--om-primary-deep)" }}
              >
                {t(locale, "guest.giftOpenBtn")}
              </button>
            </div>
          );
        }

        return (
          <div
            data-testid="guest-character-select"
            className="w-full rounded-3xl p-7 text-center flex flex-col items-center gap-5"
            style={{
              background: `linear-gradient(160deg, ${theme.palette.secondary}, ${theme.palette.wall})`,
              border: `2px solid ${theme.palette.primary}`,
              boxShadow: "var(--om-shadow-soft)",
            }}
          >
            <div className="text-4xl" aria-hidden="true">
              ✨🏛️✨
            </div>
            <h1 className="text-2xl font-bold m-0" style={{ color: "var(--om-ink)" }}>
              {titleText}
            </h1>
            <p className="text-xs sm:text-sm m-0 font-semibold" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "guest.pickCharacterTitle")}
            </p>

            <div className="grid grid-cols-2 gap-3 w-full max-w-xs">
              <button
                type="button"
                data-testid="guest-char-female"
                aria-pressed={selectedCharacter === "female"}
                onClick={() => setSelectedCharacter("female")}
                className="min-h-[64px] rounded-2xl p-3 flex flex-col items-center justify-center gap-1 font-bold border-2 transition-transform active:scale-95"
                style={{
                  background: selectedCharacter === "female" ? "#ffffff" : "rgba(255,255,255,0.65)",
                  borderColor:
                    selectedCharacter === "female" ? "var(--om-primary-deep)" : "var(--om-border-soft)",
                  color: "var(--om-ink)",
                }}
              >
                <span className="text-2xl" aria-hidden="true">
                  👩
                </span>
                <span className="text-sm">{t(locale, "guest.characterHer")}</span>
              </button>
              <button
                type="button"
                data-testid="guest-char-male"
                aria-pressed={selectedCharacter === "male"}
                onClick={() => setSelectedCharacter("male")}
                className="min-h-[64px] rounded-2xl p-3 flex flex-col items-center justify-center gap-1 font-bold border-2 transition-transform active:scale-95"
                style={{
                  background: selectedCharacter === "male" ? "#ffffff" : "rgba(255,255,255,0.65)",
                  borderColor:
                    selectedCharacter === "male" ? "var(--om-primary-deep)" : "var(--om-border-soft)",
                  color: "var(--om-ink)",
                }}
              >
                <span className="text-2xl" aria-hidden="true">
                  👨
                </span>
                <span className="text-sm">{t(locale, "guest.characterHim")}</span>
              </button>
            </div>

            <button
              type="button"
              data-testid="guest-enter-3d-btn"
              onClick={handleEnterMuseum}
              className="min-h-[54px] rounded-full px-8 text-base font-bold text-white shadow-md transition-transform active:scale-95"
              style={{ background: "var(--om-primary-deep)" }}
            >
              {t(locale, "guest.enterMuseumBtn")}
            </button>
          </div>
        );
      })()}
    </div>
  );
}
