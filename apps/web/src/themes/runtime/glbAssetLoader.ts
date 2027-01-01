import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { resolvePublicAssetUrl } from "../../lib/publicAssetUrl.js";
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
  maxConcurrentLoads?: number;
  priority?: "high" | "normal";
}

export interface ThemeGlbDiagnostics {
  expectedIds: string[];
  initialRoomExpectedIds: string[];
  loadedIds: string[];
  failedIds: string[];
  /** Real summed progress [0..initialRoomExpectedIds.length] from GLTFLoader/LoadingManager XHR bytes. */
  initialRoomProgress: number;
  activeLod0Count: number;
  activeLod1Count: number;
  peakConcurrency: number;
  inFlightCount: number;
  queuedCount: number;
  duplicateRequests: number;
  retryCount: number;
  cachedTemplates: number;
}

const MAX_CACHED_GLB_TEMPLATES = 72;
const DEFAULT_MAX_CONCURRENT_GLB_LOADS = 4;

let sharedLoader: GLTFLoader | null = null;
const templateCache = new Map<string, THREE.Group>();
const inflightMap = new Map<string, Promise<THREE.Group>>();
const activeRefCounts = new Map<string, number>();
const pendingDisposeKeys = new Set<string>();

let activeNetworkLoads = 0;
let peakConcurrency = 0;
let duplicateRequests = 0;
let retryCount = 0;
const highPriorityQueue: Array<() => void> = [];
const normalPriorityQueue: Array<() => void> = [];

let normalReleaseTimer: number | null = null;

function acquireLoadSlot(limit: number, priority: "high" | "normal" = "normal"): Promise<void> {
  // Entrance-room ("high") loads use full concurrency; farther-room ("normal") background loads
  // stream 1-at-a-time so Meshopt WASM decodes never stall walking frames on weak phones.
  const effectiveLimit = priority === "high" ? limit : 1;
  if (activeNetworkLoads < effectiveLimit && (priority === "high" || highPriorityQueue.length === 0)) {
    activeNetworkLoads += 1;
    if (activeNetworkLoads > peakConcurrency) peakConcurrency = activeNetworkLoads;
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const start = () => {
      activeNetworkLoads += 1;
      if (activeNetworkLoads > peakConcurrency) peakConcurrency = activeNetworkLoads;
      resolve();
    };
    if (priority === "high") highPriorityQueue.push(start);
    else normalPriorityQueue.push(start);
  });
}

function releaseLoadSlot(): void {
  activeNetworkLoads = Math.max(0, activeNetworkLoads - 1);
  const nextHigh = highPriorityQueue.shift();
  if (nextHigh) {
    nextHigh();
    return;
  }
  if (activeNetworkLoads === 0 && normalPriorityQueue.length > 0) {
    if (typeof window === "undefined") {
      const nextNormal = normalPriorityQueue.shift();
      if (nextNormal) nextNormal();
      return;
    }
    if (normalReleaseTimer !== null) return;
    // Pace background-room GLB decodes across frames so walking stays smooth with no stalls
    normalReleaseTimer = window.setTimeout(() => {
      normalReleaseTimer = null;
      if (activeNetworkLoads > 0 || highPriorityQueue.length > 0) return;
      const nextNormal = normalPriorityQueue.shift();
      if (nextNormal) nextNormal();
    }, 32);
  }
}

function evictExcessTemplatesLru(): void {
  if (templateCache.size <= MAX_CACHED_GLB_TEMPLATES) return;
  for (const [key, grp] of Array.from(templateCache.entries())) {
    if (templateCache.size <= MAX_CACHED_GLB_TEMPLATES) break;
    if ((activeRefCounts.get(key) ?? 0) > 0) continue;
    disposeObjectSubtree(grp);
    templateCache.delete(key);
    pendingDisposeKeys.delete(key);
  }
}

export interface AcquiredGlbAsset {
  group: THREE.Group;
  cacheKey: string;
  release: () => void;
}

const diagByTheme = new Map<
  string,
  {
    expected: Set<string>;
    initialRoomExpected: Set<string>;
    loaded: Set<string>;
    failed: Set<string>;
    progressByModel: Map<string, number>;
    lod0Models: Set<string>;
    lod1Models: Set<string>;
  }
>();

function getDiagBucket(themeId: string) {
  let b = diagByTheme.get(themeId);
  if (!b) {
    b = {
      expected: new Set(),
      initialRoomExpected: new Set(),
      loaded: new Set(),
      failed: new Set(),
      progressByModel: new Map(),
      lod0Models: new Set(),
      lod1Models: new Set(),
    };
    diagByTheme.set(themeId, b);
  }
  return b;
}

