import type { ReactNode } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";

export type InlineAlertTone = "info" | "success" | "warning" | "danger";

export interface InlineAlertProps {
  tone?: InlineAlertTone;
  children: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  actionTestId?: string;
  className?: string;
  testId?: string;
}

export function InlineAlert({
  tone = "info",
  children,
  actionLabel,
  onAction,
  actionTestId,
  className,
  testId,
}: InlineAlertProps) {
  const Icon =
    tone === "success"
      ? CheckCircle2
      : tone === "warning"
        ? AlertTriangle
        : tone === "danger"
          ? AlertCircle
          : Info;

  return (
    <div
      role={tone === "danger" || tone === "warning" ? "alert" : "status"}
      data-testid={testId}
      className={[
        "om-alert",
        `om-alert--${tone}`,
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <Icon className="om-alert-icon" size={20} strokeWidth={1.5} aria-hidden="true" />
      <div className="om-alert-body">{children}</div>
      {actionLabel && onAction ? (
        <button
          type="button"
          data-testid={actionTestId}
          className="om-alert-action"
          onClick={onAction}
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}
