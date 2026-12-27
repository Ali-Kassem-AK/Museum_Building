# Phase 10 — Quiet UX Polish Final Report (`docs/phase10/FINAL_REPORT.md`)

**Contact Sheet (Look Review, 390x844 EN & AR):** `docs/phase10/contact-sheet.png`

---

## 1. Executive Summary — What Existed & What Improved
- **Starting point (`phase9/themes-avatars` @ `a0871a1e`, CI `52165669972`):** D32 "A Quiet Private Gallery" chrome, 21 UI primitives + `Placard` + `MatFrame`, 16 Blender-baked 3D themes (incl. `ottoman-turkish-palace`), customizable avatars, emotes, Hold hands, Groq `qwen/qwen3.8-27b`, LiveKit voice, and Cloudflare Workers Free backend.
- **Pre-change regression caught & fixed (`b7e1dad`):** Baseline `walk-stability-360.spec.ts` timed out because far-room GLB unmounting in `ThemeGlbLayer.tsx` omitted unmounted rooms from `loadedIds` and set `visible = false` on far rooms. Restored `visible = true` (relying on Three.js frustum culling), registered `placedModelIds`, passed `geometry`/`material` as JSX props, and biased distant rooms to lightweight `LOD1`. Also fixed a WebKit `hashchange` `startViewTransition` crash during lazy-route Suspense mounting in `App.tsx`.
- **Phase 10 additions (strictly under D32 design lock — zero new colors, zero new fonts, zero banned elements, only the 4 permitted new components: `Hint`, `GuideSheet`, `InvitationSeal`, `StatusLine`):**
  1. **Onboarding & Guide:** Real 16:10 Landing "How it works" captures (`01` Look, `02` Arrange, `03` Walk with two avatars) in EN & AR WebP/AVIF (`<= 30.6 KB` phone), inline Creator hints for all 7 steps (`GUIDE · 01..07`) with `Hide all guides` on the first hint only, trigger-driven dark Walk HUD hints (6 triggers, 20s cooldown, mobile/desktop copy, `180px` portrait clearance above the 96px joystick), and `GuideSheet` reopened from the Creator topbar `CircleHelp` button (visible at all widths `>= 320px`) or the Walk Menu `Guide` row (0 new HUD buttons).
  2. **Feedback (Default OFF):** Procedural Web Audio synthesizer (`feedback.ts`: sine/triangle, 3 kHz low-pass, `-18 dBFS * volume`, 6 quiet event recipes, 300ms cooldown, gesture-only resume, hidden-tab suspend, unmount dispose) + guarded haptics utility (`select`/`place`/`success`/`error`, disabled UI with `Not available on this device` when `navigator.vibrate` is absent), controlled via `om.feedback.v1` hairline rows in both Walk Menu and GuideSheet footer.
  3. **Micro-Interactions & `StatusLine`:** 80ms button press, 150ms theme check fade, 180ms thumbnail decode fade, 600ms green upload-completion progress bar fade, 150ms drag settle, `StatusLine` (`aria-live="polite"`) 2s confirmations for Undo/Redo (buttons + `Ctrl/Cmd+Z`), 150ms AI suggestion dismiss fade + Undo toast restoring dismissed cards, 150ms avatar preview crossfade, and 150ms Hold hands chip fade.
  4. **States Audit & Canonical Copy:** Complete audit of every Landing/Creator/Guest/Walk state (`docs/phase10/STATE_AUDIT.md`), canonical EN/AR copy in `en.json`/`ar.json`, 10s slow-wait alerts with real Retry, zero raw codes or invented percentages.
  5. **Sharing & Shared `InvitationSeal`:** Pure CSS/SVG 240×160 `InvitationSeal` (670ms timeline, tap-skip, once per publish in-memory, instant under reduced motion, `aria-hidden`, unmirrored Fraunces `"O"` in RTL) shared across both `StepShare` and `GuestVisitView` (removed redundant background triangle flap). Direct-gesture `navigator.share` with `canShare`, silent `AbortError`, no double open, honest copy/share status text, and token strictly in `#visit/<token>`.

---

## 2. Section 11 Look Review — 3 Honest Lines Per New Element (`docs/phase10/contact-sheet.png`)

