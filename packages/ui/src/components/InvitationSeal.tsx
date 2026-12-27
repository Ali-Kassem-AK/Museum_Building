import { useState } from "react";

export interface InvitationSealProps {
  /** Play the 670ms seal entrance once; false renders the static final frame immediately. */
  animate?: boolean;
  className?: string;
  testId?: string;
}

/**
 * Shared 240x160 archival invitation seal (Phase 10, Section 5.2).
 * Pure CSS/SVG: surface fill, 1px line border, 8px inset inner border, two thin fold lines,
 * and a 48px oxblood circle seal with a Fraunces "O" in paper color. Zero texture, zero shadow.
 *
 * Timeline when animated:
 * - 0ms: card fades + rises 8px (240ms)
 * - 200ms: flap closes via scaleY (300ms)
 * - 450ms: seal scales 1.12 -> 1 and fades in (220ms)
 * - Done at 670ms. Tap/click skips immediately to final frame.
 * - aria-hidden="true" (surrounding status/heading announces state).
 * - RTL mirrors layout, never the letter "O".
 */
export function InvitationSeal({
  animate = false,
  className,
  testId = "invitation-seal",
}: InvitationSealProps) {
  const [skipped, setSkipped] = useState(false);
  const shouldAnimate = animate && !skipped;

  return (
    <div
      aria-hidden="true"
      data-testid={testId}
      data-animated={shouldAnimate ? "true" : "false"}
      data-skipped={skipped ? "true" : "false"}
      className={["om-seal", shouldAnimate ? "om-seal--animate" : "om-seal--static", className ?? ""]
        .filter(Boolean)
        .join(" ")}
      onClick={() => {
        if (shouldAnimate) setSkipped(true);
      }}
    >
      <div className="om-seal-inset" />
      <svg
        className="om-seal-flap"
        viewBox="0 0 240 96"
        width="240"
        height="96"
        preserveAspectRatio="none"
        focusable="false"
      >
        <line
          x1="8"
          y1="8"
          x2="120"
          y2="84"
          stroke="var(--om-line)"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
        <line
          x1="232"
          y1="8"
          x2="120"
          y2="84"
          stroke="var(--om-line)"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="om-seal-wax">
        <span dir="ltr" className="om-seal-letter">
          O
        </span>
      </div>
    </div>
  );
}
