export interface ProgressBarProps {
  /** 0 to 100; omit for indeterminate waking progress */
  value?: number;
  label: string;
  thin?: boolean;
  className?: string;
  testId?: string;
}

export function ProgressBar({ value, label, thin = false, className, testId }: ProgressBarProps) {
  const isIndeterminate = typeof value !== "number" || !Number.isFinite(value);
  const clamped = isIndeterminate ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={isIndeterminate ? undefined : Math.round(clamped)}
      data-testid={testId}
      className={[
        "om-progress",
        thin ? "om-progress--thin" : "",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div
        className="om-progress-fill"
        data-indeterminate={isIndeterminate ? "true" : undefined}
        style={isIndeterminate ? undefined : { transform: `scaleX(${clamped / 100})` }}
      />
    </div>
  );
}
