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
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // On SphereGeometry, V=0 is zenith (top), V=0.5 is eye-level horizon, V=1 is nadir.
  // Keep top->horizon->bottom transition cleanly inside the visible upper sky dome!
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, sky.topColor);
  grad.addColorStop(0.38, sky.topColor);
  if (sky.horizonColor) {
    grad.addColorStop(0.47, sky.horizonColor);
  }
  grad.addColorStop(0.55, sky.bottomColor);
  grad.addColorStop(1, sky.bottomColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  if (sky.type === "garden-horizon") {
    // Soft distant treeline / meadow horizon silhouette right along the equator
    ctx.fillStyle = "rgba(116, 138, 102, 0.32)";
    ctx.beginPath();
    ctx.moveTo(0, 256);
    for (let x = 0; x <= 512; x += 16) {
      const y = 138 + Math.sin(x * 0.045) * 6 + Math.cos(x * 0.02) * 4;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(512, 256);
    ctx.closePath();
    ctx.fill();
  } else if (sky.type === "gradient-stars") {
    // Keep the sky dome a smooth, artifact-free deep twilight gradient;
    // crisp pinpoint stars are rendered in 3D via instanced star particles overhead.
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
      // Justified exception (Part 1.3): inverted sky dome surrounds the camera at all headings.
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
  effectsEnabled = true,
}: {
  pack: ThemePack;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number; maxRoomHeight: number };
  qualityTier: QualityTier;
  effectsEnabled?: boolean;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummyRef = useRef<THREE.Object3D>(new THREE.Object3D());

  const activeSpecs = useMemo(
    () => (pack.particles ?? []).filter((p) => p.type !== "none" && p.count > 0),
    [pack.particles],
  );
  const primarySpec = activeSpecs[0] ?? null;

  const initialTierRef = useRef<QualityTier>(qualityTier);
  const qCfg = getQualityTierConfig(initialTierRef.current);
  // Part 1.2 #7: Adaptive quality step-down may pause motion or lower resolution,
  // but must NEVER remove or change InstancedMesh object counts mid-session.
  const count = useMemo(() => {
    if (!primarySpec) return 0;
    if (initialTierRef.current === "low" && typeof primarySpec.lowEndCount === "number") {
      return primarySpec.lowEndCount;
    }
    return Math.min(180, Math.round(primarySpec.count * qCfg.particleScale));
  }, [primarySpec, qCfg.particleScale]);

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

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || seeds.length === 0) return;
    const minX = bounds.minX - 1.5;
    const maxX = bounds.maxX + 1.5;
    const minZ = bounds.minZ - 1.5;
    const maxZ = bounds.maxZ + 1.5;
    const maxY = Math.max(4.0, bounds.maxRoomHeight + 7.5);
    const box = new THREE.Box3(
      new THREE.Vector3(minX, -0.5, minZ),
      new THREE.Vector3(maxX, maxY, maxZ),
    );
    mesh.boundingBox = box;
    mesh.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  }, [bounds, seeds.length]);

  const timeRef = useRef(0);
  useFrame((_state, delta) => {
    const mesh = meshRef.current;
    if (!mesh || !primarySpec || seeds.length === 0) return;
    if (!effectsEnabled) return;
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
      name="theme_particles"
      ref={meshRef}
      args={[undefined, undefined, seeds.length]}
      geometry={geom}
      material={mat}
    />
  );
});
