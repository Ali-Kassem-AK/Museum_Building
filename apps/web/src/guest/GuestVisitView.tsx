import { useCallback, useEffect, useRef, useState } from "react";
import type { Museum } from "@our-museum/shared";
import {
  Button,
  Card,
  InlineAlert,
  Placard,
  ProgressBar,
  RadioCards,
  TextField,
  formatNumber,
  formatPlural,
  t,
  type RadioCardOption,
} from "@our-museum/ui";
import { getThemePackById } from "../creator/themeCatalog.js";
import { ensureOriginPreconnect, getApiBaseUrl, getRealtimeEndpoints } from "../lib/endpoints.js";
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
import "./guest.css";

/**
 * Guest Entry Flow (`#visit/<shareToken>`) — Section 7.10 (R-087, R-154..R-157, R-230, R-231, DL-06):
 * 1. Waking: paper bg, OPENING placard, "Opening the museum…", 4px ProgressBar, slow timeout fallback
 * 2. Passcode: centered Card (max 400), h2 "This museum is protected", Passcode TextField, Continue
 * 3. Invitation Reveal: flat 480x320 card, zero shadow, AN INVITATION placard, Fraunces title,
 *    optional "From <name>", Enter the museum CTA, 240ms fade/scale + 60ms stagger + 400ms CSS flap
 * 4. Character Choice: 2 static WebP portrait RadioCards on surface-2, Continue -> enters 3D museum
 */

const WAKING_SLOW_TIMEOUT_MS = 10_000;

