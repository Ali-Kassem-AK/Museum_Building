import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const outArg = process.argv[2];
if (!outArg) {
  console.error("Usage: node scripts/stage-static-web.mjs <outDir>");
  process.exit(1);
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distDir = join(repoRoot, "apps", "web", "dist");
const outDir = resolve(outArg);

if (!existsSync(join(distDir, "index.html"))) {
  console.error("apps/web/dist/index.html not found. Run `pnpm --filter @our-museum/web build` first.");
  process.exit(1);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

cpSync(distDir, outDir, { recursive: true });

const staticReadme = `---
title: Our Museum
emoji: 🌸
colorFrom: pink
colorTo: purple
sdk: static
pinned: false
---

# Our Museum — Static Web Frontend

Zero-cost Hugging Face Static Space serving the compiled Vite + React + React Three Fiber web client (walking, creator wizard, private share-link guest flow, and diagnostics).
`;

writeFileSync(join(outDir, "README.md"), staticReadme, "utf8");
writeFileSync(join(outDir, "robots.txt"), "User-agent: *\nDisallow: /\n", "utf8");

const healthPayload = JSON.stringify({
  ok: true,
  service: "museum-web",
  mode: "static",
  version: "0.1.0",
});
writeFileSync(join(outDir, "health"), healthPayload + "\n", "utf8");
writeFileSync(join(outDir, "health.json"), healthPayload + "\n", "utf8");

console.log(`Staged static HF Space (museum-web) -> ${outDir}`);
