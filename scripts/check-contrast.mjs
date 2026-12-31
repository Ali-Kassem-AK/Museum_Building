#!/usr/bin/env node
/**
 * WCAG AA Contrast Checker for Our Museum Design System (Section 4.2 & 14)
 *
 * Verifies every design token pair meets WCAG AA:
 *   - Normal body text: >= 4.5:1
 *   - Large text (>= 18pt / 24px or >= 14pt / 18.67px bold) & UI component edges: >= 3.0:1
 *   - HUD surfaces composited over brightest (#FFFFFF) and darkest (#0E0D0C) scenes
 *   - Optional: --hud-screenshots <brightPng> <darkPng> to sample real 20x20 regions behind HUD controls
 *
 * Exits with code 1 if any required pair fails WCAG AA.
 */

import fs from "node:fs";
import path from "node:path";

export const TOKENS = {
  paper: "#F7F4EE",
  surface: "#FFFFFF",
  surface2: "#EFEAE2",
  line: "#E2DCD2",
  lineStrong: "#8C8479", // Darkened 3 RGB steps from #8F877C so it passes >= 3.0:1 on surface-2 (#EFEAE2) as well as paper & surface (Section 4.2 rule)
  ink: "#1D1B19",
  ink2: "#5C5650",
  ink3: "#6F695F",
  disabled: "#A8A196",
  accent: "#8E2F2F",
  accentHover: "#772525",
  accentPress: "#641D1D",
  accentSoft: "#F3E4E1",
  onAccent: "#FFFFFF",
  success: "#2F6B4F",
  successSoft: "#E3EFE8",
  warning: "#8A5A12",
  warningSoft: "#F6EAD3",
  danger: "#A23B2A",
  dangerSoft: "#F7E2DD",
  hudInk: "#F7F4EE",
  hudBgDesktop: { r: 20, g: 18, b: 16, a: 0.78 },
  hudBgTouch: { r: 20, g: 18, b: 16, a: 0.88 },
  hudInk2: { r: 247, g: 244, b: 238, a: 0.72 },
};

function parseHex(hex) {
  const h = hex.replace("#", "");
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
    a: 1,
  };
}

function composite(fg, bg) {
  const a = fg.a ?? 1;
  return {
    r: Math.round(fg.r * a + bg.r * (1 - a)),
    g: Math.round(fg.g * a + bg.g * (1 - a)),
    b: Math.round(fg.b * a + bg.b * (1 - a)),
    a: 1,
  };
}

