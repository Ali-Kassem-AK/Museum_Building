# Gate G Checkpoint Report — In-Museum HUD, Look Closer, Guestbook, 3D Loading + Mid-Task Re-Audit #3

**Checkpoint tag:** `redesign-checkpoint-gate-g`
**Status:** PASS (autonomous checkpoint)

## 1. What Was Implemented & Verified

- **3D Loading Overlay & Signature Walk Entry (`R-088`, `R-158`):** Warm `paper` (`#F7F4EE`) loading screen with Fraunces wordmark, `"Preparing the rooms"` / `"جارٍ تجهيز القاعات"` caption, and 4px `ProgressBar` (zero percent text, zero tips carousel). On first frame ready, fades out over 400ms, holds clean canvas for 200ms (600ms total delay), then reveals the HUD over 240ms.
- **Quiet Dark Gallery HUD (`R-063`, `R-064`, `R-075`, `R-159`, `R-160`, `R-163`, `R-164`, `R-165`, `R-166`, `R-170`, `R-215`, `R-242`):**
  - Sole allowed gradient in the app: 96px top scrim (`linear-gradient(rgba(20,18,16,.35), transparent)`).
  - Touch override (`DL-01`): solid `rgba(20,18,16,0.88)` (no `backdrop-filter`) on coarse pointers; `blur(12px)` strictly on desktop fine-pointer small panels.
  - Persistent phone HUD capped at **4 controls** (`Exit`, `Mic`, `Menu`, `Chat`) + 96px/40px translucent Joystick (`inset-inline-start` so LTR and RTL mirror cleanly with zero Chat overlap) + Partner Presence chip (`Avatar size="md"` + name + 8px pulsing green speaking dot, static under reduced motion). Desktop adds `View` (`1st`/`3rd`) and inline text labels.
  - Auto-hide to 25% opacity (Exit min 60%) after 4s idle while walking, paused while any sheet/dialog/chat is open, instant restore on pointer/touch/key.
  - 6s dismissible first-run hint (`Drag to look around. Use the joystick to move.` / `Use W A S D to move.`), persisted once per device.
  - Performance hygiene: zero per-frame React state updates, ref-based joystick thumb (`will-change: transform` cleared to `auto` on release), `frameloop="never"` when tab hidden (`R-048`), presence updates throttled `<= 4/sec`, portrait + landscape mobile walk unlocked (`DL-02`).
- **Unified Menu Sheet (`R-161`, `R-162`):** `HudMenuSheet.tsx` consolidating `Language`, `View`, `Sound`, `Character`, `Guestbook`, `Photo` (Selfie + Keepsakes), `Together` (Follow-me Switch + Voice PTT/Leave), and `Reactions` (6 Lucide icon+label tiles preserving all `mp-emote-*` & `mp-quick-heart-btn` testids).
- **Look Closer Lightbox (`R-167`, `R-214`):** Near-black `rgba(20,18,16,0.92)` scrim, artwork `max 90vw x 64dvh object-fit: contain`, `Placard` (`ARTWORK NN`) + Fraunces 20px light caption + optional date/frame/favorite/voice/video/point controls, `ArrowLeft`/`ArrowRight` neighbor navigation (desktop flank chevrons / mobile bottom row so artwork never clips), Escape, mobile swipe-down dismiss, focus trap & return.
- **Guestbook Dialog / Sheet (`R-168`, `R-243`):** 520px Dialog on desktop / full-height Sheet on mobile, `h2` `"Guestbook"`, hairline-separated entries preserving user-authored emoji safely, owner moderation `Switch` & delete buttons, pagination, pinned bottom write form (`Add to the guestbook`), quiet empty state (`"No messages yet. Be the first to write one."`).
- **Transient Alerts (`R-169`) & Partner Avatar (`RemotePartnerRig.tsx`):** Reconnect/revoked/room-full banners use top-center `InlineAlert` (`max 480px`) with `Reconnect` action (center stays 100% clear while connected); replaced all `RemotePartnerRig` Canvas2D emote emojis with crisp vector icons.

## 2. Measured Performance, Footprint & Contrast

| Check | Measured | Budget / Target | Result |
|---|---:|---:|---|
| Persistent HUD footprint (`844x390` landscape, 6 elements) | **6.86%** | `< 12%` | **PASS** (`hud-footprint-844x390.png`) |
| HUD per-frame JS/DOM cost (4x CPU mobile) | **0.02 ms/frame** | `< 1.0 ms/frame` | **PASS** |
| Walk draw calls | **23** | `< 150` | **PASS** |
| Walk JS Heap | **11.3 MB** | `< 300 MB` | **PASS** |
| Software WebGL (SwiftShader 4x CPU) median FPS | **12–15 FPS** (66.8–83.3 ms) | Hardware phone >= 30 FPS (`NOT TESTED` on real phone; engine proposals logged in `PROPOSALS.md`) | Documented honestly |
| WCAG AA Token + Real HUD 20x20 Contrast (`white-cube` & `starry-night`) | **58 / 58 pairs PASS** (`10.39:1`–`16.59:1` on live HUD) | `>= 4.5:1` / `>= 3.0:1` | **PASS** |
| Landing initial JS / CSS / Phone total (`check-budgets.mjs`) | **57.7 kB gz / 11.0 kB gz / 198.5 kB** (0 B Three.js) | `<= 100 / 20 / 600 kB` | **PASS** |
| Creator additional JS chunks | **42.2 kB gz** | `<= 250 kB gz` | **PASS** |
| Automated DOM QA (7 viewports, EN & AR) | `console_errors=0`, `overflows=0`, `small_targets=0` | 0 / 0 / 0 | **PASS** |
| Mobile landscape walk recording | `mobile-landscape-walk.webm` saved | Required | **PASS** |

