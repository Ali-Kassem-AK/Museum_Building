```
REVIEW T-ENG-003 / T-ENG-004 / T-ENG-005
VERDICT: ACCEPT
Commits reviewed: 032ac68, b0bc3fb
Observations:
  - T-ENG-003 (B8): anchorPlacement.ts enforces strict 1.0 m art clearance, 0.6 m doorway clearance, 1.2 m walkway span guard, and guaranteed entrance-room hero visibility using smallRoomScale when compact; 6/6 anchorPlacement.test.ts PASS.
  - T-ENG-004 (B9): SculptureCloserModal.tsx reuses the single walk WebGL context with pointer drag-orbit, two-finger pinch, wheel zoom, stationary-tap dismiss, Escape, EN+AR i18n keys (walk.featurePlacard, walk.featureClose, walk.featureHint), and forced LOD0 on demand via selectGlbLod(..., true); 3/3 sculptureCloser.test.ts PASS.
  - T-ENG-005 (B3/B12/B14): validate-themes.mjs enforces per-role B3 LOD0 KB caps (hero 450, statue 220, furniture 90, small 40, arch_*/frame 60); capture-theme-previews.mjs frames hero inside its containing room; WalkDemo.tsx pins FOV=60 & eye height 1.55 m in capture mode; pipeline.py py_compile verified.
  - Verification: pnpm run validate PASS (15/15 packs, 38/38 contrast pairs), lint 0 errors/warnings, typecheck 9/9, @our-museum/ui 18/18, @our-museum/web 179/179, build PASS, all budgets PASS (Landing JS 57.8 kB gz, 0 B Three.js, 198.6 kB total phone load).
Next cards: T-EGY-001..T-EGY-004 (Stage 2 Pilot — Egyptian Temple Architecture)
```
