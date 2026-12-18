import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MuseumLayout } from "@our-museum/shared";
import { useAppStore } from "../store.js";
import { resolveHostSpawn } from "../walk/generatedLayoutMeshData.js";
import { generateDemoArtworksForLayout } from "../artwork/demoArtworks.js";
import {
  DEBUG_SHAPE_OPTIONS,
  DEBUG_THEME_PROFILES,
  INITIAL_DEBUG_FORM_STATE,
  buildLayoutExportFilename,
  buildMinimapDoorSegments,
  getDebugThemeProfile,
  runLayoutDebugGeneration,
  type DebugShapeOverride,
  type LayoutDebugFormState,
  type SalonDebugChoice,
} from "./layoutDebugModel.js";

const FORM_STORAGE_KEY = "our-museum:layout-debug-form:v1";

/**
 * Persists ONLY lightweight debugger input form fields in sessionStorage so returning
 * from "Walk it" restores the developer's inputs. Never persists the generated MuseumLayout.
 */
function loadSavedDebugForm(): LayoutDebugFormState {
  if (typeof window === "undefined") return INITIAL_DEBUG_FORM_STATE;
  try {
    const raw = window.sessionStorage.getItem(FORM_STORAGE_KEY);
    if (!raw) return INITIAL_DEBUG_FORM_STATE;
    const parsed = JSON.parse(raw) as Partial<LayoutDebugFormState>;
    return {
      ...INITIAL_DEBUG_FORM_STATE,
      ...(typeof parsed.photoCount === "string" ? { photoCount: parsed.photoCount } : {}),
      ...(typeof parsed.videosEnabled === "boolean" ? { videosEnabled: parsed.videosEnabled } : {}),
      ...(typeof parsed.videoCount === "string" ? { videoCount: parsed.videoCount } : {}),
      ...(typeof parsed.textWallAuto === "boolean" ? { textWallAuto: parsed.textWallAuto } : {}),
      ...(typeof parsed.textWallCount === "string" ? { textWallCount: parsed.textWallCount } : {}),
      ...(typeof parsed.seed === "string" ? { seed: parsed.seed } : {}),
      ...(typeof parsed.themeId === "string" ? { themeId: parsed.themeId } : {}),
      ...(typeof parsed.shapeOverride === "string" &&
      DEBUG_SHAPE_OPTIONS.some((o) => o.value === parsed.shapeOverride)
        ? { shapeOverride: parsed.shapeOverride as DebugShapeOverride }
        : {}),
      ...(typeof parsed.wallSpacing === "string" ? { wallSpacing: parsed.wallSpacing } : {}),
      ...(typeof parsed.roomHeight === "string" ? { roomHeight: parsed.roomHeight } : {}),
      ...(parsed.salonMode === "auto" || parsed.salonMode === "on" || parsed.salonMode === "off"
        ? { salonMode: parsed.salonMode }
        : {}),
      ...(typeof parsed.includeBenches === "boolean" ? { includeBenches: parsed.includeBenches } : {}),
      ...(typeof parsed.showColliders === "boolean" ? { showColliders: parsed.showColliders } : {}),
      ...(typeof parsed.showRoomLabels === "boolean" ? { showRoomLabels: parsed.showRoomLabels } : {}),
    };
  } catch {
    return INITIAL_DEBUG_FORM_STATE;
  }
}

