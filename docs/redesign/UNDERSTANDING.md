# Understanding & Risk Analysis — Our Museum UI/UX Redesign

## 1. Goal in My Own Words

Transform **Our Museum** from a generic pink-pastel, emoji-heavy, monolith-coded prototype into a calm, editorial, mobile-first web app with a clear visual point of view ("A quiet private gallery"): warm paper neutrals (`#F7F4EE`), near-black ink (`#1D1B19`), a single oxblood accent (`#8E2F2F`), self-hosted OFL typography (`Fraunces` + `Inter` in English; `Amiri` + `IBM Plex Sans Arabic` in Arabic), a signature **museum placard** and **mat frame** visual system, real authored Blender and product imagery, ruthless subtraction of chrome noise, strict mobile-first ergonomics and performance budgets, and full EN + AR (RTL) parity—without breaking any existing 3D, layout, multiplayer, voice, guestbook, AI, security, or privacy logic, and without starting Phase 9.

## 2. Five Biggest Risks

1. **Mobile First-Load JS Budget (`<= 100 kB` gzip on Landing, `<= 600 kB` total transferred):**
   Currently `index-*.js` is **372.08 kB gzip** (`1,326.92 kB` raw) because `App.tsx` eagerly imports `WalkDemo`, `SpikeA`, and `SpikeB` (pulling in all of Three.js, React Three Fiber, and drei) as well as both EN and AR i18n bundles. We must strictly code-split `WalkDemo`, `SpikeA`, `SpikeB`, `CreatorWizard`, each wizard step, `GuestVisitView`, and dynamically load only the active locale's JSON so landing stays well under `100 kB` gzip JS and `600 kB` total transfer (including self-hosted fonts and the hero AVIF/WebP image).
2. **Breaking Existing E2E / Unit Tests While Reshaping Flows:**
   Moving Photo-AI consent out of Step 1 into Step 7 Share + Suggestions Sheet privacy dialog, moving secondary HUD controls (Guestbook, Language, Follow-Me, Selfie, Emotes) into the Menu Sheet, and updating canonical copy/H1 strings will break existing E2E selectors (`phase6_multiplayer_e2e.py`, `phase7_wall_texts_e2e.py`, `phase8_ai_e2e.py`) and Vitest string assertions (`creatorWizard.test.ts`, `aiRecommendations.test.ts`) unless we preserve every `data-testid` and update tests cleanly in the same commit where a flow intentionally relocates a control.
3. **HUD Performance & Footprint Over WebGL on Phones:**
   `backdrop-filter` over a live WebGL canvas stalls mobile GPUs, and unbounded React state updates or tall text pills violate the `< 1 ms/frame` HUD cost and `< 12%` landscape area budgets. Touch devices (`pointer: coarse`) must use solid `rgba(20,18,16,0.88)` with zero blur, memoized HUD components, ref-driven joystick/speaking indicators, and at most 4 persistent controls on phones.
4. **Arabic (RTL) Typography, Layout Mirroring, and Font Payload (`< 180 kB` first screen):**
   Mixing physical CSS directions (`left`/`right`/`ml`/`mr`), forcing uppercase or letter-spacing on Arabic, or preloading both languages' font sets would break RTL craft and blow the font payload budget. Every new style must use logical CSS properties (`ms-*`, `me-*`, `ps-*`, `pe-*`, `inset-inline-*`), Arabic must have `+10%` line-height, zero letter-spacing, zero uppercase, Western digits `0-9`, and dynamic language-specific font preloading.
5. **Refactoring `CreatorWizard.tsx` (1,730 lines) Without Regressing StrictMode/GC/Publish Invariants:**
   `CreatorWizard.tsx` manages StrictMode-safe `CreatorDraftController` history, transactional upload sessions (`UploadSessionCoordinator`), reference-aware media GC, and atomic Cloudflare D1/KV publish recovery. Extracting hooks (`useCreatorDraft`, `usePublish`, `useOwnerGuestbook`, `useAiSuggestions`) and per-step files must happen first as a zero-visual-change commit verified by the full Vitest suite before any UI restyle touches it.

## 3. Re-verification of Section 1 Diagnosis

All claims in Section 1 were checked directly against the repo (`docs/redesign/before/BASELINE.md`):
- Confirmed exact: `apps/web/src` has 132 emoji lines; `en.json` and `ar.json` each have 21 emoji lines; `wallText.ts` has 74 emoji lines; `apps/ai/app.py` has 54 emoji lines.
- Minor discrepancy noted: `packages/shared/src/aiRecommendations.ts` currently has **0** emoji lines (though it does contain exclamation marks like `"Happy Birthday!"` and `"Congratulations!"` that must be cleaned per Sections 10 and 11). File sizes are slightly larger than noted (`CreatorWizard.tsx`: 1,730 lines; `StepWalls.tsx`: 852 lines; `AiRecommendationsPanel.tsx`: 912 lines).

## 4. Ambiguities & Spec Conflicts Resolved (Most Restrained Option)

Each conflict or ambiguity below is also recorded in `docs/redesign/DECISIONS_LOG.md`:

