import type { MuseumLayout, RoomKind } from "@our-museum/shared";
import { round3 } from "./prng.js";
import type { LayoutStats } from "./types.js";
import { computeLayoutStats } from "./verify.js";

export interface LayoutSvgOptions {
  width?: number;
  height?: number;
  showColliders?: boolean;
  showRoomLabels?: boolean;
  showLegend?: boolean;
  stats?: LayoutStats;
}

const ROOM_FILL: Record<RoomKind, string> = {
  lobby: "#fde8ee",
  hall: "#fff3dc",
  gallery: "#eef4fb",
  cinema: "#ede8fa",
  nook: "#e7f6ec",
  corridor: "#f3efe9",
  loveLetter: "#fce7f3",
  secret: "#f3e8ff",
  outdoor: "#ecfdf5",
};

const SLOT_COLOR: Record<string, string> = {
  image: "#e11d6b",
  video: "#7c3aed",
  text: "#0d9488",
  any: "#d97706",
};

function escXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function fmt(n: number): string {
  return String(round3(n));
}

/**
 * Pure zero-dependency architectural floor-plan SVG renderer for any MuseumLayout.
 * North (+Z) is rendered at the top and South (-Z) at the bottom.
 */
export function layoutToSvg(layout: MuseumLayout, options?: LayoutSvgOptions): string {
  const width = options?.width ?? 1100;
  const height = options?.height ?? 820;
  const showColliders = options?.showColliders ?? true;
  const showRoomLabels = options?.showRoomLabels ?? true;
  const showLegend = options?.showLegend ?? true;
  const stats = options?.stats ?? computeLayoutStats(layout);

  const headerH = showLegend ? 54 : 16;
  const footerH = showLegend ? 52 : 16;
  const padX = 36;
  const drawW = Math.max(120, width - padX * 2);
  const drawH = Math.max(120, height - headerH - footerH);

  const [minX, minZ] = layout.minimap.bounds.min;
  const [maxX, maxZ] = layout.minimap.bounds.max;
  const worldW = Math.max(1, maxX - minX);
  const worldH = Math.max(1, maxZ - minZ);

  const scale = Math.min(drawW / worldW, drawH / worldH);
  const offsetX = padX + (drawW - worldW * scale) / 2;
  const offsetY = headerH + (drawH - worldH * scale) / 2;

  const tx = (wx: number): number => offsetX + (wx - minX) * scale;
  const tz = (wz: number): number => offsetY + (maxZ - wz) * scale;

  const lines: string[] = [];
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif">`,
  );
  lines.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="#faf7f4"/>`);

  // Header
  if (showLegend) {
    const gen = layout.generation;
    const title = `Our Museum — ${gen.inputs.photoCount} photos${gen.inputs.videosEnabled ? `, ${gen.inputs.videoCount} videos` : ""}, ${gen.inputs.textWallCount} text walls | tier: ${gen.tier} | shape: ${gen.shape} | seed: ${String(gen.seed)}`;
    lines.push(`<rect x="0" y="0" width="${width}" height="${headerH - 6}" fill="#ffffff" stroke="#eadfe5" stroke-width="1"/>`);
    lines.push(`<text x="20" y="30" font-size="15" font-weight="600" fill="#2d1f28">${escXml(title)}</text>`);
  }

  // Subtle world grid (5m spacing)
  lines.push(`<g stroke="#ece5df" stroke-width="0.7" opacity="0.65">`);
  const gxStart = Math.ceil(minX / 5) * 5;
  for (let gx = gxStart; gx <= maxX; gx += 5) {
    const sx = fmt(tx(gx));
    lines.push(`<line x1="${sx}" y1="${fmt(tz(minZ))}" x2="${sx}" y2="${fmt(tz(maxZ))}"/>`);
  }
  const gzStart = Math.ceil(minZ / 5) * 5;
  for (let gz = gzStart; gz <= maxZ; gz += 5) {
    const sy = fmt(tz(gz));
    lines.push(`<line x1="${fmt(tx(minX))}" y1="${sy}" x2="${fmt(tx(maxX))}" y2="${sy}"/>`);
  }
  lines.push(`</g>`);

  // Rooms
  lines.push(`<g id="rooms">`);
  for (const r of layout.rooms) {
    const pts = r.footprint.map(([fx, fz]) => `${fmt(tx(fx))},${fmt(tz(fz))}`).join(" ");
    const fill = ROOM_FILL[r.kind] ?? "#f3efe9";
    lines.push(`<polygon points="${pts}" fill="${fill}" stroke="#d6c8d0" stroke-width="1"/>`);
  }
  lines.push(`</g>`);

  // Optional non-ceiling collider outlines
  if (showColliders) {
    lines.push(`<g id="colliders" fill="none" stroke="#9ca3af" stroke-width="0.7" stroke-dasharray="2.5,2" opacity="0.7">`);
    for (const c of layout.colliders) {
      const bottomY = c.center[1] - c.size[1] * 0.5;
      if (bottomY >= 1.75) continue; // skip ceilings and lintels
      const rad = (c.rotationY * Math.PI) / 180;
      const absCos = Math.abs(Math.cos(rad));
      const absSin = Math.abs(Math.sin(rad));
      const wx = c.size[0] * absCos + c.size[2] * absSin;
      const wz = c.size[0] * absSin + c.size[2] * absCos;
      const rx = tx(c.center[0] - wx / 2);
      const ry = tz(c.center[2] + wz / 2);
      lines.push(
        `<rect x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(wx * scale)}" height="${fmt(wz * scale)}"/>`,
      );
    }
    lines.push(`</g>`);
  }

  // Walls
  lines.push(`<g id="walls" stroke="#2f242c" stroke-linecap="square">`);
  for (const w of layout.walls) {
    const sw = Math.max(1.8, w.thickness * scale);
    lines.push(
      `<line x1="${fmt(tx(w.start[0]))}" y1="${fmt(tz(w.start[1]))}" x2="${fmt(tx(w.end[0]))}" y2="${fmt(tz(w.end[1]))}" stroke-width="${fmt(sw)}"/>`,
    );
  }
  lines.push(`</g>`);

  // Doors
  lines.push(`<g id="doors">`);
  for (const d of layout.doors) {
    const halfW = d.width / 2;
    const isVertWall = d.rotationY === 90 || d.rotationY === 270;
    const x1 = isVertWall ? d.position[0] : d.position[0] - halfW;
    const z1 = isVertWall ? d.position[2] - halfW : d.position[2];
    const x2 = isVertWall ? d.position[0] : d.position[0] + halfW;
    const z2 = isVertWall ? d.position[2] + halfW : d.position[2];
    lines.push(
      `<line x1="${fmt(tx(x1))}" y1="${fmt(tz(z1))}" x2="${fmt(tx(x2))}" y2="${fmt(tz(z2))}" stroke="#f59e0b" stroke-width="${fmt(Math.max(2.2, 0.22 * scale))}" stroke-dasharray="4,2"/>`,
    );
  }
  lines.push(`</g>`);

  // Props (benches)
  const props = layout.props ?? [];
  if (props.length > 0) {
    lines.push(`<g id="props">`);
    for (const p of props) {
      const horiz = p.rotationY === 0 || p.rotationY === 180;
      const bw = (horiz ? 1.6 : 0.64) * scale;
      const bh = (horiz ? 0.64 : 1.6) * scale;
      const sx = tx(p.position[0]) - bw / 2;
      const sy = tz(p.position[2]) - bh / 2;
      lines.push(
        `<rect x="${fmt(sx)}" y="${fmt(sy)}" width="${fmt(bw)}" height="${fmt(bh)}" rx="2" fill="#b07d52" stroke="#6b4423" stroke-width="1"/>`,
      );
    }
    lines.push(`</g>`);
  }

  // Slots + inward normal ticks
  lines.push(`<g id="slots">`);
  const normalTickLen = Math.max(4, Math.min(9, 0.45 * scale));
  for (const s of layout.slots) {
    const color = SLOT_COLOR[s.kind] ?? "#64748b";
    const rad = (s.rotationY * Math.PI) / 180;
    const nx = Math.sin(rad);
    const nz = Math.cos(rad);
    // Tangent along wall perpendicular to inward normal
    const txDir = nz;
    const tzDir = -nx;
    const halfW = s.maxWidth / 2;

    const p1x = tx(s.position[0] - txDir * halfW);
    const p1y = tz(s.position[2] - tzDir * halfW);
    const p2x = tx(s.position[0] + txDir * halfW);
    const p2y = tz(s.position[2] + tzDir * halfW);

    const cx = tx(s.position[0]);
    const cy = tz(s.position[2]);
    // Screen Y is inverted relative to world +Z
    const tipX = cx + nx * normalTickLen;
    const tipY = cy - nz * normalTickLen;

    const strokeW = s.special ? 4.2 : s.row === 1 ? 2.2 : 3.0;
    lines.push(
      `<line x1="${fmt(p1x)}" y1="${fmt(p1y)}" x2="${fmt(p2x)}" y2="${fmt(p2y)}" stroke="${color}" stroke-width="${fmt(strokeW)}" stroke-linecap="round"/>`,
    );
    lines.push(
      `<line x1="${fmt(cx)}" y1="${fmt(cy)}" x2="${fmt(tipX)}" y2="${fmt(tipY)}" stroke="${color}" stroke-width="1.2" opacity="0.85"/>`,
    );
    if (s.special) {
      lines.push(
        `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="3.4" fill="#ffffff" stroke="${color}" stroke-width="1.6"/>`,
      );
    }
  }
  lines.push(`</g>`);

  // Spawn points
  lines.push(`<g id="spawns">`);
  for (const sp of layout.spawnPoints) {
    const sx = tx(sp.position[0]);
    const sy = tz(sp.position[2]);
    const fill = sp.role === "host" ? "#2563eb" : "#db2777";
    const label = sp.role === "host" ? "H" : "G";
    const rad = (sp.rotationY * Math.PI) / 180;
    const ax = sx + Math.sin(rad) * 11;
    const ay = sy - Math.cos(rad) * 11;
    lines.push(`<line x1="${fmt(sx)}" y1="${fmt(sy)}" x2="${fmt(ax)}" y2="${fmt(ay)}" stroke="${fill}" stroke-width="2"/>`);
    lines.push(`<circle cx="${fmt(sx)}" cy="${fmt(sy)}" r="6" fill="${fill}" stroke="#ffffff" stroke-width="1.5"/>`);
    lines.push(`<text x="${fmt(sx)}" y="${fmt(sy + 3.2)}" text-anchor="middle" font-size="8" font-weight="700" fill="#ffffff">${label}</text>`);
  }
  lines.push(`</g>`);

  // Room labels
  if (showRoomLabels) {
    lines.push(`<g id="room-labels" text-anchor="middle" pointer-events="none">`);
    for (const r of layout.rooms) {
      let rx0 = Number.POSITIVE_INFINITY;
      let rz0 = Number.POSITIVE_INFINITY;
      let rx1 = Number.NEGATIVE_INFINITY;
      let rz1 = Number.NEGATIVE_INFINITY;
      for (const [fx, fz] of r.footprint) {
        if (fx < rx0) rx0 = fx;
        if (fz < rz0) rz0 = fz;
        if (fx > rx1) rx1 = fx;
        if (fz > rz1) rz1 = fz;
      }
      const cx = tx((rx0 + rx1) / 2);
      const hasCenterFeature =
        r.kind === "lobby" ||
        props.some(
          (p) =>
            p.position[0] > rx0 &&
            p.position[0] < rx1 &&
            p.position[2] > rz0 &&
            p.position[2] < rz1,
        );
      const cy = tz((rz0 + rz1) / 2) - (hasCenterFeature ? 14 : 0);
      const pixelW = (rx1 - rx0) * scale;
      const fontSize = Math.max(8, Math.min(12, pixelW / 9));
      lines.push(
        `<text x="${fmt(cx)}" y="${fmt(cy - 2)}" font-size="${fmt(fontSize)}" font-weight="600" fill="#3a2c35" paint-order="stroke" stroke="#ffffff" stroke-width="3" stroke-linejoin="round" opacity="0.94">${escXml(r.name.en ?? r.name.ar ?? r.id)}</text>`,
      );
      lines.push(
        `<text x="${fmt(cx)}" y="${fmt(cy + fontSize + 1)}" font-size="${fmt(Math.max(7, fontSize - 2))}" fill="#6e5a67" paint-order="stroke" stroke="#ffffff" stroke-width="2.4" stroke-linejoin="round" opacity="0.9">${fmt(rx1 - rx0)}×${fmt(rz1 - rz0)}m</text>`,
      );
    }
    lines.push(`</g>`);
  }

  // Footer: legend + scale bar + stats
  if (showLegend) {
    const fy = height - footerH + 4;
    lines.push(`<rect x="0" y="${fy}" width="${width}" height="${footerH - 4}" fill="#ffffff" stroke="#eadfe5" stroke-width="1"/>`);

    // Legend chips
    const legendItems: Array<[string, string]> = [
      ["#e11d6b", `Image (${stats.slotsByKind.image})`],
      ["#7c3aed", `Video (${stats.slotsByKind.video})`],
      ["#0d9488", `Text (${stats.slotsByKind.text})`],
      ["#f59e0b", `Doors (${stats.doorCount})`],
      ["#b07d52", `Benches (${stats.propCount})`],
    ];
    let lx = 20;
    for (const [col, label] of legendItems) {
      lines.push(`<rect x="${lx}" y="${fy + 11}" width="10" height="10" rx="2" fill="${col}"/>`);
      lines.push(`<text x="${lx + 15}" y="${fy + 20}" font-size="11" fill="#3a2c35">${escXml(label)}</text>`);
      lx += 110;
    }

    // Scale bar (5m or 10m)
    const barMeters = worldW > 55 ? 10 : 5;
    const barPx = barMeters * scale;
    const bx = width - 24 - barPx;
    const by = fy + 20;
    lines.push(`<line x1="${fmt(bx)}" y1="${by}" x2="${fmt(bx + barPx)}" y2="${by}" stroke="#2f242c" stroke-width="2.5"/>`);
    lines.push(`<line x1="${fmt(bx)}" y1="${by - 4}" x2="${fmt(bx)}" y2="${by + 4}" stroke="#2f242c" stroke-width="1.5"/>`);
    lines.push(`<line x1="${fmt(bx + barPx)}" y1="${by - 4}" x2="${fmt(bx + barPx)}" y2="${by + 4}" stroke="#2f242c" stroke-width="1.5"/>`);
    lines.push(`<text x="${fmt(bx + barPx / 2)}" y="${by - 6}" text-anchor="middle" font-size="10" fill="#2f242c">${barMeters} m</text>`);

    const summary = `Rooms: ${stats.roomCount} | Slots: ${stats.slotCount}${stats.salonEnabled ? " (salon 2-row)" : ""} | Area: ${stats.floorAreaM2} m² | Walls: ${stats.totalWallLengthM} m | Colliders: ${stats.colliderCount} | Max hops: ${stats.maxHopsFromLobby} | True walk path: ${stats.trueWalkPathM} m`;
    lines.push(`<text x="20" y="${fy + 39}" font-size="11.5" font-weight="500" fill="#52434c">${escXml(summary)}</text>`);
  }

  lines.push(`</svg>`);
  return lines.join("\n");
}
