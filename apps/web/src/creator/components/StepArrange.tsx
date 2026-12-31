import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Film, Image as ImageIcon, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import type { Locale, MuseumLayout, MuseumSlot } from "@our-museum/shared";
import {
  Button,
  Card,
  Dialog,
  IconButton,
  InlineAlert,
  SegmentedControl,
  Sheet,
  formatNumber,
  t,
  type MessageKey,
  type SegmentedOption,
  type SheetDetent,
} from "@our-museum/ui";
import {
  computeAutoArrangePreview,
  type AutoArrangeMode,
  type AutoArrangePreview,
} from "../arrangeEngine.js";
import {
  isSlotCompatibleWithArtwork,
  type CreatorArtworkRecord,
  type CreatorDraft,
} from "../creatorDraft.js";
import type { RecordedVoiceResult } from "../voiceRecorder.js";
import { ArtworkInspector } from "./ArtworkInspector.js";

export interface StepArrangeProps {
  locale: Locale;
  draft: CreatorDraft;
  layout: MuseumLayout;
  thumbUrls: Readonly<Record<string, string>>;
  voiceUrls: Readonly<Record<string, string>>;
  selectedArtworkId: string | null;
  canUndo?: boolean;
  canRedo?: boolean;
  onSelectArtwork: (artworkId: string | null) => void;
  onAssignToSlot: (artworkId: string, slotId: string) => boolean;
  onMoveToTray: (artworkId: string) => void;
  onDeleteArtwork: (artworkId: string) => void;
  onReplaceArtworkMedia?: (
    artworkId: string,
    file: File,
  ) => Promise<{ ok: boolean; errorCode?: string }> | { ok: boolean; errorCode?: string };
  onApplyAutoArrange: (preview: AutoArrangePreview) => void;
  onChangeFrameStyle: (artworkId: string, frameStyleId: string) => void;
  onChangeCaption: (artworkId: string, captionText: string) => void;
  onToggleFavorite: (artworkId: string) => void;
  onSaveVoiceNote: (artworkId: string, recording: RecordedVoiceResult) => Promise<boolean> | boolean;
  onDeleteVoiceNote: (artworkId: string) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onWalkIn3D?: () => void;
}

const AUTO_MODES: readonly AutoArrangeMode[] = ["date", "color", "story", "shuffle"];

function useIsDesktopArrange(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window === "undefined" ? true : window.innerWidth >= 1024,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return isDesktop;
}

