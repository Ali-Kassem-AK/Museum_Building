import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { MuseumLayout, ThemePack } from "@our-museum/shared";
import type { BoxInstanceSpec } from "../../walk/generatedLayoutMeshData.js";
import { getQualityTierConfig, type QualityTier } from "../../walk/qualityTier.js";
import {
  buildThemeArchitectureData,
  createAoWallBoxGeometry,
  type ArchPieceSpec,
  type CylinderInstanceSpec,
  type PlaneDecalSpec,
} from "./architecture.js";
import {
  buildThemePropsAndColliders,
  type SphereInstanceSpec,
  type ThemePropsSceneData,
} from "./props.js";
import { resolveThemeAnchorPlacements } from "./anchorPlacement.js";
import { ThemeParticlesLayer, ThemeSkyDome } from "./skyAndParticles.js";
import { ThemeGlbLayer, type GlbModelPlacement } from "./ThemeGlbLayer.js";
import { buildThemeTextureBundle } from "./textures.js";

/**
 * Phase 9 Unified Declarative 3D Theme Scene Renderer (Sections 2, 3.3, 3.6).
 *
 * Renders any `(MuseumLayout, ThemePack)` purely from pack data:
 * - Zero per-theme `if (themeId === ...)` branches.
 * - Hard budget discipline: InstancedMesh per kit layer, 1 material per kit,
 *   no real-time shadows on low/medium (and off globally per P-03), Lambert on low.
 * - Vertex-color AO darkening (0.25 m band, 18% darker) along wall joins.
 * - Warm gradient artwork light-pool decals, radial prop blob shadows, floor light decals.
 * - Explicit GPU disposal of every geometry, material, and canvas texture on unmount/change.
 */

const sharedRoomEnvByRenderer = new WeakMap<
  THREE.WebGLRenderer,
  { envRT: THREE.WebGLRenderTarget; refCount: number }
>();

function InstancedTexturedBoxes({
  name = "inst_boxes",
  items,
  map,
  color = "#ffffff",
  roughness = 0.88,
  metalness = 0.04,
  useLambert = false,
  useAoVertexColors = false,
  aoBandFrac = 0.075,
  aoDarkenAmount = 0.18,
}: {
  name?: string;
  items: readonly BoxInstanceSpec[];
  map?: THREE.Texture | null;
  color?: string;
  roughness?: number;
  metalness?: number;
  useLambert?: boolean;
  useAoVertexColors?: boolean;
  aoBandFrac?: number;
  aoDarkenAmount?: number;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(
    () =>
      useAoVertexColors
        ? createAoWallBoxGeometry(aoBandFrac, aoDarkenAmount)
        : new THREE.BoxGeometry(1, 1, 1),
    [useAoVertexColors, aoBandFrac, aoDarkenAmount],
  );
  const material = useMemo(() => {
    const base = {
      color,
      map: map ?? undefined,
      vertexColors: useAoVertexColors,
    };
    return useLambert
      ? new THREE.MeshLambertMaterial(base)
      : new THREE.MeshStandardMaterial({ ...base, roughness, metalness });
  }, [color, map, roughness, metalness, useLambert, useAoVertexColors]);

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
    const col = new THREE.Color();
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i]!;
      dummy.position.set(it.position[0], it.position[1], it.position[2]);
      dummy.rotation.set(0, it.rotationYRad, 0);
      dummy.scale.set(it.scale[0], it.scale[1], it.scale[2]);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      col.set(it.color);
      mesh.setColorAt(i, col);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
  }, [items, geometry, material]);

  if (items.length === 0) return null;
  return (
    <instancedMesh
      key={items.length}
      name={name}
      ref={meshRef}
      args={[undefined, undefined, items.length]}
      geometry={geometry}
      material={material}
    />
  );
}

function InstancedArchPieces({
  name = "inst_arch",
  items,
  roughness = 0.65,
  metalness = 0.12,
  useLambert = false,
}: {
  name?: string;
  items: readonly ArchPieceSpec[];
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
        : new THREE.MeshStandardMaterial({ color: "#ffffff", roughness, metalness }),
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
    const col = new THREE.Color();
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i]!;
      dummy.position.set(it.position[0], it.position[1], it.position[2]);
      dummy.rotation.set(it.rotation[0], it.rotation[1], it.rotation[2]);
      dummy.scale.set(it.scale[0], it.scale[1], it.scale[2]);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      col.set(it.color);
      mesh.setColorAt(i, col);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
  }, [items, geometry, material]);

  if (items.length === 0) return null;
  return (
    <instancedMesh
      key={items.length}
      name={name}
      ref={meshRef}
      args={[undefined, undefined, items.length]}
      geometry={geometry}
      material={material}
    />
  );
}

