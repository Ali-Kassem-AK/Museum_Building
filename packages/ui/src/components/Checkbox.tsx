import { useId } from "react";
import { Check } from "lucide-react";

export interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  className?: string;
  testId?: string;
}

export function Checkbox({
  checked,
  onChange,
  label,
  disabled = false,
  className,
  testId,
}: CheckboxProps) {
  const id = useId();
  return (
    <label htmlFor={id} className={className ? `om-checkbox-row ${className}` : "om-checkbox-row"}>
      <input
        id={id}
        type="checkbox"
        data-testid={testId}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="om-sr-only"
      />
      <span className="om-checkbox-box" data-checked={checked ? "true" : "false"} aria-hidden="true">
        {checked ? <Check size={14} strokeWidth={2.2} /> : null}
      </span>
      <span className="om-small">{label}</span>
    </label>
  );
}
