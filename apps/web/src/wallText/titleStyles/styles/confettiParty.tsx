import { springSettle } from "../easing.js";
import { createStyleRng, randPick, randRange } from "../prng.js";
import { StageSvgText, applyCanvasTextFont } from "../svgText.js";
import { STAGE_H, STAGE_W, TEXT_OPTICAL_X, type FittedStageText } from "../textLayout.js";
import type { ParticleController, TitleStyleDefinition } from "../types.js";

function buildDeepTealSpotlightStaticSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAGE_W} ${STAGE_H}" width="${STAGE_W}" height="${STAGE_H}">
  <defs>
    <radialGradient id="cp_spot" cx="50%" cy="48%" r="58%">
      <stop offset="0%" stop-color="#1C7286" />
      <stop offset="56%" stop-color="#145B6E" />
      <stop offset="100%" stop-color="#0F4C5C" />
    </radialGradient>
    <radialGradient id="cp_vig" cx="50%" cy="50%" r="72%">
      <stop offset="48%" stop-color="#072731" stop-opacity="0" />
      <stop offset="100%" stop-color="#072731" stop-opacity="0.46" />
    </radialGradient>
  </defs>
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="url(#cp_spot)" />
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="url(#cp_vig)" />
</svg>`;
}

type ConfettiShape = "rect" | "ribbon" | "disc";
type ConfettiDepth = "rear" | "mid" | "front";

interface ConfettiColorPair {
  front: string;
  back: string;
  foil?: boolean;
}

const CONFETTI_COLORS: readonly ConfettiColorPair[] = [
  { front: "#F25F5C", back: "#A63735" },
  { front: "#FFD166", back: "#B88C2C" },
  { front: "#F7F3E8", back: "#B5AFA2" },
  { front: "#5BC0BE", back: "#357E7D" },
  { front: "#F0C85A", back: "#8C681B", foil: true }, // real gold foil
];

interface ConfettiPiece {
  shape: ConfettiShape;
  depth: ConfettiDepth;
  color: ConfettiColorPair;
  // Finished settled/burst coordinates & physics
  stillX: number;
  stillY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  vRot: number;
  spin: number;
  vSpin: number;
  flutterFreq: number;
  flutterAmp: number;
  flutterPhase: number;
  burstSide: 0 | 1;
  idlePiece: boolean;
}

function createConfettiController(compact: boolean, text: FittedStageText): ParticleController {
  const rng = createStyleRng("confetti", "pieces-180");
  const totalCount = compact ? 90 : 180;
  const idleCount = compact ? 13 : 25;

  const textBox = {
    x0: TEXT_OPTICAL_X - Math.min(580, text.measuredWidth * 0.56),
    x1: TEXT_OPTICAL_X + Math.min(580, text.measuredWidth * 0.56),
    y0: (text.lineYs[0] ?? 490) - text.fontSize * 0.72,
    y1: (text.lineYs[text.lineYs.length - 1] ?? 490) + text.fontSize * 0.72,
  };

  // Helper to pick a non-uniform celebratory distribution (front pieces strictly near edges; center text kept clear)
  const pickStillPosition = (depth: ConfettiDepth): [number, number] => {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      let x = randRange(rng, 22, STAGE_W - 22);
      let y = randRange(rng, 22, STAGE_H - 22);
      if (depth === "front") {
        // Front large blurred-4 pieces strictly near edges
        const side = Math.floor(rng() * 4);
        if (side === 0) x = randRange(rng, 16, 235);
        else if (side === 1) x = randRange(rng, STAGE_W - 235, STAGE_W - 16);
        else if (side === 2) y = randRange(rng, 16, 170);
        else y = randRange(rng, STAGE_H - 170, STAGE_H - 16);
      } else {
        // Natural corner-burst clustering bias (avoid uniform grid look)
        const clusterRoll = rng();
        if (clusterRoll < 0.35) {
          x = randRange(rng, 30, 560);
          y = randRange(rng, 40, 960);
        } else if (clusterRoll < 0.7) {
          x = randRange(rng, 1040, 1570);
          y = randRange(rng, 40, 960);
        }
      }
      const pad = depth === "rear" ? 24 : 62;
      const inText =
        x > textBox.x0 - pad &&
        x < textBox.x1 + pad &&
        y > textBox.y0 - pad &&
        y < textBox.y1 + pad;
      if (!inText) return [x, y];
    }
    return [randRange(rng, 36, 230), randRange(rng, 60, 940)];
  };

  const pieces: ConfettiPiece[] = [];
  for (let i = 0; i < totalCount; i += 1) {
    const r = rng();
    const depth: ConfettiDepth = r < 0.32 ? "rear" : r < 0.84 ? "mid" : "front";
    const sr = rng();
    const shape: ConfettiShape = sr < 0.54 ? "rect" : sr < 0.86 ? "ribbon" : "disc";
    const color = randPick(rng, CONFETTI_COLORS);
    const scale = depth === "rear" ? 0.64 : depth === "front" ? 1.55 : 1.0;
    const [stillX, stillY] = pickStillPosition(depth);
    const burstSide: 0 | 1 = i % 2 === 0 ? 0 : 1;

    pieces.push({
      shape,
      depth,
      color,
      stillX,
      stillY,
      x: stillX,
      y: stillY,
      vx: 0,
      vy: 0,
      w: randRange(rng, 28, 52) * scale,
      h: randRange(rng, 13, 24) * scale,
      rot: randRange(rng, 0, Math.PI * 2),
      vRot: randRange(rng, -3.0, 3.0),
      spin: randRange(rng, 0, Math.PI * 2),
      vSpin: randRange(rng, 2.2, 5.8),
      flutterFreq: randRange(rng, 1.4, 3.0),
      flutterAmp: randRange(rng, 24, 68),
      flutterPhase: randRange(rng, 0, Math.PI * 2),
      burstSide,
      idlePiece: i < idleCount,
    });
  }

  const resetBurst = () => {
    const burstRng = createStyleRng("confetti", "burst-init");
    for (const p of pieces) {
      // Two bursts from the bottom corners arcing gracefully into the stage
      p.x = p.burstSide === 0 ? randRange(burstRng, 30, 170) : randRange(burstRng, STAGE_W - 170, STAGE_W - 30);
      p.y = randRange(burstRng, STAGE_H - 20, STAGE_H + 40);
      const speed = randRange(burstRng, 540, 1180);
      const angleDeg =
        p.burstSide === 0 ? randRange(burstRng, -76, -24) : randRange(burstRng, -156, -104);
      const rad = (angleDeg * Math.PI) / 180;
      p.vx = Math.cos(rad) * speed;
      p.vy = Math.sin(rad) * speed;
      p.rot = randRange(burstRng, 0, Math.PI * 2);
      p.spin = randRange(burstRng, 0, Math.PI * 2);
    }
  };
  resetBurst();

  // Compute alpha fade before crossing the text safe zone
  const textFadeFor = (x: number, y: number, depth: ConfettiDepth): number => {
    const dx = Math.max(textBox.x0 - x, 0, x - textBox.x1);
    const dy = Math.max(textBox.y0 - y, 0, y - textBox.y1);
    const dist = Math.hypot(dx, dy);
    const baseMax = depth === "rear" ? 0.68 : depth === "front" ? 0.92 : 1;
    if (dist <= 0) return 0;
    if (dist < 85) return (dist / 85) * baseMax;
    return baseMax;
  };

  // Reusable half-res offscreen canvases for batched rear (blur 2) and front (blur 4) depth passes
  // Avoids per-piece ctx.filter calls (2 blur passes total per frame instead of 100+).
  let rearLayerCanvas: HTMLCanvasElement | null = null;
  let frontLayerCanvas: HTMLCanvasElement | null = null;
  const ensureLayerCanvas = (which: "rear" | "front"): CanvasRenderingContext2D | null => {
    if (typeof document === "undefined") return null;
    let c = which === "rear" ? rearLayerCanvas : frontLayerCanvas;
    if (!c) {
      c = document.createElement("canvas");
      c.width = STAGE_W / 2;
      c.height = STAGE_H / 2;
      if (which === "rear") rearLayerCanvas = c;
      else frontLayerCanvas = c;
    }
    const lctx = c.getContext("2d");
    if (
      !lctx ||
      typeof lctx.setTransform !== "function" ||
      typeof lctx.clearRect !== "function" ||
      typeof lctx.scale !== "function"
    ) {
      return null;
    }
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.clearRect(0, 0, c.width, c.height);
    lctx.scale(0.5, 0.5);
    return lctx;
  };

  const drawPiece = (
    ctx: CanvasRenderingContext2D,
    p: ConfettiPiece,
    px: number,
    py: number,
    rot: number,
    spin: number,
    alpha: number,
  ) => {
    if (alpha <= 0.01) return;
    const cosSpin = Math.cos(spin);
    const scaleY = Math.max(0.14, Math.abs(cosSpin));
    const isBack = cosSpin < 0;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(px, py);
    ctx.rotate(rot);
    if (typeof ctx.scale === "function") ctx.scale(1, scaleY);

    if (p.color.foil && !isBack) {
      const sheen = 0.5 + 0.5 * Math.sin(spin * 2);
      const g = ctx.createLinearGradient(-p.w * 0.5, -p.h * 0.5, p.w * 0.5, p.h * 0.5);
      g.addColorStop(0, "#B88924");
      g.addColorStop(0.45, sheen > 0.5 ? "#FFF4BF" : "#F3CC65");
      g.addColorStop(1, "#9B701A");
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = isBack ? p.color.back : p.color.front;
    }

    if (p.shape === "rect") {
      ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
    } else if (p.shape === "disc") {
      ctx.beginPath();
      ctx.arc(0, 0, p.h * 0.62, 0, Math.PI * 2);
      ctx.fill();
    } else if (typeof ctx.bezierCurveTo === "function") {
      // Curled ribbon S-curve
      ctx.beginPath();
      ctx.moveTo(-p.w * 0.65, -p.h * 0.25);
      ctx.bezierCurveTo(-p.w * 0.2, -p.h * 0.9, p.w * 0.2, p.h * 0.9, p.w * 0.65, p.h * 0.25);
      ctx.lineTo(p.w * 0.65, p.h * 0.65);
      ctx.bezierCurveTo(p.w * 0.2, p.h * 1.25, -p.w * 0.2, -p.h * 0.5, -p.w * 0.65, p.h * 0.15);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
    }
    ctx.restore();
  };

  const renderAllLayers = (
    ctx: CanvasRenderingContext2D,
    getState: (p: ConfettiPiece) => { x: number; y: number; rot: number; spin: number; alpha: number } | null,
  ) => {
    // 1. Rear layer (blurred 2)
    const rearCtx = ensureLayerCanvas("rear");
    if (rearCtx && rearLayerCanvas && typeof ctx.drawImage === "function") {
      for (const p of pieces) {
        if (p.depth !== "rear") continue;
        const s = getState(p);
        if (s) drawPiece(rearCtx, p, s.x, s.y, s.rot, s.spin, s.alpha);
      }
      ctx.save();
      ctx.filter = "blur(2px)";
      ctx.drawImage(rearLayerCanvas, 0, 0, STAGE_W, STAGE_H);
      ctx.restore();
    } else {
      for (const p of pieces) {
        if (p.depth !== "rear") continue;
        const s = getState(p);
        if (s) drawPiece(ctx, p, s.x, s.y, s.rot, s.spin, s.alpha);
      }
    }

    // 2. Mid layer (sharp)
    for (const p of pieces) {
      if (p.depth !== "mid") continue;
      const s = getState(p);
      if (s) drawPiece(ctx, p, s.x, s.y, s.rot, s.spin, s.alpha);
    }

    // 3. Front layer (edge-only, blurred 4)
    const frontCtx = ensureLayerCanvas("front");
    if (frontCtx && frontLayerCanvas && typeof ctx.drawImage === "function") {
      for (const p of pieces) {
        if (p.depth !== "front") continue;
        const s = getState(p);
        if (s) drawPiece(frontCtx, p, s.x, s.y, s.rot, s.spin, s.alpha);
      }
      ctx.save();
      ctx.filter = "blur(4px)";
      ctx.drawImage(frontLayerCanvas, 0, 0, STAGE_W, STAGE_H);
      ctx.restore();
    } else {
      for (const p of pieces) {
        if (p.depth !== "front") continue;
        const s = getState(p);
        if (s) drawPiece(ctx, p, s.x, s.y, s.rot, s.spin, s.alpha);
      }
    }
  };

  let lastElapsed = -1;

  return {
    renderStill(ctx) {
      renderAllLayers(ctx, (p) => ({
        x: p.stillX,
        y: p.stillY,
        rot: p.rot,
        spin: p.spin,
        alpha: textFadeFor(p.stillX, p.stillY, p.depth),
      }));
    },

    renderFrame(ctx, _w, _h, elapsedMs, dtSec) {
      if (elapsedMs < lastElapsed) {
        resetBurst();
      }
      lastElapsed = elapsedMs;
      const tSec = elapsedMs / 1000;

      // Advance physics: gravity, air drag, sideways flutter, 3D flip
      for (const p of pieces) {
        if (tSec < 4.0 || !p.idlePiece) {
          // Burst physics with air drag & gravity
          const drag = Math.exp(-1.55 * dtSec);
          p.vx *= drag;
          p.vy = p.vy * drag + 480 * dtSec;
          const flutter = Math.sin(tSec * p.flutterFreq + p.flutterPhase) * p.flutterAmp;
          p.x += (p.vx + flutter) * dtSec;
          p.y += p.vy * dtSec;
          p.rot += p.vRot * dtSec;
          p.spin += p.vSpin * dtSec;
        }
        // Seamless idle gentle downward drift for the 25 idle pieces
        if (p.idlePiece && tSec >= 2.6) {
          if (p.y > STAGE_H + 50) {
            p.y = -40;
            p.x = p.stillX;
            p.vy = 48 + (p.flutterAmp % 34);
            p.vx = 0;
          } else if (tSec >= 4.0) {
            const flutter = Math.sin(tSec * p.flutterFreq + p.flutterPhase) * (p.flutterAmp * 0.65);
            p.x += flutter * dtSec;
            p.y += (56 + (p.flutterAmp % 36)) * dtSec;
            p.rot += p.vRot * 0.45 * dtSec;
            p.spin += p.vSpin * 0.55 * dtSec;
          }
        }
      }

      renderAllLayers(ctx, (p) => {
        if (p.y < -70 || p.y > STAGE_H + 70 || p.x < -90 || p.x > STAGE_W + 90) return null;
        // Fade non-idle burst pieces softly after 3.4s so only 25 pieces drift slowly in idle
        let lifeAlpha = 1;
        if (!p.idlePiece && tSec > 3.4) {
          lifeAlpha = Math.max(0, 1 - (tSec - 3.4) / 1.2);
        }
        const alpha = lifeAlpha * textFadeFor(p.x, p.y, p.depth);
        return alpha > 0.01 ? { x: p.x, y: p.y, rot: p.rot, spin: p.spin, alpha } : null;
      });
    },
  };
}

const EXTRUSION_STEPS = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1] as const;

export const confettiPartyStyle: TitleStyleDefinition = {
  id: "confetti",
  grainOpacity: 0.08,
  introDurationMs: 1400,
  fallbackBg: "#0F4C5C",

  buildStaticBackdropSvg: buildDeepTealSpotlightStaticSvg,
  createParticles: ({ compact, text }) => createConfettiController(compact, text),

  renderSvgLayer({ text, elapsedMs, isStill, uid }) {
    // Intro: text pops with damped spring settle (stiffness 120, damping 14)
    const popScale = isStill ? 1 : Math.max(0.01, springSettle(Math.max(0, (elapsedMs - 140) / 1000), 120, 14));
    const popOpacity = isStill ? 1 : Math.min(1, Math.max(0, (elapsedMs - 110) / 220));
    const softShadowId = `${uid}_cshadow`;

    return (
      <>
        <defs>
          {/* Soft teal-tinted drop shadow under the 10-layer 3D extrusion (25% padded) */}
          <filter id={softShadowId} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="12" dy="18" stdDeviation="16" floodColor="#06212A" floodOpacity="0.62" />
          </filter>
        </defs>

        {/* Text: #FFF8E7 with 10 layers of 1-unit extrusion toward bottom-right in #C4473F + soft shadow */}
        <g
          opacity={popOpacity}
          transform={`translate(800 490) scale(${popScale.toFixed(4)}) translate(-800 -490)`}
        >
          {/* Soft shadow under furthest extrusion step */}
          <g filter={`url(#${softShadowId})`}>
            <StageSvgText fitted={text} dx={10} dy={10} fill="#9F352E" />
          </g>
          {/* 10 distinct 1-unit extrusion layers toward bottom-right in #C4473F */}
          {EXTRUSION_STEPS.map((step) => (
            <StageSvgText key={step} fitted={text} dx={step} dy={step} fill="#C4473F" />
          ))}
          {/* Main warm cream face #FFF8E7 */}
          <StageSvgText fitted={text} fill="#FFF8E7" />
        </g>
      </>
    );
  },

  drawCanvasForeground(ctx, text) {
    ctx.save();
    applyCanvasTextFont(ctx, text);
    for (let i = 0; i < text.lines.length; i += 1) {
      const line = text.lines[i]!;
      const y = text.lineYs[i]!;

      // Soft shadow behind extrusion
      ctx.save();
      ctx.shadowColor = "rgba(6, 33, 42, 0.62)";
      ctx.shadowOffsetX = 12;
      ctx.shadowOffsetY = 18;
      ctx.shadowBlur = 24;
      ctx.fillStyle = "#9F352E";
      ctx.fillText(line, TEXT_OPTICAL_X + 10, y + 10);
      ctx.restore();

      // 10 layers of 1-unit extrusion in #C4473F
      ctx.fillStyle = "#C4473F";
      for (const step of EXTRUSION_STEPS) {
        ctx.fillText(line, TEXT_OPTICAL_X + step, y + step);
      }

      // Main face #FFF8E7
      ctx.fillStyle = "#FFF8E7";
      ctx.fillText(line, TEXT_OPTICAL_X, y);
    }
    ctx.restore();
  },
};
