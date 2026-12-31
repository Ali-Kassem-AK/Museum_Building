import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  ChevronUp,
  GripVertical,
  MoreHorizontal,
  Plus,
  Search,
} from "lucide-react";
import {
  MUSIC_ARTIST_MAX_LEN,
  MUSIC_TITLE_MAX_LEN,
  formatMusicTime,
  formatUploadMb,
  type Locale,
} from "@our-museum/shared";
import { formatNumber, t, type MessageKey } from "@our-museum/ui";
import { MusicArtworkTile } from "./MusicArtworkTile.js";
import type { MusicUploadBatchProgress, MusicUploadFailureReason } from "./musicApi.js";
import type { PlayableMusicTrack } from "./musicPlayerController.js";

export interface MusicSongListProps {
  locale: Locale;
  mode: "library" | "player";
  isOwner: boolean;
  canControl: boolean;
  songs: readonly PlayableMusicTrack[];
  currentSongId: string | null;
  uploadBatch: MusicUploadBatchProgress | null;
  duplicateCount: number;
  deletedUndoVisible: boolean;
  onAddFiles: (files: FileList | File[]) => void;
  onCancelUpload: () => void;
  onRetryFailedUploads: () => void;
  onTapSong: (songId: string) => void;
  onPlayNext?: (songId: string) => void;
  onRenameSong: (songId: string, title: string, artist: string) => void;
  onReorderSongs: (orderedIds: string[]) => void;
  onDeleteSong: (songId: string) => void;
  onUndoDelete: () => void;
}

const FAILURE_REASON_KEY: Record<MusicUploadFailureReason, MessageKey> = {
  TOO_LARGE: "music.errTooLarge",
  LIMIT_REACHED: "music.errLimitReached",
  UNSUPPORTED: "music.errUnsupported",
  STORAGE_FULL: "music.errStorageFull",
  GENERIC: "music.errGeneric",
};

/**
 * Exact Section 6, 8 & 12 Song List:
 * - Header: "Songs ({count})" 15px 600 + owner "Add songs" with Plus in accent + one-time rights note.
 * - Single batch upload panel above list (no per-file bars) + duplicate notice + collapsed failure list.
 * - Search field when > 8 songs (44px, Search icon, placeholder "Search songs").
 * - 64px rows: 48px art, 12px gap, 15px title, 13px muted artist, 13px tabular duration, 44px ellipsis.
 * - Current song: --mu-current bg, 3px accent start bar, static volume-2 over 60% black square, SR "Now playing".
 * - Owner row menu: Play now, Play next (player mode only), Rename, Move up, Move down, Delete (danger, last).
 * - Long-press 400ms drag-to-reorder with grip-vertical handle.
 * - Rename dialog (Title max 80 required, Artist max 60, Cancel, Save).
 * - Delete undo bar ("Song deleted" + "Undo" for 6 seconds).
 */
