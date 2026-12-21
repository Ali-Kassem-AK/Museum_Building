import type { ReactNode } from "react";

export interface MatFrameProps {
  children: ReactNode;
  /** Triggers the 180ms 1.01 -> 1.00 mat settle animation (Section 2B.4) */
  settling?: boolean;
  className?: string;
  innerClassName?: string;
}

/**
 * Archival mat frame signature primitive (Section 4.6):
 * 1px line outer border, 12px surface mat padding, 1px line inner border, zero shadow, max 2px radius.
 */
export function MatFrame({ children, settling = false, className, innerClassName }: MatFrameProps) {
  return (
    <div
      className={className ? `om-mat-frame ${className}` : "om-mat-frame"}
      data-settling={settling ? "true" : undefined}
    >
      <div className={innerClassName ? `om-mat-frame-inner ${innerClassName}` : "om-mat-frame-inner"}>
        {children}
      </div>
    </div>
  );
}
