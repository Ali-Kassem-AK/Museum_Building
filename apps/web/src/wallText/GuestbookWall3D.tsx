import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import {
  resolveWallTextContent,
  type GuestbookEntry,
  type Locale,
  type MuseumSlot,
  type MuseumWallText,
} from "@our-museum/shared";
import { ensureWallTextFontLoaded } from "./fontLoader.js";
import { renderGuestbookWallToCanvas } from "./wallTextCanvas.js";
import { detectPrefersReducedMotion } from "./WallTextMesh.js";

const DEG_TO_RAD = Math.PI / 180;
export const GUESTBOOK_WALL_PAGE_SIZE = 6;

export interface GuestbookWall3DProps {
  slot: MuseumSlot;
  titleWallText?: MuseumWallText;
  entries: readonly GuestbookEntry[];
  locale: Locale;
  allowGuestbook: boolean;
  page?: number;
  reducedMotion?: boolean;
  highlighted?: boolean;
  onOpenGuestbook?: () => void;
}

/**
 * Physical 3D Guestbook Wall mounted on the museum's dedicated `special: "guestbook"` slot.
 * Renders header title + up to 6 note cards per page onto a single crisp CanvasTexture (1 draw call)
 * with a gentle pulse when a new live entry arrives.
 */
export const GuestbookWall3D = memo(function GuestbookWall3D({
  slot,
  titleWallText,
  entries,
  locale,
  allowGuestbook,
  page = 0,
  reducedMotion: reducedMotionProp,
  highlighted = false,
  onOpenGuestbook,
}: GuestbookWall3DProps) {
  const [fontGen, setFontGen] = useState(0);
  const reducedMotion = reducedMotionProp ?? detectPrefersReducedMotion();
  const groupRef = useRef<THREE.Group>(null);
  const prevCountRef = useRef(entries.length);
  const pulseRef = useRef(0);

  const resolvedTitle = useMemo(() => {
    if (titleWallText) {
      return resolveWallTextContent(
        titleWallText.text,
        locale,
        titleWallText.direction ?? "auto",
      );
    }
    return {
      text: locale === "ar" ? "دفتر الزوار ✍️" : "Our Guestbook ✍️",
      languageUsed: locale,
      direction: (locale === "ar" ? "rtl" : "ltr") as "ltr" | "rtl",
    };
  }, [titleWallText, locale]);

  useEffect(() => {
    let active = true;
    const neededFont =
      titleWallText?.fontId ?? (locale === "ar" ? "aref-ruqaa" : "playfair");
    void Promise.all([
      ensureWallTextFontLoaded(neededFont),
      ensureWallTextFontLoaded(locale === "ar" ? "cairo" : "nunito"),
    ]).then(() => {
      if (active) setFontGen((g) => g + 1);
    });
    return () => {
      active = false;
    };
  }, [titleWallText?.fontId, locale]);

  // Trigger a gentle welcoming pulse whenever a new live entry arrives
  useEffect(() => {
    if (entries.length > prevCountRef.current && !reducedMotion) {
      pulseRef.current = 1;
    }
    prevCountRef.current = entries.length;
  }, [entries.length, reducedMotion]);

  useFrame((_state, delta) => {
    if (!groupRef.current) return;
    if (pulseRef.current > 0 && !reducedMotion) {
      pulseRef.current = Math.max(0, pulseRef.current - Math.min(delta, 0.05) * 2.2);
      const bump = 1 + Math.sin(pulseRef.current * Math.PI) * 0.035;
      groupRef.current.scale.set(bump, bump, 1);
    } else if (groupRef.current.scale.x !== 1) {
      groupRef.current.scale.set(1, 1, 1);
    }
  });

  const boardW = Math.max(1.2, slot.maxWidth - 0.04);
  const boardH = Math.max(0.95, slot.maxHeight - 0.04);

  const texture = useMemo(() => {
    const canvas = renderGuestbookWallToCanvas({
      title: resolvedTitle.text,
      titleDirection: resolvedTitle.direction,
      styleId: titleWallText?.styleId ?? "handwritten-ink",
      fontId: titleWallText?.fontId,
      color: titleWallText?.color,
      entries,
      page,
      pageSize: GUESTBOOK_WALL_PAGE_SIZE,
      locale,
      allowGuestbook,
      slotWidth: boardW,
      slotHeight: boardH,
      fontGeneration: fontGen,
    });
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }, [
    resolvedTitle.text,
    resolvedTitle.direction,
    titleWallText?.styleId,
    titleWallText?.fontId,
    titleWallText?.color,
    entries,
    page,
    locale,
    allowGuestbook,
    boardW,
    boardH,
    fontGen,
  ]);

  useEffect(() => {
    return () => {
      texture.dispose();
    };
  }, [texture]);

  const rotRad = slot.rotationY * DEG_TO_RAD;
  const nx = Math.sin(rotRad);
  const nz = Math.cos(rotRad);
  const posX = slot.position[0] + nx * 0.015;
  const posZ = slot.position[2] + nz * 0.015;

  const handleClick = onOpenGuestbook
    ? (e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        onOpenGuestbook();
      }
    : undefined;

  return (
    <group
      ref={groupRef}
      name="guestbook-wall-3d"
      position={[posX, slot.position[1], posZ]}
      rotation={[0, rotRad, 0]}
      onClick={handleClick}
    >
      {/* Wooden museum guestbook board backing */}
      <mesh position={[0, 0, 0.014]}>
        <boxGeometry args={[boardW + 0.08, boardH + 0.08, 0.028]} />
        <meshStandardMaterial
          color={highlighted ? "#E86A8A" : "#C89B74"}
          roughness={0.72}
          metalness={0.05}
          emissive={highlighted ? "#E86A8A" : "#000000"}
          emissiveIntensity={highlighted ? 0.3 : 0}
        />
      </mesh>
      {/* High-DPI CanvasTexture with title + styled note cards */}
      <mesh position={[0, 0, 0.032]}>
        <planeGeometry args={[boardW, boardH]} />
        <meshStandardMaterial
          map={texture}
          emissive="#ffffff"
          emissiveMap={texture}
          emissiveIntensity={0.24}
          roughness={0.82}
          metalness={0.02}
        />
      </mesh>
    </group>
  );
});
