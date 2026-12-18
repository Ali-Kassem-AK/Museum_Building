import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SERVICES = new Set(["web", "realtime", "api", "ai", "media"]);
const PYTHON_SERVICES = new Set(["ai", "media"]);

const service = process.argv[2];
const outArg = process.argv[3];

if (!service || !SERVICES.has(service) || !outArg) {
  console.error("Usage: node scripts/stage-space.mjs <web|realtime|api|ai|media> <outDir>");
  process.exit(1);
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(outArg);

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const shouldSkip = (src) => {
  const normalized = src.replace(/\\/g, "/");
  return (
    normalized.includes("/node_modules") ||
    normalized.endsWith("/node_modules") ||
    normalized.includes("/dist") ||
    normalized.endsWith("/dist") ||
    normalized.includes("/.venv") ||
    normalized.includes("/__pycache__") ||
    normalized.endsWith("package-lock.json") ||
    normalized.endsWith(".tsbuildinfo") ||
    normalized.endsWith(".pyc")
  );
};

if (PYTHON_SERVICES.has(service)) {
  const appDir = join(repoRoot, "apps", service);
  cpSync(appDir, outDir, {
    recursive: true,
    filter: (src) => !shouldSkip(src) && !/[\\/]test_[^\\/]+\.py$/.test(src),
  });
} else {
  for (const file of ["package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml", "tsconfig.base.json"]) {
    const src = join(repoRoot, file);
    if (existsSync(src)) {
      cpSync(src, join(outDir, file));
    }
  }

  cpSync(join(repoRoot, "packages", "shared"), join(outDir, "packages", "shared"), {
    recursive: true,
    filter: (src) => !shouldSkip(src),
  });

  if (service === "web") {
    cpSync(join(repoRoot, "packages", "ui"), join(outDir, "packages", "ui"), {
      recursive: true,
      filter: (src) => !shouldSkip(src),
    });
  }

  const appSrc = join(repoRoot, "apps", service);
  cpSync(appSrc, join(outDir, "apps", service), {
    recursive: true,
    filter: (src) => !shouldSkip(src),
  });

  cpSync(join(appSrc, "Dockerfile"), join(outDir, "Dockerfile"));
  cpSync(join(appSrc, "README.md"), join(outDir, "README.md"));
  writeFileSync(
    join(outDir, ".dockerignore"),
    ["node_modules", "**/node_modules", "**/dist", ".git"].join("\n") + "\n",
  );
}

console.log(`Staged museum-${service} -> ${outDir}`);
