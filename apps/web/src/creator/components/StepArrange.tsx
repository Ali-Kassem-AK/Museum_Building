import { useMemo, useState } from "react";
import type { Locale, MuseumLayout, MuseumSlot } from "@our-museum/shared";
import { t } from "@our-museum/ui";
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
  canUndo: boolean;
  canRedo: boolean;
  onSelectArtwork: (artworkId: string | null) => void;
  onAssignToSlot: (artworkId: string, slotId: string) => boolean;
  onMoveToTray: (artworkId: string) => void;
  onDeleteArtwork: (artworkId: string) => void;
  onApplyAutoArrange: (preview: AutoArrangePreview) => void;
  onChangeFrameStyle: (artworkId: string, frameStyleId: string) => void;
  onChangeCaption: (artworkId: string, captionText: string) => void;
  onToggleFavorite: (artworkId: string) => void;
  onSaveVoiceNote: (artworkId: string, recording: RecordedVoiceResult) => Promise<boolean> | boolean;
  onDeleteVoiceNote: (artworkId: string) => void;
  onUndo: () => void;
  onRedo: () => void;
}

const AUTO_MODES: readonly AutoArrangeMode[] = ["date", "color", "story", "shuffle"];

export function StepArrange({
  locale,
  draft,
  layout,
  thumbUrls,
  voiceUrls,
  selectedArtworkId,
  canUndo,
  canRedo,
  onSelectArtwork,
  onAssignToSlot,
  onMoveToTray,
  onDeleteArtwork,
  onApplyAutoArrange,
  onChangeFrameStyle,
  onChangeCaption,
  onToggleFavorite,
  onSaveVoiceNote,
  onDeleteVoiceNote,
  onUndo,
  onRedo,
}: StepArrangeProps) {
  const [draggingArtworkId, setDraggingArtworkId] = useState<string | null>(null);
  const [slotNotice, setSlotNotice] = useState<string | null>(null);
  const [pendingAutoPreview, setPendingAutoPreview] = useState<AutoArrangePreview | null>(null);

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

  const selectedArtwork = useMemo(
    () => draft.artworks.find((a) => a.id === selectedArtworkId) ?? null,
    [draft.artworks, selectedArtworkId],
  );

  const activeMoveArtwork = useMemo(() => {
    if (draggingArtworkId) {
      return draft.artworks.find((a) => a.id === draggingArtworkId) ?? selectedArtwork;
    }
    return selectedArtwork;
  }, [draggingArtworkId, draft.artworks, selectedArtwork]);

  // Interactive SVG floor-plan transform from real Phase 2 layout.minimap.bounds
  const [minX, minZ] = layout.minimap.bounds.min;
  const [maxX, maxZ] = layout.minimap.bounds.max;
  const worldW = Math.max(4, maxX - minX);
  const worldH = Math.max(4, maxZ - minZ);
  const svgW = 680;
  const svgH = 440;
  const pad = 28;
  const scale = Math.min((svgW - pad * 2) / worldW, (svgH - pad * 2) / worldH);
  const offX = pad + (svgW - pad * 2 - worldW * scale) * 0.5;
  const offY = pad + (svgH - pad * 2 - worldH * scale) * 0.5;
  const tx = (x: number) => offX + (x - minX) * scale;
  const tz = (z: number) => offY + (maxZ - z) * scale;

  const interactiveSlots = useMemo(
    () => layout.slots.filter((s) => s.kind === "image" || s.kind === "video" || s.kind === "any"),
    [layout.slots],
  );

  const placedCount = draft.artworks.filter((a) => a.slotId !== null).length;
  const openCount = Math.max(0, interactiveSlots.length - placedCount);

  const handleRequestAutoArrange = (mode: AutoArrangeMode) => {
    const preview = computeAutoArrangePreview(draft, mode);
    if (!preview) return;
    setSlotNotice(null);
    // Require explicit preview confirmation when replacing an existing manual arrangement
    if (draft.hasManualArrangement && draft.artworks.length > 0) {
      setPendingAutoPreview(preview);
    } else {
      onApplyAutoArrange(preview);
    }
  };

  const handleSlotActivate = (slot: MuseumSlot) => {
    setSlotNotice(null);
    const occupant = artworkBySlotId.get(slot.id) ?? null;

    // If an artwork is currently selected, tapping another valid slot places/swaps it there
    if (selectedArtwork && selectedArtwork.slotId !== slot.id) {
      if (!isSlotCompatibleWithArtwork(slot, selectedArtwork.kind)) {
        setSlotNotice(t(locale, "creator.slotIncompatible"));
        return;
      }
      const ok = onAssignToSlot(selectedArtwork.id, slot.id);
      if (!ok) {
        setSlotNotice(t(locale, "creator.slotIncompatible"));
      }
      return;
    }

    // Otherwise select the slot's occupant for customization
    if (occupant) {
      onSelectArtwork(occupant.id);
    }
  };

  const handleSlotDrop = (slot: MuseumSlot, draggedId: string) => {
    setDraggingArtworkId(null);
    setSlotNotice(null);
    if (!draggedId) return;
    const ok = onAssignToSlot(draggedId, slot.id);
    if (!ok) {
      setSlotNotice(t(locale, "creator.slotIncompatible"));
    } else {
      onSelectArtwork(draggedId);
    }
  };

  const selectedVoiceNote = selectedArtwork?.audioNoteId
    ? draft.voiceNotes[selectedArtwork.audioNoteId] ?? null
    : null;

  return (
    <div className="flex flex-col gap-4" data-testid="step-arrange">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold m-0 leading-snug" style={{ color: "var(--om-ink)" }}>
            {t(locale, "creator.arrangeHeading")}
          </h2>
          <p className="text-xs sm:text-sm m-0 mt-0.5" style={{ color: "var(--om-ink-muted)" }}>
            {t(locale, "creator.arrangeHint")}
          </p>
        </div>

        {/* Undo / Redo toolbar */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="creator-undo-btn"
            disabled={!canUndo}
            onClick={onUndo}
            className="min-h-[44px] rounded-full px-3.5 text-xs sm:text-sm font-bold border disabled:opacity-40"
            style={{
              background: "#ffffff",
              borderColor: "var(--om-border-soft)",
              color: "var(--om-ink)",
            }}
          >
            ↩ {t(locale, "creator.undo")}
          </button>
          <button
            type="button"
            data-testid="creator-redo-btn"
            disabled={!canRedo}
            onClick={onRedo}
            className="min-h-[44px] rounded-full px-3.5 text-xs sm:text-sm font-bold border disabled:opacity-40"
            style={{
              background: "#ffffff",
              borderColor: "var(--om-border-soft)",
              color: "var(--om-ink)",
            }}
          >
            ↪ {t(locale, "creator.redo")}
          </button>
        </div>
      </div>

      {/* Auto-Arrange bar (4 deterministic modes) */}
      <div
        className="rounded-2xl p-3 flex flex-wrap items-center gap-2"
        style={{
          background: "var(--om-surface)",
          border: "1px solid var(--om-border-soft)",
        }}
      >
        <span className="text-xs font-bold me-1" style={{ color: "var(--om-ink-muted)" }}>
          ✨ {t(locale, "creator.autoArrangeLabel")}
        </span>
        {AUTO_MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            data-testid={`auto-arrange-${mode}`}
            disabled={draft.artworks.length === 0}
            onClick={() => handleRequestAutoArrange(mode)}
            className="min-h-[40px] rounded-full px-3.5 text-xs font-bold border transition-transform active:scale-95 disabled:opacity-40"
            style={{
              background: "var(--om-surface-soft)",
              borderColor: "var(--om-border-soft)",
              color: "var(--om-ink)",
            }}
          >
            {t(locale, `creator.autoArrange.${mode}` as Parameters<typeof t>[1])}
          </button>
        ))}
      </div>

      {/* Confirmation preview banner before replacing a manual arrangement */}
      {pendingAutoPreview && (
        <div
          role="alertdialog"
          data-testid="auto-arrange-confirm"
          className="rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
          style={{
            background: "#fffbeb",
            border: "2px solid #fbbf24",
            color: "#78350f",
          }}
        >
          <div className="flex flex-col gap-0.5 flex-1 min-w-[200px]">
            <strong className="text-sm">{t(locale, "creator.autoConfirmTitle")}</strong>
            <span className="text-xs">
              {t(locale, "creator.autoConfirmBody", {
                mode: t(
                  locale,
                  `creator.autoArrange.${pendingAutoPreview.mode}` as Parameters<typeof t>[1],
                ),
                assigned: pendingAutoPreview.assignedCount,
                moved: pendingAutoPreview.movedCount,
                unassigned: pendingAutoPreview.unassignedCount,
              })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="auto-confirm-apply"
              onClick={() => {
                onApplyAutoArrange(pendingAutoPreview);
                setPendingAutoPreview(null);
              }}
              className="min-h-[44px] rounded-full px-4 text-xs font-bold text-white"
              style={{ background: "var(--om-primary-deep)" }}
            >
              {t(locale, "creator.autoConfirmApply")}
            </button>
            <button
              type="button"
              data-testid="auto-confirm-cancel"
              onClick={() => setPendingAutoPreview(null)}
              className="min-h-[44px] rounded-full px-3.5 text-xs font-bold border"
              style={{ background: "#ffffff", borderColor: "#fcd34d", color: "#78350f" }}
            >
              {t(locale, "creator.autoConfirmCancel")}
            </button>
          </div>
        </div>
      )}

      {/* Active tap-to-place helper banner */}
      {selectedArtwork && (
        <div
          className="rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold"
          style={{
            background: "var(--om-secondary)",
            color: "var(--om-ink)",
          }}
        >
          <span>
            👆 {t(locale, "creator.tapDestinationHint", { name: selectedArtwork.fileName })}
          </span>
          <button
            type="button"
            onClick={() => onSelectArtwork(null)}
            className="min-h-[36px] rounded-full px-3 text-xs font-bold"
            style={{ background: "#ffffff", color: "var(--om-ink)" }}
          >
            {t(locale, "creator.cancelSelection")}
          </button>
        </div>
      )}

      {slotNotice && (
        <div
          role="status"
          data-testid="arrange-slot-notice"
          className="rounded-2xl px-3.5 py-2.5 text-xs font-semibold"
          style={{ background: "#fff1f2", color: "#9f1239", border: "1px solid #fda4af" }}
        >
          {slotNotice}
        </div>
      )}

      {/* Responsive split: Top-Down Interactive Floor Plan + Unassigned Tray + Inspector */}
      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr] items-start">
        <div className="flex flex-col gap-3 min-w-0">
          {/* Interactive Top-Down Museum Floor Plan */}
          <div
            className="rounded-3xl p-3 sm:p-4"
            style={{
              background: "var(--om-surface)",
              border: "1px solid var(--om-border-soft)",
              boxShadow: "var(--om-shadow-card)",
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="text-sm font-bold" style={{ color: "var(--om-ink)" }}>
                🗺️ {t(locale, "creator.floorPlanTitle")}
              </span>
              <span className="text-xs font-semibold" style={{ color: "var(--om-ink-muted)" }}>
                {t(locale, "creator.placedSummary", { placed: placedCount, open: openCount })}
              </span>
            </div>

            <div className="w-full overflow-hidden rounded-2xl" style={{ background: "#faf5f7", border: "1px solid var(--om-border-soft)" }}>
              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                data-testid="arrange-floorplan-svg"
                className="w-full h-auto block select-none"
                role="region"
                aria-label={t(locale, "creator.floorPlanTitle")}
              >
                {/* Rooms */}
                {layout.rooms.map((room) => {
                  const pts = room.footprint
                    .map(([fx, fz]) => `${tx(fx).toFixed(1)},${tz(fz).toFixed(1)}`)
                    .join(" ");
                  const cx =
                    room.footprint.reduce((acc, p) => acc + p[0], 0) / room.footprint.length;
                  const cz =
                    room.footprint.reduce((acc, p) => acc + p[1], 0) / room.footprint.length;
                  const fill =
                    room.kind === "lobby"
                      ? "#fce7f3"
                      : room.kind === "hall"
                        ? "#fef3c7"
                        : room.kind === "cinema"
                          ? "#ede9fe"
                          : room.kind === "nook"
                            ? "#dcfce7"
                            : "#f1f5f9";
                  const roomLabel =
                    locale === "ar" ? room.name.ar ?? room.name.en : room.name.en;
                  return (
                    <g key={room.id}>
                      <polygon
                        points={pts}
                        fill={fill}
                        stroke="#7d5a68"
                        strokeWidth="2"
                      />
                      <text
                        x={tx(cx)}
                        y={tz(cz)}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fontSize="11"
                        fontWeight="700"
                        fill="#4a2e3a"
                        opacity="0.72"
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
                      stroke="#f59e0b"
                      strokeWidth="4"
                      strokeLinecap="round"
                    />
                  );
                })}

                {/* Interactive Wall Slots (image & video) */}
                {interactiveSlots.map((slot) => {
                  const occupant = artworkBySlotId.get(slot.id) ?? null;
                  const isSelected = occupant !== null && occupant.id === selectedArtworkId;
                  const isCompatibleTarget =
                    activeMoveArtwork !== null &&
                    activeMoveArtwork.slotId !== slot.id &&
                    isSlotCompatibleWithArtwork(slot, activeMoveArtwork.kind);

                  const rotRad = (slot.rotationY * Math.PI) / 180;
                  const nx = Math.sin(rotRad);
                  const nz = Math.cos(rotRad);
                  // Offset marker slightly inward from wall center (and stagger salon row 1 slightly so both rows remain tappable!)
                  const inward = slot.row === 1 ? 0.62 : 0.28;
                  const sx = tx(slot.position[0] + nx * inward);
                  const sy = tz(slot.position[2] + nz * inward);
                  const r = slot.special === "cinemaScreen" ? 11 : slot.special === "mainHall" ? 10 : 8.5;

                  const fill = occupant
                    ? occupant.dominantHex
                    : slot.kind === "video"
                      ? "#c4b5fd"
                      : "#ffffff";
                  const stroke = isSelected
                    ? "#be185d"
                    : isCompatibleTarget
                      ? "#10b981"
                      : occupant
                        ? "#4a2e3a"
                        : "#9d7a89";

                  return (
                    <g
                      key={slot.id}
                      data-testid={`floor-slot-${slot.id}`}
                      data-slot-kind={slot.kind}
                      data-occupied={occupant ? "true" : "false"}
                      role="button"
                      tabIndex={0}
                      aria-label={`${slot.id} (${slot.kind})`}
                      className="cursor-pointer"
                      onClick={() => handleSlotActivate(slot)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleSlotActivate(slot);
                        }
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const dragged = e.dataTransfer.getData("text/plain") || draggingArtworkId || "";
                        handleSlotDrop(slot, dragged);
                      }}
                    >
                      {/* Generous invisible hit circle for comfortable mobile tapping */}
                      <circle cx={sx} cy={sy} r={Math.max(14, r + 5)} fill="transparent" />
                      {isCompatibleTarget && (
                        <circle
                          cx={sx}
                          cy={sy}
                          r={r + 4}
                          fill="none"
                          stroke="#10b981"
                          strokeWidth="2"
                          strokeDasharray="3,2"
                        />
                      )}
                      <circle
                        cx={sx}
                        cy={sy}
                        r={r}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isSelected ? 3.2 : 2}
                      />
                      {occupant && (
                        <text
                          x={sx}
                          y={sy + 0.5}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fontSize="8"
                          fontWeight="800"
                          fill="#ffffff"
                          pointerEvents="none"
                        >
                          {occupant.isFavorite ? "♥" : occupant.kind === "video" ? "▶" : "✓"}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Unassigned & Placed Quick Tray (draggable on desktop, tappable on mobile) */}
          <div
            className="rounded-3xl p-4 flex flex-col gap-3"
            style={{
              background: "var(--om-surface)",
              border: "1px solid var(--om-border-soft)",
            }}
          >
            <span className="text-xs sm:text-sm font-bold" style={{ color: "var(--om-ink)" }}>
              🧺 {t(locale, "creator.unassignedTitle", { count: unassignedArtworks.length })}
            </span>

            {unassignedArtworks.length === 0 ? (
              <p className="text-xs m-0" style={{ color: "var(--om-mint-text)" }}>
                ✓ {t(locale, "creator.unassignedEmpty")}
              </p>
            ) : (
              <div className="flex flex-wrap gap-2" data-testid="unassigned-tray">
                {unassignedArtworks.map((art) => {
                  const isSel = art.id === selectedArtworkId;
                  const thumb = thumbUrls[art.mediaId];
                  return (
                    <button
                      key={art.id}
                      type="button"
                      draggable
                      data-testid={`tray-artwork-${art.id}`}
                      onDragStart={(e) => {
                        e.dataTransfer.setData("text/plain", art.id);
                        setDraggingArtworkId(art.id);
                      }}
                      onDragEnd={() => setDraggingArtworkId(null)}
                      onClick={() => onSelectArtwork(art.id)}
                      className="min-h-[52px] rounded-2xl p-1.5 pe-3 flex items-center gap-2 border transition-all"
                      style={{
                        background: isSel ? "var(--om-secondary)" : "#ffffff",
                        borderColor: isSel ? "var(--om-primary-deep)" : "var(--om-border-soft)",
                      }}
                    >
                      <span
                        className="w-10 h-10 rounded-xl overflow-hidden shrink-0 flex items-center justify-center"
                        style={{ background: art.dominantHex }}
                      >
                        {thumb ? (
                          <img src={thumb} alt={art.fileName} className="w-full h-full object-cover" />
                        ) : (
                          <span>{art.kind === "video" ? "🎬" : "🖼️"}</span>
                        )}
                      </span>
                      <span className="text-xs font-bold max-w-[120px] truncate" style={{ color: "var(--om-ink)" }}>
                        {art.fileName}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Quick strip of placed artworks for easy tap/drag selection */}
            {draft.artworks.some((a) => a.slotId !== null) && (
              <div className="flex flex-wrap gap-1.5 pt-1 border-t" style={{ borderColor: "var(--om-border-soft)" }}>
                {draft.artworks
                  .filter((a) => a.slotId !== null)
                  .slice(0, 32)
                  .map((art) => {
                    const isSel = art.id === selectedArtworkId;
                    const thumb = thumbUrls[art.mediaId];
                    return (
                      <button
                        key={art.id}
                        type="button"
                        draggable
                        data-testid={`placed-artwork-${art.id}`}
                        onDragStart={(e) => {
                          e.dataTransfer.setData("text/plain", art.id);
                          setDraggingArtworkId(art.id);
                        }}
                        onDragEnd={() => setDraggingArtworkId(null)}
                        onClick={() => onSelectArtwork(art.id)}
                        title={art.fileName}
                        className="w-11 h-11 rounded-xl overflow-hidden p-0 border-2 transition-transform active:scale-95"
                        style={{
                          minHeight: "44px",
                          background: art.dominantHex,
                          borderColor: isSel ? "var(--om-primary-deep)" : "var(--om-border-soft)",
                        }}
                      >
                        {thumb ? (
                          <img src={thumb} alt={art.fileName} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-xs text-white font-bold">
                            {art.kind === "video" ? "🎬" : "🖼️"}
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            )}
          </div>
        </div>

        {/* Per-picture customization inspector */}
        <ArtworkInspector
          locale={locale}
          artwork={selectedArtwork}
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
        />
      </div>
    </div>
  );
}
