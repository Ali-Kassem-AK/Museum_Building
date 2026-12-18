import { LayoutSchema, type MuseumLayout } from "@our-museum/shared";
import { buildLayoutGeometry } from "./geometry.js";
import {
  normalizeThemePrefs,
  planRoomProgram,
  resolveCandidateShapes,
  validateAndNormalizeInputs,
  type RoomProgram,
} from "./planner.js";
import { createRng, snapGrid } from "./prng.js";
import { buildShapeRooms } from "./shapes.js";
import {
  LayoutGenerationError,
  MIN_SALON_ROOM_HEIGHT,
  type LayoutGenerationResult,
  type LayoutGeneratorInputs,
  type LayoutGeneratorOptions,
  type SupportedLayoutShape,
  type ThemeLayoutPreferences,
} from "./types.js";
import { computeLayoutStats, verifyLayoutReachability } from "./verify.js";

export * from "./types.js";
export * from "./prng.js";
export * from "./names.js";
export * from "./planner.js";
export * from "./shapes.js";
export * from "./geometry.js";
export * from "./verify.js";
export * from "./svg.js";

interface AttemptFailure {
  shape: SupportedLayoutShape;
  salonRows: 1 | 2;
  reason: string;
  hops?: number;
  walkDistM?: number;
}

/**
 * Generates a deterministic MuseumLayout together with computed reachability & geometry statistics.
 * Enforces all Phase 2 supervisor invariants and caps based strictly on mediaItemCount (photoCount + videoCount):
 * - Up to 200 media items: max 5 door hops and 90 m true occupancy-grid walking path.
 * - Over 200 media items (campus): max 6 door hops and 140 m true occupancy-grid walking path (supervisor-approved).
 * - Throws LayoutGenerationError("LAYOUT_INFEASIBLE") if no candidate satisfies the caps.
 */
