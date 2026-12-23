import { memo, type MutableRefObject, useEffect, useMemo, useRef } from "react";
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
import type { RemotePartnerInterpolator } from "./remotePlayerInterpolator.js";

/**
 * Articulated 3D remote partner rig backed by the single shared `AvatarFigure` builder.
 * Driven strictly via refs in `useFrame` (zero allocations, zero React re-renders per frame).
 */

type ReactionGlyphKind = MuseumEmoteId | "quick_heart";

function drawReactionGlyph(ctx: CanvasRenderingContext2D, kind: ReactionGlyphKind): void {
  ctx.save();
  ctx.translate(80, 80);
  ctx.strokeStyle = kind === "heart" || kind === "quick_heart" ? "#8E2F2F" : "#1D1B19";
  ctx.fillStyle = kind === "heart" || kind === "quick_heart" ? "#8E2F2F" : "#1D1B19";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (kind === "heart" || kind === "quick_heart") {
    ctx.beginPath();
    ctx.moveTo(0, 26);
    ctx.bezierCurveTo(-36, 4, -38, -24, -18, -28);
    ctx.bezierCurveTo(-6, -30, 0, -18, 0, -14);
    ctx.bezierCurveTo(0, -18, 6, -30, 18, -28);
    ctx.bezierCurveTo(38, -24, 36, 4, 0, 26);
    ctx.closePath();
    ctx.fill();
  } else if (kind === "wave") {
    ctx.beginPath();
    ctx.moveTo(-10, 22);
    ctx.lineTo(-10, -14);
    ctx.moveTo(0, 22);
    ctx.lineTo(0, -22);
    ctx.moveTo(10, 22);
    ctx.lineTo(10, -16);
    ctx.moveTo(20, 14);
    ctx.lineTo(20, -6);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-22, -16, 12, Math.PI * 0.8, Math.PI * 1.35);
    ctx.stroke();
  } else if (kind === "happy") {
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-9, -6, 2.8, 0, Math.PI * 2);
    ctx.arc(9, -6, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 2, 12, 0.2 * Math.PI, 0.8 * Math.PI);
    ctx.stroke();
  } else if (kind === "dance") {
    ctx.beginPath();
    ctx.moveTo(-12, 16);
    ctx.lineTo(-12, -18);
    ctx.lineTo(18, -24);
    ctx.lineTo(18, 10);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-18, 16, 7, 0, Math.PI * 2);
    ctx.arc(12, 10, 7, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(-24, 2);
    ctx.lineTo(24, 2);
    ctx.moveTo(-18, 2);
    ctx.lineTo(-18, 22);
    ctx.moveTo(18, 2);
    ctx.lineTo(18, 22);
    ctx.moveTo(-18, 2);
    ctx.lineTo(-18, -20);
    ctx.lineTo(18, -20);
    ctx.stroke();
  }
  ctx.restore();
}

