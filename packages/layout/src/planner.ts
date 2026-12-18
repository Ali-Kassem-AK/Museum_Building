import type { LayoutShape, LayoutTier } from "@our-museum/shared";
import { clamp, snapGrid } from "./prng.js";
import {
  CAMPUS_MAX_HOPS,
  CAMPUS_MAX_WALK_DIST_M,
  CORNER_CLEARANCE,
  DOOR_WIDTH,
  LayoutGenerationError,
  MAX_PHOTO_COUNT,
  MAX_TEXT_WALL_COUNT,
  MAX_VIDEO_COUNT,
  MIN_SALON_ROOM_HEIGHT,
  SLOT_DOOR_MARGIN,
  STANDARD_MAX_HOPS,
  STANDARD_MAX_WALK_DIST_M,
  type LayoutGeneratorInputs,
  type LayoutGeneratorOptions,
  type NormalizedInputs,
  type SupportedLayoutShape,
  type ThemeLayoutPreferences,
} from "./types.js";

export function validateAndNormalizeInputs(inputs: LayoutGeneratorInputs): NormalizedInputs {
  if (!inputs || typeof inputs !== "object") {
    throw new LayoutGenerationError("INVALID_INPUT", "Generator inputs must be an object.");
  }

  const { photoCount, videosEnabled, videoCount } = inputs;
  if (typeof photoCount !== "number" || !Number.isInteger(photoCount) || photoCount < 0) {
    throw new LayoutGenerationError(
      "INVALID_INPUT",
      "photoCount must be a non-negative integer.",
      { photoCount },
    );
  }
  if (photoCount > MAX_PHOTO_COUNT) {
    throw new LayoutGenerationError(
      "TOO_MANY_ITEMS",
      `photoCount (${photoCount}) exceeds maximum supported limit of ${MAX_PHOTO_COUNT}.`,
      { photoCount, max: MAX_PHOTO_COUNT },
    );
  }

  if (typeof videosEnabled !== "boolean") {
    throw new LayoutGenerationError("INVALID_INPUT", "videosEnabled must be a boolean.");
  }
  if (typeof videoCount !== "number" || !Number.isInteger(videoCount) || videoCount < 0) {
    throw new LayoutGenerationError(
      "INVALID_INPUT",
      "videoCount must be a non-negative integer.",
      { videoCount },
    );
  }
  if (!videosEnabled && videoCount !== 0) {
    throw new LayoutGenerationError(
      "INVALID_VIDEO_CONFIG",
      "videoCount must be 0 when videosEnabled is false.",
      { videosEnabled, videoCount },
    );
  }
  if (videosEnabled && videoCount < 1) {
    throw new LayoutGenerationError(
      "INVALID_VIDEO_CONFIG",
      "videoCount must be at least 1 when videosEnabled is true.",
      { videosEnabled, videoCount },
    );
  }
  if (videoCount > MAX_VIDEO_COUNT) {
    throw new LayoutGenerationError(
      "TOO_MANY_ITEMS",
      `videoCount (${videoCount}) exceeds maximum supported limit of ${MAX_VIDEO_COUNT}.`,
      { videoCount, max: MAX_VIDEO_COUNT },
    );
  }

  let textWallCount: number;
  if (inputs.textWallCount === undefined) {
    // Condition 1: Auto textWallCount = ceil(10% of photos + videos), minimum 2
    textWallCount = Math.min(
      MAX_TEXT_WALL_COUNT,
      Math.max(2, Math.ceil((photoCount + videoCount) * 0.1)),
    );
  } else {
    if (
      typeof inputs.textWallCount !== "number" ||
      !Number.isInteger(inputs.textWallCount) ||
      inputs.textWallCount < 0
    ) {
      throw new LayoutGenerationError(
        "INVALID_INPUT",
        "textWallCount must be a non-negative integer.",
        { textWallCount: inputs.textWallCount },
      );
    }
    if (inputs.textWallCount > MAX_TEXT_WALL_COUNT) {
      throw new LayoutGenerationError(
        "TOO_MANY_ITEMS",
        `textWallCount (${inputs.textWallCount}) exceeds maximum supported limit of ${MAX_TEXT_WALL_COUNT}.`,
        { textWallCount: inputs.textWallCount, max: MAX_TEXT_WALL_COUNT },
      );
    }
    textWallCount = inputs.textWallCount;
  }

  // Condition 1: welcome, message, and guestbook slots are ALWAYS generated in addition to textWallCount
  const requiredImageSlots = Math.max(1, photoCount); // At least 1 mainHall featured image slot
  const requiredVideoSlots = videosEnabled && videoCount > 0 ? videoCount + 1 : 0; // videoCount + cinemaScreen
  const requiredTextSlots = textWallCount + 3; // textWallCount + welcome + message + guestbook
  const totalRequiredSlots = requiredImageSlots + requiredVideoSlots + requiredTextSlots;

  // Condition 1: Tier uses total slot count
  let tier: LayoutTier;
  if (totalRequiredSlots <= 8) tier = "cozy";
  else if (totalRequiredSlots <= 25) tier = "small";
  else if (totalRequiredSlots <= 80) tier = "multi";
  else if (totalRequiredSlots <= 200) tier = "wings";
  else tier = "campus";

  const isCampus = totalRequiredSlots > 200;
  return {
    photoCount,
    videosEnabled,
    videoCount,
    textWallCount,
    requiredImageSlots,
    requiredVideoSlots,
    requiredTextSlots,
    totalRequiredSlots,
    tier,
    maxHopsCap: isCampus ? CAMPUS_MAX_HOPS : STANDARD_MAX_HOPS,
    maxWalkDistCapM: isCampus ? CAMPUS_MAX_WALK_DIST_M : STANDARD_MAX_WALK_DIST_M,
  };
}

