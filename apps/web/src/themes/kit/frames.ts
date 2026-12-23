import type { FrameProfile, ThemePack } from "@our-museum/shared";
import type { ResolvedFrameStyle, ThemeFrameEntry } from "../../artwork/frameStyles.js";
import { resolveArtworkFrameStyle } from "../../artwork/frameStyles.js";

/**
 * Phase 9 Declarative Frame Profile Kit (Section 3.3).
 *
 * Maps all 10 declarative frame profiles (`flat`, `bevel`, `stepped`, `ogee`,
 * `ornate-carved`, `float`, `shadowbox`, `scroll-mount`, `tile-border`, `none`)
 * from a ThemePack's `frames[]` definitions into concrete `ResolvedFrameStyle`
 * parameters consumed by `ArtworkLayer` with zero per-theme `if` branches.
 */

export interface FrameProfileDefaults {
  borderWidth: number;
  bottomBorderWidth: number;
  matMargin: number;
  matBottomExtra: number;
  depth: number;
  roughness: number;
  metalness: number;
  cornerStyle: "none" | "goldCorner" | "floralMedallion";
  hasOuterBars: boolean;
}

export const FRAME_PROFILE_DEFAULTS: Readonly<Record<FrameProfile, FrameProfileDefaults>> = {
  flat: {
    borderWidth: 0.044,
    bottomBorderWidth: 0.044,
    matMargin: 0.036,
    matBottomExtra: 0,
    depth: 0.034,
    roughness: 0.52,
    metalness: 0.2,
    cornerStyle: "none",
    hasOuterBars: true,
  },
  bevel: {
    borderWidth: 0.056,
    bottomBorderWidth: 0.056,
    matMargin: 0.04,
    matBottomExtra: 0,
    depth: 0.042,
    roughness: 0.56,
    metalness: 0.08,
    cornerStyle: "none",
    hasOuterBars: true,
  },
  stepped: {
    borderWidth: 0.062,
    bottomBorderWidth: 0.062,
    matMargin: 0.042,
    matBottomExtra: 0,
    depth: 0.05,
    roughness: 0.42,
    metalness: 0.48,
    cornerStyle: "goldCorner",
    hasOuterBars: true,
  },
  ogee: {
    borderWidth: 0.064,
    bottomBorderWidth: 0.064,
    matMargin: 0.044,
    matBottomExtra: 0,
    depth: 0.048,
    roughness: 0.48,
    metalness: 0.14,
    cornerStyle: "none",
    hasOuterBars: true,
  },
  "ornate-carved": {
    borderWidth: 0.072,
    bottomBorderWidth: 0.072,
    matMargin: 0.046,
    matBottomExtra: 0,
    depth: 0.052,
    roughness: 0.36,
    metalness: 0.58,
    cornerStyle: "goldCorner",
    hasOuterBars: true,
  },
  float: {
    borderWidth: 0.022,
    bottomBorderWidth: 0.022,
    matMargin: 0.022,
    matBottomExtra: 0,
    depth: 0.036,
    roughness: 0.46,
    metalness: 0.16,
    cornerStyle: "none",
    hasOuterBars: true,
  },
  shadowbox: {
    borderWidth: 0.032,
    bottomBorderWidth: 0.032,
    matMargin: 0.052,
    matBottomExtra: 0,
    depth: 0.062,
    roughness: 0.58,
    metalness: 0.06,
    cornerStyle: "none",
    hasOuterBars: true,
  },
  "scroll-mount": {
    borderWidth: 0.016,
    bottomBorderWidth: 0.075,
    matMargin: 0.03,
    matBottomExtra: 0.085,
    depth: 0.022,
    roughness: 0.78,
    metalness: 0.02,
    cornerStyle: "none",
    hasOuterBars: true,
  },
  "tile-border": {
    borderWidth: 0.066,
    bottomBorderWidth: 0.066,
    matMargin: 0.038,
    matBottomExtra: 0,
    depth: 0.04,
    roughness: 0.46,
    metalness: 0.12,
    cornerStyle: "floralMedallion",
    hasOuterBars: true,
  },
  none: {
    borderWidth: 0,
    bottomBorderWidth: 0,
    matMargin: 0,
    matBottomExtra: 0,
    depth: 0.016,
    roughness: 0.85,
    metalness: 0,
    cornerStyle: "none",
    hasOuterBars: false,
  },
};

/**
 * Resolves a declarative ThemePack frame entry into a full `ResolvedFrameStyle`.
 * Falls back cleanly to legacy Phase 3 frame styles for old documents or custom overrides.
 */
export function resolvePackFrameStyle(options: {
  artworkFrameStyleId?: string;
  artworkMatColor?: string;
  themeFrames?: readonly ThemeFrameEntry[];
  themeDefaultFrameId?: string;
}): ResolvedFrameStyle {
  const { artworkFrameStyleId, artworkMatColor, themeFrames, themeDefaultFrameId } = options;
  const fallback = resolveArtworkFrameStyle(options);
  if (!themeFrames || themeFrames.length === 0) return fallback;

  const defaultEntry = themeFrames.find((f) => f.default === true) ?? themeFrames[0];
  const targetId = artworkFrameStyleId ?? defaultEntry?.id ?? themeDefaultFrameId;
  const matched = targetId
    ? themeFrames.find((f) => f.id.toLowerCase() === targetId.toLowerCase())
    : defaultEntry;

  if (!matched || !matched.profile) {
    return fallback;
  }

  const prof = FRAME_PROFILE_DEFAULTS[matched.profile];
  const bw = matched.borderWidth ?? prof.borderWidth;
  const isScroll = matched.profile === "scroll-mount";

  return {
    ...fallback,
    id: matched.id,
    label: matched.name,
    borderWidth: bw,
    bottomBorderWidth: isScroll ? Math.max(bw * 2.5, prof.bottomBorderWidth) : bw,
    matMargin: matched.profile === "none" ? 0 : Math.max(0, Math.min(0.12, matched.innerMargin)),
    matBottomExtra: prof.matBottomExtra,
    depth: matched.depth ?? prof.depth,
    frameColor: matched.color ?? fallback.frameColor,
    accentColor: matched.accentColor ?? fallback.accentColor,
    defaultMatColor: matched.matColor ?? fallback.defaultMatColor,
    matColor: artworkMatColor ?? matched.matColor ?? fallback.defaultMatColor,
    roughness: matched.roughness ?? prof.roughness,
    metalness: matched.metalness ?? prof.metalness,
    cornerStyle: prof.cornerStyle,
    hasOuterBars: prof.hasOuterBars,
  };
}

export function getDefaultThemeFrame(pack: ThemePack): ThemePack["frames"][number] {
  return pack.frames.find((f) => f.default === true) ?? pack.frames[0]!;
}
