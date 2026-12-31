import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Settings2, X } from "lucide-react";
import {
  resolveConfiguredFirstSongId,
  type Locale,
  type MuseumMusicSettings,
  type MuseumMusicSettingsPatch,
} from "@our-museum/shared";
import { t, useFocusTrap } from "@our-museum/ui";
import { MusicPlayerSection } from "./MusicPlayerSection.js";
import { MusicSettingsView } from "./MusicSettingsView.js";
import { MusicSongList } from "./MusicSongList.js";
import type { MusicUploadBatchProgress } from "./musicApi.js";
import type { MusicPlayerSnapshot, PlayableMusicTrack } from "./musicPlayerController.js";
import "./music.css";

export interface MusicPanelProps {
  open: boolean;
  mode: "library" | "player";
  locale: Locale;
  isOwner: boolean;
  canControl: boolean;
  reconnecting?: boolean;
  songs: readonly PlayableMusicTrack[];
  settings: MuseumMusicSettings;
  /** Active player snapshot (player mode only). */
  playerSnapshot?: MusicPlayerSnapshot | null;
  /** Currently previewed song ID in library mode. */
  libraryPreviewSongId?: string | null;
  uploadBatch: MusicUploadBatchProgress | null;
  duplicateCount: number;
  deletedUndoVisible: boolean;
  onClose: () => void;
  onAddFiles: (files: FileList | File[]) => void;
  onCancelUpload: () => void;
  onRetryFailedUploads: () => void;
  onTapSong: (songId: string) => void;
  onPlayNext?: (songId: string) => void;
  onRenameSong: (songId: string, title: string, artist: string) => void;
  onReorderSongs: (orderedIds: string[]) => void;
  onDeleteSong: (songId: string) => void;
  onUndoDelete: () => void;
  onUpdateSettings: (patch: MuseumMusicSettingsPatch) => void;
  onTogglePlayPause?: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  onSeek?: (positionSec: number) => void;
  onToggleShuffle?: () => void;
  onCycleRepeat?: () => void;
  onSetVolume?: (percent: number) => void;
  onToggleMute?: () => void;
  onPauseForMe?: () => void;
  onRejoin?: () => void;
}

function useCompactPanelHeight(): boolean {
  const [compact, setCompact] = useState(() =>
    typeof window !== "undefined" ? window.innerHeight < 500 : false,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sync = () => setCompact(window.innerHeight < 500);
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);
  return compact;
}

function useIsPortraitSheet(): boolean {
  const [sheet, setSheet] = useState(() =>
    typeof window !== "undefined"
      ? window.innerWidth < 640 && window.innerHeight >= 500
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sync = () => setSheet(window.innerWidth < 640 && window.innerHeight >= 500);
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);
  return sheet;
}

/**
 * Exact Section 4 & 14 Music Panel Container (Library & Player Modes):
 * - Phone portrait (< 640px & >= 500px height): full-width bottom sheet 70dvh / 92dvh, draggable handle & header.
 * - Phone landscape (< 500px height): 360px side panel, compact fixed player + scrolling song list.
 * - Tablet & desktop (>= 640px & >= 500px height): 380px side panel, full height.
 * - Traps focus & restores on close; Escape, overlay tap, X, and browser Back gesture close without leaving museum.
 * - Space plays/pauses while focused; desktop drag-and-drop overlay "Drop songs here".
 * - Announces song changes and upload completion ONCE via polite aria-live.
 */