export function normalizeThemePrefs(prefs?: Partial<ThemeLayoutPreferences>): ThemeLayoutPreferences {
  const preferredShapes =
    prefs?.preferredShapes && prefs.preferredShapes.length > 0
      ? prefs.preferredShapes
      : (["loop", "hubSpoke"] as LayoutShape[]);

  return {
    preferredShapes,
    roomHeight: clamp(prefs?.roomHeight ?? 3.6, 2.5, 12),
    corridorWidth: clamp(prefs?.corridorWidth ?? 3.0, 1.5, 8),
    wallSpacingPerArtwork: clamp(prefs?.wallSpacingPerArtwork ?? 2.4, 1.5, 4),
    ceilingStyle: prefs?.ceilingStyle ?? "flat",
    outdoorFeel: prefs?.outdoorFeel,
  };
}

/**
 * Maps any schema LayoutShape to the nearest Phase 2 supported shape.
 * rotunda -> hubSpoke; spiral -> loop.
 */
export function mapToSupportedShape(shape: LayoutShape): SupportedLayoutShape {
  if (shape === "rotunda") return "hubSpoke";
  if (shape === "spiral") return "loop";
  return shape;
}

/**
 * Builds an ordered list of candidate shapes starting from theme preferences
 * and falling back to compact hub/grid shapes when needed to satisfy hop/distance caps.
 */