function InstancedCylinders({
  name = "inst_cylinders",
  items,
  roughness = 0.72,
  metalness = 0.08,
  useLambert = false,
}: {
  name?: string;
  items: readonly CylinderInstanceSpec[];
  roughness?: number;
  metalness?: number;
  useLambert?: boolean;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 10), []);
  const material = useMemo(
    () =>
      useLambert
        ? new THREE.MeshLambertMaterial({ color: "#ffffff" })
        : new THREE.MeshStandardMaterial({ color: "#ffffff", roughness, metalness }),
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
    const col = new THREE.Color();
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i]!;
      dummy.position.set(it.position[0], it.position[1], it.position[2]);
      dummy.rotation.set(it.rotation[0], it.rotation[1], it.rotation[2]);
      dummy.scale.set(it.scale[0], it.scale[1], it.scale[2]);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      col.set(it.color);
      mesh.setColorAt(i, col);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
  }, [items, geometry, material]);

  if (items.length === 0) return null;
  return (
    <instancedMesh
      key={items.length}
      name={name}
      ref={meshRef}
      args={[undefined, undefined, items.length]}
      geometry={geometry}
      material={material}
    />
  );
}

function InstancedSpheres({
  name = "inst_spheres",
  items,
  roughness = 0.85,
  useLambert = false,
}: {
  name?: string;
  items: readonly SphereInstanceSpec[];
  roughness?: number;
  useLambert?: boolean;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => new THREE.IcosahedronGeometry(1, 1), []);
  const material = useMemo(
    () =>
      useLambert
        ? new THREE.MeshLambertMaterial({ color: "#ffffff" })
        : new THREE.MeshStandardMaterial({ color: "#ffffff", roughness, metalness: 0.02 }),
    [roughness, useLambert],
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
    const col = new THREE.Color();
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i]!;
      dummy.position.set(it.position[0], it.position[1], it.position[2]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(it.scale[0], it.scale[1], it.scale[2]);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      col.set(it.color);
      mesh.setColorAt(i, col);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
  }, [items, geometry, material]);

  if (items.length === 0) return null;
  return (
    <instancedMesh
      key={items.length}
      name={name}
      ref={meshRef}
      args={[undefined, undefined, items.length]}
      geometry={geometry}
      material={material}
    />
  );
}

function InstancedGlowBoxes({
  name = "inst_glow",
  items,
  flicker = false,
  opacity = 0.92,
}: {
  name?: string;
  items: readonly BoxInstanceSpec[];
  flicker?: boolean;
  opacity?: number;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#ffffff",
        transparent: flicker || opacity < 0.99,
        opacity,
      }),
    [flicker, opacity],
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
    const col = new THREE.Color();
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i]!;
      dummy.position.set(it.position[0], it.position[1], it.position[2]);
      dummy.rotation.set(0, it.rotationYRad, 0);
      dummy.scale.set(it.scale[0], it.scale[1], it.scale[2]);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      col.set(it.color);
      mesh.setColorAt(i, col);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
  }, [items, geometry, material]);

  const phaseRef = useRef(0);
  useFrame((_state, delta) => {
    if (!flicker || items.length === 0) return;
    if (typeof document !== "undefined" && document.hidden) return;
    phaseRef.current += Math.min(0.08, delta);
    const t = phaseRef.current;
    // Gentle Cozy Cottage hearth flicker via emissive opacity (Section 4, zero extra lights)
    material.opacity = 0.78 + Math.sin(t * 7.2) * 0.1 + Math.sin(t * 13.4) * 0.06;
  });

  if (items.length === 0) return null;
  return (
    <instancedMesh
      key={items.length}
      name={name}
      ref={meshRef}
      args={[undefined, undefined, items.length]}
      geometry={geometry}
      material={material}
    />
  );
}

function InstancedPlaneDecals({
  name = "inst_decals",
  items,
  map,
  opacity = 1,
  blending = THREE.NormalBlending,
}: {
  name?: string;
  items: readonly PlaneDecalSpec[];
  map: THREE.Texture | null;
  opacity?: number;
  blending?: THREE.Blending;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: map ?? undefined,
        color: "#ffffff",
        transparent: true,
        opacity,
        depthWrite: false,
        blending,
      }),
    [map, opacity, blending],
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
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i]!;
      dummy.position.set(it.position[0], it.position[1], it.position[2]);
      dummy.rotation.set(it.rotation[0], it.rotation[1], it.rotation[2]);
      dummy.scale.set(it.scale[0], it.scale[1], 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
  }, [items, geometry, material]);

  if (items.length === 0 || !map) return null;
  return (
    <instancedMesh
      key={items.length}
      name={name}
      ref={meshRef}
      args={[undefined, undefined, items.length]}
      geometry={geometry}
      material={material}
    />
  );
}

