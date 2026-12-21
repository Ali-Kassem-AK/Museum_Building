#!/usr/bin/env node
/**
 * Generates the Our Museum brand favicon (true Fraunces "O" glyph on paper #F7F4EE
 * with ink #1D1B19) and matching PWA icons (192, 512, maskable, apple-touch-icon).
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const PUBLIC_DIR = path.join(ROOT, "apps", "web", "public");
const ICONS_DIR = path.join(PUBLIC_DIR, "icons");
fs.mkdirSync(ICONS_DIR, { recursive: true });

// Exact glyph outline for capital "O" extracted from apps/web/public/fonts/fraunces-wordmark-500-custom.woff2
const FRAUNCES_O_PATH =
  "M793 1435Q955 1435 1086.5 1380.5Q1218 1326 1312.5 1226.5Q1407 1127 1457.5 991.0Q1508 855 1508 691Q1508 533 1457.5 400.0Q1407 267 1313.5 169.0Q1220 71 1089.0 17.0Q958 -37 797 -37Q637 -37 506.5 17.5Q376 72 281.5 171.5Q187 271 136.5 407.5Q86 544 86 708Q86 865 136.0 998.0Q186 1131 279.5 1229.0Q373 1327 503.5 1381.0Q634 1435 793 1435ZM1229 538Q1229 670 1203.5 789.5Q1178 909 1132.0 1009.0Q1086 1109 1024.0 1182.5Q962 1256 888.5 1296.5Q815 1337 734 1337Q624 1337 541.5 1280.0Q459 1223 413.5 1116.5Q368 1010 368 860Q368 728 393.5 608.0Q419 488 464.5 388.0Q510 288 571.5 214.0Q633 140 706.5 99.5Q780 59 861 59Q972 59 1054.5 116.5Q1137 174 1183.0 281.0Q1229 388 1229 538Z";

function buildIconSvg({ size = 64, maskable = false, frameStroke = true }) {
  const scale = maskable ? (size * 0.44) / 1472 : (size * 0.58) / 1472;
  const cx = size / 2;
  const cy = size / 2;
  const inset = Math.max(1.5, size * 0.045);
  const strokeW = Math.max(1, size * 0.018);
  const radius = maskable ? 0 : Math.round(size * 0.125);
  const frameRect =
    frameStroke && !maskable
      ? `<rect x="${inset}" y="${inset}" width="${size - inset * 2}" height="${size - inset * 2}" rx="${Math.max(1, radius - 2)}" fill="none" stroke="#1D1B19" stroke-opacity="0.18" stroke-width="${strokeW}"/>`
      : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${radius}" fill="#F7F4EE"/>
  ${frameRect}
  <g transform="translate(${cx}, ${cy}) scale(${scale.toFixed(6)}, ${(-scale).toFixed(6)}) translate(-797, -699)">
    <path d="${FRAUNCES_O_PATH}" fill="#1D1B19"/>
  </g>
</svg>
`;
}

async function main() {
  const faviconSvg = buildIconSvg({ size: 64, maskable: false, frameStroke: true });
  fs.writeFileSync(path.join(PUBLIC_DIR, "favicon.svg"), faviconSvg, "utf8");

  const targets = [
    { file: "icon-192.png", size: 192, maskable: false },
    { file: "icon-512.png", size: 512, maskable: false },
    { file: "icon-192-maskable.png", size: 192, maskable: true },
    { file: "icon-512-maskable.png", size: 512, maskable: true },
    { file: "apple-touch-icon.png", size: 180, maskable: true },
  ];

  for (const t of targets) {
    const svg = Buffer.from(buildIconSvg({ size: t.size, maskable: t.maskable, frameStroke: !t.maskable }));
    await sharp(svg).png({ compressionLevel: 9 }).toFile(path.join(ICONS_DIR, t.file));
  }
  console.log("[generate_brand_icons.mjs] Wrote favicon.svg and 5 PWA PNG icons.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
