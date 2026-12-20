# Phase 7 — Words on the Walls Architecture & Reference Guide

## 1. Overview
Phase 7 brings emotional, personalized wall typography and a real persistent live-synchronized Guestbook Wall into **Our Museum**, integrated directly across the **Creator Wizard (`#create`)**, **3D Preview & Walk Scene (`#walk`)**, **Guest Flow (`#visit/<token>`)**, **Cloudflare D1 API (`apps/api-edge` / `apps/api`)**, and **Cloudflare Durable Objects Realtime (`apps/realtime-edge`)**.

Everything remains strictly **$0/month with zero credit card** on the existing Hugging Face Static Space + Cloudflare Workers Free + D1 + Private KV + Durable Objects + LiveKit Free Build stack.

---

## 2. 3D Wall-Text Rendering Architecture
- **Core engine:** `apps/web/src/wallText/`
  - `fontLoader.ts` — Lazy on-demand Google Fonts CSS2 loader (`document.fonts.load()` + 3.5 s timeout fallback; deduplicated per font; zero initial startup bloat).
  - `wallTextCanvas.ts` — High-DPI Canvas2D texture engine (`computeWallCanvasSize`, `wrapTextToWidth`, `fitWrappedText`, `renderWallTextToCanvas`, `renderGuestbookWallToCanvas`, and bounded LRU `WallTextTextureCache` capped at 64 entries with ref-counted GPU `.dispose()`).
  - `WallTextMesh.tsx` — Mounts each `MuseumWallText` onto its exact `MuseumSlot` (`position`, `rotationY`, +14 mm inward normal standoff -> zero wall clipping, zero z-fighting, always facing into the room), with lightweight style-specific 3D physical accents (`<= 6` meshes per plaque, zero per-letter lights) and zero per-frame React state updates (`useFrame` refs only; obeys `prefers-reduced-motion`).
  - `GuestbookWall3D.tsx` — Renders the Guestbook Wall header + up to 6 styled Host/Guest note cards per page onto a single crisp CanvasTexture (1 draw call) with a gentle pulse when a live entry arrives.
  - `WallTextLayer.tsx` — Scene-level layer wired into `WalkDemo.tsx` and `WallTextPreview3D.tsx`; also marks occupied wall-text & guestbook slot IDs in `GeneratedLayoutGeometry` so placeholder panels never double-render behind wall texts.
  - `GuestbookModal.tsx` — Accessible EN/AR companion dialog showing all persisted entries (paginated up to 1,000), write form (when allowed), owner moderation Delete button, and live `allowGuestbook` toggle.

---

## 3. Arabic Shaping & Bidirectional (RTL/LTR) Strategy
Instead of SDF glyph engines that frequently break Arabic contextual joining, ligatures, or color emoji on mobile WebGL, Our Museum uses **native browser Canvas2D shaping** backed by OS HarfBuzz / CoreText / DirectWrite engines:
- `detectTextDirection(text)` implements the Unicode UAX #9 first-strong directional rule across Arabic (`U+0590–U+06FF`, Supplement, Extended-A, Presentation Forms) and Latin/Greek/Cyrillic ranges.
- `resolveWallTextContent(localized, locale, directionPref)` preserves bilingual `en` and `ar` text independently (never translating or overwriting user text) and falls back cleanly to whichever translation exists so walls never render empty.
- Before measuring or drawing text, `ctx.direction = "rtl" | "ltr"` is configured explicitly, guaranteeing genuine connected Arabic letters, `لا`/`لأ` lam-alef ligatures, dots, tashkeel diacritics, mixed Arabic+English sentences, and full color emoji.
- Verified visually via real Chromium WebGL screenshots (`docs/wall-text-previews/phase-7/arabic-shaping-rtl.png`, `guestbook-wall-3d.png`, `mobile-editor-ar-rtl.png`) using `أهلاً وسهلاً بكم في متحفنا ❤️`, `كل ذكرى هنا لها حكاية جميلة`, and `I love you forever ❤️`.

---

## 4. Font System (`WALL_TEXT_FONTS`)
Defined as data in `packages/shared/src/wallText.ts` (all **SIL Open Font License 1.1**, attributed in `docs/CREDITS.md`):
| Font ID | Family | Scripts | Category |
|---|---|---|---|
| `playfair` | Playfair Display | EN | Elegant serif |
| `caveat` | Caveat | EN | Handwritten |
| `nunito` | Nunito | EN | Warm rounded |
| `jakarta` | Plus Jakarta Sans | EN | Modern geometric |
| `cairo` | Cairo | AR, EN | Arabic clean readable |
| `amiri` | Amiri | AR, EN | Arabic classical Naskh |
| `aref-ruqaa` | Aref Ruqaa | AR, EN | Arabic Ruqaa calligraphy |
| `marhey` | Marhey | AR, EN | Arabic expressive handwritten |

