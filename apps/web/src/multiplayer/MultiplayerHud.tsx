import { memo, useEffect, useRef, useState } from "react";
import {
  MUSEUM_EMOTE_IDS,
  MUSEUM_RT_CHAT_MAX_LENGTH,
  type Locale,
  type MuseumEmoteId,
} from "@our-museum/shared";
import { t } from "@our-museum/ui";
import type { MultiplayerClientState } from "./realtimeClient.js";
import type { VoiceClientSnapshot } from "./voiceClient.js";
import type { SavedSelfieKeepsake } from "./selfieCapture.js";

export interface MultiplayerHudProps {
  locale: Locale;
  debugMode: boolean;
  mpState: MultiplayerClientState;
  voiceState: VoiceClientSnapshot;
  selfieCapturing: boolean;
  selfiePreview: { dataUrl: string; blob: Blob; withPartner: boolean } | null;
  selfieError: boolean;
  savedKeepsakes: readonly SavedSelfieKeepsake[];
  onConnectVoice: () => void;
  onToggleVoiceMute: () => void;
  onSetPtt: (active: boolean) => void;
  onDisconnectVoice: () => void;
  onUnlockVoiceAudio: () => void;
  onSendChat: (text: string) => void;
  onSendEmote: (emoteId: MuseumEmoteId) => void;
  onSendHeart: () => void;
  onRequestFollow: () => void;
  onRespondFollow: (accept: boolean) => void;
  onStopFollow: () => void;
  onFaceLeader: () => void;
  onLookAtPointedArtwork: (artworkId: string) => void;
  onOpenPointedArtwork: (artworkId: string) => void;
  onClearPointedArtwork: () => void;
  onCaptureSelfie: () => void;
  onCloseSelfiePreview: () => void;
  onDownloadSelfie: () => void;
  onShareSelfie: () => void;
  onOpenSavedKeepsake: (mediaId: string) => void;
}

const EMOTE_META = [
  { id: "wave", icon: "👋", labelKey: "mp.emoteWave" },
  { id: "heart", icon: "💖", labelKey: "mp.emoteHeart" },
  { id: "happy", icon: "✨", labelKey: "mp.emoteHappy" },
  { id: "dance", icon: "💃", labelKey: "mp.emoteDance" },
  { id: "sit", icon: "🪑", labelKey: "mp.emoteSit" },
] as const;

