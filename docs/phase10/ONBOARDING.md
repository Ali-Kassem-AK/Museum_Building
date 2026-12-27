# Phase 10 — Onboarding & Contextual Guide Architecture (`docs/phase10/ONBOARDING.md`)

## 1. Landing "How it works" (`apps/web/src/landing/LandingView.tsx`)
Three editorial rows separated by `1px var(--om-line)` hairlines with `Fraunces` numerals `01`, `02`, `03` and real 16:10 captures framed inside `<MatFrame>`:
- **01 — Tell its story / احكِ قصته:** Look step capture (`how-01-look-{en,ar}-{800,1600}.{avif,webp}`)
- **02 — Hang your pictures / علّق صورك:** Arrange step capture (`how-02-arrange-{en,ar}-{800,1600}.{avif,webp}`)
- **03 — Walk through together / تجوّلا معًا:** Live 3D walk with two avatars (`how-03-walk-{en,ar}-{800,1600}.{avif,webp}`)

All images use `<picture>` with AVIF + WebP `srcset`, `loading="lazy"`, Arabic captures for Arabic locale, and strictly `<= 60 KB` at `800w` for phones. Primary `Create a museum` remains the sole filled CTA; `I have an invitation link` remains a quiet underlined text link.

## 2. Inline Creator Hints (`packages/ui/src/components/Hint.tsx`)
- Sits strictly **inside the page flow** directly below the step heading (never floating over inputs or sticky bars).
- Tokens: `1px solid var(--om-line)`, `var(--om-surface)`, `10px` radius, `16px` padding, `<Placard label="GUIDE · NN" />`, one calm sentence (`14/20` ink), framed `96×72` real step capture on inline-end, `Got it` / `فهمت` action, and `Hide all guides` / `إخفاء كل الإرشادات` strictly on the first unseen hint (`isFirstHostHint`).
- Enter motion: `200 ms cubic-bezier(0.2, 0, 0, 1)` fade + `8px` rise; instant on `prefers-reduced-motion: reduce` or `data-low-end="true"`.
- Semantic `<section role="region" aria-label="...">` that never steals keyboard focus.

## 3. Trigger-Driven Walk Hints (`apps/web/src/walk/WalkDemo.tsx`)
- Rendered as a dark HUD caption bar (`Hint variant="hud"`, max `320px`, bottom-center above controls, safe-area aware, never blocking joystick or HUD buttons) with a `20px` Lucide icon, one sentence, and `Got it` / `فهمت`.
- Six real triggers (evaluated on a 1 s ref-only timer, zero R3F render-loop impact): `first_frame`, `walked_5s` (cumulative 5 s walking), `near_artwork` (`<= 2.4 m`), `partner_joins`, `partner_close` (`<= 1.6 m`), `partner_speaks`.
- Desktop vs touch wording (`viewport.isCoarsePointer`). Mobile `walked_5s` accurately guides `"Open the menu to change the view."` / `"افتح القائمة لتغيير المنظور."` because mobile View controls live inside the Menu Sheet (preserving D32's `<= 4` persistent phone HUD button cap).
- Rate-limited to at most one new hint per `20 s`, automatically hidden while any sheet, dialog, Look Closer, Sculpture Closer, nearby video bar, or Hold hands request is open.

## 4. Reopenable `GuideSheet` (`packages/ui/src/components/GuideSheet.tsx`)
- **Creator:** `CircleHelp` `IconButton` in the top bar (`data-testid="creator-guide-btn"`, label `Guide` / `الدليل`), lazy-loaded via `CreatorGuideModal.tsx`.
- **Walk:** `Guide` row inside `HudMenuSheet` (`data-testid="hud-menu-guide-btn"`, zero new persistent HUD buttons), lazy-loaded via `WalkGuideModal.tsx`.
- Lists all rows with `120×90` framed real captures (Creator) or `20px` Lucide icons (Walk) + identical hint copy, hairline separated, with `FeedbackPreferencesSection` and `Show hints again` / `أظهر الإرشادات مجددًا` in the footer.

## 5. Persistence (`apps/web/src/lib/guideState.ts`)
- Stored strictly in `localStorage` under `om.guide.v1`:
  `{ "version": 1, "host": { "seen": [], "hidden": false }, "guest": { "seen": [], "hidden": false } }`.
- Zero tokens, museum titles, names, or user content are stored.
- Corrupt JSON resets cleanly to defaults; unavailable `localStorage` degrades transparently to in-memory state.
- `Start over` clears only the IndexedDB draft, preserving `om.guide.v1`; only `Show hints again` inside `GuideSheet` resets guide state.
- Upgrading `CURRENT_GUIDE_VERSION` keeps previously seen IDs and surfaces only newly introduced hint IDs.
