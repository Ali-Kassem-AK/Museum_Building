import type { ReactNode } from "react";

export interface CardProps {
  children: ReactNode;
  className?: string;
  as?: "div" | "section" | "article";
  testId?: string;
}

/**
 * Page surface card (Section 5): surface bg, 1px line border, 10px radius, zero shadow.
 * Maximum nesting rule: page -> Card -> hairline-separated rows.
 */
export function Card({ children, className, as = "div", testId }: CardProps) {
  const Tag = as;
  return (
    <Tag data-testid={testId} className={className ? `om-card ${className}` : "om-card"}>
      {children}
    </Tag>
  );
}
