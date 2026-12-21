# Gate B Checkpoint — App Shell, Code Splitting & Landing Page

**Tag:** `redesign-checkpoint-gate-b`  
**Date:** 2026-12-21  
**Mode:** Autonomous Checkpoint (non-blocking)

---

## 1. Summary of Changes

- **Strict route-level code splitting (`apps/web/src/App.tsx`):** `WalkDemo`, `CreatorWizard`, `GuestVisitView`, `SpikeA`, `SpikeB`, `UiGalleryView`, and `LayoutDebugView` are all lazy-loaded via `React.lazy`. Landing never imports Three.js, LiveKit, creator code, or the inactive locale dictionary (`leaked_chunks=0`).
- **Debug route gating (`apps/web/src/store.ts`):** Production navigation exposes only Landing (`#`), `#create`, `#visit/<token>`, and `#walk`. `#spike-a`, `#spike-b`, `#ui-gallery`, and `#layout-debug` load only when `?debug=1` is present.
- **App Shell (`apps/web/src/App.tsx`, `apps/web/src/shell.css`):** Skip link ("Skip to content"), 64px top bar (`paper` `#F7F4EE`, 1px `line` border, Fraunces text-only wordmark `"Our Museum"`, `EN | العربية` `SegmentedControl`), dynamic `<title>`, polite route announcements, H1 focus management, scroll reset, progressive View Transitions API, offline top `InlineAlert` + reconnected `Toast`.
- **Brand metadata & icons (`apps/web/index.html`, `manifest.webmanifest`, `public/favicon.svg`, `public/icons/*.png`):** Exact Section 2A.3 viewport meta (`viewport-fit=cover, interactive-widget=resizes-content`), `#F7F4EE` theme-color, Fraunces `"O"` favicon & PWA icons, 1200x630 `og-share.jpg` meta tags, EN font preloads, zero Google Fonts requests.
- **Landing Page (`apps/web/src/landing/LandingView.tsx`, `landing.css`):**
  - 12-col asymmetric desktop hero (cols 1–6 copy with `ROOM 00` placard, Fraunces display headline with 60ms line stagger, `Create a museum` primary CTA + `I have an invitation link` underlined text link; cols 7–12 Blender `late-afternoon` hero in `MatFrame` with 12s slow 1.00->1.03 scale disabled on reduced-motion/low-end).
  - Draft-present resume `Card` (`CONTINUE` placard, museum title, `Intl.RelativeTimeFormat` + step metadata, `Continue your museum` + `Start over` -> confirmation `Dialog`).
  - Invitation Link `Dialog` accepting full URLs, `#visit/<token>`, or bare share tokens.
  - 3 hairline-separated alternating "How it works" rows with Fraunces `01/02/03` numerals and real 2x WebP product screenshots (`docs/redesign/capture-landing.md`, all <= 58.6 kB). Note: rows 01–03 will be recaptured after Gates E and G so the final landing screenshots depict the redesigned wizard and HUD.
  - Quiet Privacy strip and 3-link Landing Footer (`Privacy`, `Contact`, `العربية`/`English`).

---

## 2. Strict Mobile Performance Budgets (`node scripts/check-budgets.mjs`)

| Metric | Before (Baseline) | After (Gate B) | Budget | Result |
|---|---:|---:|---:|---|
| Landing initial JS (gzip) | 372.08 kB | **57.7 kB** | <= 100.0 kB | PASS (-84.5%) |
| Three.js on Landing | bundled (220+ kB gz) | **0 bytes (isolated)** | isolated | PASS |
| Landing initial CSS (gzip) | 7.1 kB | **12.8 kB** | <= 20.0 kB | PASS |
| Hero phone AVIF (720w) | — | **13.9 kB** | <= 80.0 kB | PASS |
| Hero phone WebP (720w) | — | **16.8 kB** | <= 80.0 kB | PASS |
| EN / AR first-screen fonts | Google CDN | **113.0 kB / 151.6 kB** | <= 180.0 kB | PASS |
| Landing total phone first load | ~1,374 kB | **200.3 kB** | <= 600.0 kB | PASS (-85.4%) |
| Creator additional JS chunks (gzip) | — | **31.2 kB** | <= 250.0 kB | PASS |

---

## 3. Automated Checks (`capture_gate_b.py` + `validate` + `test`)

- `console_errors=0`, `overflows=0` (checked across `280x653`, `320x568`, `360x800`, `390x844`, `844x390` landscape, `834x1194` tablet, `1440x900` desktop in both EN and AR), `small_targets=0` (`>= 44x44` on phone), `leaked_chunks=0`.
- `pnpm run validate` (schema + 38/38 WCAG AA contrast + zero forbidden inline styles): **PASS**.
- `pnpm run lint`, `pnpm run typecheck`, `pnpm run test` (all 260+ workspace tests): **PASS**.
- Screenshots saved in `docs/redesign/checkpoints/gate-b/` (phone-first EN & AR, landscape, tablet, desktop, draft-present card, invite dialog, reference comparison).

