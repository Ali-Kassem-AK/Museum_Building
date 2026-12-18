import { type MutableRefObject, type PointerEvent, useCallback, useEffect, useRef } from "react";
import { type WalkInputController } from "./walkController.js";

const BASE_RADIUS_PX = 52;
const KNOB_MAX_TRAVEL_PX = 36;

/**
 * Pointer-captured mobile virtual joystick (isolated by pointerId so simultaneous
 * right-side drag-to-look never interferes). Updates knob DOM transform via ref
 * for zero React re-renders per touchmove.
 */
export function TouchJoystick({
  inputRef,
  onUserGesture,
  ariaLabel,
}: {
  inputRef: MutableRefObject<WalkInputController>;
  onUserGesture: () => void;
  ariaLabel: string;
}) {
  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const centerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const updateKnobVisual = useCallback((normX: number, normY: number, active: boolean) => {
    const knob = knobRef.current;
    if (knob) {
      const tx = normX * KNOB_MAX_TRAVEL_PX;
      const ty = -normY * KNOB_MAX_TRAVEL_PX; // screen Y down = negative forward
      knob.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
      knob.style.opacity = active ? "1" : "0.88";
    }
  }, []);

  // Reset joystick visual knob & ring to neutral whenever inputs are cleared (blur, visibility, pagehide, bfcache pageshow)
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
      y: -(dy / dist) * ratio, // pushing finger UP = +forward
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
      // Fallback if synthetic pointer event cannot be captured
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
      dir="ltr"
      role="application"
      aria-label={ariaLabel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
      className="absolute z-20 p-2.5 touch-none select-none cursor-grab active:cursor-grabbing"
      style={{
        bottom: "max(10px, env(safe-area-inset-bottom))",
        left: "max(12px, env(safe-area-inset-left))",
      }}
    >
      <div
        ref={baseRef}
        className="relative w-[104px] h-[104px] rounded-full flex items-center justify-center backdrop-blur-md"
        style={{
          background: "rgba(255, 250, 248, 0.72)",
          boxShadow: "var(--om-shadow-soft)",
        }}
      >
        <div
          className="absolute inset-0 rounded-full border-2 pointer-events-none"
          style={{ borderColor: "var(--om-border-soft)" }}
        />
        {/* Subtle directional dots */}
        <span className="absolute top-1.5 text-[9px] opacity-40 pointer-events-none">▲</span>
        <span className="absolute bottom-1.5 text-[9px] opacity-40 pointer-events-none">▼</span>
        <span className="absolute left-2 text-[9px] opacity-40 pointer-events-none">◀</span>
        <span className="absolute right-2 text-[9px] opacity-40 pointer-events-none">▶</span>

        <div
          ref={knobRef}
          data-joystick-knob="true"
          className="w-[46px] h-[46px] rounded-full pointer-events-none"
          style={{
            background: "var(--om-primary-deep)",
            boxShadow: "var(--om-shadow-card)",
            opacity: 0.9,
            willChange: "transform",
          }}
        />
      </div>
    </div>
  );
}
