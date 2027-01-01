import { memo, useEffect, useState } from "react";
import { copyText } from "../lib/clipboard.js";
import type { QualityTier } from "./qualityTier.js";

export interface PerfAblationFlags {
  enabled: boolean;
  tierOverride: QualityTier | null;
  dprOverride: number | null;
  aaOverride: boolean | null;
  shadowsOverride: boolean | null;
  effectsOverride: boolean | null;
  uploadsPaused: boolean;
  avatarsHidden: boolean;
  voiceDisabled: boolean;
  reactSuppressed: boolean;
}

export function parsePerfAblationParams(
  search?: string,
  hash?: string,
): PerfAblationFlags {
  const s =
    search !== undefined
      ? search
      : typeof window !== "undefined"
        ? window.location.search || ""
        : "";
  const h =
    hash !== undefined
      ? hash
      : typeof window !== "undefined"
        ? window.location.hash || ""
        : "";
  const hashQ = h.includes("?") ? h.slice(h.indexOf("?")) : "";
  const pSearch = new URLSearchParams(s);
  const pHash = new URLSearchParams(hashQ);
  const get = (k: string): string | null => pSearch.get(k) ?? pHash.get(k);

  const enabled = get("perf") === "1" || get("perf") === "true";
  const parseBool = (k: string): boolean | null => {
    const v = get(k);
    if (v === "0" || v === "false") return false;
    if (v === "1" || v === "true") return true;
    return null;
  };
  const tierRaw = get("perfTier");
  const tierOverride: QualityTier | null =
    tierRaw === "low" || tierRaw === "medium" || tierRaw === "high" ? tierRaw : null;
  const dprRaw = Number.parseFloat(get("perfDpr") ?? "");
  const dprOverride =
    Number.isFinite(dprRaw) && dprRaw >= 0.75 && dprRaw <= 3 ? dprRaw : null;

  return {
    enabled,
    tierOverride: enabled ? tierOverride : null,
    dprOverride: enabled ? dprOverride : null,
    aaOverride: enabled ? parseBool("perfAa") : null,
    shadowsOverride: enabled ? parseBool("perfShadows") : null,
    effectsOverride: enabled ? parseBool("perfEffects") : null,
    uploadsPaused: enabled && parseBool("perfUploads") === false,
    avatarsHidden: enabled && parseBool("perfAvatars") === false,
    voiceDisabled: enabled && parseBool("perfVoice") === false,
    reactSuppressed: enabled && parseBool("perfReact") === false,
  };
}

export interface PerfOverlayReadout {
  fps: number;
  avgFps: number;
  minFps: number;
  worstFrameMs: number;
  rollingWorstFrameMs: number;
  frameTimeMs: number;
  p95FrameMs: number;
  renderWidth: number;
  renderHeight: number;
  cssWidth: number;
  cssHeight: number;
  effectiveDpr: number;
  deviceDpr: number;
  antialias: boolean | null;
  drawCalls: number;
  triangles: number;
  textureMemoryMB: number;
  textureCount: number;
  pingMs: number | null;
  avgPingMs: number | null;
  mpStatus: string;
  correctionsAccepted: number;
  correctionsTotal: number;
  reactCommits: number;
  reactTotalMs: number;
  qualityTier: string;
  graphicsPref: string;
  gpuRenderer: string;
  themeId: string;
  activeSharp: number;
  activeWall: number;
  activeThumb: number;
  avgUploadMs: number;
  ablationSummary: string;
}

