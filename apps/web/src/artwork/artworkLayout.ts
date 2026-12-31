import type { MuseumArtwork, MuseumLayout, MuseumRoom, MuseumSlot, ThemePack } from "@our-museum/shared";
import type { BoxInstanceSpec } from "../walk/generatedLayoutMeshData.js";
import { blurHashAverageHex } from "./blurhash.js";
import {
  type FrameStyleKey,
  type ResolvedFrameStyle,
  type ThemeFrameEntry,
} from "./frameStyles.js";
import { resolvePackFrameStyle } from "../themes/kit/frames.js";
import { resolveClearArtworkSlots } from "./wallClearance.js";

const DEG_TO_RAD = Math.PI / 180;

export interface FittedArtworkDimensions {
  /** Exact rendered artwork surface width (meters), preserving media aspect ratio. */
  imageWidth: number;
  /** Exact rendered artwork surface height (meters), preserving media aspect ratio. */
  imageHeight: number;
  /** Inner mat opening / board width (meters). */
  matWidth: number;
  /** Inner mat opening / board height (meters). */
  matHeight: number;
  /** Total outer frame width (meters), strictly <= slot.maxWidth. */
  outerWidth: number;
  /** Total outer frame height (meters), strictly <= slot.maxHeight. */
  outerHeight: number;
  /** Vertical offset of the image center relative to the outer frame center (positive for Polaroid chin). */
  imageOffsetY: number;
  /** Resulting aspect ratio (imageWidth / imageHeight), matching mediaWidth / mediaHeight. */
  aspectRatio: number;
  /** Effective border width (scaled down proportionally if slot is unusually tight). */
  borderWidth: number;
  bottomBorderWidth: number;
  /** Orientation classification derived from original image dimensions. */
  orientation: "portrait" | "landscape" | "square";
}

export interface ArtworkSpotlightSpec {
  /** World position of the ceiling/wall-mounted spotlight fixture housing. */
  fixturePosition: [number, number, number];
  /** World target point on the artwork center. */
  targetPosition: [number, number, number];
  /** Position of the soft visual light-cone midpoint. */
  conePosition: [number, number, number];
  /** Rotation Euler [x, y, z] in radians orienting the fixture & cone toward target. */
  coneLength: number;
  coneRadius: number;
  /** Aimed spotlight color (from theme lighting.artworkSpot). */
  color: string;
}

export interface PlacedArtworkSpec {
  artwork: MuseumArtwork;
  slot: MuseumSlot;
  roomId: string;
  roomHeight: number;
  frameStyle: ResolvedFrameStyle;
  dimensions: FittedArtworkDimensions;
  /** Inward wall unit normal [nx, nz]. */
  normal: [number, number];
  /** Rotation around Y in radians (facing room interior along +Z in local frame). */
  rotationYRad: number;
  /** World center of the outer frame on the wall. */
  frameCenter: [number, number, number];
  /** World center of the rendered image/video surface (slightly proud of mat/wall, zero z-fighting). */
  surfaceCenter: [number, number, number];
  /** Dominant BlurHash hex color for zero-texture distant backing. */
  blurhashHex: string;
  /** Individual aimed artwork spotlight specification. */
  spotlight: ArtworkSpotlightSpec;
  /** True when this artwork has its own physical overhead lamp + light cone (false for bottom row under a salon upper row). */
  hasOverheadLamp: boolean;
  /** True when this artwork occupies the cinema room's main cinemaScreen slot. */
  isCinemaScreen: boolean;
}

export interface CinemaScreenSpec {
  room: MuseumRoom;
  slot: MuseumSlot;
  artwork: MuseumArtwork | null;
  normal: [number, number];
  rotationYRad: number;
  /** 16:9 fitted screen dimensions strictly inside slot.maxWidth × slot.maxHeight. */
  screenWidth: number;
  screenHeight: number;
  bezelWidth: number;
  bezelHeight: number;
  bezelCenter: [number, number, number];
  screenCenter: [number, number, number];
  blurhashHex: string;
}

