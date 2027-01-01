import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { MuseumLayout, ThemePack } from "@our-museum/shared";
import { ThemedMuseumScene } from "../themes/kit/ThemedMuseumScene.js";
import type { GlbModelPlacement } from "../themes/kit/ThemeGlbLayer.js";
import type { ThemePropsSceneData } from "../themes/kit/props.js";
import {
  buildGeneratedSceneData,
  type BoxInstanceSpec,
} from "./generatedLayoutMeshData.js";
import { getQualityTierConfig, type QualityTier } from "./qualityTier.js";

function InstancedBoxLayer({
  items,
  roughness = 0.85,
  metalness = 0.05,
  useLambert = false,
}: {
  items: readonly BoxInstanceSpec[];
  roughness?: number;
  metalness?: number;
  useLambert?: boolean;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);

  const geometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const material = useMemo(
    () =>
      useLambert
        ? new THREE.MeshLambertMaterial({ color: "#ffffff" })
        : new THREE.MeshStandardMaterial({
            color: "#ffffff",
            roughness,
            metalness,
          }),
    [roughness, metalness, useLambert],
  );

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || items.length === 0) return;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let i = 0; i < items.length; i += 1) {
      const it = items[i]!;
      dummy.position.set(it.position[0], it.position[1], it.position[2]);
      dummy.rotation.set(0, it.rotationYRad, 0);
      dummy.scale.set(it.scale[0], it.scale[1], it.scale[2]);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.set(it.color);
      mesh.setColorAt(i, color);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
  }, [items, geometry, material]);

  if (items.length === 0) return null;

  return (
    <instancedMesh
      key={items.length}
      name="layout_instanced_boxes"
      ref={meshRef}
      args={[undefined, undefined, items.length]}
      geometry={geometry}
      material={material}
    />
  );
}

/**
 * Low-draw-call InstancedMesh renderer for any generated single-level MuseumLayout.
 * Visual walls/lintels match layout.colliders 1:1 so doorways are genuine open passages.
 */
export const GeneratedLayoutGeometry = memo(function GeneratedLayoutGeometry({
  layout,
  occupiedSlotIds,
  qualityTier = "high",
  shadowsEnabled = true,
  effectsEnabled = true,
  themePack,
  precomputedProps,
  glbPlacements,
  inspectedModelId = null,
  onInspectModel,
}: {
  layout: MuseumLayout;
  occupiedSlotIds?: ReadonlySet<string>;
  qualityTier?: QualityTier;
  shadowsEnabled?: boolean;
  effectsEnabled?: boolean;
  themePack?: ThemePack | null;
  precomputedProps?: ThemePropsSceneData;
  glbPlacements?: readonly GlbModelPlacement[];
  inspectedModelId?: string | null;
  onInspectModel?: (placement: GlbModelPlacement) => void;
}) {
  const useLambert = getQualityTierConfig(qualityTier).useLambertMaterials || !effectsEnabled;
  const data = useMemo(
    () => (themePack ? null : buildGeneratedSceneData(layout, occupiedSlotIds)),
    [layout, occupiedSlotIds, themePack],
  );

  if (themePack) {
    return (
      <ThemedMuseumScene
        key={`${themePack.themeId}:${themePack.version}`}
        layout={layout}
        pack={themePack}
        occupiedSlotIds={occupiedSlotIds}
        qualityTier={qualityTier}
        shadowsEnabled={shadowsEnabled}
        effectsEnabled={effectsEnabled}
        precomputedProps={precomputedProps}
        glbPlacements={glbPlacements}
        inspectedModelId={inspectedModelId}
        onInspectModel={onInspectModel}
      />
    );
  }
  if (!data) return null;
  const { centerX, centerZ, span, maxRoomHeight } = data.bounds;
  const lightY = Math.max(12, maxRoomHeight + 8);
  const lightSpread = Math.max(12, span * 0.45);

  return (
    <group name="generated-museum-layout">
      <color attach="background" args={["#FFEFF4"]} />
      <hemisphereLight args={["#FFF8F5", "#E8D5C4", 0.72]} />
      <ambientLight intensity={0.42} color="#FFF4F7" />
      <directionalLight
        position={[centerX + lightSpread, lightY, centerZ + lightSpread]}
        intensity={0.78}
        color="#FFF5E4"
      />
      <directionalLight
        position={[centerX - lightSpread, lightY * 0.85, centerZ - lightSpread]}
        intensity={0.42}
        color="#FFDCE5"
      />

      <InstancedBoxLayer items={data.floors} roughness={0.86} metalness={0.02} useLambert={useLambert} />
      <InstancedBoxLayer items={data.ceilings} roughness={0.95} metalness={0.0} useLambert={useLambert} />
      <InstancedBoxLayer items={data.walls} roughness={0.9} metalness={0.02} useLambert={useLambert} />
      <InstancedBoxLayer items={data.doorTrims} roughness={0.7} metalness={0.05} useLambert={useLambert} />
      <InstancedBoxLayer items={data.slotFrames} roughness={0.65} metalness={0.08} useLambert={useLambert} />
      <InstancedBoxLayer items={data.slotPanels} roughness={0.72} metalness={0.02} useLambert={useLambert} />
      <InstancedBoxLayer items={data.benches} roughness={0.72} metalness={0.04} useLambert={useLambert} />
    </group>
  );
});
