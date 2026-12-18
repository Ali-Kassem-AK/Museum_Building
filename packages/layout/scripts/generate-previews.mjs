import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateLayoutWithStats, layoutToSvg } from "../dist/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../../..");
const outDir = resolve(repoRoot, "docs/layout-previews");
const themePath = resolve(repoRoot, "packages/shared/examples/theme.cherry-blossom-garden.json");

const theme = JSON.parse(readFileSync(themePath, "utf8"));
const prefs = theme.layoutPreferences;

mkdirSync(outDir, { recursive: true });

const cases = [
  { file: "museum-3-photos.svg", inputs: { photoCount: 3, videosEnabled: false, videoCount: 0 }, seed: 202603 },
  { file: "museum-25-photos.svg", inputs: { photoCount: 25, videosEnabled: false, videoCount: 0 }, seed: 202625 },
  { file: "museum-80-photos.svg", inputs: { photoCount: 80, videosEnabled: false, videoCount: 0 }, seed: 202680 },
  { file: "museum-250-photos.svg", inputs: { photoCount: 250, videosEnabled: false, videoCount: 0 }, seed: 2026250 },
  { file: "museum-500-photos.svg", inputs: { photoCount: 500, videosEnabled: false, videoCount: 0 }, seed: 2026500 },
];

for (const c of cases) {
  const t0 = performance.now();
  const { layout, stats } = generateLayoutWithStats(c.inputs, prefs, c.seed, {
    benchPropId: "prop_bench",
  });
  const ms = (performance.now() - t0).toFixed(1);
  const svg = layoutToSvg(layout, { stats });
  const target = resolve(outDir, c.file);
  writeFileSync(target, `${svg}\n`, "utf8");
  const jsonBytes = Buffer.byteLength(JSON.stringify(layout), "utf8");
  console.log(
    `${c.file}: tier=${stats.tier} shape=${stats.shape} rooms=${stats.roomCount} slots=${stats.slotCount} (img=${stats.slotsByKind.image}, vid=${stats.slotsByKind.video}, txt=${stats.slotsByKind.text}) area=${stats.floorAreaM2}m² walls=${stats.totalWallLengthM}m colliders=${stats.colliderCount} hops=${stats.maxHopsFromLobby} walk=${stats.trueWalkPathM}m ${ms}ms ${jsonBytes}B`,
  );
}
