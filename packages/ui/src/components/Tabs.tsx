import { useRef, type KeyboardEvent } from "react";

export interface TabItem<T extends string> {
  value: T;
  label: string;
  testId?: string;
}

export interface TabsProps<T extends string> {
  ariaLabel: string;
  value: T;
  onChange: (value: T) => void;
  items: readonly TabItem<T>[];
  className?: string;
}

export function Tabs<T extends string>({
  ariaLabel,
  value,
  onChange,
  items,
  className,
}: TabsProps<T>) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const isRtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
    const nextKey = isRtl ? "ArrowLeft" : "ArrowRight";
    const prevKey = isRtl ? "ArrowRight" : "ArrowLeft";
    if (e.key === nextKey) {
      e.preventDefault();
      const next = (idx + 1) % items.length;
      onChange(items[next]!.value);
      tabRefs.current[next]?.focus();
    } else if (e.key === prevKey) {
      e.preventDefault();
      const prev = (idx - 1 + items.length) % items.length;
      onChange(items[prev]!.value);
      tabRefs.current[prev]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      onChange(items[0]!.value);
      tabRefs.current[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      const last = items.length - 1;
      onChange(items[last]!.value);
      tabRefs.current[last]?.focus();
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={className ? `om-tabs-list ${className}` : "om-tabs-list"}
    >
      {items.map((item, idx) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            data-testid={item.testId}
            tabIndex={selected ? 0 : -1}
            className="om-tab"
            onClick={() => onChange(item.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