**Deterministic cross-device consistency:** The chosen `fontId` is persisted inside `MuseumWallText.fontId`. When the guest opens the museum on another device, `ensureWallTextFontLoaded(fontId)` downloads the exact web font on demand and refreshes the Canvas texture once loaded (with Arabic-safe + emoji system fallbacks if offline).

### How to Add a New Font
1. Add its ID to `WALL_TEXT_FONT_IDS` and its metadata object (`familyName`, `fallbackStack`, `googleFontsSpec`, `license`) to `WALL_TEXT_FONTS` in `packages/shared/src/wallText.ts`.
2. Record its license/attribution in `docs/CREDITS.md`.
3. Rebuild `@our-museum/shared`; the Creator font picker and 3D renderer pick it up automatically.

---

## 5. All 11 Data-Driven Visual Styles (`WALL_TEXT_STYLES`)
Every style has its own distinct surface, typography shading, border artwork, and optional lightweight 3D physical accents (`packages/shared/src/wallText.ts` + `apps/web/src/wallText/`):
1. **`golden-engraved`** — Deep espresso velvet plaque, double gold fillet border + corner filigree diamonds, metallic gold-foil gradient + embossed shadow/highlight.
2. **`neon`** — Deep midnight acrylic backing, glowing rounded neon tube border, triple-pass luminous neon aura + white-hot core (emissiveMap, zero per-letter lights).
3. **`chalkboard`** — Matte dark cafe slate, organic chalk haze, wooden frame + 3D chalk tray ledge, dashed chalk border + corner stars.
4. **`handwritten-ink`** — Warm deckled cream stationery, faint ruled lines, crimson wax heart seal, fountain-pen ink lettering.
5. **`calligraphy`** — Ivory archival mat, gilded cartouche border, symmetrical arabesque top/bottom flourishes, burgundy calligraphy ink.
6. **`animated-brush`** — Gallery rice-paper with rose watercolor wash + ink splatters + smooth directional brush-reveal curtain (`writeOn`, obeys `prefers-reduced-motion`).
7. **`flower-wreath`** — Soft blush oval botanical vine wreath with painted blossoms & sage leaves + 3D corner flower accents.
8. **`string-lights`** — Twilight plum backdrop with draped catenary wire, glowing fairy-light halos, and 5 gently twinkling 3D emissive bulbs.
9. **`balloons`** — Festive celebration card with glossy painted balloon clusters + 3D buoyant flanking balloons.
10. **`carved-stone`** — Textured travertine limestone slab with beveled recess and chiseled relief inner shadow + sunlit edge highlight.
11. **`confetti`** — Joyful celebration banner framed by colorful perimeter confetti shapes + subtle animated 3D confetti accents.

### How to Add a New Style
1. Add its ID to `WALL_TEXT_STYLE_IDS` and its `WallTextStyleSpec` entry to `WALL_TEXT_STYLES` in `packages/shared/src/wallText.ts`.
2. Add its `decoration` case in `drawStyleBackdropAndDecor` (and optionally `drawStyledLines` / `WallTextMesh.tsx`).

---

## 6. All 9 Occasion Templates (`OCCASION_TEMPLATES`)
Data-driven presets with visual EN + AR previews (`birthday`, `valentine`, `christmas`, `newyear`, `anniversary`, `missYou`, `eid`, `graduation`, `custom`). Selecting a template populates editable starter messages, styles, fonts, colors, and animations for Lobby Welcome, Final Message, and Guestbook Title — **never locking or forcing text onto the wall**.

### How to Add a New Occasion Template
1. Add its ID to `OCCASION_TEMPLATE_IDS` and its `OccasionTemplateSpec` entry to `OCCASION_TEMPLATES` in `packages/shared/src/wallText.ts`.
2. Ensure its `museumOccasion` matches the `OccasionSchema` enum in `packages/shared/src/primitives.ts`.

---

## 7. Special Wall Locations & Placement System
`packages/layout/src/geometry.ts` deterministically guarantees three disjoint, non-overlapping special text slots across all museum tiers (`0..500` photos):
1. **Lobby Welcome Wall (`slot_welcome`, `special: "welcome"`, role `welcome`)** — Prime focal wall in the Lobby, visible on entry.
2. **Final Message Wall (`slot_message`, `special: "message"`, role `loveLetter`)** — Placed in the final rest nook / final gallery (never the lobby in multi-room museums) and emitted last in walking-tour order.
3. **Guestbook Wall (`slot_guestbook`, `special: "guestbook"`, role `guestbookTitle`)** — Dedicated interactive wall displaying live persistent `guestbookEntries`.

In the Creator Wizard's **Step 6: Words on the Walls (`StepWalls.tsx` + `WallTextPreview3D.tsx`)**, creators tap/click actual museum text slots in 3D or pick wall chips, edit EN and AR tabs independently, preview live in 3D, undo/redo via `CreatorDraftController`, and autosave in IndexedDB. Artwork/video slots are strictly excluded so wall texts never overlap paintings or cinema screens.

---

## 8. Persistent Guestbook Backend, API & Security
Reuses the Phase 5 `Museum` document (`guestbookEntries`, max 1,000 entries, max 500 chars/entry, `settings.allowGuestbook`) in Cloudflare D1 (`our-museum-db`) — **zero destructive migrations required**.