---

## 4. Three-Reference Comparison & Honest Self-Critique (Section 2B.6)

See `reference-comparison.png` (Gate B Landing Desktop beside Fondation Beyeler, Kinfolk, and Things).

1. **What is weaker than the references:** The three "How it works" product screenshots (`how-01-photos`, `how-02-arrange`, `how-03-walk`) still show the legacy pre-redesign creator wizard and walk HUD because Steps 4–7 and the HUD are not yet restyled, so scrolling below the fold momentarily breaks the quiet-gallery visual unity compared to Kinfolk and Fondation Beyeler.
2. **What we fixed during self-review:** Visual inspection of the first Gate B capture revealed three real bugs that we fixed immediately: (a) the hero image used `decoding="async"` causing a delayed blank frame on initial phone capture (switched LCP hero to `decoding="sync"` and added a `complete` ref check in `FadeInShot`), (b) the footer `"العربية"` button measured `40x44` on phone (added `min-width: var(--om-touch-min)` so every target is `>= 44x44`), and (c) the Invitation Dialog had its submit button stacked above the footer `Cancel` button instead of paired in the Dialog footer actions.
3. **What remains:** Recapture `how-01-photos` and `how-02-arrange` after Gate E (Steps 4–5 restyled) and `how-03-walk` after Gate G (Walk HUD restyled), and run Lighthouse mobile throttled metrics once all routes are complete.

---

## 5. Slop Audit Checklist (Section 3)

### Forbidden (all must be NO)
- [x] **NO** — Any emoji or pictograph in app-inserted text, labels, placeholders, toasts, aria-labels (`App.tsx`, `LandingView.tsx` enforced by `noEmoji.test.ts`)
- [x] **NO** — Any gradient on any surface, button, text or border
- [x] **NO** — Any colored shadow, glow, neon or blur used as decoration
- [x] **NO** — Any pill-shaped button, or any radius above 10px
- [x] **NO** — More than one accent hue on a screen (oxblood `#8E2F2F` only)
- [x] **NO** — Card inside card inside card (max depth: page -> single Card/MatFrame -> flat rows)
- [x] **NO** — Three-column "feature cards" with generic icon on top (uses 3 alternating hairline editorial rows with real screenshots)
- [x] **NO** — Centered-everything layout on desktop (uses 12-col asymmetric grid)
- [x] **NO** — Stock illustrations, 3D blobs, abstract shapes, mascots, confetti, sparkles
- [x] **NO** — Stacked badges or chips explaining the same fact
- [x] **NO** — Headings with icons beside them
- [x] **NO** — Exclamation marks, "magic", "AI-powered", "smart", "instant", "amazing", "let's"
- [x] **NO** — All-caps paragraphs or bold used for more than one level of emphasis per block
- [x] **NO** — Inline `style={{...}}` for color, spacing or type (`check-inline-styles.mjs` PASS)
- [x] **NO** — Lorem ipsum, placeholder avatars, fake stats

### Required (all must be YES)
- [x] **YES** — Exactly one primary button per screen (`Create a museum` or `Continue your museum`)
- [x] **YES** — Every text pair meets WCAG AA (`scripts/check-contrast.mjs` 38/38 PASS)
- [x] **YES** — Spacing uses only tokens (4/8/12/16/24/32/48/64/96)
- [x] **YES** — Hairlines (`1px line`) and whitespace separate groups before shadows or fills do
- [x] **YES** — Squint test: headline and oxblood CTA are the two clearest anchors on both desktop and phone
- [x] **YES** — Looks correct in RTL mirrored (`phone-390x844-ar.png`, `desktop-1440x900-ar.png`, Amiri + IBM Plex Sans Arabic, logical CSS)
- [x] **YES** — Real product imagery used (Blender hero + 3 real captured product screenshots)
- [x] **YES** — Verified at 280, 320, 360, 390, 844x390 landscape, 834x1194, 1440x900 with zero clipping, overlap, or horizontal scroll
- [x] **YES** — Phone version designed first; every control >= 44px (48px+ primary), >= 8px gaps, thumb-zone primary CTA
- [x] **YES** — No hover-only behavior, no `100vh`, safe areas respected
- [x] **YES** — Mobile performance budgets in 2A.5 pass strictly (`check-budgets.mjs`: 57.7 kB JS, 200.3 kB total phone load)
