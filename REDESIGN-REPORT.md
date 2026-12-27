# Title Styles Redesign Report — "Our Museum"

**Branch:** `redesign/title-styles-11`  
**Baseline Tag:** `before-redesign` (`db7406e`)  
**Target Live Space:** `AliiiS/museum-web` (`https://aliiis-museum-web.static.hf.space/`)  

---

## 1. Codebase Audit (Pre-Edit Findings)

### Style Definitions
- **Registry & Schema:** `packages/shared/src/wallText.ts` defines `WALL_TEXT_STYLE_IDS` (11 IDs: `golden-engraved`, `neon`, `chalkboard`, `handwritten-ink`, `calligraphy`, `animated-brush`, `flower-wreath`, `string-lights`, `balloons`, `carved-stone`, `confetti`), `WallTextStyleIdSchema`, `WALL_TEXT_STYLES`, `WALL_TEXT_FONTS`, and `OCCASION_TEMPLATE_IDS` / `OCCASION_TEMPLATES`.
- **Saved Data Format:** `MuseumWallText` (`WallTextSchema` in `packages/shared/src/wallText.ts`) persists `{ id, slotId, role, text: { en?, ar? }, styleId, occasionTemplateId?, fontId?, color?, scale?, direction?, animation? }`. Stored locally inside `CreatorDraft.wallTexts` in IndexedDB (`apps/web/src/creator/creatorDraft.ts`, `storageAdapter.ts`) and published to Cloudflare Workers D1 via `buildMuseumDocumentFromDraft()` (`apps/web/src/lib/museumApiClient.ts`). Existing style IDs and schema fields are preserved verbatim for full backward compatibility.

### Thumbnail Renderer & Style Grid
- **Grid UI:** `apps/web/src/creator/components/StepWords.tsx` (re-exported by `StepWalls.tsx`), styled in `apps/web/src/creator/creator.css` (`.om-wall-style-grid`, `.om-wall-style-card`, `.om-wall-style-thumb`), using `@our-museum/ui` `RadioCards` (`packages/ui/src/components/RadioCards.tsx`).
- **Previous Thumbnail Renderer:** `apps/web/src/creator/hooks/useLazyWallStyleThumbnails.ts` called `renderWallTextToCanvas()` (`apps/web/src/wallText/wallTextCanvas.ts`), scaled to `240×150` WebP/PNG data URLs, and rendered static `<img>` tags inside the cards. It had no per-style SVG stage, no hover/focus intro playback, no quiet idle loops, no seeded procedural textures, no pointer interactivity, and used generic flat Canvas2D strokes/ellipses.

### Full-Size Renderer (3D Wall & Preview)
- **Large Preview in Step 6:** `apps/web/src/creator/components/WallTextPreview3D.tsx` renders an R3F `<Canvas>` containing `WallTextLayer` → `WallTextMesh` (`apps/web/src/wallText/WallTextMesh.tsx`), which consumes `sharedWallTextTextureCache.acquire()` backed by `renderWallTextToCanvas()` in `apps/web/src/wallText/wallTextCanvas.ts`.
- **In-Museum 3D Renderer:** `apps/web/src/wallText/WallTextLayer.tsx` + `WallTextMesh.tsx` (used in `WalkDemo.tsx` and `GuestVisitView.tsx`) renders the exact same `sharedWallTextTextureCache` texture onto each wall plaque mesh.
- **Note on 3D Mesh Primitives:** `WallTextMesh.tsx` previously appended simple Three.js sphere/dodecahedron/box accents on top of the plaque for `string-lights`, `balloons`, `flower-wreath`, and `confetti`; those primitive spheres/boxes are removed/replaced so the unified physical style renderer governs the look cleanly without cheap geometric spheres.

### Image / Video Export
- **Finding:** The codebase currently has **no dedicated wall-text image or video export button/flow** (only 3D multiplayer selfie capture in `apps/web/src/multiplayer/selfieCapture.ts`).
- **Action:** The unified renderer still provides `renderTitleStyleToCanvas()` / `exportTitleStyleToCanvas()` using the exact same per-style renderer used by the Style Grid thumbnails, the 3D wall plaques (`WallTextMesh` / `WallTextPreview3D`), and the Template Sheet previews.

