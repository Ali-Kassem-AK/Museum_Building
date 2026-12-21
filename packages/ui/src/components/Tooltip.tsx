import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export interface TooltipProps {
  content: string;
  delayMs?: number;
  children: ReactNode;
}

/**
 * Accessible tooltip supporting hover (fine pointer), keyboard focus, and touch long-press.
 * Never holds information unavailable elsewhere (Section 2A.3 & Section 5).
 */
export function Tooltip({ content, delayMs = 400, children }: TooltipProps) {
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<number | null>(null);
  const longPressRef = useRef<number | null>(null);
  const tooltipId = useId();

  const clearTimers = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (longPressRef.current !== null) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
  };

  useEffect(() => clearTimers, []);

  const showDelayed = () => {
    clearTimers();
    timerRef.current = window.setTimeout(() => setVisible(true), delayMs);
  };

  const hide = () => {
    clearTimers();
    setVisible(false);
  };

  const handleTouchStart = () => {
    clearTimers();
    longPressRef.current = window.setTimeout(() => setVisible(true), 450);
  };

  return (
    <span
      className="om-tooltip-wrap"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") showDelayed();
      }}
      onPointerLeave={hide}
      onFocus={() => setVisible(true)}
      onBlur={hide}
      onTouchStart={handleTouchStart}
      onTouchEnd={hide}
      onTouchCancel={hide}
      aria-describedby={visible ? tooltipId : undefined}
    >
      {children}
      {visible && content ? (
        <span id={tooltipId} role="tooltip" className="om-tooltip">
          {content}
        </span>
      ) : null}
    </span>
  );
}
