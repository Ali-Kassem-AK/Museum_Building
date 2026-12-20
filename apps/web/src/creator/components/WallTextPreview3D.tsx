import { useEffect, useMemo } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import type {
  Locale,
  MuseumLayout,
  MuseumSlot,
  MuseumWallText,
} from "@our-museum/shared";
import { GeneratedLayoutGeometry } from "../../walk/GeneratedLayoutGeometry.js";
import { WallTextLayer } from "../../wallText/WallTextLayer.js";

const DEG_TO_RAD = Math.PI / 180;

function WallFocusCamera({ slot }: { slot: MuseumSlot }) {
  const { camera } = useThree();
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
  }, [camera, slot]);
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
            <planeGeometry args={[Math.max(0.55, s.maxWidth - 0.1), Math.max(0.45, s.maxHeight - 0.1)]} />
            <meshStandardMaterial
              color={isSel ? "#FBCFE8" : "#CCFBF1"}
              emissive={isSel ? "#E86A8A" : "#0F766E"}
              emissiveIntensity={isSel ? 0.35 : 0.12}
              roughness={0.7}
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
 * Interactive 3D museum wall preview inside the Creator Wizard's "Words on the Walls" step.
 * Positions the camera directly in front of the chosen wall inside the REAL generated museum
 * geometry, renders the live 3D `WallTextLayer`, and supports tapping/clicking text walls in 3D.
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

  return (
    <div
      data-testid="wall-text-3d-preview"
      className="relative w-full h-[250px] sm:h-[310px] rounded-2xl overflow-hidden border"
      style={{
        borderColor: "var(--om-border-soft)",
        background: "#FFEFF4",
      }}
    >
      <Canvas
        dpr={[1, 1.75]}
        camera={{ fov: 50, near: 0.08, far: 80 }}
        gl={{ antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" }}
      >
        <WallFocusCamera slot={selectedSlot} />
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
    </div>
  );
}
