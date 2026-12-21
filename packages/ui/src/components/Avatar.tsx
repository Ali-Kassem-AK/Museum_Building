export interface AvatarProps {
  name: string;
  size?: "sm" | "md";
  className?: string;
}

export function Avatar({ name, size = "md", className }: AvatarProps) {
  const initial = (name.trim().charAt(0) || "?").toUpperCase();
  return (
    <span
      className={[
        "om-avatar",
        `om-avatar--${size}`,
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}
