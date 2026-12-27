import type { ReactNode } from "react";
import { Button } from "./Button.js";
import { Placard } from "./Placard.js";
import { Sheet } from "./Sheet.js";

export interface GuideSheetItem {
  id: string;
  placardLabel: string;
  text: string;
  imageSrc?: string;
  imageAlt?: string;
  icon?: ReactNode;
}

export interface GuideSheetProps {
  open: boolean;
  onClose: () => void;
  placardLabel: string;
  title: string;
  closeLabel: string;
  items: readonly GuideSheetItem[];
  resetLabel: string;
  onResetHints: () => void;
  /** Optional Feedback preferences section (Section 3.3) rendered in the sheet footer area. */
  feedbackSection?: ReactNode;
  testId?: string;
}

/**
 * Reopenable Guide Sheet (Phase 10, Sections 2.5 & 3.3).
 * Uses the existing Sheet primitive: placard title, hairline-separated rows of 120x90 framed
 * real captures + one sentence, optional Feedback preferences, and "Show hints again" reset.
 */
export function GuideSheet({
  open,
  onClose,
  placardLabel,
  title,
  closeLabel,
  items,
  resetLabel,
  onResetHints,
  feedbackSection,
  testId = "guide-sheet",
}: GuideSheetProps) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      closeLabel={closeLabel}
      testId={testId}
      footer={
        <div className="om-guide-footer">
          {feedbackSection ? <div className="om-guide-feedback">{feedbackSection}</div> : null}
          <div className="om-guide-footer-actions">
            <Button
              variant="secondary"
              size="md"
              data-testid="guide-reset-hints-btn"
              onClick={onResetHints}
            >
              {resetLabel}
            </Button>
          </div>
        </div>
      }
    >
      <div className="om-guide-body">
        <Placard label={placardLabel} />
        <ol className="om-guide-list">
          {items.map((item) => (
            <li key={item.id} className="om-guide-row" data-testid={`guide-row-${item.id}`}>
              {item.imageSrc ? (
                <div className="om-guide-thumb-frame">
                  <img
                    src={item.imageSrc}
                    alt={item.imageAlt ?? ""}
                    width={120}
                    height={90}
                    loading="lazy"
                    decoding="async"
                    className="om-guide-thumb"
                  />
                </div>
              ) : item.icon ? (
                <div className="om-guide-icon-box" aria-hidden="true">
                  {item.icon}
                </div>
              ) : null}
              <div className="om-guide-row-copy">
                <span className="om-label">{item.placardLabel}</span>
                <p className="om-small om-guide-row-text">{item.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </Sheet>
  );
}