## 3. Three-Reference Self-Critique (`reference-comparison.png`)

1. **Weaker than references:** Unlike Fondation Beyeler's crisp architectural photography, the placeholder 3D demo room's matte flat walls and default Valentine wall art still show minor 3D-scene simplicity (including the legacy emoji in `GuestbookWall3D.tsx`, scheduled for Step 8), and portrait mobile phones briefly show the 6-second walk hint above the partner chip until dismissed.
2. **What I fixed during Gate G:** Caught and fixed three real issues via visual inspection: (a) split the 400ms fade and 200ms HUD delay timers so the HUD reliably reveals on mobile; (b) moved mobile Look Closer prev/next arrows below the placard and lifted the portrait walk hint so nothing clipped at 390px; (c) removed `dir="ltr"` on `TouchJoystick` and switched `.om-joystick-zone` to logical `inset-inline-start` after the Arabic screenshot caught the joystick overlapping the RTL Chat button.
3. **What remains:** Remove the legacy emoji inside 3D `GuestbookWall3D.tsx`, `wallText.ts`, `apps/ai/app.py`, and debug spikes in Step 8; complete the final EN/AR editorial copy sweep in Step 9; and verify real hardware phone FPS on physical Android/iOS devices via `PHONE_TEST_CHECKLIST.md` (`NOT TESTED` in headless Chromium SwiftShader).

## 4. Slop Audit (Section 3)

**Forbidden (all "no")**
- [x] No emoji or pictograph in app-inserted HUD, Menu, Look Closer, Guestbook, or RemotePartnerRig chrome (user-authored emoji preserved in Guestbook & Chat)
- [x] No gradient on any surface, button, text, or border except the sole allowed 96px HUD top scrim (Section 8.6)
- [x] No colored shadow, glow, neon, or decorative blur (HUD blur strictly desktop fine-pointer only; touch uses solid `0.88`)
- [x] No pill buttons or radii > 10px (except circular `Avatar` & `TouchJoystick`)
- [x] Single brand accent hue (`#8E2F2F`) only; green dot solely for live voice speaking indicator
- [x] Max nesting respected (no card inside card inside card)
- [x] No three-column feature cards with icons
- [x] No centered-everything desktop layout
- [x] No stock illustrations, mascots, confetti, or sparkles
- [x] No stacked redundant badges or chips
- [x] No headings with icons beside them
- [x] No exclamation marks or banned hype words in HUD/Look Closer/Guestbook copy
- [x] No all-caps paragraphs or double bold emphasis
- [x] Zero inline `style={{...}}` for color/spacing/type (`check-inline-styles.mjs` PASS across all 7 Gate G files)
- [x] No lorem ipsum or fake stats

**Required (all "yes")**
- [x] Single primary action per dialog/sheet
- [x] Every text & HUD contrast pair measured WCAG AA PASS (`58/58`)
- [x] Spacing strictly on token scale
- [x] Hairlines & whitespace separate sections inside Menu Sheet & Guestbook
- [x] Squint test passes: gallery room dominates 93.1% of the landscape viewport; controls recede into corners
- [x] RTL mirrored cleanly (`phone-390x844-walk-ar.png`, `landscape-844x390-walk-ar.png`)
- [x] Real 3D scene & artwork imagery shown
- [x] Verified at 280, 320, 360, 390, 844x390 landscape, 834x1194, 1440x900 with `overflows=0`
- [x] Phone-first design: max 4 persistent controls + joystick + partner chip, all `>= 44px`, `>= 8px` gaps
- [x] No hover-only behavior, zero `100vh` in production chrome, safe areas padded on all 4 sides
- [x] `check-budgets.mjs` ALL PASS

## 5. Mid-Task Re-Audit #3 (`R-012`)

Re-audited all prior DONE rows across Gates 0 and A–F plus global CSS invariants:
- `max-width` media queries across all redesigned CSS files: **0** (PASS)
- `100vh` in production CSS/TSX: **0** (only legacy `?debug=1` `SpikeA.tsx:377` & `SpikeB.tsx:758`, scheduled for Step 8)
- `gradient(` in all CSS: **1** (`apps/web/src/walk/hud.css:105` — sole allowed 96px top HUD scrim)
- `dashed` borders in all CSS: **1** (`apps/web/src/creator/creator.css:694` — sole allowed Step 4 dropzone)
- Physical `left:` / `right:` / `margin-left` / `padding-left` in all redesigned CSS: **0** (PASS)
- `<Placard>` placement across `apps/web/src/`: strictly limited to the spec-designated locations (`R-211` PASS)
- **Status diff of prior DONE rows:** Zero regressions; all previously DONE rows remain DONE.