### Endpoints (Parity across `apps/api-edge` Cloudflare Worker & `apps/api` Fastify)
| Endpoint | Auth | Purpose |
|---|---|---|
| `POST /api/share/guestbook` | Share token + optional passcode (POST body only, never URL) | Narrowly scoped guest write (`authorRole: "guest"` derived strictly server-side). Enforces `settings.allowGuestbook === true`, expiry, revocation, passcode unlock, valid `special === "guestbook"` slot, 1..500 chars trimmed, control-char stripping, 15 s duplicate guard, rate limit (10 / 5 min), and 1,000-entry cap (`409 GUESTBOOK_FULL`). |
| `POST /api/share/guestbook/list` | Share token + optional passcode | Guest read of latest confirmed `guestbookEntries` + `allowGuestbook` (used on reconnect/refresh). |
| `GET /api/museums/:museumId/guestbook` | `Authorization: Bearer <ownerToken>` | Owner read of latest confirmed entries + `allowGuestbook`. |
| `POST /api/museums/:museumId/guestbook` | `Authorization: Bearer <ownerToken>` | Owner write (`authorRole: "host"`). |
| `DELETE /api/museums/:museumId/guestbook/:entryId` | `Authorization: Bearer <ownerToken>` | Owner moderation deletion (guests rejected with `401`). |
| `PUT /api/museums/:museumId/settings` | `Authorization: Bearer <ownerToken>` | Live owner toggle for `settings.allowGuestbook`. |

### Concurrency & Consistency
- `MuseumRepository.updateMuseumIfRevisionMatches(expectedRevision, nextRecord)` executes atomic SQLite `UPDATE museums SET document_json = ?, revision = ?, updated_at = ? WHERE id = ? AND revision = ? AND deleting_at IS NULL` with bounded CAS retry (up to 6 attempts).
- Concurrent guestbook writes never overwrite one another or concurrent owner museum edits.
- Creator republishes (`PUT /api/museums/:id`) automatically preserve persisted server `guestbookEntries`.
- All text renders strictly via React text nodes & Canvas2D `fillText` — zero `dangerouslySetInnerHTML`, zero script execution.

---

## 9. Live Realtime Synchronization
Flow:
1. Client submits to authenticated Guestbook API (`POST /api/share/guestbook` or `POST/DELETE /api/museums/:id/guestbook`).
2. API validates auth/permissions/input/rate-limits and commits atomically to D1.
3. **Only after D1 commit succeeds**, `our-museum-api` sends an HMAC-SHA256 signed (`X-Internal-Auth`) internal Service Binding request (`REALTIME_SERVICE`) to `our-museum-realtime`:
   - `POST /internal/rooms/:museumId/guestbook-added`
   - `POST /internal/rooms/:museumId/guestbook-deleted`
4. `MuseumRoom` Durable Object (`museum:<museumId>`) broadcasts `guestbook_added` or `guestbook_deleted` strictly to authenticated sockets in that exact museum room.
5. Both Host and Guest update their 3D Guestbook Wall and modal immediately without refreshing (deduplicated by `entry.id`), and automatically re-sync from D1 via `refreshEntries()` after any WebSocket reconnect or Durable Object hibernation.

---

## 10. Performance, Testing & Deployment
- **Measured live production scene (12-photo museum with 3D wall texts + guestbook + 2 live avatars):** `13` draw calls (budget `< 150`), `1,298` triangles, `10.1 MB` JS heap; code-split lazy chunks (`WallTextLayer` `9.05 kB` gzip, `GuestbookModal` `2.62 kB` gzip, `WallTextPreview3D` `1.21 kB` gzip).
- **Automated test commands:**
  - `pnpm run validate && pnpm run lint && pnpm run typecheck && pnpm run test && pnpm run build`
  - `pytest apps/ai` and `pytest apps/media`
  - Live 23-step dual-context E2E + screenshots:
    `python tests/e2e/phase7_wall_texts_e2e.py --url https://aliiis-museum-web.static.hf.space --api https://our-museum-api.our-museum-realtime-edge.workers.dev --screenshots docs/wall-text-previews/phase-7`
- **Deployment (strict `$0/mo`, zero card):**
  1. `cd apps/realtime-edge && npx wrangler deploy`
  2. `cd apps/api-edge && npx wrangler deploy`
  3. Build `apps/web` with `VITE_API_URL` & `VITE_REALTIME_URL`, stage via `node scripts/stage-static-web.mjs .stage-static-web`, and upload via `hf upload AliiiS/museum-web .stage-static-web . --repo-type space`.
- **Known Limitations:**
  - Physical Android Chrome and iOS Safari real-device verification of all 11 styles has not yet been performed on physical handsets (marked `NOT TESTED` in `TASKS.md`).
  - Web fonts load on demand from Google Fonts when online and gracefully fall back to deterministic OS Arabic/Latin stacks when completely offline.
