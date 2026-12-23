# Phase 9 — Engine-Captured Theme Performance & Pixel Distinctness Report

- Seeded museum: **40 photos, seed `202640`** (identical layout & camera across all themes)
- Environment: Headless Chromium + SwiftShader (software WebGL; real phone FPS marked NOT TESTED)
- Closest pairwise pixel MAE across all 15 themes: **15.5 / 255** (`art-deco` vs `starry-night`)
- Contact sheet: `docs/phase9/themes/contact-sheet-phone.png`

| Theme ID | Category | Preview (KB) | Desktop Draw Calls | Desktop Tris | Textures | Props | Phone Tier | Phone Draw Calls | Phone Heap (MB) |
|---|---|---:|---:|---:|---:|---:|---|---:|---:|
| `grand-gallery` | classic | 17 | 30 | 10220 | 26 | 12 | low | 22 | 10.1 |
| `greek-roman-marble` | classic | 9.5 | 30 | 11166 | 25 | 15 | low | 22 | 10.1 |
| `renaissance-palazzo` | classic | 20.7 | 30 | 11278 | 27 | 18 | low | 22 | 10.1 |
| `gothic-cathedral` | classic | 12 | 31 | 12688 | 28 | 15 | low | 23 | 10.1 |
| `white-cube` | modern | 5.2 | 26 | 6250 | 28 | 5 | low | 18 | 10.1 |
| `industrial-loft` | modern | 13.3 | 31 | 13956 | 29 | 30 | low | 23 | 10.1 |
| `art-deco` | modern | 31.9 | 31 | 11548 | 27 | 26 | low | 23 | 10.1 |
| `scandinavian-cozy` | modern | 12.7 | 29 | 8994 | 29 | 22 | low | 21 | 10.1 |
| `egyptian-temple` | cultural | 15.5 | 31 | 15726 | 26 | 15 | low | 23 | 10.1 |
| `islamic-geometric-courtyard` | cultural | 28.8 | 31 | 14452 | 28 | 21 | low | 23 | 10.1 |
| `japanese-zen` | cultural | 23.5 | 30 | 8652 | 28 | 12 | low | 22 | 10.1 |
| `moroccan-riad` | cultural | 30.6 | 33 | 16156 | 27 | 29 | low | 25 | 10.1 |
| `cherry-blossom-garden` | dreamy | 12.7 | 29 | 19908 | 26 | 36 | low | 21 | 10.1 |
| `starry-night` | dreamy | 4.7 | 27 | 7824 | 27 | 18 | low | 19 | 10.1 |
| `cozy-cottage` | dreamy | 17.4 | 32 | 9678 | 28 | 18 | low | 24 | 10.1 |
