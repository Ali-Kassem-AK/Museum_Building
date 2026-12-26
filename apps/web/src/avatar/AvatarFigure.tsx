import { memo, type MutableRefObject, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { ResolvedAvatarAppearance } from "@our-museum/shared";
import {
  buildAvatarHairOnlyGeometry,
  getAvatarProportions,
  getOrBuildAvatarGeometries,
  getSharedAvatarBlobShadowMaterial,
  getSharedAvatarMaterial,
} from "./avatarGeometry.js";
import { useBlenderAvatarParts } from "./blenderAvatarParts.js";

// Single shared low-poly 3D heart geometry + matte oxblood material (#8E2F2F, NOT emoji)
let sharedHeartGeo: THREE.ExtrudeGeometry | null = null;
let sharedHeartMat: THREE.MeshBasicMaterial | null = null;

function getSharedHeartMeshAssets(): {
  geo: THREE.ExtrudeGeometry;
  mat: THREE.MeshBasicMaterial;
} {
  if (!sharedHeartGeo) {
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.75);
    shape.bezierCurveTo(-1.1, -0.05, -1.15, 0.85, -0.5, 1.0);
    shape.bezierCurveTo(-0.15, 1.08, 0, 0.72, 0, 0.55);
    shape.bezierCurveTo(0, 0.72, 0.15, 1.08, 0.5, 1.0);
    shape.bezierCurveTo(1.15, 0.85, 1.1, -0.05, 0, -0.75);
    sharedHeartGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.35,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.08,
      bevelSegments: 2,
      curveSegments: 8,
    });
    sharedHeartGeo.center();
  }
  if (!sharedHeartMat) {
    sharedHeartMat = new THREE.MeshBasicMaterial({ color: "#8E2F2F" });
  }
  return { geo: sharedHeartGeo, mat: sharedHeartMat };
}

/**
 * Full 17-node bone ref handle for zero-allocation per-frame animation in `useFrame`.
 * Hierarchy matches Section 7.3 verbatim:
 * root -> hips -> spine -> chest -> head, upperArm/forearm/hand (L/R), thigh/shin/foot (L/R).
 */
export interface AvatarBoneRefs {
  root: THREE.Group | null;
  hips: THREE.Group | null;
  spine: THREE.Group | null;
  chest: THREE.Group | null;
  head: THREE.Group | null;
  upperArmL: THREE.Group | null;
  forearmL: THREE.Group | null;
  handL: THREE.Group | null;
  upperArmR: THREE.Group | null;
  forearmR: THREE.Group | null;
  handR: THREE.Group | null;
  thighL: THREE.Group | null;
  shinL: THREE.Group | null;
  footL: THREE.Group | null;
  thighR: THREE.Group | null;
  shinR: THREE.Group | null;
  footR: THREE.Group | null;
}

export function createEmptyAvatarBoneRefs(): AvatarBoneRefs {
  return {
    root: null,
    hips: null,
    spine: null,
    chest: null,
    head: null,
    upperArmL: null,
    forearmL: null,
    handL: null,
    upperArmR: null,
    forearmR: null,
    handR: null,
    thighL: null,
    shinL: null,
    footL: null,
    thighR: null,
    shinR: null,
    footR: null,
  };
}

export interface AvatarFigureProps {
  appearance: ResolvedAvatarAppearance;
  boneRefs?: MutableRefObject<AvatarBoneRefs>;
  heartParticlesRef?: MutableRefObject<THREE.InstancedMesh | null>;
  useLambert?: boolean;
  showBlobShadow?: boolean;
}

/**
 * Single shared stylized 3D Avatar component used across:
 * - Local walk character (`CharacterRig`)
 * - Remote multiplayer partner (`RemotePartnerRig`)
 * - Creator & Guest Character Customizer turntable preview
 * - Live Selfie Together capture
 *
 * Swapping `appearance` swaps cached vertex-colored bone geometries without rebuilding
 * the scene graph or WebGL context.
 */
