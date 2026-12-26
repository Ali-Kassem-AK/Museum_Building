```
CARD T-ENG-002
Goal: Add additive models[] schema support for Blender-built GLB assets, build Three.js GLTFLoader + MeshoptDecoder progressive LOD loader (anisotropy <= 4, single-theme disposal, diagnostics), configure ACESFilmic tone mapping + B7 warm-key/cool-fill/floor-bounce lighting, and add ThemeGlbLayer.tsx (3-stage progressive load w/ 300 ms fade, 4 m LOD0/LOD1 swap, ambient anim pause on low/hidden).
Spec references: B3, B7, B13, B14, C3.2, P9-D09
Outputs: packages/shared/src/theme.ts, packages/shared/schemas/theme.schema.json, apps/web/src/themes/runtime/glbAssetLoader.ts, apps/web/src/themes/kit/ThemeGlbLayer.tsx, updated ThemedMuseumScene.tsx, WalkDemo.tsx, ThemePreviewModal.tsx, apps/web/test/glbAssetLoader.test.ts.
```
