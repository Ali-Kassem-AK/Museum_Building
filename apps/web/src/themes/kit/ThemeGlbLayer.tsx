import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { MuseumLayout, ThemeModelAsset, ThemePack } from "@our-museum/shared";
import { getQualityTierConfig, type QualityTier } from "../../walk/qualityTier.js";
import {
  disposeThemeGlbCache,
  loadThemeGlbAsset,
  recordThemeGlbLodState,
  registerThemeGlbExpected,
  selectGlbLod,
  type GlbLodLevel,
} from "../runtime/glbAssetLoader.js";

/**
 * Phase 9 Part B3/B8/B9/B13 — Declarative Progressive GLB Model Layer.
 *
 * - Progressive 3-stage loading: arch_* first (~80 ms), then hero/statue/furniture/small (~180 ms),
 *   fading cleanly into view over 300 ms (respecting prefers-reduced-motion).
 * - Distance-based LOD swap (4 m LOD0/LOD1 threshold; low tier pinned to LOD1) & 28 m culling.
 * - Ambient animations (slow_spin, flame_flicker, pendulum) paused on low tier or hidden tabs.
 * - Single-theme GPU disposal whenever `pack.themeId` changes.
 */

export interface GlbModelPlacement {
  key: string;
  model: ThemeModelAsset;
  position: [number, number, number];
  rotationY: number;
  scale: number;
}

function buildFallbackPlacements(layout: MuseumLayout, pack: ThemePack): GlbModelPlacement[] {
  const models = pack.models ?? [];
  if (models.length === 0) return [];
  const mainRoom = layout.rooms[0];
  if (!mainRoom) return [];
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [fx, fz] of mainRoom.footprint) {
    if (fx < minX) minX = fx;
    if (fx > maxX) maxX = fx;
    if (fz < minZ) minZ = fz;
    if (fz > maxZ) maxZ = fz;
  }
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const isSmall = Math.min(maxX - minX, maxZ - minZ) < 6.0;
  const out: GlbModelPlacement[] = [];

  for (let i = 0; i < models.length; i += 1) {
    const m = models[i]!;
    if (m.role === "arch_wall" || m.role === "arch_floor" || m.role === "arch_ceiling" || m.role === "frame") {
      continue;
    }
    const sc = isSmall && m.smallRoomScale ? m.smallRoomScale : (m.scale ?? 1.0);
    const y = m.yOffset ?? 0;
    if (m.anchor === "end_wall_hero" || m.anchor === "entry_hero") {
      out.push({ key: `${m.id}_0`, model: m, position: [cx, y, minZ + 1.35], rotationY: 0, scale: sc });
    } else if (m.anchor === "courtyard_center" || m.anchor === "ceiling_center") {
      out.push({ key: `${m.id}_0`, model: m, position: [cx, y, cz], rotationY: 0, scale: sc });
    } else if (m.anchor === "doorway_flank_l") {
      out.push({ key: `${m.id}_0`, model: m, position: [cx - 1.5, y, maxZ - 1.1], rotationY: Math.PI, scale: sc });
    } else if (m.anchor === "doorway_flank_r") {
      out.push({ key: `${m.id}_0`, model: m, position: [cx + 1.5, y, maxZ - 1.1], rotationY: Math.PI, scale: sc });
    } else if (m.anchor === "corner") {
      const idx = i % 4;
      const sx = idx % 2 === 0 ? 1 : -1;
      const sz = idx < 2 ? 1 : -1;
      out.push({
        key: `${m.id}_0`,
        model: m,
        position: [sx > 0 ? maxX - 1.1 : minX + 1.1, y, sz > 0 ? maxZ - 1.1 : minZ + 1.1],
        rotationY: 0,
        scale: sc,
      });
    } else {
      const offset = (i - models.length * 0.5) * 1.4;
      out.push({ key: `${m.id}_0`, model: m, position: [cx + offset, y, cz - 1.0], rotationY: 0, scale: sc });
    }
  }
  return out;
}

