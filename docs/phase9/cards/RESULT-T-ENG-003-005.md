```
RESULT T-ENG-003 / T-ENG-004 / T-ENG-005
Files:
  - apps/web/src/themes/kit/anchorPlacement.ts (B8 deterministic anchor placement, strict 1.0 m art clearance, 0.6 m doorway clearance, 1.2 m walkway span guard, entrance-room hero placement)
  - apps/web/test/anchorPlacement.test.ts (6 tests covering determinism, hero placement, smallRoomScale, entrance room visibility, art/doorway clearance)
  - apps/web/src/themes/runtime/glbAssetLoader.ts (selectGlbLod extended with forceLod0 parameter)
  - apps/web/src/themes/kit/ThemeGlbLayer.tsx (forceLod0 when inspected, passes full GlbModelPlacement to onInspectModel)
  - apps/web/src/themes/kit/ThemedMuseumScene.tsx (threaded inspectedModelId and GlbModelPlacement callback; removed unused ThemeModelAsset import)
  - apps/web/src/walk/GeneratedLayoutGeometry.tsx (threaded inspectedModelId and GlbModelPlacement callback)
  - apps/web/src/walk/SculptureCloserModal.tsx (B9 single-WebGL-context orbit backdrop with drag, two-finger pinch, wheel zoom, stationary-tap dismiss, Escape, EN+AR i18n placard, clampInspectOrbit & computeInspectCameraPosition)
  - apps/web/src/walk/hud.css (.om-sculpture-closer-backdrop, .om-sculpture-closer-hint)
  - apps/web/src/walk/WalkDemo.tsx (inspectOrbitRef in WalkRigLoop, handleInspectPlacement/handleCloseInspection, captureParams pins FOV=60 & eye height 1.55 m)
  - apps/web/test/sculptureCloser.test.ts (3 tests covering orbit clamping, floor height clamp, forced LOD0)
  - packages/ui/src/i18n/en.json & ar.json (walk.featurePlacard, walk.featureClose, walk.featureHint)
  - scripts/validate-themes.mjs (B3 per-role LOD0 KB caps: hero 450, statue 220, furniture 90, small 40, arch_*/frame 60)
  - scripts/capture-theme-previews.mjs (room selection prioritizes room containing heroPos)
  - tools/blender/phase9_lib/pipeline.py (py_compile verified)
Commands and output:
  - python -m py_compile tools/blender/phase9_lib/pipeline.py -> exit 0
  - pnpm run validate -> exit 0 (15/15 theme packs valid, 38/38 contrast pairs PASS, inline styles PASS)
  - pnpm run lint -> exit 0 (0 errors, 0 warnings)
  - pnpm run typecheck -> exit 0 (9/9 workspaces clean)
  - pnpm --filter @our-museum/ui test -> 3 files, 18 passed
  - pnpm --filter @our-museum/web test -> 27 files, 179 passed (anchorPlacement 6/6, sculptureCloser 3/3, glbAssetLoader 4/4, themeSystem 9/9)
  - pnpm run build -> exit 0 (apps/web built in 6.85s)
  - node scripts/check-budgets.mjs -> ALL BUDGETS PASS
Numbers:
  - Landing initial JS (gzip): 57.8 kB (<= 100.0 kB); Three.js isolated: 0 bytes
  - Landing initial CSS (gzip): 11.0 kB (<= 20.0 kB)
  - Landing total phone first load: 198.6 kB (<= 600.0 kB)
  - Creator additional JS chunks (gzip): 44.7 kB (<= 250.0 kB)
  - Tests: @our-museum/ui 18/18, @our-museum/web 179/179
  - Themes validated: 15/15 (gz 7.2-34.3 KB, frame-wall contrast 1.81:1-15.52:1)
Deviations: none
Questions: none
Commit: 032ac68
```
