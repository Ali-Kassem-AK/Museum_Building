import { memo, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { ThemePack, ThemeSkySpec } from "@our-museum/shared";
import { getQualityTierConfig, type QualityTier } from "../../walk/qualityTier.js";

/**
 * Phase 9 Declarative Sky & Particles Renderer (Section 3.3).
 *
 * - Supports all 4 sky types: `gradient`, `gradient-stars`, `garden-horizon`, `interior-clerestory`
 *   using a single lightweight sky dome texture (1 draw call, disposed cleanly on theme change).
 * - Supports all particle types: `petals`, `fireflies`, `stars`, `dust-motes`, `embers`, `none`
 *   via a single InstancedMesh with ZERO per-frame allocations, scaled down automatically on low tier.
 */

function paintSkyTexture(sky: ThemeSkySpec): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, sky.topColor);
  if (sky.horizonColor) {
    grad.addColorStop(0.54, sky.horizonColor);
  }
  grad.addColorStop(0.7, sky.bottomColor);
  grad.addColorStop(1, sky.bottomColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  if (sky.type === "garden-horizon") {
    // Soft distant treeline / meadow horizon silhouette below equator
    ctx.fillStyle = "rgba(116, 138, 102, 0.35)";
    ctx.beginPath();
    ctx.moveTo(0, 256);
    for (let x = 0; x <= 256; x += 16) {
      const y = 148 + Math.sin(x * 0.09) * 8 + Math.cos(x * 0.04) * 5;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(256, 256);
    ctx.closePath();
    ctx.fill();
  } else if (sky.type === "gradient-stars") {
    // Deterministic subtle stars in upper hemisphere
    let s = 0x51a7beef;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const count = Math.round(90 + (sky.starDensity ?? 0.7) * 140);
    for (let i = 0; i < count; i += 1) {
      const x = rand() * 256;
      const y = rand() * 145;
      const r = 0.6 + rand() * 1.3;
      ctx.fillStyle = i % 7 === 0 ? "#F6DBA0" : "#E8F0FF";
      ctx.globalAlpha = 0.45 + rand() * 0.5;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export const ThemeSkyDome = memo(function ThemeSkyDome({
  pack,
  center,
  radius,
}: {
  pack: ThemePack;
  center: [number, number, number];
  radius: number;
}) {
  const skySpec: ThemeSkySpec = useMemo(
    () =>
      pack.sky ?? {
        type: "gradient",
        topColor: pack.skybox.colorTop ?? pack.palette.background,
        bottomColor: pack.skybox.colorBottom ?? pack.palette.background,
      },
    [pack],
  );

  const skyTex = useMemo(() => paintSkyTexture(skySpec), [skySpec]);
  const geom = useMemo(() => new THREE.SphereGeometry(1, 16, 12), []);
  const mat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: skyTex ?? undefined,
        color: skyTex ? "#ffffff" : skySpec.bottomColor,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    [skyTex, skySpec.bottomColor],
  );

  useEffect(() => {
    return () => {
      skyTex?.dispose();
      geom.dispose();
      mat.dispose();
    };
  }, [skyTex, geom, mat]);

  const domeRadius = Math.max(48, Math.min(180, radius));
  return (
    <mesh
      name="theme-sky-dome"
      position={center}
      scale={[domeRadius, domeRadius, domeRadius]}
      geometry={geom}
      material={mat}
      frustumCulled={false}
    />
  );
});

interface ParticleSeed {
  x0: number;
  y0: number;
  z0: number;
  phase: number;
  speed: number;
  drift: number;
  size: number;
}

export const ThemeParticlesLayer = memo(function ThemeParticlesLayer({
  pack,
  bounds,
  qualityTier,
}: {
  pack: ThemePack;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number; maxRoomHeight: number };
  qualityTier: QualityTier;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummyRef = useRef<THREE.Object3D>(new THREE.Object3D());

  const activeSpecs = useMemo(
    () => (pack.particles ?? []).filter((p) => p.type !== "none" && p.count > 0),
    [pack.particles],
  );
  const primarySpec = activeSpecs[0] ?? null;

  const qCfg = getQualityTierConfig(qualityTier);
  const count = useMemo(() => {
    if (!primarySpec) return 0;
    if (qualityTier === "low" && typeof primarySpec.lowEndCount === "number") {
      return primarySpec.lowEndCount;
    }
    return Math.min(180, Math.round(primarySpec.count * qCfg.particleScale));
  }, [primarySpec, qualityTier, qCfg.particleScale]);

  const seeds = useMemo<ParticleSeed[]>(() => {
    if (!primarySpec || count <= 0) return [];
    let h = 0x2f6e2b1;
    for (let i = 0; i < pack.themeId.length; i += 1) {
      h = Math.imul(h ^ pack.themeId.charCodeAt(i), 16777619) >>> 0;
    }
    const rand = () => {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      return h / 4294967296;
    };

    const spanX = Math.max(4, bounds.maxX - bounds.minX);
    const spanZ = Math.max(4, bounds.maxZ - bounds.minZ);
    const maxY = Math.max(3.2, bounds.maxRoomHeight + (primarySpec.type === "stars" ? 5.5 : 0.8));
    const baseSize = primarySpec.size ?? (primarySpec.type === "petals" ? 0.065 : primarySpec.type === "stars" ? 0.075 : 0.045);

    const out: ParticleSeed[] = [];
    for (let i = 0; i < count; i += 1) {
      out.push({
        x0: bounds.minX + rand() * spanX,
        y0: primarySpec.type === "stars" ? bounds.maxRoomHeight + 1.5 + rand() * 5.0 : 0.4 + rand() * (maxY - 0.5),
        z0: bounds.minZ + rand() * spanZ,
        phase: rand() * Math.PI * 2,
        speed: (primarySpec.speed ?? 0.35) * (0.65 + rand() * 0.7),
        drift: 0.2 + rand() * 0.45,
        size: baseSize * (0.7 + rand() * 0.65),
      });
    }
    return out;
  }, [primarySpec, count, pack.themeId, bounds]);

  const geom = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  const mat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: primarySpec?.color ?? pack.palette.accent,
        transparent: true,
        opacity: primarySpec?.type === "dust-motes" ? 0.36 : primarySpec?.type === "stars" ? 0.82 : 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    [primarySpec?.color, primarySpec?.type, pack.palette.accent],
  );

  useEffect(() => {
    return () => {
      geom.dispose();
      mat.dispose();
    };
  }, [geom, mat]);

  const timeRef = useRef(0);
  useFrame((_state, delta) => {
    const mesh = meshRef.current;
    if (!mesh || !primarySpec || seeds.length === 0) return;
    if (typeof document !== "undefined" && document.hidden) return;
    timeRef.current += Math.min(0.08, delta);
    const t = timeRef.current;
    const dummy = dummyRef.current;
    const maxY = Math.max(3.2, bounds.maxRoomHeight);

    for (let i = 0; i < seeds.length; i += 1) {
      const s = seeds[i]!;
      let px = s.x0;
      let py = s.y0;
      let pz = s.z0;
      let scaleY = s.size;

      if (primarySpec.type === "petals") {
        // Gentle falling & swaying blossom petals
        py = maxY - (((maxY - s.y0) + t * s.speed * 0.85) % (maxY - 0.15));
        px = s.x0 + Math.sin(t * 0.9 + s.phase) * s.drift;
        pz = s.z0 + Math.cos(t * 0.7 + s.phase) * s.drift * 0.7;
        dummy.rotation.set(t * 1.1 + s.phase, t * 0.8 + s.phase, t * 0.6);
        scaleY = s.size * 0.65;
      } else if (primarySpec.type === "fireflies" || primarySpec.type === "dust-motes") {
        px = s.x0 + Math.sin(t * s.speed + s.phase) * s.drift;
        py = 0.5 + ((s.y0 + Math.sin(t * s.speed * 1.3 + s.phase) * 0.35) % (maxY - 0.6));
        pz = s.z0 + Math.cos(t * s.speed * 0.8 + s.phase) * s.drift;
        dummy.rotation.set(0, t * 0.4 + s.phase, 0);
      } else if (primarySpec.type === "embers") {
        py = 0.2 + ((s.y0 + t * s.speed * 0.9) % (maxY - 0.5));
        px = s.x0 + Math.sin(t * 1.5 + s.phase) * 0.18;
        dummy.rotation.set(0, s.phase, 0);
      } else {
        // Stars twinkling gently overhead
        const pulse = 0.75 + Math.sin(t * 2.2 + s.phase) * 0.25;
        dummy.rotation.set(Math.PI / 2, 0, s.phase);
        scaleY = s.size * pulse;
      }

      dummy.position.set(px, py, pz);
      dummy.scale.set(s.size, scaleY, s.size);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  if (!primarySpec || seeds.length === 0) return null;

  return (
    <instancedMesh
      key={`${pack.themeId}:${seeds.length}`}
      ref={meshRef}
      args={[geom, mat, seeds.length]}
      frustumCulled={false}
    />
  );
});
