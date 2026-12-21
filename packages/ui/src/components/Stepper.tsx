import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { ProgressBar } from "./ProgressBar.js";
import { Sheet } from "./Sheet.js";

export interface StepperStep<T extends string = string> {
  id: T;
  numeral: string;
  label: string;
  done: boolean;
  accessible: boolean;
  testId?: string;
}

export interface StepperProps<T extends string = string> {
  steps: readonly StepperStep<T>[];
  currentStepId: T;
  onSelectStep: (id: T) => void;
  navLabel: string;
  mobileSummary: string;
  sheetTitle: string;
  closeLabel?: string;
}

/**
 * Responsive Wizard Stepper (Section 7.2):
 * - Desktop (>= 1024px): 7 labeled steps separated by 1px hairlines (check on done, accent underline + aria-current="step")
 * - Mobile (< 1024px): single tappable line ("3 of 7 · Look") above a 4px ProgressBar; tapping opens a step-list Sheet.
 */
export function Stepper<T extends string>({
  steps,
  currentStepId,
  onSelectStep,
  navLabel,
  mobileSummary,
  sheetTitle,
  closeLabel = "Close",
}: StepperProps<T>) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const currentIdx = Math.max(
    0,
    steps.findIndex((s) => s.id === currentStepId),
  );
  const pct = steps.length > 0 ? ((currentIdx + 1) / steps.length) * 100 : 0;

  return (
    <nav aria-label={navLabel}>
      {/* Desktop hairline stepper */}
      <div className="om-stepper-desktop">
        {steps.map((step) => {
          const isCurrent = step.id === currentStepId;
          const state = isCurrent ? "current" : step.done ? "done" : "future";
          const canClick = step.accessible && !isCurrent;
          return (
            <button
              key={step.id}
              type="button"
              data-testid={step.testId}
              data-state={state}
              aria-current={isCurrent ? "step" : undefined}
              disabled={!step.accessible && !isCurrent}
              tabIndex={step.accessible || isCurrent ? 0 : -1}
              className="om-stepper-item"
              onClick={() => {
                if (canClick) onSelectStep(step.id);
              }}
            >
              {step.done && !isCurrent ? (
                <Check size={16} strokeWidth={2} aria-hidden="true" />
              ) : (
                <span className="om-stepper-num">{step.numeral}</span>
              )}
              {" "}
              <span>{step.label}</span>
            </button>
          );
        })}
      </div>

      {/* Mobile collapsed bar + 4px ProgressBar -> opens step-list Sheet */}
      <div className="om-stepper-mobile">
        <button
          type="button"
          className="om-stepper-mobile-trigger"
          aria-expanded={sheetOpen}
          onClick={() => setSheetOpen(true)}
        >
          <span>{mobileSummary}</span>
          <ChevronDown size={18} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <ProgressBar value={pct} label={mobileSummary} />
      </div>

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={sheetTitle}
        closeLabel={closeLabel}
      >
        <div className="om-hairline-list">
          {steps.map((step) => {
            const isCurrent = step.id === currentStepId;
            return (
              <button
                key={step.id}
                type="button"
                data-testid={step.testId ? `${step.testId}-mobile` : undefined}
                aria-current={isCurrent ? "step" : undefined}
                disabled={!step.accessible && !isCurrent}
                className="om-stepper-mobile-trigger"
                onClick={() => {
                  if (step.accessible) {
                    onSelectStep(step.id);
                    setSheetOpen(false);
                  }
                }}
              >
                <span className="om-tabular">
                  {step.numeral} · {step.label}
                </span>
                {step.done && !isCurrent ? (
                  <Check size={16} strokeWidth={2} aria-hidden="true" />
                ) : null}
              </button>
            );
          })}
        </div>
      </Sheet>
    </nav>
  );
}
