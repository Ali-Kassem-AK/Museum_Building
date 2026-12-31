import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import * as THREE from "three";
import type {
  Locale,
  MuseumArtwork,
  MuseumLayout,
  ThemeManifestEntry,
} from "@our-museum/shared";
import { Button, InlineAlert, Placard, t, useLowEndMode } from "@our-museum/ui";
import { ArtworkLayer } from "../../artwork/ArtworkLayer.js";
import { generateDemoArtworksForLayout } from "../../artwork/demoArtworks.js";
import { ThemedMuseumScene } from "../../themes/kit/ThemedMuseumScene.js";
import { useThemePack } from "../../themes/runtime/loader.js";
import { detectDeviceQualityTier, getQualityTierConfig } from "../../walk/qualityTier.js";
import { WalkController, type WalkStepSnapshot } from "../../walk/walkController.js";
import type { ArtworkMediaResolver } from "../localMediaResolver.js";

/**
 * Phase 9 Live 3D Theme Preview Modal (Section 5.2).
 *
 * - Full-screen on phone, large Dialog on desktop.
 * - Single WebGL context disposed cleanly on unmount/close.
 * - Bottom-start Placard with theme name, prev/next arrows switching themes live
 *   through a 250 ms paper-colored (#F7F4EE) veil crossfade, plus Use this theme & Close.
 * - Uses the user's real museum layout and uploaded photos (or deterministic sample frames
 *   when the draft has no photos yet).
 */

function computePreviewVantage(layout: MuseumLayout): {
  pos: [number, number, number];
  lookAt: [number, number, number];
} {
  let bestRoom = layout.rooms[0];
  let bestCount = -1;
  for (const r of layout.rooms) {
    if (r.kind === "cinema") continue;
    const cnt = layout.slots.filter((s) => s.roomId === r.id && s.kind === "image").length;
    if (cnt > bestCount) {
      bestCount = cnt;
      bestRoom = r;
    }
  }
  if (!bestRoom) {
    return { pos: [0, 1.6, 2.5], lookAt: [0, 1.5, -2] };
  }
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const [fx, fz] of bestRoom.footprint) {
    if (fx < minX) minX = fx;
    if (fx > maxX) maxX = fx;
    if (fz < minZ) minZ = fz;
    if (fz > maxZ) maxZ = fz;
  }
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const w = maxX - minX;
  const d = maxZ - minZ;
  const camX = minX + Math.max(1.3, w * 0.24);
  const camZ = maxZ - Math.max(1.3, d * 0.24);
  const roomSlots = layout.slots.filter((s) => s.roomId === bestRoom!.id && s.kind === "image");
  let tx = maxX - Math.max(0.4, w * 0.2);
  let tz = minZ + Math.max(0.4, d * 0.14);
  if (roomSlots.length > 0) {
    let farSlot = roomSlots[0]!;
    let farDist = -1;
    for (const s of roomSlots) {
      const dist = Math.hypot(s.position[0] - camX, s.position[2] - camZ);
      if (dist > farDist && dist < Math.hypot(w, d) * 0.92) {
        farDist = dist;
        farSlot = s;
      }
    }
    tx = farSlot.position[0] * 0.72 + cx * 0.28;
    tz = farSlot.position[2] * 0.72 + cz * 0.28;
  }
  return {
    pos: [camX, 1.62, camZ],
    lookAt: [tx, 1.52, tz],
  };
}

function PreviewCameraRig({
  pos,
  lookAt,
  yawOffsetRad,
}: {
  pos: [number, number, number];
  lookAt: [number, number, number];
  yawOffsetRad: number;
}) {
  const { camera } = useThree();
  useEffect(() => {
    const dx = lookAt[0] - pos[0];
    const dz = lookAt[2] - pos[2];
    const cos = Math.cos(yawOffsetRad);
    const sin = Math.sin(yawOffsetRad);
    const rx = dx * cos - dz * sin;
    const rz = dx * sin + dz * cos;
    camera.position.set(pos[0], pos[1], pos[2]);
    camera.lookAt(pos[0] + rx, lookAt[1], pos[2] + rz);
  }, [camera, pos, lookAt, yawOffsetRad]);
  return null;
}

export interface ThemePreviewModalProps {
  open: boolean;
  locale: Locale;
  themes: readonly ThemeManifestEntry[];
  initialThemeId: string;
  layout: MuseumLayout;
  artworks: readonly MuseumArtwork[];
  mediaResolver?: ArtworkMediaResolver;
  onUseTheme: (themeId: string) => void;
  onClose: () => void;
}

