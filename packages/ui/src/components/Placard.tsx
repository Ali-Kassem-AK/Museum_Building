import type { ReactNode } from "react";

export interface PlacardProps {
  /** Small uppercase placard label in EN / caption-weight in AR (e.g. "STEP 03 · LOOK", "ROOM 03") */
  label: string;
  /** Optional title rendered beneath the 24px hairline rule */
  title?: ReactNode;
  /** Optional secondary line in ink-2 */
  subtitle?: ReactNode;
  className?: string;
}

/**
 * Museum wall-label signature primitive (Section 4.6):
 * label line -> 24px 1px hairline rule -> optional title & subtitle.
 */
export function Placard({ label, title, subtitle, className }: PlacardProps) {
  return (
    <div className={className ? `om-placard ${className}` : "om-placard"}>
      <span className="om-label">{label}</span>
      <span className="om-placard-rule" aria-hidden="true" />
      {title ? <div className="om-placard-title">{title}</div> : null}
      {subtitle ? <div className="om-small om-placard-subtitle">{subtitle}</div> : null}
    </div>
  );
}