function toLinear(channel255) {
  const c = channel255 / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function luminance(rgb) {
  return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
}

export function contrastRatio(fgHexOrRgb, bgHexOrRgb) {
  const bg = typeof bgHexOrRgb === "string" ? parseHex(bgHexOrRgb) : bgHexOrRgb;
  const fgRaw = typeof fgHexOrRgb === "string" ? parseHex(fgHexOrRgb) : fgHexOrRgb;
  const fg = fgRaw.a < 1 ? composite(fgRaw, bg) : fgRaw;
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const PAIRS = [
  // Text on paper (#F7F4EE)
  { name: "ink on paper", fg: TOKENS.ink, bg: TOKENS.paper, min: 4.5 },
  { name: "ink-2 on paper", fg: TOKENS.ink2, bg: TOKENS.paper, min: 4.5 },
  { name: "ink-3 on paper", fg: TOKENS.ink3, bg: TOKENS.paper, min: 4.5 },
  { name: "accent on paper", fg: TOKENS.accent, bg: TOKENS.paper, min: 4.5 },
  { name: "success on paper", fg: TOKENS.success, bg: TOKENS.paper, min: 4.5 },
  { name: "warning on paper", fg: TOKENS.warning, bg: TOKENS.paper, min: 4.5 },
  { name: "danger on paper", fg: TOKENS.danger, bg: TOKENS.paper, min: 4.5 },
  { name: "line-strong on paper (UI 3:1)", fg: TOKENS.lineStrong, bg: TOKENS.paper, min: 3.0 },

  // Text on surface (#FFFFFF)
  { name: "ink on surface", fg: TOKENS.ink, bg: TOKENS.surface, min: 4.5 },
  { name: "ink-2 on surface", fg: TOKENS.ink2, bg: TOKENS.surface, min: 4.5 },
  { name: "ink-3 on surface", fg: TOKENS.ink3, bg: TOKENS.surface, min: 4.5 },
  { name: "accent on surface", fg: TOKENS.accent, bg: TOKENS.surface, min: 4.5 },
  { name: "danger on surface", fg: TOKENS.danger, bg: TOKENS.surface, min: 4.5 },
  { name: "line-strong on surface (UI 3:1)", fg: TOKENS.lineStrong, bg: TOKENS.surface, min: 3.0 },

  // Text on surface-2 (#EFEAE2)
  { name: "ink on surface-2", fg: TOKENS.ink, bg: TOKENS.surface2, min: 4.5 },
  { name: "ink-2 on surface-2", fg: TOKENS.ink2, bg: TOKENS.surface2, min: 4.5 },
  { name: "ink-3 on surface-2", fg: TOKENS.ink3, bg: TOKENS.surface2, min: 4.5 },
  { name: "accent on surface-2", fg: TOKENS.accent, bg: TOKENS.surface2, min: 4.5 },
  { name: "line-strong on surface-2 (UI 3:1)", fg: TOKENS.lineStrong, bg: TOKENS.surface2, min: 3.0 },

  // Accent surfaces
  { name: "on-accent on accent", fg: TOKENS.onAccent, bg: TOKENS.accent, min: 4.5 },
  { name: "on-accent on accent-hover", fg: TOKENS.onAccent, bg: TOKENS.accentHover, min: 4.5 },
  { name: "on-accent on accent-press", fg: TOKENS.onAccent, bg: TOKENS.accentPress, min: 4.5 },
  { name: "ink on accent-soft", fg: TOKENS.ink, bg: TOKENS.accentSoft, min: 4.5 },
  { name: "ink-2 on accent-soft", fg: TOKENS.ink2, bg: TOKENS.accentSoft, min: 4.5 },
  { name: "accent on accent-soft", fg: TOKENS.accent, bg: TOKENS.accentSoft, min: 4.5 },

  // Semantic alerts & danger button
  { name: "on-accent on danger", fg: TOKENS.onAccent, bg: TOKENS.danger, min: 4.5 },
  { name: "success on success-soft", fg: TOKENS.success, bg: TOKENS.successSoft, min: 4.5 },
  { name: "warning on warning-soft", fg: TOKENS.warning, bg: TOKENS.warningSoft, min: 4.5 },
  { name: "danger on danger-soft", fg: TOKENS.danger, bg: TOKENS.dangerSoft, min: 4.5 },
  { name: "ink on success-soft", fg: TOKENS.ink, bg: TOKENS.successSoft, min: 4.5 },
  { name: "ink on warning-soft", fg: TOKENS.ink, bg: TOKENS.warningSoft, min: 4.5 },
  { name: "ink on danger-soft", fg: TOKENS.ink, bg: TOKENS.dangerSoft, min: 4.5 },

  // Inverted toast / tooltip
  { name: "paper on ink (toast/tooltip)", fg: TOKENS.paper, bg: TOKENS.ink, min: 4.5 },

  // HUD over worst-case bright (#FFFFFF) and dark (#0D0C0B) backdrops
  {
    name: "hud-ink on hud-desktop over bright (#FFFFFF)",
    fg: TOKENS.hudInk,
    bg: composite(TOKENS.hudBgDesktop, parseHex("#FFFFFF")),
    min: 4.5,
  },
  {
    name: "hud-ink on hud-touch over bright (#FFFFFF)",
    fg: TOKENS.hudInk,
    bg: composite(TOKENS.hudBgTouch, parseHex("#FFFFFF")),
    min: 4.5,
  },
  {
    name: "hud-ink-2 on hud-desktop over bright (#FFFFFF)",
    fg: TOKENS.hudInk2,
    bg: composite(TOKENS.hudBgDesktop, parseHex("#FFFFFF")),
    min: 4.5,
  },
  {
    name: "hud-ink on hud-desktop over dark (#0D0C0B)",
    fg: TOKENS.hudInk,
    bg: composite(TOKENS.hudBgDesktop, parseHex("#0D0C0B")),
    min: 4.5,
  },
  {
    name: "hud-ink-2 on hud-touch over dark (#0D0C0B)",
    fg: TOKENS.hudInk2,
    bg: composite(TOKENS.hudBgTouch, parseHex("#0D0C0B")),
    min: 4.5,
  },

  // Section 5 Gallery Tokens — Light Mode
  { name: "gal light: ink on wall", fg: "#17191C", bg: "#F3F4F2", min: 4.5 },
  { name: "gal light: muted on wall", fg: "#565B63", bg: "#F3F4F2", min: 4.5 },
  { name: "gal light: blue on wall", fg: "#2438A6", bg: "#F3F4F2", min: 4.5 },
  { name: "gal light: ink on surface", fg: "#17191C", bg: "#FFFFFF", min: 4.5 },
  { name: "gal light: muted on surface", fg: "#565B63", bg: "#FFFFFF", min: 4.5 },
  { name: "gal light: blue on surface", fg: "#2438A6", bg: "#FFFFFF", min: 4.5 },
  { name: "gal light: danger on surface", fg: "#A3231F", bg: "#FFFFFF", min: 4.5 },
  { name: "gal light: success on surface", fg: "#1F6B45", bg: "#FFFFFF", min: 4.5 },
  { name: "gal light: control on surface (UI 3:1)", fg: "#7C828A", bg: "#FFFFFF", min: 3.0 },
  { name: "gal light: on-blue on blue", fg: "#FFFFFF", bg: "#2438A6", min: 4.5 },
  { name: "gal light: on-blue on blue-hover", fg: "#FFFFFF", bg: "#1B2B82", min: 4.5 },
  { name: "gal light: on-danger on danger", fg: "#FFFFFF", bg: "#A3231F", min: 4.5 },
  { name: "gal light: ink on tint", fg: "#17191C", bg: "#E9ECF8", min: 4.5 },
  { name: "gal light: blue on tint", fg: "#2438A6", bg: "#E9ECF8", min: 4.5 },

  // Section 5 Gallery Tokens — Dark Mode
  { name: "gal dark: ink on wall", fg: "#ECEEEB", bg: "#121416", min: 4.5 },
  { name: "gal dark: muted on wall", fg: "#A9AFB6", bg: "#121416", min: 4.5 },
  { name: "gal dark: blue on wall", fg: "#8FA0F5", bg: "#121416", min: 4.5 },
  { name: "gal dark: ink on surface", fg: "#ECEEEB", bg: "#1B1E21", min: 4.5 },
  { name: "gal dark: muted on surface", fg: "#A9AFB6", bg: "#1B1E21", min: 4.5 },
  { name: "gal dark: blue on surface", fg: "#8FA0F5", bg: "#1B1E21", min: 4.5 },
  { name: "gal dark: danger on surface", fg: "#F2918C", bg: "#1B1E21", min: 4.5 },
  { name: "gal dark: success on surface", fg: "#7FCFA3", bg: "#1B1E21", min: 4.5 },
  { name: "gal dark: control on surface (UI 3:1)", fg: "#6B727A", bg: "#1B1E21", min: 3.0 },
  { name: "gal dark: on-blue on blue", fg: "#10131F", bg: "#8FA0F5", min: 4.5 },
  { name: "gal dark: on-blue on blue-hover", fg: "#10131F", bg: "#A9B6F8", min: 4.5 },
  { name: "gal dark: on-danger on danger", fg: "#220B0A", bg: "#F2918C", min: 4.5 },
  { name: "gal dark: ink on tint", fg: "#ECEEEB", bg: "#232943", min: 4.5 },
  { name: "gal dark: blue on tint", fg: "#8FA0F5", bg: "#232943", min: 4.5 },
];

async function checkHudScreenshots(args) {
  const idx = args.indexOf("--hud-screenshots");
  if (idx === -1) return [];
  const files = args.slice(idx + 1).filter((a) => !a.startsWith("--"));
  if (files.length === 0) return [];
  const { default: sharp } = await import("sharp");
  const extra = [];

  // Sample 20x20 regions behind the 5 HUD control anchors (top-start, top-end, bottom-start, bottom-end, joystick)
  const anchors = [
    { label: "top-start (Exit)", rx: 0.05, ry: 0.07 },
    { label: "top-end (Mic/View/Menu)", rx: 0.90, ry: 0.07 },
    { label: "bottom-start (Partner)", rx: 0.08, ry: 0.90 },
    { label: "bottom-end (Chat)", rx: 0.92, ry: 0.90 },
    { label: "bottom-start-touch (Joystick)", rx: 0.14, ry: 0.80 },
  ];

  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    const meta = await sharp(file).metadata();
    const w = meta.width;
    const h = meta.height;
    for (const a of anchors) {
      const left = Math.max(0, Math.min(w - 20, Math.round(w * a.rx) - 10));
      const top = Math.max(0, Math.min(h - 20, Math.round(h * a.ry) - 10));
      const { data } = await sharp(file)
        .extract({ left, top, width: 20, height: 20 })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      let sr = 0;
      let sg = 0;
      let sb = 0;
      const n = data.length / 3;
      for (let i = 0; i < data.length; i += 3) {
        sr += data[i];
        sg += data[i + 1];
        sb += data[i + 2];
      }
      const sampled = { r: Math.round(sr / n), g: Math.round(sg / n), b: Math.round(sb / n), a: 1 };
      const hudDesk = composite(TOKENS.hudBgDesktop, sampled);
      const hudTouch = composite(TOKENS.hudBgTouch, sampled);
      extra.push({
        name: `${path.basename(file)} @ ${a.label} (desktop HUD)`,
        ratio: contrastRatio(TOKENS.hudInk, hudDesk),
        min: 4.5,
      });
      extra.push({
        name: `${path.basename(file)} @ ${a.label} (touch HUD)`,
        ratio: contrastRatio(TOKENS.hudInk, hudTouch),
        min: 4.5,
      });
    }
  }
  return extra;
}

async function main() {
  const args = process.argv.slice(2);
  let failures = 0;

  console.log("WCAG AA Contrast Verification (Our Museum Design System)");
  console.log("=".repeat(72));

  for (const p of PAIRS) {
    const ratio = contrastRatio(p.fg, p.bg);
    const pass = ratio >= p.min;
    if (!pass) failures++;
    const status = pass ? "PASS" : "FAIL";
    console.log(`${status.padEnd(5)} ${ratio.toFixed(2).padStart(5)}:1  (min ${p.min.toFixed(1)}:1)  ${p.name}`);
  }

  const hudChecks = await checkHudScreenshots(args);
  if (hudChecks.length > 0) {
    console.log("-".repeat(72));
    console.log("HUD 20x20 Screenshot Region Sampling:");
    for (const c of hudChecks) {
      const pass = c.ratio >= c.min;
      if (!pass) failures++;
      console.log(`${(pass ? "PASS" : "FAIL").padEnd(5)} ${c.ratio.toFixed(2).padStart(5)}:1  (min ${c.min.toFixed(1)}:1)  ${c.name}`);
    }
  }

  console.log("=".repeat(72));
  if (failures > 0) {
    console.error(`FAILED: ${failures} contrast check(s) below WCAG AA.`);
    process.exit(1);
  }
  console.log(`ALL PASS (${PAIRS.length + hudChecks.length} pairs verified).`);
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("check-contrast.mjs")) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
