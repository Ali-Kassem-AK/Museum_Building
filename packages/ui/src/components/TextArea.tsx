import { forwardRef, useEffect, useId, useRef, type TextareaHTMLAttributes } from "react";

export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  hint?: string;
  error?: string;
  maxChars?: number;
  showCounter?: boolean;
  containerClassName?: string;
}

export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  {
    label,
    hint,
    error,
    maxChars,
    showCounter = false,
    id,
    value,
    defaultValue,
    containerClassName,
    className,
    onChange,
    ...rest
  },
  ref,
) {
  const autoId = useId();
  const areaId = id ?? autoId;
  const innerRef = useRef<HTMLTextAreaElement | null>(null);
  const hintId = hint ? `${areaId}-hint` : undefined;
  const errorId = error ? `${areaId}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  const strVal = typeof value === "string" ? value : typeof defaultValue === "string" ? defaultValue : "";
  const count = strVal.length;
  const atLimit = typeof maxChars === "number" && count >= maxChars;

  // Auto-grow between 144px and 320px (Section 5)
  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    el.style.height = "auto";
    const next = Math.max(144, Math.min(320, el.scrollHeight));
    el.style.height = `${next}px`;
  }, [strVal]);

  return (
    <div className={containerClassName ? `om-field ${containerClassName}` : "om-field"}>
      <label className="om-field-label" htmlFor={areaId}>
        {label}
      </label>
      <textarea
        ref={(node) => {
          innerRef.current = node;
          if (typeof ref === "function") ref(node);
          else if (ref) ref.current = node;
        }}
        id={areaId}
        value={value}
        defaultValue={defaultValue}
        maxLength={maxChars ?? rest.maxLength}
        onChange={onChange}
        className={className ? `om-textarea ${className}` : "om-textarea"}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...rest}
      />
      {(error || hint || showCounter || typeof maxChars === "number") && (
        <div className="om-field-footer">
          <div>
            {error ? (
              <p id={errorId} className="om-field-error" role="alert">
                {error}
              </p>
            ) : hint ? (
              <p id={hintId} className="om-field-hint">
                {hint}
              </p>
            ) : null}
          </div>
          {(showCounter || typeof maxChars === "number") && (
            <span className="om-field-counter" data-limit={atLimit ? "true" : undefined}>
              {typeof maxChars === "number" ? `${count} / ${maxChars}` : String(count)}
            </span>
          )}
        </div>
      )}
    </div>
  );
});