export interface BatchedArtworkStaticGeometry {
  /** Outer frame molding bars (grouped by roughness/metalness style buckets for realistic PBR). */
  frameBarsStandard: BoxInstanceSpec[];
  frameBarsMetallic: BoxInstanceSpec[];
  /** Mat / backing boards (also serve as BlurHash average-color backing when far away). */
  matBoards: BoxInstanceSpec[];
  /** Corner medallions for floral & ornate gold frames. */
  cornerAccents: BoxInstanceSpec[];
  /** Individual overhead spotlight fixture housings & mounting stems. */
  spotlightFixtures: BoxInstanceSpec[];
  /** Placed artworks (non-cinema wall artworks). */
  placedArtworks: PlacedArtworkSpec[];
  /** Cinema screen placement if the layout contains a cinema room / cinemaScreen slot. */
  cinemaScreen: CinemaScreenSpec | null;
  /** Set of slotIds rendered by ArtworkLayer (so GeneratedLayoutGeometry hides generic placeholders for them). */
  occupiedSlotIds: Set<string>;
}

/**
 * Classifies aspect ratio cleanly as portrait, landscape, or square.
 */
export function classifyAspectOrientation(
  mediaWidth: number,
  mediaHeight: number,
): "portrait" | "landscape" | "square" {
  const ratio = mediaWidth / Math.max(1, mediaHeight);
  if (Math.abs(ratio - 1) <= 0.06) return "square";
  return ratio > 1 ? "landscape" : "portrait";
}

/**
 * Fits an image/video of arbitrary pixel dimensions (portrait, landscape, or square)
 * inside a generated MuseumSlot while STRICTLY preserving original aspect ratio
 * and never exceeding slot.maxWidth × slot.maxHeight (safe for eye-level & salon 2-row slots).
 */
export function fitArtworkToSlot(
  slot: MuseumSlot,
  mediaWidth: number,
  mediaHeight: number,
  frameStyle: ResolvedFrameStyle,
): FittedArtworkDimensions {
  const safeW = Math.max(1, Number.isFinite(mediaWidth) ? mediaWidth : 1000);
  const safeH = Math.max(1, Number.isFinite(mediaHeight) ? mediaHeight : 1000);
  const aspectRatio = safeW / safeH;
  const orientation = classifyAspectOrientation(safeW, safeH);

  // Small safety margin inside the slot so adjacent salon/gallery frames never touch
  const slotPad = slot.special === "cinemaScreen" ? 0.04 : 0.06;
  const maxOuterW = Math.max(0.28, slot.maxWidth - slotPad);
  const maxOuterH = Math.max(0.28, slot.maxHeight - slotPad);

  // Scale borders down slightly on compact salon rows (maxHeight ~0.9m) so art remains prominent
  const compactScale = Math.min(1, maxOuterH / 1.15);
  const borderW = frameStyle.borderWidth * compactScale;
  const bottomBorderW = frameStyle.bottomBorderWidth * compactScale;
  const matMargin = frameStyle.matMargin * compactScale;
  const matBottomExtra = frameStyle.matBottomExtra * compactScale;

  const extraW = 2 * (borderW + matMargin);
  const extraH = borderW + bottomBorderW + 2 * matMargin + matBottomExtra;

  // Ensure available image box is always positive
  const availW = Math.max(0.16, maxOuterW - extraW);
  const availH = Math.max(0.16, maxOuterH - extraH);

  // Fit preserving exact aspect ratio without stretching
  let imageWidth: number;
  let imageHeight: number;
  if (availW / availH >= aspectRatio) {
    imageHeight = availH;
    imageWidth = imageHeight * aspectRatio;
  } else {
    imageWidth = availW;
    imageHeight = imageWidth / aspectRatio;
  }

  const matWidth = imageWidth + 2 * matMargin;
  const matHeight = imageHeight + 2 * matMargin + matBottomExtra;
  const outerWidth = matWidth + 2 * borderW;
  const outerHeight = matHeight + borderW + bottomBorderW;

  // Shift image slightly upward when Polaroid has a larger bottom chin
  const imageOffsetY = (matBottomExtra + (bottomBorderW - borderW)) * 0.5;

  return {
    imageWidth,
    imageHeight,
    matWidth,
    matHeight,
    outerWidth,
    outerHeight,
    imageOffsetY,
    aspectRatio,
    borderWidth: borderW,
    bottomBorderWidth: bottomBorderW,
    orientation,
  };
}

