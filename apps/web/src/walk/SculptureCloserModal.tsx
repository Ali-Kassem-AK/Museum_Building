import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import type { Locale, ThemeModelAsset } from "@our-museum/shared";
import { Placard, t } from "@our-museum/ui";

export interface InspectOrbitState {
  active: boolean;
  target: [number, number, number];
  yaw: number;
  pitch: number;
  distance: number;
  minDist: number;
  maxDist: number;
}

export const INSPECT_PITCH_MIN = -0.3;
export const INSPECT_PITCH_MAX = 0.95;

export function clampInspectOrbit(
  state: InspectOrbitState,
  deltaYaw: number,
  deltaPitch: number,
  deltaDistance = 0,
): InspectOrbitState {
  const nextPitch = Math.max(
    INSPECT_PITCH_MIN,
    Math.min(INSPECT_PITCH_MAX, state.pitch + deltaPitch),
  );
  const nextDist = Math.max(
    state.minDist,
    Math.min(state.maxDist, state.distance + deltaDistance),
  );
  return {
    ...state,
    yaw: state.yaw + deltaYaw,
    pitch: nextPitch,
    distance: nextDist,
  };
}

export function computeInspectCameraPosition(
  orbit: InspectOrbitState,
): [number, number, number] {
  const cosP = Math.cos(orbit.pitch);
  const sinP = Math.sin(orbit.pitch);
  const x = orbit.target[0] + Math.sin(orbit.yaw) * cosP * orbit.distance;
  const y = Math.max(0.35, orbit.target[1] + sinP * orbit.distance);
  const z = orbit.target[2] + Math.cos(orbit.yaw) * cosP * orbit.distance;
  return [x, y, z];
}

export interface SculptureCloserModalProps {
  model: ThemeModelAsset | null;
  locale: Locale;
  orbitRef?: React.MutableRefObject<InspectOrbitState>;
  onClose: () => void;
}

/**
 * Phase 9 Part B9 — Close-Up Sculpture / Feature Inspection Placard.
 *
 * Reuses the SINGLE live walk WebGL context (zero second <Canvas>) with drag-orbit,
 * two-finger pinch zoom, wheel zoom, stationary-tap dismiss, and EN+AR "inspired by" placard.
 */
export function SculptureCloserModal({
  model,
  locale,
  orbitRef,
  onClose,
}: SculptureCloserModalProps) {
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragMovedRef = useRef(0);
  const prevPinchDistRef = useRef<number | null>(null);

  useEffect(() => {
    if (!model) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [model, onClose]);

  if (!model || !model.inspectable) return null;

  const title =
    locale === "ar"
      ? model.inspectable.name.ar ?? model.inspectable.name.en ?? model.id
      : model.inspectable.name.en ?? model.inspectable.name.ar ?? model.id;
  const note =
    locale === "ar"
      ? model.inspectable.note.ar ?? model.inspectable.note.en ?? ""
      : model.inspectable.note.en ?? model.inspectable.note.ar ?? "";

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 1) {
      dragMovedRef.current = 0;
      prevPinchDistRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      prevPinchDistRef.current = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const prev = pointersRef.current.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    dragMovedRef.current += Math.hypot(dx, dy);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (!orbitRef?.current.active) return;

    if (pointersRef.current.size === 1) {
      orbitRef.current = clampInspectOrbit(
        orbitRef.current,
        -dx * 0.0085,
        dy * 0.0065,
        0,
      );
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      if (prevPinchDistRef.current !== null && dist > 1) {
        const delta = (prevPinchDistRef.current - dist) * 0.01;
        orbitRef.current = clampInspectOrbit(orbitRef.current, 0, 0, delta);
      }
      prevPinchDistRef.current = dist;
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const wasSingle = pointersRef.current.size === 1;
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      prevPinchDistRef.current = null;
    }
    if (wasSingle && dragMovedRef.current < 6) {
      onClose();
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!orbitRef?.current.active) return;
    orbitRef.current = clampInspectOrbit(orbitRef.current, 0, 0, e.deltaY * 0.0025);
  };

  return (
    <>
      <div
        className="om-sculpture-closer-backdrop"
        data-testid="sculpture-closer-backdrop"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
      />
      <div
        className="om-sculpture-closer"
        role="dialog"
        aria-label={title}
        data-testid="sculpture-closer-modal"
      >
        <div className="om-sculpture-closer-card">
          <div className="om-sculpture-closer-head">
            <Placard label={t(locale, "walk.featurePlacard")} />
            <button
              type="button"
              className="om-hud-btn om-hud-btn--icon"
              aria-label={t(locale, "walk.featureClose")}
              data-testid="sculpture-closer-close"
              onClick={onClose}
            >
              <X size={18} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </div>
          <h3 className="om-sculpture-closer-title">{title}</h3>
          {note && <p className="om-sculpture-closer-note">{note}</p>}
          <p className="om-sculpture-closer-hint">{t(locale, "walk.featureHint")}</p>
        </div>
      </div>
    </>
  );
}
