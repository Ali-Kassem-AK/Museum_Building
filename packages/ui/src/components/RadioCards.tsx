import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { Check } from "lucide-react";

export interface RadioCardOption<T extends string> {
  value: T;
  label: string;
  content: ReactNode;
  disabled?: boolean;
  testId?: string;
}

export interface RadioCardsProps<T extends string> {
  ariaLabel: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly RadioCardOption<T>[];
  className?: string;
  cardClassName?: string;
}

/**
 * Selectable card radio group with roving tabindex and arrow-key navigation (Section 5).
 */
export function RadioCards<T extends string>({
  ariaLabel,
  value,
  onChange,
  options,
  className,
  cardClassName,
}: RadioCardsProps<T>) {
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const isRtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
    const forwardKeys = isRtl ? ["ArrowLeft", "ArrowDown"] : ["ArrowRight", "ArrowDown"];
    const backKeys = isRtl ? ["ArrowRight", "ArrowUp"] : ["ArrowLeft", "ArrowUp"];

    let delta = 0;
    if (forwardKeys.includes(e.key)) delta = 1;
    else if (backKeys.includes(e.key)) delta = -1;
    else if (e.key === "Home") {
      e.preventDefault();
      const firstIdx = options.findIndex((o) => !o.disabled);
      if (firstIdx >= 0) {
        onChange(options[firstIdx]!.value);
        btnRefs.current[firstIdx]?.focus();
      }
      return;
    } else if (e.key === "End") {
      e.preventDefault();
      for (let i = options.length - 1; i >= 0; i -= 1) {
        if (!options[i]!.disabled) {
          onChange(options[i]!.value);
          btnRefs.current[i]?.focus();
          break;
        }
      }
      return;
    } else {
      return;
    }

    e.preventDefault();
    const len = options.length;
    for (let step = 1; step <= len; step += 1) {
      const nextIdx = (idx + delta * step + len) % len;
      const opt = options[nextIdx];
      if (opt && !opt.disabled) {
        onChange(opt.value);
        btnRefs.current[nextIdx]?.focus();
        break;
      }
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={className ? `om-radio-grid ${className}` : "om-radio-grid"}
    >
      {options.map((opt, idx) => {
        const selected = opt.value === value;
        const tabIndex = selected || (!options.some((o) => o.value === value) && idx === 0) ? 0 : -1;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={opt.label}
            data-testid={opt.testId}
            disabled={opt.disabled}
            tabIndex={tabIndex}
            className={cardClassName ? `om-radio-card ${cardClassName}` : "om-radio-card"}
            onClick={() => {
              if (!opt.disabled) onChange(opt.value);
            }}
            onKeyDown={(e) => handleKeyDown(e, idx)}
          >
            {selected ? (
              <span className="om-radio-check" aria-hidden="true">
                <Check size={16} strokeWidth={2} />
              </span>
            ) : null}
            {opt.content}
          </button>
        );
      })}
    </div>
  );
}