### Fonts & Self-Hosting
- **App Chrome Fonts (self-hosted):** `packages/ui/src/fonts.css` self-hosts `Fraunces` (400–500 latin/latin-ext), `Inter` (400–600), `Amiri` (400 & 700 arabic), and `IBM Plex Sans Arabic` (400–600) under `apps/web/public/fonts/`.
- **Wall-Text Fonts:** `apps/web/src/wallText/fontLoader.ts` dynamically injects Google Fonts CSS2 `<link>` tags on demand and awaits `document.fonts.load()`. Notice self-hosted `Fraunces` only includes weights 400–500 (whereas String Lights calls for `Fraunces 600`), and self-hosted `Amiri` only covers the Arabic unicode-range (400 & 700). All 11 style fonts (both EN and AR, exact weights and italics from Section 2) are loaded via Google Fonts CSS2 on demand with `document.fonts.load()` before drawing, while reusing already-self-hosted `Amiri 700` when available.

### Deployment Configuration
- **Confirmed from `.github/workflows/deploy-spaces.yml` & `scripts/stage-static-web.mjs`:**
  - Builds workspace packages (`pnpm run build:packages`) and web (`pnpm --filter @our-museum/web build`).
  - Stages static HF Space directory (`node scripts/stage-static-web.mjs <outDir>`).
  - Uploads via `hf upload AliiiS/museum-web <outDir> . --repo-type space --delete="*"` (verified `hf auth whoami` → `user=AliiiS`).

---

## 2. Progress Checklist

- [x] Pre-edit git tag `before-redesign` & branch `redesign/title-styles-11`
- [x] Codebase audit & BEFORE screenshots captured
- [x] Shared 1600×1000 stage system (seeded PRNG `mulberry32`, 512×512 monochrome grain tile, font loader, optical text layout/wrapping/RTL, easing/spring, static bitmap caching, unified Canvas/3D bridge, Style Grid UI)
- [x] 2.1 Golden Engraved (`golden-engraved`) — EN & AR verified
- [x] 2.2 Neon Glow (`neon`) — EN & AR verified
- [x] 2.3 Chalkboard (`chalkboard`) — EN & AR verified (Pass 2: adjusted Arabic underline clearance below Mirza descenders)
- [x] 2.4 Handwritten Ink (`handwritten-ink`) — EN & AR verified (Pass 2-3: refined matte tape opacity & perpendicular angle across pressed-flower stem)
- [x] 2.5 Calligraphy (`calligraphy`) — EN & AR verified (Pass 2: aligned single SVG tile to exact 60px band centerline on all 4 rails)
- [x] 2.6 Animated Brush (`animated-brush`) — EN & AR verified (Pass 2: fixed non-finite `elapsedMs` guard & organic watercolor drying edge)
- [x] 2.7 Flower Wreath (`flower-wreath`) — EN & AR verified
- [x] 2.8 String Lights (`string-lights`) — EN & AR verified (Pass 2: leafy botanical dusk silhouettes + unclipped userSpaceOnUse bulb glows)
- [x] 2.9 Festive Balloons (`balloons`) — EN & AR verified (Pass 2: widened cluster clearance & z-order so balloons never cover text)
- [x] 2.10 Carved Stone (`carved-stone`) — EN & AR verified
- [x] 2.11 Confetti Party (`confetti`) — EN & AR verified (Pass 2: batched rear/front offscreen blur passes + scaled 1600×1000 stage confetti proportions & burst arcs)
- [x] 3D wall preview + Template previews wired to unified renderer
- [ ] Production build, unit tests, lint, typecheck, budgets, contrast, inline-styles PASS
- [ ] Headless browser tests (Desktop + 390px, EN + AR, create/select/save/reopen, long/two-line titles, greyscale check) PASS
- [ ] Deploy to `AliiiS/museum-web` & live URL verification PASS

---

## 3. Spec Deviations & Codebase Notes

*(Recorded here as work proceeds — zero unrecorded changes.)*

---

## 4. Before & After Screenshots

*(Populated once before & after captures complete.)*

---

## 5. Test Results, Live Status & Rollback

*(Populated at completion.)*
