import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Film, Image as ImageIcon, Mic, Square, Trash2 } from "lucide-react";
import type { Locale } from "@our-museum/shared";
import {
  Button,
  Checkbox,
  EmptyState,
  InlineAlert,
  Placard,
  RadioCards,
  TextArea,
  formatNumber,
  t,
  type RadioCardOption,
} from "@our-museum/ui";
import {
  ALL_FRAME_STYLE_KEYS,
  FRAME_STYLE_CATALOG,
  resolveFrameStyleKey,
  type FrameStyleKey,
} from "../../artwork/frameStyles.js";
import type {
  CreatorArtworkRecord,
  CreatorVoiceNoteRecord,
} from "../creatorDraft.js";
import {
  VoiceNoteRecorder,
  isVoiceRecordingSupported,
  type RecordedVoiceResult,
  type VoiceRecorderErrorCode,
} from "../voiceRecorder.js";

export interface ArtworkInspectorProps {
  locale: Locale;
  artwork: CreatorArtworkRecord | null;
  artworkIndex?: number;
  voiceNote: CreatorVoiceNoteRecord | null;
  voicePlaybackUrl: string | null;
  thumbUrl: string | null;
  onChangeFrameStyle: (artworkId: string, frameStyleId: string) => void;
  onChangeCaption: (artworkId: string, captionText: string) => void;
  onToggleFavorite: (artworkId: string) => void;
  onSaveVoiceNote: (artworkId: string, recording: RecordedVoiceResult) => Promise<boolean> | boolean;
  onDeleteVoiceNote: (artworkId: string) => void;
  onMoveToTray: (artworkId: string) => void;
  onDeleteArtwork: (artworkId: string) => void;
}