export function ThemePreviewModal({
  open,
  locale,
  themes,
  initialThemeId,
  layout,
  artworks,
  mediaResolver,
  onUseTheme,
  onClose,
}: ThemePreviewModalProps) {
  const { isLowEnd } = useLowEndMode();
  const [previewThemeId, setPreviewThemeId] = useState(initialThemeId);
  const [veilVisible, setVeilVisible] = useState(false);
  const [yawOffset, setYawOffset] = useState(0);
  const dragRef = useRef<{ active: boolean; startX: number; baseYaw: number }>({
    active: false,
    startX: 0,
    baseYaw: 0,
  });
  const switchTimerRef = useRef<number | null>(null);
  const clearVeilTimerRef = useRef<number | null>(null);
  const qualityTier = useMemo(() => detectDeviceQualityTier(), []);
  const qualityConfig = useMemo(() => getQualityTierConfig(qualityTier), [qualityTier]);

  useEffect(() => {
    if (open) {
      setPreviewThemeId(initialThemeId);
      setYawOffset(0);
    }
  }, [open, initialThemeId]);

  useEffect(() => {
    return () => {
      if (switchTimerRef.current !== null) window.clearTimeout(switchTimerRef.current);
      if (clearVeilTimerRef.current !== null) window.clearTimeout(clearVeilTimerRef.current);
    };
  }, []);

  const themeState = useThemePack(open ? previewThemeId : undefined);
  const vantage = useMemo(() => computePreviewVantage(layout), [layout]);

  const effectiveArtworks = useMemo<readonly MuseumArtwork[]>(() => {
    if (artworks.length > 0) return artworks;
    return generateDemoArtworksForLayout(layout, { useThemeDefaultFrames: true });
  }, [artworks, layout]);

  const occupiedSlotIds = useMemo(() => {
    const ids = new Set<string>();
    for (const art of effectiveArtworks) ids.add(art.slotId);
    return ids;
  }, [effectiveArtworks]);

  // Static snapshot ref for ArtworkLayer texture streaming centered at preview vantage
  const walkStateRef = useRef<WalkStepSnapshot>(
    new WalkController({
      x: vantage.pos[0],
      z: vantage.pos[2],
      yawRad: 0,
      mode: "first",
    }).getSnapshot(),
  );
  walkStateRef.current.playerPos = { x: vantage.pos[0], y: 0, z: vantage.pos[2] };

  const artworkBridgeRef = useRef(null);

  const currentIndex = useMemo(() => {
    const idx = themes.findIndex((th) => th.themeId === previewThemeId);
    return idx >= 0 ? idx : 0;
  }, [themes, previewThemeId]);

  const currentMeta = themes[currentIndex] ?? themes[0];

  const switchByDelta = useCallback(
    (delta: number) => {
      if (themes.length < 2) return;
      const nextIdx = (currentIndex + delta + themes.length) % themes.length;
      const nextId = themes[nextIdx]!.themeId;
      const reduced =
        isLowEnd ||
        (typeof window !== "undefined" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches);

      if (switchTimerRef.current !== null) window.clearTimeout(switchTimerRef.current);
      if (clearVeilTimerRef.current !== null) window.clearTimeout(clearVeilTimerRef.current);

      if (reduced) {
        setPreviewThemeId(nextId);
        return;
      }

      // 250 ms paper-colored (#F7F4EE) veil crossfade (Section 5.2)
      setVeilVisible(true);
      switchTimerRef.current = window.setTimeout(() => {
        setPreviewThemeId(nextId);
        clearVeilTimerRef.current = window.setTimeout(() => {
          setVeilVisible(false);
        }, 125);
      }, 125);
    },
    [currentIndex, themes, isLowEnd],
  );

  // Keyboard navigation (Escape closes, ArrowLeft/Right switches themes)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        switchByDelta(locale === "ar" ? 1 : -1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        switchByDelta(locale === "ar" ? -1 : 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, switchByDelta, locale]);

  if (!open) return null;

  const title = currentMeta
    ? locale === "ar"
      ? currentMeta.name.ar
      : currentMeta.name.en
    : previewThemeId;
  const catKey = currentMeta
    ? (`creator.themeCategory${currentMeta.category.charAt(0).toUpperCase()}${currentMeta.category.slice(1)}` as
        | "creator.themeCategoryClassic"
        | "creator.themeCategoryModern"
        | "creator.themeCategoryCultural"
        | "creator.themeCategoryDreamy")
    : "creator.themeCategoryModern";

  return (
    <div
      className="om-theme-preview-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t(locale, "creator.themePreviewBtn")}
      data-testid="theme-preview-modal"
    >
      <div className="om-theme-preview-shell">
        <div
          className="om-theme-preview-stage"
          onPointerDown={(e) => {
            if (e.target instanceof Element && e.target.closest("button")) return;
            dragRef.current = { active: true, startX: e.clientX, baseYaw: yawOffset };
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore synthetic capture errors
            }
          }}
          onPointerMove={(e) => {
            if (!dragRef.current.active) return;
            const dx = e.clientX - dragRef.current.startX;
            setYawOffset(Math.max(-0.9, Math.min(0.9, dragRef.current.baseYaw + dx * 0.004)));
          }}
          onPointerUp={(e) => {
            dragRef.current.active = false;
            try {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            } catch {
              // Ignore release errors
            }
          }}
        >
          {/* Single WebGL context cleanly unmounted on modal close */}
          <Canvas
            dpr={qualityConfig.dpr}
            shadows={false}
            gl={{
              antialias: qualityTier !== "low",
              toneMapping: THREE.ACESFilmicToneMapping,
              toneMappingExposure: 1.05,
            }}
            camera={{ fov: 60, near: 0.1, far: 180 }}
            onCreated={({ gl }: { gl: THREE.WebGLRenderer }) => {
              gl.domElement.setAttribute("data-testid", "theme-preview-canvas");
            }}
          >
            <PreviewCameraRig
              pos={vantage.pos}
              lookAt={vantage.lookAt}
              yawOffsetRad={yawOffset}
            />
            <Suspense fallback={null}>
              <ThemedMuseumScene
                layout={layout}
                pack={themeState.pack}
                occupiedSlotIds={occupiedSlotIds}
                qualityTier={qualityTier}
              />
              <ArtworkLayer
                layout={layout}
                artworks={effectiveArtworks}
                themePack={themeState.pack}
                themeFrames={themeState.pack.frames}
                spotlightColor={themeState.pack.lighting.artworkSpot.color}
                qualityTier={qualityTier}
                hideOverheadSpotlights
                mediaResolver={artworks.length > 0 ? mediaResolver : undefined}
                walkStateRef={walkStateRef}
                bridgeRef={artworkBridgeRef}
                onSelectArtwork={() => {}}
                onNearbyVideoChange={() => {}}
              />
            </Suspense>
          </Canvas>

          {/* 250 ms paper-colored veil crossfade during live theme switch */}
          <div
            className={`om-theme-preview-veil ${veilVisible ? "om-theme-preview-veil--visible" : ""}`.trim()}
            aria-hidden="true"
          />

          {/* Top-end close button */}
          <button
            type="button"
            className="om-theme-preview-close"
            data-testid="theme-preview-close"
            aria-label={t(locale, "artwork.close")}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onClose}
          >
            <X size={20} strokeWidth={1.5} aria-hidden="true" />
          </button>

          {/* Fallback notice if a pack failed */}
          {themeState.isFallback && (
            <div className="om-theme-preview-alert">
              <InlineAlert tone="warning">{t(locale, "walk.themeFallbackAlert")}</InlineAlert>
            </div>
          )}

          {/* Live Prev / Next theme arrows */}
          <button
            type="button"
            className="om-theme-preview-arrow om-theme-preview-arrow--prev"
            data-testid="theme-preview-prev"
            aria-label={t(locale, "creator.themePrev")}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => switchByDelta(-1)}
          >
            <ChevronLeft size={22} strokeWidth={1.5} className="om-icon-mirror" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="om-theme-preview-arrow om-theme-preview-arrow--next"
            data-testid="theme-preview-next"
            aria-label={t(locale, "creator.themeNext")}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => switchByDelta(1)}
          >
            <ChevronRight size={22} strokeWidth={1.5} className="om-icon-mirror" aria-hidden="true" />
          </button>

          {/* Bottom-start museum Placard with theme name */}
          <div className="om-theme-preview-placard" data-testid="theme-preview-placard">
            <Placard label={t(locale, catKey)} />
            <p className="om-h3 om-theme-preview-name">{title}</p>
          </div>
        </div>

        {/* Footer actions: Use this theme + Close */}
        <div className="om-theme-preview-footer">
          <Button
            variant="ghost"
            size="md"
            data-testid="theme-preview-close-footer"
            onClick={onClose}
          >
            {t(locale, "artwork.close")}
          </Button>
          <Button
            variant="primary"
            size="lg"
            data-testid="theme-preview-use-btn"
            onClick={() => {
              onUseTheme(previewThemeId);
              onClose();
            }}
          >
            {t(locale, "creator.themeUseThis")}
          </Button>
        </div>
      </div>
    </div>
  );
}
