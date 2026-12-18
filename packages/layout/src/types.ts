import type {
  LayoutShape,
  LayoutTier,
  LocalizedText,
  MuseumLayout,
  RoomKind,
  ThemePack,
} from "@our-museum/shared";

export const GENERATOR_VERSION = "0.2.0";

export const WALL_THICKNESS = 0.24;
export const DOOR_WIDTH = 2.0;
export const DOOR_HEIGHT = 2.6;
export const CORNER_CLEARANCE = 0.8;
export const SLOT_DOOR_MARGIN = 0.4;
export const SLOT_VIEWING_CLEARANCE = 1.5;
export const PLAYER_CAPSULE_RADIUS = 0.34;
export const OCCUPANCY_GRID_CELL = 0.2;

export const MIN_SALON_ROOM_HEIGHT = 3.2;
export const SALON_SLOT_HEIGHT = 0.9;
export const SALON_ROW_0_Y = 0.95; // bottom = 0.50m (>= 0.45m), top = 1.40m
export const SALON_ROW_1_Y = 1.95; // bottom = 1.50m (gap = 0.10m), top = 2.40m (<= 3.2 - 0.80m)

export const STANDARD_MAX_HOPS = 5;
export const STANDARD_MAX_WALK_DIST_M = 90;
export const CAMPUS_MAX_HOPS = 6;
export const CAMPUS_MAX_WALK_DIST_M = 140;

export const MAX_PHOTO_COUNT = 500;
export const MAX_VIDEO_COUNT = 100;
export const MAX_TEXT_WALL_COUNT = 200;

export type SupportedLayoutShape = "single" | "corridor" | "loop" | "hubSpoke" | "grid";

export type LayoutErrorCode =
  | "INVALID_INPUT"
  | "INVALID_VIDEO_CONFIG"
  | "TOO_MANY_ITEMS"
  | "LAYOUT_INFEASIBLE";

export class LayoutGenerationError extends Error {
  readonly code: LayoutErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: LayoutErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "LayoutGenerationError";
    this.code = code;
    this.details = details;
  }
}

export interface LayoutGeneratorInputs {
  photoCount: number;
  videosEnabled: boolean;
  videoCount: number;
  /** Optional; when omitted defaults to Math.max(2, Math.ceil((photoCount + videoCount) * 0.1)) */
  textWallCount?: number;
}

export type ThemeLayoutPreferences = ThemePack["layoutPreferences"];

export interface LayoutGeneratorOptions {
  /** Force salon double-row on/off when roomHeight >= 3.2 m; defaults to automatic for dense tiers. */
  salonMode?: boolean;
  /** Theme prop ID for rest benches (e.g. "prop_bench"). Omit to emit zero props/bench colliders. */
  benchPropId?: string;
}

export interface NormalizedInputs {
  photoCount: number;
  videosEnabled: boolean;
  videoCount: number;
  textWallCount: number;
  /** photoCount + videoCount — strictly controls tier classification and hop/walk caps */
  mediaItemCount: number;
  /** Required dedicated slots: images + videos (+ cinemaScreen) + textWalls + 3 special text slots */
  requiredImageSlots: number;
  requiredVideoSlots: number;
  requiredTextSlots: number;
  totalRequiredSlots: number;
  tier: LayoutTier;
  maxHopsCap: number;
  maxWalkDistCapM: number;
}

export interface RoomRectSpec {
  id: string;
  kind: RoomKind;
  name: LocalizedText;
  /** Axis-aligned rectangle bounds in world XZ (meters) */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  height: number;
  /** True when cozy tier merges Lobby + Main Hall into a single "lobby" room */
  mergedMainHall?: boolean;
  /** True when salon double-row hanging is active for this room */
  salonRows: 1 | 2;
  /** Walking tour ordering priority */
  tourOrder: number;
}

export interface DoorSpec {
  id: string;
  roomA: string;
  roomB: string;
  /** Center position in world XZ */
  x: number;
  z: number;
  /** "vertical" means wall runs along Z (x constant); "horizontal" means wall runs along X (z constant) */
  axis: "vertical" | "horizontal";
  width: number;
  height: number;
  style: "open" | "arch";
}

export interface LayoutStats {
  tier: LayoutTier;
  shape: LayoutShape;
  roomCount: number;
  wallCount: number;
  doorCount: number;
  colliderCount: number;
  propCount: number;
  slotCount: number;
  slotsByKind: {
    image: number;
    video: number;
    text: number;
    any: number;
  };
  floorAreaM2: number;
  totalWallLengthM: number;
  maxHopsFromLobby: number;
  trueWalkPathM: number;
  salonEnabled: boolean;
  allRoomsReachable: boolean;
  allRoomsPhysicallyReachable: boolean;
  allSlotsReachable: boolean;
}

export interface LayoutGenerationResult {
  layout: MuseumLayout;
  stats: LayoutStats;
}
