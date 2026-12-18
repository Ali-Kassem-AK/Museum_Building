import type { LayoutShape, MuseumLayout } from "@our-museum/shared";
import {
  CAMPUS_MAX_HOPS,
  CAMPUS_MAX_WALK_DIST_M,
  LayoutGenerationError,
  STANDARD_MAX_HOPS,
  STANDARD_MAX_WALK_DIST_M,
  generateLayoutWithStats,
  layoutToSvg,
  type LayoutErrorCode,
  type LayoutGeneratorInputs,
  type LayoutGeneratorOptions,
  type LayoutStats,
  type ThemeLayoutPreferences,
} from "@our-museum/layout";

export interface DebugThemeProfile {
  id: string;
  label: string;
  benchPropId: string;
  layoutPreferences: ThemeLayoutPreferences;
}

/**
 * Theme layout preference profiles grounded in packages/shared/examples/theme.cherry-blossom-garden.json
 * plus developer shape profiles covering all LayoutShape values supported by @our-museum/layout.
 */
export const DEBUG_THEME_PROFILES: readonly DebugThemeProfile[] = [
  {
    id: "cherry-blossom-garden",
    label: "Cherry Blossom Garden (loop / hubSpoke)",
    benchPropId: "prop_bench",
    layoutPreferences: {
      preferredShapes: ["loop", "hubSpoke", "rotunda"],
      roomHeight: 3.6,
      corridorWidth: 3.0,
      wallSpacingPerArtwork: 2.4,
      ceilingStyle: "open-sky",
      outdoorFeel: true,
    },
  },
  {
    id: "grand-gallery",
    label: "Grand Gallery (hubSpoke / grid)",
    benchPropId: "prop_bench",
    layoutPreferences: {
      preferredShapes: ["hubSpoke", "grid"],
      roomHeight: 4.8,
      corridorWidth: 3.2,
      wallSpacingPerArtwork: 2.4,
      ceilingStyle: "vaulted",
      outdoorFeel: false,
    },
  },
  {
    id: "white-cube",
    label: "Modern White Cube (grid / corridor)",
    benchPropId: "prop_bench",
    layoutPreferences: {
      preferredShapes: ["grid", "corridor"],
      roomHeight: 3.8,
      corridorWidth: 3.0,
      wallSpacingPerArtwork: 2.4,
      ceilingStyle: "flat",
      outdoorFeel: false,
    },
  },
  {
    id: "cozy-cottage",
    label: "Cozy Cottage (single / corridor)",
    benchPropId: "prop_bench",
    layoutPreferences: {
      preferredShapes: ["single", "corridor"],
      roomHeight: 3.0,
      corridorWidth: 2.6,
      wallSpacingPerArtwork: 2.2,
      ceilingStyle: "flat",
      outdoorFeel: false,
    },
  },
];

export type DebugShapeOverride = "theme" | Exclude<LayoutShape, "spiral">;

export const DEBUG_SHAPE_OPTIONS: readonly { value: DebugShapeOverride; label: string }[] = [
  { value: "theme", label: "Theme default" },
  { value: "single", label: "single" },
  { value: "corridor", label: "corridor" },
  { value: "loop", label: "loop" },
  { value: "hubSpoke", label: "hubSpoke" },
  { value: "grid", label: "grid" },
  { value: "rotunda", label: "rotunda (→ hubSpoke)" },
];

export interface MinimapDoorSegment {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

/**
 * Computes exact world XZ line segments for every door in layout.doors so the minimap
 * renders all actual doors 1:1 with layout.doors.
 */
export function buildMinimapDoorSegments(layout: MuseumLayout): MinimapDoorSegment[] {
  return layout.doors.map((d) => {
    const halfW = d.width * 0.5;
    const isVertWall = d.rotationY === 90 || d.rotationY === 270;
    return {
      id: d.id,
      x1: isVertWall ? d.position[0] : d.position[0] - halfW,
      z1: isVertWall ? d.position[2] - halfW : d.position[2],
      x2: isVertWall ? d.position[0] : d.position[0] + halfW,
      z2: isVertWall ? d.position[2] + halfW : d.position[2],
    };
  });
}

export type SalonDebugChoice = "auto" | "on" | "off";

export interface LayoutDebugFormState {
  photoCount: string;
  videosEnabled: boolean;
  videoCount: string;
  textWallAuto: boolean;
  textWallCount: string;
  seed: string;
  themeId: string;
  shapeOverride: DebugShapeOverride;
  wallSpacing: string;
  roomHeight: string;
  salonMode: SalonDebugChoice;
  includeBenches: boolean;
  showColliders: boolean;
  showRoomLabels: boolean;
}

export const INITIAL_DEBUG_FORM_STATE: LayoutDebugFormState = {
  photoCount: "25",
  videosEnabled: false,
  videoCount: "0",
  textWallAuto: true,
  textWallCount: "3",
  seed: "202625",
  themeId: "cherry-blossom-garden",
  shapeOverride: "theme",
  wallSpacing: "2.4",
  roomHeight: "3.6",
  salonMode: "auto",
  includeBenches: true,
  showColliders: true,
  showRoomLabels: true,
};

export interface LayoutDebugSuccess {
  ok: true;
  layout: MuseumLayout;
  stats: LayoutStats;
  svg: string;
  jsonString: string;
  jsonBytes: number;
  generationMs: number;
  mediaItemCount: number;
  maxHopsCap: number;
  maxWalkDistCapM: number;
  effectivePrefs: ThemeLayoutPreferences;
}

export interface LayoutDebugFailure {
  ok: false;
  code: LayoutErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export type LayoutDebugResult = LayoutDebugSuccess | LayoutDebugFailure;

export function getDebugThemeProfile(themeId: string): DebugThemeProfile {
  return DEBUG_THEME_PROFILES.find((p) => p.id === themeId) ?? DEBUG_THEME_PROFILES[0]!;
}

function parseStrictNumber(raw: string, fieldLabel: string): number {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new LayoutGenerationError("INVALID_INPUT", `${fieldLabel} cannot be empty.`, {
      field: fieldLabel,
      raw,
    });
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    throw new LayoutGenerationError("INVALID_INPUT", `${fieldLabel} must be a finite number.`, {
      field: fieldLabel,
      raw,
    });
  }
  return num;
}

function parseSeedInput(raw: string): number | string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return "default-seed";
  if (/^-?\d+$/.test(trimmed)) {
    const asNum = Number(trimmed);
    if (Number.isSafeInteger(asNum)) return asNum;
  }
  return trimmed;
}

