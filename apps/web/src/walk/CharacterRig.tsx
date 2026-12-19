import { type MutableRefObject, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { CharacterPose } from "./characterAnimation.js";
import type { CharacterBase, WalkStepSnapshot } from "./walkController.js";

/**
 * Lightweight, original low-poly articulated male and female placeholder characters.
 * Driven strictly via refs inside useFrame (zero React re-renders per frame).
 */
export function CharacterRig({
  base,
  walkStateRef,
  animPoseRef,
  forceVisibleRef,
}: {
  base: CharacterBase;
  walkStateRef: MutableRefObject<WalkStepSnapshot>;
  animPoseRef: MutableRefObject<CharacterPose>;
  forceVisibleRef?: MutableRefObject<boolean>;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);

  useFrame(() => {
    const root = rootRef.current;
    if (!root) return;
    const snap = walkStateRef.current;
    const pose = animPoseRef.current;
    const shouldShow = snap.showCharacter || Boolean(forceVisibleRef?.current);

    root.visible = shouldShow;
    root.position.set(snap.playerPos.x, snap.playerPos.y, snap.playerPos.z);
    root.rotation.y = snap.characterRotYRad;

    if (!shouldShow) return;

    if (bodyRef.current) {
      bodyRef.current.position.y = pose.torsoBobY;
      bodyRef.current.rotation.x = pose.torsoLeanX;
    }
    if (headRef.current) {
      headRef.current.rotation.z = pose.headTiltZ;
    }
    if (leftArmRef.current) leftArmRef.current.rotation.x = pose.leftArmRotX;
    if (rightArmRef.current) rightArmRef.current.rotation.x = pose.rightArmRotX;
    if (leftLegRef.current) leftLegRef.current.rotation.x = pose.leftLegRotX;
    if (rightLegRef.current) rightLegRef.current.rotation.x = pose.rightLegRotX;
  });

  const isFemale = base === "female";
  const skinColor = "#FFE0CC";
  const topColor = isFemale ? "#E86A8A" : "#5B8EC9";
  const bottomColor = isFemale ? "#D9567A" : "#3E5673";
  const hairColor = isFemale ? "#4B2E2B" : "#3B2F2F";
  const shoeColor = isFemale ? "#FFF1F4" : "#2F3A47";

  const shoulderX = isFemale ? 0.22 : 0.25;
  const hipX = isFemale ? 0.1 : 0.11;

  return (
    <group ref={rootRef}>
      {/* Soft grounding shadow ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
        <circleGeometry args={[0.32, 20]} />
        <meshBasicMaterial color="#C8AEB6" transparent opacity={0.45} />
      </mesh>

      <group ref={bodyRef}>
        {/* Torso / jacket / dress silhouette */}
        {isFemale ? (
          <>
            <mesh position={[0, 1.05, 0]}>
              <capsuleGeometry args={[0.16, 0.26, 6, 12]} />
              <meshStandardMaterial color={topColor} roughness={0.5} />
            </mesh>
            {/* Flared skirt */}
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
            {/* Pelvis/waist join so torso connects seamlessly to legs */}
            <mesh position={[0, 0.72, 0]}>
              <boxGeometry args={[0.38, 0.16, 0.22]} />
              <meshStandardMaterial color={bottomColor} roughness={0.55} />
            </mesh>
            {/* Subtle warm collar detail */}
            <mesh position={[0, 1.31, 0.04]}>
              <boxGeometry args={[0.2, 0.06, 0.18]} />
              <meshStandardMaterial color="#FFF7F2" roughness={0.6} />
            </mesh>
          </>
        )}

        {/* Head + hair + cute front-facing eyes (+Z is forward) */}
        <group ref={headRef} position={[0, 1.5, 0]}>
          <mesh>
            <sphereGeometry args={[0.2, 16, 16]} />
            <meshStandardMaterial color={skinColor} roughness={0.55} />
          </mesh>
          {/* Hair cap */}
          <mesh position={[0, 0.05, -0.02]}>
            <sphereGeometry args={[0.21, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
            <meshStandardMaterial color={hairColor} roughness={0.65} />
          </mesh>
          {/* Female longer back hair + cute pastel bow */}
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
          {/* Eyes on +Z front */}
          <mesh position={[-0.068, 0.01, 0.18]}>
            <sphereGeometry args={[0.026, 8, 8]} />
            <meshBasicMaterial color="#36262B" />
          </mesh>
          <mesh position={[0.068, 0.01, 0.18]}>
            <sphereGeometry args={[0.026, 8, 8]} />
            <meshBasicMaterial color="#36262B" />
          </mesh>
        </group>

        {/* Left & Right Arms pivoted at shoulder */}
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

        {/* Left & Right Legs pivoted at hip */}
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
    </group>
  );
}
