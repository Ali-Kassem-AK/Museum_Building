import type { ReactNode } from "react";

export interface EmptyStateProps {
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
  testId?: string;
}

/**
 * Quiet, start-aligned empty state (Section 5 & 2B.5): h3 title, one small sentence, one action. No illustration.
 */
export function EmptyState({ title, description, action, className, testId }: EmptyStateProps) {
  return (
    <div
      data-testid={testId}
      className={className ? `om-empty-state ${className}` : "om-empty-state"}
    >
      <h3 className="om-h3">{title}</h3>
      <p className="om-small om-placard-subtitle">{description}</p>
      {action ? <div>{action}</div> : null}
    </div>
  );
}
