import * as THREE from "three";
import type { CreatorStorageAdapter } from "../creator/storageAdapter.js";

/**
 * Phase 6 — Real Dual-Character "Selfie Together" Capture & Private Local Keepsake Storage.
 *
 * Guarantees:
 * - Renders a real framed 3D photo directly from the active Three.js scene with BOTH participants
 *   visibly composed in frame (even if the local visitor is currently in 1st-person view!).
 * - Produces a genuine PNG Blob (never a fake preview).
 * - Saves keepsakes privately on the user's device via the existing `CreatorStorageAdapter`
 *   (IndexedDB with memory fallback) — NEVER automatically uploaded to any server or public URL.
 * - Supports mobile native Share Sheet (`navigator.share({ files })`) with automatic download fallback.
 */

export const SELFIE_KEEPSAKES_RECORD_ID = "our-museum-selfie-keepsakes-v1";
const MAX_LOCAL_KEEPSAKES = 24;

export interface SavedSelfieKeepsake {
  id: string;
  mediaId: string;
  createdAt: string;
  museumTitle: string;
  withPartner: boolean;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface CaptureSelfieInput {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  localPos: { x: number; y: number; z: number; rotYRad: number };
  partnerPos: { x: number; y: number; z: number; rotYRad: number } | null;
  /** Optional callback to force local character mesh visible during the single selfie render tick. */
  setForceLocalVisible?: (force: boolean) => void;
  museumTitle?: string;
}

export interface CapturedSelfieResult {
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
  withPartner: boolean;
}

/**
 * Computes a well-framed selfie camera pose looking cleanly at BOTH characters (or local player solo).
 */
export function computeSelfieCameraPose(
  localPos: { x: number; y: number; z: number; rotYRad: number },
  partnerPos: { x: number; y: number; z: number; rotYRad: number } | null,
): { camPos: THREE.Vector3; lookAt: THREE.Vector3 } {
  const localVec = new THREE.Vector3(localPos.x, localPos.y + 1.18, localPos.z);

  if (!partnerPos) {
    // Character +Z is forward in local space; stand 2.4 m in front of the player's face
    const fwdX = Math.sin(localPos.rotYRad);
    const fwdZ = Math.cos(localPos.rotYRad);
    return {
      camPos: new THREE.Vector3(localPos.x + fwdX * 2.4, localPos.y + 1.48, localPos.z + fwdZ * 2.4),
      lookAt: localVec,
    };
  }

  const partnerVec = new THREE.Vector3(partnerPos.x, partnerPos.y + 1.18, partnerPos.z);
  const midpoint = localVec.clone().add(partnerVec).multiplyScalar(0.5);
  const separation = localVec.distanceTo(partnerVec);

  // Choose camera axis perpendicular to the line joining both players (preferring average facing direction)
  const dx = partnerPos.x - localPos.x;
  const dz = partnerPos.z - localPos.z;
  let dirX: number;
  let dirZ: number;
  if (Math.hypot(dx, dz) > 0.25) {
    const len = Math.hypot(dx, dz);
    // Perpendicular candidate 1 and 2
    const p1x = -dz / len;
    const p1z = dx / len;
    const avgFwdX = Math.sin(localPos.rotYRad) + Math.sin(partnerPos.rotYRad);
    const avgFwdZ = Math.cos(localPos.rotYRad) + Math.cos(partnerPos.rotYRad);
    const dot = p1x * avgFwdX + p1z * avgFwdZ;
    dirX = dot >= 0 ? p1x : -p1x;
    dirZ = dot >= 0 ? p1z : -p1z;
  } else {
    dirX = Math.sin(localPos.rotYRad);
    dirZ = Math.cos(localPos.rotYRad);
  }

  // Distance scales smoothly with separation so both characters stay inside the 56° FOV frame
  const dist = Math.min(6.5, Math.max(2.6, separation * 1.15 + 1.7));
  const camPos = new THREE.Vector3(
    midpoint.x + dirX * dist,
    Math.max(1.38, midpoint.y + 0.34),
    midpoint.z + dirZ * dist,
  );
  return { camPos, lookAt: midpoint };
}

/**
 * Renders one synchronous frame from the dual-character selfie camera and composites a
 * clean keepsake PNG (with soft frame border + title/date stamp).
 */
export async function captureTogetherSelfie(
  input: CaptureSelfieInput,
): Promise<CapturedSelfieResult> {
  const { gl, scene, localPos, partnerPos, setForceLocalVisible, museumTitle } = input;
  const canvas = gl.domElement;
  const width = Math.max(320, canvas.width || 960);
  const height = Math.max(240, canvas.height || 540);

  const selfieCam = new THREE.PerspectiveCamera(56, width / height, 0.1, 180);
  const { camPos, lookAt } = computeSelfieCameraPose(localPos, partnerPos);
  selfieCam.position.copy(camPos);
  selfieCam.lookAt(lookAt);
  selfieCam.updateMatrixWorld();

  // Force local character visible for this exact render pass (even in 1st-person mode!)
  setForceLocalVisible?.(true);
  let rawDataUrl: string;
  try {
    gl.render(scene, selfieCam);
    rawDataUrl = canvas.toDataURL("image/png");
  } finally {
    setForceLocalVisible?.(false);
  }

  // Composite onto a tasteful keepsake polaroid-style 2D canvas
  const framed = await composeKeepsakeFrame(rawDataUrl, width, height, museumTitle);
  return {
    blob: framed.blob,
    dataUrl: framed.dataUrl,
    width: framed.width,
    height: framed.height,
    withPartner: partnerPos !== null,
  };
}

async function composeKeepsakeFrame(
  rawDataUrl: string,
  srcW: number,
  srcH: number,
  museumTitle?: string,
): Promise<{ blob: Blob; dataUrl: string; width: number; height: number }> {
  if (typeof document === "undefined" || typeof Image === "undefined") {
    const res = await fetch(rawDataUrl);
    const blob = await res.blob();
    return { blob, dataUrl: rawDataUrl, width: srcW, height: srcH };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Could not decode captured WebGL frame"));
    el.src = rawDataUrl;
  });

