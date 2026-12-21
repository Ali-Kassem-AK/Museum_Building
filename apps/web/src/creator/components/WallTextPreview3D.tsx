import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import type {
  Locale,
  MuseumLayout,
  MuseumSlot,
  MuseumWallText,
} from "@our-museum/shared";
import { t } from "@our-museum/ui";
import { GeneratedLayoutGeometry } from "../../walk/GeneratedLayoutGeometry.js";
import { WallTextLayer } from "../../wallText/WallTextLayer.js";

const DEG_TO_RAD = Math.PI / 180;

function WallFocusCamera({
  slot,
  invalidateKey,
}: {
  slot: MuseumSlot;
  invalidateKey: string;
}) {
  const { camera, invalidate } = useThree();

  useEffect(() => {
    const rotRad = slot.rotationY * DEG_TO_RAD;
    const nx = Math.sin(rotRad);
    const nz = Math.cos(rotRad);
    const dist = Math.max(1.85, Math.min(2.6, Math.max(slot.maxWidth, slot.maxHeight) * 1.3));
    camera.position.set(
      slot.position[0] + nx * dist,
      slot.position[1] + 0.05,
      slot.position[2] + nz * dist,
    );
    camera.lookAt(slot.position[0], slot.position[1], slot.position[2]);
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, invalidate, slot]);

  // Re-render demand frame whenever wall text content/style/locale updates or fonts resolve
  useEffect(() => {
    invalidate();
    const timer = window.setTimeout(() => invalidate(), 360);
    return () => window.clearTimeout(timer);
  }, [invalidate, invalidateKey]);

  return null;
}

function SelectableEmptyTextSlots({
  slots,
  occupiedIds,
  selectedSlotId,
  onSelectSlot,
}: {
  slots: readonly MuseumSlot[];
  occupiedIds: ReadonlySet<string>;
  selectedSlotId: string;
  onSelectSlot: (slotId: string) => void;
}) {
  return (
    <group name="selectable-empty-text-slots">
      {slots.map((s) => {
        if (occupiedIds.has(s.id)) return null;
        const rotRad = s.rotationY * DEG_TO_RAD;
        const nx = Math.sin(rotRad);
        const nz = Math.cos(rotRad);
        const isSel = s.id === selectedSlotId;
        return (
          <mesh
            key={s.id}
            position={[s.position[0] + nx * 0.03, s.position[1], s.position[2] + nz * 0.03]}
            rotation={[0, rotRad, 0]}
            onClick={(e) => {
              e.stopPropagation();
              onSelectSlot(s.id);
            }}
          >
            <planeGeometry
              args={[Math.max(0.55, s.maxWidth - 0.1), Math.max(0.45, s.maxHeight - 0.1)]}
            />
            <meshStandardMaterial
              color={isSel ? "#F3E4E1" : "#E2DCD2"}
              emissive={isSel ? "#8E2F2F" : "#5C5650"}
              emissiveIntensity={isSel ? 0.16 : 0.05}
              roughness={0.85}
            />
          </mesh>
        );
      })}
    </group>
  );
}

export interface WallTextPreview3DProps {
  layout: MuseumLayout;
  wallTexts: readonly MuseumWallText[];
  selectedSlot: MuseumSlot;
  allowGuestbook: boolean;
  locale: Locale;
  reducedMotion: boolean;
  onSelectSlot: (slotId: string) => void;
}

/**
 * Embedded 3D wall preview for Step 6 Words (Section 2A.6 & 7.8, R-061, R-237):
 * - Renders strictly on demand (`frameloop="demand"`) instead of a continuous loop
 * - Caps `devicePixelRatio` at 1.5
 * - Pauses & unmounts WebGL context when off-screen (IntersectionObserver) or tab hidden
 *   (`visibilitychange`) so only one WebGL context ever exists at a time.
 */
export function WallTextPreview3D({
  layout,
  wallTexts,
  selectedSlot,
  allowGuestbook,
  locale,
  reducedMotion,
  onSelectSlot,
}: WallTextPreview3DProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(true);
  const [tabVisible, setTabVisible] = useState(() =>
    typeof document === "undefined" ? true : document.visibilityState !== "hidden",
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVis = () => setTabVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const el = hostRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        setInView(entries.some((e) => e.isIntersecting));
      },
      { rootMargin: "120px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const textSlots = useMemo(
    () => layout.slots.filter((s) => s.kind === "text" || s.kind === "any"),
    [layout.slots],
  );

  const occupiedSlotIds = useMemo(() => {
    const set = new Set<string>();
    for (const wt of wallTexts) set.add(wt.slotId);
    const gb = layout.slots.find((s) => s.special === "guestbook");
    if (gb) set.add(gb.id);
    return set;
  }, [wallTexts, layout.slots]);

  const invalidateKey = useMemo(() => {
    const active = wallTexts.find((w) => w.slotId === selectedSlot.id);
    return [
      selectedSlot.id,
      locale,
      allowGuestbook ? "1" : "0",
      reducedMotion ? "1" : "0",
      active?.text.en ?? "",
      active?.text.ar ?? "",
      active?.styleId ?? "",
      active?.fontId ?? "",
      active?.color ?? "",
      active?.scale ?? 1,
      active?.direction ?? "auto",
      active?.animation ?? "none",
      wallTexts.length,
    ].join("|");
  }, [allowGuestbook, locale, reducedMotion, selectedSlot.id, wallTexts]);

  const shouldRenderCanvas = inView && tabVisible;

  return (
    <div
      ref={hostRef}
      data-testid="wall-text-3d-preview"
      className="om-wall-preview-stage"
    >
      {shouldRenderCanvas ? (
        <Canvas
          frameloop="demand"
          dpr={[1, 1.5]}
          camera={{ fov: 50, near: 0.08, far: 80 }}
          gl={{ antialias: true, preserveDrawingBuffer: true, powerPreference: "default" }}
        >
          <WallFocusCamera slot={selectedSlot} invalidateKey={invalidateKey} />
          <GeneratedLayoutGeometry layout={layout} occupiedSlotIds={occupiedSlotIds} />
          <WallTextLayer
            layout={layout}
            wallTexts={wallTexts}
            guestbookEntries={[]}
            allowGuestbook={allowGuestbook}
            locale={locale}
            reducedMotion={reducedMotion}
            highlightedSlotId={selectedSlot.id}
            onSelectTextSlot={onSelectSlot}
            onOpenGuestbook={() => {
              const gb = layout.slots.find((s) => s.special === "guestbook");
              if (gb) onSelectSlot(gb.id);
            }}
          />
          <SelectableEmptyTextSlots
            slots={textSlots}
            occupiedIds={occupiedSlotIds}
            selectedSlotId={selectedSlot.id}
            onSelectSlot={onSelectSlot}
          />
        </Canvas>
      ) : (
        <div className="om-wall-preview-paused">
          <span className="om-small">{t(locale, "walls.previewPaused")}</span>
        </div>
      )}
    </div>
  );
}
