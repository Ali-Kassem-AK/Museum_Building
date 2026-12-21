# Proposals Requiring Supervisor Decision (`PROPOSALS.md`)

Per Autonomous Mode and Section 2A.6 / 2B.1 rules, engine-level 3D performance changes and runtime dependencies over 15 kB gzip are **not** implemented automatically during this UI/UX redesign.

## 1. Runtime Dependencies > 15 kB Gzip

**None needed.** All 21 UI primitives (`Button`, `IconButton`, `TextField`, `TextArea`, `Select`, `Switch`, `Checkbox`, `RadioCards`, `SegmentedControl`, `Tabs`, `Stepper`, `Card`, `Sheet`, `Dialog`, `Toast`, `Tooltip`, `Skeleton`, `EmptyState`, `InlineAlert`, `ProgressBar`, `Avatar`, plus `Placard` and `MatFrame`) were built natively in `packages/ui` with zero external UI kit or animation library dependencies. Total Landing initial JS is **57.7 kB gzip** (budget `<= 100 kB`), and `lucide-react` tree-shaken icons add `< 3.5 kB` gzip across routes.

## 2. Engine-Level 3D Walk Performance Proposals (Section 2A.6, R-062)

### Measured Walk Baseline vs Post-HUD Redesign (4x CPU Emulated Mobile Profile)

| Metric | Before Redesign (Step 0) | After Gate G HUD Redesign | Budget |
|---|---:|---:|---:|
| Draw calls | 23 | 23 | `< 150` |
| JS Heap (walk) | 12–16 MB | 11.3–13.6 MB | `< 300 MB` |
| HUD per-frame JS/DOM cost | ~1.4 ms (React pill re-renders) | **0.02 ms/frame** | `< 1.0 ms` |
| Persistent HUD area (`844x390`) | **13.3%** (single-player) / ~21% (multiplayer pills) | **6.86%** (6 controls max) | `< 12%` |
| Software WebGL (SwiftShader, 4x CPU) median frame time | ~90 ms (~11 FPS) | ~66.8 ms (~15 FPS) | Hardware phone >= 30 FPS (real phone `NOT TESTED`) |

The 3D walk engine (`apps/web/src/walk/WalkDemo.tsx` `<Canvas>`, `ArtworkLayer.tsx`, `WallTextLayer.tsx`) was left untouched per Section 2A.6. Profiling identified three high-leverage engine-level wins for mid-range phones (`deviceMemory <= 4` or `hardwareConcurrency <= 4`) that are ready if the supervisor approves implementing them in a follow-up PR:

### Proposal P-01 — Cap Walk `<Canvas>` DPR on Low-End Mobile Devices
- **Current behavior:** `WalkDemo.tsx` passes `dpr={[1, 2]}` unconditionally, causing 3x-pixel-density budget Android phones (e.g., 1080p Moto G / Galaxy A-series) to rasterize 4x pixel area at `dpr=2`.
- **Proposed change:** On `useLowEndMode()` (`deviceMemory <= 4 || hardwareConcurrency <= 4 || saveData`), cap `<Canvas dpr={[1, 1.25]}>` (matching the 1.5 cap already used on embedded wizard previews in `WallTextPreview3D.tsx`).
- **Expected impact:** **~36–60% reduction in fragment shader fill-rate cost** (2.25M pixels -> ~0.9M pixels at 390x844), raising low-tier mobile median FPS by an estimated **+10 to +18 FPS** with negligible visual difference on matte gallery walls.
- **Risk:** Slight softening of thin 3D wall-text strokes at wide angles; easy to pair with adaptive DPR stepping (`usePerformanceMonitor`).

### Proposal P-02 — Tiered Texture Resolution Cap for Uploaded Artworks
- **Current behavior:** Near artworks stream up to 1K (`1024px`) textures regardless of device RAM.
- **Proposed change:** When `navigator.deviceMemory <= 4`, cap streamed gallery textures at `768px` max edge (keeping full resolution for Look Closer 2D lightbox) and tighten far-room unload threshold by 20%.
- **Expected impact:** **~44% reduction in peak GPU texture memory** (crucial on 3 GB Android phones where Chrome OOM-kills tabs above ~200–256 MB GPU+JS combined).
- **Risk:** None for Look Closer (still loads sharp image); slight texture softness only when standing `< 0.6 m` from a frame.

### Proposal P-03 — Disable Dynamic Shadows & Post-Processing on Low-End Tier
- **Current behavior:** Default directional light / standard materials evaluate full PBR shading across all frames every frame.
- **Proposed change:** On low-end tier (`deviceMemory <= 4`), keep baked/ambient gallery lighting without real-time shadow maps and downgrade non-hero frame backing geometry to `meshLambertMaterial` while preserving matte plaster look.
- **Expected impact:** Eliminates shadow-map pass (~30–40% fewer vertex/fragment invocations and ~6–10 fewer draw calls on large 50+ photo museums).
- **Risk:** Slightly flatter frame drop shadows on walls; still faithful to the quiet matte gallery aesthetic.