function MinimapInset({ layout }: { layout: MuseumLayout }) {
  const [minX, minZ] = layout.minimap.bounds.min;
  const [maxX, maxZ] = layout.minimap.bounds.max;
  const worldW = Math.max(1, maxX - minX);
  const worldH = Math.max(1, maxZ - minZ);
  const w = 240;
  const h = 160;
  const pad = 10;
  const scale = Math.min((w - pad * 2) / worldW, (h - pad * 2) / worldH);
  const offX = pad + (w - pad * 2 - worldW * scale) / 2;
  const offY = pad + (h - pad * 2 - worldH * scale) / 2;
  const tx = (x: number) => offX + (x - minX) * scale;
  const tz = (z: number) => offY + (maxZ - z) * scale;
  const doorSegments = buildMinimapDoorSegments(layout);

  return (
    <div
      className="rounded-2xl p-3"
      style={{
        background: "var(--om-surface)",
        border: "1px solid var(--om-border-soft)",
      }}
    >
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
          Minimap Bounds (L{layout.minimap.levels})
        </span>
        <span className="text-[11px] font-mono" style={{ color: "var(--om-ink-muted)" }}>
          {Math.round(worldW)}×{Math.round(worldH)} m
        </span>
      </div>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-auto rounded-lg"
        style={{ background: "#faf7f4", border: "1px solid #eadfe5" }}
        aria-label="Minimap overview"
      >
        <rect
          x={tx(minX)}
          y={tz(maxZ)}
          width={worldW * scale}
          height={worldH * scale}
          fill="none"
          stroke="#d6c8d0"
          strokeWidth="1"
          strokeDasharray="3,2"
        />
        {layout.rooms.map((r) => {
          const pts = r.footprint.map(([fx, fz]) => `${tx(fx).toFixed(1)},${tz(fz).toFixed(1)}`).join(" ");
          const fill =
            r.kind === "lobby"
              ? "#f9a8d4"
              : r.kind === "hall"
                ? "#fcd34d"
                : r.kind === "cinema"
                  ? "#c4b5fd"
                  : r.kind === "nook"
                    ? "#86efac"
                    : "#bfdbfe";
          return (
            <polygon
              key={r.id}
              points={pts}
              fill={fill}
              fillOpacity={0.75}
              stroke="#3a2c35"
              strokeWidth="0.9"
            />
          );
        })}
        <g data-testid="minimap-doors">
          {doorSegments.map((d) => (
            <line
              key={d.id}
              data-testid="minimap-door"
              x1={tx(d.x1).toFixed(1)}
              y1={tz(d.z1).toFixed(1)}
              x2={tx(d.x2).toFixed(1)}
              y2={tz(d.z2).toFixed(1)}
              stroke="#f59e0b"
              strokeWidth={Math.max(1.8, Math.min(3.2, 0.3 * scale))}
              strokeLinecap="round"
            />
          ))}
        </g>
        {layout.spawnPoints.map((sp) => (
          <circle
            key={sp.id}
            cx={tx(sp.position[0])}
            cy={tz(sp.position[2])}
            r={3.2}
            fill={sp.role === "host" ? "#2563eb" : "#db2777"}
            stroke="#ffffff"
            strokeWidth="1"
          />
        ))}
      </svg>
      <div className="mt-1.5 text-[11px] font-mono" style={{ color: "var(--om-ink-muted)" }}>
        min [{minX}, {minZ}] · max [{maxX}, {maxZ}]
      </div>
    </div>
  );
}