Defects caught and fixed during look review before deployment:
- **Fixed:** Mobile topbar `#om-topbar-context` hid `creator-guide-btn` below `480px` -> moved `< 480px` hiding strictly to `.om-topbar-undo-only` so `?` Guide stays visible down to `320px`.
- **Fixed:** `.om-hud-hint` at `bottom: 64px` overlapped the bottom-left 96px virtual joystick on `390x844` -> raised to `180px` on portrait phones (`< 640px`), clearing both joystick and partner chip cleanly.
- **Fixed:** Legacy `.om-invitation-flap-wrap` background triangle on `GuestVisitView` visually competed with the new `InvitationSeal` -> removed so Creator and Guest share one clean archival object.

Honest element-by-element assessment of the final `docs/phase10/contact-sheet.png`:
1. **Landing "How it works" (01/02/03, EN & AR):**
   - Uses Fraunces/Amiri numerals, hairline dividers, and real framed 16:10 captures (`how-01-look`, `how-02-arrange`, `how-03-walk`) matching the exact D32 editorial rhythm.
   - Arabic captures render genuine RTL Arabic screenshots inside `MatFrame` with phone `800w` files `<= 30.6 KB` (`<= 60 KB` budget).
   - Above-the-fold hero remains pixel-identical to `docs/phase10/before/`, with `Create a museum` as the sole filled button and invitation link as a text link.
2. **Creator Inline `Hint` (`GUIDE · 01..07`, EN & AR):**
   - Sits calmly inside page flow under the step heading with `#FFFFFF` surface, `1px #E2DCD2` hairline, `10px` radius, `16px` padding, and a crisp 96×72 thumbnail on the end side.
   - `Got it` and `Hide all guides` (first hint only) sit cleanly below one direct sentence without stealing focus or crowding the form below.
   - On `320px` and `390px` phones in both EN and AR, the topbar `?` Guide button and inline card align cleanly with `0 px` horizontal overflow.
3. **`GuideSheet` & `Feedback` Preferences (EN & AR):**
   - Reuses the existing `Sheet` primitive with a quiet placard header, hairline-separated 120×90 thumbnail + single-sentence rows, and zero popup chrome.
   - `Feedback` / `التنبيهات` sits cleanly in the footer with default-OFF `Interface sounds` and `Vibration` switches above `Show hints again`.
   - RTL Arabic mirrors thumbnails, text, switches, and close button naturally without clipping or awkward wrapping.
4. **Published Share Card (`StepShare`, EN & AR):**
   - Orders `InvitationSeal`, `AN INVITATION` / `دعوة`, Fraunces/Amiri title, primary `Copy link` (or `Share the invitation` when `navigator.share` exists), secondary actions, and read-only private link field.
   - Aligns strictly to the editorial card grid with existing radii (`6px`/`10px`) and tokens; no confetti, no shadows, no extra badges.
   - Copy and native-share confirmations appear quietly via `StatusLine` or inline danger alert on clipboard denial.
5. **Guest Invitation Card (`GuestVisitView`, EN & AR):**
   - Displays the exact same 240×160 CSS/SVG `InvitationSeal` (`surface`, 8px inset inner frame, two thin fold lines, 48px oxblood wax seal with paper-colored `"O"`) as `StepShare`.
   - Removing the legacy background triangle eliminated visual double-envelope clutter; sending and receiving now read as one unified object.
   - In Arabic RTL, layout mirrors to right-alignment while `.om-seal-letter` stays `dir="ltr"` so `"O"` never flips.
6. **Walk HUD Hint (`Hint variant="hud"`, EN & AR):**
   - Uses the exact dark HUD surface (`max-width: 320px`), 20px Lucide icon, one direct sentence, and underlined `Got it` / `فهمت` action.
   - Positioned at `180px` above bottom on narrow portrait phones so it clears the 96px virtual joystick and partner presence chip completely with zero overlap.
   - Never obscures Exit, Menu, Chat, or Mic buttons, and hides immediately whenever any sheet, dialog, or Hold hands prompt opens.
