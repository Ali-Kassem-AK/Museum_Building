import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import {
  getWallTextStyle,
  resolveWallTextContent,
  type Locale,
  type MuseumSlot,
  type MuseumWallText,
} from "@our-museum/shared";
import { ensureWallTextFontLoaded } from "./fontLoader.js";
import { sharedWallTextTextureCache } from "./wallTextCanvas.js";

const DEG_TO_RAD = Math.PI / 180;

export function detectPrefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export interface WallTextMeshProps {
  wallText: MuseumWallText;
  slot: MuseumSlot;
  locale: Locale;
  reducedMotion?: boolean;
  highlighted?: boolean;
  onSelectSlot?: (slotId: string) => void;
}

/**
 * Renders a single `MuseumWallText` as a real 3D plaque + lightweight style decorations
 * flush against its `MuseumSlot` (oriented cleanly toward the room interior via `rotationY`).
 *
 * Performance guarantees:
 * - Zero per-frame React state updates (animations run exclusively via Three.js refs).
 * - Cached CanvasTexture with ref-counted GPU disposal.
 * - Zero per-letter lights (neon & string-lights use emissive materials).
 */
export const WallTextMesh = memo(function WallTextMesh({
  wallText,
  slot,
  locale,
  reducedMotion: reducedMotionProp,
  highlighted = false,
  onSelectSlot,
}: WallTextMeshProps) {
  const [fontGeneration, setFontGeneration] = useState(0);
  const reducedMotion = reducedMotionProp ?? detectPrefersReducedMotion();

  const style = useMemo(() => getWallTextStyle(wallText.styleId), [wallText.styleId]);
  const resolved = useMemo(
    () => resolveWallTextContent(wallText.text, locale, wallText.direction ?? "auto"),
    [wallText.text, locale, wallText.direction],
  );
  const effectiveFontId =
    wallText.fontId ??
    (resolved.direction === "rtl" ? style.defaultFontAr : style.defaultFontEn);

  // Lazy-load the requested web font and trigger a single clean redraw once ready
  useEffect(() => {
    let active = true;
    void ensureWallTextFontLoaded(effectiveFontId).then((loaded) => {
      if (active && loaded) {
        setFontGeneration((g) => g + 1);
      }
    });
    return () => {
      active = false;
    };
  }, [effectiveFontId]);

  const plaqueW = Math.max(0.55, slot.maxWidth - 0.06);
  const plaqueH = Math.max(0.45, slot.maxHeight - 0.06);
  const backingDepth = Math.max(0.012, style.material.backingDepth);
  const activeColor = wallText.color || style.primaryColor;

  const acquired = useMemo(
    () =>
      sharedWallTextTextureCache.acquire({
        text: resolved.text,
        direction: resolved.direction,
        styleId: style.id,
        fontId: effectiveFontId,
        color: activeColor,
        scale: wallText.scale ?? style.defaultScale,
        slotWidth: plaqueW,
        slotHeight: plaqueH,
        fontGeneration,
      }),
    [
      resolved.text,
      resolved.direction,
      style.id,
      style.defaultScale,
      effectiveFontId,
      activeColor,
      wallText.scale,
      plaqueW,
      plaqueH,
      fontGeneration,
    ],
  );

  useEffect(() => {
    const keyToRelease = acquired.key;
    return () => {
      sharedWallTextTextureCache.release(keyToRelease);
    };
  }, [acquired.key]);

  // Animation refs (zero React re-renders per frame)
  const rootRef = useRef<THREE.Group>(null);
  const revealCurtainRef = useRef<THREE.Mesh>(null);
  const glowMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const bulbMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const balloonGroupRef = useRef<THREE.Group>(null);
  const confettiGroupRef = useRef<THREE.Group>(null);
  const revealProgressRef = useRef(0);

  // Reset brush reveal when text/style/animation changes
  useEffect(() => {
    revealProgressRef.current = 0;
  }, [resolved.text, style.id, wallText.animation]);

  const effectiveAnimation = wallText.animation ?? style.defaultAnimation;

  useFrame(({ clock }, delta) => {
    const t = clock.getElapsedTime();

    // 1. Animated Brush reveal (respects reducedMotion)
    if (revealCurtainRef.current) {
      if (reducedMotion || effectiveAnimation !== "writeOn") {
        revealCurtainRef.current.visible = false;
      } else {
        revealProgressRef.current = Math.min(1, revealProgressRef.current + Math.min(delta, 0.05) * 0.55);
        const p = revealProgressRef.current;
        const remaining = Math.max(0, 1 - p);
        revealCurtainRef.current.visible = remaining > 0.005;
        revealCurtainRef.current.scale.x = Math.max(0.001, remaining);
        // Reveal LTR left->right or RTL right->left
        const sign = resolved.direction === "rtl" ? -1 : 1;
        revealCurtainRef.current.position.x = sign * (plaqueW * 0.5 * p);
      }
    }

    if (reducedMotion) {
      if (rootRef.current) rootRef.current.position.y = slot.position[1];
      return;
    }

    // 2. Gentle vertical float for float animation
    if (rootRef.current) {
      if (effectiveAnimation === "float") {
        rootRef.current.position.y = slot.position[1] + Math.sin(t * 1.8) * 0.014;
      } else {
        rootRef.current.position.y = slot.position[1];
      }
    }

    // 3. Soft neon / glow pulse
    if (glowMatRef.current) {
      const base = style.material.emissiveIntensity;
      glowMatRef.current.emissiveIntensity =
        effectiveAnimation === "glow" || style.decoration === "neon-halo"
          ? base * (0.85 + 0.25 * Math.sin(t * 2.6))
          : base;
    }

    // 4. Twinkling string-light bulbs
    if (bulbMatRef.current) {
      bulbMatRef.current.emissiveIntensity = 0.85 + 0.45 * Math.sin(t * 3.1);
    }

    // 5. Buoyant festive balloons bobbing gently
    if (balloonGroupRef.current) {
      balloonGroupRef.current.position.y = Math.sin(t * 2.1) * 0.032;
    }

    // 6. Subtle celebration confetti shimmer
    if (confettiGroupRef.current) {
      confettiGroupRef.current.position.y = Math.sin(t * 2.4) * 0.018;
    }
  });

  const rotRad = slot.rotationY * DEG_TO_RAD;
  const nx = Math.sin(rotRad);
  const nz = Math.cos(rotRad);
  // Standoff 14 mm from wall surface along inward wall normal -> zero wall clipping & zero z-fighting
  const standoff = 0.014;
  const posX = slot.position[0] + nx * standoff;
  const posZ = slot.position[2] + nz * standoff;

  const handleClick = onSelectSlot
    ? (e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        onSelectSlot(slot.id);
      }
    : undefined;

  const showWriteOnCurtain = !reducedMotion && effectiveAnimation === "writeOn";

  return (
    <group
      ref={rootRef}
      name={`wall-text-${wallText.id}`}
      position={[posX, slot.position[1], posZ]}
      rotation={[0, rotRad, 0]}
      onClick={handleClick}
    >
      {/* Backing slab / frame */}
      <mesh position={[0, 0, backingDepth * 0.5]}>
        <boxGeometry args={[plaqueW + 0.05, plaqueH + 0.05, backingDepth]} />
        <meshStandardMaterial
          color={highlighted ? "#E86A8A" : (style.material.backingBorderColor ?? "#C89F7B")}
          roughness={style.material.roughness}
          metalness={style.material.metalness}
          emissive={highlighted ? "#E86A8A" : (style.material.emissiveColor ?? "#000000")}
          emissiveIntensity={highlighted ? 0.35 : style.material.emissiveIntensity * 0.35}
        />
      </mesh>

      {/* Main high-DPI CanvasTexture message surface (crisp true-color contrast without washed-out emissive lift) */}
      <mesh position={[0, 0, backingDepth + 0.004]}>
        <planeGeometry args={[plaqueW, plaqueH]} />
        {style.decoration === "neon-halo" || style.decoration === "string-lights" ? (
          <meshStandardMaterial
            ref={glowMatRef}
            map={acquired.texture}
            roughness={0.25}
            metalness={0.05}
            emissive="#ffffff"
            emissiveMap={acquired.texture}
            emissiveIntensity={style.decoration === "neon-halo" ? 0.92 : 0.72}
            toneMapped={false}
          />
        ) : (
          <meshStandardMaterial
            ref={glowMatRef}
            map={acquired.texture}
            roughness={style.material.roughness}
            metalness={style.material.metalness * 0.25}
            emissive="#ffffff"
            emissiveMap={acquired.texture}
            emissiveIntensity={0.28}
          />
        )}
      </mesh>

      {/* Animated brush reveal veil (slides off smoothly along reading direction) */}
      {showWriteOnCurtain && (
        <mesh ref={revealCurtainRef} position={[0, 0, backingDepth + 0.009]}>
          <planeGeometry args={[plaqueW, plaqueH]} />
          <meshStandardMaterial
            color={style.surfaceBg ?? "#FFFDF9"}
            roughness={0.85}
          />
        </mesh>
      )}

      {/* Style-specific lightweight 3D physical accents (<= 6 simple meshes per plaque) */}
      {style.decoration === "chalk-frame" && (
        <mesh position={[0, -plaqueH * 0.5 - 0.035, backingDepth + 0.028]}>
          <boxGeometry args={[plaqueW * 0.72, 0.032, 0.055]} />
          <meshStandardMaterial color="#8C6239" roughness={0.78} />
        </mesh>
      )}

      {style.decoration === "string-lights" && (
        <group position={[0, plaqueH * 0.5 + 0.02, backingDepth + 0.025]}>
          {[-0.4, -0.2, 0, 0.2, 0.4].map((frac) => (
            <mesh key={frac} position={[plaqueW * frac, -Math.cos(frac * Math.PI) * 0.03, 0]}>
              <sphereGeometry args={[0.022, 10, 10]} />
              <meshStandardMaterial
                ref={frac === 0 ? bulbMatRef : undefined}
                color="#FFF7D6"
                emissive="#FFD166"
                emissiveIntensity={1.0}
                roughness={0.25}
              />
            </mesh>
          ))}
        </group>
      )}

      {style.decoration === "balloons" && (
        <group ref={balloonGroupRef} position={[0, 0, backingDepth + 0.05]}>
          <mesh position={[-plaqueW * 0.54, plaqueH * 0.26, 0]} scale={[0.85, 1.08, 0.85]}>
            <sphereGeometry args={[0.09, 14, 14]} />
            <meshStandardMaterial color="#FF6B9D" roughness={0.25} metalness={0.08} />
          </mesh>
          <mesh position={[plaqueW * 0.54, plaqueH * 0.24, 0]} scale={[0.85, 1.08, 0.85]}>
            <sphereGeometry args={[0.085, 14, 14]} />
            <meshStandardMaterial color="#FFD166" roughness={0.25} metalness={0.08} />
          </mesh>
        </group>
      )}

      {style.decoration === "flower-wreath" && (
        <group position={[0, 0, backingDepth + 0.022]}>
          {[
            [-plaqueW * 0.47, plaqueH * 0.44, "#F28BA8"],
            [plaqueW * 0.47, plaqueH * 0.44, "#FFB3C6"],
            [-plaqueW * 0.47, -plaqueH * 0.44, "#F7B267"],
            [plaqueW * 0.47, -plaqueH * 0.44, "#E86A8A"],
          ].map(([fx, fy, col], idx) => (
            <mesh key={idx} position={[fx as number, fy as number, 0]}>
              <dodecahedronGeometry args={[0.042, 0]} />
              <meshStandardMaterial color={col as string} roughness={0.6} />
            </mesh>
          ))}
        </group>
      )}

      {style.decoration === "confetti" && (
        <group ref={confettiGroupRef} position={[0, 0, backingDepth + 0.025]}>
          {[
            [-plaqueW * 0.52, plaqueH * 0.42, "#FF5D8F", 0.3],
            [plaqueW * 0.52, plaqueH * 0.38, "#38BDF8", -0.4],
            [-plaqueW * 0.5, -plaqueH * 0.38, "#FFD166", 0.5],
            [plaqueW * 0.5, -plaqueH * 0.4, "#A855F7", -0.25],
          ].map(([cx, cy, col, rot], idx) => (
            <mesh key={idx} position={[cx as number, cy as number, 0]} rotation={[0, 0, rot as number]}>
              <boxGeometry args={[0.045, 0.022, 0.008]} />
              <meshStandardMaterial color={col as string} roughness={0.4} metalness={0.2} />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
});
