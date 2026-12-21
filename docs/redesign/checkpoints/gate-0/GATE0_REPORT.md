# Gate 0 — Art Direction Board Checkpoint

## 1. Hero Selection (Autonomous Mode — Section 2B.3)

All three lighting options (`morning`, `late-afternoon`, `dusk`) were rendered headlessly in **Blender 5.3 Cycles** (OptiX GPU, 160 samples + OpenImageDenoise, AgX Base Contrast, 3200x2000 16-bit PNG masters) using `tools/blender/build_gallery.py` and `tools/blender/render.py`, then exported via `tools/blender/export_images.mjs` using `sharp`.

- **Chosen Hero:** **Option B — Late Afternoon (`late-afternoon`)**
- **Reasoning:** Best matches Section 2B.2 ("quiet, warm, uncluttered; soft warm key ~4500 K, long soft shadows, mood: late afternoon"). Morning reads slightly cool/clinical against warm `#F7F4EE` paper, while Dusk pushes amber track-wash contrast slightly heavier than the calm light-theme chrome. Late Afternoon harmonizes the warm plaster wall (`#F7F4EE`), pale European oak planks (`#EFEAE2`), framed CC0 horizons, recessed architectural portal depth, and the single matte oxblood (`#8E2F2F`) bench cushion without competing with the display headline.
- **Unchosen Alternates Archived:** `docs/redesign/alternates/hero-morning-{desktop-1600,phone-720}.webp` and `hero-dusk-{desktop-1600,phone-720}.webp` (can be swapped via `node tools/blender/export_images.mjs --preset <name>`).

### Responsive Hero File Sizes (Budget: Phone <= 80 kB)
- `apps/web/public/hero/hero-desktop-1600.avif`: ~25 kB / `.webp`: ~33 kB
- `apps/web/public/hero/hero-tablet-1200.avif`: ~20 kB / `.webp`: ~26 kB
- `apps/web/public/hero/hero-phone-720.avif`: ~13 kB / `.webp`: ~16 kB (**well under 80 kB budget**)
- `apps/web/public/hero/hero-phone-540.avif`: ~9 kB / `.webp`: ~11 kB
- `apps/web/public/og-share.jpg` (1200x630): ~45 kB

## 2. Deliverables Included in This Folder
- `hero-options-board.png` — Side-by-side comparison of Morning, Late Afternoon [CHOSEN], and Dusk at Desktop (1440x900) and Phone (390x844)
- `landing-mockup-{morning,late-afternoon,dusk}-{desktop-1440x900,phone-390x844}.png` — Full individual landing mockups
- `type-specimen-desktop-1440x900.png` & `type-specimen-phone-390x844.png` — Real self-hosted Fraunces, Inter, Amiri, IBM Plex Sans Arabic on `#F7F4EE`, placard system, editorial & tabular numerals
- `motion-sheet-normal.webm` & `motion-sheet-reduced.webm` (plus `motion-sheet-{normal,reduced}-end.png`) — Invitation reveal, step transition, sheet open, and Continue button press under normal and reduced motion
- `reference-comparison.png` — Chosen Gate 0 hero mockup alongside Fondation Beyeler, Kinfolk, and Things

## 3. Three-Reference Self-Critique (Section 2B.6)
Compared against **Fondation Beyeler** (gallery), **Kinfolk** (editorial), and **Things** (product) in `reference-comparison.png`:
1. **What is weaker than the references:** On the initial phone 4:5 crop (`focusX = 0.52`), the framed coast photograph was cropped closer to the right edge and the oxblood bench sat below the initial fold, whereas Fondation Beyeler and Kinfolk establish their visual anchor cleanly inside the first mobile viewport.
2. **What was fixed:** Adjusted the phone 4:5 crop focus to `focusX = 0.58` (balancing the architectural doorway edge, framed coast piece, and oxblood bench together), replaced the missing em-dash glyph in the Pillow contact sheet captions, and refined the Blender ceiling/back wall into seamless monolithic meshes with a calibrated deep oxblood wool shader.
3. **What remains for Gate B:** In the real `LandingView.tsx` implementation (Step 3), tighten phone top-of-page spacing (`24px`–`32px`) so the top third of the hero mat frame sits clearly above the fold on `390x844`, and add the subtle 12-second `1.00 -> 1.03` hero scale signature moment (disabled under reduced motion and low-end mode).

## 4. Slop Audit (Section 3)

**Forbidden (all NO)**
- [x] NO — Zero emoji or pictographs
- [x] NO — Zero gradients on surfaces, buttons, text, or borders
- [x] NO — Zero colored shadows, glows, neon, or decorative blur
- [x] NO — Zero pill buttons or radii above 10px
- [x] NO — Single accent hue only (oxblood `#8E2F2F`)
- [x] NO — Maximum surface nesting respected (page -> surface -> hairline rows)
- [x] NO — Zero three-column icon feature cards
- [x] NO — Asymmetric 12-column desktop layout (not centered-everything)
- [x] NO — Zero stock illustrations, blobs, mascots, confetti, sparkles
- [x] NO — Zero stacked badges/chips
- [x] NO — Zero icons beside headings
- [x] NO — Zero exclamation marks or banned slop words
- [x] NO — Zero all-caps paragraphs or double-bold emphasis
- [x] NO — Zero inline color/spacing styles in production code (specimens are standalone HTML boards)
- [x] NO — Zero lorem ipsum or fake stats

**Required (all YES)**
- [x] YES — Exactly one primary button (`Create a museum`)
- [x] YES — All 38 color token pairs pass WCAG AA (`node scripts/check-contrast.mjs` = 38/38 PASS)
- [x] YES — Strict spacing scale (`4/8/12/16/24/32/48/64/96`)
- [x] YES — 1px hairlines and whitespace separate groups before fills or shadows
- [x] YES — Squint test passes: headline and primary oxblood CTA are the two clearest anchors alongside the framed room
- [x] YES — Arabic RTL specimen verified with Amiri (+2px, +10% lh, zero tracking) + IBM Plex Sans Arabic + Western tabular numerals
- [x] YES — Authored Blender Cycles gallery imagery inside archival mat frame
- [x] YES — Phone (`390x844`) and desktop (`1440x900`) mockups verified (full 280–2560 matrix runs in Gate A/B+)
- [x] YES — Phone primary CTA is full width, `52px` high (`>= 48px`)
- [x] YES — No hover-only behavior, reduced-motion motion sheet recorded separately
- [x] YES — Hero phone AVIF/WebP (`~13–16 kB`) and font payloads (`115.8 kB` EN / `155.2 kB` AR) strictly within 2A.5 budgets
