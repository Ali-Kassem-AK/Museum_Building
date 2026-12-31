import { useEffect, useRef, useState } from "react";
import { Film, MoreHorizontal } from "lucide-react";
import type { Locale } from "@our-museum/shared";
import {
  Button,
  EmptyState,
  IconButton,
  ProgressBar,
  formatPlural,
  t,
  useToast,
  type MessageKey,
} from "@our-museum/ui";
import type { CreatorArtworkRecord } from "../creatorDraft.js";
import type { MediaValidationErrorCode } from "../mediaProcessor.js";
import type { StorageErrorCode } from "../storageAdapter.js";
import { useWindowedItems } from "../hooks/useWindowedItems.js";

export interface UploadQueueItem {
  queueId: string;
  file: File;
  fileName: string;
  status: "processing" | "error";
  errorCode?: MediaValidationErrorCode | StorageErrorCode;
}

export interface StepPhotosProps {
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
  onReplaceArtworkMedia?: (
    artworkId: string,
    file: File,
  ) => Promise<{ ok: boolean; errorCode?: string }> | { ok: boolean; errorCode?: string };
}

function DecodedThumb({ src, alt }: { src: string; alt: string }) {
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    let active = true;
    const el = imgRef.current;
    if (!el) return;
    if (el.complete && el.naturalWidth > 0) {
      setLoaded(true);
      return;
    }
    if (typeof el.decode === "function") {
      void el
        .decode()
        .then(() => {
          if (active) setLoaded(true);
        })
        .catch(() => {
          if (active) setLoaded(true);
        });
    }
    return () => {
      active = false;
    };
  }, [src]);

  return (
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className="om-photo-img"
      data-loaded={loaded ? "true" : undefined}
      onLoad={() => setLoaded(true)}
    />
  );
}

/**
 * Step 4: Photos (Section 7.6, 2A.6, R-065, R-135, R-147, R-216, R-239, DL-09, DL-14).
 * Single dashed drop zone, 4:3 thumbnail grid (3-col mobile / 5-col desktop, windowed > 60 items),
 * 2px bottom ProgressBar while uploading, overflow Retry/Remove menu, duplicate notice as Toast,
 * tabular photo/video counter below grid.
 */
