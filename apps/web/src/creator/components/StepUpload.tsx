import { useRef, useState } from "react";
import type { Locale } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import type { CreatorArtworkRecord } from "../creatorDraft.js";
import type { MediaValidationErrorCode } from "../mediaProcessor.js";
import type { StorageErrorCode } from "../storageAdapter.js";

export interface UploadQueueItem {
  queueId: string;
  file: File;
  fileName: string;
  status: "processing" | "error";
  errorCode?: MediaValidationErrorCode | StorageErrorCode;
}

export interface StepUploadProps {
  locale: Locale;
  artworks: readonly CreatorArtworkRecord[];
  queue: readonly UploadQueueItem[];
  duplicateSkippedCount: number;
  thumbUrls: Readonly<Record<string, string>>;
  onAddFiles: (files: FileList | File[]) => void;
  onCancelQueueItem: (queueId: string) => void;
  onRetryQueueItem: (queueId: string) => void;
  onRemoveQueueItem: (queueId: string) => void;
  onRemoveArtwork: (artworkId: string) => void;
}

export function StepUpload({
  locale,
  artworks,
  queue,
  duplicateSkippedCount,
  thumbUrls,
  onAddFiles,
  onCancelQueueItem,
  onRetryQueueItem,
  onRemoveQueueItem,
  onRemoveArtwork,
}: StepUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [draggingOver, setDraggingOver] = useState(false);

  const photoCount = artworks.filter((a) => a.kind === "image").length;
  const videoCount = artworks.filter((a) => a.kind === "video").length;
  const processingCount = queue.filter((q) => q.status === "processing").length;
  const totalInFlightBatch = processingCount + artworks.length;

  return (
    <div className="flex flex-col gap-4" data-testid="step-upload">
      <div className="flex flex-col gap-1">
        <h2 className="text-xl sm:text-2xl font-bold m-0 leading-snug" style={{ color: "var(--om-ink)" }}>
          {t(locale, "creator.uploadHeading")}
        </h2>
        <p className="text-xs sm:text-sm m-0" style={{ color: "var(--om-ink-muted)" }}>
          {t(locale, "creator.uploadPhase5Note")}
        </p>
      </div>

      {/* Privacy & local storage badge */}
      <div
        className="rounded-2xl px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2"
        style={{
          background: "var(--om-mint-soft)",
          color: "var(--om-mint-text)",
        }}
      >
        <span aria-hidden="true">🔒</span>
        <span>{t(locale, "creator.uploadPrivacyBadge")}</span>
      </div>

      {/* Big touch-friendly gallery picker & desktop dropzone */}
      <div
        data-testid="upload-dropzone"
        onDragOver={(e) => {
          e.preventDefault();
          setDraggingOver(true);
        }}
        onDragLeave={() => setDraggingOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDraggingOver(false);
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            onAddFiles(e.dataTransfer.files);
          }
        }}
        className="rounded-3xl p-6 text-center border-2 border-dashed transition-colors flex flex-col items-center justify-center gap-2"
        style={{
          background: draggingOver ? "var(--om-secondary)" : "#ffffff",
          borderColor: draggingOver ? "var(--om-primary-deep)" : "var(--om-primary)",
        }}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
          data-testid="creator-file-input"
          className="sr-only"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onAddFiles(e.target.files);
            }
            // Reset value so re-picking after removal works smoothly
            e.target.value = "";
          }}
        />
        <div className="text-3xl" aria-hidden="true">
          📸🎞️
        </div>
        <button
          type="button"
          data-testid="creator-pick-files-btn"
          onClick={() => inputRef.current?.click()}
          className="min-h-[48px] rounded-full px-6 text-sm sm:text-base font-bold text-white transition-transform active:scale-95"
          style={{ background: "var(--om-primary-deep)" }}
        >
          {t(locale, "creator.uploadDropTitle")}
        </button>
        <span className="text-xs" style={{ color: "var(--om-ink-muted)" }}>
          {t(locale, "creator.uploadDropSubtitle")}
        </span>
      </div>

      {/* Friendly progress hearts while processing */}
      {processingCount > 0 && (
        <div
          data-testid="upload-progress-hearts"
          className="rounded-2xl p-3.5 flex items-center justify-between gap-3"
          style={{
            background: "var(--om-surface-soft)",
            border: "1px solid var(--om-border-soft)",
          }}
        >
          <span className="text-xs sm:text-sm font-bold" style={{ color: "var(--om-primary-deep)" }}>
            💗💗💗{" "}
            {t(locale, "creator.uploadProgressHearts", {
              done: artworks.length,
              total: totalInFlightBatch,
            })}
          </span>
        </div>
      )}

      {/* Duplicate file skip notice */}
      {duplicateSkippedCount > 0 && (
        <div
          data-testid="upload-duplicate-notice"
          className="rounded-2xl px-3.5 py-2.5 text-xs font-semibold"
          style={{
            background: "#fef3c7",
            color: "#92400e",
          }}
        >
          {t(locale, "creator.uploadDuplicateNotice", { count: duplicateSkippedCount })}
        </div>
      )}

      {/* Active queue items (processing or failed with Retry / Cancel) */}
      {queue.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="upload-queue-list">
          {queue.map((item) => (
            <div
              key={item.queueId}
              className="rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2"
              style={{
                background: item.status === "error" ? "#fff1f2" : "#ffffff",
                border:
                  item.status === "error"
                    ? "1px solid #fda4af"
                    : "1px solid var(--om-border-soft)",
              }}
            >
              <div className="flex flex-col min-w-0 flex-1">
                <span className="text-xs sm:text-sm font-bold truncate" style={{ color: "var(--om-ink)" }}>
                  {item.fileName}
                </span>
                <span
                  className="text-xs"
                  style={{ color: item.status === "error" ? "#9f1239" : "var(--om-ink-muted)" }}
                >
                  {item.status === "processing"
                    ? t(locale, "creator.uploadStatusProcessing")
                    : t(
                        locale,
                        `creator.uploadErr.${item.errorCode ?? "DECODE_FAILED"}` as Parameters<
                          typeof t
                        >[1],
                      )}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {item.status === "processing" ? (
                  <button
                    type="button"
                    onClick={() => onCancelQueueItem(item.queueId)}
                    className="min-h-[40px] rounded-full px-3 text-xs font-bold border"
                    style={{
                      background: "#ffffff",
                      borderColor: "var(--om-border-soft)",
                      color: "var(--om-ink)",
                    }}
                  >
                    {t(locale, "creator.uploadCancel")}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      data-testid={`retry-upload-${item.queueId}`}
                      onClick={() => onRetryQueueItem(item.queueId)}
                      className="min-h-[40px] rounded-full px-3 text-xs font-bold text-white"
                      style={{ background: "var(--om-primary-deep)" }}
                    >
                      {t(locale, "creator.uploadRetry")}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveQueueItem(item.queueId)}
                      className="min-h-[40px] rounded-full px-3 text-xs font-bold border"
                      style={{
                        background: "#ffffff",
                        borderColor: "#fda4af",
                        color: "#9f1239",
                      }}
                    >
                      {t(locale, "creator.uploadRemove")}
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Ready artworks thumbnail grid */}
      {artworks.length === 0 ? (
        <p
          data-testid="upload-empty-state"
          className="text-center text-xs sm:text-sm rounded-2xl p-6 m-0"
          style={{
            background: "var(--om-surface-soft)",
            color: "var(--om-ink-muted)",
          }}
        >
          {t(locale, "creator.uploadEmpty")}
        </p>
      ) : (
        <div className="flex flex-col gap-2.5">
          <div className="text-xs sm:text-sm font-bold" style={{ color: "var(--om-ink)" }}>
            {t(locale, "creator.uploadCountSummary", { photos: photoCount, videos: videoCount })}
          </div>
          <div
            data-testid="uploaded-media-grid"
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3"
          >
            {artworks.map((art) => {
              const thumb = thumbUrls[art.mediaId];
              return (
                <div
                  key={art.id}
                  data-testid={`uploaded-item-${art.id}`}
                  className="rounded-2xl overflow-hidden flex flex-col border"
                  style={{
                    background: "#ffffff",
                    borderColor: "var(--om-border-soft)",
                    boxShadow: "var(--om-shadow-card)",
                  }}
                >
                  <div
                    className="relative aspect-square w-full overflow-hidden flex items-center justify-center"
                    style={{ background: art.dominantHex }}
                  >
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={art.fileName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-xl" aria-hidden="true">
                        {art.kind === "video" ? "🎬" : "🖼️"}
                      </span>
                    )}
                    <span
                      className="absolute top-1.5 start-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold"
                      style={{ background: "rgba(35,22,32,0.72)", color: "#ffffff" }}
                    >
                      {art.kind === "video" ? "🎬" : "🖼️"} {art.width}×{art.height}
                    </span>
                  </div>
                  <div className="p-2 flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold truncate" style={{ color: "var(--om-ink)" }}>
                      {art.fileName}
                    </span>
                    <button
                      type="button"
                      data-testid={`remove-uploaded-${art.id}`}
                      onClick={() => onRemoveArtwork(art.id)}
                      aria-label={t(locale, "creator.uploadRemove")}
                      className="min-w-[36px] min-h-[36px] rounded-full text-xs font-bold shrink-0"
                      style={{ background: "var(--om-surface-soft)", color: "#9f1239" }}
                    >
                      ✕
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
