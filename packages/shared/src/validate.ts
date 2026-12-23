import { MuseumSchema, type Museum } from "./museum.js";
import { ThemePackSchema, type ThemePack } from "./theme.js";

export type ValidationResult =
  | { ok: true; museum: Museum; theme: ThemePack }
  | { ok: false; errors: string[] };

function collectUniqueIds<T extends { id: string }>(
  items: readonly T[],
  label: string,
  errors: string[],
): Set<string> {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) {
      errors.push(`duplicate ${label} id: ${item.id}`);
    }
    seen.add(item.id);
  }
  return seen;
}

function hexToRelativeLuminance(hex: string): number {
  const clean = hex.replace(/^#/, "").slice(0, 6);
  const r8 = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g8 = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b8 = Number.parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r8) + 0.7152 * lin(g8) + 0.0722 * lin(b8);
}

export function computeHexContrastRatio(hexA: string, hexB: string): number {
  const lA = hexToRelativeLuminance(hexA);
  const lB = hexToRelativeLuminance(hexB);
  const lighter = Math.max(lA, lB);
  const darker = Math.min(lA, lB);
  return (lighter + 0.05) / (darker + 0.05);
}

const EXTERNAL_URL_RE = /^(https?:)?\/\/|^(data|javascript|file):/i;

export function hasUnsafeAssetPath(assetPath: string): boolean {
  if (!assetPath || typeof assetPath !== "string") return true;
  if (assetPath.startsWith("procedural://")) {
    return !/^procedural:\/\/[A-Za-z0-9_/-]{1,96}$/.test(assetPath);
  }
  if (EXTERNAL_URL_RE.test(assetPath.trim())) return true;
  if (assetPath.includes("..") || assetPath.startsWith("/") || assetPath.startsWith("\\") || /^[A-Za-z]:/.test(assetPath)) {
    return true;
  }
  return false;
}

export function validateThemePack(rawTheme: unknown): {
  ok: true;
  theme: ThemePack;
} | {
  ok: false;
  errors: string[];
} {
  const parsed = ThemePackSchema.safeParse(rawTheme);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map(
        (i) => `theme /${i.path.join("/")} ${i.message}`,
      ),
    };
  }
  const theme = parsed.data;
  const errors: string[] = [];

  const assetIds = collectUniqueIds(theme.assets, "theme.asset", errors);
  collectUniqueIds(theme.frames, "theme.frame", errors);
  collectUniqueIds(theme.props ?? [], "theme.prop", errors);

  if (theme.previewAssetId && !assetIds.has(theme.previewAssetId)) {
    errors.push(`theme.previewAssetId -> missing asset ${theme.previewAssetId}`);
  }
  if (theme.lighting.lightmapAssetId && !assetIds.has(theme.lighting.lightmapAssetId)) {
    errors.push(`theme.lighting.lightmapAssetId -> missing asset ${theme.lighting.lightmapAssetId}`);
  }
  if (theme.skybox.assetId && !assetIds.has(theme.skybox.assetId)) {
    errors.push(`theme.skybox.assetId -> missing asset ${theme.skybox.assetId}`);
  }
  for (const [k, v] of Object.entries(theme.kit)) {
    if (v && !assetIds.has(v)) {
      errors.push(`theme.kit.${k} -> missing asset ${v}`);
    }
  }
  for (const frame of theme.frames) {
    if (!assetIds.has(frame.assetId)) {
      errors.push(`frame ${frame.id} -> missing asset ${frame.assetId}`);
    }
  }
  for (const prop of theme.props ?? []) {
    if (!assetIds.has(prop.assetId)) {
      errors.push(`prop ${prop.id} -> missing asset ${prop.assetId}`);
    }
  }
  for (const m of theme.audio?.music ?? []) {
    if (!assetIds.has(m)) {
      errors.push(`audio.music -> missing asset ${m}`);
    }
  }
  if (theme.audio?.ambient && !assetIds.has(theme.audio.ambient)) {
    errors.push(`audio.ambient -> missing asset ${theme.audio.ambient}`);
  }
  if (theme.audio?.footsteps && !assetIds.has(theme.audio.footsteps)) {
    errors.push(`audio.footsteps -> missing asset ${theme.audio.footsteps}`);
  }
  for (const asset of theme.assets) {
    if (hasUnsafeAssetPath(asset.path)) {
      errors.push(`assets.${asset.id}.path -> unsafe or external path "${asset.path}"`);
    }
  }
  if (theme.preview && hasUnsafeAssetPath(theme.preview)) {
    errors.push(`preview -> unsafe or external path "${theme.preview}"`);
  }
  if (theme.audio?.recipe?.sequence) {
    const seq = theme.audio.recipe.sequence;
    if (seq.maxIntervalSec < seq.minIntervalSec) {
      errors.push(`audio.recipe.sequence.maxIntervalSec must be >= minIntervalSec`);
    }
  }
  if (theme.audio?.recipe?.events) {
    const ev = theme.audio.recipe.events;
    if (ev.maxIntervalSec < ev.minIntervalSec) {
      errors.push(`audio.recipe.events.maxIntervalSec must be >= minIntervalSec`);
    }
  }
  const defaultFrame = theme.frames.find((f) => f.default === true);
  if (defaultFrame?.color) {
    const ratio = computeHexContrastRatio(defaultFrame.color, theme.palette.wall);
    if (ratio < 1.6) {
      errors.push(
        `frames.${defaultFrame.id}.color -> contrast vs palette.wall is ${ratio.toFixed(2)}:1 (min 1.6:1)`,
      );
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, theme };
}

