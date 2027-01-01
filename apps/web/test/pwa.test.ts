import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import en from "../../../packages/ui/src/i18n/en.json" with { type: "json" };
import ar from "../../../packages/ui/src/i18n/ar.json" with { type: "json" };

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

describe("Zero install / Add to Home Screen prompts (Section 0)", () => {
  it("removes InstallBanner and keeps no install or Home Screen prompt strings in i18n", () => {
    expect(existsSync(join(webRoot, "src", "components", "InstallBanner.tsx"))).toBe(false);

    const forbidden = /add to home screen|install app|install our museum|app store/i;
    for (const [k, v] of Object.entries(en)) {
      expect(forbidden.test(v), `en.${k} must not contain install prompt wording: ${v}`).toBe(false);
    }
    const forbiddenAr = /الشاشة الرئيسية|تثبيت التطبيق|ثبّت متحفنا/;
    for (const [k, v] of Object.entries(ar)) {
      expect(forbiddenAr.test(v), `ar.${k} must not contain install prompt wording: ${v}`).toBe(false);
    }
  });

  it("keeps service worker and icons valid without forcing orientation in manifest", () => {
    const manifestPath = join(webRoot, "public", "manifest.webmanifest");
    expect(existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      name: string;
      orientation?: string;
    };
    expect(manifest.name).toBe("Our Museum");
    expect(manifest.orientation).toBeUndefined();
    expect(existsSync(join(webRoot, "public", "sw.js"))).toBe(true);
  });
});
