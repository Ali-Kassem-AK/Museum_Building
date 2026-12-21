export interface SkeletonProps {
  className?: string;
  /** Optional accessible label; omit for decorative skeleton blocks */
  label?: string;
}

/**
 * Surface-2 skeleton block with slow 1.6s opacity pulse (no shimmer gradient, static under reduced motion).
 */
export function Skeleton({ className, label }: SkeletonProps) {
  return (
    <div
      className={className ? `om-skeleton ${className}` : "om-skeleton"}
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