export function validateMuseumWithTheme(
  rawMuseum: unknown,
  rawTheme: unknown,
): ValidationResult {
  const errors: string[] = [];

  const themeRes = validateThemePack(rawTheme);
  if (!themeRes.ok) {
    errors.push(...themeRes.errors);
  }

  const museumParsed = MuseumSchema.safeParse(rawMuseum);
  if (!museumParsed.success) {
    errors.push(
      ...museumParsed.error.issues.map(
        (i) => `museum /${i.path.join("/")} ${i.message}`,
      ),
    );
  }

  if (!themeRes.ok || !museumParsed.success) {
    return { ok: false, errors };
  }

  const museum = museumParsed.data;
  const theme = themeRes.theme;
  const L = museum.layout;

  // Duplicate ID checks
  const roomIds = collectUniqueIds(L.rooms, "room", errors);
  const wallIds = collectUniqueIds(L.walls, "wall", errors);
  collectUniqueIds(L.slots, "slot", errors);
  collectUniqueIds(L.doors, "door", errors);
  collectUniqueIds(L.connectors ?? [], "connector", errors);
  collectUniqueIds(L.colliders, "collider", errors);
  collectUniqueIds(L.props ?? [], "placedProp", errors);
  collectUniqueIds(L.spawnPoints, "spawnPoint", errors);
  collectUniqueIds(museum.artworks, "artwork", errors);
  collectUniqueIds(museum.wallTexts, "wallText", errors);
  collectUniqueIds(museum.guestbookEntries ?? [], "guestbookEntry", errors);
  collectUniqueIds(museum.audioNotes ?? [], "audioNote", errors);

  // Theme match + lookups
  if (museum.theme.themeId !== theme.themeId) {
    errors.push(`museum theme ${museum.theme.themeId} != loaded theme ${theme.themeId}`);
  }
  const assetIds = new Set(theme.assets.map((a) => a.id));
  const frameIds = new Set(theme.frames.map((f) => f.id));
  const propIds = new Set((theme.props ?? []).map((p) => p.id));

  // Layout cross-references
  for (const w of L.walls) {
    for (const r of w.roomIds) {
      if (!roomIds.has(r)) errors.push(`wall ${w.id} -> unknown room ${r}`);
    }
  }
  for (const d of L.doors) {
    for (const r of d.roomIds) {
      if (!roomIds.has(r)) errors.push(`door ${d.id} -> unknown room ${r}`);
    }
  }
  for (const c of L.connectors ?? []) {
    if (!roomIds.has(c.fromRoomId)) {
      errors.push(`connector ${c.id} -> unknown fromRoomId ${c.fromRoomId}`);
    }
    if (!roomIds.has(c.toRoomId)) {
      errors.push(`connector ${c.id} -> unknown toRoomId ${c.toRoomId}`);
    }
  }
  for (const p of L.props ?? []) {
    if (!propIds.has(p.propId)) {
      errors.push(`placedProp ${p.id} -> unknown theme prop ${p.propId}`);
    }
  }
  for (const s of L.slots) {
    if (!roomIds.has(s.roomId)) errors.push(`slot ${s.id} -> unknown room ${s.roomId}`);
    if (s.wallId && !wallIds.has(s.wallId)) {
      errors.push(`slot ${s.id} -> unknown wall ${s.wallId}`);
    }
  }

  const slotById = new Map(L.slots.map((s) => [s.id, s]));
  const artworkById = new Map(museum.artworks.map((a) => [a.id, a]));
  const audioNoteById = new Map((museum.audioNotes ?? []).map((n) => [n.id, n]));

  // Content cross-references
  const usedSlots = new Set<string>();
  const claimSlot = (slotId: string, label: string) => {
    if (!slotById.has(slotId)) {
      errors.push(`${label} -> unknown slot ${slotId}`);
      return;
    }
    if (usedSlots.has(slotId)) {
      errors.push(`${label} -> slot ${slotId} already used`);
    }
    usedSlots.add(slotId);
  };

  for (const a of museum.artworks) {
    claimSlot(a.slotId, `artwork ${a.id}`);
    const slot = slotById.get(a.slotId);
    if (slot && slot.kind !== "any" && slot.kind !== a.media.kind) {
      errors.push(`artwork ${a.id} (${a.media.kind}) in ${slot.kind} slot ${slot.id}`);
    }
    if (a.frameStyleId && !frameIds.has(a.frameStyleId)) {
      errors.push(`artwork ${a.id} -> frame ${a.frameStyleId} not in theme`);
    }
    if (a.audioNoteId) {
      const note = audioNoteById.get(a.audioNoteId);
      if (!note) {
        errors.push(`artwork ${a.id} -> unknown audio note ${a.audioNoteId}`);
      } else if (note.artworkId !== a.id) {
        errors.push(`artwork ${a.id} -> audioNote ${note.id} points to ${note.artworkId}`);
      }
    }
  }

  for (const t of museum.wallTexts) {
    claimSlot(t.slotId, `wallText ${t.id}`);
    const slot = slotById.get(t.slotId);
    if (slot && slot.kind !== "any" && slot.kind !== "text") {
      errors.push(`wallText ${t.id} in ${slot.kind} slot ${slot.id}`);
    }
  }

  for (const n of museum.audioNotes ?? []) {
    const art = artworkById.get(n.artworkId);
    if (!art) {
      errors.push(`audioNote ${n.id} -> unknown artwork ${n.artworkId}`);
    } else if (art.audioNoteId !== n.id) {
      errors.push(
        `audioNote ${n.id} -> artwork ${art.id} does not link back (audioNoteId=${art.audioNoteId ?? "none"})`,
      );
    }
  }

  for (const g of museum.guestbookEntries ?? []) {
    if (slotById.get(g.slotId)?.special !== "guestbook") {
      errors.push(`guestbook entry ${g.id} not on a guestbook slot`);
    }
  }

  // Settings audio references
  if (museum.settings?.music?.trackId) {
    const tid = museum.settings.music.trackId;
    if (!(theme.audio?.music ?? []).includes(tid) || !assetIds.has(tid)) {
      errors.push(`settings.music.trackId ${tid} not in theme.audio.music / theme.assets`);
    }
  }
  if (museum.settings?.ambientId) {
    const aid = museum.settings.ambientId;
    if (theme.audio?.ambient !== aid || !assetIds.has(aid)) {
      errors.push(`settings.ambientId ${aid} not matching theme.audio.ambient / theme.assets`);
    }
  }

  // Generator contract
  const photos = museum.artworks.filter((a) => a.media.kind === "image").length;
  const videos = museum.artworks.filter((a) => a.media.kind === "video").length;
  const inp = L.generation.inputs;
  if (photos > inp.photoCount) {
    errors.push(`artworks has ${photos} photos but generation.inputs.photoCount=${inp.photoCount}`);
  }
  if (videos > inp.videoCount) {
    errors.push(`artworks has ${videos} videos but generation.inputs.videoCount=${inp.videoCount}`);
  }
  if (museum.wallTexts.length > inp.textWallCount) {
    errors.push(
      `wallTexts has ${museum.wallTexts.length} items but generation.inputs.textWallCount=${inp.textWallCount}`,
    );
  }
  const needed = inp.photoCount + inp.videoCount + inp.textWallCount;
  if (L.slots.length < needed) {
    errors.push(`only ${L.slots.length} slots for ${needed} items`);
  }
  if (
    !L.spawnPoints.some((s) => s.role === "host") ||
    !L.spawnPoints.some((s) => s.role === "guest")
  ) {
    errors.push("need a host and a guest spawn point");
  }
  if (!L.rooms.some((r) => r.kind === "lobby")) {
    errors.push("layout needs a lobby");
  }
  if (inp.videosEnabled && inp.videoCount > 0 && !L.rooms.some((r) => r.kind === "cinema")) {
    errors.push("videos enabled but no cinema room");
  }
  if (!museum.meta.title[museum.meta.language]) {
    errors.push("meta.title missing in meta.language");
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, museum, theme };
}
