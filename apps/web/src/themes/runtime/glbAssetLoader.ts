import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { QualityTier } from "../../walk/qualityTier.js";

/**
 * Phase 9 Part B3/B13/B14 — Progressive Meshopt WebP GLB Asset Loader.
 *
 * - Single shared GLTFLoader configured with Three.js's built-in MeshoptDecoder (zero new npm deps).
 * - Deduplicates in-flight downloads, caches parsed templates per (themeId, modelId, lod).
 * - Clamps texture anisotropy to <= 4 per B13.
 * - Converts standard PBR materials to MeshLambertMaterial on low tier per P-03.
 * - Keeps at most ONE theme's GLB templates in GPU memory (`disposeThemeGlbCache`).
 * - Tracks expected / loaded / failed IDs for automated B14 proof checks.
 */

export type GlbLodLevel = "lod0" | "lod1";

export interface ThemeGlbLoadOptions {
  maxAnisotropy?: number;
  useLambert?: boolean;
}

export interface ThemeGlbDiagnostics {
  expectedIds: string[];
  loadedIds: string[];
  failedIds: string[];
  activeLod0Count: number;
  activeLod1Count: number;
}

let sharedLoader: GLTFLoader | null = null;
const templateCache = new Map<string, THREE.Group>();
const inflightMap = new Map<string, Promise<THREE.Group>>();

const diagByTheme = new Map<
  string,
  {
    expected: Set<string>;
    loaded: Set<string>;
    failed: Set<string>;
    lod0Models: Set<string>;
    lod1Models: Set<string>;
  }
>();

function getDiagBucket(themeId: string) {
  let b = diagByTheme.get(themeId);
  if (!b) {
    b = {
      expected: new Set(),
      loaded: new Set(),
      failed: new Set(),
      lod0Models: new Set(),
      lod1Models: new Set(),
    };
    diagByTheme.set(themeId, b);
  }
  return b;
}

function getLoader(): GLTFLoader {
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
    sharedLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return sharedLoader;
}

export function makeGlbCacheKey(
  themeId: string,
  modelId: string,
  lod: GlbLodLevel,
  useLambert: boolean,
): string {
  return `${themeId}::${modelId}::${lod}::${useLambert ? "l" : "s"}`;
}

export function normalizeGlbUrl(relativePath: string): string {
  const clean = relativePath.trim().replace(/^\/+/, "");
  return `./${clean}`;
}

/**
 * B13 LOD selection policy:
 * - Low tier always stays on LOD1.
 * - Medium / high tiers use LOD0 when within 4.0 m and LOD1 beyond 4.0 m.
 */
export function selectGlbLod(
  distanceM: number,
  qualityTier: QualityTier,
  forceLod0 = false,
  lod0ThresholdM = 4.0,
): GlbLodLevel {
  if (forceLod0) return "lod0";
  if (qualityTier === "low") return "lod1";
  return distanceM < lod0ThresholdM ? "lod0" : "lod1";
}

export function registerThemeGlbExpected(themeId: string, ids: readonly string[]): void {
  const b = getDiagBucket(themeId);
  b.expected = new Set(ids);
}

export function recordThemeGlbLodState(
  themeId: string,
  modelId: string,
  lod: GlbLodLevel,
): void {
  const b = getDiagBucket(themeId);
  if (lod === "lod0") {
    b.lod0Models.add(modelId);
    b.lod1Models.delete(modelId);
  } else {
    b.lod1Models.add(modelId);
    b.lod0Models.delete(modelId);
  }
}

export function getThemeGlbDiagnostics(themeId: string): ThemeGlbDiagnostics {
  const b = diagByTheme.get(themeId);
  if (!b) {
    return {
      expectedIds: [],
      loadedIds: [],
      failedIds: [],
      activeLod0Count: 0,
      activeLod1Count: 0,
    };
  }
  return {
    expectedIds: Array.from(b.expected).sort(),
    loadedIds: Array.from(b.loaded).sort(),
    failedIds: Array.from(b.failed).sort(),
    activeLod0Count: b.lod0Models.size,
    activeLod1Count: b.lod1Models.size,
  };
}

function tuneMaterialTextures(mat: THREE.Material, maxAniso: number): void {
  const aniso = Math.max(1, Math.min(4, maxAniso));
  const rec = mat as unknown as Record<string, unknown>;
  for (const key of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap"]) {
    const tex = rec[key];
    if (tex instanceof THREE.Texture) {
      tex.anisotropy = aniso;
      tex.needsUpdate = true;
    }
  }
}

