import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Emoji & Pictograph Guard (Section 11.3, R-183)
 *
 * Scans app chrome and app-generated default content for emoji/pictographs:
 *   U+2600-U+27BF, U+1F000-U+1FAFF, U+FE0F (variation selector-16), U+200D (ZWJ).
 *
 * Legacy unredesigned files awaiting Steps 3-8 are explicitly listed in
 * PENDING_REDESIGN_FILES and removed as each slice lands; by Step 9 this list MUST be empty.
 */

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");

// Regex matching U+2600-27BF, U+1F000-1FAFF, U+FE0F, U+200D
const EMOJI_PATTERN = /[\u{2600}-\u{27BF}\u{1F000}-\u{1FAFF}]|\u{FE0F}|\u{200D}/u;

// Explicit permanent allow-list ONLY for test fixtures verifying user-authored emoji rendering
const PERMANENT_USER_EMOJI_ALLOWLIST = new Set<string>([]);

// Temporary queue of legacy files awaiting their scheduled redesign slice (emptied to 0 by Step 9)
const PENDING_REDESIGN_FILES = new Set<string>([
  "packages/ui/src/i18n/en.json",
  "packages/ui/src/i18n/ar.json",
  "packages/shared/src/wallText.ts",
  "apps/web/src/App.tsx",
  "apps/web/src/artwork/LookCloserModal.tsx",
  "apps/web/src/creator/components/AiRecommendationsPanel.tsx",
  "apps/web/src/creator/components/ArtworkInspector.tsx",
  "apps/web/src/creator/components/CreatorWizard.tsx",
  "apps/web/src/creator/components/MascotGuide.tsx",
  "apps/web/src/creator/components/StepArrange.tsx",
  "apps/web/src/creator/components/StepPreview.tsx",
  "apps/web/src/creator/components/StepSize.tsx",
  "apps/web/src/creator/components/StepTheme.tsx",
  "apps/web/src/creator/components/StepUpload.tsx",
  "apps/web/src/creator/components/StepWalls.tsx",
  "apps/web/src/debug/LayoutDebugView.tsx",
  "apps/web/src/guest/GuestVisitView.tsx",
  "apps/web/src/multiplayer/MultiplayerHud.tsx",
  "apps/web/src/multiplayer/RemotePartnerRig.tsx",
  "apps/web/src/spikes/SpikeA.tsx",
  "apps/web/src/spikes/SpikeB.tsx",
  "apps/web/src/walk/LandscapeGate.tsx",
  "apps/web/src/walk/WalkDemo.tsx",
  "apps/web/src/wallText/GuestbookModal.tsx",
  "apps/web/src/wallText/GuestbookWall3D.tsx",
]);

function walkFiles(dir: string, ext: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, ext));
    } else if (entry.name.endsWith(ext)) {
      out.push(full);
    }
  }
  return out;
}

describe("no-emoji chrome & default-content guard (Section 11.3)", () => {
  it("contains zero emojis or pictographs in any redesigned or new UI file", () => {
    const targets: string[] = [
      ...walkFiles(path.join(REPO_ROOT, "packages", "ui", "src"), ".tsx"),
      ...walkFiles(path.join(REPO_ROOT, "packages", "ui", "src"), ".ts"),
      path.join(REPO_ROOT, "packages", "ui", "src", "i18n", "en.json"),
      path.join(REPO_ROOT, "packages", "ui", "src", "i18n", "ar.json"),
      path.join(REPO_ROOT, "packages", "shared", "src", "wallText.ts"),
      path.join(REPO_ROOT, "packages", "shared", "src", "aiRecommendations.ts"),
      ...walkFiles(path.join(REPO_ROOT, "apps", "web", "src"), ".tsx"),
    ];

    const violations: string[] = [];
    for (const file of targets) {
      if (!fs.existsSync(file)) continue;
      const rel = path.relative(REPO_ROOT, file).replace(/\\/g, "/");
      if (PERMANENT_USER_EMOJI_ALLOWLIST.has(rel)) continue;
      if (PENDING_REDESIGN_FILES.has(rel)) continue;

      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((line, i) => {
        if (EMOJI_PATTERN.test(line)) {
          violations.push(`${rel}:${i + 1}: ${line.trim().slice(0, 100)}`);
        }
      });
    }

    expect(violations).toEqual([]);
  });
});
