import { memo } from "react";
import {
  Armchair,
  BookOpen,
  Camera,
  CircleHelp,
  Compass,
  Hand,
  Heart,
  HeartHandshake,
  Images,
  Maximize,
  Mic,
  MicOff,
  Minimize,
  Music,
  PhoneOff,
  Share2,
  Smile,
} from "lucide-react";
import {
  exitAppFullscreen,
  requestAppFullscreenAndLandscape,
  useFullscreenState,
} from "../mobile/fullscreen.js";
import { FeedbackPreferencesSection } from "../components/FeedbackPreferencesSection.js";
import {
  MUSEUM_EMOTE_IDS,
  type Locale,
  type MuseumEmoteId,
} from "@our-museum/shared";
import {
  Button,
  SegmentedControl,
  Sheet,
  Switch,
  formatNumber,
  t,
} from "@our-museum/ui";
import type { CameraMode, CharacterBase } from "./walkController.js";
import type { GraphicsPreference } from "./qualityTier.js";
import type { MultiplayerClientState } from "../multiplayer/realtimeClient.js";
import type { VoiceClientSnapshot } from "../multiplayer/voiceClient.js";
import type { SavedSelfieKeepsake } from "../multiplayer/selfieCapture.js";

export interface HudMenuSheetProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  onChangeLocale: (next: Locale) => void;
  cameraMode: CameraMode;
  onSelectCameraMode: (next: CameraMode) => void;
  lookSensitivity?: number;
  onChangeLookSensitivity?: (next: number) => void;
  canUsePointerLock: boolean;
  pointerLocked: boolean;
  onRequestPointerLock: () => void;
  muted: boolean;
  onChangeMuted: (nextMuted: boolean) => void;
  audioVolume?: number;
  onChangeAudioVolume?: (nextVolume: number) => void;
  graphicsPreference?: GraphicsPreference;
  onChangeGraphicsPreference?: (next: GraphicsPreference) => void;
  characterBase: CharacterBase;
  onSelectCharacter: (next: CharacterBase) => void;
  onOpenCharacterCustomizer?: () => void;
  hasGuestbook: boolean;
  guestbookCount: number;
  onOpenGuestbook: () => void;
  mpState: MultiplayerClientState | null;
  voiceState?: VoiceClientSnapshot;
  selfieCapturing?: boolean;
  savedKeepsakes?: readonly SavedSelfieKeepsake[];
  onOpenKeepsakes?: () => void;
  onCaptureSelfie?: () => void;
  onRequestFollow?: () => void;
  onStopFollow?: () => void;
  onOpenReactions?: () => void;
  onOpenGuide?: () => void;
  onSendEmote?: (emoteId: MuseumEmoteId) => void;
  onSendHeart?: () => void;
  onSetPtt?: (active: boolean) => void;
  onDisconnectVoice?: () => void;
  onToggleVoiceMute?: () => void;
  onOpenMusic?: () => void;
  onOpenShare?: () => void;
  shareCompactFallbackOnly?: boolean;
}

const REACTION_ITEMS = [
  { id: "wave" as const, labelKey: "mp.emoteWave", Icon: Hand },
  { id: "heart" as const, labelKey: "mp.emoteHeart", Icon: Heart },
  { id: "happy" as const, labelKey: "mp.emoteHappy", Icon: Smile },
  { id: "dance" as const, labelKey: "mp.emoteDance", Icon: Music },
  { id: "sit" as const, labelKey: "mp.emoteSit", Icon: Armchair },
] as const;

/**
 * Unified in-museum Menu Sheet (Section 8.2, R-161, R-162):
 * Desktop side panel / mobile bottom sheet holding secondary controls so the persistent HUD
 * stays minimal (max 4 persistent phone controls: Exit, Mic, Menu, Chat).
 */
