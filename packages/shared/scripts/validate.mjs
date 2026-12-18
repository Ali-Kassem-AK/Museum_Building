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
  dupes(L.doors, "door"); dupes(L.colliders, "collider"); dupes(museum.artworks, "artwork"); dupes(museum.wallTexts, "wallText");

  // theme match + frame/asset references
  if (museum.theme.themeId !== theme.themeId) errors.push(`museum theme ${museum.theme.themeId} != loaded theme ${theme.themeId}`);
  const assetIds = new Set(theme.assets.map((a) => a.id));
  const frameIds = new Set(theme.frames.map((f) => f.id));
  for (const [k, v] of Object.entries(theme.kit)) if (!assetIds.has(v)) errors.push(`theme.kit.${k} -> missing asset ${v}`);
  for (const f of theme.frames) if (!assetIds.has(f.assetId)) errors.push(`frame ${f.id} -> missing asset ${f.assetId}`);
  for (const p of theme.props ?? []) if (!assetIds.has(p.assetId)) errors.push(`prop ${p.id} -> missing asset ${p.assetId}`);
  for (const m of theme.audio?.music ?? []) if (!assetIds.has(m)) errors.push(`audio.music -> missing asset ${m}`);

  // layout references
  for (const w of L.walls) for (const r of w.roomIds) if (!roomIds.has(r)) errors.push(`wall ${w.id} -> unknown room ${r}`);
  for (const d of L.doors) for (const r of d.roomIds) if (!roomIds.has(r)) errors.push(`door ${d.id} -> unknown room ${r}`);
  for (const s of L.slots) {
    if (!roomIds.has(s.roomId)) errors.push(`slot ${s.id} -> unknown room ${s.roomId}`);
    if (s.wallId && !wallIds.has(s.wallId)) errors.push(`slot ${s.id} -> unknown wall ${s.wallId}`);
  }
  const slotById = Object.fromEntries(L.slots.map((s) => [s.id, s]));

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
    if (a.audioNoteId && !(museum.audioNotes ?? []).some((n) => n.id === a.audioNoteId)) errors.push(`artwork ${a.id} -> unknown audio note`);
  }
  for (const t of museum.wallTexts) {
    claim(t.slotId, `wallText ${t.id}`);
    const s = slotById[t.slotId];
    if (s && s.kind !== "any" && s.kind !== "text") errors.push(`wallText ${t.id} in ${s.kind} slot ${s.id}`);
  }
  for (const n of museum.audioNotes ?? []) if (!museum.artworks.some((a) => a.id === n.artworkId)) errors.push(`audioNote ${n.id} -> unknown artwork`);
  for (const g of museum.guestbookEntries ?? []) {
    if (slotById[g.slotId]?.special !== "guestbook") errors.push(`guestbook entry ${g.id} not on a guestbook slot`);
  }

  // generator contract
  const photos = museum.artworks.filter((a) => a.media.kind === "image").length;
  const videos = museum.artworks.filter((a) => a.media.kind === "video").length;
  const inp = L.generation.inputs;
  if (photos > inp.photoCount) errors.push(`artworks has ${photos} photos but generation.inputs.photoCount=${inp.photoCount}`);
  if (videos > inp.videoCount) errors.push(`artworks has ${videos} videos but generation.inputs.videoCount=${inp.videoCount}`);
  const needed = inp.photoCount + inp.videoCount + inp.textWallCount;
  if (L.slots.length < needed) errors.push(`only ${L.slots.length} slots for ${needed} items`);
  if (!L.spawnPoints.some((s) => s.role === "host") || !L.spawnPoints.some((s) => s.role === "guest")) errors.push("need a host and a guest spawn point");
  if (!L.rooms.some((r) => r.kind === "lobby")) errors.push("layout needs a lobby");
  if (inp.videosEnabled && inp.videoCount > 0 && !L.rooms.some((r) => r.kind === "cinema")) errors.push("videos enabled but no cinema room");
  if (!museum.meta.title[museum.meta.language]) errors.push("meta.title missing in meta.language");
}

if (errors.length) {
  console.error(`FAIL (${errors.length})`);
  for (const e of errors) console.error(" - " + e);
  process.exit(1);
}
console.log("OK  museum + theme are valid (schema + cross-reference checks)");
