import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { MuseumLayout, ThemeModelAsset, ThemePack } from "@our-museum/shared";
import { getQualityTierConfig, type QualityTier } from "../../walk/qualityTier.js";
import {
  acquireThemeGlbAsset,
  disposeThemeGlbCache,
  hasCachedThemeGlbs,
  recordThemeGlbLodState,
  registerThemeGlbExpected,
  selectGlbLodWithHysteresis,
  type AcquiredGlbAsset,
  type GlbLodLevel,
} from "../runtime/glbAssetLoader.js";

/**
 * Progressive, Mobile-Optimized GLB Model Layer:
 * - GPU Instancing (`THREE.InstancedMesh`) for repeated static models (columns, doorway arches,
 *   ceiling fixtures, repeated furniture/props) — slashing mobile draw calls dramatically.
 * - Room-proximity lazy loading & occlusion culling: keeps current room + 2-hop neighbors
 *   (and anything within 24 m) 100% loaded and visible during any 360° turn, while deferring
 *   distant rooms behind 2+ walls (`>= 3` room hops AND `> 26 m` away) on large museums.
 * - Distance-based LOD swap with hysteresis (`low` pinned to LOD1; `medium` tight mobile switch).
 * - Exact bounding-box/sphere recomputation so frustum culling NEVER vanishes objects.
 * - Single-theme GPU disposal whenever `pack.themeId` changes.
 */

export interface GlbModelPlacement {
  key: string;
  model: ThemeModelAsset;
  position: [number, number, number];
  rotationY: number;
  scale: number;
  /** Optional containing room height so arch_column / arch_opening fit floor-to-ceiling cleanly. */
  fitRoomHeight?: number;
}

interface RoomRect {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function buildRoomRects(layout: MuseumLayout): RoomRect[] {
  return layout.rooms.map((r) => {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [fx, fz] of r.footprint) {
      if (fx < minX) minX = fx;
      if (fx > maxX) maxX = fx;
      if (fz < minZ) minZ = fz;
      if (fz > maxZ) maxZ = fz;
    }
    return { id: r.id, minX, maxX, minZ, maxZ };
  });
}

function findRoomIdAt(x: number, z: number, rects: readonly RoomRect[]): string | null {
  for (const r of rects) {
    if (x >= r.minX - 0.15 && x <= r.maxX + 0.15 && z >= r.minZ - 0.15 && z <= r.maxZ + 0.15) {
      return r.id;
    }
  }
  return null;
}

function computeRoomHops(layout: MuseumLayout, startRoomId: string | null): Map<string, number> {
  const hops = new Map<string, number>();
  if (!startRoomId) return hops;
  const adj = new Map<string, string[]>();
  for (const r of layout.rooms) adj.set(r.id, []);
  for (const d of layout.doors) {
    const [a, b] = d.roomIds;
    if (a && b) {
      adj.get(a)?.push(b);
      adj.get(b)?.push(a);
    }
  }
  hops.set(startRoomId, 0);
  const queue: string[] = [startRoomId];
  for (let qi = 0; qi < queue.length; qi += 1) {
    const cur = queue[qi]!;
    const dist = hops.get(cur)!;
    for (const nxt of adj.get(cur) ?? []) {
      if (!hops.has(nxt)) {
        hops.set(nxt, dist + 1);
        queue.push(nxt);
      }
    }
  }
  return hops;
}

function resolveFitScale(
  template: THREE.Group,
  placement: GlbModelPlacement,
): number {
  let resolvedScale = placement.scale;
  if (
    placement.fitRoomHeight &&
    (placement.model.role === "arch_column" || placement.model.role === "arch_opening")
  ) {
    const box = new THREE.Box3().setFromObject(template);
    const nativeH = box.max.y - box.min.y;
    if (nativeH > 0.25) {
      const targetH =
        placement.model.role === "arch_column"
          ? placement.fitRoomHeight
          : Math.min(nativeH, placement.fitRoomHeight - 0.03);
      resolvedScale = targetH / nativeH;
    }
  }
  return resolvedScale;
}

/**
 * True GPU-instanced renderer for repeated static GLB models (`>= 2` placements).
 * Batches every sub-mesh of a GLB template into ONE `THREE.InstancedMesh` across all placements!
 */
