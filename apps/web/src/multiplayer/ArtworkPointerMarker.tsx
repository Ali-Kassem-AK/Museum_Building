import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import type { MuseumArtwork, MuseumLayout, MuseumRtPointedArtwork } from "@our-museum/shared";

/**
 * Visible 3D highlight frame & pulsing indicator displayed over the artwork that a
 * participant is currently pointing to during a shared visit.
 */
export function ArtworkPointerMarker({
  layout,
  artworks,
  pointedArtwork,
}: {
  layout: MuseumLayout;
  artworks: readonly MuseumArtwork[];
  pointedArtwork: MuseumRtPointedArtwork | null;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const ringRef = useRef<THREE.Mesh>(null);

  const placement = useMemo(() => {
    if (!pointedArtwork) return null;
    const art = artworks.find((a) => a.id === pointedArtwork.artworkId);
    if (!art) return null;
    const slot = layout.slots.find((s) => s.id === art.slotId);
    if (!slot) return null;
    const rotRad = (slot.rotationY * Math.PI) / 180;
    // Offset slightly in front of artwork surface so highlight is always cleanly visible
    const nx = Math.sin(rotRad);
    const nz = Math.cos(rotRad);
    const w = Math.min(slot.maxWidth, 1.55) + 0.18;
    const h = Math.min(slot.maxHeight, 1.25) + 0.18;
    return {
      pos: [slot.position[0] + nx * 0.09, slot.position[1], slot.position[2] + nz * 0.09] as [
        number,
        number,
        number,
      ],
      rotY: rotRad,
      w,
      h,
    };
  }, [artworks, layout.slots, pointedArtwork]);

  useFrame((state) => {
    if (!placement) return;
    const pulse = 1 + Math.sin(state.clock.elapsedTime * 4.5) * 0.04;
    if (groupRef.current) {
      groupRef.current.scale.set(pulse, pulse, 1);
    }
    if (ringRef.current) {
      ringRef.current.position.y = placement.h / 2 + 0.24 + Math.sin(state.clock.elapsedTime * 5) * 0.06;
    }
  });

  if (!placement) return null;

  const barThickness = 0.045;

  return (
    <group position={placement.pos} rotation={[0, placement.rotY, 0]} name="artwork-pointer-marker">
      <group ref={groupRef}>
        {/* Top bar */}
        <mesh position={[0, placement.h / 2, 0]}>
          <boxGeometry args={[placement.w + barThickness, barThickness, 0.025]} />
          <meshBasicMaterial color="#F43F5E" />
        </mesh>
        {/* Bottom bar */}
        <mesh position={[0, -placement.h / 2, 0]}>
          <boxGeometry args={[placement.w + barThickness, barThickness, 0.025]} />
          <meshBasicMaterial color="#F43F5E" />
        </mesh>
        {/* Left bar */}
        <mesh position={[-placement.w / 2, 0, 0]}>
          <boxGeometry args={[barThickness, placement.h, 0.025]} />
          <meshBasicMaterial color="#F43F5E" />
        </mesh>
        {/* Right bar */}
        <mesh position={[placement.w / 2, 0, 0]}>
          <boxGeometry args={[barThickness, placement.h, 0.025]} />
          <meshBasicMaterial color="#F43F5E" />
        </mesh>
      </group>

      {/* Floating beacon diamond above the artwork */}
      <mesh ref={ringRef} position={[0, placement.h / 2 + 0.24, 0.02]} rotation={[0, 0, Math.PI / 4]}>
        <boxGeometry args={[0.16, 0.16, 0.06]} />
        <meshBasicMaterial color="#FB7185" />
      </mesh>
    </group>
  );
}