function makeNameBadgeTexture(label: string, speaking: boolean): THREE.CanvasTexture | null {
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
  ctx.strokeStyle = speaking ? "#4ade80" : "rgba(247, 244, 238, 0.22)";
  ctx.stroke();

  if (speaking) {
    ctx.fillStyle = "#4ade80";
    ctx.beginPath();
    ctx.arc(padX + 34, canvas.height / 2, 10, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#F7F4EE";
  ctx.font = "600 32px Inter, system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label.slice(0, 26), canvas.width / 2 + (speaking ? 14 : 0), canvas.height / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeReactionSpriteTexture(kind: ReactionGlyphKind): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 160;
  canvas.height = 160;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, 160, 160);
  ctx.fillStyle = "#F7F4EE";
  ctx.beginPath();
  ctx.arc(80, 80, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#E2DCD2";
  ctx.stroke();
  drawReactionGlyph(ctx, kind);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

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
}

export const RemotePartnerRig = memo(function RemotePartnerRig({
  interpolator,
  interpolatorRef,
  characterBase,
  avatar,
  useLambert = false,
  badgeLabel,
  voiceSpeaking,
  activeEmote,
  heartBurstNonce,
}: RemotePartnerRigProps) {
  const outerRootRef = useRef<THREE.Group>(null);
  const boneRefs = useRef<AvatarBoneRefs>(createEmptyAvatarBoneRefs());
  const emoteSpriteRef = useRef<THREE.Sprite>(null);
  const heartSpriteRef = useRef<THREE.Sprite>(null);
  const heartTimerRef = useRef<number>(0);

  const resolvedAppearance = useMemo(
    () => resolveAvatarAppearance(avatar ?? { base: characterBase }, characterBase),
    [avatar, characterBase],
  );

  const proportions = useMemo(
    () => getAvatarProportions(resolvedAppearance.base),
    [resolvedAppearance.base],
  );

  useEffect(() => {
    if (heartBurstNonce > 0) {
      heartTimerRef.current = 1.6;
    }
  }, [heartBurstNonce]);

  const badgeTex = useMemo(
    () => makeNameBadgeTexture(badgeLabel, voiceSpeaking),
    [badgeLabel, voiceSpeaking],
  );
  useEffect(() => {
    return () => {
      badgeTex?.dispose();
    };
  }, [badgeTex]);

  const emoteTex = useMemo(
    () => (activeEmote ? makeReactionSpriteTexture(activeEmote) : null),
    [activeEmote],
  );
  useEffect(() => {
    return () => {
      emoteTex?.dispose();
    };
  }, [emoteTex]);

  const heartTex = useMemo(() => makeReactionSpriteTexture("quick_heart"), []);
  useEffect(() => {
    return () => {
      heartTex?.dispose();
    };
  }, [heartTex]);

  useFrame((state, delta) => {
    const outer = outerRootRef.current;
    const activeInterp = interpolator ?? interpolatorRef?.current;
    if (!outer || !activeInterp) return;
    const pose = activeInterp.step(delta, Date.now());
    outer.visible = pose.visible;
    if (!pose.visible) return;

    outer.position.set(pose.x, pose.y + pose.rootDropY, pose.z);
    outer.rotation.y = (pose.rotYDeg * Math.PI) / 180;

    const bones = boneRefs.current;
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
      bones.upperArmR.rotation.z = pose.rightArmRotZ;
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

    if (emoteSpriteRef.current) {
      const showEmote = pose.emoteId !== null && pose.emoteUntilMs > Date.now();
      emoteSpriteRef.current.visible = showEmote;
      if (showEmote) {
        emoteSpriteRef.current.position.y = 2.38 + Math.sin(state.clock.elapsedTime * 5) * 0.08;
      }
    }

    if (heartSpriteRef.current) {
      if (heartTimerRef.current > 0) {
        heartTimerRef.current = Math.max(0, heartTimerRef.current - Math.min(delta, 0.1));
        const progress = 1 - heartTimerRef.current / 1.6;
        heartSpriteRef.current.visible = true;
        heartSpriteRef.current.position.set(
          Math.sin(progress * Math.PI * 3) * 0.18,
          2.05 + progress * 0.95,
          0,
        );
        const s = 0.45 * (1 - progress * 0.35);
        heartSpriteRef.current.scale.set(s, s, 1);
      } else {
        heartSpriteRef.current.visible = false;
      }
    }
  });

  return (
    <group ref={outerRootRef} visible={false} name="remote-partner-rig">
      <AvatarFigure
        appearance={resolvedAppearance}
        boneRefs={boneRefs}
        useLambert={useLambert}
        showBlobShadow
      />

      {/* Floating name + view-mode tag */}
      {badgeTex && (
        <sprite position={[0, 2.02, 0]} scale={[1.38, 0.3, 1]}>
          <spriteMaterial map={badgeTex} transparent depthWrite={false} />
        </sprite>
      )}

      {/* Floating active emote icon */}
      {emoteTex && (
        <sprite ref={emoteSpriteRef} position={[0, 2.38, 0]} scale={[0.48, 0.48, 1]} visible={false}>
          <spriteMaterial map={emoteTex} transparent depthWrite={false} />
        </sprite>
      )}

      {/* Floating quick heart reaction */}
      {heartTex && (
        <sprite ref={heartSpriteRef} position={[0, 2.1, 0]} scale={[0.42, 0.42, 1]} visible={false}>
          <spriteMaterial map={heartTex} transparent depthWrite={false} />
        </sprite>
      )}
    </group>
  );
});
