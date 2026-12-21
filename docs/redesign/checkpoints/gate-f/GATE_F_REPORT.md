# Gate F Checkpoint Report — Guest Entry Flow

- **Slice:** Step 6 — Guest Entry Flow (Waking, Passcode, Invitation Reveal, Character Choice + Blender Character Portraits)
- **Requirements Covered:** `R-083`, `R-087`, `R-154`, `R-155`, `R-156`, `R-157`, `R-191`, `R-230`, `R-231`
- **Artifacts:** `docs/redesign/checkpoints/gate-f/*.png`, `apps/web/public/characters/{female,male}.webp`, `tools/blender/build_characters.py`, `scripts/capture-character-portraits.mjs`

## 1. Automated Verification Summary

- `pnpm run validate` (shared schema + 38/38 WCAG AA contrast + `check-inline-styles.mjs` covering `apps/web/src/guest/`): **PASS**
- `pnpm run lint` / `pnpm run typecheck` / `pnpm run test` (all 8 workspace projects + `noEmoji.test.ts` with `GuestVisitView.tsx` clean): **PASS**
- `pnpm --filter @our-museum/web build` + `node scripts/check-budgets.mjs`: **ALL BUDGETS PASS**
  - Landing initial JS (gzip): **58.2 kB** (`<= 100 kB`)
  - Three.js in Landing: **0 bytes** (isolated)
  - Landing initial CSS (gzip): **11.9 kB** (`<= 20 kB`)
  - Hero phone AVIF / WebP: **13.9 kB / 16.8 kB** (`<= 80 kB`)
  - EN / AR first-screen fonts: **113.0 kB / 151.6 kB** (`<= 180 kB`)
  - Landing total phone first load: **199.9 kB** (`<= 600 kB`)
  - Creator additional JS chunks (gzip): **43.5 kB** (`<= 250 kB`)
  - Character studio portraits (`apps/web/public/characters/`): `female.webp` **4.1 kB**, `male.webp` **4.1 kB** (Blender 5.3 Cycles OptiX, 480x640, studio `#EFEAE2` backdrop matching `CharacterRig.tsx`).
- `python tools/redesign/capture_gate_f.py` across 7 viewports (`280x653`, `320x568`, `360x800`, `390x844`, `844x390` landscape, `834x1194` tablet, `1440x900` desktop) x 2 locales (`en`, `ar`):
  - `console_errors=0`, `overflows=0`, `small_targets=0`

## 2. Reference Comparison & Honest Self-Critique (`reference-comparison.png`)

1. **What is weaker than the references:** Compared with Kinfolk's fine hairline rules and Fondation Beyeler's photography-led arrival, the Invitation Reveal envelope flap relies on CSS `clip-path` polygons whose subtle diagonal edge reads softer at 1x desktop density than a printed deboss line, and the two geometric 3D character rigs look slightly toy-like next to editorial typography (intentionally faithful to the existing `CharacterRig.tsx` models).
2. **What I fixed during inspection:** Restored the global 64px top bar on `#visit/<token>` so guests always see the Fraunces wordmark and can switch `EN | العربية` on arrival; restricted `<Placard>` strictly to the Opening and Invitation stages (`R-211`); inset the envelope flap by `8px` (`--om-sp-2`) so it never overhangs the card's rounded top corners; and tuned `.om-char-grid` to 2 side-by-side columns from `360px` upward so both Her and Him plus the `Continue` CTA fit comfortably above the fold on `390x844` phones while still stacking cleanly on `280px` and `320px`.
3. **What remains:** Real-device iOS Safari and Android Chrome testing of the 400ms flap animation, software keyboard height on the Passcode screen, and low-end device flag (`data-low-end="true"`) stays logged as `NOT TESTED` for the supervisor phone checklist.

## 3. Slop Audit (Section 3)

### Forbidden (all must be "no")
- [x] **No** — Any emoji or pictograph in app-inserted text, labels, placeholders, toasts, aria-labels
- [x] **No** — Any gradient on any surface, button, text or border
- [x] **No** — Any colored shadow, glow, neon or blur used as decoration
- [x] **No** — Any pill-shaped button, or any radius above 10px
- [x] **No** — More than one accent hue on a screen (oxblood only; danger token only for real passcode error)
- [x] **No** — Card inside a card inside a card
- [x] **No** — Three-column feature cards with generic icon on top
- [x] **No** — Centered-everything layout on desktop (Invitation card aligns copy to inline-start; Character Choice aligns heading/cards cleanly to start)
- [x] **No** — Stock illustrations, 3D blobs, abstract shapes, mascots, confetti, sparkles, gift box
- [x] **No** — Stacked badges or chips explaining the same fact
- [x] **No** — Headings with icons beside them
- [x] **No** — Exclamation marks, "magic", "AI-powered", "smart", "instant", "amazing", "let's"
- [x] **No** — All-caps paragraphs or bold used for more than one level of emphasis per block
- [x] **No** — Inline `style={{...}}` for color, spacing or type (`check-inline-styles.mjs` PASS)
- [x] **No** — Lorem ipsum, placeholder avatars, fake stats

### Required (all must be "yes")
- [x] **Yes** — Exactly one primary button per screen/stage (`Continue`, `Enter the museum`, `Try again`)
- [x] **Yes** — Every text pair meets WCAG AA (`check-contrast.mjs` 38/38 PASS)
- [x] **Yes** — Spacing uses only tokens (4/8/12/16/24/32/48/64/96)
- [x] **Yes** — Hairlines (`1px line`) and whitespace separate groups (zero card shadows)
- [x] **Yes** — Squint test passes: card title and oxblood CTA are the two unmistakable focal anchors on every stage
- [x] **Yes** — Looks correct in RTL mirrored (`phone-390x844-invitation-ar.png`, `phone-390x844-character-ar.png`)
- [x] **Yes** — Real rendered character portraits from Blender matching `CharacterRig.tsx` on `surface-2`
- [x] **Yes** — Verified at 280, 320, 360, 390, 844x390 landscape, 834x1194, 1440x900 with zero overflow
- [x] **Yes** — Phone version designed first; all interactive controls `>= 44px` (`48px+` primary), `>= 8px` gaps, thumb-zone primary CTA
- [x] **Yes** — No hover-only behavior, no `100vh` (`100dvh`), safe areas respected
- [x] **Yes** — Mobile performance budgets in 2A.5 pass (`check-budgets.mjs` ALL PASS)