export function generateLayoutWithStats(
  inputs: LayoutGeneratorInputs,
  themeLayoutPrefs: Partial<ThemeLayoutPreferences> | undefined,
  seed: number | string,
  options?: LayoutGeneratorOptions,
): LayoutGenerationResult {
  const norm = validateAndNormalizeInputs(inputs);
  const prefs = normalizeThemePrefs(themeLayoutPrefs);
  const candidateShapes = resolveCandidateShapes(norm.tier, prefs.preferredShapes);
  const canUseSalon = prefs.roomHeight >= MIN_SALON_ROOM_HEIGHT && options?.salonMode !== false;

  const failures: AttemptFailure[] = [];

  for (const shape of candidateShapes) {
    // First try default salon setting; if caps fail and salon is permitted, retry with salon enabled
    const salonModes: boolean[] = [false];
    if (canUseSalon && options?.salonMode !== false) {
      salonModes.push(true);
    }

    for (const forceSalon of salonModes) {
      const baseProgram = planRoomProgram(norm, prefs, shape, options, forceSalon);
      // Skip duplicate second pass if base program already used salon
      if (forceSalon && baseProgram.salonRows === 2 && salonModes.length > 1) {
        const defaultProg = planRoomProgram(norm, prefs, shape, options, false);
        if (defaultProg.salonRows === 2) continue;
      }

      // Allow up to 4 capacity-adjustment iterations if real wall segmentation was slightly tighter than estimate
      let program: RoomProgram = { ...baseProgram };
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const rng = createRng(`${String(seed)}:${shape}:${program.salonRows}:${attempt}`);
        const { rooms, doors } = buildShapeRooms(program, prefs.roomHeight, rng);

        if (rooms.length > 120) {
          failures.push({
            shape,
            salonRows: program.salonRows,
            reason: `room count ${rooms.length} exceeds schema max 120`,
          });
          break;
        }

        const geom = buildLayoutGeometry(
          rooms,
          doors,
          norm,
          prefs,
          program.shape,
          seed,
          options,
        );

        // If wall slots fell short of requirements, grow rooms (up to 18m) or add galleries/cinemas and retry
        if (
          geom.missingImageSlots > 0 ||
          geom.missingVideoSlots > 0 ||
          geom.missingTextSlots > 0
        ) {
          if (program.mergedCozyLobby) {
            program = {
              ...program,
              lobbySize: [
                snapGrid(Math.min(18, program.lobbySize[0] + 1.6)),
                snapGrid(Math.min(16, program.lobbySize[1] + 1.2)),
              ],
            };
            continue;
          }

          let nextGalleryCount = program.galleryCount;
          let nextCinemaCount = program.cinemaCount;
          let nextGallerySize: [number, number] = [...program.gallerySize];
          let nextHallSize: [number, number] = [...program.hallSize];
          let nextCinemaSize: [number, number] = [...program.cinemaSize];

          if (geom.missingVideoSlots > 0) {
            if (nextCinemaSize[0] < 18) {
              nextCinemaSize = [
                snapGrid(Math.min(18, nextCinemaSize[0] + 2.0)),
                snapGrid(Math.min(14, nextCinemaSize[1] + 1.6)),
              ];
            } else {
              nextCinemaCount += Math.max(1, Math.ceil(geom.missingVideoSlots / 10));
            }
          }

          if (geom.missingImageSlots > 0 || geom.missingTextSlots > 0) {
            const missingNonVideo = geom.missingImageSlots + geom.missingTextSlots;
            if (nextGallerySize[0] < 18 || nextGallerySize[1] < 16) {
              nextGallerySize = [
                snapGrid(Math.min(18, nextGallerySize[0] + 2.0)),
                snapGrid(Math.min(18, nextGallerySize[1] + 2.0)),
              ];
              nextHallSize = [
                snapGrid(Math.min(18, Math.max(nextHallSize[0], nextGallerySize[0]))),
                snapGrid(Math.min(18, Math.max(nextHallSize[1], nextGallerySize[1]))),
              ];
            } else {
              const approxPerRoom = Math.max(8, 12 * program.salonRows);
              nextGalleryCount += Math.max(1, Math.ceil(missingNonVideo / approxPerRoom));
            }
          }

          program = {
            ...program,
            galleryCount: nextGalleryCount,
            cinemaCount: nextCinemaCount,
            gallerySize: nextGallerySize,
            hallSize: nextHallSize,
            cinemaSize: nextCinemaSize,
          };
          continue;
        }

        // Verify reachability and exact occupancy-grid walking path
        const reach = verifyLayoutReachability(geom.layout);
        if (
          !reach.allRoomsReachable ||
          !reach.allRoomsPhysicallyReachable ||
          !reach.hostSpawnReachable ||
          !reach.guestSpawnReachable ||
          !reach.allSlotsReachable
        ) {
          failures.push({
            shape,
            salonRows: program.salonRows,
            reason: `reachability failed (graphRooms=${reach.allRoomsReachable}, physicalRooms=${reach.allRoomsPhysicallyReachable}, host=${reach.hostSpawnReachable}, guest=${reach.guestSpawnReachable}, unreachableSlots=${reach.unreachableSlotIds.length})`,
            hops: reach.maxHopsFromLobby,
            walkDistM: reach.trueWalkPathM,
          });
          break;
        }

        // Enforce strict tier hop and true-walk-distance caps (NEVER silently exceed)
        if (
          reach.maxHopsFromLobby > norm.maxHopsCap ||
          reach.trueWalkPathM > norm.maxWalkDistCapM
        ) {
          failures.push({
            shape,
            salonRows: program.salonRows,
            reason: `exceeds cap (hops=${reach.maxHopsFromLobby}/${norm.maxHopsCap}, walk=${reach.trueWalkPathM}m/${norm.maxWalkDistCapM}m)`,
            hops: reach.maxHopsFromLobby,
            walkDistM: reach.trueWalkPathM,
          });
          break;
        }

        // Validate against shared Zod MuseumLayout schema
        const parsed = LayoutSchema.parse(geom.layout);
        const stats = computeLayoutStats(parsed, reach);
        return { layout: parsed, stats };
      }
    }
  }

  const last = failures[failures.length - 1];
  throw new LayoutGenerationError(
    "LAYOUT_INFEASIBLE",
    `Cannot generate a feasible ${norm.tier} museum layout within caps (max ${norm.maxHopsCap} hops, ${norm.maxWalkDistCapM} m true walk path) for ${norm.photoCount} photos, ${norm.videoCount} videos, ${norm.textWallCount} text walls, spacing=${prefs.wallSpacingPerArtwork}m, roomHeight=${prefs.roomHeight}m.${last ? ` Last attempt (${last.shape}): ${last.reason}.` : ""}`,
    {
      tier: norm.tier,
      mediaItemCount: norm.mediaItemCount,
      totalRequiredSlots: norm.totalRequiredSlots,
      maxHopsCap: norm.maxHopsCap,
      maxWalkDistCapM: norm.maxWalkDistCapM,
      wallSpacingPerArtwork: prefs.wallSpacingPerArtwork,
      roomHeight: prefs.roomHeight,
      attempts: failures,
    },
  );
}

/**
 * Pure, deterministic museum layout generator.
 * Same (inputs, themeLayoutPrefs, seed, options) always produces byte-identical JSON.
 */
export function generateLayout(
  inputs: LayoutGeneratorInputs,
  themeLayoutPrefs: Partial<ThemeLayoutPreferences> | undefined,
  seed: number | string,
  options?: LayoutGeneratorOptions,
): MuseumLayout {
  return generateLayoutWithStats(inputs, themeLayoutPrefs, seed, options).layout;
}