type GuestStage =
  | { kind: "waking" }
  | {
      kind: "passcode";
      title: { en?: string; ar?: string };
      themeId: string;
      errorKey: "guest.passcodeWrong" | "guest.passcodeRateLimited" | null;
      remainingAttempts?: number;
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
  const [wakingSlow, setWakingSlow] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState("");
  const [submittingPasscode, setSubmittingPasscode] = useState(false);
  const [selectedCharacter, setSelectedCharacter] = useState<"female" | "male">("female");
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
    ensureOriginPreconnect(getApiBaseUrl());
    ensureOriginPreconnect(getRealtimeEndpoints()?.healthUrl);
    void loadShareLink();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadShareLink]);

  // Show calm timeout message + Try again button if waking exceeds threshold (R-230)
  useEffect(() => {
    if (stage.kind !== "waking") {
      setWakingSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setWakingSlow(true), WAKING_SLOW_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [stage.kind]);

  // Move focus cleanly to stage heading on transition
  const stageFocusKey =
    stage.kind === "gift" ? `gift-${stage.unwrapped ? "char" : "invite"}` : stage.kind;
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.requestAnimationFrame(() => {
      headingRef.current?.focus({ preventScroll: true });
    });
  }, [stageFocusKey]);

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
      setStage({
        ...stage,
        errorKey: "guest.passcodeWrong",
        remainingAttempts: res.remainingAttempts,
      });
    } else if (res.code === "PASSCODE_RATE_LIMITED") {
      setStage({
        ...stage,
        errorKey: "guest.passcodeRateLimited",
        remainingAttempts: undefined,
      });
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
      (selectedCharacter === "female"
        ? t(locale, "guest.characterHer")
        : t(locale, "guest.characterHim"));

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

  const passcodeErrorMessage = (() => {
    if (stage.kind !== "passcode" || !stage.errorKey) return null;
    if (stage.errorKey === "guest.passcodeRateLimited") {
      return t(locale, "guest.passcodeRateLimited");
    }
    if (typeof stage.remainingAttempts === "number" && stage.remainingAttempts > 0) {
      return formatPlural(locale, stage.remainingAttempts, {
        one: t(locale, "guest.passcodeWrongAttemptsOne", {
          count: formatNumber(locale, stage.remainingAttempts),
        }),
        other: t(locale, "guest.passcodeWrongAttemptsOther", {
          count: formatNumber(locale, stage.remainingAttempts),
        }),
      });
    }
    return t(locale, "guest.passcodeWrong");
  })();

  const characterOptions: RadioCardOption<"female" | "male">[] = [
    {
      value: "female",
      label: t(locale, "guest.characterHer"),
      testId: "guest-char-female",
      content: (
        <span className="om-char-card-inner">
          <span className="om-char-portrait-frame">
            <img
              src="./characters/female.webp"
              alt={t(locale, "guest.characterHer")}
              width={480}
              height={640}
              decoding="async"
              className="om-char-portrait-img"
            />
          </span>
          <h3 className="om-h3 om-char-name">{t(locale, "guest.characterHer")}</h3>
        </span>
      ),
    },
    {
      value: "male",
      label: t(locale, "guest.characterHim"),
      testId: "guest-char-male",
      content: (
        <span className="om-char-card-inner">
          <span className="om-char-portrait-frame">
            <img
              src="./characters/male.webp"
              alt={t(locale, "guest.characterHim")}
              width={480}
              height={640}
              decoding="async"
              className="om-char-portrait-img"
            />
          </span>
          <h3 className="om-h3 om-char-name">{t(locale, "guest.characterHim")}</h3>
        </span>
      ),
    },
  ];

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
              onClick={() => setView("home")}
            >
              {t(locale, "guest.backHomeBtn")}
            </Button>
          </div>
        </Card>
      )}

      {/* 2. Passcode Screen */}
      {stage.kind === "passcode" && (
        <Card className="om-guest-passcode-card">
          <form
            data-testid="guest-passcode-form"
            onSubmit={(e) => void handleUnlockWithPasscode(e)}
            className="om-guest-passcode-form"
          >
            <h1 ref={headingRef} tabIndex={-1} className="om-h2 om-h1-focusable">
              {t(locale, "guest.passcodeTitle")}
            </h1>
            {((locale === "ar" ? stage.title.ar ?? stage.title.en : stage.title.en ?? stage.title.ar) || null) && (
              <p className="om-small om-guest-muted">
                {locale === "ar" ? stage.title.ar ?? stage.title.en : stage.title.en ?? stage.title.ar}
              </p>
            )}

            <TextField
              label={t(locale, "guest.passcodeLabel")}
              hint={t(locale, "guest.passcodeSubtitle")}
              placeholder={t(locale, "guest.passcodePlaceholder")}
              type="password"
              autoComplete="off"
              inputMode="text"
              enterKeyHint="done"
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
              data-testid="guest-passcode-input"
            />

            {passcodeErrorMessage && (
              <InlineAlert tone="danger" testId="guest-passcode-error">
                {passcodeErrorMessage}
              </InlineAlert>
            )}

            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              loading={submittingPasscode}
              disabled={submittingPasscode || passcodeInput.trim().length === 0}
              data-testid="guest-passcode-submit"
            >
              {t(locale, "guest.passcodeSubmit")}
            </Button>
          </form>
        </Card>
      )}

      {/* 3. Invitation Reveal & 4. Character Choice */}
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
              <div className="om-invitation-flap-wrap" aria-hidden="true">
                <div className="om-invitation-flap-border" />
                <div className="om-invitation-flap-fill" />
              </div>

              <section className="om-invitation-card" data-testid="guest-gift-box">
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

        return (
          <section className="om-guest-character" data-testid="guest-character-select">
            <div className="om-guest-character-head">
              <h1 ref={headingRef} tabIndex={-1} className="om-h1 om-h1-focusable">
                {t(locale, "guest.pickCharacterTitle")}
              </h1>
              <p className="om-small om-guest-muted">{titleText}</p>
            </div>

            <RadioCards<"female" | "male">
              ariaLabel={t(locale, "guest.pickCharacterTitle")}
              value={selectedCharacter}
              onChange={setSelectedCharacter}
              options={characterOptions}
              className="om-char-grid"
              cardClassName="om-char-card"
            />

            <div className="om-guest-character-cta">
              <Button
                variant="primary"
                size="lg"
                fullWidth
                data-testid="guest-enter-3d-btn"
                onClick={handleEnterMuseum}
              >
                {t(locale, "guest.enterMuseumBtn")}
              </Button>
            </div>
          </section>
        );
      })()}
    </div>
  );
}
