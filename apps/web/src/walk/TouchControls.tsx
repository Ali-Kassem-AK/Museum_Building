import { memo, type MutableRefObject, type PointerEvent, useCallback, useEffect, useRef } from "react";
import { type WalkInputController } from "./walkController.js";

const BASE_RADIUS_PX = 48;
const KNOB_MAX_TRAVEL_PX = 28;

/**
 * Pointer-captured mobile virtual joystick (Section 8.2, R-163, R-064).
 * - 96px outer ring, 40px thumb, rgba(247,244,238,0.18) fill, 1px hud-line border.
 * - Updates thumb DOM transform via ref for zero React re-renders per touchmove.
 * - Sets `will-change: transform` ONLY while dragging and clears it on release.
 */
export const TouchJoystick = memo(function TouchJoystick({
  inputRef,
  onUserGesture,
  ariaLabel,
  className = "",
}: {
  inputRef: MutableRefObject<WalkInputController>;
  onUserGesture: () => void;
  ariaLabel: string;
  className?: string;
}) {
  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const centerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const updateKnobVisual = useCallback((normX: number, normY: number, active: boolean) => {
    const knob = knobRef.current;
    if (!knob) return;
    const tx = normX * KNOB_MAX_TRAVEL_PX;
    const ty = -normY * KNOB_MAX_TRAVEL_PX;
    knob.style.willChange = active ? "transform" : "auto";
    knob.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
    knob.style.opacity = active ? "1" : "0.86";
  }, []);

  useEffect(() => {
    return inputRef.current.onClear(() => {
      updateKnobVisual(0, 0, false);
    });
  }, [inputRef, updateKnobVisual]);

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

    const base = baseRef.current;
    if (base) {
      const rect = base.getBoundingClientRect();
      centerRef.current = {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
    } else {
      centerRef.current = { x: e.clientX, y: e.clientY };
    }

    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic pointer capture error
    }

    const vec = computeNormalized(e.clientX, e.clientY);
    if (inputRef.current.startJoystick(e.pointerId, vec.x, vec.y)) {
      updateKnobVisual(vec.x, vec.y, true);
    }
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const state = inputRef.current.getJoystickState();
    if (state.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const vec = computeNormalized(e.clientX, e.clientY);
    if (inputRef.current.moveJoystick(e.pointerId, vec.x, vec.y)) {
      updateKnobVisual(vec.x, vec.y, true);
    }
  };

  const release = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (inputRef.current.endJoystick(e.pointerId)) {
      updateKnobVisual(0, 0, false);
    }
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore already-released pointer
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
      <div ref={baseRef} className="om-joystick-base">
        <div ref={knobRef} data-joystick-knob="true" className="om-joystick-thumb" />
      </div>
    </div>
  );
});