export function LayoutDebugView() {
  const setView = useAppStore((s) => s.setView);
  const enterGeneratedWalk = useAppStore((s) => s.enterGeneratedWalk);
  const [form, setForm] = useState<LayoutDebugFormState>(loadSavedDebugForm);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(FORM_STORAGE_KEY, JSON.stringify(form));
    } catch {
      // Ignore restricted sessionStorage environments
    }
  }, [form]);

  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; panX: number; panY: number } | null>(
    null,
  );

  const result = useMemo(() => runLayoutDebugGeneration(form), [form]);

  const handleWalkIt = useCallback(() => {
    if (!result.ok) return;
    const spawn = resolveHostSpawn(result.layout);
    const artworks = generateDemoArtworksForLayout(result.layout);
    enterGeneratedWalk(
      result.layout,
      { x: spawn.x, z: spawn.z, yawRad: spawn.yawRad },
      { artworks, themeId: form.themeId },
    );
  }, [enterGeneratedWalk, result, form.themeId]);

  const updateField = useCallback(<K extends keyof LayoutDebugFormState>(key: K, value: LayoutDebugFormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  }, []);

  const handleThemeChange = useCallback((themeId: string) => {
    const profile = getDebugThemeProfile(themeId);
    setForm((prev) => ({
      ...prev,
      themeId,
      wallSpacing: String(profile.layoutPreferences.wallSpacingPerArtwork),
      roomHeight: String(profile.layoutPreferences.roomHeight),
      shapeOverride: "theme",
    }));
  }, []);

  const handleVideosToggle = useCallback((enabled: boolean) => {
    setForm((prev) => {
      const current = Number(prev.videoCount);
      const nextCount = enabled
        ? Number.isFinite(current) && current > 0
          ? prev.videoCount
          : "1"
        : "0";
      return { ...prev, videosEnabled: enabled, videoCount: nextCount };
    });
  }, []);

  const handleRandomSeed = useCallback(() => {
    // Deterministic-friendly numeric seed derived from current seed hash + step
    setForm((prev) => {
      const n = Number(prev.seed);
      const nextSeed = Number.isSafeInteger(n) ? ((Math.abs(n) * 1664525 + 1013904223) % 900000) + 100000 : 202601;
      return { ...prev, seed: String(nextSeed) };
    });
  }, []);

  const handleResetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const handleDownloadJson = useCallback(() => {
    if (!result.ok) return;
    const blob = new Blob([result.jsonString], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = buildLayoutExportFilename(result.layout);
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [result]);

  const handleCopyJson = useCallback(async () => {
    if (!result.ok) return;
    try {
      await navigator.clipboard.writeText(result.jsonString);
      setCopiedNotice("Copied JSON");
      window.setTimeout(() => setCopiedNotice(null), 1800);
    } catch {
      setCopiedNotice("Clipboard unavailable");
      window.setTimeout(() => setCopiedNotice(null), 1800);
    }
  }, [result]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        panX: pan.x,
        panY: pan.y,
      };
    },
    [pan.x, pan.y],
  );

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    setPan({
      x: d.panX + (e.clientX - d.startX),
      y: d.panY + (e.clientY - d.startY),
    });
  }, []);

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (d && d.pointerId === e.pointerId) {
      dragRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  }, []);

  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    setZoom((z) => Math.max(0.4, Math.min(4, Math.round(z * factor * 100) / 100)));
  }, []);

  return (
    <div className="max-w-[1440px] mx-auto px-3 sm:px-5 py-4" data-testid="layout-debug-view">
      {/* Top Dev-Only Bar */}
      <div
        className="rounded-2xl px-4 py-3 mb-4 flex flex-wrap items-center justify-between gap-2"
        style={{
          background: "var(--om-surface)",
          border: "1px solid var(--om-border-soft)",
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide uppercase"
            style={{ background: "#fef3c7", color: "#92400e", border: "1px solid #fcd34d" }}
          >
            DEV ONLY · #layout-debug
          </span>
          <h1 className="text-base sm:text-lg font-bold m-0" style={{ color: "var(--om-ink)" }}>
            Museum Layout Top-Down Inspector
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleWalkIt}
            disabled={!result.ok}
            data-testid="walk-it-btn"
            className="min-h-[44px] rounded-full px-4 text-xs sm:text-sm font-bold disabled:opacity-40"
            style={{
              background: "#be185d",
              color: "#ffffff",
            }}
          >
            Walk it (3D)
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            disabled={!result.ok}
            data-testid="download-json-btn"
            className="min-h-[44px] rounded-full px-4 text-xs sm:text-sm font-bold disabled:opacity-40"
            style={{
              background: "var(--om-primary)",
              color: "var(--om-ink)",
            }}
          >
            Download JSON
          </button>
          <button
            type="button"
            onClick={handleCopyJson}
            disabled={!result.ok}
            className="min-h-[44px] rounded-full px-3 text-xs sm:text-sm font-semibold border disabled:opacity-40"
            style={{
              background: "var(--om-surface-soft)",
              borderColor: "var(--om-border-soft)",
              color: "var(--om-ink)",
            }}
          >
            {copiedNotice ?? "Copy JSON"}
          </button>
          <button
            type="button"
            onClick={() => setView("home")}
            className="min-h-[44px] rounded-full px-3 text-xs sm:text-sm font-semibold border"
            style={{
              background: "var(--om-surface)",
              borderColor: "var(--om-border-soft)",
              color: "var(--om-ink-muted)",
            }}
          >
            ← Exit
          </button>
        </div>
      </div>

      {/* Main Responsive Grid: Sidebar Controls + Viewport */}
      <div className="grid gap-4 lg:grid-cols-[330px_1fr] items-start">
        {/* Controls & Stats Column */}
        <aside className="flex flex-col gap-3">
          {/* Generator Inputs (Strictly Free-Typed — No Preset Count Buttons) */}
          <section
            className="rounded-2xl p-4 flex flex-col gap-3"
            style={{
              background: "var(--om-surface)",
              border: "1px solid var(--om-border-soft)",
            }}
          >
            <h2 className="text-xs font-bold uppercase tracking-wider m-0" style={{ color: "var(--om-ink-muted)" }}>
              Inputs (Free-Typed)
            </h2>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1 text-xs font-semibold">
                <span>Photos (0–500)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  data-testid="input-photo-count"
                  value={form.photoCount}
                  onChange={(e) => updateField("photoCount", e.target.value)}
                  className="min-h-[44px] rounded-xl px-3 text-sm font-mono border"
                  style={{ borderColor: "var(--om-border-soft)", background: "#ffffff" }}
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold">
                <span>Videos (0–100)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  data-testid="input-video-count"
                  value={form.videoCount}
                  onChange={(e) => updateField("videoCount", e.target.value)}
                  className="min-h-[44px] rounded-xl px-3 text-sm font-mono border"
                  style={{ borderColor: "var(--om-border-soft)", background: "#ffffff" }}
                />
              </label>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold min-h-[36px] cursor-pointer">
              <input
                type="checkbox"
                data-testid="input-videos-enabled"
                checked={form.videosEnabled}
                onChange={(e) => handleVideosToggle(e.target.checked)}
                className="w-4 h-4 accent-pink-500"
              />
              <span>Videos enabled (adds cinema room + screen)</span>
            </label>

            <div className="flex items-end gap-2">
              <label className="flex items-center gap-2 text-xs font-semibold min-h-[44px] cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  data-testid="input-text-auto"
                  checked={form.textWallAuto}
                  onChange={(e) => updateField("textWallAuto", e.target.checked)}
                  className="w-4 h-4 accent-pink-500"
                />
                <span>Auto text walls</span>
              </label>
              <input
                type="number"
                inputMode="numeric"
                data-testid="input-text-count"
                disabled={form.textWallAuto}
                value={
                  form.textWallAuto && result.ok
                    ? String(result.layout.generation.inputs.textWallCount)
                    : form.textWallCount
                }
                onChange={(e) => updateField("textWallCount", e.target.value)}
                aria-label="Text wall count"
                className="min-h-[44px] w-full rounded-xl px-3 text-sm font-mono border disabled:opacity-60"
                style={{ borderColor: "var(--om-border-soft)", background: "#ffffff" }}
              />
            </div>

            <div className="flex items-end gap-2">
              <label className="flex flex-col gap-1 text-xs font-semibold flex-1">
                <span>Seed</span>
                <input
                  type="text"
                  data-testid="input-seed"
                  value={form.seed}
                  onChange={(e) => updateField("seed", e.target.value)}
                  className="min-h-[44px] rounded-xl px-3 text-sm font-mono border"
                  style={{ borderColor: "var(--om-border-soft)", background: "#ffffff" }}
                />
              </label>
              <button
                type="button"
                onClick={handleRandomSeed}
                data-testid="btn-random-seed"
                className="min-h-[44px] rounded-xl px-3 text-xs font-bold border shrink-0"
                style={{
                  background: "var(--om-surface-soft)",
                  borderColor: "var(--om-border-soft)",
                  color: "var(--om-ink)",
                }}
              >
                Next seed
              </button>
            </div>

            <label className="flex flex-col gap-1 text-xs font-semibold">
              <span>Theme preferences</span>
              <select
                data-testid="select-theme"
                value={form.themeId}
                onChange={(e) => handleThemeChange(e.target.value)}
                className="min-h-[44px] rounded-xl px-3 text-xs sm:text-sm border"
                style={{ borderColor: "var(--om-border-soft)", background: "#ffffff" }}
              >
                {DEBUG_THEME_PROFILES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-semibold">
              <span>Preferred shape override</span>
              <select
                data-testid="select-shape"
                value={form.shapeOverride}
                onChange={(e) => updateField("shapeOverride", e.target.value as DebugShapeOverride)}
                className="min-h-[44px] rounded-xl px-3 text-xs sm:text-sm border"
                style={{ borderColor: "var(--om-border-soft)", background: "#ffffff" }}
              >
                {DEBUG_SHAPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1 text-xs font-semibold">
                <span>Spacing (1.5–4.0 m)</span>
                <input
                  type="number"
                  step="0.1"
                  data-testid="input-wall-spacing"
                  value={form.wallSpacing}
                  onChange={(e) => updateField("wallSpacing", e.target.value)}
                  className="min-h-[44px] rounded-xl px-3 text-sm font-mono border"
                  style={{ borderColor: "var(--om-border-soft)", background: "#ffffff" }}
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold">
                <span>Height (2.5–12 m)</span>
                <input
                  type="number"
                  step="0.1"
                  data-testid="input-room-height"
                  value={form.roomHeight}
                  onChange={(e) => updateField("roomHeight", e.target.value)}
                  className="min-h-[44px] rounded-xl px-3 text-sm font-mono border"
                  style={{ borderColor: "var(--om-border-soft)", background: "#ffffff" }}
                />
              </label>
            </div>

            <label className="flex flex-col gap-1 text-xs font-semibold">
              <span>Salon 2-row hanging</span>
              <select
                data-testid="select-salon"
                value={form.salonMode}
                onChange={(e) => updateField("salonMode", e.target.value as SalonDebugChoice)}
                className="min-h-[44px] rounded-xl px-3 text-xs sm:text-sm border"
                style={{ borderColor: "var(--om-border-soft)", background: "#ffffff" }}
              >
                <option value="auto">Auto (dense tiers, height ≥ 3.2 m)</option>
                <option value="on">Force On (when height ≥ 3.2 m)</option>
                <option value="off">Force Off (single row)</option>
              </select>
            </label>

            {/* Layer & Prop Toggles (mapped 1:1 to real API options) */}
            <div className="grid grid-cols-3 gap-1.5 pt-1 text-xs font-semibold">
              <label className="flex items-center gap-1.5 min-h-[36px] cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="toggle-colliders"
                  checked={form.showColliders}
                  onChange={(e) => updateField("showColliders", e.target.checked)}
                  className="w-4 h-4 accent-pink-500"
                />
                <span>Colliders</span>
              </label>
              <label className="flex items-center gap-1.5 min-h-[36px] cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="toggle-labels"
                  checked={form.showRoomLabels}
                  onChange={(e) => updateField("showRoomLabels", e.target.checked)}
                  className="w-4 h-4 accent-pink-500"
                />
                <span>Labels</span>
              </label>
              <label className="flex items-center gap-1.5 min-h-[36px] cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="toggle-benches"
                  checked={form.includeBenches}
                  onChange={(e) => updateField("includeBenches", e.target.checked)}
                  className="w-4 h-4 accent-pink-500"
                />
                <span>Benches</span>
              </label>
            </div>
          </section>

          {/* Minimap Preview */}
          {result.ok && <MinimapInset layout={result.layout} />}

          {/* Live Statistics Panel */}
          {result.ok && (
            <section
              data-testid="layout-stats-panel"
              className="rounded-2xl p-4 flex flex-col gap-2 text-xs"
              style={{
                background: "var(--om-surface)",
                border: "1px solid var(--om-border-soft)",
              }}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider m-0" style={{ color: "var(--om-ink-muted)" }}>
                  Layout Stats
                </h2>
                <span
                  className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                  style={{
                    background: result.stats.allRoomsPhysicallyReachable && result.stats.allSlotsReachable ? "#dcfce7" : "#fee2e2",
                    color: result.stats.allRoomsPhysicallyReachable && result.stats.allSlotsReachable ? "#166534" : "#991b1b",
                  }}
                >
                  {result.stats.allRoomsPhysicallyReachable && result.stats.allSlotsReachable
                    ? "Reachable ✓"
                    : "Unreachable !"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 font-mono text-[12px]">
                <div>
                  <span className="text-[11px] font-sans block" style={{ color: "var(--om-ink-muted)" }}>
                    Tier / Shape
                  </span>
                  <strong>
                    {result.stats.tier} / {result.stats.shape}
                  </strong>
                </div>
                <div>
                  <span className="text-[11px] font-sans block" style={{ color: "var(--om-ink-muted)" }}>
                    Media Items
                  </span>
                  <strong>{result.mediaItemCount}</strong>
                </div>
                <div>
                  <span className="text-[11px] font-sans block" style={{ color: "var(--om-ink-muted)" }}>
                    Rooms / Doors
                  </span>
                  <strong>
                    {result.stats.roomCount} / {result.stats.doorCount}
                  </strong>
                </div>
                <div>
                  <span className="text-[11px] font-sans block" style={{ color: "var(--om-ink-muted)" }}>
                    Colliders / Props
                  </span>
                  <strong>
                    {result.stats.colliderCount} / {result.stats.propCount}
                  </strong>
                </div>
                <div className="col-span-2">
                  <span className="text-[11px] font-sans block" style={{ color: "var(--om-ink-muted)" }}>
                    Slots (img / vid / txt = total)
                  </span>
                  <strong>
                    {result.stats.slotsByKind.image} / {result.stats.slotsByKind.video} /{" "}
                    {result.stats.slotsByKind.text} = {result.stats.slotCount}
                    {result.stats.salonEnabled ? " (salon 2-row)" : ""}
                  </strong>
                </div>
                <div>
                  <span className="text-[11px] font-sans block" style={{ color: "var(--om-ink-muted)" }}>
                    Floor Area
                  </span>
                  <strong>{result.stats.floorAreaM2} m²</strong>
                </div>
                <div>
                  <span className="text-[11px] font-sans block" style={{ color: "var(--om-ink-muted)" }}>
                    Wall Length
                  </span>
                  <strong>{result.stats.totalWallLengthM} m</strong>
                </div>
                <div>
                  <span className="text-[11px] font-sans block" style={{ color: "var(--om-ink-muted)" }}>
                    Max Hops (cap ≤ {result.maxHopsCap})
                  </span>
                  <strong>{result.stats.maxHopsFromLobby} hops</strong>
                </div>
                <div>
                  <span className="text-[11px] font-sans block" style={{ color: "var(--om-ink-muted)" }}>
                    True Path (cap ≤ {result.maxWalkDistCapM} m)
                  </span>
                  <strong>{result.stats.trueWalkPathM} m</strong>
                </div>
                <div>
                  <span className="text-[11px] font-sans block" style={{ color: "var(--om-ink-muted)" }}>
                    Gen Time
                  </span>
                  <strong>{result.generationMs.toFixed(1)} ms</strong>
                </div>
                <div>
                  <span className="text-[11px] font-sans block" style={{ color: "var(--om-ink-muted)" }}>
                    JSON Size
                  </span>
                  <strong>{(result.jsonBytes / 1024).toFixed(1)} KB</strong>
                </div>
              </div>
            </section>
          )}
        </aside>

        {/* Top-Down SVG Floor Plan Stage */}
        <section
          className="rounded-2xl overflow-hidden flex flex-col"
          style={{
            background: "var(--om-surface)",
            border: "1px solid var(--om-border-soft)",
          }}
        >
          {/* Pan/Zoom Toolbar */}
          <div
            className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 border-b"
            style={{ borderColor: "var(--om-border-soft)" }}
          >
            <span className="text-xs font-semibold" style={{ color: "var(--om-ink-muted)" }}>
              Drag to pan · Scroll or buttons to zoom
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="btn-zoom-out"
                onClick={() => setZoom((z) => Math.max(0.4, Math.round((z / 1.25) * 100) / 100))}
                className="min-h-[36px] min-w-[36px] rounded-lg px-2.5 text-sm font-bold border"
                style={{ borderColor: "var(--om-border-soft)", background: "var(--om-surface-soft)" }}
                aria-label="Zoom out"
              >
                −
              </button>
              <span className="text-xs font-mono w-12 text-center" data-testid="zoom-readout">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                data-testid="btn-zoom-in"
                onClick={() => setZoom((z) => Math.min(4, Math.round(z * 1.25 * 100) / 100))}
                className="min-h-[36px] min-w-[36px] rounded-lg px-2.5 text-sm font-bold border"
                style={{ borderColor: "var(--om-border-soft)", background: "var(--om-surface-soft)" }}
                aria-label="Zoom in"
              >
                +
              </button>
              <button
                type="button"
                data-testid="btn-zoom-reset"
                onClick={handleResetView}
                className="min-h-[36px] rounded-lg px-2.5 text-xs font-semibold border"
                style={{ borderColor: "var(--om-border-soft)", background: "var(--om-surface)" }}
              >
                Reset
              </button>
            </div>
          </div>

          {/* Error Banner OR Live SVG Stage */}
          {!result.ok ? (
            <div
              data-testid="layout-error-panel"
              role="alert"
              className="m-4 rounded-2xl p-5"
              style={{
                background: "#fff1f2",
                border: "2px solid #fda4af",
                color: "#881337",
              }}
            >
              <div className="flex items-center gap-2 mb-2">
                <span
                  data-testid="layout-error-code"
                  className="rounded-full px-3 py-0.5 text-xs font-mono font-bold"
                  style={{ background: "#be123c", color: "#ffffff" }}
                >
                  {result.code}
                </span>
                <span className="text-sm font-bold">Layout generation rejected</span>
              </div>
              <p className="text-sm m-0 mb-3" data-testid="layout-error-message">
                {result.message}
              </p>
              {result.details && (
                <pre
                  className="text-[11px] font-mono rounded-xl p-3 overflow-auto max-h-64 m-0"
                  style={{ background: "#ffffff", border: "1px solid #fecdd3", color: "#4c0519" }}
                >
                  {JSON.stringify(result.details, null, 2)}
                </pre>
              )}
            </div>
          ) : (
            <div
              data-testid="layout-svg-stage"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onWheel={handleWheel}
              className="relative w-full min-h-[380px] sm:min-h-[560px] lg:min-h-[680px] overflow-hidden select-none touch-none cursor-grab active:cursor-grabbing flex items-center justify-center"
              style={{ background: "#faf7f4" }}
            >
              <div
                className="w-full flex items-center justify-center [&_svg]:max-w-full [&_svg]:w-auto [&_svg]:h-auto [&_svg]:lg:max-h-[calc(100dvh-210px)] [&_svg]:block"
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  transformOrigin: "center center",
                }}
                dangerouslySetInnerHTML={{ __html: result.svg }}
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