export const MultiplayerHud = memo(function MultiplayerHud(props: MultiplayerHudProps) {
  const {
    locale,
    debugMode,
    mpState,
    voiceState,
    selfieCapturing,
    selfiePreview,
    selfieError,
    savedKeepsakes,
  } = props;
  const onSetPttRef = useRef(props.onSetPtt);
  onSetPttRef.current = props.onSetPtt;

  const [chatOpen, setChatOpen] = useState(false);
  const [emoteOpen, setEmoteOpen] = useState(false);
  const [keepsakesOpen, setKeepsakesOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState("");
  const [lastReadChatCount, setLastReadChatCount] = useState(0);
  const [heartFlash, setHeartFlash] = useState<{ text: string; nonce: number } | null>(null);
  const [emoteFlash, setEmoteFlash] = useState<{ text: string; nonce: number } | null>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);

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
      text: `❤️ ${mpState.lastHeart.senderName}`,
      nonce: mpState.lastHeart.nonce,
    });
    const timer = window.setTimeout(() => setHeartFlash(null), 2200);
    return () => window.clearTimeout(timer);
  }, [mpState.lastHeart]);

  useEffect(() => {
    if (!mpState.lastEmote) return;
    const found = EMOTE_META.find((e) => e.id === mpState.lastEmote?.emoteId);
    setEmoteFlash({
      text: `${found?.icon ?? "✨"} ${mpState.lastEmote.senderName}`,
      nonce: mpState.lastEmote.nonce,
    });
    const timer = window.setTimeout(() => setEmoteFlash(null), 2800);
    return () => window.clearTimeout(timer);
  }, [mpState.lastEmote]);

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

  // Keyboard Push-to-Talk (`Space` hold when connected to voice and not typing in chat)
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
      if (e.code === "Space") {
        onSetPttRef.current(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [voiceState.status]);

  const dir = locale === "ar" ? "rtl" : "ltr";
  const partner = mpState.partner;
  const extraVisitorCount = Math.max(0, mpState.remotePlayers.length - 1);
  const follow = mpState.followState;
  const isLeader = follow.leaderParticipantId
    ? follow.leaderParticipantId === mpState.selfParticipantId
    : follow.leaderRole === mpState.selfRole;
  const isFollower = follow.followerParticipantId
    ? follow.followerParticipantId === mpState.selfParticipantId
    : follow.followerRole === mpState.selfRole;

  const pillBg = {
    background: "rgba(255, 250, 248, 0.90)",
    border: "1px solid var(--om-border-soft)",
    boxShadow: "var(--om-shadow-card)",
    color: "var(--om-ink)",
  } as const;

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatDraft.trim();
    if (!trimmed) return;
    props.onSendChat(trimmed);
    setChatDraft("");
  };

  const presenceText =
    mpState.status === "revoked"
      ? t(locale, "mp.disconnectedRevoked")
      : mpState.status === "deleted"
        ? t(locale, "mp.disconnectedDeleted")
        : mpState.status === "room_full"
          ? t(locale, "mp.disconnectedRoomFull")
          : mpState.status === "connecting"
            ? t(locale, "mp.connecting")
            : mpState.status === "reconnecting"
              ? t(locale, "mp.reconnecting")
              : partner
                ? `${t(locale, "mp.partnerHere", { name: partner.displayName })} · ${partner.cameraMode === "first" ? "1P" : "3P"}${extraVisitorCount > 0 ? ` (+${extraVisitorCount})` : ""}`
                : t(locale, "mp.waitingPartner");

  const voiceNoticeKey =
    voiceState.status === "permission_denied"
      ? "mp.voicePermDenied"
      : voiceState.status === "quota_exceeded"
        ? "mp.voiceQuota"
        : voiceState.status === "unavailable" || voiceState.status === "failed"
          ? "mp.voiceUnavailable"
          : null;

  return (
    <div dir={dir} className="pointer-events-none fixed inset-0 z-30">
      {/* Top-center subtle Partner Presence & Tour Banner */}
      <div
        className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 max-w-[92vw]"
        style={{ top: "max(60px, calc(env(safe-area-inset-top) + 52px))" }}
      >
        <div
          data-testid="mp-presence-pill"
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-bold backdrop-blur-md"
          style={{
            ...pillBg,
            background:
              mpState.status === "revoked" || mpState.status === "deleted"
                ? "rgba(255, 228, 230, 0.96)"
                : pillBg.background,
          }}
        >
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{
              background:
                mpState.status === "connected" && partner
                  ? "#10b981"
                  : mpState.status === "connected"
                    ? "#f59e0b"
                    : mpState.status === "revoked" || mpState.status === "deleted"
                      ? "#e11d48"
                      : "#94a3b8",
            }}
          />
          <span className="truncate max-w-[230px] sm:max-w-[340px]">{presenceText}</span>
          {debugMode && mpState.rttMs !== null && (
            <span className="text-[10px] opacity-70">{mpState.rttMs}ms</span>
          )}
        </div>

        {/* Incoming Follow-Me invitation */}
        {follow.status === "pending" && isFollower && (
          <div
            data-testid="mp-follow-invite-banner"
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-2xl px-3.5 py-2 text-xs font-bold backdrop-blur-md"
            style={{ ...pillBg, background: "rgba(255, 241, 245, 0.96)" }}
          >
            <span>
              {t(locale, "mp.followInviteTitle", {
                name: partner?.displayName ?? "Partner",
              })}
            </span>
            <button
              type="button"
              data-testid="mp-follow-accept-btn"
              onClick={() => props.onRespondFollow(true)}
              className="min-h-[44px] rounded-full px-3.5 text-xs font-bold text-white"
              style={{ background: "var(--om-primary-deep)" }}
            >
              {t(locale, "mp.followAccept")}
            </button>
            <button
              type="button"
              data-testid="mp-follow-decline-btn"
              onClick={() => props.onRespondFollow(false)}
              className="min-h-[44px] rounded-full px-3 text-xs font-bold border bg-white"
              style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
            >
              {t(locale, "mp.followDecline")}
            </button>
          </div>
        )}

        {/* Active / Pending outgoing Follow-Me pill */}
        {(follow.status === "active" || (follow.status === "pending" && isLeader)) && (
          <div
            data-testid="mp-follow-active-pill"
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold backdrop-blur-md"
            style={{
              background: "rgba(214, 245, 227, 0.94)",
              color: "#065f46",
              border: "1px solid #6ee7b7",
            }}
          >
            <span>
              {follow.status === "pending"
                ? t(locale, "mp.followPendingOut")
                : isLeader
                  ? `🧭 ${t(locale, "mp.followLeading")}`
                  : `🧭 ${t(locale, "mp.followFollowing", { name: partner?.displayName ?? "Partner" })}`}
            </span>
            {follow.status === "active" && isFollower && (
              <button
                type="button"
                data-testid="mp-follow-face-btn"
                onClick={props.onFaceLeader}
                className="min-h-[36px] rounded-full px-2.5 text-xs font-bold bg-white/90"
                style={{ color: "#065f46" }}
              >
                {t(locale, "mp.followFaceLeader", { name: partner?.displayName ?? "Partner" })}
              </button>
            )}
            <button
              type="button"
              data-testid="mp-follow-stop-btn"
              onClick={props.onStopFollow}
              className="min-h-[36px] rounded-full px-2.5 text-xs font-bold bg-white/90"
              style={{ color: "#9f1239" }}
            >
              {follow.status === "pending"
                ? t(locale, "mp.followCancelBtn")
                : t(locale, "mp.followStop")}
            </button>
          </div>
        )}

        {/* Point-at-Artwork non-forced banner */}
        {mpState.pointedArtwork && (
          <div
            data-testid="mp-pointer-banner"
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold backdrop-blur-md"
            style={{
              background: "rgba(255, 241, 242, 0.95)",
              border: "1px solid #fda4af",
              color: "#9f1239",
            }}
          >
            <span>
              👆 {t(locale, "mp.pointBanner", { name: mpState.pointedArtwork.senderName })}
            </span>
            <button
              type="button"
              data-testid="mp-pointer-look-btn"
              onClick={() => props.onLookAtPointedArtwork(mpState.pointedArtwork!.artworkId)}
              className="min-h-[36px] rounded-full px-2.5 text-xs font-bold text-white"
              style={{ background: "var(--om-primary-deep)" }}
            >
              {t(locale, "mp.pointLookBtn")}
            </button>
            <button
              type="button"
              data-testid="mp-pointer-open-btn"
              onClick={() => props.onOpenPointedArtwork(mpState.pointedArtwork!.artworkId)}
              className="min-h-[36px] rounded-full px-2.5 text-xs font-bold bg-white"
              style={{ color: "#9f1239" }}
            >
              {t(locale, "mp.pointOpenBtn")}
            </button>
            <button
              type="button"
              data-testid="mp-pointer-clear-btn"
              aria-label={t(locale, "mp.pointArtworkClear")}
              onClick={props.onClearPointedArtwork}
              className="min-h-[36px] w-8 rounded-full text-xs font-bold bg-white"
              style={{ color: "#9f1239" }}
            >
              ×
            </button>
          </div>
        )}

        {/* Voice iOS/Android speaker-unlock prompt */}
        {voiceState.status === "connected" && !voiceState.canPlaybackAudio && (
          <button
            type="button"
            data-testid="mp-voice-unlock-audio-btn"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={props.onUnlockVoiceAudio}
            className="pointer-events-auto min-h-[44px] rounded-full px-4 text-xs font-bold text-white shadow-md"
            style={{ background: "#059669" }}
          >
            {t(locale, "mp.voiceUnlockAudio")}
          </button>
        )}

        {/* Friendly voice fallback notice (never blocks text chat!) */}
        {voiceNoticeKey && (
          <div
            data-testid="mp-voice-notice"
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto rounded-2xl px-3.5 py-1.5 text-xs font-semibold backdrop-blur-md"
            style={{
              background: "rgba(255, 251, 235, 0.95)",
              border: "1px solid #fcd34d",
              color: "#92400e",
            }}
          >
            {t(locale, voiceNoticeKey)}
          </div>
        )}

        {/* Ephemeral Heart / Emote toast */}
        {(heartFlash || emoteFlash) && (
          <div
            data-testid="mp-reaction-toast"
            className="rounded-full px-3.5 py-1 text-xs font-bold backdrop-blur-md"
            style={{
              background: "rgba(255, 240, 245, 0.95)",
              border: "1px solid var(--om-primary)",
              color: "var(--om-primary-deep)",
            }}
          >
            {heartFlash?.text ?? emoteFlash?.text}
          </div>
        )}
      </div>

      {/* Right-side compact floating Phase 6 action dock (safe-area aware, >= 44px touch targets) */}
      <div
        data-testid="mp-action-dock"
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-auto absolute z-30 flex flex-col items-end gap-2"
        style={{
          top: "50%",
          transform: "translateY(-50%)",
          right: "max(12px, env(safe-area-inset-right))",
        }}
      >
        {/* Voice controls: Connect OR Mute + Push-to-Talk */}
        {voiceState.status !== "connected" ? (
          <button
            type="button"
            data-testid="mp-voice-join-btn"
            onClick={props.onConnectVoice}
            className="min-h-[44px] rounded-full px-3.5 text-xs font-bold backdrop-blur-md inline-flex items-center gap-1.5 transition-transform active:scale-95"
            style={pillBg}
          >
            <span aria-hidden="true">🎙️</span>
            <span>
              {voiceState.status === "connecting"
                ? t(locale, "mp.voiceConnecting")
                : t(locale, "mp.voiceJoin")}
            </span>
          </button>
        ) : (
          <div className="flex flex-col items-end gap-1.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="mp-voice-mute-btn"
                aria-pressed={!voiceState.muted}
                onClick={props.onToggleVoiceMute}
                className="min-h-[44px] rounded-full px-3.5 text-xs font-bold backdrop-blur-md transition-transform active:scale-95"
                style={{
                  ...pillBg,
                  background: voiceState.muted
                    ? "rgba(255, 228, 230, 0.95)"
                    : "rgba(209, 250, 229, 0.95)",
                  color: voiceState.muted ? "#9f1239" : "#065f46",
                }}
              >
                {voiceState.muted
                  ? `🔇 ${t(locale, "mp.voiceUnmuteBtn")}`
                  : `🎙️ ${t(locale, "mp.voiceMuteBtn")}`}
              </button>
              <button
                type="button"
                data-testid="mp-voice-leave-btn"
                aria-label={t(locale, "mp.voiceDisconnect")}
                onClick={props.onDisconnectVoice}
                className="min-h-[44px] w-11 rounded-full text-xs font-bold backdrop-blur-md"
                style={pillBg}
              >
                ✕
              </button>
            </div>
            <button
              type="button"
              data-testid="mp-voice-ptt-btn"
              onPointerDown={(e) => {
                e.stopPropagation();
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // Ignore synthetic pointer capture error
                }
                props.onSetPtt(true);
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                props.onSetPtt(false);
              }}
              onPointerCancel={() => props.onSetPtt(false)}
              onLostPointerCapture={() => props.onSetPtt(false)}
              className="min-h-[44px] rounded-full px-3.5 text-xs font-bold select-none touch-none transition-transform active:scale-95"
              style={{
                background: voiceState.pttActive ? "#059669" : "rgba(32, 22, 38, 0.88)",
                color: "#ffffff",
                border: "1px solid rgba(255,255,255,0.22)",
              }}
            >
              {voiceState.pttActive
                ? `🟢 ${t(locale, "mp.voicePttActive")}`
                : `🎤 ${t(locale, "mp.voicePttBtn")}`}
            </button>
          </div>
        )}

        {/* Chat button (ALWAYS usable even when voice is disconnected/unavailable!) */}
        <button
          type="button"
          data-testid="mp-chat-toggle-btn"
          onClick={() => {
            setEmoteOpen(false);
            setChatOpen((v) => !v);
          }}
          className="relative min-h-[44px] rounded-full px-3.5 text-xs font-bold backdrop-blur-md inline-flex items-center gap-1.5 transition-transform active:scale-95"
          style={pillBg}
        >
          <span aria-hidden="true">💬</span>
          <span>{t(locale, "mp.chatOpen")}</span>
          {unreadCount > 0 && (
            <span
              data-testid="mp-chat-unread-badge"
              className="inline-flex items-center justify-center min-w-[20px] h-5 px-1 rounded-full text-[10px] font-bold text-white"
              style={{ background: "var(--om-primary-deep)" }}
            >
              {unreadCount}
            </span>
          )}
        </button>

        {/* Quick Heart + Emote Wheel */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="mp-quick-heart-btn"
            aria-label={t(locale, "mp.quickHeart")}
            onClick={props.onSendHeart}
            className="min-h-[44px] min-w-[44px] rounded-full text-base font-bold backdrop-blur-md transition-transform active:scale-90"
            style={{ ...pillBg, background: "rgba(255, 232, 239, 0.94)" }}
          >
            ❤️
          </button>
          <button
            type="button"
            data-testid="mp-emote-toggle-btn"
            onClick={() => {
              setChatOpen(false);
              setEmoteOpen((v) => !v);
            }}
            className="min-h-[44px] rounded-full px-3 text-xs font-bold backdrop-blur-md transition-transform active:scale-95"
            style={pillBg}
          >
            ✨ {t(locale, "mp.emoteOpen")}
          </button>
        </div>

        {/* Emote Wheel Popover */}
        {emoteOpen && (
          <div
            data-testid="mp-emote-wheel"
            className="grid grid-cols-3 gap-1.5 rounded-2xl p-2 backdrop-blur-md"
            style={pillBg}
          >
            {EMOTE_META.filter((e) => MUSEUM_EMOTE_IDS.includes(e.id)).map((em) => (
              <button
                key={em.id}
                type="button"
                data-testid={`mp-emote-${em.id}`}
                onClick={() => {
                  props.onSendEmote(em.id);
                  setEmoteOpen(false);
                }}
                className="min-h-[44px] min-w-[60px] rounded-xl px-2 py-1 text-xs font-bold flex flex-col items-center justify-center gap-0.5 hover:bg-pink-50 active:scale-95"
                style={{ color: "var(--om-ink)" }}
              >
                <span className="text-base" aria-hidden="true">
                  {em.icon}
                </span>
                <span className="text-[10px]">{t(locale, em.labelKey)}</span>
              </button>
            ))}
          </div>
        )}

        {/* Follow-Me Tour button (shown when partner is connected and idle) */}
        {partner && follow.status === "idle" && (
          <button
            type="button"
            data-testid="mp-follow-invite-btn"
            onClick={props.onRequestFollow}
            className="min-h-[44px] rounded-full px-3.5 text-xs font-bold backdrop-blur-md inline-flex items-center gap-1.5 transition-transform active:scale-95"
            style={pillBg}
          >
            <span aria-hidden="true">🧭</span>
            <span>{t(locale, "mp.followInviteBtn")}</span>
          </button>
        )}

        {/* Selfie Together button */}
        <button
          type="button"
          data-testid="mp-selfie-btn"
          disabled={selfieCapturing}
          onClick={props.onCaptureSelfie}
          className="min-h-[44px] rounded-full px-3.5 text-xs font-bold backdrop-blur-md inline-flex items-center gap-1.5 transition-transform active:scale-95 disabled:opacity-60"
          style={pillBg}
        >
          <span aria-hidden="true">📸</span>
          <span>
            {selfieCapturing ? t(locale, "mp.selfieCapturing") : t(locale, "mp.selfieBtn")}
          </span>
        </button>

        {savedKeepsakes.length > 0 && (
          <button
            type="button"
            data-testid="mp-keepsakes-btn"
            onClick={() => setKeepsakesOpen(true)}
            className="min-h-[38px] rounded-full px-3 text-[11px] font-bold backdrop-blur-md"
            style={pillBg}
          >
            🖼️ {t(locale, "mp.selfieGallery", { count: savedKeepsakes.length })}
          </button>
        )}
      </div>

      {/* Ephemeral Bilingual Gallery Chat Drawer */}
      {chatOpen && (
        <div
          data-testid="mp-chat-panel"
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute z-40 w-[min(92vw,340px)] max-h-[58dvh] rounded-3xl flex flex-col overflow-hidden backdrop-blur-md"
          style={{
            bottom: "max(14px, env(safe-area-inset-bottom))",
            right: "max(14px, env(safe-area-inset-right))",
            background: "rgba(255, 250, 248, 0.96)",
            border: "1px solid var(--om-border-soft)",
            boxShadow: "0 16px 40px rgba(45, 22, 36, 0.24)",
          }}
        >
          <div
            className="flex items-center justify-between px-4 py-2.5 border-b"
            style={{ borderColor: "var(--om-border-soft)" }}
          >
            <strong className="text-sm" style={{ color: "var(--om-ink)" }}>
              💬 {t(locale, "mp.chatTitle")}
            </strong>
            <button
              type="button"
              data-testid="mp-chat-close-btn"
              onClick={() => setChatOpen(false)}
              className="min-h-[36px] px-2.5 rounded-full text-xs font-bold"
              style={{ color: "var(--om-ink-muted)" }}
            >
              {t(locale, "mp.chatClose")}
            </button>
          </div>

          <div
            ref={chatScrollRef}
            data-testid="mp-chat-messages"
            className="flex-1 overflow-y-auto px-3.5 py-3 flex flex-col gap-2 min-h-[120px] max-h-[34dvh]"
          >
            {mpState.chatMessages.length === 0 ? (
              <p className="text-xs text-center my-auto py-4" style={{ color: "var(--om-ink-muted)" }}>
                {t(locale, "mp.chatEmpty")}
              </p>
            ) : (
              mpState.chatMessages.map((m) => {
                const mine = m.senderParticipantId
                  ? m.senderParticipantId === mpState.selfParticipantId
                  : m.senderRole === mpState.selfRole;
                return (
                  <div
                    key={m.id}
                    data-testid="mp-chat-item"
                    className={`flex flex-col max-w-[85%] ${mine ? "self-end items-end" : "self-start items-start"}`}
                  >
                    <span className="text-[10px] font-bold px-1 opacity-70">{m.senderName}</span>
                    <div
                      dir="auto"
                      className="rounded-2xl px-3 py-1.5 text-xs leading-relaxed break-words"
                      style={{
                        background: mine ? "var(--om-primary-deep)" : "#ffffff",
                        color: mine ? "#ffffff" : "var(--om-ink)",
                        border: mine ? "none" : "1px solid var(--om-border-soft)",
                      }}
                    >
                      {m.text}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <form
            onSubmit={handleChatSubmit}
            className="flex items-center gap-1.5 p-2.5 border-t bg-white/80"
            style={{ borderColor: "var(--om-border-soft)" }}
          >
            <input
              type="text"
              dir="auto"
              data-testid="mp-chat-input"
              value={chatDraft}
              maxLength={MUSEUM_RT_CHAT_MAX_LENGTH}
              onChange={(e) => setChatDraft(e.target.value)}
              placeholder={t(locale, "mp.chatPlaceholder")}
              className="flex-1 min-h-[44px] rounded-full px-3.5 text-xs border outline-none bg-white"
              style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
            />
            <button
              type="submit"
              data-testid="mp-chat-send-btn"
              disabled={!chatDraft.trim()}
              className="min-h-[44px] rounded-full px-4 text-xs font-bold text-white disabled:opacity-40"
              style={{ background: "var(--om-primary-deep)" }}
            >
              {t(locale, "mp.chatSend")}
            </button>
          </form>
        </div>
      )}

      {/* Selfie Together Keepsake Preview Modal */}
      {(selfiePreview || selfieError) && (
        <div
          data-testid="mp-selfie-modal"
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(24, 14, 22, 0.72)", backdropFilter: "blur(6px)" }}
        >
          <div
            className="w-full max-w-md rounded-3xl p-4 flex flex-col gap-3"
            style={{ background: "#FFF8FA", border: "1px solid var(--om-border-soft)" }}
          >
            <div className="flex items-center justify-between">
              <strong className="text-sm" style={{ color: "var(--om-ink)" }}>
                {t(locale, "mp.selfieTitle")}
              </strong>
              <button
                type="button"
                data-testid="mp-selfie-close-btn"
                onClick={props.onCloseSelfiePreview}
                className="min-h-[40px] w-10 rounded-full text-sm font-bold"
                style={{ color: "var(--om-ink)" }}
              >
                ×
              </button>
            </div>

            {selfieError ? (
              <p className="text-xs font-semibold text-rose-700 m-0">{t(locale, "mp.selfieError")}</p>
            ) : (
              selfiePreview && (
                <>
                  <img
                    data-testid="mp-selfie-image"
                    src={selfiePreview.dataUrl}
                    alt={t(locale, "mp.selfieTitle")}
                    className="w-full rounded-2xl object-contain max-h-[54dvh] shadow-md"
                  />
                  <div className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 rounded-xl px-3 py-1.5">
                    🔒 {t(locale, "mp.selfieSavedLocal")}
                    {!selfiePreview.withPartner && ` · ${t(locale, "mp.selfieNeedPartnerHint")}`}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-testid="mp-selfie-download-btn"
                      onClick={props.onDownloadSelfie}
                      className="flex-1 min-h-[44px] rounded-full px-4 text-xs font-bold text-white"
                      style={{ background: "var(--om-primary-deep)" }}
                    >
                      {t(locale, "mp.selfieDownload")}
                    </button>
                    <button
                      type="button"
                      data-testid="mp-selfie-share-btn"
                      onClick={props.onShareSelfie}
                      className="flex-1 min-h-[44px] rounded-full px-4 text-xs font-bold border bg-white"
                      style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
                    >
                      {t(locale, "mp.selfieShare")}
                    </button>
                  </div>
                </>
              )
            )}
          </div>
        </div>
      )}

      {/* Local Saved Keepsakes Gallery Modal */}
      {keepsakesOpen && (
        <div
          data-testid="mp-keepsakes-modal"
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(24, 14, 22, 0.72)", backdropFilter: "blur(6px)" }}
        >
          <div
            className="w-full max-w-md rounded-3xl p-4 flex flex-col gap-3 max-h-[75dvh] overflow-y-auto"
            style={{ background: "#FFF8FA", border: "1px solid var(--om-border-soft)" }}
          >
            <div className="flex items-center justify-between">
              <strong className="text-sm" style={{ color: "var(--om-ink)" }}>
                🖼️ {t(locale, "mp.selfieGallery", { count: savedKeepsakes.length })}
              </strong>
              <button
                type="button"
                onClick={() => setKeepsakesOpen(false)}
                className="min-h-[40px] w-10 rounded-full text-sm font-bold"
              >
                ×
              </button>
            </div>
            <div className="flex flex-col gap-2">
              {savedKeepsakes.map((ks) => (
                <button
                  key={ks.id}
                  type="button"
                  onClick={() => {
                    setKeepsakesOpen(false);
                    props.onOpenSavedKeepsake(ks.mediaId);
                  }}
                  className="min-h-[48px] rounded-2xl px-3.5 py-2 text-start border bg-white flex items-center justify-between gap-2"
                  style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
                >
                  <span className="text-xs font-bold truncate">
                    {ks.museumTitle} {ks.withPartner ? "💕" : "📸"}
                  </span>
                  <span className="text-[11px] opacity-70 shrink-0">
                    {ks.createdAt.slice(0, 10)} · {Math.round(ks.sizeBytes / 1024)} KB
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
