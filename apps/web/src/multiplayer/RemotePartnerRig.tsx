import { memo, type MutableRefObject, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  resolveAvatarAppearance,
  type AvatarAppearance,
  type MuseumCharacterBase,
  type MuseumEmoteId,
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
import type { WalkStepSnapshot } from "../walk/walkController.js";
import type { RemotePartnerInterpolator } from "./remotePlayerInterpolator.js";

/**
 * Articulated 3D remote partner rig backed by the single shared `AvatarFigure` builder
 * and the exact same synchronized emote + Hold hands animation engine as `CharacterRig`.
 * Driven strictly via refs in `useFrame` (zero allocations, zero React re-renders per frame).
 */

let sharedSpeakingDotTexture: THREE.CanvasTexture | null = null;

function getSharedSpeakingDotTexture(): THREE.CanvasTexture | null {
  if (sharedSpeakingDotTexture) return sharedSpeakingDotTexture;
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, 32, 32);
  ctx.fillStyle = "#4ade80";
  ctx.beginPath();
  ctx.arc(16, 16, 11, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  sharedSpeakingDotTexture = tex;
  return tex;
}

function makeNameBadgeTexture(label: string): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 112;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const padX = 24;
  const padY = 18;
  const w = canvas.width - padX * 2;
  const h = canvas.height - padY * 2;
  const r = 18;
  ctx.beginPath();
  ctx.moveTo(padX + r, padY);
  ctx.lineTo(padX + w - r, padY);
  ctx.quadraticCurveTo(padX + w, padY, padX + w, padY + r);
  ctx.lineTo(padX + w, padY + h - r);
  ctx.quadraticCurveTo(padX + w, padY + h, padX + w - r, padY + h);
  ctx.lineTo(padX + r, padY + h);
  ctx.quadraticCurveTo(padX, padY + h, padX, padY + h - r);
  ctx.lineTo(padX, padY + r);
  ctx.quadraticCurveTo(padX, padY, padX + r, padY);
  ctx.closePath();

  ctx.fillStyle = "rgba(20, 18, 16, 0.86)";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(247, 244, 238, 0.22)";
  ctx.stroke();

  ctx.fillStyle = "#F7F4EE";
  ctx.font = "600 32px Inter, system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label.slice(0, 26), canvas.width / 2, canvas.height / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export type RemotePartnerFrameSyncFn = (
  dtSec: number,
  nowMs: number,
  camera: THREE.Camera,
) => void;

export interface RemotePartnerRigProps {
  /** Direct per-participant interpolator instance (scalable for 1..32 remote visitors). */
  interpolator?: RemotePartnerInterpolator;
  /** Legacy ref prop retained for backward compatibility. */
  interpolatorRef?: MutableRefObject<RemotePartnerInterpolator>;
  characterBase: MuseumCharacterBase;
  avatar?: AvatarAppearance | null;
  useLambert?: boolean;
  badgeLabel: string;
  voiceSpeaking: boolean;
  activeEmote: MuseumEmoteId | null;
  heartBurstNonce: number;
  holdingHandsWithLocal?: boolean;
  localWalkStateRef?: MutableRefObject<WalkStepSnapshot>;
  benchesRef?: MutableRefObject<readonly BenchSeatSpec[]>;
  /** When provided, parent `WalkRigLoop` drives this rig in the exact same frame & time step
   *  right after updating the local character and camera. */
  frameSyncRegistryRef?: MutableRefObject<Set<RemotePartnerFrameSyncFn>>;
}