7. **Walk Menu Preferences & Guide (`HudMenuSheet`, EN & AR):**
   - Adds `Feedback` hairline rows (`Interface sounds`, conditional 44px `Volume` slider, `Vibration`) and a `Guide` row cleanly inside the existing menu sheet.
   - Adds zero new persistent buttons to the 3D walk HUD, preserving the D32 `<= 4` phone HUD control cap.
   - Controls align cleanly with existing Graphics, Character, and Reactions rows in both EN and AR RTL.
8. **Canonical States (Offline Banner & Alerts, EN & AR):**
   - Offline banner renders calmly above the wizard with warm amber warning token, hairline border, and exact canonical EN/AR copy (`You're offline. Changes are saved on this device.`).
   - All empty, waking, slow-wait (10s), passcode, upload, and revoked states reuse `InlineAlert`, `EmptyState`, `ProgressBar`, and `Toast` with zero raw codes or exclamation marks.
   - Fits seamlessly into the existing quiet-gallery layout with zero layout shift (`CLS = 0.0014` on Create, `0` on Landing).

---

## 3. Performance Before vs After

| Metric | Before (Phase 9 Baseline) | After (Phase 10) | Budget / Status |
|---|---|---|---|
| Landing initial JS (gzip) | `57.8 kB` | **`57.8 kB`** (`+0.0 kB`) | `<= 100.0 kB` — **PASS** |
| Three.js on Landing | `0 bytes` (isolated) | **`0 bytes`** (isolated) | `0 B` — **PASS** |
| Landing initial CSS (gzip) | `11.0 kB` | **`12.0 kB`** (`+1.0 kB`) | `<= 20.0 kB` — **PASS** |
| Landing total phone first load | `198.6 kB` | **`199.7 kB`** (`+1.1 kB`) | `<= 600.0 kB` — **PASS** |
| How-It-Works phone `800w` max | N/A | **`30.6 kB`** | `<= 60.0 kB` — **PASS** |
| Creator additional JS chunks (gzip) | `42.2 kB` | **`47.4 kB`** (Guide & Feedback lazy) | `<= 250.0 kB` — **PASS** |
| Lighthouse Mobile Landing (4x CPU, Slow 4G) | `Perf 100 / A11y 100` | **`Perf 100 / A11y 100 / LCP 755 ms / CLS 0 / TBT 1 ms`** | **PASS** |
| Lighthouse Mobile Create (4x CPU, Slow 4G) | `Perf 100 / A11y 100` | **`Perf 98 / A11y 100 / LCP 2289 ms / CLS 0.0014 / TBT 38 ms`** | **PASS** |
| 3-Cycle JS Heap Growth (`Landing -> Steps 1..7 -> Landing`) | `-9.8%` | **`-9.5%`** (`3.06 -> 2.76 -> 2.77 MB`) | `<= 15%` — **PASS** |
| 360° Walk Stability (all 16 themes, phone & desktop) | Timeout (pre-fix regression) | **2/2 PASS** (`0` vanishing, `0` hidden) | **PASS** |
| New 3D render-loop overhead | `0` | **`0`** (zero per-frame React state or audio allocations) | **PASS** |

---

## 4. Clean-Profile First-Run Simulation (`tests/playwright/phase10.spec.ts`)
- **Profile:** Fresh clean Chromium phone (`390x844`, `hasTouch: true`) in both EN and AR.
- **Journey executed:** Landing (`01/02/03`) -> Story (dismiss first hint with `Hide all guides` visible) -> Size (`2` photos) -> Look (`Grand Gallery`) -> Photos (real CC0 plate PNG upload, EXIF stripped) -> Arrange (tap-to-place) -> Words (welcome message) -> 3D Preview (`canvas` + Exit) -> Share (Publish + `InvitationSeal` + Copy link) -> Isolated Guest context (`InvitationSeal` + AR RTL + Character + Walk + Menu Feedback & Guide).
- **Results:** `0` console/page errors, `0` dead ends, `0` raw status codes, `0` technical knowledge required, `0` token leaks in `om.guide.v1` or logs.
- **Honest disclaimer:** This is an automated Playwright simulation, **not** a human usability test. Real non-technical human usability testing is **`NOT TESTED`** (10-minute script ready at `docs/phase10/USABILITY_TEST_CHECKLIST.md`).

---

## 5. Verification Matrix & Test Counts

