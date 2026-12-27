export interface StatusLineProps {
  message: string | null | undefined;
  className?: string;
  testId?: string;
}

/**
 * Quiet muted status line with polite live-region announcement (Phase 10, Section 3.4).
 * Single caption line in ink-2; never steals focus or interrupts speech.
 */
export function StatusLine({ message, className, testId }: StatusLineProps) {
  return (
    <p
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid={testId}
      className={["om-caption om-status-line", message ? "om-status-line--visible" : "", className ?? ""]
        .filter(Boolean)
        .join(" ")}
    >
      {message ?? ""}
    </p>
  );
}
