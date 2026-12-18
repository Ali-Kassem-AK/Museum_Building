// Validates example files against the JSON Schemas AND runs the cross-reference
// ("semantic") checks that JSON Schema cannot express. Mirror these rules in zod.
// Usage: node scripts/validate.mjs [museum.json] [theme.json]
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const load = (p) => JSON.parse(readFileSync(p, "utf8"));
const museumPath = process.argv[2] ?? join(root, "examples/museum.example.json");
const themePath = process.argv[3] ?? join(root, "examples/theme.cherry-blossom-garden.json");

const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
addFormats(ajv);
const validateMuseum = ajv.compile(load(join(root, "schemas/museum.schema.json")));
const validateTheme = ajv.compile(load(join(root, "schemas/theme.schema.json")));

const museum = load(museumPath);
const theme = load(themePath);
const errors = [];

if (!validateTheme(theme)) errors.push(...validateTheme.errors.map((e) => `theme ${e.instancePath} ${e.message}`));
if (!validateMuseum(museum)) errors.push(...validateMuseum.errors.map((e) => `museum ${e.instancePath} ${e.message}`));

const dupes = (arr, label) => {
  const seen = new Set();
  for (const x of arr) { if (seen.has(x.id)) errors.push(`duplicate ${label} id: ${x.id}`); seen.add(x.id); }
  return seen;
};