export function formatPerfOverlayReport(r: PerfOverlayReadout): string {
  const lines = [
    "Our Museum — Real-Device Performance Report",
    `GPU: ${r.gpuRenderer || "unknown"}`,
    `Theme: ${r.themeId} | Graphics: ${r.graphicsPref} (tier: ${r.qualityTier})`,
    `FPS: ${r.fps} (avg ${r.avgFps}, min ${r.minFps})`,
    `Frame time: ${r.frameTimeMs} ms (p95 ${r.p95FrameMs} ms)`,
    `Worst frame: ${r.rollingWorstFrameMs} ms (session max ${r.worstFrameMs} ms)`,
    `Render resolution: ${r.renderWidth}x${r.renderHeight} @ ${r.effectiveDpr}x (CSS ${r.cssWidth}x${r.cssHeight}, device ${r.deviceDpr}x, AA ${r.antialias === null ? "?" : r.antialias ? "on" : "off"})`,
    `Draw calls: ${r.drawCalls} (${r.triangles.toLocaleString()} tris)`,
    `Texture memory: ${r.textureMemoryMB} MB artworks (${r.textureCount} GPU textures; sharp=${r.activeSharp}, wall=${r.activeWall}, thumb=${r.activeThumb}, avgUpload=${r.avgUploadMs} ms)`,
    `Ping: ${r.pingMs === null ? "n/a" : `${r.pingMs} ms`} (avg ${r.avgPingMs === null ? "n/a" : `${r.avgPingMs} ms`}, status: ${r.mpStatus})`,
    `Position corrections: ${r.correctionsAccepted} accepted / ${r.correctionsTotal} total`,
    `React commits: ${r.reactCommits} (${r.reactTotalMs} ms total)`,
  ];
  if (r.ablationSummary) {
    lines.push(`Ablations: ${r.ablationSummary}`);
  }
  return lines.join("\n");
}

/**
 * Hidden real-phone performance overlay (`?perf=1`).
 * Polls refs every 500 ms inside this isolated memo component so it NEVER triggers
 * WalkDemo re-renders and leaves the entire 3D surface touchable except the Copy button.
 */
export const PerfOverlay = memo(function PerfOverlay({
  readSnapshot,
  onResetWorst,
}: {
  readSnapshot: () => PerfOverlayReadout;
  onResetWorst?: () => void;
}) {
  const [data, setData] = useState<PerfOverlayReadout>(() => readSnapshot());
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      setData(readSnapshot());
    }, 500);
    return () => window.clearInterval(id);
  }, [readSnapshot]);

  const handleCopy = async () => {
    const latest = readSnapshot();
    setData(latest);
    const ok = await copyText(formatPerfOverlayReport(latest));
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <aside
      data-testid="perf-overlay"
      aria-label="Performance metrics"
      className="om-perf-overlay"
    >
      <div className="om-perf-grid">
        <span>FPS</span>
        <strong>
          {data.fps} ({data.avgFps} avg)
        </strong>
        <span>Worst</span>
        <strong>
          {data.rollingWorstFrameMs} ms ({data.worstFrameMs} max)
        </strong>
        <span>Frame</span>
        <strong>
          {data.frameTimeMs} ms (p95 {data.p95FrameMs})
        </strong>
        <span>Res</span>
        <strong>
          {data.renderWidth}×{data.renderHeight} @{data.effectiveDpr}x
          {data.antialias === false ? " noAA" : data.antialias === true ? " AA" : ""}
        </strong>
        <span>Calls</span>
        <strong>
          {data.drawCalls} ({Math.round(data.triangles / 1000)}k tri)
        </strong>
        <span>TexMem</span>
        <strong>
          {data.textureMemoryMB} MB ({data.textureCount}t)
        </strong>
        <span>Ping</span>
        <strong>
          {data.pingMs === null ? "—" : `${data.pingMs} ms`}
          {data.avgPingMs !== null ? ` (${data.avgPingMs})` : ""}
        </strong>
        <span>Corr</span>
        <strong>
          {data.correctionsAccepted}/{data.correctionsTotal}
        </strong>
      </div>
      <div className="om-perf-actions">
        <button
          type="button"
          data-testid="perf-overlay-copy-btn"
          className="om-perf-btn"
          onClick={() => void handleCopy()}
        >
          {copied ? "Copied" : "Copy report"}
        </button>
        {onResetWorst && (
          <button
            type="button"
            data-testid="perf-overlay-reset-btn"
            className="om-perf-btn om-perf-btn--ghost"
            onClick={() => {
              onResetWorst();
              setData(readSnapshot());
            }}
          >
            Reset
          </button>
        )}
      </div>
    </aside>
  );
});