export function StepArrange({
  locale,
  draft,
  layout,
  thumbUrls,
  voiceUrls,
  selectedArtworkId,
  onSelectArtwork,
  onAssignToSlot,
  onMoveToTray,
  onDeleteArtwork,
  onReplaceArtworkMedia,
  onApplyAutoArrange,
  onChangeFrameStyle,
  onChangeCaption,
  onToggleFavorite,
  onSaveVoiceNote,
  onDeleteVoiceNote,
  onWalkIn3D,
}: StepArrangeProps) {
  const isDesktop = useIsDesktopArrange();
  const [activeAutoMode, setActiveAutoMode] = useState<AutoArrangeMode>("story");
  const [draggingArtworkId, setDraggingArtworkId] = useState<string | null>(null);
  const [touchHoverSlotId, setTouchHoverSlotId] = useState<string | null>(null);
  const [slotNotice, setSlotNotice] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const [pendingAutoPreview, setPendingAutoPreview] = useState<AutoArrangePreview | null>(null);
  const [inspectorDetent, setInspectorDetent] = useState<SheetDetent>("half");
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  // Two-finger pinch-zoom & pan state for the floor plan (Section 2A.4, R-046)
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{
    dist: number;
    zoom: number;
    midX: number;
    midY: number;
    panX: number;
    panY: number;
  } | null>(null);

  // 250ms long-press touch drag state (Section 2A.4, R-046)
  const touchDragTimerRef = useRef<number | null>(null);
  const touchDragStateRef = useRef<{
    artworkId: string;
    startX: number;
    startY: number;
    lifted: boolean;
  } | null>(null);
  const slotRefs = useRef<Array<SVGGElement | null>>([]);

  useEffect(() => {
    if (!isDesktop && selectedArtworkId) {
      setInspectorDetent("half");
      setMobileSheetOpen(true);
    } else if (!selectedArtworkId) {
      setMobileSheetOpen(false);
    }
  }, [isDesktop, selectedArtworkId]);

  const artworkBySlotId = useMemo(() => {
    const map = new Map<string, CreatorArtworkRecord>();
    for (const a of draft.artworks) {
      if (a.slotId) map.set(a.slotId, a);
    }
    return map;
  }, [draft.artworks]);

  const unassignedArtworks = useMemo(
    () => draft.artworks.filter((a) => a.slotId === null),
    [draft.artworks],
  );

  const placedArtworks = useMemo(
    () => draft.artworks.filter((a) => a.slotId !== null),
    [draft.artworks],
  );

  const selectedArtwork = useMemo(
    () => draft.artworks.find((a) => a.id === selectedArtworkId) ?? null,
    [draft.artworks, selectedArtworkId],
  );

  const selectedArtworkIndex = useMemo(() => {
    if (!selectedArtwork) return 1;
    const idx = draft.artworks.findIndex((a) => a.id === selectedArtwork.id);
    return idx >= 0 ? idx + 1 : 1;
  }, [draft.artworks, selectedArtwork]);

  const activeMoveArtwork = useMemo(() => {
    if (draggingArtworkId) {
      return draft.artworks.find((a) => a.id === draggingArtworkId) ?? selectedArtwork;
    }
    return selectedArtwork;
  }, [draggingArtworkId, draft.artworks, selectedArtwork]);

  // Interactive SVG floor-plan transform fitted tightly to real layout bounds
  const [minX, minZ] = layout.minimap.bounds.min;
  const [maxX, maxZ] = layout.minimap.bounds.max;
  const worldW = Math.max(4, maxX - minX);
  const worldH = Math.max(4, maxZ - minZ);
  const svgW = 640;
  const pad = 24;
  const rawAspect = worldH / worldW;
  const svgH = Math.round(Math.max(360, Math.min(620, svgW * rawAspect)));
  const scale = Math.min((svgW - pad * 2) / worldW, (svgH - pad * 2) / worldH);
  const offX = pad + (svgW - pad * 2 - worldW * scale) * 0.5;
  const offY = pad + (svgH - pad * 2 - worldH * scale) * 0.5;
  const tx = (x: number) => offX + (x - minX) * scale;
  const tz = (z: number) => offY + (maxZ - z) * scale;

  const interactiveSlots = useMemo(
    () => layout.slots.filter((s) => s.kind === "image" || s.kind === "video" || s.kind === "any"),
    [layout.slots],
  );

  const roomLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const room of layout.rooms) {
      map.set(room.id, (locale === "ar" ? room.name.ar ?? room.name.en : room.name.en) ?? room.id);
    }
    return map;
  }, [layout.rooms, locale]);

  const placedCount = placedArtworks.length;
  const openCount = Math.max(0, interactiveSlots.length - placedCount);

  const announceSlotMove = useCallback(
    (slot: MuseumSlot, slotIdx: number) => {
      const roomName = roomLabelById.get(slot.roomId) ?? slot.roomId;
      setLiveAnnouncement(
        t(locale, "creator.keyboardPlaced", {
          room: roomName,
          pos: formatNumber(locale, slotIdx + 1),
        }),
      );
    },
    [locale, roomLabelById],
  );

  const handleRequestAutoArrange = (mode: AutoArrangeMode) => {
    setActiveAutoMode(mode);
    const preview = computeAutoArrangePreview(draft, mode);
    if (!preview) return;
    setSlotNotice(null);
    if (draft.hasManualArrangement && draft.artworks.length > 0) {
      setPendingAutoPreview(preview);
    } else {
      onApplyAutoArrange(preview);
    }
  };

  const handleSlotActivate = (slot: MuseumSlot, slotIdx: number) => {
    setSlotNotice(null);
    const occupant = artworkBySlotId.get(slot.id) ?? null;

    if (selectedArtwork && selectedArtwork.slotId !== slot.id) {
      if (!isSlotCompatibleWithArtwork(slot, selectedArtwork.kind)) {
        setSlotNotice(t(locale, "creator.slotIncompatible"));
        return;
      }
      const ok = onAssignToSlot(selectedArtwork.id, slot.id);
      if (!ok) {
        setSlotNotice(t(locale, "creator.slotIncompatible"));
      } else {
        announceSlotMove(slot, slotIdx);
      }
      return;
    }

    if (occupant) {
      onSelectArtwork(occupant.id);
      setLiveAnnouncement(t(locale, "creator.keyboardPickedUp", { name: occupant.fileName }));
    }
  };

  const handleSlotDrop = (slot: MuseumSlot, draggedId: string, slotIdx: number) => {
    setDraggingArtworkId(null);
    setTouchHoverSlotId(null);
    setSlotNotice(null);
    if (!draggedId) return;
    const ok = onAssignToSlot(draggedId, slot.id);
    if (!ok) {
      setSlotNotice(t(locale, "creator.slotIncompatible"));
    } else {
      onSelectArtwork(draggedId);
      announceSlotMove(slot, slotIdx);
    }
  };

  // Keyboard parity for drag and drop on floor plan slots (Section 7.7, R-150)
  const handleSlotKeyDown = (e: KeyboardEvent<SVGGElement>, slot: MuseumSlot, idx: number) => {
    const isRtl = locale === "ar";
    const nextKeys = isRtl ? ["ArrowLeft", "ArrowDown"] : ["ArrowRight", "ArrowDown"];
    const prevKeys = isRtl ? ["ArrowRight", "ArrowUp"] : ["ArrowLeft", "ArrowUp"];

    if (nextKeys.includes(e.key)) {
      e.preventDefault();
      const next = (idx + 1) % interactiveSlots.length;
      slotRefs.current[next]?.focus();
      return;
    }
    if (prevKeys.includes(e.key)) {
      e.preventDefault();
      const prev = (idx - 1 + interactiveSlots.length) % interactiveSlots.length;
      slotRefs.current[prev]?.focus();
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handleSlotActivate(slot, idx);
      return;
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      const occupant = artworkBySlotId.get(slot.id);
      if (occupant) {
        e.preventDefault();
        onMoveToTray(occupant.id);
        setLiveAnnouncement(t(locale, "creator.keyboardMovedToTray"));
      }
      return;
    }
    if (e.key === "Escape") {
      if (selectedArtworkId || draggingArtworkId) {
        e.preventDefault();
        onSelectArtwork(null);
        setDraggingArtworkId(null);
        setLiveAnnouncement(t(locale, "creator.keyboardCancelled"));
      }
    }
  };

  // Two-finger pinch zoom and pan on floor plan (1-finger still scrolls page via touch-action: pan-y)
  const handlePlanPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      if (p1 && p2) {
        pinchStartRef.current = {
          dist: Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1,
          zoom,
          midX: (p1.x + p2.x) * 0.5,
          midY: (p1.y + p2.y) * 0.5,
          panX: pan.x,
          panY: pan.y,
        };
      }
    }
  };

  const handlePlanPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch" || !pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      if (!p1 || !p2) return;
      const start = pinchStartRef.current;
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const nextZoom = Math.max(1, Math.min(2.6, start.zoom * (dist / start.dist)));
      const midX = (p1.x + p2.x) * 0.5;
      const midY = (p1.y + p2.y) * 0.5;
      setZoom(nextZoom);
      if (nextZoom <= 1.02) {
        setPan({ x: 0, y: 0 });
      } else {
        setPan({
          x: Math.max(-180, Math.min(180, start.panX + (midX - start.midX))),
          y: Math.max(-140, Math.min(140, start.panY + (midY - start.midY))),
        });
      }
    }
  };

  const handlePlanPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
  };

  // 250ms long-press touch drag on tray/placed artwork tiles (Section 2A.4, R-046)
  const cancelTouchLongPress = () => {
    if (touchDragTimerRef.current !== null) {
      window.clearTimeout(touchDragTimerRef.current);
      touchDragTimerRef.current = null;
    }
  };

  const handleArtworkTouchDown = (e: ReactPointerEvent<HTMLButtonElement>, artId: string) => {
    if (e.pointerType !== "touch") return;
    cancelTouchLongPress();
    touchDragStateRef.current = {
      artworkId: artId,
      startX: e.clientX,
      startY: e.clientY,
      lifted: false,
    };
    touchDragTimerRef.current = window.setTimeout(() => {
      const st = touchDragStateRef.current;
      if (st && st.artworkId === artId) {
        st.lifted = true;
        setDraggingArtworkId(artId);
      }
    }, 250);
  };

  const handleArtworkTouchMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const st = touchDragStateRef.current;
    if (!st) return;
    if (!st.lifted) {
      if (Math.hypot(e.clientX - st.startX, e.clientY - st.startY) > 8) {
        cancelTouchLongPress();
        touchDragStateRef.current = null;
      }
      return;
    }
    // Auto-scroll near viewport top/bottom edges while dragging (Section 2A.4)
    if (e.clientY < 48) {
      window.scrollBy(0, -14);
    } else if (e.clientY > window.innerHeight - 48) {
      window.scrollBy(0, 14);
    }
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const slotEl = el?.closest("[data-slot-id]") as HTMLElement | null;
    setTouchHoverSlotId(slotEl?.dataset.slotId ?? null);
  };

  const handleArtworkTouchEnd = (e: ReactPointerEvent<HTMLButtonElement>) => {
    cancelTouchLongPress();
    const st = touchDragStateRef.current;
    touchDragStateRef.current = null;
    if (!st?.lifted) return;

    const el = document.elementFromPoint(e.clientX, e.clientY);
    const slotEl = el?.closest("[data-slot-id]") as HTMLElement | null;
    const slotId = slotEl?.dataset.slotId;
    setDraggingArtworkId(null);
    setTouchHoverSlotId(null);

    if (slotId) {
      const idx = interactiveSlots.findIndex((s) => s.id === slotId);
      const slot = idx >= 0 ? interactiveSlots[idx] : undefined;
      if (slot) {
        handleSlotDrop(slot, st.artworkId, idx);
      }
    }
  };

  useEffect(() => () => cancelTouchLongPress(), []);

  const autoOptions: SegmentedOption<AutoArrangeMode>[] = AUTO_MODES.map((mode) => ({
    value: mode,
    label: t(locale, `creator.autoArrange.${mode}` as MessageKey),
    testId: `auto-arrange-${mode}`,
  }));

  const selectedVoiceNote = selectedArtwork?.audioNoteId
    ? draft.voiceNotes[selectedArtwork.audioNoteId] ?? null
    : null;

  const inspectorElement = (
    <ArtworkInspector
      locale={locale}
      artwork={selectedArtwork}
      artworkIndex={selectedArtworkIndex}
      voiceNote={selectedVoiceNote}
      voicePlaybackUrl={selectedVoiceNote ? voiceUrls[selectedVoiceNote.mediaId] ?? null : null}
      thumbUrl={selectedArtwork ? thumbUrls[selectedArtwork.mediaId] ?? null : null}
      onChangeFrameStyle={onChangeFrameStyle}
      onChangeCaption={onChangeCaption}
      onToggleFavorite={onToggleFavorite}
      onSaveVoiceNote={onSaveVoiceNote}
      onDeleteVoiceNote={onDeleteVoiceNote}
      onMoveToTray={onMoveToTray}
      onDeleteArtwork={onDeleteArtwork}
      onReplaceArtworkMedia={onReplaceArtworkMedia}
    />
  );

  const planTransformStyle =
    zoom !== 1 || pan.x !== 0 || pan.y !== 0
      ? ({
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        } as CSSProperties)
      : undefined;

  return (
    <div className="om-arrange-step" data-testid="step-arrange">
      <div className="om-sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Auto-arrange SegmentedControl (Section 7.7) */}
      <div className="om-arrange-toolbar">
        <div
          className="om-arrange-auto-group"
          aria-disabled={draft.artworks.length === 0 ? "true" : undefined}
        >
          <span className="om-caption om-arrange-toolbar-label">
            {t(locale, "creator.autoArrangeLabel")}
          </span>
          <SegmentedControl<AutoArrangeMode>
            ariaLabel={t(locale, "creator.autoArrangeLabel")}
            value={activeAutoMode}
            onChange={handleRequestAutoArrange}
            options={autoOptions}
          />
        </div>

        {onWalkIn3D && (
          <Button
            variant="secondary"
            size="md"
            data-testid="arrange-walk-3d-btn"
            onClick={onWalkIn3D}
          >
            {t(locale, "creator.walkIn3d")}
          </Button>
        )}
      </div>

      {selectedArtwork && (
        <InlineAlert
          tone="info"
          actionLabel={t(locale, "creator.cancelSelection")}
          onAction={() => {
            onSelectArtwork(null);
            setLiveAnnouncement(t(locale, "creator.keyboardCancelled"));
          }}
        >
          {t(locale, "creator.tapDestinationHint", { name: selectedArtwork.fileName })}
        </InlineAlert>
      )}

      {slotNotice && (
        <InlineAlert tone="danger" testId="arrange-slot-notice">
          {slotNotice}
        </InlineAlert>
      )}

      {/* Desktop 2-col (60% plan+tray / 40% Inspector) | Mobile stacked + 3-detent Inspector Sheet */}
      <div className="om-arrange-grid">
        <div className="om-arrange-main">
          <Card className="om-plan-card">
            <div className="om-plan-header">
              <div className="om-plan-meta">
                <h2 className="om-h3">{t(locale, "creator.floorPlanTitle")}</h2>
                <span className="om-small om-tabular om-plan-counts">
                  {t(locale, "creator.placedSummary", {
                    placed: formatNumber(locale, placedCount),
                    open: formatNumber(locale, openCount),
                  })}
                </span>
              </div>
              <div className="om-plan-zoom-controls">
                <IconButton
                  icon={<ZoomOut size={18} strokeWidth={1.5} aria-hidden="true" />}
                  label={t(locale, "creator.zoomOut")}
                  disabled={zoom <= 1}
                  onClick={() => {
                    const next = Math.max(1, Number((zoom - 0.35).toFixed(2)));
                    setZoom(next);
                    if (next <= 1) setPan({ x: 0, y: 0 });
                  }}
                />
                <IconButton
                  icon={<ZoomIn size={18} strokeWidth={1.5} aria-hidden="true" />}
                  label={t(locale, "creator.zoomIn")}
                  disabled={zoom >= 2.6}
                  onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.35).toFixed(2))))}
                />
                {zoom > 1 && (
                  <IconButton
                    icon={<RotateCcw size={18} strokeWidth={1.5} aria-hidden="true" />}
                    label={t(locale, "creator.zoomReset")}
                    onClick={() => {
                      setZoom(1);
                      setPan({ x: 0, y: 0 });
                    }}
                  />
                )}
              </div>
            </div>

            <div
              className="om-plan-viewport"
              onPointerDown={handlePlanPointerDown}
              onPointerMove={handlePlanPointerMove}
              onPointerUp={handlePlanPointerUp}
              onPointerCancel={handlePlanPointerUp}
            >
              <div className="om-plan-transform" style={planTransformStyle}>
                <svg
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  data-testid="arrange-floorplan-svg"
                  className="om-plan-svg"
                  role="region"
                  aria-label={t(locale, "creator.floorPlanTitle")}
                >
                  {/* Architectural rooms: quiet gallery paper/surface palette */}
                  {layout.rooms.map((room) => {
                    const pts = room.footprint
                      .map(([fx, fz]) => `${tx(fx).toFixed(1)},${tz(fz).toFixed(1)}`)
                      .join(" ");
                    const cx =
                      room.footprint.reduce((acc, p) => acc + p[0], 0) / room.footprint.length;
                    const cz =
                      room.footprint.reduce((acc, p) => acc + p[1], 0) / room.footprint.length;
                    const fill = room.kind === "cinema" ? "#EFEAE2" : "#FFFFFF";
                    const roomLabel = roomLabelById.get(room.id) ?? room.id;
                    return (
                      <g key={room.id}>
                        <polygon
                          points={pts}
                          fill={fill}
                          stroke="#1D1B19"
                          strokeWidth="1.5"
                          strokeLinejoin="miter"
                        />
                        <text
                          x={tx(cx)}
                          y={tz(cz)}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fontSize="11"
                          fontWeight="500"
                          fill="#5C5650"
                          pointerEvents="none"
                        >
                          {roomLabel}
                        </text>
                      </g>
                    );
                  })}

                  {/* Doors */}
                  {layout.doors.map((d) => {
                    const halfW = d.width * 0.5;
                    const isVert = d.rotationY === 90 || d.rotationY === 270;
                    const x1 = isVert ? d.position[0] : d.position[0] - halfW;
                    const z1 = isVert ? d.position[2] - halfW : d.position[2];
                    const x2 = isVert ? d.position[0] : d.position[0] + halfW;
                    const z2 = isVert ? d.position[2] + halfW : d.position[2];
                    return (
                      <line
                        key={d.id}
                        x1={tx(x1)}
                        y1={tz(z1)}
                        x2={tx(x2)}
                        y2={tz(z2)}
                        stroke="#F7F4EE"
                        strokeWidth="4"
                        strokeLinecap="butt"
                      />
                    );
                  })}

                  {/* Interactive wall slots */}
                  {interactiveSlots.map((slot, slotIdx) => {
                    const occupant = artworkBySlotId.get(slot.id) ?? null;
                    const isSelected = occupant !== null && occupant.id === selectedArtworkId;
                    const isCompatibleTarget =
                      activeMoveArtwork !== null &&
                      activeMoveArtwork.slotId !== slot.id &&
                      isSlotCompatibleWithArtwork(slot, activeMoveArtwork.kind);
                    const isTouchHover = touchHoverSlotId === slot.id && isCompatibleTarget;

                    const rotRad = (slot.rotationY * Math.PI) / 180;
                    const nx = Math.sin(rotRad);
                    const nz = Math.cos(rotRad);
                    const inward = slot.row === 1 ? 0.62 : 0.28;
                    const sx = tx(slot.position[0] + nx * inward);
                    const sy = tz(slot.position[2] + nz * inward);
                    const r =
                      slot.special === "cinemaScreen" ? 11 : slot.special === "mainHall" ? 10 : 8.5;

                    const fill = occupant
                      ? occupant.dominantHex
                      : isCompatibleTarget
                        ? "#F3E4E1"
                        : slot.kind === "video"
                          ? "#EFEAE2"
                          : "#FFFFFF";
                    const stroke =
                      isSelected || isTouchHover
                        ? "#8E2F2F"
                        : isCompatibleTarget
                          ? "#8E2F2F"
                          : occupant
                            ? "#1D1B19"
                            : "#8C8479";

                    const roomName = roomLabelById.get(slot.roomId) ?? slot.roomId;
                    const ariaText = occupant
                      ? `${roomName}, ${occupant.fileName}`
                      : `${roomName}, ${slot.kind === "video" ? "video" : "photo"} ${slotIdx + 1}`;

                    return (
                      <g
                        key={slot.id}
                        ref={(el) => {
                          slotRefs.current[slotIdx] = el;
                        }}
                        data-testid={`floor-slot-${slot.id}`}
                        data-slot-id={slot.id}
                        data-slot-kind={slot.kind}
                        data-occupied={occupant ? "true" : "false"}
                        role="button"
                        tabIndex={0}
                        aria-label={ariaText}
                        className="om-plan-slot"
                        onClick={() => handleSlotActivate(slot, slotIdx)}
                        onKeyDown={(e) => handleSlotKeyDown(e, slot, slotIdx)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          const dragged =
                            e.dataTransfer.getData("text/plain") || draggingArtworkId || "";
                          handleSlotDrop(slot, dragged, slotIdx);
                        }}
                      >
                        <circle cx={sx} cy={sy} r={Math.max(15, r + 6)} fill="transparent" />
                        {isCompatibleTarget && (
                          <circle
                            cx={sx}
                            cy={sy}
                            r={r + 5}
                            fill="#F3E4E1"
                            fillOpacity={isTouchHover ? "0.95" : "0.6"}
                            stroke="#8E2F2F"
                            strokeWidth="1.5"
                          />
                        )}
                        <circle
                          cx={sx}
                          cy={sy}
                          r={r}
                          fill={fill}
                          stroke={stroke}
                          strokeWidth={isSelected ? 2.8 : 1.6}
                        />
                        {occupant && (
                          <circle cx={sx} cy={sy} r={2.4} fill="#FFFFFF" pointerEvents="none" />
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
          </Card>

          {/* Horizontal scrolling 80px tray below plan (Section 7.7) */}
          <Card className="om-tray-card">
            <div className="om-tray-section">
              <div className="om-tray-head">
                <span className="om-small om-tray-title om-tabular">
                  {t(locale, "creator.unassignedTitle", {
                    count: formatNumber(locale, unassignedArtworks.length),
                  })}
                </span>
              </div>

              {unassignedArtworks.length === 0 ? (
                <p className="om-small om-tray-empty">{t(locale, "creator.unassignedEmpty")}</p>
              ) : (
                <div className="om-tray-strip" data-testid="unassigned-tray">
                  {unassignedArtworks.map((art) => {
                    const isSel = art.id === selectedArtworkId;
                    const isLifted = draggingArtworkId === art.id;
                    const thumb = thumbUrls[art.mediaId];
                    const vars = { "--om-thumb-bg": art.dominantHex } as CSSProperties;
                    return (
                      <button
                        key={art.id}
                        type="button"
                        draggable
                        data-testid={`tray-artwork-${art.id}`}
                        data-selected={isSel ? "true" : undefined}
                        data-lifted={isLifted ? "true" : undefined}
                        aria-pressed={isSel}
                        aria-label={art.fileName}
                        className="om-tray-item"
                        style={vars}
                        onDragStart={(e) => {
                          e.dataTransfer.setData("text/plain", art.id);
                          setDraggingArtworkId(art.id);
                        }}
                        onDragEnd={() => setDraggingArtworkId(null)}
                        onPointerDown={(e) => handleArtworkTouchDown(e, art.id)}
                        onPointerMove={handleArtworkTouchMove}
                        onPointerUp={handleArtworkTouchEnd}
                        onPointerCancel={handleArtworkTouchEnd}
                        onClick={() => {
                          onSelectArtwork(art.id);
                          setLiveAnnouncement(
                            t(locale, "creator.keyboardPickedUp", { name: art.fileName }),
                          );
                        }}
                      >
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={art.fileName}
                            decoding="async"
                            className="om-tray-img"
                          />
                        ) : art.kind === "video" ? (
                          <Film size={20} strokeWidth={1.5} aria-hidden="true" />
                        ) : (
                          <ImageIcon size={20} strokeWidth={1.5} aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {placedArtworks.length > 0 && (
              <div className="om-tray-section om-tray-section--divider">
                <span className="om-caption om-tray-subtitle">
                  {t(locale, "creator.placedStripLabel")}
                </span>
                <div className="om-tray-strip">
                  {placedArtworks.slice(0, 48).map((art) => {
                    const isSel = art.id === selectedArtworkId;
                    const isLifted = draggingArtworkId === art.id;
                    const thumb = thumbUrls[art.mediaId];
                    const vars = { "--om-thumb-bg": art.dominantHex } as CSSProperties;
                    return (
                      <button
                        key={art.id}
                        type="button"
                        draggable
                        data-testid={`placed-artwork-${art.id}`}
                        data-selected={isSel ? "true" : undefined}
                        data-lifted={isLifted ? "true" : undefined}
                        aria-pressed={isSel}
                        aria-label={art.fileName}
                        title={art.fileName}
                        className="om-tray-item om-tray-item--placed"
                        style={vars}
                        onDragStart={(e) => {
                          e.dataTransfer.setData("text/plain", art.id);
                          setDraggingArtworkId(art.id);
                        }}
                        onDragEnd={() => setDraggingArtworkId(null)}
                        onPointerDown={(e) => handleArtworkTouchDown(e, art.id)}
                        onPointerMove={handleArtworkTouchMove}
                        onPointerUp={handleArtworkTouchEnd}
                        onPointerCancel={handleArtworkTouchEnd}
                        onClick={() => onSelectArtwork(art.id)}
                      >
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={art.fileName}
                            decoding="async"
                            className="om-tray-img"
                          />
                        ) : art.kind === "video" ? (
                          <Film size={18} strokeWidth={1.5} aria-hidden="true" />
                        ) : (
                          <ImageIcon size={18} strokeWidth={1.5} aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </Card>
        </div>

        {/* Desktop inline Inspector Card */}
        {isDesktop && <Card className="om-inspector-card">{inspectorElement}</Card>}
      </div>

      {/* Mobile 3-detent Inspector bottom Sheet (peek 96px / half / full — Section 2A.7, R-073) */}
      {!isDesktop && (
        <Sheet
          open={mobileSheetOpen && selectedArtwork !== null}
          onClose={() => {
            setMobileSheetOpen(false);
            onSelectArtwork(null);
          }}
          title={selectedArtwork?.fileName ?? t(locale, "creator.inspectorTitle")}
          closeLabel={t(locale, "artwork.close")}
          detent={inspectorDetent}
          onDetentChange={setInspectorDetent}
          testId="arrange-inspector-sheet"
        >
          {inspectorElement}
        </Sheet>
      )}

      {/* Auto-arrange overwrite confirmation Dialog (Section 7.7) */}
      <Dialog
        open={pendingAutoPreview !== null}
        onClose={() => setPendingAutoPreview(null)}
        title={t(locale, "creator.autoConfirmTitle")}
        confirmLabel={t(locale, "creator.autoConfirmApply")}
        cancelLabel={t(locale, "creator.autoConfirmCancel")}
        confirmTestId="auto-confirm-apply"
        cancelTestId="auto-confirm-cancel"
        testId="auto-arrange-confirm"
        onConfirm={() => {
          if (pendingAutoPreview) {
            onApplyAutoArrange(pendingAutoPreview);
          }
          setPendingAutoPreview(null);
        }}
      >
        {pendingAutoPreview
          ? t(locale, "creator.autoConfirmBody", {
              mode: t(locale, `creator.autoArrange.${pendingAutoPreview.mode}` as MessageKey),
              assigned: formatNumber(locale, pendingAutoPreview.assignedCount),
              moved: formatNumber(locale, pendingAutoPreview.movedCount),
              unassigned: formatNumber(locale, pendingAutoPreview.unassignedCount),
            })
          : null}
      </Dialog>
    </div>
  );
}
