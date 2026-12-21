import { memo, type MutableRefObject, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { MuseumCharacterBase, MuseumEmoteId } from "@our-museum/shared";
import type { RemotePartnerInterpolator } from "./remotePlayerInterpolator.js";

/**
 * Lightweight articulated 3D partner character driven strictly via refs in `useFrame`
 * (zero React re-renders per frame). Includes a canvas-textured name + view-mode badge
 * and floating emote / heart visual reaction sprites.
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
    // Open welcoming hand + two motion arcs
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
    // Minimal calm smile face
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
    // Double musical note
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
    // Sit / bench silhouette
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

  // Quiet dark museum badge (radius 18px on 512px canvas ~= 8px visual)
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
  badgeLabel: string;
  voiceSpeaking: boolean;
  activeEmote: MuseumEmoteId | null;
  heartBurstNonce: number;
}

export const RemotePartnerRig = memo(function RemotePartnerRig({
  interpolator,
  interpolatorRef,
  characterBase,
  badgeLabel,
  voiceSpeaking,
  activeEmote,
  heartBurstNonce,
}: RemotePartnerRigProps) {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const emoteSpriteRef = useRef<THREE.Sprite>(null);
  const heartSpriteRef = useRef<THREE.Sprite>(null);
  const heartTimerRef = useRef<number>(0);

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
    const root = rootRef.current;
    const activeInterp = interpolator ?? interpolatorRef?.current;
    if (!root || !activeInterp) return;
    const pose = activeInterp.step(delta, Date.now());
    root.visible = pose.visible;
    if (!pose.visible) return;

    root.position.set(pose.x, pose.y + pose.rootDropY, pose.z);
    root.rotation.y = (pose.rotYDeg * Math.PI) / 180;

    if (bodyRef.current) {
      bodyRef.current.position.y = pose.torsoBobY;
      bodyRef.current.rotation.x = pose.torsoLeanX;
    }
    if (headRef.current) {
      headRef.current.rotation.z = pose.headTiltZ;
    }
    if (leftArmRef.current) leftArmRef.current.rotation.x = pose.leftArmRotX;
    if (rightArmRef.current) {
      rightArmRef.current.rotation.x = pose.rightArmRotX;
      rightArmRef.current.rotation.z = pose.rightArmRotZ;
    }
    if (leftLegRef.current) leftLegRef.current.rotation.x = pose.leftLegRotX;
    if (rightLegRef.current) rightLegRef.current.rotation.x = pose.rightLegRotX;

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

  const isFemale = characterBase === "female";
  const skinColor = "#FFE0CC";
  const topColor = isFemale ? "#E86A8A" : "#5B8EC9";
  const bottomColor = isFemale ? "#D9567A" : "#3E5673";
  const hairColor = isFemale ? "#4B2E2B" : "#3B2F2F";
  const shoeColor = isFemale ? "#FFF1F4" : "#2F3A47";
  const shoulderX = isFemale ? 0.22 : 0.25;
  const hipX = isFemale ? 0.1 : 0.11;

  return (
    <group ref={rootRef} visible={false} name="remote-partner-rig">
      {/* Grounding ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.016, 0]}>
        <circleGeometry args={[0.36, 24]} />
        <meshBasicMaterial
          color={voiceSpeaking ? "#34d399" : isFemale ? "#F4A6B7" : "#93C5FD"}
          transparent
          opacity={0.55}
        />
      </mesh>

      <group ref={bodyRef}>
        {isFemale ? (
          <>
            <mesh position={[0, 1.05, 0]}>
              <capsuleGeometry args={[0.16, 0.26, 6, 12]} />
              <meshStandardMaterial color={topColor} roughness={0.5} />
            </mesh>
            <mesh position={[0, 0.72, 0]}>
              <cylinderGeometry args={[0.16, 0.3, 0.42, 16]} />
              <meshStandardMaterial color={bottomColor} roughness={0.55} />
            </mesh>
          </>
        ) : (
          <>
            <mesh position={[0, 1.04, 0]}>
              <boxGeometry args={[0.42, 0.56, 0.24]} />
              <meshStandardMaterial color={topColor} roughness={0.5} />
            </mesh>
            <mesh position={[0, 0.72, 0]}>
              <boxGeometry args={[0.38, 0.16, 0.22]} />
              <meshStandardMaterial color={bottomColor} roughness={0.55} />
            </mesh>
            <mesh position={[0, 1.31, 0.04]}>
              <boxGeometry args={[0.2, 0.06, 0.18]} />
              <meshStandardMaterial color="#FFF7F2" roughness={0.6} />
            </mesh>
          </>
        )}

        <group ref={headRef} position={[0, 1.5, 0]}>
          <mesh>
            <sphereGeometry args={[0.2, 16, 16]} />
            <meshStandardMaterial color={skinColor} roughness={0.55} />
          </mesh>
          <mesh position={[0, 0.05, -0.02]}>
            <sphereGeometry args={[0.21, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
            <meshStandardMaterial color={hairColor} roughness={0.65} />
          </mesh>
          {isFemale && (
            <>
              <mesh position={[0, -0.09, -0.14]}>
                <boxGeometry args={[0.3, 0.28, 0.12]} />
                <meshStandardMaterial color={hairColor} roughness={0.65} />
              </mesh>
              <mesh position={[0, 0.18, -0.1]}>
                <sphereGeometry args={[0.075, 10, 10]} />
                <meshStandardMaterial color="#FFD1DC" roughness={0.45} />
              </mesh>
            </>
          )}
          <mesh position={[-0.068, 0.01, 0.18]}>
            <sphereGeometry args={[0.026, 8, 8]} />
            <meshBasicMaterial color="#36262B" />
          </mesh>
          <mesh position={[0.068, 0.01, 0.18]}>
            <sphereGeometry args={[0.026, 8, 8]} />
            <meshBasicMaterial color="#36262B" />
          </mesh>
        </group>

        <group ref={leftArmRef} position={[-shoulderX, 1.24, 0]}>
          <mesh position={[0, -0.22, 0]}>
            <capsuleGeometry args={[0.06, 0.34, 6, 10]} />
            <meshStandardMaterial color={topColor} roughness={0.55} />
          </mesh>
          <mesh position={[0, -0.44, 0]}>
            <sphereGeometry args={[0.058, 8, 8]} />
            <meshStandardMaterial color={skinColor} roughness={0.55} />
          </mesh>
        </group>

        <group ref={rightArmRef} position={[shoulderX, 1.24, 0]}>
          <mesh position={[0, -0.22, 0]}>
            <capsuleGeometry args={[0.06, 0.34, 6, 10]} />
            <meshStandardMaterial color={topColor} roughness={0.55} />
          </mesh>
          <mesh position={[0, -0.44, 0]}>
            <sphereGeometry args={[0.058, 8, 8]} />
            <meshStandardMaterial color={skinColor} roughness={0.55} />
          </mesh>
        </group>

        <group ref={leftLegRef} position={[-hipX, 0.68, 0]}>
          <mesh position={[0, -0.26, 0]}>
            <capsuleGeometry args={[0.074, 0.44, 6, 10]} />
            <meshStandardMaterial color={isFemale ? skinColor : bottomColor} roughness={0.6} />
          </mesh>
          <mesh position={[0, -0.6, 0.04]}>
            <boxGeometry args={[0.13, 0.1, 0.21]} />
            <meshStandardMaterial color={shoeColor} roughness={0.6} />
          </mesh>
        </group>

        <group ref={rightLegRef} position={[hipX, 0.68, 0]}>
          <mesh position={[0, -0.26, 0]}>
            <capsuleGeometry args={[0.074, 0.44, 6, 10]} />
            <meshStandardMaterial color={isFemale ? skinColor : bottomColor} roughness={0.6} />
          </mesh>
          <mesh position={[0, -0.6, 0.04]}>
            <boxGeometry args={[0.13, 0.1, 0.21]} />
            <meshStandardMaterial color={shoeColor} roughness={0.6} />
          </mesh>
        </group>
      </group>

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