/**
 * Computes individual aimed gallery spotlight geometry for an artwork slot,
 * clamped safely inside the room's ceiling height so fixtures never poke outside.
 */
export function computeArtworkSpotlight(
  frameCenter: [number, number, number],
  normal: [number, number],
  outerHeight: number,
  roomHeight: number,
  spotColor = "#FFF6E8",
): ArtworkSpotlightSpec {
  const [fx, fy, fz] = frameCenter;
  const [nx, nz] = normal;

  const topOfFrameY = fy + outerHeight * 0.5;
  const desiredFixtureY = Math.min(roomHeight - 0.14, Math.max(topOfFrameY + 0.34, fy + 0.85));
  const fixtureY = Math.max(topOfFrameY + 0.12, desiredFixtureY);
  const fixtureOutset = 0.62;

  const fixturePosition: [number, number, number] = [
    fx + nx * fixtureOutset,
    fixtureY,
    fz + nz * fixtureOutset,
  ];
  const targetPosition: [number, number, number] = [fx, fy, fz];

  const dx = targetPosition[0] - fixturePosition[0];
  const dy = targetPosition[1] - fixturePosition[1];
  const dz = targetPosition[2] - fixturePosition[2];
  const coneLength = Math.max(0.25, Math.hypot(dx, dy, dz));
  // Bias cone slightly inward along wall normal & keep radius compact so beams never poke through shared walls
  const conePosition: [number, number, number] = [
    (fixturePosition[0] + targetPosition[0]) * 0.5 + nx * 0.14,
    (fixturePosition[1] + targetPosition[1]) * 0.5,
    (fixturePosition[2] + targetPosition[2]) * 0.5 + nz * 0.14,
  ];

  return {
    fixturePosition,
    targetPosition,
    conePosition,
    coneLength: coneLength * 0.88,
    coneRadius: Math.max(0.24, Math.min(0.46, outerHeight * 0.34)),
    color: spotColor,
  };
}

/**
 * Finds and builds the Cinema Room screen placement dynamically from any generated MuseumLayout.
 * Returns null if the layout has no cinema room / cinemaScreen slot.
 */
