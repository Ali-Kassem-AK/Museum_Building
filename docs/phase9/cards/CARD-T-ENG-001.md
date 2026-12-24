```
CARD T-ENG-001
Goal: Fix all B0/B12 Look step UI defects on phones and headings, and upgrade artwork sizing & unlit/neutral surface rendering per B6 & B7.
Spec references: B0, B6, B7, B12, C5.1
Exact build steps:
  1. Remove stray focus outline on .om-h1-focusable in apps/web/src/shell.css (both :focus and :focus-visible).
  2. Update apps/web/src/creator/creator.css for B12: 1 card/row < 600px, 2 tablet, 3–4 desktop; remove 1-line ellipsis clamp on .om-look-desc so 2 full lines always render; stack Look footer cleanly in 2 rows < 600px (zero "C." truncation).
  3. Update StepLook.tsx & CreatorWizard.tsx: width=800 height=600 preview img, optional tap-selected-preview -> open 3D preview, om-wizard-actionbar-row--look class.
  4. Update ArtworkLayer.tsx so artwork image/video surfaces use MeshBasicMaterial({ toneMapped: false }) (unlit/neutral-lit per B7, never tinted by theme lighting) while keeping frames/mats lit normally.
  5. Run full validate/lint/typecheck/test/build/check-budgets and capture docs/phase9/cards/t-eng-001-look-phone-en.png at 390x844 EN.
  6. Write RESULT-T-ENG-001.md, commit & push, hand back to Neon.
```
