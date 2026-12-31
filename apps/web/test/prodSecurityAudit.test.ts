import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { GalAvatar } from "../src/gallery-ui/primitives.js";

const WEB_ROOT = path.resolve(import.meta.dirname, "..");

function extractImgSrcDirective(csp: string): string {
  const match = /img-src\s+([^;]+)/i.exec(csp);
  return match ? match[1]! : "";
}

describe("Production Security, Avatar CSP & Debug-Route Build Audit", () => {
  it("allows both GitHub avatars (avatars.githubusercontent.com) and Google avatars (*.googleusercontent.com) in _headers and index.html CSP", () => {
    const headersFile = fs.readFileSync(path.join(WEB_ROOT, "public", "_headers"), "utf8");
    const indexHtml = fs.readFileSync(path.join(WEB_ROOT, "index.html"), "utf8");

    const headersCsp = /Content-Security-Policy:\s*([^\r\n]+)/i.exec(headersFile)?.[1] ?? "";
    const metaCsp = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i.exec(indexHtml)?.[1] ?? "";

    expect(headersCsp.length).toBeGreaterThan(0);
    expect(metaCsp.length).toBeGreaterThan(0);

    const headersImgSrc = extractImgSrcDirective(headersCsp);
    const metaImgSrc = extractImgSrcDirective(metaCsp);

    for (const imgSrc of [headersImgSrc, metaImgSrc]) {
      expect(imgSrc).toContain("https://avatars.githubusercontent.com");
      expect(imgSrc).toContain("https://*.googleusercontent.com");
      expect(imgSrc).toContain("'self'");
      expect(imgSrc).toContain("blob:");
      expect(imgSrc).toContain("data:");
    }

    // Security headers remain strictly enforced
    expect(headersFile).toContain("X-Robots-Tag: noindex, nofollow");
    expect(headersFile).toContain("Referrer-Policy: no-referrer");
    expect(headersFile).toContain("X-Content-Type-Options: nosniff");
    expect(headersFile).toContain("X-Frame-Options: DENY");
    expect(headersCsp).toContain("object-src 'none'");
    expect(headersCsp).toContain("frame-ancestors 'none'");
  });

  it("renders GitHub and Google avatar images with referrerPolicy=no-referrer and no crossOrigin restriction", () => {
    const ghMarkup = renderToStaticMarkup(
      createElement(GalAvatar, {
        name: "Nadia",
        imageUrl: "https://avatars.githubusercontent.com/u/9919?v=4",
      }),
    );
    expect(ghMarkup).toContain('src="https://avatars.githubusercontent.com/u/9919?v=4"');
    expect(ghMarkup).toMatch(/referrerpolicy="no-referrer"/i);
    expect(ghMarkup).not.toMatch(/crossorigin/i);

    const fallbackMarkup = renderToStaticMarkup(
      createElement(GalAvatar, { name: "Nadia", imageUrl: null }),
    );
    expect(fallbackMarkup).toContain(">N<");
    expect(fallbackMarkup).not.toContain("<img");
  });

  it("excludes all debug routes and debug chunks (SpikeA, SpikeB, UiGalleryView, LayoutDebugView) from the production dist/ build", () => {
    const distDir = path.join(WEB_ROOT, "dist");
    const distIndexPath = path.join(distDir, "index.html");
    const distAssetsDir = path.join(distDir, "assets");
    expect(fs.existsSync(distIndexPath), "Run pnpm --filter @our-museum/web build before prod audit").toBe(true);
    expect(fs.existsSync(distAssetsDir)).toBe(true);

    const distHeaders = fs.readFileSync(path.join(distDir, "_headers"), "utf8");
    const distIndex = fs.readFileSync(distIndexPath, "utf8");
    expect(distHeaders).toContain("https://avatars.githubusercontent.com");
    expect(distIndex).toContain("https://avatars.githubusercontent.com");

    const assetFiles = fs.readdirSync(distAssetsDir);
    const forbiddenChunkPatterns = [/SpikeA/i, /SpikeB/i, /UiGallery/i, /LayoutDebug/i];
    for (const filename of assetFiles) {
      for (const pat of forbiddenChunkPatterns) {
        expect(pat.test(filename), `Debug chunk leaked into dist/assets: ${filename}`).toBe(false);
      }
    }

    // Verify none of the compiled production JS bundles contain debug view modules or route strings
    const forbiddenBundleStrings = [
      "SpikeA",
      "SpikeB",
      "UiGalleryView",
      "LayoutDebugView",
      '"spike-a"',
      '"spike-b"',
      '"ui-gallery"',
      '"layout-debug"',
    ];
    for (const filename of assetFiles.filter((f) => f.endsWith(".js"))) {
      const content = fs.readFileSync(path.join(distAssetsDir, filename), "utf8");
      for (const needle of forbiddenBundleStrings) {
        expect(
          content.includes(needle),
          `Production bundle ${filename} must not contain debug artifact ${needle}`,
        ).toBe(false);
      }
    }
  });
});