| Suite | Result | Details |
|---|---|---|
| Static Validators (`pnpm run validate`) | **PASS** | Schema valid, `16/16` themes valid, `38/38` WCAG AA contrast pairs PASS, `0` inline styles |
| Theme Richness (`pnpm run verify:richness`) | **PASS** | `16/16` themes passing (incl. `ottoman-turkish-palace`) |
| Typecheck (`pnpm run typecheck`) | **PASS** | `8/8` packages/apps (`0` errors) |
| Lint (`pnpm run lint`) | **PASS** | `0` errors, `0` warnings |
| Unit Tests (`pnpm run test`, Vitest) | **PASS** | **333 / 333** across 8 workspaces (`web` 191, `layout` 45, `shared` 35, `api-edge` 21, `realtime-edge` 21, `ui` 12, `api` 6, `realtime` 2) |
| Python Services (`pytest`) | **PASS** | **11 / 11** (`apps/ai/test_ai.py` 7/7 + `apps/media/test_media.py` 4/4) |
| Playwright Cross-Browser (`phase10.spec.ts` + `redesign.spec.ts`) | **PASS** | **31 / 31** passed across Chromium (`390x844`, `320x568`, `844x390`, `1440x900`), WebKit (`390x844`), Firefox (`1440x900`); 19-viewport matrix; `0` serious/critical `axe-core`; visual regression baselines updated & green |
| Playwright 360° Stability (`walk-stability-360.spec.ts`) | **PASS** | **2 / 2** PASS (`chromium-phone-primary` + `chromium-desktop`, all 16 themes, `0` vanishing) |
| Live Phase 10 E2E (`phase10_ux_polish_e2e.py`) | **PASS** | **6 / 6** PASS against live HF Space + Cloudflare Workers (`0` token leaks, `0` console errors) |
| Live Phase 9 E2E (`phase9_themes_avatars_e2e.py --live-ai-smoke`) | **PASS** | **10 / 10** PASS (16/16 API + 16/16 Web themes, Groq `qwen/qwen3.8-27b`, hijab sync, 5 emotes, Hold hands, 17/17 cleaned) |
| Live Phase 8 E2E (`phase8_ai_e2e.py`) | **PASS** | Live Groq `qwen/qwen3.8-27b` EN/AR, fallback, consent, `0` console errors |
| Live Phase 7 E2E (`phase7_wall_texts_e2e.py`) | **PASS** | **23 / 23** PASS (bilingual wall texts + live guestbook + clean delete) |
| Live Phase 6 E2E (`phase6_multiplayer_e2e.py --voice-mode live`) | **PASS** | **16 / 16** PASS (incl. LIVE LiveKit voice `outPkts=313`, `inBytes=34,451`, `energy=0.8212`, `0` unexpected errors) |
| Physical Android / iOS Handsets (real GPU, WebAudio, touch, real vibration) | **NOT TESTED** | No physical handset attached to automated runner |
| Real Screen Readers (NVDA, VoiceOver iOS, TalkBack Android) | **NOT TESTED** | No assistive-tech hardware/OS session attached |
| Real Non-Technical Human 10-Minute Usability Test | **NOT TESTED** | Script ready at `docs/phase10/USABILITY_TEST_CHECKLIST.md` |

---

## 6. Deployed Versions, URLs & Closure Status
- **Web (`AliiiS/museum-web`):** `https://aliiis-museum-web.static.hf.space` — commit `b101c2df73c1233b0fce5517cee8a67a41029428` (rollback: `180c83fac59cddea8d9f7c9ec2a89f929ee161c8`)
- **API (`our-museum-api`, unchanged):** `https://our-museum-api.our-museum-realtime-edge.workers.dev` — `0abe663a-8304-4d8b-98bd-a433fda94c7b`
- **Realtime (`our-museum-realtime`, unchanged):** `https://our-museum-realtime.our-museum-realtime-edge.workers.dev` — `f2b2afce-c171-4b4b-873d-dfce49c60e00`
- **Phase 10 Status:** All engineering, design-lock, accessibility-automation, performance, cross-browser, and live production deployment gates are **PASS**. Formal product closure awaits the supervisor's optional 10-minute real-human & real-phone check (`docs/phase10/USABILITY_TEST_CHECKLIST.md`, honestly marked **NOT TESTED**). Phase 11 has **NOT** been started.
