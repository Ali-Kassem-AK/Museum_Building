import { memo, useEffect, useMemo } from "react";
import type {
  GuestbookEntry,
  Locale,
  MuseumLayout,
  MuseumWallText,
} from "@our-museum/shared";
import { GuestbookWall3D } from "./GuestbookWall3D.js";
import { WallTextMesh } from "./WallTextMesh.js";
import { sharedWallTextTextureCache } from "./wallTextCanvas.js";

export interface WallTextDiagnosticsSnapshot {
  wallTextCount: number;
  renderedWallTextCount: number;
  stylesUsed: string[];
  hasWelcomeWall: boolean;
  hasFinalMessageWall: boolean;
  hasGuestbookWall: boolean;
  guestbookEntryCount: number;
  textureCacheSize: number;
}

export interface WallTextLayerProps {
  layout: MuseumLayout;
  wallTexts: readonly MuseumWallText[];
  guestbookEntries: readonly GuestbookEntry[];
  allowGuestbook: boolean;
  locale: Locale;
  guestbookPage?: number;
  reducedMotion?: boolean;
  highlightedSlotId?: string | null;
  onSelectTextSlot?: (slotId: string) => void;
  onOpenGuestbook?: () => void;
  onDiagnostics?: (snapshot: WallTextDiagnosticsSnapshot) => void;
}

/**
 * Scene-level Phase 7 3D Wall-Text & Guestbook Layer.
 *
 * Mounts every saved `MuseumWallText` onto its exact `MuseumSlot` in `layout.slots`
 * and renders the interactive physical Guestbook Wall on the museum's `special: "guestbook"` slot.
 */
export const WallTextLayer = memo(function WallTextLayer({
  layout,
  wallTexts,
  guestbookEntries,
  allowGuestbook,
  locale,
  guestbookPage = 0,
  reducedMotion,
  highlightedSlotId = null,
  onSelectTextSlot,
  onOpenGuestbook,
  onDiagnostics,
}: WallTextLayerProps) {
  const slotById = useMemo(
    () => new Map(layout.slots.map((s) => [s.id, s])),
    [layout.slots],
  );

  const guestbookSlot = useMemo(
    () => layout.slots.find((s) => s.special === "guestbook") ?? null,
    [layout.slots],
  );

  const guestbookTitleWallText = useMemo(
    () =>
      wallTexts.find(
        (wt) =>
          wt.role === "guestbookTitle" ||
          (guestbookSlot !== null && wt.slotId === guestbookSlot.id),
      ),
    [wallTexts, guestbookSlot],
  );

  const regularWallTexts = useMemo(
    () =>
      wallTexts.filter((wt) => {
        if (guestbookSlot && wt.slotId === guestbookSlot.id) return false;
        const slot = slotById.get(wt.slotId);
        return Boolean(slot && (slot.kind === "text" || slot.kind === "any"));
      }),
    [wallTexts, guestbookSlot, slotById],
  );

  useEffect(() => {
    if (!onDiagnostics) return;
    const stylesUsed = Array.from(new Set(wallTexts.map((w) => w.styleId)));
    onDiagnostics({
      wallTextCount: wallTexts.length,
      renderedWallTextCount: regularWallTexts.length + (guestbookSlot ? 1 : 0),
      stylesUsed,
      hasWelcomeWall: regularWallTexts.some((w) => slotById.get(w.slotId)?.special === "welcome"),
      hasFinalMessageWall: regularWallTexts.some(
        (w) => slotById.get(w.slotId)?.special === "message",
      ),
      hasGuestbookWall: guestbookSlot !== null,
      guestbookEntryCount: guestbookEntries.length,
      textureCacheSize: sharedWallTextTextureCache.size,
    });
  }, [
    onDiagnostics,
    wallTexts,
    regularWallTexts,
    guestbookSlot,
    slotById,
    guestbookEntries.length,
  ]);

  return (
    <group name="wall-text-layer">
      {regularWallTexts.map((wt) => {
        const slot = slotById.get(wt.slotId);
        if (!slot) return null;
        return (
          <WallTextMesh
            key={wt.id}
            wallText={wt}
            slot={slot}
            locale={locale}
            reducedMotion={reducedMotion}
            highlighted={highlightedSlotId === slot.id}
            onSelectSlot={onSelectTextSlot}
          />
        );
      })}

      {guestbookSlot && (
        <GuestbookWall3D
          slot={guestbookSlot}
          titleWallText={guestbookTitleWallText}
          entries={guestbookEntries}
          locale={locale}
          allowGuestbook={allowGuestbook}
          page={guestbookPage}
          reducedMotion={reducedMotion}
          highlighted={highlightedSlotId === guestbookSlot.id}
          onOpenGuestbook={onOpenGuestbook}
        />
      )}
    </group>
  );
});
