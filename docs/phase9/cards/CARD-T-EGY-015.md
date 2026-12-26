```
CARD T-EGY-015 (Stage 2 Pilot Integration & Real-Engine B14 Proof)
Goal: Integrate all 14 placed Egyptian Temple Blender 5.3 GLB assets into apps/web/src/themes/packs/egyptian-temple/theme.json, polish egy_palm fronds to 7 smooth spine points, suppress overlapping procedural columns when arch_column GLBs exist, verify full validation/lint/typecheck/tests/build/budgets, and capture real-engine B14 proof screenshots.
Spec references: B3, B6.9, B7, B8, B9, B12, B13, B14, A7
Acceptance checks:
  - 14/14 GLBs loaded, 0 failed
  - heroPlaced === true, heroInFrustum === true
  - meanWallLuminance >= 0.25
  - preview.webp 800x600 <= 80 KB
  - drawCalls <= 150, triangles <= 300,000
  - 4 phone (390x844) + 1 landscape (844x390) + 1 desktop (1280x720) captures ready for [NEON] T-EGY-GATE review
```
