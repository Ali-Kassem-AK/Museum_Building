# Gate D Checkpoint — Steps 2 (Size), 3 (Look) & 4 (Photos)

**Tag:** `redesign-checkpoint-gate-d`  
**Date:** 2026-12-21  
**Mode:** Autonomous Checkpoint (non-blocking)

---

## 1. Summary of Changes

- **5 Architectural Theme Previews (`scripts/capture-theme-previews.mjs`, `tools/blender/build_gallery.py`, `tools/blender/render.py`, `apps/web/public/themes/*.webp`):**
  - Rendered all 5 theme packs (`cherry-blossom-garden`, `grand-gallery`, `white-cube`, `starry-night`, `cozy-cottage`) in Blender 5.3 Cycles OptiX (`1600x1000`, 128 samples, 16-bit PNG masters, OpenImageDenoise + AgX) matching each theme's palette & atmosphere with consistent 37–39mm architectural framing.
  - Exported via `sharp` to 800x500 WebP (`<= 60 kB` budget): `cherry-blossom-garden.webp` **9.0 kB**, `grand-gallery.webp` **10.1 kB**, `white-cube.webp` **8.3 kB**, `starry-night.webp` **9.7 kB**, `cozy-cottage.webp` **10.4 kB**.
- **Step 2: Size (`StepSize.tsx`):**
  - Free-typed numeric `TextField`s (`inputMode="numeric"`) for `Photos` and `Videos` (never preset buckets), `Switch` `"Include videos"`, live summary line (`About N rooms` / `cinema room included`), calm inline validation (`DL-03`), and an architectural `1px` `--om-ink` SVG floor-plan thumbnail framed in `MatFrame`.
- **Step 3: Look (`StepLook.tsx` + `StepTheme.tsx` re-export):**
  - `RadioCards` grid (`1-col` mobile, `2-col` tablet/desktop, `3+2` at `>= 1200px`) with real 16:10 WebP renders inside `MatFrame` featuring the `180ms` mat settle (`1.01 -> 1.00`) signature moment on selection (`R-086`), `h3` name, 1 mood line, and plain accent `caption` `"Suggested"` (zero badges/pills/gradients).
- **Step 4: Photos (`StepPhotos.tsx`, `useWindowedItems.ts`, `StepUpload.tsx` re-export):**
  - Single dashed drop zone (`1px dashed var(--om-line-strong)` — the ONLY dashed border in the app), `"Add photos and videos"` button (`DL-14`: primary when empty while `Continue` steps down to secondary so strictly 1 primary button appears per screen), plain non-jargon hint (`DL-09`), duplicate notice fired strictly as a `Toast`.
  - 4:3 thumbnail grid (`3-col` mobile / `5-col` desktop) with in-house scroll windowing above 60 items (`useWindowedItems.ts`), `content-visibility: auto`, dominant-color (`art.dominantHex`) placeholder, `decoding="async"` + `img.decode()` 180ms fade-in, 2px bottom `ProgressBar` during upload, compact overflow menu (`Remove` / `Cancel`) inside full 44x44 touch hit target, `danger` failure caption + `Retry`, and `Intl.PluralRules` tabular counter under the grid.
- **Skip-link craft fix (`packages/ui/src/tokens.css`):** Changed unfocused `.om-skip-link` hiding from `inset-block-start: -100px` to `clip-path: inset(50%); width: 1px; height: 1px` so full-page captures and scroll overshoots never reveal it until keyboard focus.

---

## 2. Strict Mobile Performance Budgets (`node scripts/check-budgets.mjs`)

| Metric | Value | Budget | Result |
|---|---:|---:|---|
| Landing initial JS (gzip) | **58.0 kB** | <= 100.0 kB | PASS |
| Three.js on Landing | **isolated (0 bytes)** | isolated | PASS |
| Landing initial CSS (gzip) | **12.6 kB** | <= 20.0 kB | PASS |
| Hero phone AVIF / WebP | **13.9 kB / 16.8 kB** | <= 80.0 kB | PASS |
| EN / AR first-screen fonts | **113.0 kB / 151.6 kB** | <= 180.0 kB | PASS |
| Landing total phone first load | **200.4 kB** | <= 600.0 kB | PASS |
| Creator additional JS chunks (gzip) | **40.5 kB** | <= 250.0 kB | PASS |
| Theme preview renders (5x WebP) | **8.3–10.4 kB each** | <= 60.0 kB each | PASS |

---

## 3. Automated Checks (`capture_gate_d.py` + Workspace Suite)

