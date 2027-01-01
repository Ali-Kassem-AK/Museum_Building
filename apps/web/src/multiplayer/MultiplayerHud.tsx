import { memo, useEffect, useRef, useState } from "react";
import { MessageSquare, Send, X } from "lucide-react";
import {
  HOLD_HANDS_EXPIRE_MS,
  MUSEUM_RT_CHAT_MAX_LENGTH,
  type Locale,
  type MuseumEmoteId,
} from "@our-museum/shared";
import {
  Avatar,
  Button,
  Dialog,
  IconButton,
  InlineAlert,
  Sheet,
  formatNumber,
  t,
} from "@our-museum/ui";
import type { MultiplayerClientState } from "./realtimeClient.js";
import type { VoiceClientSnapshot } from "./voiceClient.js";
import type { SavedSelfieKeepsake } from "./selfieCapture.js";

export interface MultiplayerHudProps {
  locale: Locale;
  isTouch: boolean;
  mpState: MultiplayerClientState;
  voiceState: VoiceClientSnapshot;
  selfiePreview: { dataUrl: string; blob: Blob; withPartner: boolean } | null;
  selfieError: boolean;
  savedKeepsakes: readonly SavedSelfieKeepsake[];
  keepsakesOpen: boolean;
  onCloseKeepsakes: () => void;
  onChatOpenChange?: (open: boolean) => void;
  onReconnect: () => void;
  onSetPtt: (active: boolean) => void;
  onUnlockVoiceAudio: () => void;
  onSendChat: (text: string) => void;
  onRespondFollow: (accept: boolean) => void;
  onStopFollow: () => void;
  onRespondHoldHands?: (requestId: string, accept: boolean) => void;
  onCancelHoldHands?: () => void;
  onEndHoldHands?: () => void;
  onFaceLeader: () => void;
  onLookAtPointedArtwork: (artworkId: string) => void;
  onOpenPointedArtwork: (artworkId: string) => void;
  onClearPointedArtwork: () => void;
  onCloseSelfiePreview: () => void;
  onDownloadSelfie: () => void;
  onShareSelfie: () => void;
  onOpenSavedKeepsake: (mediaId: string) => void;
}

const EMOTE_LABEL_KEY = {
  wave: "mp.emoteWave",
  heart: "mp.emoteHeart",
  happy: "mp.emoteHappy",
  dance: "mp.emoteDance",
  sit: "mp.emoteSit",
} as const satisfies Record<MuseumEmoteId, string>;

function useIsDesktop(): boolean {
  const [desktop, setDesktop] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(min-width: 768px)").matches : true,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(min-width: 768px)");
    const sync = () => setDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return desktop;
}

/**
 * Quiet-gallery In-Museum Multiplayer HUD (Section 8.2 & 8.5, R-063, R-160, R-169, R-215):
 * - Center is ALWAYS empty when idle; transient alerts appear top-center max 480px with Reconnect.
 * - Bottom-start: Partner presence chip (40px Avatar + name + 8px speaking dot, no "Him/Her" pills).
 * - Bottom-end: Chat toggle with tabular unread badge -> 320x360 desktop panel or mobile Sheet.
 * - Selfie & Saved Keepsakes rendered via Dialog primitives.
 */