export function buildCinemaScreenPlacement(
  layout: MuseumLayout,
  artworks: readonly MuseumArtwork[],
): CinemaScreenSpec | null {
  const cinemaSlot = layout.slots.find((s) => s.special === "cinemaScreen");
  if (!cinemaSlot) return null;

  const room =
    layout.rooms.find((r) => r.id === cinemaSlot.roomId) ??
    layout.rooms.find((r) => r.kind === "cinema");
  if (!room) return null;

  // Prefer artwork explicitly bound to cinemaScreen slot; otherwise first video artwork in cinema room
  const directArtwork = artworks.find((a) => a.slotId === cinemaSlot.id) ?? null;
  const cinemaSlotIds = new Set(
    layout.slots.filter((s) => s.roomId === room.id && s.kind === "video").map((s) => s.id),
  );
  const fallbackVideo =
    directArtwork ??
    artworks.find((a) => a.media.kind === "video" && cinemaSlotIds.has(a.slotId)) ??
    artworks.find((a) => a.media.kind === "video") ??
    null;

  const aspect =
    fallbackVideo && fallbackVideo.media.height > 0
      ? fallbackVideo.media.width / fallbackVideo.media.height
      : 16 / 9;

  const bezelMargin = 0.09;
  const availW = Math.max(1.2, cinemaSlot.maxWidth - bezelMargin * 2);
  const availH = Math.max(0.7, cinemaSlot.maxHeight - bezelMargin * 2);

  let screenWidth: number;
  let screenHeight: number;
  if (availW / availH >= aspect) {
    screenHeight = availH;
    screenWidth = screenHeight * aspect;
  } else {
    screenWidth = availW;
    screenHeight = screenWidth / aspect;
  }

  const bezelWidth = screenWidth + bezelMargin * 2;
  const bezelHeight = screenHeight + bezelMargin * 2;
  const rotRad = cinemaSlot.rotationY * DEG_TO_RAD;
  const nx = Math.sin(rotRad);
  const nz = Math.cos(rotRad);

  const bezelDepth = 0.055;
  const bezelCenter: [number, number, number] = [
    cinemaSlot.position[0] + nx * (bezelDepth * 0.5 + 0.008),
    cinemaSlot.position[1],
    cinemaSlot.position[2] + nz * (bezelDepth * 0.5 + 0.008),
  ];
  const screenCenter: [number, number, number] = [
    cinemaSlot.position[0] + nx * (bezelDepth + 0.014),
    cinemaSlot.position[1],
    cinemaSlot.position[2] + nz * (bezelDepth + 0.014),
  ];

  return {
    room,
    slot: cinemaSlot,
    artwork: fallbackVideo,
    normal: [nx, nz],
    rotationYRad: rotRad,
    screenWidth,
    screenHeight,
    bezelWidth,
    bezelHeight,
    bezelCenter,
    screenCenter,
    blurhashHex: blurHashAverageHex(fallbackVideo?.media.blurhash, "#2A2238"),
  };
}

/**
 * Helper converting local frame coordinates (lx along frame X, ly along frame Y, lz along outward wall normal)
 * to world coordinates.
 */
function localToWorld(
  origin: [number, number, number],
  rotRad: number,
  lx: number,
  ly: number,
  lz: number,
): [number, number, number] {
  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);
  // Three.js Y-rotation maps local +X -> (cos, 0, -sin) and local +Z -> (sin, 0, cos)
  return [
    origin[0] + lx * cos + lz * sin,
    origin[1] + ly,
    origin[2] - lx * sin + lz * cos,
  ];
}

/**
 * Pure builder producing all placed artworks, cinema screen placement, and batched static
 * instanced geometry (4-bar frames, mats, floral/gold corner accents, overhead spotlights).
 */
