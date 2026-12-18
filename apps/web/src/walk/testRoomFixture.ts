import type { MuseumCollider } from "@our-museum/shared";

export interface TestRoomVisualArt {
  id: string;
  position: [number, number, number];
  rotationYDeg: number;
  width: number;
  height: number;
  accentColor: string;
  backingColor: string;
}

export interface TestRoomFixture {
  id: string;
  ceilingHeight: number;
  spawn: {
    x: number;
    z: number;
    yawRad: number;
  };
  /** All static colliders conforming 1:1 to @our-museum/shared ColliderSchema (rotationY in degrees). */
  colliders: MuseumCollider[];
  /** Visual wall colliders (subset of colliders excluding invisible/ceiling helpers if desired). */
  wallColliders: MuseumCollider[];
  /** Prop colliders (bench, rotated pedestal). */
  propColliders: MuseumCollider[];
  /** Ceiling colliders so the third-person spring-arm camera never clips upward. */
  ceilingColliders: MuseumCollider[];
  /** Decorative placeholder frames so the room feels like a cozy gallery (low draw calls). */
  frames: TestRoomVisualArt[];
}

const WALL_HEIGHT = 3.8;
const WALL_THICKNESS = 0.24;

const wallColliders: MuseumCollider[] = [
  // Main Gallery Hall perimeter: x in [-6, 6], z in [-4.5, 4.5]
  {
    id: "c_main_north",
    type: "box",
    center: [0, WALL_HEIGHT / 2, -4.5],
    size: [WALL_THICKNESS, WALL_HEIGHT, 12.24],
    rotationY: 90,
  },
  {
    id: "c_main_south",
    type: "box",
    center: [0, WALL_HEIGHT / 2, 4.5],
    size: [WALL_THICKNESS, WALL_HEIGHT, 12.24],
    rotationY: 90,
  },
  {
    id: "c_main_west",
    type: "box",
    center: [-6, WALL_HEIGHT / 2, 0],
    size: [WALL_THICKNESS, WALL_HEIGHT, 9.24],
    rotationY: 0,
  },

  // Divider wall at x = 6 with a 2.2 m wide open doorway (z in [-1.1, +1.1], arch height 2.6 m)
  {
    id: "c_door_jamb_north",
    type: "box",
    center: [6, WALL_HEIGHT / 2, -2.8],
    size: [WALL_THICKNESS, WALL_HEIGHT, 3.4],
    rotationY: 0,
  },
  {
    id: "c_door_jamb_south",
    type: "box",
    center: [6, WALL_HEIGHT / 2, 2.8],
    size: [WALL_THICKNESS, WALL_HEIGHT, 3.4],
    rotationY: 0,
  },
  {
    id: "c_door_lintel",
    type: "box",
    center: [6, 3.2, 0],
    size: [WALL_THICKNESS, 1.2, 2.2],
    rotationY: 0,
  },

  // Side Alcove / Lounge perimeter: x in [6, 12], z in [-3.5, 3.5]
  {
    id: "c_alcove_north",
    type: "box",
    center: [9, WALL_HEIGHT / 2, -3.5],
    size: [WALL_THICKNESS, WALL_HEIGHT, 6.24],
    rotationY: 90,
  },
  {
    id: "c_alcove_south",
    type: "box",
    center: [9, WALL_HEIGHT / 2, 3.5],
    size: [WALL_THICKNESS, WALL_HEIGHT, 6.24],
    rotationY: 90,
  },
  {
    id: "c_alcove_east",
    type: "box",
    center: [12, WALL_HEIGHT / 2, 0],
    size: [WALL_THICKNESS, WALL_HEIGHT, 7.24],
    rotationY: 0,
  },

  // Rotated interior gallery partition (32 degrees) to test rotated-wall sliding & camera avoidance
  {
    id: "c_angled_partition",
    type: "box",
    center: [-2.1, 1.5, -1.1],
    size: [WALL_THICKNESS, 3.0, 2.8],
    rotationY: 32,
  },
];

const propColliders: MuseumCollider[] = [
  // Cozy wooden gallery bench in main hall
  {
    id: "c_bench_main",
    type: "box",
    center: [1.8, 0.28, 2.3],
    size: [2.0, 0.56, 0.72],
    rotationY: 0,
  },
  // 45-degree rotated central sculpture plinth in the side alcove
  {
    id: "c_alcove_plinth",
    type: "box",
    center: [9.2, 0.65, 0],
    size: [0.9, 1.3, 0.9],
    rotationY: 45,
  },
];

const ceilingColliders: MuseumCollider[] = [
  {
    id: "c_ceiling_main",
    type: "box",
    center: [0, WALL_HEIGHT + 0.12, 0],
    size: [12.4, 0.24, 9.4],
    rotationY: 0,
  },
  {
    id: "c_ceiling_alcove",
    type: "box",
    center: [9, WALL_HEIGHT + 0.12, 0],
    size: [6.4, 0.24, 7.4],
    rotationY: 0,
  },
];

const frames: TestRoomVisualArt[] = [
  {
    id: "art_north_1",
    position: [-3.4, 1.7, -4.34],
    rotationYDeg: 0,
    width: 1.5,
    height: 1.1,
    accentColor: "#F4A6B7",
    backingColor: "#FFE5EC",
  },
  {
    id: "art_north_2",
    position: [0.2, 1.7, -4.34],
    rotationYDeg: 0,
    width: 1.7,
    height: 1.15,
    accentColor: "#90CAF9",
    backingColor: "#E3F2FD",
  },
  {
    id: "art_north_3",
    position: [3.6, 1.7, -4.34],
    rotationYDeg: 0,
    width: 1.3,
    height: 1.3,
    accentColor: "#FFCC80",
    backingColor: "#FFF3E0",
  },
  {
    id: "art_west_1",
    position: [-5.84, 1.7, -1.6],
    rotationYDeg: 90,
    width: 1.4,
    height: 1.05,
    accentColor: "#CE93D8",
    backingColor: "#F3E5F5",
  },
  {
    id: "art_west_2",
    position: [-5.84, 1.7, 1.8],
    rotationYDeg: 90,
    width: 1.2,
    height: 1.2,
    accentColor: "#A5D6A7",
    backingColor: "#E8F5E9",
  },
  {
    id: "art_alcove_east",
    position: [11.84, 1.7, 0],
    rotationYDeg: -90,
    width: 1.9,
    height: 1.25,
    accentColor: "#E86A8A",
    backingColor: "#FFE8EF",
  },
];

export const PHASE1_TEST_ROOM: TestRoomFixture = {
  id: "phase1-test-gallery",
  ceilingHeight: WALL_HEIGHT,
  spawn: {
    x: 0.4,
    z: 0.6,
    yawRad: 0, // Facing -Z (north gallery wall, doorway to right, angled partition to left)
  },
  colliders: [...wallColliders, ...propColliders, ...ceilingColliders],
  wallColliders,
  propColliders,
  ceilingColliders,
  frames,
};