export const MultiplayerHud = memo(function MultiplayerHud(props: MultiplayerHudProps) {
  const {
    locale,
    isTouch,
    mpState,
    voiceState,
    selfiePreview,
    selfieError,
    savedKeepsakes,
    keepsakesOpen,
    onCloseKeepsakes,
    onChatOpenChange,
  } = props;
  const onSetPttRef = useRef(props.onSetPtt);
  onSetPttRef.current = props.onSetPtt;
  const isDesktop = useIsDesktop();

  const [chatOpen, setChatOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState("");
  const [lastReadChatCount, setLastReadChatCount] = useState(0);
  const [heartFlash, setHeartFlash] = useState<{ text: string; nonce: number } | null>(null);
  const [emoteFlash, setEmoteFlash] = useState<{ text: string; nonce: number } | null>(null);
  const [holdToast, setHoldToast] = useState<string | null>(null);
  const [holdCountdownPct, setHoldCountdownPct] = useState<number>(100);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const setChatVisible = (next: boolean) => {
    setChatOpen(next);
    onChatOpenChange?.(next);
  };

  const unreadCount = chatOpen
    ? 0
    : Math.max(0, mpState.chatMessages.length - lastReadChatCount);

  useEffect(() => {
    if (chatOpen) {
      setLastReadChatCount(mpState.chatMessages.length);
      chatScrollRef.current?.scrollTo({ top: chatScrollRef.current.scrollHeight });
    }
  }, [chatOpen, mpState.chatMessages.length]);

  useEffect(() => {
    if (!mpState.lastHeart) return;
    setHeartFlash({
      text: `${mpState.lastHeart.senderName} · ${t(locale, "mp.emoteHeart")}`,
      nonce: mpState.lastHeart.nonce,
    });
    const timer = window.setTimeout(() => setHeartFlash(null), 2400);
    return () => window.clearTimeout(timer);
  }, [mpState.lastHeart, locale]);

  useEffect(() => {
    if (!mpState.lastEmote) return;
    const labelKey = EMOTE_LABEL_KEY[mpState.lastEmote.emoteId];
    setEmoteFlash({
      text: `${mpState.lastEmote.senderName} · ${t(locale, labelKey)}`,
      nonce: mpState.lastEmote.nonce,
    });
    const timer = window.setTimeout(() => setEmoteFlash(null), 2600);
    return () => window.clearTimeout(timer);
  }, [mpState.lastEmote, locale]);

  // Phase 9 — Hold hands gentle status toasts (declines, timeouts, distance/wall auto-end, rate-limit)
  useEffect(() => {
    if (mpState.holdEventNonce === 0) return;
    const reason = mpState.holdState.reason;
    if (!reason || mpState.holdState.status !== "idle") return;
    const pName = mpState.partner?.displayName ?? t(locale, "app.name");
    let msg: string | null = null;
    if (reason === "declined") {
      msg = t(locale, "emote.holdDeclinedToast", { name: pName });
    } else if (reason === "timeout") {
      msg = t(locale, "emote.holdTimeoutToast");
    } else if (reason === "too_far") {
      msg = t(locale, "emote.holdEndedDistanceToast");
    } else if (reason === "wall_blocked") {
      msg = t(locale, "emote.holdEndedWallToast");
    } else if (reason === "rate_limited") {
      msg = t(locale, "emote.holdRateLimitedToast");
    }
    if (!msg) return;
    setHoldToast(msg);
    const timer = window.setTimeout(() => setHoldToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [mpState.holdEventNonce, mpState.holdState.reason, mpState.holdState.status, mpState.partner?.displayName, locale]);

  // 15 s hairline countdown progress for incoming Hold hands card
  useEffect(() => {
    if (mpState.holdState.status !== "incoming" || !mpState.holdState.expiresAt) {
      setHoldCountdownPct(100);
      return;
    }
    const expiresAt = mpState.holdState.expiresAt;
    const tick = () => {
      const remaining = Math.max(0, expiresAt - Date.now());
      setHoldCountdownPct(Math.max(0, Math.min(100, (remaining / HOLD_HANDS_EXPIRE_MS) * 100)));
    };
    tick();
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [mpState.holdState.status, mpState.holdState.expiresAt]);

  // Safety: release Push-to-Talk immediately on window blur or visibility change
  useEffect(() => {
    if (!voiceState.pttActive) return;
    const release = () => onSetPttRef.current(false);
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", release);
    return () => {
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", release);
    };
  }, [voiceState.pttActive]);

  // Keyboard Push-to-Talk (`Space` hold when connected to voice and not typing)
  useEffect(() => {
    if (voiceState.status !== "connected") return;
    const isTyping = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat && !isTyping(e.target)) {
        e.preventDefault();
        onSetPttRef.current(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") onSetPttRef.current(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [voiceState.status]);

  const partner = mpState.partner;
  const follow = mpState.followState;
  const isLeader = follow.leaderParticipantId
    ? follow.leaderParticipantId === mpState.selfParticipantId
    : follow.leaderRole === mpState.selfRole;
  const isFollower = follow.followerParticipantId
    ? follow.followerParticipantId === mpState.selfParticipantId
    : follow.followerRole === mpState.selfRole;

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatDraft.trim();
    if (!trimmed) return;
    props.onSendChat(trimmed);
    setChatDraft("");
  };

  const voiceNoticeKey =
    voiceState.status === "permission_denied"
      ? "mp.voicePermDenied"
      : voiceState.status === "quota_exceeded"
        ? "mp.voiceQuota"
        : voiceState.status === "unavailable" || voiceState.status === "failed"
          ? "mp.voiceUnavailable"
          : null;

  const connectionAlert = (() => {
    if (mpState.status === "revoked") {
      return { tone: "danger" as const, text: t(locale, "mp.disconnectedRevoked"), reconnect: false };
    }
    if (mpState.status === "deleted") {
      return { tone: "danger" as const, text: t(locale, "mp.disconnectedDeleted"), reconnect: false };
    }
    if (mpState.status === "room_full") {
      return { tone: "warning" as const, text: t(locale, "mp.disconnectedRoomFull"), reconnect: false };
    }
    if (mpState.status === "reconnecting" || mpState.status === "disconnected") {
      return { tone: "warning" as const, text: t(locale, "mp.disconnectedOffline"), reconnect: true };
    }
    return null;
  })();

  const hasAlerts =
    Boolean(connectionAlert) ||
    (follow.status === "pending" && isFollower) ||
    follow.status === "active" ||
    (follow.status === "pending" && isLeader) ||
    Boolean(mpState.pointedArtwork) ||
    (voiceState.status === "connected" && !voiceState.canPlaybackAudio) ||
    Boolean(voiceNoticeKey) ||
    Boolean(heartFlash || emoteFlash || holdToast);

  const chatBodyContent = (
    <>
      <div ref={chatScrollRef} data-testid="mp-chat-messages" className="om-chat-messages">
        {mpState.chatMessages.length === 0 ? (
          <p className="om-small om-chat-empty">{t(locale, "mp.chatEmpty")}</p>
        ) : (
          mpState.chatMessages.map((m) => {
            const mine = m.senderParticipantId
              ? m.senderParticipantId === mpState.selfParticipantId
              : m.senderRole === mpState.selfRole;
            return (
              <div
                key={m.id}
                data-testid="mp-chat-item"
                className={`om-chat-row ${mine ? "om-chat-row--mine" : "om-chat-row--partner"}`}
              >
                <span className="om-chat-sender">{m.senderName}</span>
                <div
                  dir="auto"
                  className={`om-chat-bubble ${mine ? "om-chat-bubble--mine" : ""}`.trim()}
                >
                  {m.text}
                </div>
              </div>
            );
          })
        )}
      </div>

      <form onSubmit={handleChatSubmit} className="om-chat-form">
        <input
          type="text"
          dir="auto"
          data-testid="mp-chat-input"
          value={chatDraft}
          maxLength={MUSEUM_RT_CHAT_MAX_LENGTH}
          enterKeyHint="send"
          onChange={(e) => setChatDraft(e.target.value)}
          placeholder={t(locale, "mp.chatPlaceholder")}
          className="om-chat-input"
        />
        <Button
          type="submit"
          variant="primary"
          size="md"
          data-testid="mp-chat-send-btn"
          disabled={!chatDraft.trim()}
          leadingIcon={<Send size={16} strokeWidth={1.5} className="om-icon-mirror" />}
        >
          {t(locale, "mp.chatSend")}
        </Button>
      </form>
    </>
  );

  return (
    <>
      {/* Top-Center Transient Alerts (Center stays strictly empty during normal walk; R-169) */}
      {hasAlerts && (
        <div className="om-hud-alerts" onPointerDown={(e) => e.stopPropagation()}>
          {connectionAlert && (
            <div className="om-hud-alert-card">
              <InlineAlert
                tone={connectionAlert.tone}
                testId="mp-connection-alert"
                actionLabel={connectionAlert.reconnect ? t(locale, "walk.reconnectBtn") : undefined}
                onAction={connectionAlert.reconnect ? props.onReconnect : undefined}
              >
                {connectionAlert.text}
              </InlineAlert>
            </div>
          )}

          {follow.status === "pending" && isFollower && (
            <div data-testid="mp-follow-invite-banner" className="om-hud-banner om-hud-surface">
              <span>
                {t(locale, "mp.followInviteTitle", { name: partner?.displayName ?? "Partner" })}
              </span>
              <button
                type="button"
                data-testid="mp-follow-accept-btn"
                onClick={() => props.onRespondFollow(true)}
                className="om-hud-banner-btn om-hud-banner-btn--primary"
              >
                {t(locale, "mp.followAccept")}
              </button>
              <button
                type="button"
                data-testid="mp-follow-decline-btn"
                onClick={() => props.onRespondFollow(false)}
                className="om-hud-banner-btn"
              >
                {t(locale, "mp.followDecline")}
              </button>
            </div>
          )}

          {(follow.status === "active" || (follow.status === "pending" && isLeader)) && (
            <div data-testid="mp-follow-active-pill" className="om-hud-banner om-hud-surface">
              <span>
                {follow.status === "pending"
                  ? t(locale, "mp.followPendingOut")
                  : isLeader
                    ? t(locale, "mp.followLeading")
                    : t(locale, "mp.followFollowing", { name: partner?.displayName ?? "Partner" })}
              </span>
              {follow.status === "active" && isFollower && (
                <button
                  type="button"
                  data-testid="mp-follow-face-btn"
                  onClick={props.onFaceLeader}
                  className="om-hud-banner-btn"
                >
                  {t(locale, "mp.followFaceLeader", { name: partner?.displayName ?? "Partner" })}
                </button>
              )}
              <button
                type="button"
                data-testid="mp-follow-stop-btn"
                onClick={props.onStopFollow}
                className="om-hud-banner-btn"
              >
                {follow.status === "pending" ? t(locale, "mp.followCancelBtn") : t(locale, "mp.followStop")}
              </button>
            </div>
          )}

          {mpState.pointedArtwork && (
            <div data-testid="mp-pointer-banner" className="om-hud-banner om-hud-surface">
              <span>
                {t(locale, "mp.pointBanner", { name: mpState.pointedArtwork.senderName })}
              </span>
              <button
                type="button"
                data-testid="mp-pointer-look-btn"
                onClick={() => props.onLookAtPointedArtwork(mpState.pointedArtwork!.artworkId)}
                className="om-hud-banner-btn om-hud-banner-btn--primary"
              >
                {t(locale, "mp.pointLookBtn")}
              </button>
              <button
                type="button"
                data-testid="mp-pointer-open-btn"
                onClick={() => props.onOpenPointedArtwork(mpState.pointedArtwork!.artworkId)}
                className="om-hud-banner-btn"
              >
                {t(locale, "mp.pointOpenBtn")}
              </button>
              <button
                type="button"
                data-testid="mp-pointer-clear-btn"
                aria-label={t(locale, "mp.pointArtworkClear")}
                onClick={props.onClearPointedArtwork}
                className="om-hud-banner-btn"
              >
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
          )}

          {voiceState.status === "connected" && !voiceState.canPlaybackAudio && (
            <button
              type="button"
              data-testid="mp-voice-unlock-audio-btn"
              onClick={props.onUnlockVoiceAudio}
              className="om-hud-btn om-hud-surface"
            >
              {t(locale, "mp.voiceUnlockAudio")}
            </button>
          )}

          {voiceNoticeKey && (
            <div className="om-hud-alert-card">
              <InlineAlert tone="warning" testId="mp-voice-notice">
                {t(locale, voiceNoticeKey)}
              </InlineAlert>
            </div>
          )}

          {(heartFlash || emoteFlash || holdToast) && (
            <div data-testid="mp-reaction-toast" className="om-hud-banner om-hud-surface">
              {holdToast ?? heartFlash?.text ?? emoteFlash?.text}
            </div>
          )}
        </div>
      )}

      {/* Phase 9 — Hold Hands non-blocking bottom chips & incoming card (Section 8.2) */}
      {mpState.holdState.status === "requesting" && (
        <div
          data-testid="hold-waiting-chip"
          className="om-hold-bottom-slot"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="om-hud-banner om-hud-surface">
            <span>
              {t(locale, "emote.waitingFor", { name: partner?.displayName ?? t(locale, "app.name") })}
            </span>
            {props.onCancelHoldHands && (
              <button
                type="button"
                data-testid="hold-cancel-btn"
                onClick={props.onCancelHoldHands}
                className="om-hud-banner-btn"
              >
                {t(locale, "emote.holdCancel")}
              </button>
            )}
          </div>
        </div>
      )}

      {mpState.holdState.status === "holding" && (
        <div
          data-testid="hold-active-chip"
          className="om-hold-bottom-slot"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="om-hud-banner om-hud-surface">
            <span>{t(locale, "emote.holdingHands")}</span>
            {props.onEndHoldHands && (
              <button
                type="button"
                data-testid="hold-let-go-btn"
                onClick={props.onEndHoldHands}
                className="om-hud-banner-btn om-hud-banner-btn--primary"
              >
                {t(locale, "emote.letGo")}
              </button>
            )}
          </div>
        </div>
      )}

      {mpState.holdState.status === "incoming" && mpState.holdState.requestId && (
        <div
          data-testid="hold-incoming-card"
          role="status"
          aria-live="polite"
          className="om-hold-bottom-slot"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="om-hold-incoming-card">
            <div className="om-hold-countdown-track" aria-hidden="true">
              <div
                data-testid="hold-countdown-bar"
                className="om-hold-countdown-fill"
                style={{ transform: `scaleX(${Math.max(0, Math.min(1, holdCountdownPct / 100))})` }}
              />
            </div>
            <p className="om-small om-hold-incoming-text">
              {t(locale, "emote.incomingHold", { name: partner?.displayName ?? t(locale, "app.name") })}
            </p>
            <div className="om-hold-incoming-actions">
              <Button
                variant="primary"
                size="md"
                data-testid="hold-accept-btn"
                onClick={() => props.onRespondHoldHands?.(mpState.holdState.requestId!, true)}
              >
                {t(locale, "emote.accept")}
              </Button>
              <Button
                variant="secondary"
                size="md"
                data-testid="hold-decline-btn"
                onClick={() => props.onRespondHoldHands?.(mpState.holdState.requestId!, false)}
              >
                {t(locale, "emote.notNow")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom-Start Partner Presence Chip (40px Avatar + name + 8px speaking dot; R-160, R-215) */}
      <div
        data-walk-hud="partner"
        data-testid="mp-presence-pill"
        onPointerDown={(e) => e.stopPropagation()}
        className={`om-partner-chip om-hud-surface om-hud-autohide ${isTouch ? "om-partner-chip--above-joystick" : ""}`.trim()}
      >
        <Avatar
          size="md"
          name={partner ? partner.displayName : t(locale, "app.name")}
        />
        <span
          className={`om-partner-chip-name ${partner ? "" : "om-partner-chip-name--waiting"}`.trim()}
        >
          {partner ? partner.displayName : t(locale, "mp.waitingPartner")}
        </span>
        {partner && (
          <span
            aria-hidden="true"
            className={`om-speaking-dot ${partner.voiceSpeaking ? "" : "om-speaking-dot--idle"}`.trim()}
          />
        )}
      </div>

      {/* Bottom-End Chat Toggle Button (44x44 + tabular unread badge; R-160) */}
      <div
        data-walk-hud="chat"
        className="om-hud-chat-wrap om-hud-autohide"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          data-testid="mp-chat-toggle-btn"
          aria-label={t(locale, "mp.chatOpen")}
          aria-expanded={chatOpen}
          onClick={() => setChatVisible(!chatOpen)}
          className="om-hud-btn om-hud-surface om-hud-btn--labeled"
        >
          <MessageSquare size={20} strokeWidth={1.5} aria-hidden="true" />
          <span className="om-hud-desktop-label">{t(locale, "mp.chatOpen")}</span>
          {unreadCount > 0 && (
            <span data-testid="mp-chat-unread-badge" className="om-hud-chat-badge">
              {formatNumber(locale, unreadCount)}
            </span>
          )}
        </button>
      </div>

      {/* Chat Panel: Desktop 320x360 Collapsible Panel / Mobile Sheet */}
      {chatOpen && isDesktop && (
        <section
          aria-label={t(locale, "mp.chatTitle")}
          data-testid="mp-chat-panel"
          onPointerDown={(e) => e.stopPropagation()}
          className="om-chat-desktop-panel"
        >
          <div className="om-chat-header">
            <h3 className="om-h3">{t(locale, "mp.chatTitle")}</h3>
            <IconButton
              icon={<X size={18} strokeWidth={1.5} />}
              label={t(locale, "mp.chatClose")}
              data-testid="mp-chat-close-btn"
              onClick={() => setChatVisible(false)}
            />
          </div>
          {chatBodyContent}
        </section>
      )}

      {chatOpen && !isDesktop && (
        <Sheet
          open={chatOpen}
          onClose={() => setChatVisible(false)}
          title={t(locale, "mp.chatTitle")}
          closeLabel={t(locale, "mp.chatClose")}
          closeTestId="mp-chat-close-btn"
          testId="mp-chat-panel"
        >
          <div className="om-chat-sheet-body" onPointerDown={(e) => e.stopPropagation()}>
            {chatBodyContent}
          </div>
        </Sheet>
      )}

      {/* Selfie Together Keepsake Preview Dialog */}
      <Dialog
        open={Boolean(selfiePreview || selfieError)}
        onClose={props.onCloseSelfiePreview}
        title={t(locale, "mp.selfieTitle")}
        testId="mp-selfie-modal"
        cancelLabel={t(locale, "guestbook.close")}
        cancelTestId="mp-selfie-close-btn"
        confirmLabel={selfiePreview ? t(locale, "mp.selfieDownload") : undefined}
        confirmTestId="mp-selfie-download-btn"
        onConfirm={selfiePreview ? props.onDownloadSelfie : undefined}
      >
        {selfieError ? (
          <InlineAlert tone="danger">{t(locale, "mp.selfieError")}</InlineAlert>
        ) : (
          selfiePreview && (
            <div className="om-hud-menu-sections">
              <img
                data-testid="mp-selfie-image"
                src={selfiePreview.dataUrl}
                alt={t(locale, "mp.selfieTitle")}
                className="om-selfie-img"
              />
              <p className="om-small">
                {t(locale, "mp.selfieSavedLocal")}
                {!selfiePreview.withPartner ? ` ${t(locale, "mp.selfieNeedPartnerHint")}` : ""}
              </p>
              <div className="om-hud-menu-row">
                <Button
                  variant="secondary"
                  size="md"
                  data-testid="mp-selfie-share-btn"
                  onClick={props.onShareSelfie}
                >
                  {t(locale, "mp.selfieShare")}
                </Button>
              </div>
            </div>
          )
        )}
      </Dialog>

      {/* Local Saved Keepsakes Dialog */}
      <Dialog
        open={keepsakesOpen}
        onClose={onCloseKeepsakes}
        title={t(locale, "mp.selfieGallery", { count: formatNumber(locale, savedKeepsakes.length) })}
        testId="mp-keepsakes-modal"
        cancelLabel={t(locale, "guestbook.close")}
      >
        <div className="om-keepsake-list">
          {savedKeepsakes.map((ks) => (
            <button
              key={ks.id}
              type="button"
              onClick={() => {
                onCloseKeepsakes();
                props.onOpenSavedKeepsake(ks.mediaId);
              }}
              className="om-keepsake-row"
            >
              <span className="om-small">{ks.museumTitle}</span>
              <span className="om-caption om-tabular">
                {ks.createdAt.slice(0, 10)} · {formatNumber(locale, Math.round(ks.sizeBytes / 1024))} KB
              </span>
            </button>
          ))}
        </div>
      </Dialog>
    </>
  );
});