/**
 * Pure wrapper around @our-museum/layout's real generateLayoutWithStats and layoutToSvg APIs.
 * Maps free-typed form strings directly into LayoutGeneratorInputs & ThemeLayoutPreferences
 * without inventing fields or hiding generator errors.
 */
export function runLayoutDebugGeneration(form: LayoutDebugFormState): LayoutDebugResult {
  try {
    const photoCount = parseStrictNumber(form.photoCount, "photoCount");
    const videoCount = parseStrictNumber(form.videoCount, "videoCount");
    const textWallCount = form.textWallAuto
      ? undefined
      : parseStrictNumber(form.textWallCount, "textWallCount");

    const wallSpacing = parseStrictNumber(form.wallSpacing, "wallSpacingPerArtwork");
    if (wallSpacing < 1.5 || wallSpacing > 4.0) {
      throw new LayoutGenerationError(
        "INVALID_INPUT",
        `wallSpacingPerArtwork (${wallSpacing} m) must be between 1.5 m and 4.0 m.`,
        { wallSpacingPerArtwork: wallSpacing, min: 1.5, max: 4.0 },
      );
    }

    const roomHeight = parseStrictNumber(form.roomHeight, "roomHeight");
    if (roomHeight < 2.5 || roomHeight > 12.0) {
      throw new LayoutGenerationError(
        "INVALID_INPUT",
        `roomHeight (${roomHeight} m) must be between 2.5 m and 12.0 m.`,
        { roomHeight, min: 2.5, max: 12.0 },
      );
    }

    const profile = getDebugThemeProfile(form.themeId);
    const effectivePrefs: ThemeLayoutPreferences = {
      ...profile.layoutPreferences,
      preferredShapes:
        form.shapeOverride === "theme"
          ? profile.layoutPreferences.preferredShapes
          : [form.shapeOverride],
      wallSpacingPerArtwork: wallSpacing,
      roomHeight,
    };

    const inputs: LayoutGeneratorInputs = {
      photoCount,
      videosEnabled: form.videosEnabled,
      videoCount,
      ...(textWallCount !== undefined ? { textWallCount } : {}),
    };

    const options: LayoutGeneratorOptions = {
      ...(form.salonMode === "on"
        ? { salonMode: true }
        : form.salonMode === "off"
          ? { salonMode: false }
          : {}),
      ...(form.includeBenches ? { benchPropId: profile.benchPropId } : {}),
    };

    const seed = parseSeedInput(form.seed);
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    const { layout, stats } = generateLayoutWithStats(inputs, effectivePrefs, seed, options);
    const generationMs =
      typeof performance !== "undefined" ? Math.round((performance.now() - t0) * 10) / 10 : 0;

    const svg = layoutToSvg(layout, {
      width: 1100,
      height: 820,
      showColliders: form.showColliders,
      showRoomLabels: form.showRoomLabels,
      showLegend: true,
      stats,
    });

    const jsonString = `${JSON.stringify(layout, null, 2)}\n`;
    const jsonBytes = new TextEncoder().encode(jsonString).byteLength;
    const mediaItemCount = layout.generation.inputs.photoCount + layout.generation.inputs.videoCount;
    const isCampus = mediaItemCount > 200;

    return {
      ok: true,
      layout,
      stats,
      svg,
      jsonString,
      jsonBytes,
      generationMs,
      mediaItemCount,
      maxHopsCap: isCampus ? CAMPUS_MAX_HOPS : STANDARD_MAX_HOPS,
      maxWalkDistCapM: isCampus ? CAMPUS_MAX_WALK_DIST_M : STANDARD_MAX_WALK_DIST_M,
      effectivePrefs,
    };
  } catch (err) {
    if (err instanceof LayoutGenerationError) {
      return {
        ok: false,
        code: err.code,
        message: err.message,
        details: err.details,
      };
    }
    return {
      ok: false,
      code: "INVALID_INPUT",
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

export function buildLayoutExportFilename(layout: MuseumLayout): string {
  const { tier, shape, seed, inputs } = layout.generation;
  const safeSeed = String(seed).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32);
  const vidPart = inputs.videosEnabled && inputs.videoCount > 0 ? `-${inputs.videoCount}v` : "";
  return `museum-layout-${tier}-${shape}-${inputs.photoCount}p${vidPart}-${safeSeed}.json`;
}
