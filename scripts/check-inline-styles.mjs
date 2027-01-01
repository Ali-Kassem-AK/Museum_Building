#!/usr/bin/env node
/**
 * Guard against inline color/spacing/type styles in redesigned UI files (Section 3 & 14, R-210).
 * Allows only layout-computed dynamic properties (transform, width, height, grid/canvas sizing).
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

const FORBIDDEN_STYLE_PROPS = /\bstyle=\{\{[^}]*\b(color|background|backgroundColor|padding|paddingTop|paddingBottom|paddingLeft|paddingRight|margin|marginTop|marginBottom|marginLeft|marginRight|fontSize|fontFamily|fontWeight|borderRadius|boxShadow|borderColor)\s*:/;

// Directories strictly governed by zero-inline-style chrome rule
const TARGET_DIRS = [
  path.join(ROOT, "packages", "ui", "src", "components"),
  path.join(ROOT, "apps", "web", "src", "debug"),
  path.join(ROOT, "apps", "web", "src", "landing"),
  path.join(ROOT, "apps", "web", "src", "guest"),
  path.join(ROOT, "apps", "web", "src", "avatar"),
  path.join(ROOT, "apps", "web", "src", "gallery-ui"),
  path.join(ROOT, "apps", "web", "src", "mobile"),
  path.join(ROOT, "apps", "web", "src", "pages"),
];

const TARGET_FILES = [
  path.join(ROOT, "apps", "web", "src", "App.tsx"),
  path.join(ROOT, "apps", "web", "src", "creator", "components", "CreatorWizard.tsx"),
  path.join(ROOT, "apps", "web", "src", "creator", "components", "StepStory.tsx"),
  path.join(ROOT, "apps", "web", "src", "creator", "components", "StepSize.tsx"),
  path.join(ROOT, "apps", "web", "src", "creator", "components", "StepLook.tsx"),
  path.join(ROOT, "apps", "web", "src", "creator", "components", "ThemePreviewModal.tsx"),
  path.join(ROOT, "apps", "web", "src", "creator", "components", "StepPhotos.tsx"),
  path.join(ROOT, "apps", "web", "src", "creator", "components", "StepArrange.tsx"),
  path.join(ROOT, "apps", "web", "src", "creator", "components", "ArtworkInspector.tsx"),
  path.join(ROOT, "apps", "web", "src", "creator", "components", "StepWords.tsx"),
  path.join(ROOT, "apps", "web", "src", "creator", "components", "StepWalls.tsx"),
  path.join(ROOT, "apps", "web", "src", "creator", "components", "WallTextPreview3D.tsx"),
  path.join(ROOT, "apps", "web", "src", "creator", "components", "StepShare.tsx"),
  path.join(ROOT, "apps", "web", "src", "creator", "components", "StepPreview.tsx"),
  path.join(ROOT, "apps", "web", "src", "creator", "components", "AiSuggestionsSheet.tsx"),
  path.join(ROOT, "apps", "web", "src", "walk", "WalkDemo.tsx"),
  path.join(ROOT, "apps", "web", "src", "walk", "HudMenuSheet.tsx"),
  path.join(ROOT, "apps", "web", "src", "walk", "ReactionsSheet.tsx"),
  path.join(ROOT, "apps", "web", "src", "walk", "TouchControls.tsx"),
  path.join(ROOT, "apps", "web", "src", "walk", "LandscapeGate.tsx"),
  path.join(ROOT, "apps", "web", "src", "multiplayer", "MultiplayerHud.tsx"),
  path.join(ROOT, "apps", "web", "src", "artwork", "LookCloserModal.tsx"),
  path.join(ROOT, "apps", "web", "src", "wallText", "GuestbookModal.tsx"),
  path.join(ROOT, "apps", "web", "src", "creator", "components", "PhotoAiPrivacySection.tsx"),
  path.join(ROOT, "apps", "web", "src", "components", "CreatorGuideModal.tsx"),
  path.join(ROOT, "apps", "web", "src", "components", "WalkGuideModal.tsx"),
  path.join(ROOT, "apps", "web", "src", "components", "FeedbackPreferencesSection.tsx"),
];

function walkTsx(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkTsx(full));
    else if (e.name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

const violations = [];
const allFiles = [
  ...TARGET_FILES.filter((f) => fs.existsSync(f)),
  ...TARGET_DIRS.flatMap((dir) => walkTsx(dir)),
];
for (const file of allFiles) {
    // Exclude pre-existing dev-only LayoutDebugView.tsx
    if (file.endsWith("LayoutDebugView.tsx")) continue;
    const rel = path.relative(ROOT, file).replace(/\\/g, "/");
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (FORBIDDEN_STYLE_PROPS.test(line)) {
        violations.push(`${rel}:${idx + 1}: ${line.trim().slice(0, 100)}`);
      }
    });
}

if (violations.length > 0) {
  console.error("[check-inline-styles] Forbidden inline chrome styles found:");
  for (const v of violations) console.error("  " + v);
  process.exit(1);
}
console.log("[check-inline-styles] PASS — zero forbidden inline color/spacing/type styles.");
