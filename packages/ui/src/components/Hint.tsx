import type { ReactNode } from "react";
import { Placard } from "./Placard.js";

export interface HintProps {
  /** "inline" for Creator step flow; "hud" for in-museum dark caption bar. */
  variant?: "inline" | "hud";
  /** Accessible label for the region (never takes focus automatically). */
  regionLabel: string;
  /** Placard label for inline variant (e.g. "GUIDE · 03" / "دليل · 03"). */
  placardLabel?: string;
  /** Single calm sentence of guidance. */
  text: string;
  /** Dismiss button label ("Got it" / "فهمت"). */
  dismissLabel: string;
  onDismiss: () => void;
  /** Optional "Hide all guides" action shown ONLY on the first inline hint. */
  hideAllLabel?: string;
  onHideAll?: () => void;
  /** Framed 96x72 real image on the end side (inline variant). */
  imageSrc?: string;
  imageAlt?: string;
  /** 20px Lucide icon for the HUD variant. */
  icon?: ReactNode;
  className?: string;
  testId?: string;
}

/**
 * Quiet gallery contextual Hint component (Phase 10, Sections 2.2 & 2.4).
 * - Inline variant sits inside page flow under the step heading (never floats over controls).
 * - HUD variant sits in a dark bottom-center caption bar clear of joystick & buttons.
 * - Never steals focus; uses polite landmark semantics (`role="region"`).
 */
export function Hint({
  variant = "inline",
  regionLabel,
  placardLabel,
  text,
  dismissLabel,
  onDismiss,
  hideAllLabel,
  onHideAll,
  imageSrc,
  imageAlt = "",
  icon,
  className,
  testId,
}: HintProps) {
  if (variant === "hud") {
    return (
      <section
        role="region"
        aria-label={regionLabel}
        data-testid={testId}
        className={["om-hud-hint om-hud-surface", className ?? ""].filter(Boolean).join(" ")}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {icon ? (
          <span className="om-hud-hint-icon" aria-hidden="true">
            {icon}
          </span>
        ) : null}
        <p className="om-small om-hud-hint-text">{text}</p>
        <button
          type="button"
          className="om-hud-hint-btn"
          data-testid={testId ? `${testId}-dismiss` : "hud-hint-dismiss"}
          onClick={onDismiss}
        >
          {dismissLabel}
        </button>
      </section>
    );
  }

  return (
    <section
      role="region"
      aria-label={regionLabel}
      data-testid={testId}
      className={["om-hint", className ?? ""].filter(Boolean).join(" ")}
    >
      <div className="om-hint-main">
        <div className="om-hint-copy">
          {placardLabel ? <Placard label={placardLabel} /> : null}
          <p className="om-small om-hint-body">{text}</p>
          <div className="om-hint-actions">
            <button
              type="button"
              className="om-hint-action om-hint-action--primary"
              data-testid={testId ? `${testId}-dismiss` : "hint-dismiss-btn"}
              onClick={onDismiss}
            >
              {dismissLabel}
            </button>
            {hideAllLabel && onHideAll ? (
              <button
                type="button"
                className="om-hint-action"
                data-testid="hint-hide-all-btn"
                onClick={onHideAll}
              >
                {hideAllLabel}
              </button>
            ) : null}
          </div>
        </div>
        {imageSrc ? (
          <div className="om-hint-media-frame">
            <img
              src={imageSrc}
              alt={imageAlt}
              width={96}
              height={72}
              loading="lazy"
              decoding="async"
              className="om-hint-media"
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}