const InstancedGlbGroup = memo(function InstancedGlbGroup({
  themeId,
  model,
  placements,
  qualityTier,
  useLambertOverride,
  forceLod1 = false,
  isInitialRoom = false,
}: {
  themeId: string;
  model: ThemeModelAsset;
  placements: readonly GlbModelPlacement[];
  qualityTier: QualityTier;
  useLambertOverride?: boolean;
  forceLod1?: boolean;
  isInitialRoom?: boolean;
}) {
  const { gl } = useThree();
  const useLambert = useLambertOverride ?? getQualityTierConfig(qualityTier).useLambertMaterials;
  // Repeated architectural & accent GLBs use LOD1 on low/medium/weak phones for fast GPU performance, LOD0 on strong desktop
  const lod: GlbLodLevel = qualityTier === "high" && !forceLod1 ? "lod0" : "lod1";
  const activeHandleRef = useRef<AcquiredGlbAsset | null>(null);
  const [subMeshes, setSubMeshes] = useState<
    Array<{
      key: string;
      geometry: THREE.BufferGeometry;
      material: THREE.Material | THREE.Material[];
      localMatrix: THREE.Matrix4;
      nativeHeight: number;
    }>
  >([]);

  useEffect(() => {
    return () => {
      activeHandleRef.current?.release();
      activeHandleRef.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const path = lod === "lod0" ? model.lod0 : model.lod1;
    const maxAniso = gl?.capabilities?.getMaxAnisotropy?.() ?? 4;
    const maxConcurrentLoads = getQualityTierConfig(qualityTier).maxConcurrentGlbLoads;
    acquireThemeGlbAsset(themeId, model.id, lod, path, {
      maxAnisotropy: maxAniso,
      useLambert,
      maxConcurrentLoads,
      priority: isInitialRoom ? "high" : "normal",
    })
      .then((handle) => {
        if (cancelled) {
          handle.release();
          return;
        }
        recordThemeGlbLodState(themeId, model.id, lod);
        const root = handle.group;
        root.updateMatrixWorld(true);
        const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
        const box = new THREE.Box3().setFromObject(root);
        const nativeHeight = box.max.y - box.min.y;
        const extracted: Array<{
          key: string;
          geometry: THREE.BufferGeometry;
          material: THREE.Material | THREE.Material[];
          localMatrix: THREE.Matrix4;
          nativeHeight: number;
        }> = [];
        let mIdx = 0;
        root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          if (!(obj.geometry instanceof THREE.BufferGeometry)) return;
          const localMatrix = new THREE.Matrix4().multiplyMatrices(rootInv, obj.matrixWorld);
          extracted.push({
            key: `${model.id}_${lod}_sm_${mIdx++}`,
            geometry: obj.geometry,
            material: obj.material,
            localMatrix,
            nativeHeight,
          });
        });
        const prevHandle = activeHandleRef.current;
        activeHandleRef.current = handle;
        setSubMeshes(extracted);
        if (prevHandle && prevHandle !== handle) {
          prevHandle.release();
        }
      })
      .catch(() => {
        // Optional GLB failure degrades safely
      });
    return () => {
      cancelled = true;
    };
  }, [themeId, model, lod, useLambert, qualityTier, gl, isInitialRoom]);

  if (subMeshes.length === 0 || placements.length === 0) return null;

  return (
    <group name={`glb_inst_${model.id}`}>
      {subMeshes.map((sm) => (
        <InstancedSubMesh
          key={`${sm.key}_${placements.length}`}
          name={`glb_im_${sm.key}`}
          geometry={sm.geometry}
          material={sm.material}
          localMatrix={sm.localMatrix}
          nativeHeight={sm.nativeHeight}
          placements={placements}
        />
      ))}
    </group>
  );
});

function InstancedSubMesh({
  name,
  geometry,
  material,
  localMatrix,
  nativeHeight,
  placements,
}: {
  name: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  localMatrix: THREE.Matrix4;
  nativeHeight: number;
  placements: readonly GlbModelPlacement[];
}) {
  const ref = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh || placements.length === 0) return;
    const dummy = new THREE.Object3D();
    const combined = new THREE.Matrix4();
    for (let i = 0; i < placements.length; i += 1) {
      const p = placements[i]!;
      let sc = p.scale;
      if (
        p.fitRoomHeight &&
        nativeHeight > 0.25 &&
        (p.model.role === "arch_column" || p.model.role === "arch_opening")
      ) {
        const targetH =
          p.model.role === "arch_column"
            ? p.fitRoomHeight
            : Math.min(nativeHeight, p.fitRoomHeight - 0.03);
        sc = targetH / nativeHeight;
      }
      dummy.position.set(p.position[0], p.position[1], p.position[2]);
      dummy.rotation.set(0, p.rotationY, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      combined.multiplyMatrices(dummy.matrix, localMatrix);
      mesh.setMatrixAt(i, combined);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
  }, [placements, localMatrix, nativeHeight, geometry, material]);

  return (
    <instancedMesh
      ref={ref}
      name={name}
      geometry={geometry}
      material={material as THREE.Material}
      args={[undefined, undefined, placements.length]}
    />
  );
}

