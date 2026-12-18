import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  detectPwaPlatform,
  isInstalledDisplayMode,
  shouldShowInstallBanner,
} from "../src/lib/pwa.js";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

describe("PWA manifest, icons, service worker, and install banner logic", () => {
  it("provides a valid fullscreen-with-standalone-fallback web manifest and all referenced PNG icons", () => {
    const manifestPath = join(webRoot, "public", "manifest.webmanifest");
    expect(existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      display_override?: string[];
      orientation?: string;
      theme_color: string;
      background_color: string;
      icons: Array<{ src: string; sizes: string; type: string; purpose: string }>;
    };

    expect(manifest.name).toBe("Our Museum");
    expect(manifest.short_name).toBe("Our Museum");
    expect(manifest.start_url).toBe("/#walk");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("fullscreen");
    expect(manifest.display_override).toEqual(["fullscreen", "standalone"]);
    // Must not force orientation via manifest lock
    expect(manifest.orientation).toBeUndefined();
    expect(manifest.theme_color).toBe("#FFEFF4");
    expect(manifest.background_color).toBe("#FFF9F5");

    const requiredIcons = [
      { sizes: "192x192", purpose: "any" },
      { sizes: "512x512", purpose: "any" },
      { sizes: "192x192", purpose: "maskable" },
      { sizes: "512x512", purpose: "maskable" },
    ];
    for (const req of requiredIcons) {
      const found = manifest.icons.find(
        (ic) => ic.sizes === req.sizes && ic.purpose === req.purpose && ic.type === "image/png",
      );
      expect(found, `Missing icon ${req.sizes} (${req.purpose})`).toBeDefined();
      const diskPath = join(webRoot, "public", found!.src.replace(/^\//, ""));
      expect(existsSync(diskPath), `Icon file missing on disk: ${diskPath}`).toBe(true);
    }

    // Apple touch icon + Service Worker must also exist
    expect(existsSync(join(webRoot, "public", "icons", "apple-touch-icon.png"))).toBe(true);
    expect(existsSync(join(webRoot, "public", "sw.js"))).toBe(true);
  });

  it("detects Android, iOS (including iPadOS), and desktop platforms accurately", () => {
    expect(
      detectPwaPlatform(
        "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/159.0 Mobile Safari/537.36",
        5,
      ),
    ).toBe("android");
    expect(
      detectPwaPlatform(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1",
        5,
      ),
    ).toBe("ios");
    expect(
      detectPwaPlatform(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15",
        5,
      ),
    ).toBe("ios");
    expect(
      detectPwaPlatform(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/159.0 Safari/537.36",
        0,
      ),
    ).toBe("desktop");
  });

  it("hides install banner when installed or dismissed, and shows appropriately per platform/prompt", () => {
    expect(
      isInstalledDisplayMode({
        matchFullscreen: true,
        matchStandalone: false,
        navigatorStandalone: false,
      }),
    ).toBe(true);
    expect(
      isInstalledDisplayMode({
        matchFullscreen: false,
        matchStandalone: true,
        navigatorStandalone: false,
      }),
    ).toBe(true);
    expect(
      isInstalledDisplayMode({
        matchFullscreen: false,
        matchStandalone: false,
        navigatorStandalone: true,
      }),
    ).toBe(true);
    expect(
      isInstalledDisplayMode({
        matchFullscreen: false,
        matchStandalone: false,
        navigatorStandalone: false,
      }),
    ).toBe(false);

    // Already installed -> NEVER show
    expect(
      shouldShowInstallBanner({
        installed: true,
        dismissed: false,
        hasDeferredPrompt: true,
        platform: "android",
      }),
    ).toBe(false);

    // User dismissed -> NEVER repeatedly annoy
    expect(
      shouldShowInstallBanner({
        installed: false,
        dismissed: true,
        hasDeferredPrompt: true,
        platform: "android",
      }),
    ).toBe(false);

    // Android without prompt -> show manual steps fallback
    expect(
      shouldShowInstallBanner({
        installed: false,
        dismissed: false,
        hasDeferredPrompt: false,
        platform: "android",
      }),
    ).toBe(true);

    // iOS without prompt -> show honest iOS Home Screen steps
    expect(
      shouldShowInstallBanner({
        installed: false,
        dismissed: false,
        hasDeferredPrompt: false,
        platform: "ios",
      }),
    ).toBe(true);

    // Desktop without beforeinstallprompt -> stay quiet
    expect(
      shouldShowInstallBanner({
        installed: false,
        dismissed: false,
        hasDeferredPrompt: false,
        platform: "desktop",
      }),
    ).toBe(false);

    // Desktop WITH beforeinstallprompt -> show clean install option
    expect(
      shouldShowInstallBanner({
        installed: false,
        dismissed: false,
        hasDeferredPrompt: true,
        platform: "desktop",
      }),
    ).toBe(true);
  });
});