export function buildArtworkSceneData(options: {
  layout: MuseumLayout;
  artworks: readonly MuseumArtwork[];
  themePack?: ThemePack | null;
  themeFrames?: readonly ThemeFrameEntry[];
  themeDefaultFrameId?: string;
  spotlightColor?: string;
}): BatchedArtworkStaticGeometry {
  const {
    layout,
    artworks,
    themePack,
    themeFrames,
    themeDefaultFrameId,
    spotlightColor = "#FFF6E8",
  } = options;

  const slotById = resolveClearArtworkSlots(layout, themePack);
  const roomById = new Map<string, MuseumRoom>();
  for (const room of layout.rooms) {
    roomById.set(room.id, room);
  }
  const salonRoomIds = new Set<string>();
  for (const slot of layout.slots) {
    if (slot.row === 1) salonRoomIds.add(slot.roomId);
  }

  const cinemaScreen = buildCinemaScreenPlacement(layout, artworks);
  const occupiedSlotIds = new Set<string>();
  if (cinemaScreen) {
    occupiedSlotIds.add(cinemaScreen.slot.id);
  }

  const frameBarsStandard: BoxInstanceSpec[] = [];
  const frameBarsMetallic: BoxInstanceSpec[] = [];
  const matBoards: BoxInstanceSpec[] = [];
  const cornerAccents: BoxInstanceSpec[] = [];
  const spotlightFixtures: BoxInstanceSpec[] = [];
  const placedArtworks: PlacedArtworkSpec[] = [];

  for (const artwork of artworks) {
    const slot = slotById.get(artwork.slotId);
    if (!slot) continue;
    // Cinema screen slot is rendered by the dedicated CinemaScreenSpec
    if (slot.special === "cinemaScreen") {
      occupiedSlotIds.add(slot.id);
      continue;
    }

    occupiedSlotIds.add(slot.id);
    const room = roomById.get(slot.roomId);
    const roomHeight = room?.height ?? 3.6;

    const frameStyle = resolvePackFrameStyle({
      artworkFrameStyleId: artwork.frameStyleId,
      artworkMatColor: artwork.matColor,
      themeFrames,
      themeDefaultFrameId,
    });

    const dimensions = fitArtworkToSlot(
      slot,
      artwork.media.width,
      artwork.media.height,
      frameStyle,
    );

    const rotRad = slot.rotationY * DEG_TO_RAD;
    const nx = Math.sin(rotRad);
    const nz = Math.cos(rotRad);
    const wallClearance = 0.008; // 8mm proud of wall surface -> zero z-fighting or wall clipping

    const frameCenter: [number, number, number] = [
      slot.position[0] + nx * (wallClearance + frameStyle.depth * 0.5),
      slot.position[1],
      slot.position[2] + nz * (wallClearance + frameStyle.depth * 0.5),
    ];

    const surfaceOutset = wallClearance + frameStyle.depth + 0.006;
    const surfaceCenter = localToWorld(
      slot.position,
      rotRad,
      0,
      dimensions.imageOffsetY,
      surfaceOutset,
    );

    const spotlight = computeArtworkSpotlight(
      frameCenter,
      [nx, nz],
      dimensions.outerHeight,
      roomHeight,
      spotlightColor,
    );

    const blurhashHex = blurHashAverageHex(artwork.media.blurhash, "#E8D2DA");
    const hasOverheadLamp = !(slot.row === 0 && salonRoomIds.has(slot.roomId));

    placedArtworks.push({
      artwork,
      slot,
      roomId: slot.roomId,
      roomHeight,
      frameStyle,
      dimensions,
      normal: [nx, nz],
      rotationYRad: rotRad,
      frameCenter,
      surfaceCenter,
      blurhashHex,
      spotlight,
      hasOverheadLamp,
      isCinemaScreen: false,
    });

    // Backing / mat board (sits flush behind artwork surface)
    const matDepth = Math.max(0.012, frameStyle.depth - 0.004);
    const matPos = localToWorld(
      slot.position,
      rotRad,
      0,
      0,
      wallClearance + matDepth * 0.5,
    );
    matBoards.push({
      position: matPos,
      rotationYRad: rotRad,
      scale: [
        frameStyle.hasOuterBars ? dimensions.matWidth + 0.008 : dimensions.outerWidth,
        frameStyle.hasOuterBars ? dimensions.matHeight + 0.008 : dimensions.outerHeight,
        matDepth,
      ],
      color: frameStyle.hasOuterBars ? frameStyle.matColor : blurhashHex,
    });

    // 4-bar frame molding (top, bottom, left, right) so each style reads authentically in 3D
    if (frameStyle.hasOuterBars && dimensions.borderWidth > 0.001) {
      const targetBucket =
        frameStyle.metalness >= 0.35 ? frameBarsMetallic : frameBarsStandard;
      const bw = dimensions.borderWidth;
      const bbw = dimensions.bottomBorderWidth;
      const ow = dimensions.outerWidth;
      const oh = dimensions.outerHeight;
      const barZ = wallClearance + frameStyle.depth * 0.5 + 0.002;

      // Top bar
      targetBucket.push({
        position: localToWorld(slot.position, rotRad, 0, oh * 0.5 - bw * 0.5, barZ),
        rotationYRad: rotRad,
        scale: [ow, bw, frameStyle.depth],
        color: frameStyle.frameColor,
      });
      // Bottom bar
      targetBucket.push({
        position: localToWorld(slot.position, rotRad, 0, -oh * 0.5 + bbw * 0.5, barZ),
        rotationYRad: rotRad,
        scale: [ow, bbw, frameStyle.depth],
        color: frameStyle.frameColor,
      });
      // Left & Right side bars
      const sideH = Math.max(0.05, oh - bw - bbw);
      const sideCenterY = (bbw - bw) * 0.5;
      targetBucket.push(
        {
          position: localToWorld(slot.position, rotRad, -ow * 0.5 + bw * 0.5, sideCenterY, barZ),
          rotationYRad: rotRad,
          scale: [bw, sideH, frameStyle.depth],
          color: frameStyle.frameColor,
        },
        {
          position: localToWorld(slot.position, rotRad, ow * 0.5 - bw * 0.5, sideCenterY, barZ),
          rotationYRad: rotRad,
          scale: [bw, sideH, frameStyle.depth],
          color: frameStyle.frameColor,
        },
      );

      // Decorative corner medallions for floral & ornate gold styles
      if (frameStyle.cornerStyle !== "none") {
        const accentColor = frameStyle.accentColor ?? "#F9D6E2";
        const cSize = Math.max(0.04, bw * 1.18);
        const cornerZ = barZ + frameStyle.depth * 0.5 + 0.004;
        const cx = ow * 0.5 - bw * 0.45;
        const cyTop = oh * 0.5 - bw * 0.45;
        const cyBot = -oh * 0.5 + bbw * 0.45;
        for (const [lx, ly] of [
          [-cx, cyTop],
          [cx, cyTop],
          [-cx, cyBot],
          [cx, cyBot],
        ] as const) {
          cornerAccents.push({
            position: localToWorld(slot.position, rotRad, lx, ly, cornerZ),
            rotationYRad: rotRad,
            scale: [cSize, cSize, 0.012],
            color: accentColor,
          });
        }
      }
    }

    // Individual overhead spotlight fixture (arm + lamp head) aimed down at each artwork.
    // On salon double-row rooms (where row 1 sits directly above row 0), mount the fixture
    // above the upper row so no lamp arm protrudes into the narrow gap between rows.
    if (hasOverheadLamp) {
      const fixtureY = spotlight.fixturePosition[1];
      const armOutset = 0.31;
      const armPos = localToWorld(slot.position, rotRad, 0, fixtureY - slot.position[1], armOutset);
      spotlightFixtures.push(
        // Wall mounting arm
        {
          position: armPos,
          rotationYRad: rotRad,
          scale: [0.028, 0.024, 0.62],
          color: "#52464E",
        },
        // Lamp canister head
        {
          position: spotlight.fixturePosition,
          rotationYRad: rotRad,
          scale: [0.085, 0.065, 0.11],
          color: "#3A3037",
        },
        // Warm glowing bulb lens face
        {
          position: [
            spotlight.fixturePosition[0] - nx * 0.03,
            spotlight.fixturePosition[1] - 0.036,
            spotlight.fixturePosition[2] - nz * 0.03,
          ],
          rotationYRad: rotRad,
          scale: [0.062, 0.014, 0.062],
          color: spotlightColor,
        },
      );
    }
  }

  return {
    frameBarsStandard,
    frameBarsMetallic,
    matBoards,
    cornerAccents,
    spotlightFixtures,
    placedArtworks,
    cinemaScreen,
    occupiedSlotIds,
  };
}

export function getFrameStyleKeysPresent(placed: readonly PlacedArtworkSpec[]): FrameStyleKey[] {
  const seen = new Set<FrameStyleKey>();
  for (const p of placed) {
    seen.add(p.frameStyle.key);
  }
  return Array.from(seen);
}
