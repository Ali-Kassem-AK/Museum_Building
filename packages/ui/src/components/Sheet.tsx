import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useFocusTrap } from "../hooks/useFocusTrap.js";
import { IconButton } from "./IconButton.js";

export type SheetDetent = "peek" | "half" | "full";

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Optional mobile detent control (e.g. Step 5 Arrange Inspector: peek 96px / half / full) */
  detent?: SheetDetent;
  onDetentChange?: (detent: SheetDetent) => void;
  /** Optional leading element in header (e.g. back arrow for nested sheet view — never modal-on-modal) */
  headerLeading?: ReactNode;
  closeTestId?: string;
  testId?: string;
}

/**
 * Responsive Sheet (Section 5 & 2A.4):
 * - Desktop (>= 768px): 420px side panel from inline-end (mirrored in RTL), shadow-overlay
 * - Mobile (< 768px): bottom sheet max-height 85dvh, drag handle, swipe-down with 8px slop
 *   only when scrolled to top, 20px OS back-swipe edge clearance, history entry so Android back
 *   button / iOS back-swipe closes the sheet instead of leaving the page.
 */
export function Sheet({
  open,
  onClose,
  title,
  closeLabel = "Close",
  children,
  footer,
  detent,
  onDetentChange,
  headerLeading,
  closeTestId,
  testId,
}: SheetProps) {
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [dragY, setDragY] = useState(0);
  const dragStateRef = useRef<{
    active: boolean;
    startY: number;
    engaged: boolean;
  }>({ active: false, startY: 0, engaged: false });
  const historyPushedRef = useRef(false);
  const closedByPopStateRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useFocusTrap({
    open,
    containerRef: sheetRef,
    initialFocusRef: sheetRef,
    onClose,
    lockScroll: true,
  });

  // Mobile back-button history integration (Section 2A.4, R-045)
  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const isMobileViewport = window.innerWidth < 768;
    if (!isMobileViewport) return;

    closedByPopStateRef.current = false;
    try {
      window.history.pushState({ omSheetOpen: titleId }, "");
      historyPushedRef.current = true;
    } catch {
      historyPushedRef.current = false;
    }

    const onPopState = (e: PopStateEvent) => {
      if (historyPushedRef.current) {
        historyPushedRef.current = false;
        closedByPopStateRef.current = true;
        e.stopImmediatePropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener("popstate", onPopState, true);

    return () => {
      window.removeEventListener("popstate", onPopState, true);
      if (historyPushedRef.current && !closedByPopStateRef.current) {
        historyPushedRef.current = false;
        try {
          if (
            window.history.state &&
            typeof window.history.state === "object" &&
            (window.history.state as Record<string, unknown>).omSheetOpen === titleId
          ) {
            const swallowOnce = (ev: PopStateEvent) => {
              ev.stopImmediatePropagation();
            };
            window.addEventListener("popstate", swallowOnce, { capture: true, once: true });
            window.history.back();
            window.setTimeout(() => {
              window.removeEventListener("popstate", swallowOnce, true);
            }, 300);
          }
        } catch {
          // Ignore restricted history environments
        }
      }
    };
  }, [open, titleId]);

  if (!open) return null;

  const beginSwipe = (e: PointerEvent<HTMLDivElement>, fromHandle: boolean) => {
    if (typeof window !== "undefined" && window.innerWidth >= 768) return;
    // Keep 20px inset on screen edges for OS back-swipe gesture (Section 2A.4)
    if (typeof window !== "undefined" && (e.clientX < 20 || e.clientX > window.innerWidth - 20)) {
      return;
    }
    if (!fromHandle && bodyRef.current && bodyRef.current.scrollTop > 0) return;
    dragStateRef.current = { active: true, startY: e.clientY, engaged: false };
  };

  const moveSwipe = (e: PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.active) return;
    const dy = e.clientY - st.startY;
    if (!st.engaged) {
      // Require 8px slop before engaging drag (Section 2A.4)
      if (Math.abs(dy) < 8) return;
      if (dy < 0 && !onDetentChange) {
        st.active = false;
        return;
      }
      st.engaged = true;
    }
    if (dy > 0) {
      setDragY(dy);
    }
  };

  const endSwipe = (e: PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.active) return;
    const dy = e.clientY - st.startY;
    dragStateRef.current = { active: false, startY: 0, engaged: false };
    setDragY(0);

    if (!st.engaged) return;

    if (onDetentChange && detent) {
      if (dy < -40) {
        onDetentChange(detent === "peek" ? "half" : "full");
        return;
      }
      if (dy > 48) {
        if (detent === "full") {
          onDetentChange("half");
          return;
        }
        if (detent === "half") {
          onDetentChange("peek");
          return;
        }
      }
    }

    if (dy > 80) {
      onClose();
    }
  };

  const content = (
    <div
      className="om-scrim om-sheet-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid={testId}
        data-detent={detent}
        className="om-sheet"
        style={dragY > 0 ? { transform: `translateY(${dragY}px)` } : undefined}
        onPointerMove={moveSwipe}
        onPointerUp={endSwipe}
        onPointerCancel={endSwipe}
      >
        <div
          className="om-sheet-handle-bar"
          onPointerDown={(e) => beginSwipe(e, true)}
          onClick={() => {
            if (onDetentChange && detent) {
              onDetentChange(detent === "peek" ? "half" : detent === "half" ? "full" : "half");
            }
          }}
        >
          <span className="om-sheet-handle" aria-hidden="true" />
        </div>
        <div className="om-sheet-header">
          <div className="om-sheet-title-group">
            {headerLeading}
            <h2 id={titleId} className="om-h2">
              {title}
            </h2>
          </div>
          <IconButton
            label={closeLabel}
            icon={<X size={20} strokeWidth={1.5} />}
            data-testid={closeTestId}
            onClick={onClose}
          />
        </div>
        <div
          ref={bodyRef}
          className="om-sheet-body"
          onPointerDown={(e) => beginSwipe(e, false)}
        >
          {children}
        </div>
        {footer ? <div className="om-sheet-footer">{footer}</div> : null}
      </div>
    </div>
  );

  if (typeof document === "undefined") return content;
  return createPortal(content, document.body);
}