export function MusicPanel(props: MusicPanelProps) {
  const {
    open,
    mode,
    locale,
    isOwner,
    canControl,
    reconnecting = false,
    songs,
    settings,
    playerSnapshot,
    libraryPreviewSongId = null,
    uploadBatch,
    duplicateCount,
    deletedUndoVisible,
    onClose,
    onAddFiles,
    onCancelUpload,
    onRetryFailedUploads,
    onTapSong,
    onPlayNext,
    onRenameSong,
    onReorderSongs,
    onDeleteSong,
    onUndoDelete,
    onUpdateSettings,
    onTogglePlayPause,
    onPrevious,
    onNext,
    onSeek,
    onToggleShuffle,
    onCycleRepeat,
    onSetVolume,
    onToggleMute,
    onPauseForMe,
    onRejoin,
  } = props;

  const compact = useCompactPanelHeight();
  const isPortraitSheet = useIsPortraitSheet();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [view, setView] = useState<"main" | "settings">("main");
  const [dropActive, setDropActive] = useState(false);
  const [srAnnouncement, setSrAnnouncement] = useState("");

  // Sheet vertical drag tracking (strictly on handle & header — never drags song list)
  const dragStartYRef = useRef<number | null>(null);
  const [dragDeltaY, setDragDeltaY] = useState(0);

  // History entry for Android/browser back gesture without leaving museum (Section 4)
  const pushedHistoryRef = useRef(false);
  const closingFromPopstateRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useFocusTrap({
    open,
    containerRef: panelRef,
    initialFocusRef: panelRef,
    onClose: () => {
      if (panelRef.current?.querySelector('[data-testid="music-rename-dialog"]')) {
        return;
      }
      if (view === "settings") {
        setView("main");
      } else {
        onCloseRef.current();
      }
    },
    lockScroll: true,
  });

  // Mount/unmount with exact 220ms open / 160ms close animation
  useEffect(() => {
    if (open) {
      setMounted(true);
      setView("main");
      setExpanded(false);
      setDragDeltaY(0);
      const raf = window.requestAnimationFrame(() => setVisible(true));
      return () => window.cancelAnimationFrame(raf);
    }
    setVisible(false);
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setMounted(false), reduced ? 0 : 160);
    return () => window.clearTimeout(timer);
  }, [open]);

  // Intercept browser Back gesture so it closes the Music panel and NEVER leaves the museum
  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    closingFromPopstateRef.current = false;
    let cancelled = false;

    const onPopState = (e: PopStateEvent) => {
      if (pushedHistoryRef.current) {
        pushedHistoryRef.current = false;
        closingFromPopstateRef.current = true;
        e.stopImmediatePropagation();
        onCloseRef.current();
      }
    };

    // Capture phase listener registered before bubble listeners so App.tsx never navigates away
    window.addEventListener("popstate", onPopState, true);

    // Defer pushState briefly so any just-closed mobile Sheet finishes its history.back() first
    const pushTimer = window.setTimeout(() => {
      if (cancelled) return;
      try {
        const currentState =
          window.history.state && typeof window.history.state === "object"
            ? (window.history.state as Record<string, unknown>)
            : {};
        if (!currentState.__muPanelOpen) {
          window.history.pushState(
            { ...currentState, __muPanelOpen: true },
            "",
            window.location.href,
          );
          pushedHistoryRef.current = true;
        }
      } catch {
        pushedHistoryRef.current = false;
      }
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(pushTimer);
      window.removeEventListener("popstate", onPopState, true);
      if (pushedHistoryRef.current && !closingFromPopstateRef.current) {
        pushedHistoryRef.current = false;
        try {
          if (
            window.history.state &&
            typeof window.history.state === "object" &&
            (window.history.state as Record<string, unknown>).__muPanelOpen
          ) {
            const swallowOnce = (ev: PopStateEvent) => {
              ev.stopImmediatePropagation();
            };
            window.addEventListener("popstate", swallowOnce, { capture: true, once: true });
            window.history.back();
            window.setTimeout(() => {
              window.removeEventListener("popstate", swallowOnce, true);
            }, 300);
          }
        } catch {
          // Ignore
        }
      }
    };
  }, [open]);

  // Escape key & Space play/pause while panel is focused (Section 4 & 14)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (panelRef.current?.querySelector('[data-testid="music-rename-dialog"]')) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (view === "settings") {
          setView("main");
        } else {
          onCloseRef.current();
        }
        return;
      }
      if (e.key === " " && mode === "player" && view === "main" && onTogglePlayPause) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName ?? "";
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          tag === "BUTTON" ||
          target?.getAttribute("role") === "slider"
        ) {
          return;
        }
        if (panelRef.current?.contains(target)) {
          e.preventDefault();
          onTogglePlayPause();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [mode, onTogglePlayPause, open, view]);

  // Screen-reader announcements ONCE on song change or upload completion (Section 14)
  const lastAnnouncedTrackRef = useRef<string | null>(null);
  const currentSongId =
    mode === "player" ? (playerSnapshot?.currentSongId ?? null) : libraryPreviewSongId;
  const currentSong = songs.find((s) => s.id === currentSongId) ?? null;
  const playerDisplaySong =
    currentSong ??
    (mode === "player" && songs.length > 0
      ? (songs.find(
          (s) =>
            s.id ===
            resolveConfiguredFirstSongId(
              songs.map((track) => track.id),
              settings.firstSongId,
            ),
        ) ?? songs[0] ?? null)
      : null);

  useEffect(() => {
    if (!open || mode !== "player" || !currentSong) return;
    if (lastAnnouncedTrackRef.current !== currentSong.id) {
      lastAnnouncedTrackRef.current = currentSong.id;
      setSrAnnouncement(t(locale, "music.nowPlayingBanner", { title: currentSong.title }));
    }
  }, [currentSong, locale, mode, open]);

  const lastUploadPhaseRef = useRef<string | null>(null);
  useEffect(() => {
    if (!uploadBatch) {
      lastUploadPhaseRef.current = null;
      return;
    }
    if (uploadBatch.phase === lastUploadPhaseRef.current) return;
    lastUploadPhaseRef.current = uploadBatch.phase;
    if (uploadBatch.phase === "done" && uploadBatch.totalCount > 0) {
      setSrAnnouncement(
        t(locale, "music.uploadProgress", {
          done: uploadBatch.uploadedCount,
          total: uploadBatch.totalCount,
        }),
      );
    } else if (uploadBatch.phase === "partial_failure") {
      setSrAnnouncement(
        t(locale, "music.uploadPartialSummary", {
          added: uploadBatch.uploadedCount,
          failed: uploadBatch.failedItems.length,
        }),
      );
    }
  }, [locale, uploadBatch]);

  // Bottom sheet drag gesture on handle / header only
  const handleSheetPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (!isPortraitSheet) return;
      if ((e.target as HTMLElement | null)?.closest("button")) return;
      dragStartYRef.current = e.clientY;
      setDragDeltaY(0);
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    },
    [isPortraitSheet],
  );

  const handleSheetPointerMove = useCallback((e: React.PointerEvent) => {
    if (dragStartYRef.current === null) return;
    setDragDeltaY(e.clientY - dragStartYRef.current);
  }, []);

  const handleSheetPointerUp = useCallback(() => {
    if (dragStartYRef.current === null) return;
    const dy = dragDeltaY;
    dragStartYRef.current = null;
    setDragDeltaY(0);
    if (dy < -48) {
      setExpanded(true);
    } else if (dy > 48) {
      if (expanded) setExpanded(false);
      else onClose();
    }
  }, [dragDeltaY, expanded, onClose]);

  if (!mounted || typeof document === "undefined") return null;

  const panelClasses = [
    "mu-panel",
    visible ? "mu-panel--open" : "mu-panel--closing",
    isPortraitSheet && expanded ? "mu-panel--expanded" : "",
    dragDeltaY !== 0 ? "mu-panel--dragging-sheet" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const sheetDragStyle =
    isPortraitSheet && dragDeltaY > 0
      ? { transform: `translateY(${Math.round(dragDeltaY)}px)` }
      : undefined;

  return createPortal(
    <div className="mu-root" data-testid="music-panel-root">
      <div
        className={visible ? "mu-backdrop mu-backdrop--open" : "mu-backdrop mu-backdrop--closing"}
        data-testid="music-panel-backdrop"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={view === "settings" ? t(locale, "music.settingsTitle") : t(locale, "music.title")}
        tabIndex={-1}
        className={panelClasses}
        style={sheetDragStyle}
        data-testid="music-panel"
        data-mode={mode}
        onPointerDown={(e) => e.stopPropagation()}
        onDragOver={(e) => {
          if (!isOwner || view !== "main") return;
          e.preventDefault();
          setDropActive(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDropActive(false);
        }}
        onDrop={(e) => {
          if (!isOwner || view !== "main") return;
          e.preventDefault();
          setDropActive(false);
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            onAddFiles(e.dataTransfer.files);
          }
        }}
      >
        <div className="mu-sr-only" aria-live="polite" aria-atomic="true">
          {srAnnouncement}
        </div>

        {/* Bottom Sheet Drag Handle (Section 4: 36×4px --mu-control, 8px from top) */}
        <div
          className="mu-sheet-handle-zone"
          data-testid="music-sheet-handle"
          onPointerDown={handleSheetPointerDown}
          onPointerMove={handleSheetPointerMove}
          onPointerUp={handleSheetPointerUp}
          onPointerCancel={handleSheetPointerUp}
        >
          <span className="mu-sheet-handle-bar" aria-hidden="true" />
        </div>

        {view === "settings" && isOwner ? (
          <MusicSettingsView
            locale={locale}
            settings={settings}
            songs={songs.map((s) => ({ id: s.id, title: s.title }))}
            onUpdateSettings={onUpdateSettings}
            onBack={() => setView("main")}
            onClose={onClose}
          />
        ) : (
          <>
            {/* Header (48px) */}
            <div
              className="mu-header"
              onPointerDown={handleSheetPointerDown}
              onPointerMove={handleSheetPointerMove}
              onPointerUp={handleSheetPointerUp}
              onPointerCancel={handleSheetPointerUp}
            >
              <h2 className="mu-header-title" data-testid="music-panel-title">
                {t(locale, "music.title")}
              </h2>
              <div className="mu-header-actions">
                {isOwner && (
                  <button
                    type="button"
                    className="mu-icon-btn"
                    aria-label={t(locale, "music.settingsTitle")}
                    data-testid="music-settings-btn"
                    onClick={() => setView("settings")}
                  >
                    <Settings2 size={20} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  className="mu-icon-btn"
                  aria-label={t(locale, "music.close")}
                  data-testid="music-close-btn"
                  onClick={onClose}
                >
                  <X size={20} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Connection lost 32px notice under header (Section 12) */}
            {reconnecting && (
              <div className="mu-reconnecting-bar" role="status" data-testid="music-reconnecting-bar">
                {t(locale, "music.reconnecting")}
              </div>
            )}

            {/* Player Mode live playback section (omitted in Creator Library mode & when museum has 0 songs) */}
            {mode === "player" && playerSnapshot && songs.length > 0 && (
              <MusicPlayerSection
                locale={locale}
                compact={compact}
                canControl={canControl}
                currentSong={playerDisplaySong}
                snapshot={playerSnapshot}
                onTogglePlayPause={onTogglePlayPause ?? (() => {})}
                onPrevious={onPrevious ?? (() => {})}
                onNext={onNext ?? (() => {})}
                onSeek={onSeek ?? (() => {})}
                onToggleShuffle={onToggleShuffle ?? (() => {})}
                onCycleRepeat={onCycleRepeat ?? (() => {})}
                onSetVolume={onSetVolume ?? (() => {})}
                onToggleMute={onToggleMute ?? (() => {})}
                onPauseForMe={onPauseForMe ?? (() => {})}
                onRejoin={onRejoin ?? (() => {})}
              />
            )}

            {/* Song List (both Library & Player modes) */}
            <MusicSongList
              locale={locale}
              mode={mode}
              isOwner={isOwner}
              canControl={canControl}
              songs={songs}
              currentSongId={currentSongId}
              uploadBatch={uploadBatch}
              duplicateCount={duplicateCount}
              deletedUndoVisible={deletedUndoVisible}
              onAddFiles={onAddFiles}
              onCancelUpload={onCancelUpload}
              onRetryFailedUploads={onRetryFailedUploads}
              onTapSong={onTapSong}
              onPlayNext={onPlayNext}
              onRenameSong={onRenameSong}
              onReorderSongs={onReorderSongs}
              onDeleteSong={onDeleteSong}
              onUndoDelete={onUndoDelete}
            />
          </>
        )}

        {/* Desktop Drag-and-Drop Overlay (Section 8) */}
        {dropActive && (
          <div className="mu-drop-overlay" data-testid="music-drop-overlay">
            {t(locale, "music.dropHere")}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