export interface ThemedMuseumSceneProps {
  layout: MuseumLayout;
  pack: ThemePack;
  occupiedSlotIds?: ReadonlySet<string>;
  qualityTier?: QualityTier;
  shadowsEnabled?: boolean;
  effectsEnabled?: boolean;
  /** Optional precomputed props data (shared with WalkDemo so colliders compute once). */
  precomputedProps?: ThemePropsSceneData;
  /** Optional anchor-resolved Blender GLB placements (B8). */
  glbPlacements?: readonly GlbModelPlacement[];
  /** Currently inspected model ID (forces LOD0 on demand per B9). */
  inspectedModelId?: string | null;
  /** Optional handler invoked when tapping an inspectable sculpture/feature (B9). */
  onInspectModel?: (placement: GlbModelPlacement) => void;
}

export const ThemedMuseumScene = memo(function ThemedMuseumScene({
  layout,
  pack,
  occupiedSlotIds,
  qualityTier = "high",
  shadowsEnabled = true,
  effectsEnabled = true,
  precomputedProps,
  glbPlacements,
  inspectedModelId = null,
  onInspectModel,
}: ThemedMuseumSceneProps) {
  const { gl, scene } = useThree();
  const useEnvMap = qualityTier !== "low" && effectsEnabled;
  useEffect(() => {
    if (!useEnvMap) return;
    let entry = sharedRoomEnvByRenderer.get(gl);
    if (!entry) {
      const pmrem = new THREE.PMREMGenerator(gl);
      const roomEnv = new RoomEnvironment();
      const envRT = pmrem.fromScene(roomEnv, 0.04);
      roomEnv.dispose();
      pmrem.dispose();
      entry = { envRT, refCount: 0 };
      sharedRoomEnvByRenderer.set(gl, entry);
    }
    entry.refCount += 1;
    const prevEnv = scene.environment;
    const prevIntensity = scene.environmentIntensity;
    scene.environment = entry.envRT.texture;
    scene.environmentIntensity = 0.72;
    return () => {
      if (scene.environment === entry!.envRT.texture) {
        scene.environment = prevEnv;
        scene.environmentIntensity = prevIntensity;
      }
      entry!.refCount = Math.max(0, entry!.refCount - 1);
      if (entry!.refCount === 0) {
        entry!.envRT.dispose();
        sharedRoomEnvByRenderer.delete(gl);
      }
    };
  }, [gl, scene, useEnvMap]);

  const qCfg = getQualityTierConfig(qualityTier);
  const useLambert = qCfg.useLambertMaterials || !effectsEnabled;
  const texSizePx: 256 | 512 = qualityTier === "low" ? 256 : 512;

  const archData = useMemo(
    () => buildThemeArchitectureData(layout, pack, occupiedSlotIds),
    [layout, pack, occupiedSlotIds],
  );

  const propsData = useMemo(
    () => precomputedProps ?? buildThemePropsAndColliders(layout, pack),
    [precomputedProps, layout, pack],
  );

  const textures = useMemo(
    () => buildThemeTextureBundle(pack, texSizePx),
    [pack, texSizePx],
  );

  useEffect(() => {
    return () => {
      textures.dispose();
    };
  }, [textures]);

  const mat = pack.materials;
  const wallRoughness = mat?.wallRoughness ?? 0.88;
  const floorRoughness = mat?.floorRoughness ?? 0.82;
  const ceilingRoughness = mat?.ceilingRoughness ?? 0.94;
  const trimRoughness = mat?.trimRoughness ?? 0.65;
  const trimMetalness = mat?.trimMetalness ?? 0.08;
  const aoBandFrac = Math.min(0.22, (mat?.aoBandHeightM ?? 0.25) / Math.max(2.6, archData.bounds.maxRoomHeight));
  const aoDarken = mat?.aoDarkenAmount ?? 0.18;

  const hasGlbModels = Boolean(pack.models && pack.models.length > 0);
  const hasGlbColumns = Boolean(pack.models?.some((m) => m.role === "arch_column"));
  const hasGlbOpenings = Boolean(pack.models?.some((m) => m.role === "arch_opening"));
  const autoGlbPlacements = useMemo(
    () => (glbPlacements ? glbPlacements : resolveThemeAnchorPlacements(layout, pack).placements),
    [glbPlacements, layout, pack],
  );
  const mobileBoost = qualityTier === "high" ? 1 : (pack.lighting.mobile?.ambientBoost ?? 1.08);
  const mobileKeyMult = qualityTier === "high" ? 1 : (pack.lighting.mobile?.keyMultiplier ?? 0.96);
  // B7 lighting rig under ACESFilmic tone mapping: warm key + cool fill + floor-bounce hemisphere.
  // Low tier uses MeshLambertMaterial (no IBL specular), so add a gentle ambient lift to match visual brightness.
  const lambertLift = useLambert ? 1.18 : 1.0;
  const ambientIntensity = Math.min(2.4, pack.lighting.ambient.intensity * 1.48 * mobileBoost * lambertLift);
  const keyIntensity = Math.min(2.4, pack.lighting.key.intensity * 1.38 * mobileKeyMult);
  const hemiSky = pack.lighting.hemisphere?.sky ?? "#E6EEF8";
  const hemiGround = pack.lighting.hemisphere?.ground ?? pack.palette.floor;
  const hemiIntensity = Math.min(1.4, (pack.lighting.hemisphere?.intensity ?? 0.42) * 1.4);

  const { centerX, centerZ, span, maxRoomHeight } = archData.bounds;
  const [kdX, kdY, kdZ] = pack.lighting.key.direction;
  const lightDist = Math.max(14, span * 0.55);
  const keyPos: [number, number, number] = [
    centerX - kdX * lightDist,
    Math.max(maxRoomHeight + 6, -kdY * lightDist),
    centerZ - kdZ * lightDist,
  ];
  const fillPos: [number, number, number] = [
    centerX + kdX * lightDist * 0.7,
    Math.max(maxRoomHeight + 4, -kdY * lightDist * 0.75),
    centerZ + kdZ * lightDist * 0.7,
  ];

  const poolOpacity = Math.min(0.62, (pack.lighting.artworkPool?.opacity ?? 0.32) * 1.25);

  return (
    <group name={`themed-museum-${pack.themeId}`}>
      <color attach="background" args={[pack.palette.background]} />
      {pack.lighting.fog && (
        <fog
          attach="fog"
          args={[pack.lighting.fog.color, pack.lighting.fog.near, pack.lighting.fog.far]}
        />
      )}

      {/* Sky dome (all 4 declarative sky types) */}
      <ThemeSkyDome
        pack={pack}
        center={[centerX, 0, centerZ]}
        radius={Math.max(60, span * 1.4)}
      />

      {/* Lighting rig: ambient + hemisphere + key + gentle opposite fill (0 dynamic shadows) */}
      <ambientLight color={pack.lighting.ambient.color} intensity={ambientIntensity} />
      <hemisphereLight args={[hemiSky, hemiGround, hemiIntensity]} />
      <directionalLight
        position={keyPos}
        color={pack.lighting.key.color}
        intensity={keyIntensity}
      />
      <directionalLight
        position={fillPos}
        color="#DCE8F7"
        intensity={Math.max(0.45, keyIntensity * 0.62)}
      />

      {/* Floors & Walkways */}
      <InstancedTexturedBoxes
        name="inst_floors"
        items={archData.floors}
        map={textures.floor}
        roughness={floorRoughness}
        metalness={0.04}
        useLambert={useLambert}
      />
      <InstancedTexturedBoxes
        name="inst_walkways"
        items={archData.walkways}
        roughness={0.78}
        metalness={0.02}
        useLambert={useLambert}
      />

      {/* Ceilings & Architectural Ceiling Details (coffers, vaults, beams, trusses, muqarnas) */}
      <InstancedTexturedBoxes
        name="inst_ceilings"
        items={archData.ceilings}
        map={textures.ceiling}
        roughness={ceilingRoughness}
        metalness={0.0}
        useLambert={useLambert}
      />
      <InstancedTexturedBoxes
        name="inst_ceiling_details"
        items={archData.ceilingDetails}
        roughness={trimRoughness}
        metalness={trimMetalness}
        useLambert={useLambert}
      />

      {/* Walls with baked 0.25m / 18% vertex-color AO darkening at floor & ceiling joins */}
      <InstancedTexturedBoxes
        name="inst_walls_primary"
        items={archData.wallsPrimary}
        map={textures.wall}
        roughness={wallRoughness}
        metalness={0.02}
        useLambert={useLambert}
        useAoVertexColors
        aoBandFrac={aoBandFrac}
        aoDarkenAmount={aoDarken}
      />
      <InstancedTexturedBoxes
        name="inst_walls_secondary"
        items={archData.wallsSecondary}
        map={textures.secondaryWall ?? textures.wall}
        roughness={wallRoughness}
        metalness={0.02}
        useLambert={useLambert}
        useAoVertexColors
        aoBandFrac={aoBandFrac}
        aoDarkenAmount={aoDarken}
      />
      <InstancedTexturedBoxes
        name="inst_wall_lintels"
        items={archData.wallLintels}
        roughness={wallRoughness}
        metalness={0.02}
        useLambert={useLambert}
      />

      {/* Outdoor garden perimeter hedges (when outdoorWallPanels is active) */}
      <InstancedTexturedBoxes
        name="inst_hedges"
        items={archData.hedges}
        roughness={0.94}
        metalness={0.0}
        useLambert={useLambert}
      />

      {/* Baseboards & Cornices */}
      <InstancedTexturedBoxes
        name="inst_baseboards"
        items={archData.baseboards}
        roughness={trimRoughness}
        metalness={trimMetalness}
        useLambert={useLambert}
      />
      <InstancedTexturedBoxes
        name="inst_cornices"
        items={archData.cornices}
        roughness={trimRoughness}
        metalness={trimMetalness}
        useLambert={useLambert}
      />

      {/* Declarative Openings (suppressed when Blender GLB arch_opening replaces them) */}
      {!hasGlbOpenings && (
        <>
          <InstancedArchPieces
            items={archData.openingTrims}
            roughness={trimRoughness}
            metalness={trimMetalness}
            useLambert={useLambert}
          />
          <InstancedArchPieces
            items={archData.openingAccents}
            roughness={Math.max(0.25, trimRoughness - 0.15)}
            metalness={Math.min(0.75, trimMetalness + 0.2)}
            useLambert={useLambert}
          />
        </>
      )}

      {/* Declarative Rhythmic 3 m Columns (suppressed when Blender GLB arch_column replaces them) */}
      {!hasGlbColumns && (
        <>
          <InstancedTexturedBoxes
            items={archData.columnBoxes}
            roughness={trimRoughness}
            metalness={trimMetalness}
            useLambert={useLambert}
          />
          <InstancedCylinders
            items={archData.columnCylinders}
            roughness={trimRoughness}
            metalness={trimMetalness}
            useLambert={useLambert}
          />
        </>
      )}

      {/* High abstract geometric stained-glass clerestory panes */}
      <InstancedGlowBoxes items={archData.stainedGlassPanes} opacity={0.85} />

      {/* Warm Gradient Artwork Light-Pool Decals */}
      {effectsEnabled && (
        <InstancedPlaneDecals
          items={archData.lightPools}
          map={textures.lightPool}
          opacity={poolOpacity}
          blending={THREE.AdditiveBlending}
        />
      )}

      {/* Floor Light Pattern Decals (stained glass / mashrabiya / lantern glow) */}
      {effectsEnabled && (
        <InstancedPlaneDecals
          items={archData.floorDecals}
          map={textures.floorDecal}
          opacity={0.78}
        />
      )}

      {/* Declarative Clearance-Safe Props (suppressed when Blender GLB models replace them) */}
      {!hasGlbModels && (
        <>
          <InstancedTexturedBoxes
            items={propsData.boxes}
            roughness={0.76}
            metalness={0.06}
            useLambert={useLambert}
          />
          <InstancedCylinders
            items={propsData.cylinders}
            roughness={0.7}
            metalness={0.1}
            useLambert={useLambert}
          />
          <InstancedSpheres
            items={propsData.spheres}
            roughness={0.86}
            useLambert={useLambert}
          />
          <InstancedGlowBoxes items={propsData.glows} opacity={0.92} />
          <InstancedGlowBoxes items={propsData.flickerGlows} flicker={effectsEnabled} opacity={0.86} />
          {shadowsEnabled && (
            <InstancedPlaneDecals
              items={propsData.blobShadows}
              map={textures.blobShadow}
              opacity={0.85}
            />
          )}
        </>
      )}

      {/* Blender 5.3 Progressive Meshopt WebP GLB Assets (B3/B8/B9/B13) */}
      {hasGlbModels && (
        <ThemeGlbLayer
          layout={layout}
          pack={pack}
          qualityTier={qualityTier}
          useLambert={useLambert}
          forceLod1={useLambert}
          placements={autoGlbPlacements}
          inspectedModelId={inspectedModelId}
          onInspectModel={onInspectModel}
        />
      )}

      {/* Atmospheric Particles (petals, fireflies, stars, dust-motes, embers) */}
      <ThemeParticlesLayer
        pack={pack}
        bounds={archData.bounds}
        qualityTier={qualityTier}
        effectsEnabled={effectsEnabled}
      />
    </group>
  );
});
