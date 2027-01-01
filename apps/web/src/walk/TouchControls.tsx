import { memo, type MutableRefObject, type PointerEvent, useCallback, useEffect, useRef } from "react";
import { type WalkInputController } from "./walkController.js";

const BASE_SIZE_PX = 120;
const BASE_RADIUS_PX = BASE_SIZE_PX / 2; // 60px
const KNOB_SIZE_PX = 48;
const KNOB_MAX_TRAVEL_PX = BASE_RADIUS_PX - KNOB_SIZE_PX / 2; // 36px
const EDGE_MARGIN_PX = BASE_RADIUS_PX + 8;

/**
 * Floating mobile virtual joystick (Section 3):
 * - 120px base, 48px knob, 8% dead zone (enforced in WalkInputController), smooth acceleration over 100ms.
 * - Captures touch/pen on the left half of the viewport and appears centered where the left thumb lands.
 * - Updates base & knob DOM transforms strictly via refs (zero React re-renders during drag).
 * - Leaves the right half of the viewport free for simultaneous drag-to-look via independent pointerId.
 * - Brief stationary taps (< 8px travel, < 350ms) forward to `onTapArtwork` so paintings on the left side remain tappable.
 */
export const TouchJoystick = memo(function TouchJoystick({
  inputRef,
  onUserGesture,
  onTapArtwork,
  ariaLabel,
  className = "",
}: {
  inputRef: MutableRefObject<WalkInputController>;
  onUserGesture: () => void;
  onTapArtwork?: (clientX: number, clientY: number) => void;
  ariaLabel: string;
  className?: string;
}) {
  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const centerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const tapCandidateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startTime: number;
    movedPx: number;
  } | null>(null);

  const setBaseVisible = useCallback((visible: boolean, centerX = 0, centerY = 0) => {
    const base = baseRef.current;
    if (!base) return;
    if (visible) {
      const left = centerX - BASE_RADIUS_PX;
      const top = centerY - BASE_RADIUS_PX;
      base.style.willChange = "transform, opacity";
      base.style.transform = `translate3d(${left}px, ${top}px, 0)`;
      base.style.opacity = "1";
    } else {
      base.style.opacity = "0";
      base.style.willChange = "auto";
    }
  }, []);

  const updateKnobVisual = useCallback((normX: number, normY: number, active: boolean) => {
    const knob = knobRef.current;
    if (!knob) return;
    const tx = normX * KNOB_MAX_TRAVEL_PX;
    const ty = -normY * KNOB_MAX_TRAVEL_PX;
    knob.style.willChange = active ? "transform" : "auto";
    knob.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
  }, []);

  useEffect(() => {
    return inputRef.current.onClear(() => {
      tapCandidateRef.current = null;
      updateKnobVisual(0, 0, false);
      setBaseVisible(false);
    });
  }, [inputRef, updateKnobVisual, setBaseVisible]);

  const computeNormalized = (clientX: number, clientY: number) => {
    const dx = clientX - centerRef.current.x;
    const dy = clientY - centerRef.current.y;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(BASE_RADIUS_PX, dist);
    if (dist < 1e-4) return { x: 0, y: 0 };
    const ratio = clampedDist / BASE_RADIUS_PX;
    return {
      x: (dx / dist) * ratio,
      y: -(dy / dist) * ratio,
    };
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    onUserGesture();

    const vw = typeof window !== "undefined" ? window.innerWidth : 800;
    const vh = typeof window !== "undefined" ? window.innerHeight : 400;
    const cx = Math.max(EDGE_MARGIN_PX, Math.min(vw - EDGE_MARGIN_PX, e.clientX));
    const cy = Math.max(EDGE_MARGIN_PX, Math.min(vh - EDGE_MARGIN_PX, e.clientY));
    centerRef.current = { x: cx, y: cy };

    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic pointer capture error
    }

    if (inputRef.current.startJoystick(e.pointerId, 0, 0)) {
      tapCandidateRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startTime: performance.now(),
        movedPx: 0,
      };
      setBaseVisible(true, cx, cy);
      updateKnobVisual(0, 0, true);
    }
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const state = inputRef.current.getJoystickState();
    if (state.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const tap = tapCandidateRef.current;
    if (tap && tap.pointerId === e.pointerId) {
      const dist = Math.hypot(e.clientX - tap.startX, e.clientY - tap.startY);
      if (dist > tap.movedPx) tap.movedPx = dist;
    }
    const vec = computeNormalized(e.clientX, e.clientY);
    if (inputRef.current.moveJoystick(e.pointerId, vec.x, vec.y)) {
      updateKnobVisual(vec.x, vec.y, true);
    }
  };

  const release = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const tap = tapCandidateRef.current;
    const isDeliberateTap =
      e.type === "pointerup" &&
      tap !== null &&
      tap.pointerId === e.pointerId &&
      tap.movedPx < 8 &&
      performance.now() - tap.startTime < 350;
    if (tap && tap.pointerId === e.pointerId) {
      tapCandidateRef.current = null;
    }

    if (inputRef.current.endJoystick(e.pointerId)) {
      updateKnobVisual(0, 0, false);
      setBaseVisible(false);
    }
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore already-released pointer
    }

    if (isDeliberateTap && onTapArtwork) {
      onTapArtwork(e.clientX, e.clientY);
    }
  };

  return (
    <div
      role="application"
      aria-label={ariaLabel}
      data-walk-hud="joystick"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
      className={`om-joystick-zone ${className}`.trim()}
    >
      <div ref={baseRef} data-joystick-base="true" className="om-joystick-base">
        <div ref={knobRef} data-joystick-knob="true" className="om-joystick-thumb" />
      </div>
    </div>
  );
});