export const AvatarFigure = memo(function AvatarFigure({
  appearance,
  boneRefs,
  heartParticlesRef,
  useLambert = false,
  showBlobShadow = true,
}: AvatarFigureProps) {
  const internalRootRef = useRef<THREE.Group>(null);
  const proportions = useMemo(() => getAvatarProportions(appearance.base), [appearance.base]);
  const geometries = useMemo(() => getOrBuildAvatarGeometries(appearance), [appearance]);
  const blenderParts = useBlenderAvatarParts(appearance);
  const hairOnlyGeo = useMemo(
    () => (blenderParts ? buildAvatarHairOnlyGeometry(appearance) : null),
    [blenderParts, appearance],
  );
  useEffect(() => {
    return () => {
      hairOnlyGeo?.dispose();
    };
  }, [hairOnlyGeo]);
  const material = useMemo(() => getSharedAvatarMaterial(useLambert), [useLambert]);
  const shadowMat = useMemo(() => getSharedAvatarBlobShadowMaterial(), []);
  const heartAssets = useMemo(
    () => (heartParticlesRef ? getSharedHeartMeshAssets() : null),
    [heartParticlesRef],
  );

  useEffect(() => {
    const refs = boneRefs?.current;
    const node = internalRootRef.current;
    if (!refs) return;
    refs.root = node;
    return () => {
      if (refs.root === node) {
        refs.root = null;
      }
    };
  }, [boneRefs]);

  const setRef =
    <K extends keyof AvatarBoneRefs>(key: K) =>
    (node: THREE.Group | null) => {
      if (boneRefs?.current) {
        boneRefs.current[key] = node;
      }
    };

  return (
    <group ref={internalRootRef} name="root">
      {showBlobShadow && (
        <mesh
          name="blobShadow"
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.012, 0]}
          material={shadowMat}
          renderOrder={1}
        >
          <circleGeometry args={[0.34, 18]} />
        </mesh>
      )}

      {/* 3 instanced rising 3D #8E2F2F heart meshes for the Heart emote (hidden when idle) */}
      {heartParticlesRef && heartAssets && (
        <instancedMesh
          name="avatar_heart_particles"
          ref={(node) => {
            heartParticlesRef.current = node;
            if (node) {
              node.boundingBox = new THREE.Box3(
                new THREE.Vector3(-1.2, 0.5, -1.2),
                new THREE.Vector3(1.2, 3.2, 1.2),
              );
              node.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.85, 0), 2.0);
            }
          }}
          args={[undefined, undefined, 3]}
          geometry={heartAssets.geo}
          material={heartAssets.mat}
          visible={false}
        />
      )}

      {/* Hips */}
      <group ref={setRef("hips")} name="hips" position={[0, proportions.hipY, 0]}>
        <mesh geometry={geometries.hips} material={material} />

        {/* Spine -> Chest -> Head + Arms */}
        <group ref={setRef("spine")} name="spine" position={[0, proportions.spineOffsetY, 0]}>
          <group ref={setRef("chest")} name="chest" position={[0, proportions.chestOffsetY, 0]}>
            <mesh geometry={geometries.chest} material={material} />

            <group ref={setRef("head")} name="head" position={[0, proportions.headOffsetY, 0]}>
              {blenderParts && hairOnlyGeo ? (
                <>
                  <mesh geometry={blenderParts.head} material={material} />
                  <mesh geometry={hairOnlyGeo} material={material} />
                </>
              ) : (
                <mesh geometry={geometries.head} material={material} />
              )}
            </group>

            {/* Left Arm */}
            <group
              ref={setRef("upperArmL")}
              name="upperArmL"
              position={[-proportions.shoulderX, proportions.shoulderY, 0]}
            >
              <mesh geometry={geometries.upperArmL} material={material} />
              <group
                ref={setRef("forearmL")}
                name="forearmL"
                position={[0, -proportions.upperArmLen, 0]}
              >
                <mesh geometry={geometries.forearmL} material={material} />
                <group
                  ref={setRef("handL")}
                  name="handL"
                  position={[0, proportions.handOffsetY, 0]}
                />
              </group>
            </group>

            {/* Right Arm */}
            <group
              ref={setRef("upperArmR")}
              name="upperArmR"
              position={[proportions.shoulderX, proportions.shoulderY, 0]}
            >
              <mesh geometry={geometries.upperArmR} material={material} />
              <group
                ref={setRef("forearmR")}
                name="forearmR"
                position={[0, -proportions.upperArmLen, 0]}
              >
                <mesh geometry={geometries.forearmR} material={material} />
                <group
                  ref={setRef("handR")}
                  name="handR"
                  position={[0, proportions.handOffsetY, 0]}
                />
              </group>
            </group>
          </group>
        </group>

        {/* Left Leg */}
        <group ref={setRef("thighL")} name="thighL" position={[-proportions.hipX, 0, 0]}>
          <mesh geometry={geometries.thighL} material={material} />
          <group ref={setRef("shinL")} name="shinL" position={[0, -proportions.thighLen, 0]}>
            <mesh geometry={geometries.shinL} material={material} />
            <group ref={setRef("footL")} name="footL" position={[0, proportions.footOffsetY, 0]} />
          </group>
        </group>

        {/* Right Leg */}
        <group ref={setRef("thighR")} name="thighR" position={[proportions.hipX, 0, 0]}>
          <mesh geometry={geometries.thighR} material={material} />
          <group ref={setRef("shinR")} name="shinR" position={[0, -proportions.thighLen, 0]}>
            <mesh geometry={geometries.shinR} material={material} />
            <group ref={setRef("footR")} name="footR" position={[0, proportions.footOffsetY, 0]} />
          </group>
        </group>
      </group>
    </group>
  );
});