export function MusicSongList({
  locale,
  mode,
  isOwner,
  canControl,
  songs,
  currentSongId,
  uploadBatch,
  duplicateCount,
  deletedUndoVisible,
  onAddFiles,
  onCancelUpload,
  onRetryFailedUploads,
  onTapSong,
  onPlayNext,
  onRenameSong,
  onReorderSongs,
  onDeleteSong,
  onUndoDelete,
}: MusicSongListProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top?: number; bottom?: number; left?: number; right?: number } | null>(null);
  const [showFailedList, setShowFailedList] = useState(false);

  // Rename dialog state
  const [renamingSong, setRenamingSong] = useState<PlayableMusicTrack | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [renameArtist, setRenameArtist] = useState("");

  // Long-press 400ms drag-to-reorder state (owner only)
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOrderIds, setDragOrderIds] = useState<string[] | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const dragPointerIdRef = useRef<number | null>(null);
  const dragStartYRef = useRef<number>(0);

  useEffect(() => {
    if (uploadBatch?.phase === "uploading") {
      setShowFailedList(false);
    }
  }, [uploadBatch?.phase]);

  // Close row menu on outside click or Escape
  useEffect(() => {
    if (!openMenuId) return;
    const onDocDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-mu-row-menu]")) return;
      setOpenMenuId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpenMenuId(null);
      }
    };
    document.addEventListener("pointerdown", onDocDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDocDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [openMenuId]);

  const orderedSongs = useMemo(() => {
    if (!dragOrderIds) return songs;
    const byId = new Map(songs.map((s) => [s.id, s]));
    const out: PlayableMusicTrack[] = [];
    for (const id of dragOrderIds) {
      const found = byId.get(id);
      if (found) out.push(found);
    }
    for (const s of songs) {
      if (!dragOrderIds.includes(s.id)) out.push(s);
    }
    return out;
  }, [dragOrderIds, songs]);

  const showSearch = songs.length > 8;
  const filteredSongs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!showSearch || !q) return orderedSongs;
    return orderedSongs.filter(
      (s) => s.title.toLowerCase().includes(q) || s.artist.toLowerCase().includes(q),
    );
  }, [orderedSongs, searchQuery, showSearch]);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const finishDragReorder = (commit: boolean) => {
    clearLongPress();
    const finalOrder = dragOrderIds;
    setDraggingId(null);
    setDragOrderIds(null);
    dragPointerIdRef.current = null;
    if (commit && finalOrder && finalOrder.length === songs.length) {
      const changed = finalOrder.some((id, idx) => songs[idx]?.id !== id);
      if (changed) {
        onReorderSongs(finalOrder);
      }
    }
  };

  const handleRowPointerDown = (songId: string, e: React.PointerEvent<HTMLLIElement>) => {
    if (!isOwner || searchQuery.trim().length > 0 || songs.length < 2) return;
    if ((e.target as HTMLElement | null)?.closest("[data-mu-row-menu]")) return;
    clearLongPress();
    dragStartYRef.current = e.clientY;
    dragPointerIdRef.current = e.pointerId;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      setOpenMenuId(null);
      setDraggingId(songId);
      setDragOrderIds(songs.map((s) => s.id));
    }, 400);
  };

  const handleRowPointerMove = (e: React.PointerEvent<HTMLLIElement>) => {
    if (longPressTimerRef.current !== null && Math.abs(e.clientY - dragStartYRef.current) > 8) {
      clearLongPress();
      return;
    }
    if (!draggingId || !dragOrderIds || !listRef.current) return;
    const rows = Array.from(listRef.current.querySelectorAll<HTMLLIElement>("[data-song-id]"));
    for (let i = 0; i < rows.length; i += 1) {
      const rect = rows[i]!.getBoundingClientRect();
      if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
        const targetId = rows[i]!.dataset.songId;
        if (targetId && targetId !== draggingId) {
          const curIdx = dragOrderIds.indexOf(draggingId);
          const nextIdx = dragOrderIds.indexOf(targetId);
          if (curIdx >= 0 && nextIdx >= 0) {
            const copy = [...dragOrderIds];
            copy.splice(curIdx, 1);
            copy.splice(nextIdx, 0, draggingId);
            setDragOrderIds(copy);
          }
        }
        break;
      }
    }
  };

  const moveSongByDelta = (songId: string, delta: -1 | 1) => {
    const ids = songs.map((s) => s.id);
    const idx = ids.indexOf(songId);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= ids.length) return;
    const copy = [...ids];
    const [moved] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, moved!);
    onReorderSongs(copy);
  };

  const openFilePicker = () => {
    fileInputRef.current?.click();
  };

  const openRenameDialog = (song: PlayableMusicTrack) => {
    setOpenMenuId(null);
    setRenamingSong(song);
    setRenameTitle(song.title);
    setRenameArtist(song.artist);
  };

  const submitRename = (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingSong) return;
    const trimmed = renameTitle.trim().slice(0, MUSIC_TITLE_MAX_LEN);
    if (!trimmed) return;
    onRenameSong(renamingSong.id, trimmed, renameArtist.trim().slice(0, MUSIC_ARTIST_MAX_LEN));
    setRenamingSong(null);
  };

  const canTapRows = mode === "library" || canControl;

  return (
    <div className="mu-list-area">
      {isOwner && (
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="audio/mpeg,audio/mp4,audio/aac,.mp3,.m4a,.aac"
          className="mu-sr-only"
          data-testid="music-file-input"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onAddFiles(e.target.files);
            }
            e.target.value = "";
          }}
        />
      )}

      {/* List Header (48px) */}
      <div className="mu-list-header">
        <h3 className="mu-list-heading" data-testid="music-list-heading">
          {t(locale, "music.songsCount", { count: formatNumber(locale, songs.length) })}
        </h3>
        {isOwner && (
          <button
            type="button"
            className="mu-text-btn"
            data-testid="music-add-songs-btn"
            onClick={openFilePicker}
          >
            <Plus size={20} strokeWidth={1.5} aria-hidden="true" />
            <span>{t(locale, "music.addSongs")}</span>
          </button>
        )}
      </div>

      {/* Rights notice once under the Add songs area (Section 8) */}
      {isOwner && (
        <p className="mu-rights-note" data-testid="music-rights-notice">
          {t(locale, "music.rightsNotice")}
        </p>
      )}

      {/* Duplicate Skip Notice */}
      {duplicateCount > 0 && (
        <div className="mu-dupe-note" role="status" data-testid="music-duplicate-notice">
          {t(locale, "music.alreadyAdded", { count: formatNumber(locale, duplicateCount) })}
        </div>
      )}

      {/* Single Batch Upload Progress / Failure Panel above list (Section 8) */}
      {uploadBatch &&
        (uploadBatch.phase === "uploading" || uploadBatch.failedItems.length > 0) && (
          <div className="mu-upload-box" data-testid="music-upload-panel">
            {uploadBatch.phase === "uploading" ? (
              <>
                <div className="mu-upload-top">
                  <span data-testid="music-upload-count">
                    {t(locale, "music.uploadProgress", {
                      done: formatNumber(locale, uploadBatch.uploadedCount),
                      total: formatNumber(locale, uploadBatch.totalCount),
                    })}
                  </span>
                  <span dir="ltr">{uploadBatch.percent}%</span>
                </div>
                <div className="mu-upload-bar-track" role="progressbar" aria-valuenow={uploadBatch.percent} aria-valuemin={0} aria-valuemax={100}>
                  <div className="mu-upload-bar-fill" style={{ width: `${uploadBatch.percent}%` }} />
                </div>
                <div className="mu-upload-bottom">
                  <span dir="ltr">
                    {t(locale, "music.uploadSize", {
                      uploaded: formatUploadMb(uploadBatch.bytesSent, uploadBatch.totalBytes),
                      total: formatUploadMb(uploadBatch.totalBytes, uploadBatch.totalBytes),
                    })}
                  </span>
                  <button
                    type="button"
                    className="mu-text-btn mu-text-btn--muted"
                    data-testid="music-upload-cancel-btn"
                    onClick={onCancelUpload}
                  >
                    {t(locale, "music.cancel")}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="mu-upload-top">
                  <span data-testid="music-upload-partial-summary">
                    {t(locale, "music.uploadPartialSummary", {
                      added: formatNumber(locale, uploadBatch.uploadedCount),
                      failed: formatNumber(locale, uploadBatch.failedItems.length),
                    })}
                  </span>
                  <button
                    type="button"
                    className="mu-text-btn"
                    data-testid="music-upload-retry-btn"
                    onClick={onRetryFailedUploads}
                  >
                    {t(locale, "music.retryFailed")}
                  </button>
                </div>
                <button
                  type="button"
                  className="mu-text-btn mu-text-btn--muted"
                  aria-expanded={showFailedList}
                  data-testid="music-upload-failed-toggle"
                  onClick={() => setShowFailedList((v) => !v)}
                >
                  {showFailedList ? (
                    <ChevronUp size={16} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
                  )}
                  <span>
                    {showFailedList
                      ? t(locale, "music.hideFailedSongs")
                      : t(locale, "music.showFailedSongs")}
                  </span>
                </button>
                {showFailedList && (
                  <ul className="mu-upload-failed-list" data-testid="music-upload-failed-list">
                    {uploadBatch.failedItems.map((item, idx) => (
                      <li key={`${item.fileName}-${idx}`} className="mu-upload-failed-item">
                        <span className="mu-upload-failed-name">{item.fileName}</span>
                        <span className="mu-upload-failed-reason">
                          {t(locale, FAILURE_REASON_KEY[item.reason])}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        )}

      {/* Search Field (> 8 songs, Section 6) */}
      {showSearch && (
        <div className="mu-search-wrap">
          <div className="mu-search-field">
            <Search size={20} strokeWidth={1.5} className="mu-search-icon" aria-hidden="true" />
            <input
              type="search"
              className="mu-input mu-input--search"
              value={searchQuery}
              placeholder={t(locale, "music.searchSongs")}
              aria-label={t(locale, "music.searchSongs")}
              data-testid="music-search-input"
              onFocus={(e) => {
                e.currentTarget.scrollIntoView({ block: "nearest" });
              }}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>
      )}

      {/* Empty States (Section 12) or Scrollable Song Rows */}
      {songs.length === 0 ? (
        <div className="mu-empty" data-testid="music-empty-state">
          {isOwner ? (
            <>
              <MusicArtworkTile coverUrl={null} size={64} />
              <p className="mu-empty-title">{t(locale, "music.noMusicYet")}</p>
              <p className="mu-empty-body">{t(locale, "music.addFromDevice")}</p>
              <button
                type="button"
                className="mu-primary-btn"
                data-testid="music-empty-add-btn"
                onClick={openFilePicker}
              >
                {t(locale, "music.addSongs")}
              </button>
            </>
          ) : (
            <p className="mu-empty-body">{t(locale, "music.visitorEmpty")}</p>
          )}
        </div>
      ) : (
        <div className="mu-list-scroll" data-testid="music-song-list-scroll">
          {filteredSongs.length === 0 ? (
            <div className="mu-empty">
              <p className="mu-empty-body">{t(locale, "music.noMatchingSongs")}</p>
            </div>
          ) : (
            <ul className="mu-song-list" ref={listRef} data-testid="music-song-list">
              {filteredSongs.map((song) => {
                const isCurrent = song.id === currentSongId;
                const isDraggingThis = draggingId === song.id;

                return (
                  <li
                    key={song.id}
                    data-song-id={song.id}
                    data-testid={`music-song-row-${song.id}`}
                    className={[
                      "mu-song-row",
                      isCurrent ? "mu-song-row--current" : "",
                      isDraggingThis ? "mu-song-row--dragging" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onPointerDown={(e) => handleRowPointerDown(song.id, e)}
                    onPointerMove={handleRowPointerMove}
                    onPointerUp={() => finishDragReorder(Boolean(draggingId))}
                    onPointerCancel={() => finishDragReorder(false)}
                  >
                    {draggingId && (
                      <span
                        className="mu-drag-handle"
                        aria-label={t(locale, "music.ariaReorder", { title: song.title })}
                      >
                        <GripVertical size={20} strokeWidth={1.5} aria-hidden="true" />
                      </span>
                    )}

                    <button
                      type="button"
                      className={
                        canTapRows ? "mu-song-main-btn" : "mu-song-main-btn mu-song-main-btn--readonly"
                      }
                      aria-current={isCurrent ? "true" : undefined}
                      disabled={!canTapRows}
                      onClick={() => {
                        if (draggingId) return;
                        if (canTapRows) onTapSong(song.id);
                      }}
                    >
                      <MusicArtworkTile
                        coverUrl={song.coverUrl}
                        size={48}
                        isPlayingOverlay={isCurrent}
                        playingSrLabel={isCurrent ? t(locale, "music.nowPlayingSr") : undefined}
                      />
                      <span className="mu-song-text">
                        <span className="mu-song-title">{song.title}</span>
                        <span className="mu-song-artist">
                          {song.artist || t(locale, "music.unknownArtist")}
                        </span>
                      </span>
                      <span className="mu-song-duration">{formatMusicTime(song.durationSec)}</span>
                    </button>

                    {isOwner && (
                      <div className="mu-row-menu-anchor" data-mu-row-menu="">
                        <button
                          type="button"
                          className="mu-icon-btn"
                          aria-label={t(locale, "music.ariaMoreOptions")}
                          aria-expanded={openMenuId === song.id}
                          data-testid={`music-row-menu-btn-${song.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (openMenuId === song.id) {
                              setOpenMenuId(null);
                              setMenuPos(null);
                              return;
                            }
                            const rect = e.currentTarget.getBoundingClientRect();
                            const vh = window.innerHeight || 600;
                            const vw = window.innerWidth || 360;
                            const estHeight = mode === "player" ? 272 : 228;
                            const isRtl = locale === "ar";
                            const horiz = isRtl
                              ? { left: Math.max(8, Math.min(vw - 208, Math.round(rect.left))) }
                              : { right: Math.max(8, Math.min(vw - 208, Math.round(vw - rect.right))) };
                            if (vh - rect.bottom >= estHeight + 12) {
                              setMenuPos({ top: Math.round(rect.bottom + 4), ...horiz });
                            } else if (rect.top >= estHeight + 12) {
                              setMenuPos({ bottom: Math.round(vh - rect.top + 4), ...horiz });
                            } else {
                              setMenuPos({ top: 12, ...horiz });
                            }
                            setOpenMenuId(song.id);
                          }}
                        >
                          <MoreHorizontal size={20} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Row Action Menu portaled to document.body so it NEVER clips inside transformed/overflow-hidden panel */}
      {isOwner &&
        openMenuId &&
        typeof document !== "undefined" &&
        (() => {
          const song = songs.find((s) => s.id === openMenuId);
          if (!song) return null;
          const canonicalIdx = songs.findIndex((s) => s.id === song.id);
          return createPortal(
            <div className="mu-root" dir={locale === "ar" ? "rtl" : "ltr"}>
              <div
                className="mu-menu mu-menu--fixed"
                style={menuPos ?? undefined}
                role="menu"
                data-mu-row-menu=""
                data-testid={`music-row-menu-${song.id}`}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  role="menuitem"
                  className="mu-menu-item"
                  data-testid="music-menu-play-now"
                  onClick={() => {
                    setOpenMenuId(null);
                    onTapSong(song.id);
                  }}
                >
                  {t(locale, "music.playNow")}
                </button>
                {mode === "player" && onPlayNext && (
                  <button
                    type="button"
                    role="menuitem"
                    className="mu-menu-item"
                    data-testid="music-menu-play-next"
                    onClick={() => {
                      setOpenMenuId(null);
                      onPlayNext(song.id);
                    }}
                  >
                    {t(locale, "music.playNext")}
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="mu-menu-item"
                  data-testid="music-menu-rename"
                  onClick={() => openRenameDialog(song)}
                >
                  {t(locale, "music.rename")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="mu-menu-item"
                  disabled={canonicalIdx <= 0}
                  data-testid="music-menu-move-up"
                  onClick={() => {
                    setOpenMenuId(null);
                    moveSongByDelta(song.id, -1);
                  }}
                >
                  {t(locale, "music.moveUp")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="mu-menu-item"
                  disabled={canonicalIdx < 0 || canonicalIdx >= songs.length - 1}
                  data-testid="music-menu-move-down"
                  onClick={() => {
                    setOpenMenuId(null);
                    moveSongByDelta(song.id, 1);
                  }}
                >
                  {t(locale, "music.moveDown")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="mu-menu-item mu-menu-item--danger"
                  data-testid="music-menu-delete"
                  onClick={() => {
                    setOpenMenuId(null);
                    onDeleteSong(song.id);
                  }}
                >
                  {t(locale, "music.delete")}
                </button>
              </div>
            </div>,
            document.body,
          );
        })()}

      {/* 6-second Delete Undo Bar (Section 6) */}
      {deletedUndoVisible && (
        <div className="mu-undo-bar" role="status" data-testid="music-delete-undo-bar">
          <span>{t(locale, "music.songDeleted")}</span>
          <button
            type="button"
            className="mu-text-btn"
            data-testid="music-undo-delete-btn"
            onClick={onUndoDelete}
          >
            {t(locale, "music.undo")}
          </button>
        </div>
      )}

      {/* Rename Dialog (Section 6: Title max 80 required, Artist max 60, Cancel, Save) */}
      {renamingSong && (
        <div
          className="mu-dialog-backdrop"
          data-testid="music-rename-dialog"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) setRenamingSong(null);
          }}
        >
          <form
            className="mu-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mu-rename-title-h"
            onSubmit={submitRename}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setRenamingSong(null);
              }
            }}
          >
            <h3 id="mu-rename-title-h" className="mu-dialog-title">
              {t(locale, "music.rename")}
            </h3>
            <div className="mu-field">
              <label className="mu-field-label" htmlFor="mu-rename-title-input">
                {t(locale, "music.renameTitleLabel")}
              </label>
              <input
                id="mu-rename-title-input"
                type="text"
                required
                maxLength={MUSIC_TITLE_MAX_LEN}
                autoFocus
                className="mu-input"
                data-testid="music-rename-title-input"
                value={renameTitle}
                onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}
                onChange={(e) => setRenameTitle(e.target.value)}
              />
            </div>
            <div className="mu-field">
              <label className="mu-field-label" htmlFor="mu-rename-artist-input">
                {t(locale, "music.renameArtistLabel")}
              </label>
              <input
                id="mu-rename-artist-input"
                type="text"
                maxLength={MUSIC_ARTIST_MAX_LEN}
                className="mu-input"
                data-testid="music-rename-artist-input"
                value={renameArtist}
                onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}
                onChange={(e) => setRenameArtist(e.target.value)}
              />
            </div>
            <div className="mu-dialog-actions">
              <button
                type="button"
                className="mu-secondary-btn"
                data-testid="music-rename-cancel-btn"
                onClick={() => setRenamingSong(null)}
              >
                {t(locale, "music.cancel")}
              </button>
              <button
                type="submit"
                className="mu-primary-btn"
                disabled={renameTitle.trim().length === 0}
                data-testid="music-rename-save-btn"
              >
                {t(locale, "music.save")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
