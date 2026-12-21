import { useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "../hooks/useFocusTrap.js";
import { Button } from "./Button.js";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm?: () => void;
  /** Destructive dialogs focus Cancel by default and style confirm as danger (Section 5, R-119) */
  destructive?: boolean;
  confirmLoading?: boolean;
  confirmTestId?: string;
  cancelTestId?: string;
  testId?: string;
}

export function Dialog({
  open,
  onClose,
  title,
  children,
  confirmLabel,
  cancelLabel = "Cancel",
  onConfirm,
  destructive = false,
  confirmLoading = false,
  confirmTestId,
  cancelTestId,
  testId,
}: DialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useFocusTrap({
    open,
    containerRef: dialogRef,
    initialFocusRef: destructive ? cancelBtnRef : undefined,
    onClose,
    lockScroll: true,
  });

  if (!open) return null;

  const content = (
    <div
      className="om-scrim om-dialog-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid={testId}
        className="om-dialog"
      >
        <h2 id={titleId} className="om-h2">
          {title}
        </h2>
        <div className="om-body">{children}</div>
        <div className="om-dialog-actions">
          <Button
            ref={cancelBtnRef}
            variant="secondary"
            data-testid={cancelTestId}
            onClick={onClose}
          >
            {cancelLabel}
          </Button>
          {confirmLabel && onConfirm ? (
            <Button
              variant={destructive ? "danger" : "primary"}
              loading={confirmLoading}
              data-testid={confirmTestId}
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );

  if (typeof document === "undefined") return content;
  return createPortal(content, document.body);
}
