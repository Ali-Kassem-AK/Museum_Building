import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Tooltip } from "./Tooltip.js";

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Required accessible name for icon-only button */
  label: string;
  /** Tooltip text shown after 400ms on hover, focus, or long-press (defaults to `label`) */
  tooltip?: string;
  /** Optional visible text label revealed at desktop `lg` (>= 1024px) */
  visibleLabelOnDesktop?: boolean;
  bordered?: boolean;
  /** Set true for directional icons (arrows, chevrons, undo, redo) so RTL mirrors them */
  mirrorInRtl?: boolean;
  icon: ReactNode;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    label,
    tooltip,
    visibleLabelOnDesktop = false,
    bordered = false,
    mirrorInRtl = false,
    icon,
    type = "button",
    className,
    ...rest
  },
  ref,
) {
  const classes = [
    "om-icon-btn",
    bordered ? "om-icon-btn--bordered" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const btn = (
    <button ref={ref} type={type} className={classes} aria-label={label} {...rest}>
      <span className={mirrorInRtl ? "om-icon-mirror" : undefined} aria-hidden="true">
        {icon}
      </span>
      {visibleLabelOnDesktop ? <span className="om-icon-btn-label">{label}</span> : null}
    </button>
  );

  return (
    <Tooltip content={tooltip ?? label} delayMs={400}>
      {btn}
    </Tooltip>
  );
});