1. **HUD `backdrop-filter` on Touch Devices (2A.6 vs 8.1):**
   2A.6 explicitly overrides 8.1: on touch devices (`pointer: coarse`), HUD surfaces use solid `rgba(20,18,16,0.88)` with **no blur**; `backdrop-filter: blur(12px)` applies only on `@media (hover: hover) and (pointer: fine)` small HUD elements.
2. **Portrait Orientation on Phones in Walk Mode (2A.3 & 8.2 vs Existing Phase 1 `LandscapeGate`):**
   Sections 2A.3 ("never lock orientation. Every screen works in both") and 8.2 ("Layout (landscape 844x390 and portrait 390x844)... never overlapping other controls on either orientation") supersede the Phase 1 portrait gate in `WalkDemo.tsx`. Walk mode will work seamlessly in both portrait (`390x844`) and landscape (`844x390`) without blocking portrait phones. The pure helper `shouldShowLandscapeGate` remains exported in `viewport.ts` so existing unit tests stay green, and `LandscapeGate.tsx` is cleaned of emoji/gradients.
3. **Step 2 Validation Bounds ("1 to 60" in 7.4 vs Existing `0 to 500` / `1 to 100` in Section 2 & `AGENTS.md`):**
   Section 2 mandates preserving business logic ("Do not break anything that works... You change presentation and UX flow, not business logic"). We preserve `0..500` photos and `1..100` videos, and use the calm inline phrasing style from 7.4 (`"Enter a number from 0 to 500."` / `"Enter a number from 1 to 100."`).
4. **Step 7 Internal ID (`"preview"`) vs Display Name (`"Share"`):**
   Keep internal `CreatorStepId` `"preview"` and `data-testid="wizard-step-tab-preview"` / `data-testid="step-preview"` for IndexedDB draft and E2E compatibility while displaying `07 Share` / `مشاركة` in UI chrome per 7.2/7.9.
5. **Step 1 Photo-AI Consent & Suggestions Sheet vs `phase8_ai_e2e.py`:**
   Follow 7.3 literally: remove Photo-AI consent and inline AI card walls from Step 1; open Suggestions in a `Sheet` via `Suggest ideas` (`ai-get-ideas-btn`); place Photo-AI consent in Step 7 Share's Privacy section AND via the Suggestions Sheet footer link (`How your photos and text are used` -> Privacy Dialog). Update `phase8_ai_e2e.py` and `aiRecommendations.test.ts` in the same commit as required by Section 2.
6. **Guest Flow Reveal -> Character Choice vs E2E Selectors:**
   Follow 7.10 literally (Invitation Reveal card with `AN INVITATION`, museum title, optional creator name, primary `Enter the museum` -> Character choice `Her`/`Him` with static renders and primary `Continue`) while retaining `data-testid="guest-gift-box"`, `data-testid="guest-unwrap-btn"`, `data-testid="guest-character-select"`, `data-testid="guest-char-female"`, `data-testid="guest-char-male"`, and `data-testid="guest-enter-3d-btn"`.
7. **HUD Secondary Controls in Menu Sheet vs `phase6_multiplayer_e2e.py` & `phase7_wall_texts_e2e.py`:**
   Follow 8.2 literally (Exit, Mic, View, Menu at top; Partner chip and Chat at bottom; Language, Sound, Character, Guestbook, Photo/Selfie, Together/Follow-Me, Reactions/Emotes inside Menu Sheet), keeping all `data-testid`s and updating the two E2E scripts in the same commit to open the Menu Sheet first.
8. **Blender MCP vs Headless Blender 5.3 CLI:**
   Live Blender GUI MCP at `localhost:9876` is currently closed, while local Blender 5.3 (`C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`) is installed and runnable headlessly via `--background --python <script.py>`. Per the `blender` skill and Section 2B.2 ("commit the Python scene-building scripts and `render.py` under `tools/blender/`... Every output must be regenerable with one command"), we author reproducible Cycles + OpenImageDenoise Python scripts in `tools/blender/` and execute them directly with Blender 5.3 headless (with Playwright real-scene captures for any theme preview or character portrait where scene fidelity wins).
9. **Step 4 Upload Drop Zone Hint (HEIC support):**
   Section 7.6 suggests hint text `"JPEG, PNG, HEIC, MP4. Location data is removed before upload."` Wait: `mediaProcessor.ts` currently accepts `image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm` (not HEIC unless browser decodes it). Honesty rule (`AGENTS.md` #6) + Section 2 (don't change backend/media codec policy): display `"JPEG, PNG, WebP, MP4, WebM. Location data is removed before upload."` so we never promise HEIC support that fails on Chrome/Windows/Android! Logged in `DECISIONS_LOG.md`.
10. **Landing Hero Copy vs 2B.2 Blender Render:**
    Section 7.1 wireframe shows the hero frame caption `"A room in a finished museum" / "Alexandria, 2026"` and Section 2B.2 specifies the hero image is the chosen Blender Cycles architectural gallery render (cropped 16:10 desktop, 4:3 tablet, 4:5 phone, under 80 kB AVIF/WebP on phone), while the 3 "How it works" frames are real product screenshots. We follow 2B.2 + 7.1 together: Blender Cycles hero render in the hero mat frame + 3 real product screenshots in the 3 "How it works" mat frames.
