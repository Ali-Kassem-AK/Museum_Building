import { useId } from "react";

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Visible text label is mandatory (Section 5) */
  label: string;
  hint?: string;
  disabled?: boolean;
  block?: boolean;
  className?: string;
  testId?: string;
}

export function Switch({
  checked,
  onChange,
  label,
  hint,
  disabled = false,
  block = true,
  className,
  testId,
}: SwitchProps) {
  const id = useId();
  const labelId = `${id}-label`;
  const hintId = hint ? `${id}-hint` : undefined;

  return (
    <div
      className={[
        "om-switch-row",
        block ? "om-switch-row--block" : "",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
    >
      <div className="om-field om-switch-copy">
        <span id={labelId} className="om-field-label">
          {label}
        </span>
        {hint ? (
          <span id={hintId} className="om-field-hint">
            {hint}
          </span>
        ) : null}
      </div>
      <button
        type="button"
        role="switch"
        data-testid={testId}
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={hintId}
        disabled={disabled}
        className="om-switch-track"
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) onChange(!checked);
        }}
      >
        <span className="om-switch-thumb" aria-hidden="true" />
      </button>
    </div>
  );
}