let sharedLoadingManager: THREE.LoadingManager | null = null;
let managerItemsLoaded = 0;
let managerItemsTotal = 0;

export function getThreeLoadingManagerStats(): { loaded: number; total: number } {
  return { loaded: managerItemsLoaded, total: managerItemsTotal };
}

function getLoader(): GLTFLoader {
  if (!sharedLoader) {
    sharedLoadingManager = new THREE.LoadingManager();
    sharedLoadingManager.onProgress = (_url, loaded, total) => {
      managerItemsLoaded = loaded;
      managerItemsTotal = total;
    };
    sharedLoader = new GLTFLoader(sharedLoadingManager);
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
  return resolvePublicAssetUrl(relativePath);
}

/**
 * B13 LOD selection policy (backward-compatible threshold helper):
 * - Low tier always stays on LOD1.
 * - Medium / high tiers use LOD0 when within `lod0ThresholdM` and LOD1 beyond.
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

/**
 * Part 1.2 hysteresis-stabilized LOD selector:
 * - Prevents rapid LOD thrashing near the boundary (switches out at 11 m, back at 9 m).
 * - Low tier uses LOD1 unless forceLod0 (B9 close-up inspection) is active.
 */
export function selectGlbLodWithHysteresis(
  distanceM: number,
  currentLod: GlbLodLevel,
  qualityTier: QualityTier,
  forceLod0 = false,
  switchOutDistM = 11.0,
  switchInDistM = 9.0,
): GlbLodLevel {
  if (forceLod0) return "lod0";
  if (qualityTier === "low") return "lod1";
  if (currentLod === "lod0") {
    return distanceM > switchOutDistM ? "lod1" : "lod0";
  }
  return distanceM < switchInDistM ? "lod0" : "lod1";
}

export function hasCachedThemeGlbs(themeId: string): boolean {
  const prefix = `${themeId}::`;
  for (const key of templateCache.keys()) {
    if (key.startsWith(prefix) && !pendingDisposeKeys.has(key)) return true;
  }
  return false;
}

export function getGlbRefCount(cacheKey: string): number {
  return activeRefCounts.get(cacheKey) ?? 0;
}

export function registerThemeGlbExpected(
  themeId: string,
  ids: readonly string[],
  initialRoomIds?: readonly string[],
): void {
  const b = getDiagBucket(themeId);
  b.expected = new Set(ids);
  b.initialRoomExpected = new Set(initialRoomIds && initialRoomIds.length > 0 ? initialRoomIds : ids);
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
  const queuedCount = highPriorityQueue.length + normalPriorityQueue.length;
  const b = diagByTheme.get(themeId);
  if (!b) {
    return {
      expectedIds: [],
      initialRoomExpectedIds: [],
      loadedIds: [],
      failedIds: [],
      initialRoomProgress: 0,
      activeLod0Count: 0,
      activeLod1Count: 0,
      peakConcurrency,
      inFlightCount: activeNetworkLoads,
      queuedCount,
      duplicateRequests,
      retryCount,
      cachedTemplates: templateCache.size,
    };
  }
  let initialRoomProgress = 0;
  for (const id of b.initialRoomExpected) {
    if (b.loaded.has(id) || b.failed.has(id)) {
      initialRoomProgress += 1;
    } else {
      initialRoomProgress += Math.max(0, Math.min(0.95, b.progressByModel.get(id) ?? 0));
    }
  }
  return {
    expectedIds: Array.from(b.expected).sort(),
    initialRoomExpectedIds: Array.from(b.initialRoomExpected).sort(),
    loadedIds: Array.from(b.loaded).sort(),
    failedIds: Array.from(b.failed).sort(),
    initialRoomProgress,
    activeLod0Count: b.lod0Models.size,
    activeLod1Count: b.lod1Models.size,
    peakConcurrency,
    inFlightCount: activeNetworkLoads,
    queuedCount,
    duplicateRequests,
    retryCount,
    cachedTemplates: templateCache.size,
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
    // Part 1.2 #2: always recompute bounds after Meshopt/quantization decode so frustum culling is exact
    if (obj.geometry instanceof THREE.BufferGeometry) {
      obj.geometry.computeBoundingBox();
      obj.geometry.computeBoundingSphere();
    }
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

function createRefCountedHandle(key: string, template: THREE.Group): AcquiredGlbAsset {
  pendingDisposeKeys.delete(key);
  activeRefCounts.set(key, (activeRefCounts.get(key) ?? 0) + 1);
  const group = template.clone(true);
  let released = false;
  return {
    group,
    cacheKey: key,
    release: () => {
      if (released) return;
      released = true;
      const next = Math.max(0, (activeRefCounts.get(key) ?? 1) - 1);
      if (next === 0) {
        activeRefCounts.delete(key);
        if (pendingDisposeKeys.has(key)) {
          pendingDisposeKeys.delete(key);
          const grp = templateCache.get(key);
          if (grp) {
            disposeObjectSubtree(grp);
            templateCache.delete(key);
          }
        }
      } else {
        activeRefCounts.set(key, next);
      }
    },
  };
}

export async function acquireThemeGlbAsset(
  themeId: string,
  modelId: string,
  lod: GlbLodLevel,
  relativePath: string,
  options: ThemeGlbLoadOptions = {},
): Promise<AcquiredGlbAsset> {
  const useLambert = Boolean(options.useLambert);
  const key = makeGlbCacheKey(themeId, modelId, lod, useLambert);
  const bucket = getDiagBucket(themeId);

  const cached = templateCache.get(key);
  if (cached) {
    // Refresh LRU position
    templateCache.delete(key);
    templateCache.set(key, cached);
    bucket.loaded.add(modelId);
    bucket.failed.delete(modelId);
    return createRefCountedHandle(key, cached);
  }

  const inflight = inflightMap.get(key);
  if (inflight) {
    duplicateRequests += 1;
    const grp = await inflight;
    return createRefCountedHandle(key, grp);
  }

  const url = normalizeGlbUrl(relativePath);
  const concurrencyLimit = Math.max(
    1,
    options.maxConcurrentLoads ?? DEFAULT_MAX_CONCURRENT_GLB_LOADS,
  );

  const loadOnce = () =>
    new Promise<THREE.Group>((resolve, reject) => {
      getLoader().load(
        url,
        (gltf) => {
          bucket.progressByModel.set(modelId, 1);
          resolve(prepareLoadedTemplate(gltf.scene, options));
        },
        (xhr) => {
          if (xhr && xhr.lengthComputable && xhr.total > 0) {
            const frac = Math.max(0, Math.min(0.95, xhr.loaded / xhr.total));
            const prev = bucket.progressByModel.get(modelId) ?? 0;
            if (frac > prev) bucket.progressByModel.set(modelId, frac);
          }
        },
        (err) => reject(err instanceof Error ? err : new Error(`Failed to load GLB: ${url}`)),
      );
    });

  const promise = (async () => {
    await acquireLoadSlot(concurrencyLimit, options.priority ?? "normal");
    try {
      try {
        const prepared = await loadOnce();
        templateCache.set(key, prepared);
        evictExcessTemplatesLru();
        bucket.loaded.add(modelId);
        bucket.failed.delete(modelId);
        return prepared;
      } catch (firstErr) {
        // Bounded 1-retry for transient mobile network hiccups
        retryCount += 1;
        await new Promise((r) => setTimeout(r, 350));
        try {
          const prepared = await loadOnce();
          templateCache.set(key, prepared);
          evictExcessTemplatesLru();
          bucket.loaded.add(modelId);
          bucket.failed.delete(modelId);
          return prepared;
        } catch (retryErr) {
          bucket.failed.add(modelId);
          console.warn(
            `[glbAssetLoader] Failed to load 3D model "${modelId}" from ${url}`,
            retryErr instanceof Error ? retryErr.message : retryErr,
          );
          throw firstErr;
        }
      }
    } finally {
      inflightMap.delete(key);
      releaseLoadSlot();
    }
  })();

  inflightMap.set(key, promise);
  const result = await promise;
  return createRefCountedHandle(key, result);
}

export async function loadThemeGlbAsset(
  themeId: string,
  modelId: string,
  lod: GlbLodLevel,
  relativePath: string,
  options: ThemeGlbLoadOptions = {},
): Promise<THREE.Group> {
  const handle = await acquireThemeGlbAsset(themeId, modelId, lod, relativePath, options);
  return handle.group;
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
 * B13 + Part 1.2 #6: keeps at most ONE theme's GLB templates in GPU memory by disposing all others.
 * Uses reference counting so resources still mounted in active clones are deferred until release().
 */
export function disposeThemeGlbCache(keepThemeId?: string): number {
  let evicted = 0;
  for (const [key, grp] of Array.from(templateCache.entries())) {
    const themePrefix = key.split("::")[0];
    if (keepThemeId && themePrefix === keepThemeId) continue;
    const refs = activeRefCounts.get(key) ?? 0;
    if (refs > 0) {
      pendingDisposeKeys.add(key);
      continue;
    }
    disposeObjectSubtree(grp);
    templateCache.delete(key);
    pendingDisposeKeys.delete(key);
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