  const pad = Math.round(Math.min(srcW, srcH) * 0.04);
  const footer = Math.max(46, Math.round(srcH * 0.11));
  const outW = srcW + pad * 2;
  const outH = srcH + pad + footer;

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext("2d");
  if (!ctx) {
    const res = await fetch(rawDataUrl);
    const blob = await res.blob();
    return { blob, dataUrl: rawDataUrl, width: srcW, height: srcH };
  }

  // Soft pastel keepsake paper backing
  ctx.fillStyle = "#FFF8FA";
  ctx.fillRect(0, 0, outW, outH);
  ctx.drawImage(img, pad, pad, srcW, srcH);

  // Subtle caption + date stamp
  ctx.fillStyle = "#4A2E3A";
  ctx.font = `700 ${Math.max(15, Math.round(footer * 0.34))}px system-ui, -apple-system, sans-serif`;
  ctx.textBaseline = "middle";
  const label = (museumTitle?.trim() || "Our Museum") + " ♥";
  ctx.fillText(label, pad + 6, pad + srcH + footer * 0.5);

  ctx.fillStyle = "#9E7886";
  ctx.font = `600 ${Math.max(12, Math.round(footer * 0.25))}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = "right";
  const dateStr = new Date().toISOString().slice(0, 10);
  ctx.fillText(dateStr, outW - pad - 6, pad + srcH + footer * 0.5);

  const blob = await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Canvas toBlob returned null"))),
      "image/png",
    );
  });
  const dataUrl = outCanvas.toDataURL("image/png");
  return { blob, dataUrl, width: outW, height: outH };
}

export async function saveSelfieKeepsakeLocally(
  storage: CreatorStorageAdapter,
  captured: CapturedSelfieResult,
  museumTitle: string,
): Promise<SavedSelfieKeepsake> {
  const id = `selfie_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const mediaId = `ks_${id}`;
  await storage.putMediaBlob(mediaId, "large", captured.blob);

  const existing = await listLocalSelfieKeepsakes(storage);
  const record: SavedSelfieKeepsake = {
    id,
    mediaId,
    createdAt: new Date().toISOString(),
    museumTitle: museumTitle.trim() || "Our Museum",
    withPartner: captured.withPartner,
    width: captured.width,
    height: captured.height,
    sizeBytes: captured.blob.size,
  };

  const next = [record, ...existing];
  // Evict oldest keepsakes beyond MAX_LOCAL_KEEPSAKES and clean up their Blobs
  while (next.length > MAX_LOCAL_KEEPSAKES) {
    const removed = next.pop();
    if (removed) {
      await storage.deleteMediaBlobs(removed.mediaId).catch(() => {});
    }
  }
  await storage.saveDraft(SELFIE_KEEPSAKES_RECORD_ID, next);
  return record;
}

export async function listLocalSelfieKeepsakes(
  storage: CreatorStorageAdapter,
): Promise<SavedSelfieKeepsake[]> {
  const raw = await storage.loadDraft<SavedSelfieKeepsake[]>(SELFIE_KEEPSAKES_RECORD_ID);
  return Array.isArray(raw) ? raw : [];
}

export async function loadSelfieKeepsakeBlob(
  storage: CreatorStorageAdapter,
  mediaId: string,
): Promise<Blob | null> {
  return storage.getMediaBlob(mediaId, "large");
}

export function downloadSelfieKeepsake(blob: Blob, filename = "our-museum-keepsake.png"): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

export async function shareOrDownloadSelfieKeepsake(
  blob: Blob,
  title = "Our Museum Keepsake",
): Promise<"shared" | "downloaded"> {
  const filename = `our-museum-keepsake-${new Date().toISOString().slice(0, 10)}.png`;
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      const file = new File([blob], filename, { type: "image/png" });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({ title, files: [file] });
        return "shared";
      }
    } catch {
      // User dismissed share sheet or browser rejected file share -> fall back to download
    }
  }
  downloadSelfieKeepsake(blob, filename);
  return "downloaded";
}