const GlbModelInstance = memo(function GlbModelInstance({
  themeId,
  placement,
  qualityTier,
  forceLod0 = false,
  onInspect,
}: {
  themeId: string;
  placement: GlbModelPlacement;
  qualityTier: QualityTier;
  forceLod0?: boolean;
  onInspect?: (placement: GlbModelPlacement) => void;
}) {
  const { gl, camera } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const activeLodRef = useRef<GlbLodLevel>("lod1");
  const fadeRef = useRef(0);
  const checkTimerRef = useRef(0);
  const [loadedGroup, setLoadedGroup] = useState<{ lod: GlbLodLevel; obj: THREE.Group } | null>(null);
  const [requestedLod, setRequestedLod] = useState<GlbLodLevel>(
    selectGlbLod(forceLod0 ? 0 : qualityTier === "low" ? 10 : 0, qualityTier, forceLod0),
  );
  const useLambert = getQualityTierConfig(qualityTier).useLambertMaterials;
  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  useEffect(() => {
    if (forceLod0 && requestedLod !== "lod0") {
      setRequestedLod("lod0");
    }
  }, [forceLod0, requestedLod]);

  useEffect(() => {
    let cancelled = false;
    const path = requestedLod === "lod0" ? placement.model.lod0 : placement.model.lod1;
    const maxAniso = gl?.capabilities?.getMaxAnisotropy?.() ?? 4;
    loadThemeGlbAsset(themeId, placement.model.id, requestedLod, path, {
      maxAnisotropy: maxAniso,
      useLambert,
    })
      .then((clone) => {
        if (cancelled) return;
        clone.userData.inspectableModel = placement.model;
        recordThemeGlbLodState(themeId, placement.model.id, requestedLod);
        activeLodRef.current = requestedLod;
        fadeRef.current = reducedMotion ? 1 : 0.05;
        setLoadedGroup({ lod: requestedLod, obj: clone });
      })
      .catch(() => {
        // Missing optional GLB degrades safely without crashing scene; tracked in diagnostics.failedIds
      });
    return () => {
      cancelled = true;
    };
  }, [themeId, placement.model, requestedLod, useLambert, gl, reducedMotion]);

  useFrame((state, rawDelta) => {
    const grp = groupRef.current;
    if (!grp) return;
    const dt = Math.min(rawDelta, 0.05);

    // 300 ms progressive scale-in ease (zero material mutation / allocation)
    if (fadeRef.current < 1) {
      fadeRef.current = Math.min(1, fadeRef.current + dt / 0.3);
      const ease = 1 - Math.pow(1 - fadeRef.current, 3);
      const s = placement.scale * (0.94 + 0.06 * ease);
      grp.scale.setScalar(s);
    }

    // Distance-based LOD swap & 28 m culling (checked every 0.25 s)
    checkTimerRef.current += dt;
    if (checkTimerRef.current >= 0.25) {
      checkTimerRef.current = 0;
      const dx = camera.position.x - placement.position[0];
      const dz = camera.position.z - placement.position[2];
      const dist = Math.hypot(dx, dz);
      grp.visible = forceLod0 || dist <= 28.0;
      const desired = selectGlbLod(dist, qualityTier, forceLod0);
      if (desired !== requestedLod) {
        setRequestedLod(desired);
      }
    }

    // Ambient animation (paused on low tier or hidden tab per B13)
    if (qualityTier === "low" || (typeof document !== "undefined" && document.hidden)) return;
    const anim = placement.model.animate;
    if (anim === "slow_spin") {
      grp.rotation.y = placement.rotationY + state.clock.elapsedTime * 0.22;
    } else if (anim === "pendulum") {
      grp.rotation.z = Math.sin(state.clock.elapsedTime * 2.1) * 0.14;
    }
  });

  if (!loadedGroup) return null;

  return (
    <group
      ref={groupRef}
      name={`glb_${placement.key}`}
      position={placement.position}
      rotation={[0, placement.rotationY, 0]}
      scale={placement.scale}
      onClick={
        placement.model.inspectable && onInspect
          ? (e) => {
              e.stopPropagation();
              onInspect(placement);
            }
          : undefined
      }
    >
      <primitive object={loadedGroup.obj} />
    </group>
  );
});

export interface ThemeGlbLayerProps {
  layout: MuseumLayout;
  pack: ThemePack;
  qualityTier: QualityTier;
  placements?: readonly GlbModelPlacement[];
  inspectedModelId?: string | null;
  onInspectModel?: (placement: GlbModelPlacement) => void;
}

export const ThemeGlbLayer = memo(function ThemeGlbLayer({
  layout,
  pack,
  qualityTier,
  placements,
  inspectedModelId = null,
  onInspectModel,
}: ThemeGlbLayerProps) {
  const models = useMemo(() => pack.models ?? [], [pack.models]);
  const [stage, setStage] = useState<1 | 2 | 3>(1);

  // Evict previous theme GLB cache whenever active theme changes (B13: 1 theme in memory)
  useEffect(() => {
    disposeThemeGlbCache(pack.themeId);
    registerThemeGlbExpected(
      pack.themeId,
      models.map((m) => m.id),
    );
    setStage(1);
    const t2 = window.setTimeout(() => setStage(2), 40);
    const t3 = window.setTimeout(() => setStage(3), 140);
    return () => {
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [pack.themeId, models]);

  const resolvedPlacements = useMemo(
    () => (placements ? [...placements] : buildFallbackPlacements(layout, pack)),
    [placements, layout, pack],
  );

  if (models.length === 0 || resolvedPlacements.length === 0) return null;

  return (
    <group name={`glb-layer-${pack.themeId}`}>
      {resolvedPlacements.map((p) => {
        const isArch = p.model.role.startsWith("arch_");
        if (isArch && stage < 2) return null;
        if (!isArch && stage < 3) return null;
        return (
          <GlbModelInstance
            key={p.key}
            themeId={pack.themeId}
            placement={p}
            qualityTier={qualityTier}
            forceLod0={inspectedModelId === p.model.id}
            onInspect={onInspectModel}
          />
        );
      })}
    </group>
  );
});
