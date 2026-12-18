import { useEffect, useRef, useState } from "react";
import type { Locale } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import {
  ALL_FRAME_STYLE_KEYS,
  FRAME_STYLE_CATALOG,
  resolveFrameStyleKey,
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
      <div
        data-testid="artwork-inspector-empty"
        className="rounded-3xl p-5 text-center text-xs sm:text-sm"
        style={{
          background: "var(--om-surface)",
          border: "1px solid var(--om-border-soft)",
          color: "var(--om-ink-muted)",
        }}
      >
        🎨 {t(locale, "creator.inspectorEmpty")}
      </div>
    );
  }

  const activeFrameKey = resolveFrameStyleKey(artwork.frameStyleId) ?? "wood";
  const currentCaption =
    (locale === "ar" ? artwork.caption?.ar ?? artwork.caption?.en : artwork.caption?.en ?? artwork.caption?.ar) ??
    "";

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

  return (
    <div
      data-testid="artwork-inspector"
      className="rounded-3xl p-4 flex flex-col gap-4"
      style={{
        background: "var(--om-surface)",
        border: "1px solid var(--om-border-soft)",
        boxShadow: "var(--om-shadow-card)",
      }}
    >
      <div className="flex items-center gap-3">
        <div
          className="w-16 h-16 rounded-2xl overflow-hidden shrink-0 flex items-center justify-center border"
          style={{
            background: artwork.dominantHex,
            borderColor: "var(--om-border-soft)",
          }}
        >
          {thumbUrl ? (
            <img src={thumbUrl} alt={artwork.fileName} className="w-full h-full object-cover" />
          ) : (
            <span aria-hidden="true">{artwork.kind === "video" ? "🎬" : "🖼️"}</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--om-primary-deep)" }}>
            {t(locale, "creator.inspectorTitle")}
          </div>
          <div className="text-sm font-bold truncate" style={{ color: "var(--om-ink)" }}>
            {artwork.fileName}
          </div>
          <div className="text-[11px]" style={{ color: "var(--om-ink-muted)" }}>
            {artwork.width}×{artwork.height}
            {artwork.takenAt ? ` · ${artwork.takenAt}` : ""}
          </div>
        </div>
      </div>

      {/* Caption editor */}
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
          {t(locale, "creator.captionLabel")}
        </span>
        <textarea
          rows={2}
          maxLength={300}
          data-testid="inspector-caption-input"
          value={currentCaption}
          onChange={(e) => onChangeCaption(artwork.id, e.target.value)}
          placeholder={t(locale, "creator.captionPlaceholder")}
          className="w-full rounded-2xl p-3 text-sm border outline-none focus:ring-2"
          style={{
            background: "#ffffff",
            borderColor: "var(--om-border-soft)",
            color: "var(--om-ink)",
          }}
        />
      </label>

      {/* Frame style selector — all 6 Phase 3 data-driven frame styles */}
      <div className="flex flex-col gap-2">
        <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
          {t(locale, "creator.frameStyleLabel")}
        </span>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {ALL_FRAME_STYLE_KEYS.map((key) => {
            const def = FRAME_STYLE_CATALOG[key];
            const isSelected = activeFrameKey === key;
            const label = locale === "ar" ? def.label.ar ?? def.label.en : def.label.en;
            return (
              <button
                key={key}
                type="button"
                data-testid={`frame-style-btn-${key}`}
                aria-pressed={isSelected}
                onClick={() => onChangeFrameStyle(artwork.id, def.id)}
                className="min-h-[44px] rounded-2xl px-2.5 py-2 text-xs font-bold flex items-center gap-2 border transition-all"
                style={{
                  background: isSelected ? "var(--om-secondary)" : "#ffffff",
                  borderColor: isSelected ? "var(--om-primary-deep)" : "var(--om-border-soft)",
                  color: "var(--om-ink)",
                }}
              >
                <span
                  className="w-4 h-4 rounded-md shrink-0 border"
                  style={{
                    background: def.hasOuterBars ? def.frameColor : "transparent",
                    borderColor: def.hasOuterBars ? "rgba(0,0,0,0.18)" : "var(--om-ink-muted)",
                    borderStyle: def.hasOuterBars ? "solid" : "dashed",
                  }}
                  aria-hidden="true"
                />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Favorite toggle (featured in Main Hall) */}
      <label className="flex items-center gap-2.5 min-h-[44px] cursor-pointer text-xs sm:text-sm font-semibold">
        <input
          type="checkbox"
          data-testid="inspector-favorite-toggle"
          checked={Boolean(artwork.isFavorite)}
          onChange={() => onToggleFavorite(artwork.id)}
          className="w-4 h-4 accent-pink-500"
        />
        <span>♥ {t(locale, "creator.favoriteToggle")}</span>
      </label>

      {/* Basic per-picture Voice Note recorder */}
      <div
        data-testid="inspector-voice-section"
        className="rounded-2xl p-3 flex flex-col gap-2"
        style={{
          background: "var(--om-surface-soft)",
          border: "1px solid var(--om-border-soft)",
        }}
      >
        <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
          🎙️ {t(locale, "creator.voiceNoteTitle")}
        </span>

        {!voiceSupported ? (
          <p className="text-xs m-0" data-testid="voice-unsupported-msg" style={{ color: "var(--om-ink-muted)" }}>
            {t(locale, "creator.voiceUnsupported")}
          </p>
        ) : (
          <>
            {voiceNote && voicePlaybackUrl && !isRecording && (
              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold" style={{ color: "var(--om-mint-text)" }}>
                  ✓ {t(locale, "creator.voiceDuration", { sec: voiceNote.durationSec })}
                </span>
                <audio controls src={voicePlaybackUrl} data-testid="voice-playback-audio" className="w-full h-9" />
              </div>
            )}

            {isRecording && (
              <span className="text-xs font-bold" style={{ color: "#be123c" }}>
                ● {t(locale, "creator.voiceRecordingActive")}
              </span>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {!isRecording ? (
                <button
                  type="button"
                  data-testid="voice-record-btn"
                  onClick={() => void handleStartRecording()}
                  className="min-h-[44px] rounded-full px-4 text-xs font-bold text-white"
                  style={{ background: "var(--om-primary-deep)" }}
                >
                  {voiceNote ? t(locale, "creator.voiceReplace") : t(locale, "creator.voiceRecord")}
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="voice-stop-btn"
                  onClick={() => void handleStopRecording()}
                  className="min-h-[44px] rounded-full px-4 text-xs font-bold text-white"
                  style={{ background: "#be123c" }}
                >
                  {t(locale, "creator.voiceStop")}
                </button>
              )}

              {voiceNote && !isRecording && (
                <button
                  type="button"
                  data-testid="voice-delete-btn"
                  onClick={() => onDeleteVoiceNote(artwork.id)}
                  className="min-h-[44px] rounded-full px-3.5 text-xs font-bold border"
                  style={{
                    background: "#ffffff",
                    borderColor: "#fda4af",
                    color: "#9f1239",
                  }}
                >
                  {t(locale, "creator.voiceDelete")}
                </button>
              )}
            </div>
          </>
        )}

        {voiceError && (
          <p className="text-xs m-0 font-semibold" data-testid="voice-error-msg" style={{ color: "#9f1239" }}>
            {voiceError === "save_failed"
              ? t(locale, "creator.voiceSaveFailed")
              : voiceError === "permission_denied"
                ? t(locale, "creator.voicePermissionDenied")
                : voiceError === "not_found"
                  ? t(locale, "creator.voiceNotFound")
                  : voiceError === "unsupported"
                    ? t(locale, "creator.voiceUnsupported")
                    : t(locale, "creator.voiceFailed")}
          </p>
        )}
      </div>

      {/* Slot & deletion actions */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {artwork.slotId && (
          <button
            type="button"
            data-testid="inspector-move-tray-btn"
            onClick={() => onMoveToTray(artwork.id)}
            className="flex-1 min-h-[44px] rounded-full px-3 text-xs font-bold border"
            style={{
              background: "#ffffff",
              borderColor: "var(--om-border-soft)",
              color: "var(--om-ink)",
            }}
          >
            {t(locale, "creator.removeFromWall")}
          </button>
        )}
        <button
          type="button"
          data-testid="inspector-delete-btn"
          onClick={() => onDeleteArtwork(artwork.id)}
          className="flex-1 min-h-[44px] rounded-full px-3 text-xs font-bold border"
          style={{
            background: "#fff1f2",
            borderColor: "#fda4af",
            color: "#9f1239",
          }}
        >
          {t(locale, "creator.deleteArtwork")}
        </button>
      </div>
    </div>
  );
}