export function resolveCandidateShapes(
  tier: LayoutTier,
  preferredShapes: readonly LayoutShape[],
): SupportedLayoutShape[] {
  const mapped = preferredShapes.map(mapToSupportedShape);
  const tierDefaults: Record<LayoutTier, SupportedLayoutShape[]> = {
    cozy: ["single", "corridor"],
    small: ["corridor", "loop", "hubSpoke", "grid"],
    multi: ["loop", "hubSpoke", "grid", "corridor"],
    wings: ["hubSpoke", "grid", "loop"],
    campus: ["hubSpoke", "grid"],
  };

  const allowedForTier = new Set<SupportedLayoutShape>(
    tier === "cozy"
      ? ["single", "corridor"]
      : tier === "small"
        ? ["corridor", "loop", "hubSpoke", "grid"]
        : tier === "multi"
          ? ["loop", "hubSpoke", "grid", "corridor"]
          : ["hubSpoke", "grid", "loop"],
  );

  const out: SupportedLayoutShape[] = [];
  for (const s of mapped) {
    if (allowedForTier.has(s) && !out.includes(s)) out.push(s);
  }
  for (const s of tierDefaults[tier]) {
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

/**
 * Conservative estimate of how many slots a single rectangular room of size W x D can hold
 * given doorCount doors, artwork spacing, and salon row count (1 or 2).
 */
export function estimateRoomSlotCapacity(
  width: number,
  depth: number,
  doorCount: number,
  spacing: number,
  salonRows: 1 | 2,
): number {
  // Each wall loses 2 * CORNER_CLEARANCE; each door consumes DOOR_WIDTH + 2 * SLOT_DOOR_MARGIN
  const segPerSide = (len: number, doorsOnSide: number): number => {
    const usable = len - 2 * CORNER_CLEARANCE - doorsOnSide * (DOOR_WIDTH + 2 * SLOT_DOOR_MARGIN);
    if (usable < 0.8) return 0;
    // Account for door splitting a wall into 2 sub-segments (slight integer floor loss)
    return Math.max(0, Math.floor((usable + 0.35) / spacing) - (doorsOnSide > 0 ? 1 : 0));
  };

  // Distribute doors roughly across walls for conservative capacity planning
  const d0 = doorCount >= 1 ? 1 : 0;
  const d1 = doorCount >= 2 ? 1 : 0;
  const d2 = doorCount >= 3 ? 1 : 0;
  const d3 = doorCount >= 4 ? 1 : 0;

  const perRow =
    segPerSide(width, d0) +
    segPerSide(width, d2) +
    segPerSide(depth, d1) +
    segPerSide(depth, d3);

  return perRow * salonRows;
}

export interface RoomProgram {
  shape: SupportedLayoutShape;
  salonRows: 1 | 2;
  mergedCozyLobby: boolean;
  galleryCount: number;
  cinemaCount: number;
  nookCount: number;
  lobbySize: [number, number];
  hallSize: [number, number];
  gallerySize: [number, number];
  cinemaSize: [number, number];
  nookSize: [number, number];
}

/**
 * Computes room counts and dimensions (up to 18m per side for large tiers) to house all
 * required image, video, text, and special slots while staying compact for hop/distance caps.
 */
export function planRoomProgram(
  norm: NormalizedInputs,
  prefs: ThemeLayoutPreferences,
  shape: SupportedLayoutShape,
  options?: LayoutGeneratorOptions,
  forceSalon = false,
): RoomProgram {
  const canUseSalon = prefs.roomHeight >= MIN_SALON_ROOM_HEIGHT;
  const wantSalon =
    canUseSalon &&
    (options?.salonMode === true ||
      forceSalon ||
      (options?.salonMode !== false && norm.totalRequiredSlots > 160));
  const salonRows: 1 | 2 = wantSalon ? 2 : 1;
  const spacing = prefs.wallSpacingPerArtwork;
  const minDim = Math.max(4.4, snapGrid(prefs.corridorWidth + 1.4));

  // Cinema planning (only when videosEnabled && videoCount > 0)
  let cinemaCount = 0;
  let cinemaSize: [number, number] = [7.6, 6.4];
  if (norm.requiredVideoSlots > 0) {
    // 16:9 screens need at least 2.4m spacing; cinemaScreen needs 3.2m
    const videoSpacing = Math.max(2.4, spacing);
    if (norm.requiredVideoSlots <= 10 && videoSpacing <= 2.8) {
      cinemaCount = 1;
      const side = clamp(snapGrid(6.4 + norm.requiredVideoSlots * 0.55), 7.2, 13.0);
      cinemaSize = [side, clamp(snapGrid(side * 0.85), 6.0, 11.0)];
    } else {
      cinemaSize = [16.0, 12.0];
      const capPerCinema = Math.max(
        6,
        estimateRoomSlotCapacity(cinemaSize[0], cinemaSize[1], 1, videoSpacing, 1) - 1,
      );
      cinemaCount = Math.ceil(norm.requiredVideoSlots / capPerCinema);
      if (cinemaCount === 1) {
        // Trim cinema room if it fits comfortably in a smaller room
        let w = 10.0;
        let d = 8.0;
        while (
          estimateRoomSlotCapacity(w, d, 1, videoSpacing, 1) - 1 < norm.requiredVideoSlots &&
          w < 18.0
        ) {
          w = snapGrid(w + 1.6);
          d = snapGrid(Math.min(14.0, d + 1.2));
        }
        cinemaSize = [w, d];
      }
    }
  }

  // Cozy tier (<= 8 total slots): merged lobby+mainHall + cozy nook (+ optional cinema)
  if (norm.tier === "cozy") {
    const nonVideoNeeded = norm.requiredImageSlots + norm.requiredTextSlots;
    let lobbyW = clamp(snapGrid(Math.max(minDim, 6.6 + norm.totalRequiredSlots * 0.25)), 6.4, 12.0);
    let lobbyD = clamp(snapGrid(Math.max(minDim, 5.4 + norm.totalRequiredSlots * 0.2)), 5.4, 10.0);
    const nookW = Math.max(5.0, minDim);
    const nookD = Math.max(4.6, minDim);
    // Ensure cozy merged lobby + nook comfortably fit all slots even at spacing = 4.0m
    while (
      estimateRoomSlotCapacity(lobbyW, lobbyD, 1 + cinemaCount, spacing, 1) +
        estimateRoomSlotCapacity(nookW, nookD, 1, spacing, 1) <
        nonVideoNeeded + 1 &&
      lobbyW < 14.0
    ) {
      lobbyW = snapGrid(lobbyW + 1.2);
      lobbyD = snapGrid(Math.min(12.0, lobbyD + 0.8));
    }
    return {
      shape: shape === "single" ? "single" : "corridor",
      salonRows: 1,
      mergedCozyLobby: true,
      galleryCount: 0,
      cinemaCount,
      nookCount: 1,
      lobbySize: [lobbyW, lobbyD],
      hallSize: [lobbyW, lobbyD],
      gallerySize: [6.0, 5.4],
      cinemaSize,
      nookSize: [nookW, nookD],
    };
  }

  // Non-cozy tiers: separate Lobby + Main Hall + Galleries + Nook(s) + optional Cinema(s)
  const nonVideoSlotsNeeded = norm.requiredImageSlots + norm.requiredTextSlots;

  // Scale room footprint smoothly with tier (up to 18m on a side for wings/campus)
  let lobbySize: [number, number];
  let hallSize: [number, number];
  let gallerySize: [number, number];
  let nookSize: [number, number];
  let nookCount = 1;

  if (norm.tier === "small") {
    lobbySize = [6.0, 5.2];
    hallSize = [8.4, 6.8];
    gallerySize = [8.4, 6.4];
    nookSize = [5.2, 4.8];
  } else if (norm.tier === "multi") {
    lobbySize = [6.8, 5.4];
    hallSize = [10.8, 8.4];
    gallerySize = [10.0, 7.6];
    nookSize = [5.6, 5.0];
  } else if (norm.tier === "wings") {
    lobbySize = [7.6, 5.8];
    hallSize = [14.0, 11.2];
    gallerySize = [14.0, 10.4];
    nookSize = [6.4, 5.4];
    nookCount = 2;
  } else {
    // campus (> 200 total slots): scale up to 18m on a side to keep hop count & walking distance low
    lobbySize = [8.0, 6.0];
    hallSize = salonRows === 1 ? [18.0, 18.0] : [18.0, 14.0];
    gallerySize = salonRows === 1 ? [18.0, 18.0] : [18.0, 14.0];
    nookSize = [6.8, 5.8];
    nookCount = 2;
  }

  // Enforce minimum room dimensions against theme corridorWidth
  const enforceMin = ([w, d]: [number, number]): [number, number] => [
    Math.max(minDim, w),
    Math.max(minDim, d),
  ];
  lobbySize = enforceMin(lobbySize);
  hallSize = enforceMin(hallSize);
  gallerySize = enforceMin(gallerySize);
  nookSize = enforceMin(nookSize);

  // Estimate non-video slot capacity from Lobby + Hall + Nooks, then size galleryCount for remainder
  const lobbyCap = estimateRoomSlotCapacity(lobbySize[0], lobbySize[1], 1, spacing, 1);
  const hallDoors = shape === "corridor" ? 2 : shape === "loop" ? 3 : 4;
  const hallCap = estimateRoomSlotCapacity(hallSize[0], hallSize[1], hallDoors, spacing, salonRows);
  const nookCap =
    nookCount * estimateRoomSlotCapacity(nookSize[0], nookSize[1], 1, spacing, 1);
  const baseCap = Math.max(4, lobbyCap + hallCap + nookCap);

  const perGalleryCap = Math.max(
    4,
    estimateRoomSlotCapacity(gallerySize[0], gallerySize[1], 2, spacing, salonRows),
  );

  const remaining = Math.max(0, nonVideoSlotsNeeded - Math.floor(baseCap * 0.8));
  let galleryCount = Math.max(
    norm.tier === "small" ? 1 : 2,
    Math.ceil((remaining * 1.12) / perGalleryCap),
  );

  // For loop shape, ensure at least 3 galleries so Lobby -> Hall -> Loop forms a true cycle
  if (shape === "loop" && galleryCount < 3) {
    galleryCount = 3;
  }

  // If galleryCount is high on non-campus tiers, expand gallery dimensions up to 18m to keep hops compact
  if (galleryCount > 8 && (gallerySize[0] < 18 || gallerySize[1] < 16)) {
    gallerySize = [18.0, salonRows === 1 ? 18.0 : 14.0];
    hallSize = [Math.max(hallSize[0], 16.0), Math.max(hallSize[1], salonRows === 1 ? 16.0 : 12.0)];
    const largerCap = Math.max(
      4,
      estimateRoomSlotCapacity(gallerySize[0], gallerySize[1], 2, spacing, salonRows),
    );
    const largerHallCap = estimateRoomSlotCapacity(
      hallSize[0],
      hallSize[1],
      hallDoors,
      spacing,
      salonRows,
    );
    const rem2 = Math.max(
      0,
      nonVideoSlotsNeeded - Math.floor((lobbyCap + largerHallCap + nookCap) * 0.8),
    );
    galleryCount = Math.max(2, Math.ceil((rem2 * 1.12) / largerCap));
  }

  return {
    shape,
    salonRows,
    mergedCozyLobby: false,
    galleryCount,
    cinemaCount,
    nookCount,
    lobbySize,
    hallSize,
    gallerySize,
    cinemaSize,
    nookSize,
  };
}
