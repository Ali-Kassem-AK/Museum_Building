import { type MutableRefObject, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  resolveAvatarAppearance,
  type ResolvedAvatarAppearance,
} from "@our-museum/shared";
import {
  AvatarFigure,
  createEmptyAvatarBoneRefs,
  type AvatarBoneRefs,
} from "../avatar/AvatarFigure.js";
import { getAvatarProportions } from "../avatar/avatarGeometry.js";
import type { CharacterPose } from "./characterAnimation.js";
import type { CharacterBase, WalkStepSnapshot } from "./walkController.js";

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
  forceVisibleRef,
}: {
  base: CharacterBase;
  appearance?: ResolvedAvatarAppearance;
  useLambert?: boolean;
  walkStateRef: MutableRefObject<WalkStepSnapshot>;
  animPoseRef: MutableRefObject<CharacterPose>;
  forceVisibleRef?: MutableRefObject<boolean>;
}) {
  const boneRefs = useRef<AvatarBoneRefs>(createEmptyAvatarBoneRefs());

  const resolvedAppearance = useMemo(
    () => (appearance ? resolveAvatarAppearance(appearance, base) : resolveAvatarAppearance({ base }, base)),
    [appearance, base],
  );

  const proportions = useMemo(
    () => getAvatarProportions(resolvedAppearance.base),
    [resolvedAppearance.base],
  );

  useFrame(() => {
    const bones = boneRefs.current;
    const root = bones.root;
    if (!root) return;
    const snap = walkStateRef.current;
    const pose = animPoseRef.current;
    const shouldShow = snap.showCharacter || Boolean(forceVisibleRef?.current);

    root.visible = shouldShow;
    root.position.set(snap.playerPos.x, snap.playerPos.y, snap.playerPos.z);
    root.rotation.y = snap.characterRotYRad;

    if (!shouldShow) return;

    if (bones.hips) {
      bones.hips.position.y = proportions.hipY + pose.torsoBobY;
    }
    if (bones.spine) {
      bones.spine.rotation.x = pose.torsoLeanX * 0.6;
    }
    if (bones.chest) {
      bones.chest.rotation.x = pose.torsoLeanX * 0.4;
    }
    if (bones.head) {
      bones.head.rotation.z = pose.headTiltZ;
    }
    if (bones.upperArmL) {
      bones.upperArmL.rotation.x = pose.leftArmRotX;
    }
    if (bones.forearmL) {
      bones.forearmL.rotation.x = Math.min(0, pose.leftArmRotX * 0.35 - 0.08);
    }
    if (bones.upperArmR) {
      bones.upperArmR.rotation.x = pose.rightArmRotX;
    }
    if (bones.forearmR) {
      bones.forearmR.rotation.x = Math.min(0, pose.rightArmRotX * 0.35 - 0.08);
    }
    if (bones.thighL) {
      bones.thighL.rotation.x = pose.leftLegRotX;
    }
    if (bones.shinL) {
      bones.shinL.rotation.x = Math.max(0, -pose.leftLegRotX * 0.52);
    }
    if (bones.thighR) {
      bones.thighR.rotation.x = pose.rightLegRotX;
    }
    if (bones.shinR) {
      bones.shinR.rotation.x = Math.max(0, -pose.rightLegRotX * 0.52);
    }
  });

  return (
    <AvatarFigure
      appearance={resolvedAppearance}
      boneRefs={boneRefs}
      useLambert={useLambert}
      showBlobShadow
    />
  );
}
