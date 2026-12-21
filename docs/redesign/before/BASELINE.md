# Baseline Audit — Our Museum (Before UI/UX Redesign)

- **Captured against:** branch `main` at commit `c4ec8a7`, live HF Static Space `AliiiS/museum-web` (`266a0778975e39006c6cc4ccca1adea192da795b`), live API Worker `our-museum-api` (`114b4a5c-81e4-40f4-9397-a8e2405e209a`).
- **Before screenshots:** 96 PNGs across 4 viewports (`desktop-1440x900`, `tablet-834x1194`, `mobile-390x844`, `landscape-844x390`) x 2 locales (`en`, `ar`) x 12 screens (`01-landing` through `12-guest-character`) under `docs/redesign/before/`.

## 1. Bundle & Asset Sizes (Local Production Build `apps/web/dist`)

| Asset | Raw (kB) | Gzip (kB) | Notes |
|---|---:|---:|---|
| `index-*.js` (Landing / main entry) | 1,326.92 | 372.08 | Eagerly bundles Three.js, R3F, drei, WalkDemo, SpikeA, SpikeB, both EN+AR i18n |
| `index-*.css` | 32.17 | 6.97 | Tailwind + pink-pastel tokens |
| `CreatorWizard-*.js` | 131.56 | 32.01 | Monolithic 1,730-line wizard + all 7 steps unsplit |
| `museumApiClient-*.js` | 86.78 | 26.49 | API + publish + guestbook + AI client |
| `ArtworkLayer-*.js` | 37.94 | 11.90 | 3D artwork streaming |
| `WallTextLayer-*.js` | 26.14 | 9.05 | 3D wall text rendering |
| `MultiplayerHud-*.js` | 19.11 | 4.81 | Multiplayer overlay |
| `GuestVisitView-*.js` | 10.80 | 3.08 | Guest flow |
| `LookCloserModal-*.js` | 10.69 | 3.39 | Artwork modal |
| `GuestbookModal-*.js` | 8.10 | 2.62 | Guestbook modal |
| `livekit-client.esm-*.js` | 645.60 | 171.09 | Lazy-loaded voice SDK |
| Other lazy chunks | 28.08 | 11.42 | `RemotePartnerRig`, `frameStyles`, `demoArtworks`, `generatedLayoutMeshData`, `WallTextPreview3D`, `GeneratedLayoutGeometry`, `ArtworkPointerMarker` |
| **Total `dist/assets`** | **2,364.3** | **654.9** | — |

## 2. Live First-Load Transfer & Google Fonts Payload (`https://aliiis-museum-web.static.hf.space`)

Measured via Chromium CDP (`Network.loadingFinished`, cache disabled):
- **Desktop 1440x900:** `1,374.12 kB` transferred (`1,298.96 kB` JS, `33.87 kB` CSS, `38.75 kB` Google Fonts EN Latin subset, 5 resources).
- **Mobile 390x844:** `1,374.13 kB` transferred (`1,298.96 kB` JS, `33.87 kB` CSS, `38.75 kB` Google Fonts EN Latin subset, 5 resources).
- External runtime font dependency: `fonts.googleapis.com` (`Quicksand`, `Nunito`, `Cairo`, `Aref Ruqaa`).

## 3. Baseline Walk Performance & HUD Footprint

Measured in headless Chromium + SwiftShader (`#walk`):
- **Desktop 1440x900:** `31 FPS` current (`33` avg, `30` rolling 10s min, `31.6 ms` frame time, `17` draw calls, `178` triangles, `9.5 MB` JS heap).
- **Mobile 844x390 landscape (4x CPU slowdown):** `60 FPS` current (`59` avg, `48` rolling 10s min, `17.0 ms` frame time, `17` draw calls, `178` triangles, `9.5 MB` JS heap).
- **Mobile 844x390 HUD Footprint (before, single-player only):** `43,700 px^2` = **13.3%** of screen area (exceeds 12% budget even before multiplayer dock pills).

## 4. Emoji & Structural Diagnosis Verification (Re-verified Against Repo)

| Claim in Spec Section 1 | Measured in Repo | Status |
|---|---|---|
| `apps/web/src/**/*.ts(x)` ~132 emoji lines | **132 lines** | Confirmed exact |
| `packages/ui/src/i18n/en.json` 21 emoji lines | **21 lines** | Confirmed exact |
| `packages/ui/src/i18n/ar.json` 21 emoji lines | **21 lines** | Confirmed exact |
| `packages/shared/src/wallText.ts` occasion templates contain emoji | **74 lines** | Confirmed |
| `packages/shared/src/aiRecommendations.ts` fallback texts contain emoji | **0 emoji lines** (does contain exclamation marks such as `"Happy Birthday!"`, `"Congratulations!"`, `"Eid Mubarak!"`) | Clarified — zero emojis currently, exclamations still require cleanup |
| `apps/ai/app.py` fallback texts contain emoji | **54 lines** | Confirmed |
| `CreatorWizard.tsx` ~1,630 lines | **1,730 lines** | Confirmed (slightly larger) |
| `StepWalls.tsx` ~811 lines | **852 lines** | Confirmed (slightly larger) |
| `AiRecommendationsPanel.tsx` ~872 lines | **912 lines** | Confirmed (slightly larger) |

Full line-by-line emoji inventory saved to `docs/redesign/before/emoji-occurrences.txt` (302 total lines across scanned files).
