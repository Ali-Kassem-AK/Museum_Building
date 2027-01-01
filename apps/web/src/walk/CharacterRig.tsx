import { type MutableRefObject, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import {
  resolveAvatarAppearance,
  type MuseumEmoteId,
  type ResolvedAvatarAppearance,
} from "@our-museum/shared";
import {
  AvatarFigure,
  createEmptyAvatarBoneRefs,
  type AvatarBoneRefs,
} from "../avatar/AvatarFigure.js";
import { getAvatarProportions } from "../avatar/avatarGeometry.js";
import {
  applyAvatarPoseToBones,
  applyHoldHandsArmReach,
  createEmoteBoneOverlay,
  evaluateEmotePose,
  findNearbyBench,
  updateInstancedHeartParticles,
} from "../avatar/emoteAnimations.js";
import type { BenchSeatSpec } from "../themes/kit/props.js";
import type { CharacterPose } from "./characterAnimation.js";
import type { CharacterBase, WalkStepSnapshot } from "./walkController.js";

export interface LocalEmotePlaybackState {
  emoteId: MuseumEmoteId | null;
  startedAtMs: number;
  standUpProgress: number;
}

export interface HoldHandsPoseContext {
  holding: boolean;
  partnerX: number;
  partnerY: number;
  partnerZ: number;
}

/**
 * Local player 3D character rig backed by the single shared `AvatarFigure` builder.
 * Driven strictly via refs inside `useFrame` (zero allocations, zero React re-renders per frame).
 */
export function CharacterRig({
  base,
  appearance,
  useLambert = false,
  walkStateRef,
  animPoseRef,
  localEmoteRef,
  holdPoseRef,
  benchesRef,
  forceVisibleRef,
  syncRef,
}: {
  base: CharacterBase;
  appearance?: ResolvedAvatarAppearance;
  useLambert?: boolean;
  walkStateRef: MutableRefObject<WalkStepSnapshot>;
  animPoseRef: MutableRefObject<CharacterPose>;
  localEmoteRef?: MutableRefObject<LocalEmotePlaybackState>;
  holdPoseRef?: MutableRefObject<HoldHandsPoseContext>;
  benchesRef?: MutableRefObject<readonly BenchSeatSpec[]>;
  forceVisibleRef?: MutableRefObject<boolean>;
  /** When provided, parent `WalkRigLoop` invokes `syncRef.current()` immediately after stepping
   *  `WalkController` & `CharacterAnimator` in the exact same frame (eliminating 1-frame lag). */
  syncRef?: MutableRefObject<(() => void) | null>;
}) {
  const boneRefs = useRef<AvatarBoneRefs>(createEmptyAvatarBoneRefs());
  const heartParticlesRef = useRef<THREE.InstancedMesh | null>(null);
  const emoteOverlayRef = useRef(createEmoteBoneOverlay());

  const resolvedAppearance = useMemo(
    () =>
      appearance
        ? resolveAvatarAppearance(appearance, base)
        : resolveAvatarAppearance({ base }, base),
    [appearance, base],
  );

  const proportions = useMemo(
    () => getAvatarProportions(resolvedAppearance.base),
    [resolvedAppearance.base],
  );
  const proportionsRef = useRef(proportions);
  proportionsRef.current = proportions;

  const syncPose = useRef<() => void>(() => {});
  syncPose.current = () => {
    const bones = boneRefs.current;
    const root = bones.root;
    if (!root) return;
    const snap = walkStateRef.current;
    const pose = animPoseRef.current;
    const props = proportionsRef.current;
    const shouldShow = snap.showCharacter || Boolean(forceVisibleRef?.current);

    root.visible = shouldShow;
    root.position.set(snap.playerPos.x, snap.playerPos.y, snap.playerPos.z);
    root.rotation.y = snap.characterRotYRad;

    if (!shouldShow) return;

    const emoteState = localEmoteRef?.current;
    const overlay = emoteOverlayRef.current;
    const isOnBench =
      emoteState?.emoteId === "sit" &&
      findNearbyBench(snap.playerPos.x, snap.playerPos.z, benchesRef?.current) !== null;
    const elapsedSec =
      emoteState && emoteState.emoteId ? Math.max(0, (Date.now() - emoteState.startedAtMs) / 1000) : -1;

    evaluateEmotePose(
      emoteState?.emoteId ?? null,
      elapsedSec,
      emoteState?.standUpProgress ?? 0,
      isOnBench,
      overlay,
    );

    applyAvatarPoseToBones(bones, props, pose, overlay);

    // Hold hands two-bone arm-reach pose toward shared midpoint (Section 8.2)
    const hold = holdPoseRef?.current;
    if (hold?.holding && overlay.weight < 0.5) {
      applyHoldHandsArmReach(
        bones,
        props,
        snap.playerPos.x,
        snap.playerPos.y,
        snap.playerPos.z,
        snap.characterRotYRad,
        hold.partnerX,
        hold.partnerY,
        hold.partnerZ,
      );
    }

    updateInstancedHeartParticles(
      heartParticlesRef.current,
      overlay.heartEffectProgress,
      props.hipY + props.spineOffsetY + props.chestOffsetY,
    );
  };

  useLayoutEffect(() => {
    if (!syncRef) return;
    const runner = () => syncPose.current();
    syncRef.current = runner;
    // Sync immediately on mount so frame 0 renders at the exact spawn pose
    runner();
    return () => {
      if (syncRef.current === runner) {
        syncRef.current = null;
      }
    };
  }, [syncRef]);

  useFrame(() => {
    if (syncRef) return;
    syncPose.current();
  });

  return (
    <AvatarFigure
      appearance={resolvedAppearance}
      boneRefs={boneRefs}
      heartParticlesRef={heartParticlesRef}
      useLambert={useLambert}
      showBlobShadow
    />
  );
}
