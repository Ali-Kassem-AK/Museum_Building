/**
 * Our Museum Design System Tokens ("A Quiet Private Gallery")
 * Authoritative values per docs/DESIGN_SYSTEM.md & DECISIONS_LOG.md (DL-13).
 */
export const tokens = {
  colors: {
    // Neutrals
    paper: "#F7F4EE",
    surface: "#FFFFFF",
    surface2: "#EFEAE2",
    line: "#E2DCD2",
    lineStrong: "#8C8479", // Darkened 3 RGB steps from #8F877C so AA >= 3.0:1 passes on surface-2 (3.08:1)
    ink: "#1D1B19",
    ink2: "#5C5650",
    ink3: "#6F695F",
    disabled: "#A8A196",

    // Accent (single brand color: oxblood)
    accent: "#8E2F2F",
    accentHover: "#772525",
    accentPress: "#641D1D",
    accentSoft: "#F3E4E1",
    onAccent: "#FFFFFF",

    // Semantic (status only)
    success: "#2F6B4F",
    successSoft: "#E3EFE8",
    warning: "#8A5A12",
    warningSoft: "#F6EAD3",
    danger: "#A23B2A",
    dangerSoft: "#F7E2DD",

    // In-museum HUD (3D overlay only)
    hud: "rgba(20, 18, 16, 0.78)",
    hudTouch: "rgba(20, 18, 16, 0.88)",
    hudLine: "rgba(255, 255, 255, 0.14)",
    hudInk: "#F7F4EE",
    hudInk2: "rgba(247, 244, 238, 0.72)",
  },
  fonts: {
    displayEn: "'Fraunces', 'Fraunces Fallback', Georgia, serif",
    bodyEn: "'Inter', 'Inter Fallback', system-ui, -apple-system, sans-serif",
    displayAr: "'Amiri', 'Amiri Fallback', Georgia, serif",
    bodyAr: "'IBM Plex Sans Arabic', 'IBM Plex Sans Arabic Fallback', system-ui, sans-serif",
    wordmark: "'Fraunces Wordmark', 'Fraunces', 'Fraunces Fallback', Georgia, serif",
  },
  radii: {
    image: "2px",
    control: "6px",
    segment: "8px",
    card: "10px",
    full: "9999px", // Strictly avatars and joystick
  },
  shadows: {
    one: "0 1px 2px rgba(29, 27, 25, 0.06)",
    overlay: "0 12px 32px rgba(29, 27, 25, 0.14), 0 2px 6px rgba(29, 27, 25, 0.08)",
  },
  spacing: {
    1: "4px",
    2: "8px",
    3: "12px",
    4: "16px",
    6: "24px",
    8: "32px",
    12: "48px",
    16: "64px",
    24: "96px",
    touchMin: "44px",
    primaryMin: "48px",
  },
  motion: {
    fast: "150ms",
    standard: "180ms",
    medium: "240ms",
    reduced: "80ms",
    easing: "cubic-bezier(0.2, 0, 0, 1)",
  },
  breakpoints: {
    sm: 480,
    md: 768,
    lg: 1024,
    xl: 1280,
  },
} as const;

export type DesignTokens = typeof tokens;