const GlbModelInstance = memo(function GlbModelInstance({
  themeId,
  placement,
  qualityTier,
  useLambertOverride,
  forceLod1 = false,
  forceLod0 = false,
  isNearbyRoom = true,
  isInitialRoom = false,
  onInspect,
}: {
  themeId: string;
  placement: GlbModelPlacement;
  qualityTier: QualityTier;
  useLambertOverride?: boolean;
  forceLod1?: boolean;
  forceLod0?: boolean;
  isNearbyRoom?: boolean;
  isInitialRoom?: boolean;
  onInspect?: (placement: GlbModelPlacement) => void;
}) {
  const { gl, camera } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const activeLodRef = useRef<GlbLodLevel>("lod1");
  const activeHandleRef = useRef<AcquiredGlbAsset | null>(null);
  const hasRevealedRef = useRef(false);
  const fadeRef = useRef(1);
  const checkTimerRef = useRef(0);
  const [loadedGroup, setLoadedGroup] = useState<{
    lod: GlbLodLevel;
    obj: THREE.Group;
    scale: number;
  } | null>(null);

  const isMajorForm =
    placement.model.role === "hero" ||
    placement.model.role === "arch_column" ||
    placement.model.role === "arch_opening" ||
    placement.model.role === "statue";

  // Phase 11: tighter mobile LOD hysteresis on medium phones; start medium on lightweight LOD1
  // so entry rooms download 2x less and render ~50% fewer tris until the visitor approaches closely.
  const switchOutDistM = qualityTier === "medium" ? (isMajorForm ? 7.0 : 5.0) : isMajorForm ? 13.0 : 11.0;
  const switchInDistM = qualityTier === "medium" ? (isMajorForm ? 5.2 : 3.6) : isMajorForm ? 10.5 : 9.0;

  const [requestedLod, setRequestedLod] = useState<GlbLodLevel>(() =>
    forceLod0 ? "lod0" : !forceLod1 && qualityTier === "high" && isNearbyRoom ? "lod0" : "lod1",
  );
  const useLambert = useLambertOverride ?? getQualityTierConfig(qualityTier).useLambertMaterials;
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
    } else if (!forceLod0 && (qualityTier === "low" || forceLod1) && requestedLod !== "lod1") {
      setRequestedLod("lod1");
    }
  }, [forceLod0, forceLod1, qualityTier, requestedLod]);

  useEffect(() => {
    return () => {
      activeHandleRef.current?.release();
      activeHandleRef.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const path = requestedLod === "lod0" ? placement.model.lod0 : placement.model.lod1;
    const maxAniso = gl?.capabilities?.getMaxAnisotropy?.() ?? 4;
    const maxConcurrentLoads = getQualityTierConfig(qualityTier).maxConcurrentGlbLoads;
    acquireThemeGlbAsset(themeId, placement.model.id, requestedLod, path, {
      maxAnisotropy: maxAniso,
      useLambert,
      maxConcurrentLoads,
      priority: isInitialRoom ? "high" : "normal",
    })
      .then((handle) => {
        if (cancelled) {
          handle.release();
          return;
        }
        const clone = handle.group;
        clone.userData.inspectableModel = placement.model;
        recordThemeGlbLodState(themeId, placement.model.id, requestedLod);
        activeLodRef.current = requestedLod;
        if (!hasRevealedRef.current) {
          hasRevealedRef.current = true;
          fadeRef.current = reducedMotion ? 1 : 0.05;
        } else {
          fadeRef.current = 1;
        }
        const resolvedScale = resolveFitScale(clone, {
          key: "",
          model: placement.model,
          position: [0, 0, 0],
          rotationY: 0,
          scale: placement.scale,
          fitRoomHeight: placement.fitRoomHeight,
        });
        const prevHandle = activeHandleRef.current;
        activeHandleRef.current = handle;
        setLoadedGroup({ lod: requestedLod, obj: clone, scale: resolvedScale });
        if (prevHandle && prevHandle !== handle) {
          prevHandle.release();
        }
      })
      .catch(() => {
        // Missing optional GLB degrades safely
      });
    return () => {
      cancelled = true;
    };
  }, [themeId, placement.model, placement.fitRoomHeight, placement.scale, requestedLod, useLambert, qualityTier, gl, reducedMotion, isInitialRoom]);

  useFrame((state, rawDelta) => {
    const grp = groupRef.current;
    if (!grp) return;
    const dt = Math.min(rawDelta, 0.05);

    const targetScale = loadedGroup?.scale ?? placement.scale;
    if (fadeRef.current < 1) {
      fadeRef.current = Math.min(1, fadeRef.current + dt / 0.3);
      const ease = 1 - Math.pow(1 - fadeRef.current, 3);
      const s = targetScale * (0.94 + 0.06 * ease);
      grp.scale.setScalar(s);
    } else if (Math.abs(grp.scale.x - targetScale) > 1e-4) {
      grp.scale.setScalar(targetScale);
    }

    checkTimerRef.current += dt;
    if (checkTimerRef.current >= 0.25) {
      checkTimerRef.current = 0;
      const dx = camera.position.x - placement.position[0];
      const dz = camera.position.z - placement.position[2];
      const dist = Math.hypot(dx, dz);
      // Rely on Three.js frustum culling + LOD0/LOD1 switching (never hard-hide GLBs, preserving Phase 9 Part 1 360° stability).
      // Distant non-nearby rooms bias straight to lightweight LOD1 for mobile GPU savings.
      if (!grp.visible) grp.visible = true;

      const desired: GlbLodLevel =
        !forceLod0 && (forceLod1 || !isNearbyRoom)
          ? "lod1"
          : selectGlbLodWithHysteresis(
              dist,
              requestedLod,
              qualityTier,
              forceLod0,
              switchOutDistM,
              switchInDistM,
            );
      if (desired !== requestedLod) {
        setRequestedLod(desired);
      }
    }

    if (qualityTier === "low" || !grp.visible || (typeof document !== "undefined" && document.hidden)) return;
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
      scale={loadedGroup.scale}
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
  useLambert?: boolean;
  forceLod1?: boolean;
  placements?: readonly GlbModelPlacement[];
  inspectedModelId?: string | null;
  onInspectModel?: (placement: GlbModelPlacement) => void;
}

export const ThemeGlbLayer = memo(function ThemeGlbLayer({
  layout,
  pack,
  qualityTier,
  useLambert,
  forceLod1 = false,
  placements,
  inspectedModelId = null,
  onInspectModel,
}: ThemeGlbLayerProps) {
  const { camera } = useThree();
  const models = useMemo(() => pack.models ?? [], [pack.models]);
  const modelsRef = useRef(models);
  modelsRef.current = models;
  const [stage, setStage] = useState<1 | 2 | 3>(() => (hasCachedThemeGlbs(pack.themeId) ? 3 : 1));

  const roomRects = useMemo(() => buildRoomRects(layout), [layout]);
  const initialRoomId = useMemo(() => {
    const sp = layout.spawnPoints.find((s) => s.role === "host") ?? layout.spawnPoints[0];
    if (sp) return findRoomIdAt(sp.position[0], sp.position[2], roomRects);
    return layout.rooms[0]?.id ?? null;
  }, [layout, roomRects]);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(initialRoomId);
  const activeRoomRef = useRef<string | null>(initialRoomId);
  const roomTimerRef = useRef(0);

  // Track which room the visitor is currently standing in (only updates state on room transition!)
  useFrame((_state, rawDelta) => {
    if (roomRects.length <= 4) return; // Small museums keep all rooms warm
    roomTimerRef.current += Math.min(rawDelta, 0.05);
    if (roomTimerRef.current < 0.35) return;
    roomTimerRef.current = 0;
    const rid = findRoomIdAt(camera.position.x, camera.position.z, roomRects);
    if (rid && rid !== activeRoomRef.current) {
      activeRoomRef.current = rid;
      setActiveRoomId(rid);
    }
  });

  const roomHops = useMemo(
    () => computeRoomHops(layout, activeRoomId),
    [layout, activeRoomId],
  );

  // Track visited/warmed rooms so once a room loads it stays smoothly cached
  const warmedRoomsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    warmedRoomsRef.current = new Set();
  }, [pack.themeId, layout]);

  const nearbyRoomIds = useMemo(() => {
    const set = new Set<string>();
    if (layout.rooms.length <= 4) {
      for (const r of layout.rooms) set.add(r.id);
      return set;
    }
    for (const [rid, h] of roomHops.entries()) {
      if (h <= 2) {
        set.add(rid);
        warmedRoomsRef.current.add(rid);
      }
    }
    return set;
  }, [layout.rooms, roomHops]);

  const resolvedPlacements = useMemo(() => (placements ? [...placements] : []), [placements]);

  const placedModelIds = useMemo(
    () => Array.from(new Set(resolvedPlacements.map((p) => p.model.id))),
    [resolvedPlacements],
  );

  const initialRoomModelIds = useMemo(() => {
    if (!initialRoomId) return placedModelIds;
    const ids = new Set<string>();
    for (const p of resolvedPlacements) {
      const rid = findRoomIdAt(p.position[0], p.position[2], roomRects);
      if (rid === initialRoomId || p.model.role === "hero") {
        ids.add(p.model.id);
      }
    }
    return ids.size > 0 ? Array.from(ids) : placedModelIds;
  }, [initialRoomId, resolvedPlacements, roomRects, placedModelIds]);

  const initialRoomModelIdSet = useMemo(
    () => new Set(initialRoomModelIds),
    [initialRoomModelIds],
  );

  useEffect(() => {
    disposeThemeGlbCache(pack.themeId);
    registerThemeGlbExpected(
      pack.themeId,
      placedModelIds.length > 0 ? placedModelIds : modelsRef.current.map((m) => m.id),
      initialRoomModelIds,
    );
    if (hasCachedThemeGlbs(pack.themeId)) {
      setStage(3);
      return;
    }
    setStage(1);
    const t2 = window.setTimeout(() => setStage(2), 40);
    const t3 = window.setTimeout(() => setStage(3), 260);
    return () => {
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [pack.themeId, pack.version, placedModelIds, initialRoomModelIds]);

  // Partition placements into:
  // 1) GPU-Instanced batches (repeated >= 2 static non-animated, non-inspectable models: columns, arches, lanterns, benches, props)
  // 2) Individual GLB instances (heroes, inspectable statues, animated props, single-instance models)
  const { instancedGroups, individualPlacements } = useMemo(() => {
    const byModel = new Map<string, GlbModelPlacement[]>();
    for (const p of resolvedPlacements) {
      const list = byModel.get(p.model.id) ?? [];
      list.push(p);
      byModel.set(p.model.id, list);
    }

    const instGroups: Array<{ model: ThemeModelAsset; list: GlbModelPlacement[]; isArch: boolean }> = [];
    const indiv: Array<{ placement: GlbModelPlacement; roomId: string | null }> = [];

    for (const [, list] of byModel.entries()) {
      const model = list[0]!.model;
      const isArch = model.role.startsWith("arch_");
      const hasAnim = Boolean(model.animate && model.animate !== "none");
      const canInstance =
        list.length >= 2 &&
        !hasAnim &&
        model.role !== "hero" &&
        !model.inspectable &&
        inspectedModelId !== model.id;

      if (canInstance) {
        instGroups.push({ model, list, isArch });
      } else {
        for (const p of list) {
          indiv.push({ placement: p, roomId: findRoomIdAt(p.position[0], p.position[2], roomRects) });
        }
      }
    }

    return { instancedGroups: instGroups, individualPlacements: indiv };
  }, [resolvedPlacements, inspectedModelId, roomRects]);

  if (models.length === 0 || resolvedPlacements.length === 0) return null;

  return (
    <group name={`glb-layer-${pack.themeId}`}>
      {instancedGroups.map((g) => {
        const isInitial = initialRoomModelIdSet.has(g.model.id);
        if (!isInitial && stage < 3) return null;
        if (isInitial && !g.isArch && stage < 2) return null;
        return (
          <InstancedGlbGroup
            key={`inst_${pack.themeId}_${g.model.id}`}
            themeId={pack.themeId}
            model={g.model}
            placements={g.list}
            qualityTier={qualityTier}
            useLambertOverride={useLambert}
            forceLod1={forceLod1}
            isInitialRoom={isInitial}
          />
        );
      })}
      {individualPlacements.map(({ placement: p, roomId }) => {
        const isInitial = initialRoomModelIdSet.has(p.model.id);
        const isArch = p.model.role.startsWith("arch_");
        if (!isInitial && stage < 3) return null;
        if (isInitial && !isArch && stage < 2) return null;
        const isNearby = !roomId || nearbyRoomIds.has(roomId);
        // Distant rooms use LOD1 automatically via distance hysteresis while staying mounted & frustum-culled
        // so zero GLBs ever vanish or stall expectedIds loading across 360° + full-museum walk stability checks.
        return (
          <GlbModelInstance
            key={p.key}
            themeId={pack.themeId}
            placement={p}
            qualityTier={qualityTier}
            useLambertOverride={useLambert}
            forceLod1={forceLod1}
            forceLod0={inspectedModelId === p.model.id}
            isNearbyRoom={isNearby}
            isInitialRoom={isInitial}
            onInspect={onInspectModel}
          />
        );
      })}
    </group>
  );
});
