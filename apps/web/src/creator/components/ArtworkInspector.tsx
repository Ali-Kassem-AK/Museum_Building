import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Film, Image as ImageIcon, Mic, RefreshCw, Square, Trash2 } from "lucide-react";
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
  onReplaceArtworkMedia?: (
    artworkId: string,
    file: File,
  ) => Promise<{ ok: boolean; errorCode?: string }> | { ok: boolean; errorCode?: string };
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
  onReplaceArtworkMedia,
}: ArtworkInspectorProps) {
  const recorderRef = useRef<VoiceNoteRecorder | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isReplacing, setIsReplacing] = useState(false);
  const [replaceStatus, setReplaceStatus] = useState<"idle" | "success" | "error">("idle");
  const [voiceError, setVoiceError] = useState<VoiceRecorderErrorCode | "save_failed" | null>(null);
  const voiceSupported = isVoiceRecordingSupported();

  // Cancel & release microphone cleanly if selected artwork changes or inspector unmounts
  useEffect(() => {
    setVoiceError(null);
    setReplaceStatus("idle");
    setIsReplacing(false);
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
  const wallMaxEdge = Math.max(artwork.largeWidth, artwork.largeHeight);
  const sourceMaxEdge = Math.max(artwork.width, artwork.height);
  const isLegacyDownscaledPhoto =
    artwork.kind === "image" &&
    (artwork.pipelineVersion ?? 1) < 2 &&
    wallMaxEdge <= 1024 &&
    sourceMaxEdge > 1024;
  const qualitySummary =
    artwork.kind === "image"
      ? artwork.masterWidth && artwork.masterHeight
        ? t(locale, "creator.storedQualityWithMaster", {
            w: formatNumber(locale, artwork.largeWidth),
            h: formatNumber(locale, artwork.largeHeight),
            mw: formatNumber(locale, artwork.masterWidth),
            mh: formatNumber(locale, artwork.masterHeight),
          })
        : t(locale, "creator.storedQualityWallOnly", {
            w: formatNumber(locale, artwork.largeWidth),
            h: formatNumber(locale, artwork.largeHeight),
          })
      : `${formatNumber(locale, artwork.width)}×${formatNumber(locale, artwork.height)}`;
  const dimsText = `${qualitySummary}${artwork.takenAt ? ` · ${artwork.takenAt}` : ""}`;

  const handleReplaceFileSelect = async (file: File) => {
    if (!onReplaceArtworkMedia) return;
    setIsReplacing(true);
    setReplaceStatus("idle");
    try {
      const res = await onReplaceArtworkMedia(artwork.id, file);
      setReplaceStatus(res.ok ? "success" : "error");
    } catch {
      setReplaceStatus("error");
    } finally {
      setIsReplacing(false);
    }
  };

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

            <p
              className="om-small om-inspector-muted"
              data-testid="voice-metadata-notice"
            >
              {t(locale, "creator.mediaMetadataNotice")}
            </p>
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

      {isLegacyDownscaledPhoto && onReplaceArtworkMedia && (
        <InlineAlert tone="info" testId="inspector-legacy-quality-note">
          {t(locale, "creator.legacyPhotoQualityNote", {
            w: formatNumber(locale, artwork.largeWidth),
            h: formatNumber(locale, artwork.largeHeight),
          })}
        </InlineAlert>
      )}

      {replaceStatus === "success" && (
        <InlineAlert tone="info" testId="inspector-replace-success">
          {t(locale, "creator.replacePhotoSuccess")}
        </InlineAlert>
      )}

      {replaceStatus === "error" && (
        <InlineAlert tone="danger" testId="inspector-replace-error">
          {t(locale, "creator.replacePhotoFailed")}
        </InlineAlert>
      )}

      <div className="om-inspector-actions om-inspector-divider">
        {artwork.kind === "image" && onReplaceArtworkMedia && (
          <>
            <input
              ref={replaceInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif,image/gif,image/heic,image/heif"
              aria-label={t(locale, "creator.replacePhoto")}
              data-testid="inspector-replace-input"
              className="om-sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void handleReplaceFileSelect(f);
              }}
            />
            <Button
              variant="secondary"
              size="md"
              disabled={isReplacing}
              leadingIcon={<RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />}
              data-testid="inspector-replace-btn"
              onClick={() => replaceInputRef.current?.click()}
            >
              {isReplacing ? t(locale, "creator.replacingPhoto") : t(locale, "creator.replacePhoto")}
            </Button>
          </>
        )}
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
