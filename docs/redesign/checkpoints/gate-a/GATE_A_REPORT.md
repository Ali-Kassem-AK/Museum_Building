# Gate A — Foundation & Component Library Checkpoint

## 1. Delivered in This Slice
- **Tokens & Self-Hosted Fonts (`packages/ui/src/{tokens.ts,tokens.css,fonts.css,primitives.css}`):** Exact quiet-gallery palette (`paper #F7F4EE`, `surface #FFFFFF`, `surface-2 #EFEAE2`, `line #E2DCD2`, `line-strong #8C8479` per `DL-13`, `ink #1D1B19`, `ink-2 #5C5650`, `ink-3 #6F695F`, `accent #8E2F2F`), 2 shadows (`--om-shadow-1`, `--om-shadow-overlay`), spacing scale (`4..96`), metric-adjusted `@font-face` fallbacks for zero CLS (`Fraunces`, `Inter`, `Amiri`, `IBM Plex Sans Arabic`, `Fraunces Wordmark` 3.8 kB subset), Arabic RTL typographic rules (`+10%` line-height, zero letter-spacing, zero uppercase, Amiri `+2px`, Western tabular digits `0-9`), logical CSS only, `forced-colors: active` borders/outlines, `prefers-reduced-motion` and `[data-low-end="true"]` support.
- **21 Token-Driven Primitives (`packages/ui/src/components/*`):** `Button`, `IconButton`, `TextField`, `TextArea`, `Select`, `Switch`, `Checkbox`, `RadioCards`, `SegmentedControl`, `Tabs`, `Stepper`, `Card`, `Sheet`, `Dialog`, `Toast`, `Tooltip`, `Skeleton`, `EmptyState`, `InlineAlert`, `ProgressBar`, `Avatar`, plus signature `Placard` and `MatFrame`.
- **i18n Split, Formatting, Error Dictionary & Hooks:** Dynamic locale loading (`ensureLocaleLoaded`) splits `en.json` (`10.2 kB` gz) and `ar.json` (`11.7 kB` gz) into separate lazy chunks; `format.ts` (`Intl.PluralRules`, `Intl.NumberFormat` Western digits, `Intl.RelativeTimeFormat`); `errors.ts` (all API/upload/share/guestbook/voice/AI codes); `useLowEndMode`, `useVisualViewport`, `useFocusTrap`.
- **Guards & CI Tooling:** `packages/ui/test/primitives.test.tsx` (13 primitive/a11y/RTL/reduced-motion tests), `packages/ui/test/noEmoji.test.ts` (Unicode emoji guard), `scripts/check-contrast.mjs` (38/38 WCAG AA PASS), `scripts/check-inline-styles.mjs` (PASS), `scripts/check-budgets.mjs` + `.lighthouserc.json` + `scripts/run-lighthouse.mjs` + `playwright.config.ts` (chromium/webkit/firefox device matrix).
- **Debug Gallery (`#ui-gallery?debug=1`):** Verified across `280x653`, `320x568`, `360x800`, `390x844`, `844x390` landscape, `834x1194` tablet, and `1440x900` desktop in EN and AR (`console_errors=0`, `overflows=0`, `small_targets=0`).

## 2. Budget Checker Output (`node scripts/check-budgets.mjs --warn`)
- Landing initial CSS (gzip): **11.7 kB** (`<= 20.0 kB` PASS)
- Hero phone AVIF / WebP (720w): **13.9 kB / 16.8 kB** (`<= 80.0 kB` PASS)
- EN / AR first-screen fonts: **113.0 kB / 151.6 kB** (`<= 180.0 kB` PASS)
- Creator additional JS chunks (gzip): **31.1 kB** (`<= 250.0 kB` PASS)
- Landing initial JS (gzip) & Three.js isolation: **343.1 kB (pending Step 3 route code-splitting; strict CI enforcement activates in Step 3 / Gate B)**

## 3. Three-Reference Self-Critique (Section 2B.6)
Compared against **Fondation Beyeler**, **Kinfolk**, and **Things** in `reference-comparison.png`:
1. **What was weaker than the references:** On our first Gate A capture, the Arabic tab (`العربية`) inside `Tabs` measured `43x44` (1px short of the 44px width target), opening the mobile `Sheet` flashed the close button's tooltip on programmatic initial focus, and `SegmentedControl` lacked an outline in `forced-colors: active` mode.
2. **What was fixed:** Added `min-width: 44px` and centered alignment on `.om-tab`, constrained `Tooltip` focus reveal to `:focus-visible` (suppressing programmatic sheet-mount flash while preserving keyboard Tab tooltips), added `forced-colors: active` border/outline rules for `SegmentedControl`, and synchronized Arabic sample text in `#ui-gallery` on locale switch.
3. **What remains:** The production app shell and Landing page still carry the legacy pre-redesign `App.tsx` imports (including eager Three.js); Step 3 (Gate B) replaces the shell and Landing with route-level code splitting so Landing drops strictly below `100 kB` gzip JS.

## 4. Slop Audit (Section 3 — `#ui-gallery?debug=1`)

**Forbidden (all NO)**
- [x] NO — Zero emoji or pictographs (`noEmoji.test.ts` PASS)
- [x] NO — Zero gradients on any surface, button, text, or border
- [x] NO — Zero colored shadows, glows, neon, or decorative blur
- [x] NO — Zero pill buttons; radius strictly `6px` controls, `10px` cards, `full` only on `Avatar` and `Switch` thumb
- [x] NO — Single accent hue only (oxblood `#8E2F2F`; semantic colors only inside `InlineAlert` & danger `Dialog`)
- [x] NO — Maximum surface nesting respected (`paper` -> `Card` -> hairline rows)
- [x] NO — Zero three-column icon feature cards
- [x] NO — No centered-everything desktop sprawl; start-aligned editorial rhythm
- [x] NO — Zero stock illustrations, blobs, mascots, confetti, sparkles
- [x] NO — Zero stacked badges/chips
- [x] NO — Zero icons beside headings
- [x] NO — Zero exclamation marks or banned slop words
- [x] NO — Zero all-caps paragraphs or double-bold emphasis
- [x] NO — Zero inline color/spacing/type styles (`scripts/check-inline-styles.mjs` PASS)
- [x] NO — Zero lorem ipsum or fake stats

**Required (all YES)**
- [x] YES — One primary button demonstrated in gallery (`Create a museum`)
- [x] YES — 38/38 token pairs pass WCAG AA (`scripts/check-contrast.mjs` PASS)
- [x] YES — Only token spacing (`4/8/12/16/24/32/48/64/96`)
- [x] YES — 1px hairlines and whitespace separate every section; zero shadow on `Card`
- [x] YES — Squint test passes on phone and desktop: headings and oxblood primary CTA anchor the hierarchy cleanly
- [x] YES — Full RTL mirroring verified in EN & AR (`phone-390x844-ar.png`, `phone-390x844-ar-sheet.png`, directional icons mirrored)
- [x] YES — Real Blender hero imagery in `MatFrame`
- [x] YES — Verified at `280x653`, `320x568`, `360x800`, `390x844`, `844x390` landscape, `834x1194`, `1440x900` EN & AR with zero overflow and zero console errors
- [x] YES — Phone-first CSS, every touch target `>= 44x44px` (`48px+` primary), `>= 8px` gaps
- [x] YES — Hover rules strictly inside `@media (hover: hover) and (pointer: fine)`, zero `100vh`, `env(safe-area-inset-*)`, `forced-colors: active` verified
- [x] YES — Budget checker attached and wired into CI (strict JS threshold activates in Step 3 / Gate B)