export const RemotePartnerRig = memo(function RemotePartnerRig({
  interpolator,
  interpolatorRef,
  characterBase,
  avatar,
  useLambert = false,
  badgeLabel,
  voiceSpeaking,
  holdingHandsWithLocal = false,
  localWalkStateRef,
  benchesRef,
  frameSyncRegistryRef,
}: RemotePartnerRigProps) {
  const outerRootRef = useRef<THREE.Group>(null);
  const badgeSpriteRef = useRef<THREE.Sprite>(null);
  const speakingDotRef = useRef<THREE.Sprite>(null);
  const voiceSpeakingRef = useRef<boolean>(voiceSpeaking);
  voiceSpeakingRef.current = voiceSpeaking;
  const boneRefs = useRef<AvatarBoneRefs>(createEmptyAvatarBoneRefs());
  const heartParticlesRef = useRef<THREE.InstancedMesh | null>(null);
  const emoteOverlayRef = useRef(createEmoteBoneOverlay());
  const animAccumSecRef = useRef(0);

  // Key avatar appearance by value so frequent voice/presence state clones NEVER rebuild geometries
  const avatarValueKey = avatar ? JSON.stringify(avatar) : characterBase;
  const resolvedAppearance = useMemo(
    () => resolveAvatarAppearance(avatar ?? { base: characterBase }, characterBase),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [avatarValueKey, characterBase],
  );

  const proportions = useMemo(
    () => getAvatarProportions(resolvedAppearance.base),
    [resolvedAppearance.base],
  );
  const proportionsRef = useRef(proportions);
  proportionsRef.current = proportions;
  const holdingHandsRef = useRef(holdingHandsWithLocal);
  holdingHandsRef.current = holdingHandsWithLocal;

  // Allocate name badge CanvasTexture ONCE per label — NEVER recreate/re-upload when voiceSpeaking toggles!
  const badgeTex = useMemo(() => makeNameBadgeTexture(badgeLabel), [badgeLabel]);
  const speakingDotTex = useMemo(() => getSharedSpeakingDotTexture(), []);
  useEffect(() => {
    return () => {
      badgeTex?.dispose();
    };
  }, [badgeTex]);

  const stepRemoteRef = useRef<RemotePartnerFrameSyncFn>(() => {});
  stepRemoteRef.current = (delta: number, now: number, camera: THREE.Camera) => {
    const outer = outerRootRef.current;
    const activeInterp = interpolator ?? interpolatorRef?.current;
    if (!outer || !activeInterp) return;
    const pose = activeInterp.step(delta, now);
    outer.visible = pose.visible;
    if (!pose.visible) return;

    const rotYRad = (pose.rotYDeg * Math.PI) / 180;
    outer.position.set(pose.x, pose.y, pose.z);
    outer.rotation.y = rotYRad;

    // Distance-based LOD & animation-rate throttling for distant avatars (Section 4):
    // <= 12 m: full frame rate + detail; 12–24 m: 15 Hz bone animation; > 24 m: 6 Hz + hide badge/particles
    const camPos = camera.position;
    const distSq =
      (pose.x - camPos.x) * (pose.x - camPos.x) + (pose.z - camPos.z) * (pose.z - camPos.z);
    const isVeryFar = distSq > 24 * 24;
    const isMidFar = distSq > 12 * 12;

    if (badgeSpriteRef.current) {
      badgeSpriteRef.current.visible = !isVeryFar;
    }
    if (speakingDotRef.current) {
      speakingDotRef.current.visible = !isVeryFar && voiceSpeakingRef.current;
    }

    const minAnimIntervalSec = isVeryFar ? 1 / 6 : isMidFar ? 1 / 15 : 0;
    if (minAnimIntervalSec > 0) {
      animAccumSecRef.current += delta;
      if (animAccumSecRef.current < minAnimIntervalSec) {
        return;
      }
      animAccumSecRef.current = 0;
    } else {
      animAccumSecRef.current = 0;
    }

    const bones = boneRefs.current;
    const overlay = emoteOverlayRef.current;
    const props = proportionsRef.current;

    const activeEmoteId =
      pose.emoteId !== null && pose.emoteUntilMs > now ? pose.emoteId : null;
    const elapsedSec =
      activeEmoteId && pose.emoteStartedAtMs > 0
        ? Math.max(0, (now - pose.emoteStartedAtMs) / 1000)
        : -1;
    const isOnBench =
      activeEmoteId === "sit" &&
      findNearbyBench(pose.x, pose.z, benchesRef?.current) !== null;

    evaluateEmotePose(activeEmoteId, elapsedSec, 0, isOnBench, overlay);

    applyAvatarPoseToBones(
      bones,
      props,
      {
        torsoBobY: pose.torsoBobY,
        torsoLeanX: pose.torsoLeanX,
        headTiltZ: pose.headTiltZ,
        leftArmRotX: pose.leftArmRotX,
        rightArmRotX: pose.rightArmRotX,
        leftLegRotX: pose.leftLegRotX,
        rightLegRotX: pose.rightLegRotX,
      },
      overlay,
    );

    if (holdingHandsRef.current && localWalkStateRef && overlay.weight < 0.5) {
      const localPos = localWalkStateRef.current.playerPos;
      applyHoldHandsArmReach(
        bones,
        props,
        pose.x,
        pose.y,
        pose.z,
        rotYRad,
        localPos.x,
        localPos.y,
        localPos.z,
      );
    }

    updateInstancedHeartParticles(
      heartParticlesRef.current,
      isMidFar ? -1 : overlay.heartEffectProgress,
      props.hipY + props.spineOffsetY + props.chestOffsetY,
    );
  };

  useLayoutEffect(() => {
    if (!frameSyncRegistryRef) return;
    const set = frameSyncRegistryRef.current;
    const runner: RemotePartnerFrameSyncFn = (dt, now, cam) => stepRemoteRef.current(dt, now, cam);
    set.add(runner);
    return () => {
      set.delete(runner);
    };
  }, [frameSyncRegistryRef]);

  useFrame((state, delta) => {
    if (frameSyncRegistryRef) return;
    stepRemoteRef.current(delta, Date.now(), state.camera);
  });

  return (
    <group ref={outerRootRef} visible={false} name="remote-partner-rig">
      <AvatarFigure
        appearance={resolvedAppearance}
        boneRefs={boneRefs}
        heartParticlesRef={heartParticlesRef}
        useLambert={useLambert}
        showBlobShadow
      />

      {/* Floating name + view-mode tag (static texture, zero GPU uploads on voiceSpeaking toggles) */}
      {badgeTex && (
        <sprite ref={badgeSpriteRef} position={[0, 2.02, 0]} scale={[1.38, 0.3, 1]}>
          <spriteMaterial map={badgeTex} transparent depthWrite={false} />
        </sprite>
      )}
      {speakingDotTex && (
        <sprite
          ref={speakingDotRef}
          position={[0, 2.24, 0]}
          scale={[0.14, 0.14, 1]}
          visible={voiceSpeaking}
        >
          <spriteMaterial map={speakingDotTex} transparent depthWrite={false} />
        </sprite>
      )}
    </group>
  );
});
