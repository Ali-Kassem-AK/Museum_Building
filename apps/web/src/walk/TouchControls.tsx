import { memo, type MutableRefObject, type PointerEvent, useCallback, useEffect, useRef } from "react";
import { type WalkInputController } from "./walkController.js";

const BASE_SIZE_PX = 120;
const BASE_RADIUS_PX = BASE_SIZE_PX / 2; // 60px visual base radius
const KNOB_SIZE_PX = 48;
const KNOB_MAX_TRAVEL_PX = BASE_RADIUS_PX - KNOB_SIZE_PX / 2; // 36px visual travel to rim
const ACTIVE_RADIUS_PX = 40; // Full speed at visual rim; dragging past 40px pulls the base with thumb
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
    if (dist < 1e-4) return { x: 0, y: 0 };

    // Follow the thumb immediately past ACTIVE_RADIUS_PX (matching the visual rim) so
    // reaching full speed and reversing direction feels light and instant rather than sluggish.
    if (dist > ACTIVE_RADIUS_PX) {
      const pull = dist - ACTIVE_RADIUS_PX;
      const vw = typeof window !== "undefined" ? window.innerWidth : 800;
      const vh = typeof window !== "undefined" ? window.innerHeight : 400;
      const nextCx = Math.max(
        EDGE_MARGIN_PX,
        Math.min(vw - EDGE_MARGIN_PX, centerRef.current.x + (dx / dist) * pull),
      );
      const nextCy = Math.max(
        EDGE_MARGIN_PX,
        Math.min(vh - EDGE_MARGIN_PX, centerRef.current.y + (dy / dist) * pull),
      );
      centerRef.current.x = nextCx;
      centerRef.current.y = nextCy;
      setBaseVisible(true, nextCx, nextCy);
      return {
        x: dx / dist,
        y: -(dy / dist),
      };
    }

    const ratio = dist / ACTIVE_RADIUS_PX;
    return {
      x: (dx / dist) * ratio,
      y: -(dy / dist) * ratio,
    };
  };

  // Window-level fallback listeners so the active joystick finger ALWAYS keeps its job
  // even if it crosses the center line onto the right half of the screen.
  const handleWindowMoveRef = useRef<((ev: globalThis.PointerEvent) => void) | null>(null);
  const handleWindowUpRef = useRef<((ev: globalThis.PointerEvent) => void) | null>(null);
  const lastHandledEventRef = useRef<Event | null>(null);

  const detachWindowTracking = useCallback(() => {
    if (typeof window === "undefined") return;
    if (handleWindowMoveRef.current) {
      window.removeEventListener("pointermove", handleWindowMoveRef.current);
      handleWindowMoveRef.current = null;
    }
    if (handleWindowUpRef.current) {
      window.removeEventListener("pointerup", handleWindowUpRef.current);
      window.removeEventListener("pointercancel", handleWindowUpRef.current);
      handleWindowUpRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => detachWindowTracking();
  }, [detachWindowTracking]);

  const processMove = (pointerId: number, clientX: number, clientY: number, nativeEvent?: Event) => {
    if (nativeEvent && lastHandledEventRef.current === nativeEvent) return true;
    const state = inputRef.current.getJoystickState();
    if (state.pointerId !== pointerId) return false;
    if (nativeEvent) lastHandledEventRef.current = nativeEvent;
    const tap = tapCandidateRef.current;
    if (tap && tap.pointerId === pointerId) {
      const dist = Math.hypot(clientX - tap.startX, clientY - tap.startY);
      if (dist > tap.movedPx) tap.movedPx = dist;
    }
    const vec = computeNormalized(clientX, clientY);
    if (inputRef.current.moveJoystick(pointerId, vec.x, vec.y)) {
      updateKnobVisual(vec.x, vec.y, true);
    }
    return true;
  };

  const processRelease = (
    pointerId: number,
    eventType: string,
    clientX: number,
    clientY: number,
    nativeEvent?: Event,
  ) => {
    if (nativeEvent && lastHandledEventRef.current === nativeEvent) return;
    if (nativeEvent) lastHandledEventRef.current = nativeEvent;
    const tap = tapCandidateRef.current;
    const isDeliberateTap =
      eventType === "pointerup" &&
      tap !== null &&
      tap.pointerId === pointerId &&
      tap.movedPx < 8 &&
      performance.now() - tap.startTime < 350;
    if (tap && tap.pointerId === pointerId) {
      tapCandidateRef.current = null;
    }

    if (inputRef.current.endJoystick(pointerId)) {
      detachWindowTracking();
      updateKnobVisual(0, 0, false);
      setBaseVisible(false);
    }

    if (isDeliberateTap && onTapArtwork) {
      onTapArtwork(clientX, clientY);
    }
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

      if (typeof window !== "undefined") {
        detachWindowTracking();
        const activeId = e.pointerId;
        const onWinMove = (ev: globalThis.PointerEvent) => {
          if (ev.pointerId !== activeId) return;
          processMove(ev.pointerId, ev.clientX, ev.clientY, ev);
        };
        const onWinUp = (ev: globalThis.PointerEvent) => {
          if (ev.pointerId !== activeId) return;
          processRelease(ev.pointerId, ev.type, ev.clientX, ev.clientY, ev);
        };
        handleWindowMoveRef.current = onWinMove;
        handleWindowUpRef.current = onWinUp;
        window.addEventListener("pointermove", onWinMove);
        window.addEventListener("pointerup", onWinUp);
        window.addEventListener("pointercancel", onWinUp);
      }
    }
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!processMove(e.pointerId, e.clientX, e.clientY, e.nativeEvent)) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const release = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    processRelease(e.pointerId, e.type, e.clientX, e.clientY, e.nativeEvent);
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
      <div ref={baseRef} data-joystick-base="true" className="om-joystick-base">
        <div ref={knobRef} data-joystick-knob="true" className="om-joystick-thumb" />
      </div>
    </div>
  );
});
