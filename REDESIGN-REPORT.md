# Title Styles Redesign Report — "Our Museum"

**Branch:** `redesign/title-styles-11`  
**Baseline Tag:** `before-redesign` (`db7406e`)  
**Target Live Space:** `AliiiS/museum-web` (`https://aliiis-museum-web.static.hf.space/`)  
**Live HF Space Commit:** [`da5779d7d04df1fc685fc0ac02f8689cba73b9aa`](https://huggingface.co/spaces/AliiiS/museum-web/commit/da5779d7d04df1fc685fc0ac02f8689cba73b9aa)  
**Live Status:** **LIVE & VERIFIED** (`0` console errors, all desktop + 390px + EN + AR + reduced-motion + save/reopen checks passing)

---

## 1. Codebase Audit (Pre-Edit Findings)

### Style Definitions & Saved Data Format
- **Registry & Schema:** `packages/shared/src/wallText.ts` defines `WALL_TEXT_STYLE_IDS` (11 IDs: `golden-engraved`, `neon`, `chalkboard`, `handwritten-ink`, `calligraphy`, `animated-brush`, `flower-wreath`, `string-lights`, `balloons`, `carved-stone`, `confetti`), `WallTextStyleIdSchema`, `WALL_TEXT_STYLES`, `WALL_TEXT_FONTS`, and `OCCASION_TEMPLATE_IDS` / `OCCASION_TEMPLATES`.
- **Saved Data Format:** `MuseumWallText` (`WallTextSchema` in `packages/shared/src/wallText.ts`) persists `{ id, slotId, role, text: { en?, ar? }, styleId, occasionTemplateId?, fontId?, color?, scale?, direction?, animation? }`. Stored locally inside `CreatorDraft.wallTexts` in IndexedDB (`apps/web/src/creator/creatorDraft.ts`, `storageAdapter.ts`) and published to Cloudflare Workers D1 via `buildMuseumDocumentFromDraft()` (`apps/web/src/lib/museumApiClient.ts`). **Zero changes** were made to style IDs or saved data schemas, so existing saved memories continue to open seamlessly.

### Thumbnail Renderer & Style Grid
- **Grid UI:** `apps/web/src/creator/components/StepWords.tsx` (re-exported by `StepWalls.tsx`), previously using `@our-museum/ui` `RadioCards` and `useLazyWallStyleThumbnails.ts` (`240×150` static data-URL images).
- **Previous Renderer:** `apps/web/src/wallText/wallTextCanvas.ts` drew generic flat Canvas2D boxes/ellipses with no per-style physical materials, no hover/focus intro playback, no quiet idle loops, no seeded randomness, and no pointer interactivity.

### Full-Size Renderer (3D Wall & Preview)
- **Large Preview & In-Museum 3D Renderer:** `WallTextPreview3D.tsx` and `WallTextLayer.tsx` → `WallTextMesh.tsx` consume `sharedWallTextTextureCache.acquire()` backed by `renderWallTextToCanvas()` in `apps/web/src/wallText/wallTextCanvas.ts`.
- **Legacy 3D Primitives Removed:** `WallTextMesh.tsx` previously appended simple Three.js sphere/dodecahedron/box meshes for `string-lights`, `balloons`, `flower-wreath`, and `confetti`; those primitive overlays were removed so the unified physical renderer governs all surfaces consistently.

### Image / Video Export
- **Finding:** The application has **no dedicated wall-text image or video export button/flow** (only 3D multiplayer selfie capture in `apps/web/src/multiplayer/selfieCapture.ts`).
- **Unified Pipeline:** One renderer per style (`apps/web/src/wallText/titleStyles/styles/*.tsx`) now powers the Style Grid cards (`TitleStyleStage`), the 3D wall plaques (`WallTextMesh` / `WallTextPreview3D` via `renderTitleStyleToCanvasSync`), Template Sheet previews (`useLazyWallStyleThumbnails` via `exportTitleStyleToCanvas`), and any programmatic canvas export.

### Fonts & Deployment Configuration
- **App Chrome Fonts:** `packages/ui/src/fonts.css` self-hosts `Fraunces` (400–500), `Inter` (400–600), `Amiri` (400 & 700 Arabic), and `IBM Plex Sans Arabic` (400–600) under `apps/web/public/fonts/`.
- **Style Fonts:** All 22 EN/AR fonts (exact families, weights, italics, and sizes from Section 2) are loaded via Google Fonts CSS2 on demand, awaiting stylesheet `load` and `document.fonts.load()` before measuring/drawing, while reusing already self-hosted `Amiri 700` Arabic.
- **Deploy Pipeline (`.github/workflows/deploy-spaces.yml`, `scripts/stage-static-web.mjs`, `docs/ARCHITECTURE.md`):**
  - Production build with `VITE_API_URL=https://our-museum-api.our-museum-realtime-edge.workers.dev` and `VITE_REALTIME_URL=https://our-museum-realtime.our-museum-realtime-edge.workers.dev`.
  - Stage via `node scripts/stage-static-web.mjs <outDir>` and upload via `hf upload AliiiS/museum-web <outDir> . --repo-type space --delete="*"`.

---

## 2. What Changed

### Shared 1600×1000 Stage & Style Grid (`apps/web/src/wallText/titleStyles/`)
- `prng.ts` — seeded `mulberry32` keyed by style ID for identical deterministic renders.
- `easing.ts` — exact `enter` (`cubic-bezier(.16,1,.3,1)`), `write` (`cubic-bezier(.45,.05,.35,1)`), and analytical damped spring `springSettle(tSec, 120, 14)`.
- `grain.ts` — single cached `512×512` monochrome noise tile reused at each style's exact grain opacity.
- `fonts.ts` — exact 22 EN/AR font specifications loaded with stylesheet-load synchronization + `document.fonts.load()`.
- `textLayout.ts` & `svgText.tsx` — optical center `(800, 490)`, max width `1120`, shrink to `90`, balanced 2-line wrap (`1.25` EN / `1.6` AR line height), Arabic `dir="rtl"` + `lang="ar"` + `letterSpacing=0` (never split per letter), whole-line RTL/LTR masks with 25% padding so diacritics/dots/swashes are never clipped.
- `staticCache.ts` & `TitleStyleStage.tsx` — 3-layer stage (cached static bitmap canvas + dynamic SVG geometry/text + Canvas2D particles/grain), DPR capped at 2, halved particle counts on small screens/compact cards, stops all loops when `still`, `prefers-reduced-motion`, off-screen (`IntersectionObserver`), or tab hidden (`visibilitychange`), plus pointer tilt/light and click spring nudges.
- `exportCanvas.ts` — unified Canvas2D composite (`renderTitleStyleToCanvasSync` + `exportTitleStyleToCanvas`) backing `wallTextCanvas.ts`, 3D `WallTextMesh`, and Template Sheet previews.
- `StyleGrid.tsx` & `titleStyles.css` — 3 columns desktop / 2 columns `<700px`, `20px` gap, `16:10` cards with `8px` radius, `14px` app font label below, finished still frame by default, intro plays ONLY on hover/focus/newly selected (one card at a time), hover rises `4px` over `250ms` `enter` with no scale-up, selected `2px` maroon outline with `3px` gap + filled maroon check badge at top corner (top-right EN, top-left AR), full radio-group keyboard navigation (`Arrow` keys + `Space`/`Enter` + `Home`/`End`) with immediate selection state in `StepWords.tsx`.

### All 11 Redesigned Styles (`apps/web/src/wallText/titleStyles/styles/`)
- [x] **2.1 Golden Engraved** (`goldenEngraved.tsx`) — brass plaque (`1300×700`, `115°` gradient, brushed grain, inset engraved rules, 4 slotted screws at varied angles, recessed cut text with inner shadow & lower highlight) on 60-line walnut wood; specular sweep intro/idle + pointer 3° tilt/light.
- [x] **2.2 Neon Glow** (`neonGlow.tsx`) — offset brick night wall (`160×62`, `6px` mortar, grain `.08`), stacked outline glass tubing (`14` unlit `#5A2038`, `10` lit `#FF3D8B`, `3.5` core `#FFE3EF`) with 3 blurs (`8/.9`, `28/.6`, `90/.35`) and pink brick light spill, cyan tube frame (`#35E0E8` / `#E4FEFF`) with two 40-unit gaps, 6 metal clips, bottom power cable; staggered ignition + breathing glow + frame-only 80ms flicker.
- [x] **2.3 Chalkboard** (`chalkboard.tsx`) — used classroom slate (`#22372F→#2B443A`, 8 eraser smears, 900 dust specks, grain `.1`), 54-wide mitred oak frame with bottom ledge & white/yellow chalk sticks, turbulence-displaced chalk text with ~18% slate show-through, irregular two-pass `#F4D35E` underline & two `#9FD0E0` stars; ragged writing mask + falling chalk particles + 12 drifting idle motes.
- [x] **2.4 Handwritten Ink** (`handwrittenInk.tsx`) — woven linen desk (`#8C7B6B`), `-1.5°` deckled cotton sheet (`1240×760`, `#FBF6EA`, fiber grain `.12`, dual-layer shadow), pressed-flower sprig (`#7C7A4B` stem, 9 translucent `#B5657A` petals) taped across lower-right corner, `#1F2A4D` ink with `#131B36` edge pooling & `1.5` bleed; slide-up settle, wet-sheen writing mask, flourish & ink dot, 3% idle light shift.
- [x] **2.5 Calligraphy** (`calligraphy.tsx`) — mottled vellum (`#F1E6CC`, `#D9C49A` mottling, `#B89B68` edges, grain `.1`), 60-wide deep lapis (`#1E3A6E`) border inset 70 with single repeating interlaced vine & 8-point gold star SVG tile + gold hairlines + vermilion (`#A8321F`) dots, `#2A1B14` ink with 4-unit bottom-right gold-leaf offset; corner-to-middle border draw, text reveal, diagonal gold sweep, 14 glinting flecks.
- [x] **2.6 Animated Brush** (`animatedBrush.tsx`) — cold-press paper (`#FAF7F0`, `.15` tooth), 3 irregular 5-layer multiply watercolor washes (`#2F8F8B`, `#E9795D`, `#E5B04B`) with organic drying edges + 30 directional splatters, `#23305C` indigo text with trailing dry-bristle streaks; staggered blooming washes, background brush stroke, painted text reveal, `<= 4`-unit idle wash edge creep.
- [x] **2.7 Flower Wreath** (`flowerWreath.tsx`) — warm botanical paper (`#EFF1E6` / `#FBF8EE`, grain `.07`), intertwined uneven oval stems (`620×370`, `#4F6B45`), 96 midribbed leaves in 3 shapes (`#3F5E3C`, `#6F8F5E`, `#9CB08A`), 11 flowers in 3 species (garden rose, anemone, forget-me-not) + buds & `#C89B3C` seed dots denser at lower-left & upper-right (non-mirrored), flat `#3A2A33` text; growing stems, staggered unfurling leaves, petal-by-petal flower settle, 12-unit rising text fade, ±1.2° leaf sway & 6s falling petal.
- [x] **2.8 String Lights** (`stringLights.tsx`) — twilight sky (`#101B33→#2B3454→#6A4A55`), 2 depth layers of leafy garden foliage silhouettes, 35 blurred `#FFC978` bokeh circles, 2 sagging catenary wires (`3` wide `#15121A`), 15 pear-shaped glass bulbs with metal caps, highlights, `#FFF4D6` filaments & 3-layer `#FFB84D` glows (`12`, `40`, `100`), warm `#FFF3DC` text whose brightness rises with ignition; 80ms sequential overshoot (`1.15→1`) ignition + ±0.8° catenary swing & ±4% brightness variation.
- [x] **2.9 Festive Balloons** (`festiveBalloons.tsx`) — studio sweep (`#BFDCE5→#F3E9DF`) with soft floor shadow, 9 teardrop balloons in 2 asymmetric clusters (5 left, 4 right; `#D9434E`, `#F2A93B`, `#2F6F8F`, `#F4EFE6`) with 3D radial shading, sharp window highlights, soft rim lights, knots, curved strings, rear blur `3`, never covering text, `#24324A` text with `#FFFFFF` offset shadow; staggered spring rise, trailing strings, `.96→1` text scale, ±10-unit per-balloon float & click spring nudge.
- [x] **2.10 Carved Stone** (`carvedStone.tsx`) — `#CFC6B4` limestone with 3-layer fractal noise, 120 small pits, 2 hairline edge cracks, 40-wide slightly chipped chiselled bevel (`#E5DECF` / `#968B78`), carved double-line frame inset 90 & centered laurel branch, V-cut letters (`#8A7F6C` face, `#4E4537` top-left inner shadow, `#F1EBDD` lit lower-right wall, zero outer drop shadow); grazing-to-top-left light intro + 30 falling dust particles + 12s drifting leaf shadow + pointer-driven light angle.
- [x] **2.11 Confetti Party** (`confettiParty.tsx`) — deep teal (`#0F4C5C`) with `#1C7286` center spotlight & `.08` grain, 180 pieces (halved to 90 on compact/small screens) in `#F25F5C`, `#FFD166`, `#F7F3E8`, `#5BC0BE`, and specular gold foil as rectangles, curled ribbons, and discs across 3 depth layers (batched offscreen rear blur `2`, sharp mid, edge-only batched offscreen front blur `4`) with gravity, air drag, sideways flutter, 3D cosine flip & darker back face, fading smoothly before crossing text, `#FFF8E7` text with 10× 1-unit `#C4473F` bottom-right extrusion + soft shadow; two bottom-corner bursts + spring-settled text pop + 25 gentle idle drifters.

---

## 3. Spec Deviations & Codebase Notes

Every color, font family/weight/italic/size, geometry coordinate, easing curve, timing, and layout rule in Sections 1–4 was followed verbatim, with only these minor codebase-driven notes recorded transparently:
1. **No dedicated wall-text image/video export UI exists in the codebase:** As verified in the audit, the app has no user-facing wall-text PNG/MP4 export button. The unified renderer exposes `exportTitleStyleToCanvas()` and `renderTitleStyleToCanvasSync()`, which power both the 3D wall textures (`WallTextMesh` / `WallTextPreview3D`) and Template Sheet previews with exact parity.
2. **Self-hosted vs Google Fonts:** The app only self-hosts `Fraunces` (400–500), `Inter` (400–600), `Amiri` (400/700 Arabic), and `IBM Plex Sans Arabic` (400–600). Because Section 2 requires 21 additional font families/weights (including `Fraunces 600` for String Lights), `fonts.ts` reuses self-hosted `Amiri 700` Arabic and loads the remaining exact Google Fonts CSS2 faces on demand via `document.fonts.load()`, keeping Landing JS/font budgets completely unaffected (`0` added bytes on Landing).
3. **Long 2-line title Neon stroke readability (`neonGlow.tsx`):** At normal title sizes (`fontSize >= 160`, including `Memories` 260 and `ذكريات` 250), Neon Glow uses the exact `14 / 10 / 3.5` stroke widths. When a very long user title wraps to 2 lines and shrinks below `160`, the tube stroke widths scale down proportionally (`Math.max(0.42, fontSize / 160)`) so the hollow glass tubing remains legible instead of collapsing into solid pink.
4. **Batched offscreen blur layers for Confetti Party (`confettiParty.tsx`):** Rear (`blur(2px)`) and edge-only front (`blur(4px)`) confetti pieces are batched onto two reusable half-res offscreen canvases (2 blur composites per frame instead of 100+ per-piece `ctx.filter` calls) to maintain 60 FPS on phones while matching the exact `2` and `4` stage-unit blurs.
5. **Pre-existing Vitest Windows quirk (`themeSystem.test.ts`):** Unrelated to this redesign, two pre-existing tests in `apps/web/test/themeSystem.test.ts` dynamically `import("../../../scripts/validate-themes.mjs")` which fails on Node 24/Windows due to the `#!/usr/bin/env node` shebang. Running `node scripts/validate-themes.mjs` directly passes `16/16`.

---

## 4. Before & After Screenshots

### Style Grid — Before vs After (English & Arabic)
| View | Before (`before-redesign`) | After (Local & Live Verified) |
|---|---|---|
| **English (Desktop, 3 cols)** | ![Before EN Grid](docs/title-styles-redesign/before-grid-en.png) | ![After EN Grid](docs/title-styles-redesign/live-grid-en.png) |
| **Arabic RTL (Desktop, 3 cols)** | ![Before AR Grid](docs/title-styles-redesign/before-grid-ar.png) | ![After AR Grid](docs/title-styles-redesign/live-grid-ar.png) |
| **Greyscale Distinctness (Section 5)** | — | ![Greyscale 11 Styles](docs/title-styles-redesign/after-grid-greyscale.png) |
| **Mobile 390px (2 cols, EN / AR)** | — | ![Live 390px EN](docs/title-styles-redesign/live-grid-en-390.png) ![Live 390px AR](docs/title-styles-redesign/live-grid-ar-390.png) |
| **Very Long & 2-Line Titles (EN / AR)** | — | ![Long Title EN](docs/title-styles-redesign/after-long-title-en.png) ![Long Title AR](docs/title-styles-redesign/after-long-title-ar.png) |

### Per-Style Full-Resolution Captures (`docs/title-styles-redesign/`)
- `golden-engraved`: `full-golden-engraved-{en,ar}.png`, `thumb-golden-engraved-{en,ar}.png`
- `neon`: `full-neon-{en,ar}.png`, `thumb-neon-{en,ar}.png`
- `chalkboard`: `full-chalkboard-{en,ar}.png`, `thumb-chalkboard-{en,ar}.png`
- `handwritten-ink`: `full-handwritten-ink-{en,ar}.png`, `thumb-handwritten-ink-{en,ar}.png`
- `calligraphy`: `full-calligraphy-{en,ar}.png`, `thumb-calligraphy-{en,ar}.png`
- `animated-brush`: `full-animated-brush-{en,ar}.png`, `thumb-animated-brush-{en,ar}.png`
- `flower-wreath`: `full-flower-wreath-{en,ar}.png`, `thumb-flower-wreath-{en,ar}.png`
- `string-lights`: `full-string-lights-{en,ar}.png`, `thumb-string-lights-{en,ar}.png`
- `balloons`: `full-balloons-{en,ar}.png`, `thumb-balloons-{en,ar}.png`
- `carved-stone`: `full-carved-stone-{en,ar}.png`, `thumb-carved-stone-{en,ar}.png`
- `confetti`: `full-confetti-{en,ar}.png`, `thumb-confetti-{en,ar}.png`

---

## 5. Verification Results, Live Status & Rollback

### Build, Lint, Typecheck, Budgets & Automated Tests
- **Packages & Web Production Build (`pnpm run build:packages && pnpm --filter @our-museum/web build`):** PASS (`tsc --noEmit` 0 errors, `vite build` clean).
- **ESLint (`apps/web/src/wallText`, `StepWords.tsx`):** PASS (`0` errors, `0` warnings).
- **Design & Budget Checks:**
  - `node scripts/check-inline-styles.mjs` — **PASS**
  - `node scripts/check-contrast.mjs` — **38/38 PASS**
  - `node scripts/validate-themes.mjs` — **16/16 PASS**
  - `node scripts/check-budgets.mjs` — **ALL BUDGETS PASS** (Landing initial JS `57.8 kB` gz `<= 100 kB`, Three.js isolated `0 B`, Landing total phone first load `199.8 kB <= 600 kB`, Creator additional JS chunks `49.6 kB` gz `<= 250 kB`).
- **Unit Tests (Vitest):**
  - `@our-museum/shared`: **37/37 PASS**
  - `@our-museum/layout`: **45/45 PASS**
  - `@our-museum/ui`: **22/22 PASS**
  - `@our-museum/web` (`wallText.test.ts` + `titleStylesRedesign.test.ts`): **11/11 PASS**

### Real Headless Browser E2E Verification (Local Preview & Live Production)
Executed via Playwright Chromium (`desktop 1280px` & `mobile 390px`, English & Arabic RTL, plus `prefers-reduced-motion: reduce`):

| Check | Local Preview | Live (`https://aliiis-museum-web.static.hf.space/`) |
|---|---|---|
| Console & page errors | **0** | **0** |
| Font-load CLS (`en` / `ar`) | `0.0001` / `0.0001` | `0.0001` / `0.0001` |
| All 11 style cards selectable (`aria-checked`) in EN & AR | **PASS (11/11 × 2)** | **PASS (11/11 × 2)** |
| Keyboard radio navigation (`Arrow` + `Space`) in EN & AR | **PASS** | **PASS** |
| Long title & 2-line title wrap with zero clipping | **PASS** | **PASS** |
| Save wall text → reload → reopen saved memory (EN & AR) | **PASS** | **PASS** |
| Mobile 390px exact 2 columns & zero horizontal overflow (EN & AR) | **PASS** | **PASS** |
| `prefers-reduced-motion: reduce` keeps cards in `still` mode | **PASS** | **PASS** |
| Greyscale 11-object distinctness visual check | **PASS** | **PASS** |

*Honest note:* Physical iOS Safari and Android Chrome handsets were not physically held during this overnight run (`NOT TESTED` on hardware); all desktop and 390px mobile checks ran in real headless Chromium against both local preview and the live deployed HTTPS Space.

### Live Deployment Status
- **Live URL:** `https://aliiis-museum-web.static.hf.space/`
- **HF Space Repo:** `AliiiS/museum-web`
- **Deployed HF Commit:** `da5779d7d04df1fc685fc0ac02f8689cba73b9aa`
- **Verified Asset Hash on Live Index:** `index-DJHTTu41.js` (with production `VITE_API_URL` and `VITE_REALTIME_URL` intact).

### How to Roll Back (to `before-redesign`)
If you ever want to restore the exact pre-redesign version:
```powershell
git checkout before-redesign
$env:VITE_API_URL = "https://our-museum-api.our-museum-realtime-edge.workers.dev"
$env:VITE_REALTIME_URL = "https://our-museum-realtime.our-museum-realtime-edge.workers.dev"
pnpm run build:packages
pnpm --filter @our-museum/web build
node scripts/stage-static-web.mjs ./tmp-rollback-web
hf upload AliiiS/museum-web ./tmp-rollback-web . --repo-type space --delete="*" --commit-message "Rollback museum-web to before-redesign"
```
