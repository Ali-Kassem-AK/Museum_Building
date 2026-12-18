export const tokens = {
  colors: {
    bgCream: "#FFF9F5",
    bgBlush: "#FFEFF4",
    surface: "#FFFFFF",
    surfaceSoft: "#FFF4F7",
    primary: "#F4A6B7",
    primaryDeep: "#E86A8A",
    secondary: "#FFD9E2",
    accentWarm: "#F7B267",
    mintSoft: "#D6F5E3",
    mintText: "#1E6B47",
    ink: "#4A2E3A",
    inkMuted: "#7D5A68",
    borderSoft: "#F3D7E0",
  },
  fonts: {
    headingEn: "'Quicksand', 'Nunito', system-ui, sans-serif",
    bodyEn: "'Nunito', system-ui, sans-serif",
    headingAr: "'Aref Ruqaa', 'Cairo', system-ui, sans-serif",
    bodyAr: "'Cairo', 'Amiri', system-ui, sans-serif",
  },
  radii: {
    sm: "10px",
    md: "16px",
    lg: "24px",
    pill: "9999px",
  },
  shadows: {
    soft: "0 8px 24px rgba(154, 88, 112, 0.12)",
    card: "0 4px 16px rgba(154, 88, 112, 0.10)",
    floating: "0 12px 32px rgba(74, 46, 58, 0.18)",
  },
  spacing: {
    xs: "6px",
    sm: "12px",
    md: "18px",
    lg: "24px",
    xl: "36px",
    touchMin: "44px",
  },
} as const;

export type DesignTokens = typeof tokens;
