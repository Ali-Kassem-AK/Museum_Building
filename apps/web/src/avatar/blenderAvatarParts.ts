import { useEffect, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import {
  deriveAvatarNeutrals,
  type AvatarBase,
  type ResolvedAvatarAppearance,
} from "@our-museum/shared";

/**
 * Phase 9 Stage 4 (B10) — Blender-Sculpted Modular Avatar Part Loader & Color-Mask Remapper.
 *
 * Loads single-primitive, vertex-color-masked GLBs exported by
 * `tools/blender/avatars/export_modular_parts.py`:
 *   - `part_head_male.glb` / `part_head_female.glb` (shaped nose, ears, eyelids, brows, lips, neck)
 *   - `part_hand_l.glb` / `part_hand_r.glb` (palm + grouped fingers + separate thumb)
 *   - `part_shoe.glb` (raised sole + heel + sculpted upper)
 *
 * Color-mask legend stored in GLB `COLOR_0` attribute:
 *   RED     (1, 0, 0) -> skin (`skinTone`)
 *   GREEN   (0, 1, 0) -> hair / brows (`hairColor`)
 *   BLUE    (0, 0, 1) -> eye (`#1B1917`)
 *   YELLOW  (1, 1, 0) -> lip (warm tint derived from `skinTone`)
 *   MAGENTA (1, 0, 1) -> shoe upper (`neutrals.shoe`)
 *   CYAN    (0, 1, 1) -> shoe sole (`#E2DDD4`)
 *
 * Remaps `COLOR_0` into a cached BufferGeometry using the shared matte vertex-colored
 * material so every avatar stays strictly `<= 14` draw calls and `<= 9,000` triangles.
 */

export type BlenderAvatarPartId =
  | "part_head_male"
  | "part_head_female"
  | "part_hand_l"
  | "part_hand_r"
  | "part_shoe";

export interface BlenderAvatarPartBundle {
  head: THREE.BufferGeometry;
  handL: THREE.BufferGeometry;
  handR: THREE.BufferGeometry;
  shoe: THREE.BufferGeometry;
}

const rawPartCache = new Map<BlenderAvatarPartId, THREE.BufferGeometry>();
const inFlightLoads = new Map<BlenderAvatarPartId, Promise<THREE.BufferGeometry>>();
const tintedCache = new Map<string, THREE.BufferGeometry>();
const MAX_TINTED_CACHE = 48;

function resolvePublicUrl(relPath: string): string {
  const base =
    (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  return `${normalizedBase}${relPath.replace(/^\/+/, "")}`;
}

function classifyMaskChannel(r: number, g: number, b: number):
  | "skin"
  | "hair"
  | "eye"
  | "lip"
  | "shoe"
  | "sole" {
  // Handle both linear & sRGB encoded mask corners safely (> 0.35 threshold)
  const hr = r > 0.35;
  const hg = g > 0.35;
  const hb = b > 0.35;
  if (hr && hg && !hb) return "lip";     // YELLOW (1, 1, 0)
  if (hr && !hg && hb) return "shoe";    // MAGENTA (1, 0, 1)
  if (!hr && hg && hb) return "sole";    // CYAN (0, 1, 1)
  if (hg && !hr && !hb) return "hair";   // GREEN (0, 1, 0)
  if (hb && !hr && !hg) return "eye";    // BLUE (0, 0, 1)
  return "skin";                         // RED (1, 0, 0) fallback
}

function deriveLipColor(skinToneHex: string): THREE.Color {
  const skin = new THREE.Color(skinToneHex);
  const lipTarget = new THREE.Color("#A95F56");
  return skin.lerp(lipTarget, 0.45);
}

/**
 * Pure helper (unit-testable): clones a vertex-masked BufferGeometry and writes
 * live linear RGB colors for `skin`, `hair`, `eye`, `lip`, `shoe`, and `sole`.
 */
export function remapAvatarMaskColors(
  source: THREE.BufferGeometry,
  appearance: ResolvedAvatarAppearance,
): THREE.BufferGeometry {
  const cloned = source.clone();
  const pos = cloned.getAttribute("position");
  const maskAttr = cloned.getAttribute("color");
  const count = pos?.count ?? 0;
  const out = new Float32Array(count * 3);

  const neutrals = deriveAvatarNeutrals(appearance.outfitId, appearance.outfitColor);
  const palette: Record<"skin" | "hair" | "eye" | "lip" | "shoe" | "sole", THREE.Color> = {
    skin: new THREE.Color(appearance.skinTone),
    hair: new THREE.Color(appearance.hairColor),
    eye: new THREE.Color("#1B1917"),
    lip: deriveLipColor(appearance.skinTone),
    shoe: new THREE.Color(neutrals.shoes),
    sole: new THREE.Color("#E2DDD4"),
  };

  for (let i = 0; i < count; i += 1) {
    const r = maskAttr ? maskAttr.getX(i) : 1;
    const g = maskAttr ? maskAttr.getY(i) : 0;
    const b = maskAttr ? maskAttr.getZ(i) : 0;
    const ch = classifyMaskChannel(r, g, b);
    const col = palette[ch];
    out[i * 3] = col.r;
    out[i * 3 + 1] = col.g;
    out[i * 3 + 2] = col.b;
  }

  cloned.setAttribute("color", new THREE.BufferAttribute(out, 3));
  return cloned;
}

function getOrLoadRawPart(partId: BlenderAvatarPartId): Promise<THREE.BufferGeometry> {
  const cached = rawPartCache.get(partId);
  if (cached) return Promise.resolve(cached);
  const inflight = inFlightLoads.get(partId);
  if (inflight) return inflight;

  const loader = new GLTFLoader();
  try {
    loader.setMeshoptDecoder(MeshoptDecoder);
  } catch {
    // Environments without WASM Meshopt fall back safely
  }

  const url = resolvePublicUrl(`avatars/${partId}.glb`);
  const promise = new Promise<THREE.BufferGeometry>((resolve, reject) => {
    loader.load(
      url,
      (gltf) => {
        let found: THREE.BufferGeometry | null = null;
        gltf.scene.traverse((node) => {
          if (!found && node instanceof THREE.Mesh && node.geometry instanceof THREE.BufferGeometry) {
            found = node.geometry.clone();
          }
        });
        inFlightLoads.delete(partId);
        if (!found) {
          reject(new Error(`No mesh primitive in ${partId}.glb`));
          return;
        }
        rawPartCache.set(partId, found);
        resolve(found);
      },
      undefined,
      (err) => {
        inFlightLoads.delete(partId);
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });

  inFlightLoads.set(partId, promise);
  return promise;
}

function getTintedPart(
  partId: BlenderAvatarPartId,
  raw: THREE.BufferGeometry,
  appearance: ResolvedAvatarAppearance,
): THREE.BufferGeometry {
  const key = `${partId}|${appearance.skinTone}|${appearance.hairColor}|${appearance.outfitColor}`;
  const hit = tintedCache.get(key);
  if (hit) return hit;

  const tinted = remapAvatarMaskColors(raw, appearance);
  tintedCache.set(key, tinted);
  while (tintedCache.size > MAX_TINTED_CACHE) {
    const oldest = tintedCache.keys().next().value;
    if (oldest === undefined) break;
    const evicted = tintedCache.get(oldest);
    tintedCache.delete(oldest);
    evicted?.dispose();
  }
  return tinted;
}

/**
 * Loads the 4 modular Blender-sculpted avatar parts for the active base and returns
 * live color-masked geometries (or `null` during SSR/Vitest/initial load so the
 * synchronous procedural fallback always renders seamlessly).
 */
export function useBlenderAvatarParts(
  appearance: ResolvedAvatarAppearance,
): BlenderAvatarPartBundle | null {
  const base: AvatarBase = appearance.base;
  const headId: BlenderAvatarPartId = base === "female" ? "part_head_female" : "part_head_male";
  const [raws, setRaws] = useState<{
    headId: BlenderAvatarPartId;
    head: THREE.BufferGeometry;
    handL: THREE.BufferGeometry;
    handR: THREE.BufferGeometry;
    shoe: THREE.BufferGeometry;
  } | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof fetch === "undefined") return;
    let cancelled = false;
    Promise.all([
      getOrLoadRawPart(headId),
      getOrLoadRawPart("part_hand_l"),
      getOrLoadRawPart("part_hand_r"),
      getOrLoadRawPart("part_shoe"),
    ])
      .then(([head, handL, handR, shoe]) => {
        if (cancelled) return;
        setRaws({ headId, head, handL, handR, shoe });
      })
      .catch(() => {
        // Keep procedural fallback if optional avatar GLB is unavailable
      });
    return () => {
      cancelled = true;
    };
  }, [headId]);

  if (!raws || raws.headId !== headId) return null;

  return {
    head: getTintedPart(headId, raws.head, appearance),
    handL: getTintedPart("part_hand_l", raws.handL, appearance),
    handR: getTintedPart("part_hand_r", raws.handR, appearance),
    shoe: getTintedPart("part_shoe", raws.shoe, appearance),
  };
}

export function clearBlenderAvatarPartCache(): void {
  for (const g of tintedCache.values()) g.dispose();
  tintedCache.clear();
  for (const g of rawPartCache.values()) g.dispose();
  rawPartCache.clear();
  inFlightLoads.clear();
}