if (errors.length === 0) {
  const L = museum.layout;
  const roomIds = dupes(L.rooms, "room");
  const wallIds = dupes(L.walls, "wall");
  const slotIds = dupes(L.slots, "slot");
  dupes(L.doors, "door");
  dupes(L.connectors ?? [], "connector");
  dupes(L.colliders, "collider");
  dupes(L.props ?? [], "placedProp");
  dupes(L.spawnPoints, "spawnPoint");
  const artworkIds = dupes(museum.artworks, "artwork");
  dupes(museum.wallTexts, "wallText");
  dupes(museum.guestbookEntries ?? [], "guestbookEntry");
  const audioNoteIds = dupes(museum.audioNotes ?? [], "audioNote");

  // theme duplicate ids & asset/semantic checks
  const assetIds = dupes(theme.assets, "theme.asset");
  const frameIds = dupes(theme.frames, "theme.frame");
  const propIds = dupes(theme.props ?? [], "theme.prop");

  const defaultFrames = theme.frames.filter((f) => f.default === true);
  if (defaultFrames.length !== 1) errors.push(`theme.frames must have exactly 1 default frame (found ${defaultFrames.length})`);
  if (theme.lighting.fog && theme.lighting.fog.far <= theme.lighting.fog.near) {
    errors.push(`theme.lighting.fog.far (${theme.lighting.fog.far}) must be > near (${theme.lighting.fog.near})`);
  }

  // theme match + frame/asset references
  if (museum.theme.themeId !== theme.themeId) errors.push(`museum theme ${museum.theme.themeId} != loaded theme ${theme.themeId}`);
  if (theme.previewAssetId && !assetIds.has(theme.previewAssetId)) errors.push(`theme.previewAssetId -> missing asset ${theme.previewAssetId}`);
  if (theme.lighting.lightmapAssetId && !assetIds.has(theme.lighting.lightmapAssetId)) errors.push(`theme.lighting.lightmapAssetId -> missing asset ${theme.lighting.lightmapAssetId}`);
  if (theme.skybox.assetId && !assetIds.has(theme.skybox.assetId)) errors.push(`theme.skybox.assetId -> missing asset ${theme.skybox.assetId}`);
  for (const [k, v] of Object.entries(theme.kit)) if (!assetIds.has(v)) errors.push(`theme.kit.${k} -> missing asset ${v}`);
  for (const f of theme.frames) if (!assetIds.has(f.assetId)) errors.push(`frame ${f.id} -> missing asset ${f.assetId}`);
  for (const p of theme.props ?? []) if (!assetIds.has(p.assetId)) errors.push(`prop ${p.id} -> missing asset ${p.assetId}`);
  for (const m of theme.audio?.music ?? []) if (!assetIds.has(m)) errors.push(`audio.music -> missing asset ${m}`);
  if (theme.audio?.ambient && !assetIds.has(theme.audio.ambient)) errors.push(`audio.ambient -> missing asset ${theme.audio.ambient}`);
  if (theme.audio?.footsteps && !assetIds.has(theme.audio.footsteps)) errors.push(`audio.footsteps -> missing asset ${theme.audio.footsteps}`);

  // layout references
  for (const w of L.walls) for (const r of w.roomIds) if (!roomIds.has(r)) errors.push(`wall ${w.id} -> unknown room ${r}`);
  for (const d of L.doors) for (const r of d.roomIds) if (!roomIds.has(r)) errors.push(`door ${d.id} -> unknown room ${r}`);
  for (const c of L.connectors ?? []) {
    if (!roomIds.has(c.fromRoomId)) errors.push(`connector ${c.id} -> unknown fromRoomId ${c.fromRoomId}`);
    if (!roomIds.has(c.toRoomId)) errors.push(`connector ${c.id} -> unknown toRoomId ${c.toRoomId}`);
  }
  for (const p of L.props ?? []) {
    if (!propIds.has(p.propId)) errors.push(`placedProp ${p.id} -> unknown theme prop ${p.propId}`);
  }
  for (const s of L.slots) {
    if (!roomIds.has(s.roomId)) errors.push(`slot ${s.id} -> unknown room ${s.roomId}`);
    if (s.wallId && !wallIds.has(s.wallId)) errors.push(`slot ${s.id} -> unknown wall ${s.wallId}`);
  }
  const slotById = Object.fromEntries(L.slots.map((s) => [s.id, s]));
  const artworkById = Object.fromEntries(museum.artworks.map((a) => [a.id, a]));
  const audioNoteById = Object.fromEntries((museum.audioNotes ?? []).map((n) => [n.id, n]));

  // content references
  const usedSlots = new Set();
  const claim = (slotId, what) => {
    if (!slotById[slotId]) return errors.push(`${what} -> unknown slot ${slotId}`);
    if (usedSlots.has(slotId)) errors.push(`${what} -> slot ${slotId} already used`);
    usedSlots.add(slotId);
  };
  for (const a of museum.artworks) {
    claim(a.slotId, `artwork ${a.id}`);
    const s = slotById[a.slotId];
    if (s && s.kind !== "any" && s.kind !== a.media.kind) errors.push(`artwork ${a.id} (${a.media.kind}) in ${s.kind} slot ${s.id}`);
    if (a.frameStyleId && !frameIds.has(a.frameStyleId)) errors.push(`artwork ${a.id} -> frame ${a.frameStyleId} not in theme`);
    if (a.audioNoteId) {
      const note = audioNoteById[a.audioNoteId];
      if (!note) errors.push(`artwork ${a.id} -> unknown audio note ${a.audioNoteId}`);
      else if (note.artworkId !== a.id) errors.push(`artwork ${a.id} -> audioNote ${note.id} points to ${note.artworkId}`);
    }
  }
  for (const t of museum.wallTexts) {
    claim(t.slotId, `wallText ${t.id}`);
    const s = slotById[t.slotId];
    if (s && s.kind !== "any" && s.kind !== "text") errors.push(`wallText ${t.id} in ${s.kind} slot ${s.id}`);
  }
  for (const n of museum.audioNotes ?? []) {
    const art = artworkById[n.artworkId];
    if (!art) errors.push(`audioNote ${n.id} -> unknown artwork ${n.artworkId}`);
    else if (art.audioNoteId !== n.id) errors.push(`audioNote ${n.id} -> artwork ${art.id} does not link back (audioNoteId=${art.audioNoteId ?? "none"})`);
  }
  for (const g of museum.guestbookEntries ?? []) {
    if (slotById[g.slotId]?.special !== "guestbook") errors.push(`guestbook entry ${g.id} not on a guestbook slot`);
  }

  // settings audio references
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

  // generator contract
  const photos = museum.artworks.filter((a) => a.media.kind === "image").length;
  const videos = museum.artworks.filter((a) => a.media.kind === "video").length;
  const inp = L.generation.inputs;
  if (photos > inp.photoCount) errors.push(`artworks has ${photos} photos but generation.inputs.photoCount=${inp.photoCount}`);
  if (videos > inp.videoCount) errors.push(`artworks has ${videos} videos but generation.inputs.videoCount=${inp.videoCount}`);
  if (museum.wallTexts.length > inp.textWallCount) errors.push(`wallTexts has ${museum.wallTexts.length} items but generation.inputs.textWallCount=${inp.textWallCount}`);
  const needed = inp.photoCount + inp.videoCount + inp.textWallCount;
  if (L.slots.length < needed) errors.push(`only ${L.slots.length} slots for ${needed} items`);
  if (!L.spawnPoints.some((s) => s.role === "host") || !L.spawnPoints.some((s) => s.role === "guest")) errors.push("need a host and a guest spawn point");
  if (!L.rooms.some((r) => r.kind === "lobby")) errors.push("layout needs a lobby");
  if (inp.videosEnabled && inp.videoCount > 0 && !L.rooms.some((r) => r.kind === "cinema")) errors.push("videos enabled but no cinema room");
  if (!museum.meta.title[museum.meta.language]) errors.push("meta.title missing in meta.language");

  // keep references lint-clean
  void slotIds; void artworkIds; void audioNoteIds;
}

if (errors.length) {
  console.error(`FAIL (${errors.length})`);
  for (const e of errors) console.error(" - " + e);
  process.exit(1);
}
console.log("OK  museum + theme are valid (schema + cross-reference checks)");
