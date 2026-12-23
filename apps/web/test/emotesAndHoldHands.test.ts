import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { MUSEUM_EMOTE_DURATIONS_MS } from "@our-museum/shared";
import { createEmptyAvatarBoneRefs } from "../src/avatar/AvatarFigure.js";
import { getAvatarProportions } from "../src/avatar/avatarGeometry.js";
import {
  applyAvatarPoseToBones,
  applyHoldHandsArmReach,
  createEmoteBoneOverlay,
  evaluateEmotePose,
  findNearbyBench,
  hasClearLineOfSight,
  updateInstancedHeartParticles,
} from "../src/avatar/emoteAnimations.js";

describe("Phase 9 Emote Animations, Bench Sit, LOS & Hold Hands Pose (Section 8)", () => {
  it("evaluates all 5 prescribed emotes with exact durations, motions, and local/remote parity", () => {
    expect(MUSEUM_EMOTE_DURATIONS_MS).toEqual({
      wave: 2200,
      heart: 2400,
      happy: 1600,
      dance: 12000,
      sit: 0,
    });

    const a = createEmoteBoneOverlay();
    const b = createEmoteBoneOverlay();

    // Wave (2.2 s): right arm raises ~140°, forearm swings ±25°, head tilts 6°
    expect(evaluateEmotePose("wave", 0.9, 0, false, a)).toBe(true);
    expect(evaluateEmotePose("wave", 0.9, 0, false, b)).toBe(true);
    expect(a).toEqual(b); // Bit-for-bit local/remote parity
    expect(Math.abs(a.upperArmRX)).toBeGreaterThan(2.1); // ~140 deg = 2.44 rad
    expect(Math.abs(a.headRotZ)).toBeGreaterThan(0.08); // ~6 deg = 0.105 rad
    expect(evaluateEmotePose("wave", 2.25, 0, false, a)).toBe(false);

    // Heart (2.4 s): both arms meet at chest, chest leans 5°, heart particles rise
    expect(evaluateEmotePose("heart", 1.2, 0, false, a)).toBe(true);
    expect(a.chestRotX).toBeGreaterThan(0.05); // ~5 deg = 0.087 rad
    expect(a.upperArmLX).toBeLessThan(-0.8);
    expect(a.upperArmRX).toBeLessThan(-0.8);
    expect(a.heartEffectProgress).toBeGreaterThan(0.4);
    expect(evaluateEmotePose("heart", 2.45, 0, false, a)).toBe(false);

    // Legacy Happy (1.6 s): two 6 cm hops, arms lift to 60°, head lifts
    expect(evaluateEmotePose("happy", 0.44, 0, false, a)).toBe(true);
    expect(a.hipsOffsetY).toBeGreaterThan(0.045); // ~0.06 m hop peak
    expect(a.hipsOffsetY).toBeLessThanOrEqual(0.061);
    expect(Math.abs(a.upperArmLX)).toBeGreaterThan(0.8); // ~60 deg = 1.047 rad
    expect(a.headRotX).toBeLessThan(-0.08);
    expect(evaluateEmotePose("happy", 1.65, 0, false, a)).toBe(false);

    // Dance (100 BPM = 0.6 s/beat, max 12 s): hips sway ±8 cm, stops cleanly at 12 s
    expect(evaluateEmotePose("dance", 0.3, 0, false, a)).toBe(true); // sin(pi/2) = 1
    expect(Math.abs(a.hipsOffsetX)).toBeCloseTo(0.08, 2);
    expect(evaluateEmotePose("dance", 12.05, 0, false, a)).toBe(false);

    // Sit (continuous): hips lower 0.45 m, bench vs floor cross-legged, 350 ms stand-up fades to 0
    expect(evaluateEmotePose("sit", 5.0, 0, true, a)).toBe(true);
    expect(a.hipsOffsetY).toBeCloseTo(-0.45, 3);
    expect(a.thighLX).toBeCloseTo(-Math.PI / 2, 2);
    expect(a.thighLY).toBe(0); // Straight knees on bench

    expect(evaluateEmotePose("sit", 5.0, 0, false, b)).toBe(true);
    expect(b.hipsOffsetY).toBeCloseTo(-0.45, 3);
    expect(Math.abs(b.thighLY)).toBeGreaterThan(0.3); // Cross-legged splay on floor

    // Stand-up blend at progress 0.5 halves weight; progress 1.0 ends sit cleanly
    expect(evaluateEmotePose("sit", 5.0, 0.5, false, a)).toBe(true);
    expect(a.weight).toBeCloseTo(0.5, 2);
    expect(evaluateEmotePose("sit", 5.0, 1.0, false, a)).toBe(false);
  });

  it("detects nearby benches within 0.6 m and checks clear line-of-sight honoring doorways", () => {
    const benches = [{ x: 3.0, z: 2.0, rotY: 0 }];
    expect(findNearbyBench(3.3, 2.2, benches)).not.toBeNull(); // 0.36 m <= 0.6 m
    expect(findNearbyBench(4.0, 2.0, benches)).toBeNull(); // 1.0 m > 0.6 m

    const walls = [
      {
        id: "w1",
        level: 0,
        roomIds: ["r1"],
        start: [0, 0] as [number, number],
        end: [0, 10] as [number, number],
        height: 4,
        thickness: 0.2,
      },
    ];
    // Blocked by solid wall
    expect(hasClearLineOfSight(-1, 5, 1, 5, walls, [])).toBe(false);
    // Allowed through doorway at [0, 0, 5] width 1.6 m
    const doors = [
      {
        id: "d1",
        position: [0, 0, 5] as [number, number, number],
        width: 1.6,
        height: 2.6,
        rotationY: 90,
        roomIds: ["r1", "r2"] as [string, string],
        style: "open" as const,
      },
    ];
    expect(hasClearLineOfSight(-1, 5, 1, 5, walls, doors)).toBe(true);
    // Still blocked away from doorway
    expect(hasClearLineOfSight(-1, 2, 1, 2, walls, doors)).toBe(false);
  });

  it("reaches the nearer arm toward shared midpoint when holding hands and updates 3 instanced heart meshes", () => {
    const bones = createEmptyAvatarBoneRefs();
    bones.hips = new THREE.Group();
    bones.spine = new THREE.Group();
    bones.chest = new THREE.Group();
    bones.head = new THREE.Group();
    bones.upperArmL = new THREE.Group();
    bones.forearmL = new THREE.Group();
    bones.upperArmR = new THREE.Group();
    bones.forearmR = new THREE.Group();
    bones.thighL = new THREE.Group();
    bones.shinL = new THREE.Group();
    bones.thighR = new THREE.Group();
    bones.shinR = new THREE.Group();

    const props = getAvatarProportions("female");
    const overlay = createEmoteBoneOverlay();
    applyAvatarPoseToBones(
      bones,
      props,
      {
        torsoBobY: 0,
        torsoLeanX: 0,
        headTiltZ: 0,
        leftArmRotX: 0,
        rightArmRotX: 0,
        leftLegRotX: 0,
        rightLegRotX: 0,
      },
      overlay,
    );

    // Partner standing 1.0 m to avatar's right (+X when facing +Z) -> right arm reaches
    applyHoldHandsArmReach(bones, props, 0, 0, 0, 0, 1.0, 0, 0.2);
    expect(Math.abs(bones.upperArmR.rotation.z)).toBeGreaterThan(0.2);
    expect(bones.forearmR.rotation.x).toBeLessThan(-0.15);
    expect(bones.upperArmL.rotation.z).toBe(0);

    // 3 instanced #8E2F2F heart meshes toggle visibility cleanly and rise
    const heartGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const heartMat = new THREE.MeshBasicMaterial({ color: "#8E2F2F" });
    const inst = new THREE.InstancedMesh(heartGeo, heartMat, 3);
    updateInstancedHeartParticles(inst, 0, 1.15);
    expect(inst.visible).toBe(false);
    updateInstancedHeartParticles(inst, 0.5, 1.15);
    expect(inst.visible).toBe(true);
    updateInstancedHeartParticles(inst, 1.0, 1.15);
    expect(inst.visible).toBe(false);
    heartGeo.dispose();
    heartMat.dispose();
  });
});
