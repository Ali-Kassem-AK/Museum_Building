# Landing Page Product Screenshots Capture Guide (`capture-landing.md`)

The three "How it works" photographs displayed on the Landing page (`apps/web/src/landing/LandingView.tsx`) are authentic 2x captures of the running **Our Museum** application, using only neutral CC0 landscape and museum plates (zero personal photos).

## Reproducible Capture Command

```powershell
pnpm --filter @our-museum/web build
python tools/redesign/capture_landing_shots.py
```

## Outputs (`apps/web/public/landing/`)

| Row | Files | Aspect / Sizes | Budget | Content |
|---|---|---|---|---|
| `01 Add your photos` | `how-01-photos-{1600,800}.webp` | 16:10 (1600x1000, 800x500) | `<= 120 kB` each | Real Step 4 Photos screen populated with 4 neutral CC0 gallery plates |
| `02 Arrange and write on the walls` | `how-02-arrange-{1600,800}.webp` | 16:10 (1600x1000, 800x500) | `<= 120 kB` each | Real Step 5 Arrange floor plan with placed framed artworks |
| `03 Share a private link` | `how-03-walk-{1600,800}.webp` | 16:10 (1600x1000, 800x500) | `<= 120 kB` each | Blender 5.3 Cycles editorial render (`tools/blender/build_walk_together.py`) of the two visitors walking side by side inside the sunlit gallery |

## Notes
- Source artworks are the verified CC0 plates under `tools/blender/assets/cc0_plates/` (credited in `docs/CREDITS.md`).
- Captured at `1280x800` at `device_scale_factor = 2` (2560x1600 native pixels) and downsampled with Lanczos filtering to `1600x1000` and `800x500` WebP.
- Re-run after Gates E and G so the three frames automatically show the final redesigned Photos, Arrange, and 3D Walk UI.