export function ArtworkInspector({
  locale,
  artwork,
  artworkIndex = 1,
  voiceNote,
  voicePlaybackUrl,
  thumbUrl,
  onChangeFrameStyle,
  onChangeCaption,
  onToggleFavorite,
  onSaveVoiceNote,
  onDeleteVoiceNote,
  onMoveToTray,
  onDeleteArtwork,
}: ArtworkInspectorProps) {
  const recorderRef = useRef<VoiceNoteRecorder | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [voiceError, setVoiceError] = useState<VoiceRecorderErrorCode | "save_failed" | null>(null);
  const voiceSupported = isVoiceRecordingSupported();

  // Cancel & release microphone cleanly if selected artwork changes or inspector unmounts
  useEffect(() => {
    setVoiceError(null);
    return () => {
      recorderRef.current?.cancel();
      setIsRecording(false);
    };
  }, [artwork?.id]);

  if (!artwork) {
    return (
      <div className="om-inspector-empty-wrap" data-testid="artwork-inspector-empty">
        <EmptyState
          title={t(locale, "creator.inspectorEmptyTitle")}
          description={t(locale, "creator.inspectorEmpty")}
        />
      </div>
    );
  }

  const activeFrameKey: FrameStyleKey = resolveFrameStyleKey(artwork.frameStyleId) ?? "wood";
  const currentCaption =
    (locale === "ar"
      ? artwork.caption?.ar ?? artwork.caption?.en
      : artwork.caption?.en ?? artwork.caption?.ar) ?? "";

  const paddedNum = String(Math.max(1, artworkIndex)).padStart(2, "0");
  const dimsText = `${formatNumber(locale, artwork.width)}×${formatNumber(locale, artwork.height)}${
    artwork.takenAt ? ` · ${artwork.takenAt}` : ""
  }`;

  const frameOptions: RadioCardOption<FrameStyleKey>[] = ALL_FRAME_STYLE_KEYS.map((key) => {
    const def = FRAME_STYLE_CATALOG[key];
    const label = (locale === "ar" ? def.label.ar ?? def.label.en : def.label.en) ?? key;
    return {
      value: key,
      label,
      testId: `frame-style-btn-${key}`,
      content: (
        <span className="om-frame-card-inner">
          <span
            className={`om-frame-swatch om-frame-swatch--${key}`}
            aria-hidden="true"
          />
          <span className="om-small om-frame-card-label">{label}</span>
        </span>
      ),
    };
  });

  const handleStartRecording = async () => {
    setVoiceError(null);
    const rec = recorderRef.current ?? new VoiceNoteRecorder();
    recorderRef.current = rec;
    const res = await rec.start((autoResult) => {
      setIsRecording(false);
      void Promise.resolve(onSaveVoiceNote(artwork.id, autoResult)).then((saved) => {
        if (!saved) setVoiceError("save_failed");
      });
    });
    if (res.ok) {
      setIsRecording(true);
    } else {
      setIsRecording(false);
      setVoiceError(res.code);
    }
  };

  const handleStopRecording = async () => {
    const rec = recorderRef.current;
    if (!rec) return;
    const res = await rec.stop();
    setIsRecording(false);
    if (res) {
      const saved = await onSaveVoiceNote(artwork.id, res);
      if (!saved) {
        setVoiceError("save_failed");
      }
    } else {
      setVoiceError("recording_failed");
    }
  };

  const thumbVars = { "--om-thumb-bg": artwork.dominantHex } as CSSProperties;

  return (
    <div className="om-inspector" data-testid="artwork-inspector">
      <div className="om-inspector-head">
        <div className="om-inspector-thumb" style={thumbVars}>
          {thumbUrl ? (
            <img
              src={thumbUrl}
              alt={artwork.fileName}
              decoding="async"
              className="om-inspector-thumb-img"
            />
          ) : artwork.kind === "video" ? (
            <Film size={20} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <ImageIcon size={20} strokeWidth={1.5} aria-hidden="true" />
          )}
        </div>
        <div className="om-inspector-head-meta">
          <Placard
            label={t(locale, "creator.inspectorPlacard", { num: paddedNum })}
            title={artwork.fileName}
            subtitle={dimsText}
          />
        </div>
      </div>

      <TextArea
        label={t(locale, "creator.captionLabel")}
        placeholder={t(locale, "creator.captionPlaceholder")}
        value={currentCaption}
        onChange={(e) => onChangeCaption(artwork.id, e.target.value)}
        maxChars={300}
        showCounter
        rows={3}
        data-testid="inspector-caption-input"
      />

      <div className="om-inspector-section">
        <span className="om-field-label">{t(locale, "creator.frameStyleLabel")}</span>
        <RadioCards<FrameStyleKey>
          ariaLabel={t(locale, "creator.frameStyleLabel")}
          value={activeFrameKey}
          onChange={(nextKey) => {
            const def = FRAME_STYLE_CATALOG[nextKey];
            onChangeFrameStyle(artwork.id, def.id);
          }}
          options={frameOptions}
          className="om-frame-grid"
          cardClassName="om-frame-card"
        />
      </div>

      <div className="om-inspector-section om-inspector-divider">
        <Checkbox
          checked={Boolean(artwork.isFavorite)}
          onChange={() => onToggleFavorite(artwork.id)}
          label={t(locale, "creator.favoriteToggle")}
          testId="inspector-favorite-toggle"
        />
      </div>

      <div
        className="om-inspector-section om-inspector-divider"
        data-testid="inspector-voice-section"
      >
        <span className="om-field-label">{t(locale, "creator.voiceNoteTitle")}</span>

        {!voiceSupported ? (
          <p className="om-small om-inspector-muted" data-testid="voice-unsupported-msg">
            {t(locale, "creator.voiceUnsupported")}
          </p>
        ) : (
          <>
            {voiceNote && voicePlaybackUrl && !isRecording && (
              <div className="om-voice-playback">
                <span className="om-small om-voice-ready">
                  {t(locale, "creator.voiceDuration", {
                    sec: formatNumber(locale, voiceNote.durationSec),
                  })}
                </span>
                <audio
                  controls
                  src={voicePlaybackUrl}
                  data-testid="voice-playback-audio"
                  className="om-voice-audio"
                />
              </div>
            )}

            {isRecording && (
              <p className="om-small om-voice-recording" role="status">
                {t(locale, "creator.voiceRecordingActive")}
              </p>
            )}

            <div className="om-inspector-btn-row">
              {!isRecording ? (
                <Button
                  variant="secondary"
                  size="md"
                  leadingIcon={<Mic size={16} strokeWidth={1.5} aria-hidden="true" />}
                  data-testid="voice-record-btn"
                  onClick={() => void handleStartRecording()}
                >
                  {voiceNote ? t(locale, "creator.voiceReplace") : t(locale, "creator.voiceRecord")}
                </Button>
              ) : (
                <Button
                  variant="danger"
                  size="md"
                  leadingIcon={<Square size={16} strokeWidth={1.5} aria-hidden="true" />}
                  data-testid="voice-stop-btn"
                  onClick={() => void handleStopRecording()}
                >
                  {t(locale, "creator.voiceStop")}
                </Button>
              )}

              {voiceNote && !isRecording && (
                <Button
                  variant="danger-secondary"
                  size="md"
                  leadingIcon={<Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />}
                  data-testid="voice-delete-btn"
                  onClick={() => onDeleteVoiceNote(artwork.id)}
                >
                  {t(locale, "creator.voiceDelete")}
                </Button>
              )}
            </div>
          </>
        )}

        {voiceError && (
          <InlineAlert tone="danger" testId="voice-error-msg">
            {voiceError === "save_failed"
              ? t(locale, "creator.voiceSaveFailed")
              : voiceError === "permission_denied"
                ? t(locale, "creator.voicePermissionDenied")
                : voiceError === "not_found"
                  ? t(locale, "creator.voiceNotFound")
                  : voiceError === "unsupported"
                    ? t(locale, "creator.voiceUnsupported")
                    : t(locale, "creator.voiceFailed")}
          </InlineAlert>
        )}
      </div>

      <div className="om-inspector-actions om-inspector-divider">
        {artwork.slotId && (
          <Button
            variant="secondary"
            size="md"
            data-testid="inspector-move-tray-btn"
            onClick={() => onMoveToTray(artwork.id)}
          >
            {t(locale, "creator.removeFromWall")}
          </Button>
        )}
        <Button
          variant="danger-secondary"
          size="md"
          data-testid="inspector-delete-btn"
          onClick={() => onDeleteArtwork(artwork.id)}
        >
          {t(locale, "creator.deleteArtwork")}
        </Button>
      </div>
    </div>
  );
}
