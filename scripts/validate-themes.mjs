#!/usr/bin/env node
/**
 * Phase 9 Theme Pack Validator (Section 3.5 — wired into `pnpm run validate` & CI).
 *
 * Checks every pack in `apps/web/src/themes/packs/<theme-id>/theme.json` for:
 * - Valid JSON syntax & Ajv Draft 2020-12 compliance against `packages/shared/schemas/theme.schema.json`
 * - Folder name === `themeId`
 * - Unique `themeId`, `frames[].id`, `props[].id`, `assets[].id`
 * - Both EN and AR strings present (name, description, frame names)
 * - Valid hex colors, lighting ranges, sky & layout values
 * - Exactly one default frame
 * - Zero dangling asset references (previewAssetId, kit.*, frames[].assetId, props[].assetId, audio.*)
 * - Asset type & license valid; zero `placeholder` assets in final packs
 * - File existence in `apps/web/public/` for non-procedural assets; zero path traversal; zero external URLs
 * - Valid audio recipe intervals (`maxIntervalSec >= minIntervalSec`)
 * - Hard per-theme budgets (`<= 350 KB` gzip, `<= 96 MB` texture, `<= 120k` tris, `<= 120` draw calls)
 * - Default frame-to-wall contrast >= 1.6:1
 * - No two themes share the same `(floorKit, ceilingKit, openingKit)` combination
 * - Preview WebP file <= 40 KB (Section 5.1)
 * - Every error names `<themeId>` and `<fieldPath>`.
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";

const ROOT = path.resolve(import.meta.dirname, "..");
const PACKS_DIR = path.join(ROOT, "apps", "web", "src", "themes", "packs");
const PUBLIC_DIR = path.join(ROOT, "apps", "web", "public");
const SCHEMA_PATH = path.join(ROOT, "packages", "shared", "schemas", "theme.schema.json");

const require = createRequire(path.join(ROOT, "packages", "shared", "package.json"));
const Ajv2020 = require("ajv/dist/2020");

const HEX_RE = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function hexToRgb(hex) {
  const c = hex.replace(/^#/, "");
  const n = Number.parseInt(c.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function computeHexContrastRatio(hexA, hexB) {
  const lA = relativeLuminance(hexA);
  const lB = relativeLuminance(hexB);
  return (Math.max(lA, lB) + 0.05) / (Math.min(lA, lB) + 0.05);
}

export function hasUnsafePath(p) {
  if (typeof p !== "string" || p.trim().length === 0) return true;
  if (p.includes("..") || p.includes("\\") || p.startsWith("/") || /^[a-zA-Z]:/.test(p)) return true;
  if (/^(https?:|data:|javascript:|file:)/i.test(p)) return true;
  return false;
}

export function validateThemePacksDirectory({
  packsDir = PACKS_DIR,
  publicDir = PUBLIC_DIR,
  schemaPath = SCHEMA_PATH,
  requireFiles = true,
  allowPlaceholders = false,
} = {}) {
  const errors = [];
  const summary = [];

  const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8"));
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const validateSchema = ajv.compile(schema);

  if (!fs.existsSync(packsDir)) {
    return {
      ok: false,
      errors: [{ themeId: "<root>", path: "packsDir", message: `Directory not found: ${packsDir}` }],
      summary: [],
    };
  }

  const dirs = fs
    .readdirSync(packsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  if (dirs.length === 0) {
    return {
      ok: false,
      errors: [{ themeId: "<root>", path: "packsDir", message: "No theme pack folders found." }],
      summary: [],
    };
  }

  const seenThemeIds = new Set();
  const seenArchCombos = new Map();

  for (const dirName of dirs) {
    const jsonPath = path.join(packsDir, dirName, "theme.json");
    const addErr = (fieldPath, message) =>
      errors.push({ themeId: dirName, path: fieldPath, message });

    if (!fs.existsSync(jsonPath)) {
      addErr("theme.json", "Missing theme.json inside theme pack folder");
      continue;
    }

    let rawText;
    let pack;
    try {
      rawText = fs.readFileSync(jsonPath, "utf8");
      pack = JSON.parse(rawText);
    } catch (err) {
      addErr("theme.json", `Invalid JSON syntax: ${err.message}`);
      continue;
    }

    const themeId = typeof pack?.themeId === "string" ? pack.themeId : dirName;
    const errFor = (fieldPath, message) => errors.push({ themeId, path: fieldPath, message });

    if (themeId !== dirName) {
      errFor("themeId", `themeId "${themeId}" does not match folder name "${dirName}"`);
    }
    if (seenThemeIds.has(themeId)) {
      errFor("themeId", `Duplicate themeId "${themeId}"`);
    }
    seenThemeIds.add(themeId);

    // 1. JSON Schema validation
    if (!validateSchema(pack)) {
      for (const e of validateSchema.errors || []) {
        errFor(e.instancePath || "/", `${e.message || "schema violation"}`);
      }
    }

    // 2. Bilingual EN + AR checks
    if (!pack?.name?.en?.trim() || !pack?.name?.ar?.trim()) {
      errFor("name", "Both name.en and name.ar must be non-empty");
    }
    if (!pack?.description?.en?.trim() || !pack?.description?.ar?.trim()) {
      errFor("description", "Both description.en and description.ar must be non-empty");
    }

    // 3. Unique IDs & Asset Checks
    const assetIds = new Set();
    let totalGzipBytes = zlib.gzipSync(Buffer.from(rawText, "utf8"), { level: 9 }).length;

    for (let i = 0; i < (pack?.assets || []).length; i += 1) {
      const a = pack.assets[i];
      const basePath = `assets[${i}]`;
      if (assetIds.has(a.id)) {
        errFor(`${basePath}.id`, `Duplicate asset id "${a.id}"`);
      }
      assetIds.add(a.id);

      if (!allowPlaceholders && a.status === "placeholder") {
        errFor(`${basePath}.status`, `Asset "${a.id}" has forbidden status "placeholder" in final pack`);
      }
      if (hasUnsafePath(a.path)) {
        errFor(`${basePath}.path`, `Unsafe or external asset path "${a.path}"`);
      }
      if (a.sourceUrl && /^https?:\/\//i.test(a.sourceUrl)) {
        errFor(`${basePath}.sourceUrl`, `External URLs are forbidden in theme packs ("${a.sourceUrl}")`);
      }

      const isProcedural = a.type === "procedural" || a.source === "procedural" || a.path.startsWith("procedural/");
      if (!isProcedural && requireFiles && !a.optional) {
        const fileOnDisk = path.join(publicDir, a.path);
        if (!fs.existsSync(fileOnDisk)) {
          errFor(`${basePath}.path`, `Asset file does not exist on disk: public/${a.path}`);
        } else {
          const buf = fs.readFileSync(fileOnDisk);
          totalGzipBytes += zlib.gzipSync(buf, { level: 9 }).length;
          if (a.id === "preview" && buf.length > 40 * 1024) {
            errFor(`${basePath}.path`, `Preview file is ${(buf.length / 1024).toFixed(1)} KB (must be <= 40 KB)`);
          }
        }
      }
    }

    // 4. Preview path check
    if (pack?.preview) {
      if (hasUnsafePath(pack.preview)) {
        errFor("preview", `Unsafe or external preview path "${pack.preview}"`);
      } else if (requireFiles) {
        const previewFile = path.join(publicDir, pack.preview);
        if (!fs.existsSync(previewFile)) {
          errFor("preview", `Preview image missing on disk: public/${pack.preview}`);
        }
      }
    }

    // 5. Dangling references
    const checkAssetRef = (fieldPath, id) => {
      if (id && !assetIds.has(id)) {
        errFor(fieldPath, `Dangling asset reference "${id}"`);
      }
    };
    checkAssetRef("previewAssetId", pack?.previewAssetId);
    checkAssetRef("lighting.lightmapAssetId", pack?.lighting?.lightmapAssetId);
    checkAssetRef("skybox.assetId", pack?.skybox?.assetId);
    if (pack?.kit) {
      for (const [k, v] of Object.entries(pack.kit)) {
        checkAssetRef(`kit.${k}`, v);
      }
    }
    if (pack?.audio) {
      checkAssetRef("audio.ambient", pack.audio.ambient);
      checkAssetRef("audio.footsteps", pack.audio.footsteps);
      for (let i = 0; i < (pack.audio.music || []).length; i += 1) {
        checkAssetRef(`audio.music[${i}]`, pack.audio.music[i]);
      }
    }

    // 6. Frames: unique IDs, exactly one default, bilingual names, >= 1.6:1 default contrast vs wall
    const frameIds = new Set();
    let defaultFrames = [];
    for (let i = 0; i < (pack?.frames || []).length; i += 1) {
      const f = pack.frames[i];
      if (frameIds.has(f.id)) {
        errFor(`frames[${i}].id`, `Duplicate frame id "${f.id}"`);
      }
      frameIds.add(f.id);
      if (!f?.name?.en?.trim() || !f?.name?.ar?.trim()) {
        errFor(`frames[${i}].name`, "Frame name must include both en and ar");
      }
      checkAssetRef(`frames[${i}].assetId`, f.assetId);
      if (f.default === true) defaultFrames.push({ frame: f, index: i });
    }
    if (defaultFrames.length !== 1) {
      errFor("frames", `Expected exactly 1 default frame, found ${defaultFrames.length}`);
    } else {
      const def = defaultFrames[0].frame;
      if (def.color && pack?.palette?.wall && HEX_RE.test(def.color) && HEX_RE.test(pack.palette.wall)) {
        const ratio = computeHexContrastRatio(def.color, pack.palette.wall);
        if (ratio < 1.6) {
          errFor(
            `frames[${defaultFrames[0].index}].color`,
            `Default frame "${def.id}" (${def.color}) vs wall (${pack.palette.wall}) contrast is ${ratio.toFixed(2)}:1 (must be >= 1.6:1)`,
          );
        }
      }
    }

    // 7. Props: unique IDs & refs
    const propIds = new Set();
    for (let i = 0; i < (pack?.props || []).length; i += 1) {
      const p = pack.props[i];
      if (propIds.has(p.id)) {
        errFor(`props[${i}].id`, `Duplicate prop id "${p.id}"`);
      }
      propIds.add(p.id);
      checkAssetRef(`props[${i}].assetId`, p.assetId);
    }

    // 8. Audio recipe sanity
    const recipe = pack?.audio?.recipe;
    if (recipe?.sequence && recipe.sequence.maxIntervalSec < recipe.sequence.minIntervalSec) {
      errFor("audio.recipe.sequence.maxIntervalSec", "maxIntervalSec must be >= minIntervalSec");
    }
    if (recipe?.events && recipe.events.maxIntervalSec < recipe.events.minIntervalSec) {
      errFor("audio.recipe.events.maxIntervalSec", "maxIntervalSec must be >= minIntervalSec");
    }

    // 9. Hard per-theme budgets (Section 3.6)
    const downloadKB = totalGzipBytes / 1024;
    if (downloadKB > 350) {
      errFor("budgets.downloadKB", `Actual gzip download ${downloadKB.toFixed(1)} KB exceeds 350 KB hard budget`);
    }
    if ((pack?.budgets?.maxTextureMemoryMB ?? 0) > 96 || (pack?.budgets?.textureMB ?? 0) > 96) {
      errFor("budgets.textureMB", "Texture memory budget exceeds 96 MB hard cap");
    }
    if ((pack?.budgets?.maxTriangles ?? 0) > 120000 || (pack?.budgets?.triangles ?? 0) > 120000) {
      errFor("budgets.triangles", "Triangle budget exceeds 120,000 hard cap");
    }
    if ((pack?.budgets?.maxDrawCalls ?? 0) > 120 || (pack?.budgets?.drawCalls ?? 0) > 120) {
      errFor("budgets.drawCalls", "Draw call budget exceeds 120 hard cap");
    }

    // 10. Distinct architecture triple (floorKit, ceilingKit, openingKit) — Section 2
    if (pack?.architecture) {
      const triple = `${pack.architecture.floorKit}|${pack.architecture.ceilingKit}|${pack.architecture.openingKit}`;
      if (seenArchCombos.has(triple)) {
        errFor(
          "architecture",
          `Shares identical (floorKit, ceilingKit, openingKit) triple (${triple}) with "${seenArchCombos.get(triple)}"`,
        );
      } else {
        seenArchCombos.set(triple, themeId);
      }
    }

    summary.push({
      themeId,
      category: pack?.category,
      downloadKB: Math.round(downloadKB * 10) / 10,
      contrast:
        defaultFrames[0]?.frame?.color && pack?.palette?.wall
          ? Math.round(computeHexContrastRatio(defaultFrames[0].frame.color, pack.palette.wall) * 100) / 100
          : null,
    });
  }

  return { ok: errors.length === 0, errors, summary };
}

if (
  import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}` ||
  process.argv[1]?.endsWith("validate-themes.mjs")
) {
  const result = validateThemePacksDirectory();
  if (!result.ok) {
    console.error(`[validate-themes] FAIL (${result.errors.length} error(s)):`);
    for (const e of result.errors) {
      console.error(`  - [${e.themeId}] ${e.path}: ${e.message}`);
    }
    process.exit(1);
  }
  console.log(`[validate-themes] PASS — ${result.summary.length} theme pack(s) valid:`);
  for (const s of result.summary) {
    console.log(
      `  OK ${s.themeId.padEnd(30)} (${String(s.category).padEnd(8)}) gz=${s.downloadKB} KB  frame-wall=${s.contrast}:1`,
    );
  }
}