export function StepPhotos({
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
  onReplaceArtworkMedia,
}: StepPhotosProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replacingArtworkIdRef = useRef<string | null>(null);
  const gridContainerRef = useRef<HTMLDivElement>(null);
  const { showToast } = useToast();

  const [draggingOver, setDraggingOver] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [recentlyDoneIds, setRecentlyDoneIds] = useState<ReadonlySet<string>>(() => new Set());
  const prevArtworkIdsRef = useRef<Set<string>>(new Set(artworks.map((a) => a.id)));
  const prevDupeRef = useRef<number>(duplicateSkippedCount);

  // Upload-done micro-interaction (Section 3.4): progress line fills, turns success for 600ms, then fades
  useEffect(() => {
    const prev = prevArtworkIdsRef.current;
    const newlyAdded = artworks.filter((a) => !prev.has(a.id)).map((a) => a.id);
    prevArtworkIdsRef.current = new Set(artworks.map((a) => a.id));
    if (newlyAdded.length === 0) return;
    setRecentlyDoneIds((cur) => {
      const next = new Set(cur);
      for (const id of newlyAdded) next.add(id);
      return next;
    });
    const timer = window.setTimeout(() => {
      setRecentlyDoneIds((cur) => {
        const next = new Set(cur);
        for (const id of newlyAdded) next.delete(id);
        return next;
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [artworks]);

  // Fire duplicate skip notice strictly as a Toast (Section 7.6, R-216)
  useEffect(() => {
    if (duplicateSkippedCount > prevDupeRef.current) {
      const delta = duplicateSkippedCount - prevDupeRef.current;
      showToast({
        message: t(locale, "creator.uploadDuplicateNotice", { count: delta }),
      });
    }
    prevDupeRef.current = duplicateSkippedCount;
  }, [duplicateSkippedCount, locale, showToast]);

  // Close overflow menu on outside pointerdown or Escape
  useEffect(() => {
    if (!openMenuId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenuId(null);
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-photo-menu]")) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [openMenuId]);

  const photoCount = artworks.filter((a) => a.kind === "image").length;
  const videoCount = artworks.filter((a) => a.kind === "video").length;
  const windowed = useWindowedItems(artworks.length, gridContainerRef, {
    threshold: 60,
    estimatedRowHeight: 168,
    overscanRows: 3,
  });

  const visibleArtworks = windowed.isWindowed
    ? artworks.slice(windowed.startIndex, windowed.endIndex)
    : artworks;

  const isPrimaryPicker = artworks.length === 0;

  return (
    <div className="om-photos-step" data-testid="step-upload">
      {/* The ONLY dashed border element in the entire app (Section 7.6, R-239) */}
      <div
        data-testid="upload-dropzone"
        data-dragging={draggingOver ? "true" : undefined}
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
        className="om-dropzone"
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          aria-label={t(locale, "creator.uploadDropTitle")}
          accept="image/jpeg,image/png,image/webp,image/avif,image/gif,image/heic,image/heif,video/mp4,video/webm"
          data-testid="creator-file-input"
          className="om-sr-only"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onAddFiles(e.target.files);
            }
            e.target.value = "";
          }}
        />
        <input
          ref={replaceInputRef}
          type="file"
          aria-label={t(locale, "creator.replacePhoto")}
          accept="image/jpeg,image/png,image/webp,image/avif,image/gif,image/heic,image/heif"
          data-testid="photo-replace-input"
          className="om-sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            const targetId = replacingArtworkIdRef.current;
            replacingArtworkIdRef.current = null;
            e.target.value = "";
            if (f && targetId && onReplaceArtworkMedia) {
              void Promise.resolve(onReplaceArtworkMedia(targetId, f)).then((res) => {
                showToast({
                  message: res.ok
                    ? t(locale, "creator.replacePhotoSuccess")
                    : t(locale, "creator.replacePhotoFailed"),
                });
              });
            }
          }}
        />

        <p className="om-body om-dropzone-lead">{t(locale, "creator.uploadDropLead")}</p>

        <Button
          variant={isPrimaryPicker ? "primary" : "secondary"}
          size="lg"
          data-testid="creator-pick-files-btn"
          onClick={() => inputRef.current?.click()}
        >
          {t(locale, "creator.uploadDropTitle")}
        </Button>

        <p className="om-small om-dropzone-hint">{t(locale, "creator.uploadDropSubtitle")}</p>
        <p
          className="om-small om-dropzone-hint"
          data-testid="video-audio-metadata-notice"
        >
          {t(locale, "creator.mediaMetadataNotice")}
        </p>
      </div>

      {/* Active Queue Items (2px bottom ProgressBar while uploading, danger caption + Retry on error) */}
      {queue.length > 0 && (
        <div className="om-photo-grid" data-testid="upload-queue-list">
          {queue.map((item) => {
            const isError = item.status === "error";
            const menuOpen = openMenuId === item.queueId;
            return (
              <div
                key={item.queueId}
                className={isError ? "om-photo-tile om-photo-tile--error" : "om-photo-tile"}
              >
                <div className="om-photo-media om-photo-media--queue">
                  <span className="om-caption om-photo-queue-name">{item.fileName}</span>
                  {!isError && (
                    <div className="om-photo-progress-edge" data-testid="upload-progress-bar">
                      <ProgressBar label={t(locale, "creator.uploadStatusProcessing")} />
                    </div>
                  )}
                </div>

                <div className="om-photo-tile-bar" data-photo-menu>
                  <span
                    className={
                      isError ? "om-caption om-photo-error-text" : "om-caption om-photo-sub-text"
                    }
                  >
                    {isError
                      ? t(
                          locale,
                          `creator.uploadErr.${item.errorCode ?? "DECODE_FAILED"}` as MessageKey,
                        )
                      : t(locale, "creator.uploadStatusProcessing")}
                  </span>

                  <div className="om-photo-menu-anchor">
                    {isError ? (
                      <div className="om-photo-err-actions">
                        <button
                          type="button"
                          className="om-ai-text-btn om-ai-text-btn--accent"
                          data-testid={`retry-upload-${item.queueId}`}
                          onClick={() => onRetryQueueItem(item.queueId)}
                        >
                          {t(locale, "creator.uploadRetry")}
                        </button>
                        <button
                          type="button"
                          className="om-ai-text-btn"
                          onClick={() => onRemoveQueueItem(item.queueId)}
                        >
                          {t(locale, "creator.uploadRemove")}
                        </button>
                      </div>
                    ) : (
                      <>
                        <IconButton
                          icon={<MoreHorizontal size={16} strokeWidth={1.5} aria-hidden="true" />}
                          label={t(locale, "creator.uploadCancel")}
                          onClick={() => setOpenMenuId(menuOpen ? null : item.queueId)}
                        />
                        {menuOpen && (
                          <div className="om-photo-popover" role="menu">
                            <button
                              type="button"
                              role="menuitem"
                              className="om-photo-popover-item"
                              onClick={() => {
                                setOpenMenuId(null);
                                onCancelQueueItem(item.queueId);
                              }}
                            >
                              {t(locale, "creator.uploadCancel")}
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Ready Artworks 4:3 Thumbnail Grid (3-col mobile, 5-col desktop, windowed > 60 items) */}
      {artworks.length === 0 && queue.length === 0 ? (
        <EmptyState
          title={t(locale, "creator.uploadEmptyTitle")}
          description={t(locale, "creator.uploadEmpty")}
          testId="upload-empty-state"
        />
      ) : artworks.length > 0 ? (
        <div ref={gridContainerRef} className="om-photo-grid-wrap">
          {windowed.isWindowed && windowed.paddingTop > 0 && (
            <div style={{ height: `${windowed.paddingTop}px` }} aria-hidden="true" />
          )}
          <div className="om-photo-grid" data-testid="uploaded-media-grid">
            {visibleArtworks.map((art) => {
              const thumb = thumbUrls[art.mediaId];
              const menuOpen = openMenuId === art.id;
              return (
                <div
                  key={art.id}
                  data-testid={`uploaded-item-${art.id}`}
                  className="om-photo-tile"
                >
                  <div
                    className="om-photo-media"
                    style={{ "--om-thumb-bg": art.dominantHex } as React.CSSProperties}
                  >
                    {thumb ? (
                      <DecodedThumb src={thumb} alt={art.fileName} />
                    ) : null}
                    {art.kind === "video" && (
                      <span className="om-photo-video-mark" aria-label={t(locale, "creator.videoKind")}>
                        <Film size={14} strokeWidth={1.5} aria-hidden="true" />
                      </span>
                    )}
                    {recentlyDoneIds.has(art.id) && (
                      <div className="om-photo-progress-edge om-photo-done-bar" aria-hidden="true">
                        <div className="om-progress om-progress--thin">
                          <div className="om-progress-fill" data-state="complete" />
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="om-photo-tile-overflow" data-photo-menu>
                    <button
                      type="button"
                      className="om-photo-overflow-btn"
                      aria-label={t(locale, "creator.uploadItemActions")}
                      aria-expanded={menuOpen}
                      data-testid={`photo-menu-btn-${art.id}`}
                      onClick={() => setOpenMenuId(menuOpen ? null : art.id)}
                    >
                      <span className="om-photo-overflow-glyph" aria-hidden="true">
                        <MoreHorizontal size={16} strokeWidth={1.5} />
                      </span>
                    </button>
                    {menuOpen && (
                      <div className="om-photo-popover" role="menu">
                        {art.kind === "image" && onReplaceArtworkMedia && (
                          <button
                            type="button"
                            role="menuitem"
                            className="om-photo-popover-item"
                            data-testid={`replace-uploaded-${art.id}`}
                            onClick={() => {
                              setOpenMenuId(null);
                              replacingArtworkIdRef.current = art.id;
                              replaceInputRef.current?.click();
                            }}
                          >
                            {t(locale, "creator.replacePhoto")}
                          </button>
                        )}
                        <button
                          type="button"
                          role="menuitem"
                          className="om-photo-popover-item om-photo-popover-item--danger"
                          data-testid={`remove-uploaded-${art.id}`}
                          onClick={() => {
                            setOpenMenuId(null);
                            onRemoveArtwork(art.id);
                          }}
                        >
                          {t(locale, "creator.uploadRemove")}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {windowed.isWindowed && windowed.paddingBottom > 0 && (
            <div style={{ height: `${windowed.paddingBottom}px` }} aria-hidden="true" />
          )}

          <p className="om-small om-tabular om-photo-counter" data-testid="upload-count-summary">
            {formatPlural(locale, photoCount, {
              one: t(locale, "creator.countPhotoOne"),
              other: t(locale, "creator.countPhotoOther"),
            })}{" "}
            ·{" "}
            {formatPlural(locale, videoCount, {
              one: t(locale, "creator.countVideoOne"),
              other: t(locale, "creator.countVideoOther"),
            })}
          </p>
        </div>
      ) : null}
    </div>
  );
}