export const HudMenuSheet = memo(function HudMenuSheet(props: HudMenuSheetProps) {
  const {
    open,
    onClose,
    locale,
    onChangeLocale,
    cameraMode,
    onSelectCameraMode,
    lookSensitivity = 1.0,
    onChangeLookSensitivity,
    canUsePointerLock,
    pointerLocked,
    onRequestPointerLock,
    muted,
    onChangeMuted,
    audioVolume = 0.35,
    onChangeAudioVolume,
    graphicsPreference = "auto",
    onChangeGraphicsPreference,
    characterBase,
    onSelectCharacter,
    onOpenCharacterCustomizer,
    hasGuestbook,
    guestbookCount,
    onOpenGuestbook,
    mpState,
    voiceState,
    selfieCapturing = false,
    savedKeepsakes = [],
    onOpenKeepsakes,
    onCaptureSelfie,
    onRequestFollow,
    onStopFollow,
    onOpenReactions,
    onOpenGuide,
    onSendEmote,
    onSendHeart,
    onSetPtt,
    onDisconnectVoice,
    onToggleVoiceMute,
    onOpenMusic,
    onOpenShare,
    shareCompactFallbackOnly = false,
  } = props;

  const partner = mpState?.partner ?? null;
  const follow = mpState?.followState ?? null;
  const isFollowActive = Boolean(follow && follow.status !== "idle");
  const fsState = useFullscreenState();

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t(locale, "walk.menuTitle")}
      closeLabel={t(locale, "guestbook.close")}
      testId="hud-menu-sheet"
    >
      <div className="om-hud-menu-sections">
        {/* Shared Music — strictly the VERY FIRST item of the viewer Menu (Spec Section 2) */}
        {onOpenMusic && (
          <section className="om-hud-menu-section">
            <div className="om-hud-menu-row">
              <Button
                variant="secondary"
                size="md"
                data-testid="hud-menu-music-btn"
                leadingIcon={<Music size={20} strokeWidth={1.5} aria-hidden="true" />}
                onClick={() => {
                  onClose();
                  onOpenMusic();
                }}
              >
                {t(locale, "music.title")}
              </Button>
            </div>
          </section>
        )}

        {/* Owner Share item (moved into Menu on compact 320px viewports per Ruling #3) */}
        {onOpenShare && (
          <section
            className={
              shareCompactFallbackOnly
                ? "om-hud-menu-section gal-viewer-share-menu-item gal-viewer-share-menu-item--compact-fallback"
                : "om-hud-menu-section"
            }
          >
            <div className="om-hud-menu-row">
              <Button
                variant="secondary"
                size="md"
                data-testid="hud-menu-share-btn"
                leadingIcon={<Share2 size={16} strokeWidth={1.5} aria-hidden="true" />}
                onClick={() => {
                  onClose();
                  onOpenShare();
                }}
              >
                {t(locale, "viewer.share")}
              </Button>
            </div>
          </section>
        )}

        {/* Language */}
        <section className="om-hud-menu-section">
          <p className="om-caption om-hud-menu-label">{t(locale, "walk.menuSectionLanguage")}</p>
          <SegmentedControl<Locale>
            ariaLabel={t(locale, "walk.menuSectionLanguage")}
            value={locale}
            onChange={onChangeLocale}
            options={[
              { value: "en", label: "EN", testId: "lang-btn-en" },
              { value: "ar", label: "العربية", testId: "lang-btn-ar" },
            ]}
          />
        </section>

        {/* View */}
        <section className="om-hud-menu-section">
          <p className="om-caption om-hud-menu-label">{t(locale, "walk.menuSectionView")}</p>
          <SegmentedControl<CameraMode>
            ariaLabel={t(locale, "walk.menuSectionView")}
            value={cameraMode}
            onChange={onSelectCameraMode}
            options={[
              { value: "first", label: t(locale, "walk.viewFirstShort"), testId: "hud-view-first" },
              { value: "third", label: t(locale, "walk.viewThirdShort"), testId: "hud-view-third" },
            ]}
          />
          {onChangeLookSensitivity && (
            <label className="om-hud-volume-row">
              <span className="om-small">
                {t(locale, "walk.lookSensitivityLabel")} ({Math.round(lookSensitivity * 100)}%)
              </span>
              <input
                type="range"
                min={50}
                max={200}
                step={5}
                value={Math.round(lookSensitivity * 100)}
                aria-label={t(locale, "walk.lookSensitivityLabel")}
                data-testid="hud-look-sensitivity"
                className="om-hud-volume-slider"
                onChange={(e) => {
                  const pct = Number(e.target.value);
                  onChangeLookSensitivity(Math.max(0.5, Math.min(2.0, pct / 100)));
                }}
              />
            </label>
          )}
          {canUsePointerLock && (
            <div className="om-hud-menu-row">
              <Button
                variant="secondary"
                size="md"
                onClick={() => {
                  onClose();
                  onRequestPointerLock();
                }}
              >
                {pointerLocked ? t(locale, "walk.mouseLocked") : t(locale, "walk.lockMouse")}
              </Button>
            </div>
          )}
          {fsState.canFullscreen && (
            <div className="om-hud-menu-row">
              <Button
                variant="secondary"
                size="md"
                data-testid="hud-menu-fullscreen-btn"
                leadingIcon={
                  fsState.isFullscreen ? (
                    <Minimize size={16} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <Maximize size={16} strokeWidth={1.5} aria-hidden="true" />
                  )
                }
                onClick={() => {
                  if (fsState.isFullscreen) {
                    void exitAppFullscreen();
                  } else {
                    void requestAppFullscreenAndLandscape();
                  }
                  onClose();
                }}
              >
                {fsState.isFullscreen
                  ? t(locale, "welcome.exitFullscreen")
                  : t(locale, "welcome.enterFullscreen")}
              </Button>
            </div>
          )}
        </section>

        {/* Sound */}
        <section className="om-hud-menu-section">
          <p className="om-caption om-hud-menu-label">{t(locale, "walk.menuSectionSound")}</p>
          <Switch
            checked={!muted}
            onChange={(soundOn) => onChangeMuted(!soundOn)}
            label={t(locale, "walk.soundSwitchLabel")}
            testId="hud-sound-switch"
          />
          {onChangeAudioVolume && (
            <label className="om-hud-volume-row">
              <span className="om-small">{t(locale, "walk.soundVolumeLabel")}</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={muted ? 0 : Math.round(audioVolume * 100)}
                aria-label={t(locale, "walk.soundVolumeLabel")}
                data-testid="hud-sound-volume"
                className="om-hud-volume-slider"
                onChange={(e) => {
                  const pct = Number(e.target.value);
                  onChangeAudioVolume(Math.max(0, Math.min(1, pct / 100)));
                }}
              />
            </label>
          )}
        </section>

        {/* Graphics Quality (Section 1.2: Auto / Smooth / Detailed) */}
        {onChangeGraphicsPreference && (
          <section className="om-hud-menu-section">
            <p className="om-caption om-hud-menu-label">{t(locale, "walk.menuSectionGraphics")}</p>
            <SegmentedControl<GraphicsPreference>
              ariaLabel={t(locale, "walk.menuSectionGraphics")}
              value={graphicsPreference}
              onChange={onChangeGraphicsPreference}
              options={[
                { value: "auto", label: t(locale, "walk.graphicsAuto"), testId: "hud-graphics-auto" },
                { value: "smooth", label: t(locale, "walk.graphicsSmooth"), testId: "hud-graphics-smooth" },
                { value: "detailed", label: t(locale, "walk.graphicsDetailed"), testId: "hud-graphics-detailed" },
              ]}
            />
          </section>
        )}

        {/* Character */}
        <section className="om-hud-menu-section">
          <p className="om-caption om-hud-menu-label">{t(locale, "walk.menuSectionCharacter")}</p>
          <SegmentedControl<CharacterBase>
            ariaLabel={t(locale, "walk.menuSectionCharacter")}
            value={characterBase}
            onChange={onSelectCharacter}
            options={[
              { value: "female", label: t(locale, "walk.charFemaleShort"), testId: "hud-char-female" },
              { value: "male", label: t(locale, "walk.charMaleShort"), testId: "hud-char-male" },
            ]}
          />
          {onOpenCharacterCustomizer && (
            <div className="om-hud-menu-row">
              <Button
                variant="secondary"
                size="md"
                data-testid="hud-customize-character-btn"
                onClick={() => {
                  onClose();
                  onOpenCharacterCustomizer();
                }}
              >
                {t(locale, "avatar.yourCharacter")}
              </Button>
            </div>
          )}
        </section>

        {/* Guestbook */}
        {hasGuestbook && (
          <section className="om-hud-menu-section">
            <p className="om-caption om-hud-menu-label">{t(locale, "walk.menuSectionGuestbook")}</p>
            <div className="om-hud-menu-row">
              <Button
                variant="secondary"
                size="md"
                data-testid="walk-guestbook-btn"
                leadingIcon={<BookOpen size={16} strokeWidth={1.5} />}
                onClick={() => {
                  onClose();
                  onOpenGuestbook();
                }}
              >
                {guestbookCount > 0
                  ? `${t(locale, "guestbook.hudBtn")} (${formatNumber(locale, guestbookCount)})`
                  : t(locale, "guestbook.hudBtn")}
              </Button>
            </div>
          </section>
        )}

        {/* Multiplayer: Photo */}
        {mpState && onCaptureSelfie && (
          <section className="om-hud-menu-section">
            <p className="om-caption om-hud-menu-label">{t(locale, "walk.menuSectionPhoto")}</p>
            <div className="om-hud-menu-row">
              <Button
                variant="secondary"
                size="md"
                data-testid="mp-selfie-btn"
                loading={selfieCapturing}
                disabled={selfieCapturing}
                leadingIcon={<Camera size={16} strokeWidth={1.5} />}
                onClick={() => {
                  onClose();
                  onCaptureSelfie();
                }}
              >
                {selfieCapturing ? t(locale, "mp.selfieCapturing") : t(locale, "mp.selfieBtn")}
              </Button>
              {savedKeepsakes.length > 0 && onOpenKeepsakes && (
                <Button
                  variant="ghost"
                  size="md"
                  data-testid="mp-keepsakes-btn"
                  leadingIcon={<Images size={16} strokeWidth={1.5} />}
                  onClick={() => {
                    onClose();
                    onOpenKeepsakes();
                  }}
                >
                  {t(locale, "mp.selfieGallery", { count: formatNumber(locale, savedKeepsakes.length) })}
                </Button>
              )}
            </div>
          </section>
        )}

        {/* Multiplayer: Together (Follow-Me + Voice Push-to-Talk & Leave) */}
        {mpState && (
          <section className="om-hud-menu-section">
            <p className="om-caption om-hud-menu-label">{t(locale, "walk.menuSectionTogether")}</p>
            {partner && !isFollowActive && onRequestFollow && (
              <div className="om-hud-menu-row">
                <Button
                  variant="secondary"
                  size="md"
                  data-testid="mp-follow-invite-btn"
                  leadingIcon={<Compass size={16} strokeWidth={1.5} />}
                  onClick={() => {
                    onRequestFollow();
                    onClose();
                  }}
                >
                  {t(locale, "mp.followInviteBtn")}
                </Button>
              </div>
            )}
            {isFollowActive && onStopFollow && (
              <div className="om-hud-menu-row">
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    onStopFollow();
                    onClose();
                  }}
                >
                  {follow?.status === "pending" ? t(locale, "mp.followCancelBtn") : t(locale, "mp.followStop")}
                </Button>
              </div>
            )}
            {voiceState?.status === "connected" && (
              <div className="om-hud-menu-row">
                {onToggleVoiceMute && (
                  <Button
                    variant="secondary"
                    size="md"
                    leadingIcon={
                      voiceState.muted ? (
                        <MicOff size={16} strokeWidth={1.5} />
                      ) : (
                        <Mic size={16} strokeWidth={1.5} />
                      )
                    }
                    onClick={onToggleVoiceMute}
                  >
                    {voiceState.muted ? t(locale, "mp.voiceUnmuteBtn") : t(locale, "mp.voiceMuteBtn")}
                  </Button>
                )}
                {onSetPtt && (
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
                      onSetPtt(true);
                    }}
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      onSetPtt(false);
                    }}
                    onPointerCancel={() => onSetPtt(false)}
                    onLostPointerCapture={() => onSetPtt(false)}
                    className={`om-btn om-btn--md ${voiceState.pttActive ? "om-btn--primary" : "om-btn--secondary"}`}
                  >
                    <Mic size={16} strokeWidth={1.5} aria-hidden="true" />
                    <span>
                      {voiceState.pttActive ? t(locale, "mp.voicePttActive") : t(locale, "mp.voicePttBtn")}
                    </span>
                  </button>
                )}
                {onDisconnectVoice && (
                  <Button
                    variant="ghost"
                    size="md"
                    data-testid="mp-voice-leave-btn"
                    leadingIcon={<PhoneOff size={16} strokeWidth={1.5} />}
                    onClick={() => {
                      onDisconnectVoice();
                      onClose();
                    }}
                  >
                    {t(locale, "mp.voiceDisconnect")}
                  </Button>
                )}
              </div>
            )}
          </section>
        )}

        {/* Reactions (Section 8.3: compact Reactions sheet trigger + existing multiplayer quick actions) */}
        {(onOpenReactions || (mpState && onSendEmote)) && (
          <section className="om-hud-menu-section">
            <p className="om-caption om-hud-menu-label">{t(locale, "emote.reactionsBtn")}</p>
            {onOpenReactions && (
              <div className="om-hud-menu-row">
                <Button
                  variant="secondary"
                  size="md"
                  data-testid="hud-open-reactions-btn"
                  leadingIcon={<Hand size={16} strokeWidth={1.5} />}
                  onClick={() => {
                    onClose();
                    onOpenReactions();
                  }}
                >
                  {t(locale, "emote.reactionsBtn")}
                </Button>
              </div>
            )}
            {mpState && onSendEmote && (
              <div data-testid="mp-emote-wheel" className="om-reactions-grid">
                {REACTION_ITEMS.filter((item) => MUSEUM_EMOTE_IDS.includes(item.id)).map(
                  ({ id, labelKey, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      data-testid={`mp-emote-${id}`}
                      className="om-reaction-tile"
                      onClick={() => {
                        onSendEmote(id);
                        onClose();
                      }}
                    >
                      <Icon size={20} strokeWidth={1.5} aria-hidden="true" />
                      <span>{t(locale, labelKey)}</span>
                    </button>
                  ),
                )}
                {onSendHeart && (
                  <button
                    type="button"
                    data-testid="mp-quick-heart-btn"
                    className="om-reaction-tile"
                    onClick={() => {
                      onSendHeart();
                      onClose();
                    }}
                  >
                    <HeartHandshake size={20} strokeWidth={1.5} aria-hidden="true" />
                    <span>{t(locale, "mp.quickHeart")}</span>
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        {/* Phase 10 — Feedback Preferences (Section 3.3, separate from gallery sound/voice) */}
        <section className="om-hud-menu-section">
          <FeedbackPreferencesSection locale={locale} testIdPrefix="menu-feedback" />
        </section>

        {/* Phase 10 — Reopenable Walk Guide (Section 2.5, zero new persistent HUD buttons) */}
        {onOpenGuide && (
          <section className="om-hud-menu-section">
            <div className="om-hud-menu-row">
              <Button
                variant="secondary"
                size="md"
                data-testid="hud-menu-guide-btn"
                leadingIcon={<CircleHelp size={16} strokeWidth={1.5} />}
                onClick={() => {
                  onClose();
                  onOpenGuide();
                }}
              >
                {t(locale, "guide.title")}
              </Button>
            </div>
          </section>
        )}
      </div>
    </Sheet>
  );
});