function prepareLoadedTemplate(
  root: THREE.Group,
  options: ThemeGlbLoadOptions,
): THREE.Group {
  const maxAniso = options.maxAnisotropy ?? 4;
  const useLambert = Boolean(options.useLambert);

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = false;
    obj.receiveShadow = false;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const nextMats = mats.map((m) => {
      if (!(m instanceof THREE.Material)) return m;
      // Open revolved rims/stems/petals exported from Blender must never suffer backface culling gaps.
      m.side = THREE.DoubleSide;
      tuneMaterialTextures(m, maxAniso);
      if (useLambert && m instanceof THREE.MeshStandardMaterial) {
        const lam = new THREE.MeshLambertMaterial({
          name: m.name,
          color: m.color.clone(),
          map: m.map,
          transparent: m.transparent,
          opacity: m.opacity,
          alphaTest: m.alphaTest,
          side: THREE.DoubleSide,
        });
        m.dispose();
        return lam;
      }
      return m;
    });
    obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0]!;
  });
  return root;
}

export async function loadThemeGlbAsset(
  themeId: string,
  modelId: string,
  lod: GlbLodLevel,
  relativePath: string,
  options: ThemeGlbLoadOptions = {},
): Promise<THREE.Group> {
  const useLambert = Boolean(options.useLambert);
  const key = makeGlbCacheKey(themeId, modelId, lod, useLambert);
  const bucket = getDiagBucket(themeId);

  const cached = templateCache.get(key);
  if (cached) {
    bucket.loaded.add(modelId);
    bucket.failed.delete(modelId);
    return cached.clone(true);
  }

  const inflight = inflightMap.get(key);
  if (inflight) {
    const grp = await inflight;
    return grp.clone(true);
  }

  const url = normalizeGlbUrl(relativePath);
  const promise = new Promise<THREE.Group>((resolve, reject) => {
    getLoader().load(
      url,
      (gltf) => {
        const prepared = prepareLoadedTemplate(gltf.scene, options);
        templateCache.set(key, prepared);
        inflightMap.delete(key);
        bucket.loaded.add(modelId);
        bucket.failed.delete(modelId);
        resolve(prepared);
      },
      undefined,
      (err) => {
        inflightMap.delete(key);
        bucket.failed.add(modelId);
        reject(err instanceof Error ? err : new Error(`Failed to load GLB: ${url}`));
      },
    );
  });

  inflightMap.set(key, promise);
  const result = await promise;
  return result.clone(true);
}

function disposeObjectSubtree(root: THREE.Object3D): void {
  const disposedTex = new Set<THREE.Texture>();
  const disposedMat = new Set<THREE.Material>();
  const disposedGeom = new Set<THREE.BufferGeometry>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.geometry instanceof THREE.BufferGeometry && !disposedGeom.has(obj.geometry)) {
      disposedGeom.add(obj.geometry);
      obj.geometry.dispose();
    }
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!(m instanceof THREE.Material) || disposedMat.has(m)) continue;
      disposedMat.add(m);
      const rec = m as unknown as Record<string, unknown>;
      for (const k of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap"]) {
        const t = rec[k];
        if (t instanceof THREE.Texture && !disposedTex.has(t)) {
          disposedTex.add(t);
          t.dispose();
        }
      }
      m.dispose();
    }
  });
}

/**
 * B13: keeps at most ONE theme's GLB templates in GPU memory by disposing all others.
 */
export function disposeThemeGlbCache(keepThemeId?: string): number {
  let evicted = 0;
  for (const [key, grp] of Array.from(templateCache.entries())) {
    const themePrefix = key.split("::")[0];
    if (keepThemeId && themePrefix === keepThemeId) continue;
    disposeObjectSubtree(grp);
    templateCache.delete(key);
    evicted += 1;
  }
  for (const tid of Array.from(diagByTheme.keys())) {
    if (keepThemeId && tid === keepThemeId) continue;
    diagByTheme.delete(tid);
  }
  return evicted;
}

/** Test-only helper to seed cache cleanly in unit tests without WebGL HTTP fetch. */
export function __seedGlbCacheForTest(
  themeId: string,
  modelId: string,
  lod: GlbLodLevel,
  group: THREE.Group,
  useLambert = false,
): void {
  templateCache.set(makeGlbCacheKey(themeId, modelId, lod, useLambert), group);
  const b = getDiagBucket(themeId);
  b.loaded.add(modelId);
}