- `capture_gate_d.py`: `console_errors=0`, `overflows=0` (`280x653`, `320x568`, `360x800`, `390x844`, `844x390` landscape, `834x1194`, `1440x900` EN & AR across Steps 2, 3, 4), `small_targets=0`.
- `pnpm run validate` (schema + 38/38 WCAG AA contrast + zero forbidden inline styles including `StepSize.tsx`, `StepLook.tsx`, `StepPhotos.tsx`), `lint`, `typecheck`, `test` (260+ workspace tests, `noEmoji.test.ts` clean on Steps 2–4): **PASS**.

---

## 4. Three-Reference Comparison & Honest Self-Critique (Section 2B.6)

See `reference-comparison.png` (Gate D Step 3 Look beside Fondation Beyeler, Kinfolk, and Things).

1. **What is weaker than the references:** On Step 2 (Size), the 1px architectural floor-plan preview currently renders bare room polygons without tiny doorway gaps or room labels, making it slightly sparser than Fondation Beyeler's floor diagrams; and on Step 3 (Look), the 5 theme renders share the same architectural room geometry (differing in materials, plaster hue, frames, cushion, and light temperature) rather than 5 distinct room architectures.
2. **What we fixed during self-review:** Visual inspection of the first Gate D capture caught three concrete bugs that we immediately fixed: (a) a portrait photo (`plate_05_floral_vase.jpg`) broke the 4:3 thumbnail grid height because `.om-photo-media` had `overflow: visible` (switched to `overflow: hidden` + `position: absolute; inset: 0` on `.om-photo-img` and moved the overflow menu to a sibling on `.om-photo-tile`), (b) the 44x44 white overflow button covered too much of small 3-col phone thumbnails (replaced with a compact 28x28 dark translucent glyph inside the full 44x44 transparent touch target per Section 2A.3), and (c) `.om-skip-link` appeared at the top of full-page screenshots due to negative `top` positioning (fixed with `clip-path: inset(50%)`).
3. **What remains:** Steps 5 (Arrange), 6 (Words), and 7 (Share) remain on pre-redesign UI (addressed next in Gate E), after which Landing's `how-01-photos` and `how-02-arrange` screenshots will be refreshed.

---

## 5. Slop Audit Checklist (Section 3)

### Forbidden (all NO)
- [x] **NO** — Emoji or pictographs (`noEmoji.test.ts` strictly passing on `StepSize.tsx`, `StepLook.tsx`, `StepPhotos.tsx`)
- [x] **NO** — Gradients on any surface, button, text, or border (removed legacy theme palette gradient strips)
- [x] **NO** — Colored shadows, glows, neon, or decorative blur
- [x] **NO** — Pill-shaped buttons or radius > 10px
- [x] **NO** — More than one accent hue (oxblood `#8E2F2F` only)
- [x] **NO** — Card inside card inside card
- [x] **NO** — Three-column icon feature cards
- [x] **NO** — Centered-everything desktop layout
- [x] **NO** — Stock illustrations, 3D blobs, mascots, confetti, progress hearts, sparkles
- [x] **NO** — Stacked badges or chips explaining the same fact
- [x] **NO** — Headings with icons beside them
- [x] **NO** — Exclamation marks, "magic", "AI-powered", "smart", "instant", "amazing", "let's"
- [x] **NO** — All-caps paragraphs or multiple bold levels
- [x] **NO** — Inline `style={{...}}` for color/spacing/type (`check-inline-styles.mjs` PASS)
- [x] **NO** — Lorem ipsum, placeholder avatars, fake stats

### Required (all YES)
- [x] **YES** — Exactly one primary button per screen (`DL-14` enforced on Step 4)
- [x] **YES** — Every text pair meets WCAG AA (38/38 PASS)
- [x] **YES** — Spacing uses tokens only
- [x] **YES** — Hairlines and whitespace separate groups before fills/shadows
- [x] **YES** — Squint test: page heading, active selection/content, and primary CTA anchor each step cleanly
- [x] **YES** — Correct in RTL mirrored (`phone-390x844-step3-look-ar.png`, `phone-390x844-step2-size-ar.png`, `phone-390x844-step4-photos-ar.png`)
- [x] **YES** — Real rendered gallery imagery used for all 5 Look previews
- [x] **YES** — Verified across 280, 320, 360, 390, 844x390 landscape, 834x1194, 1440x900 with zero overflow
- [x] **YES** — Phone-first: every control >= 44px, >= 8px gaps, thumb-zone action bar
- [x] **YES** — No hover-only behavior, no `100vh`, safe areas respected
- [x] **YES** — Mobile performance budgets pass strictly (`check-budgets.mjs`)
