# Requirements Traceability Matrix (`REQUIREMENTS.md`)

One row per concrete requirement in the prescriptive UI/UX redesign spec (Sections 0–17).
Statuses: `TODO` | `IN PROGRESS` | `DONE` | `BLOCKED` | `DEVIATION`.

| ID | Section | Requirement (short) | Status | Evidence | Notes |
|---|---|---|---|---|---|
| R-001 | 0 / Auto | Work continuously in autonomous mode on branch `redesign/ui-ux` without force-pushing or deleting branches/data | IN PROGRESS | Branch `redesign/ui-ux` created from `c4ec8a7` | Merge to `main` only after all checks pass |
| R-002 | 0 / Auto | Maintain `docs/redesign/PROGRESS.md` after every slice with current step, last commit, next action, rollback, open BLOCKED rows | IN PROGRESS | `docs/redesign/PROGRESS.md` | Updated after every slice |
| R-003 | 0 / Auto | Do not start Phase 9 and add no new product features | IN PROGRESS | Scope guardrail | Verified at final audit |
| R-004 | 0.1 | Implement every specified color, font, size, spacing value, layout, animation, and string literally | TODO | — | Checked per slice |
| R-005 | 0.1 | Log every silent choice and conflict resolution in `docs/redesign/DECISIONS_LOG.md` with reason and runner-up | IN PROGRESS | `docs/redesign/DECISIONS_LOG.md` (DL-01..DL-12) | Updated as choices arise |
| R-006 | 0.1 | Run Slop Audit (Section 3) before every checkpoint and save filled checklist alongside screenshots | TODO | — | Enforced at Gates 0, A–G |
| R-007 | 0.2 | Read AGENTS, TASKS, DECISIONS, SPEC, ARCHITECTURE, PHASE7, PHASE8, `apps/web/src/`, `packages/ui/src/` first | DONE | Inspected in Step 0 session | All files read before edits |
| R-008 | 0.2 | Capture "before" screenshots of every screen on desktop (1440x900), tablet (834x1194), mobile (390x844), landscape (844x390) in EN and AR | DONE | `docs/redesign/before/` (96 PNGs verified) | 12 screens x 4 viewports x 2 locales |
| R-009 | 0.2 | Re-verify Section 1 diagnosis against the repo and document discrepancies | DONE | `docs/redesign/before/BASELINE.md`, `docs/redesign/UNDERSTANDING.md` | Confirmed exact emoji counts; noted `aiRecommendations.ts` has 0 emoji |
| R-010 | 0.3 | Write `docs/redesign/UNDERSTANDING.md` (goal, 5 biggest risks, ambiguities/conflicts) before touching code | DONE | `docs/redesign/UNDERSTANDING.md` | Written in Step 0 |
| R-011 | 0.3 | Build comprehensive `docs/redesign/REQUIREMENTS.md` traceability matrix (200+ atomic rows) before touching code | DONE | `docs/redesign/REQUIREMENTS.md` (245 rows) | Created in Step 0 |
| R-012 | 0.3 | Perform mid-task re-audits after Gate C, Gate E, and Gate G | TODO | — | Logged in `PROGRESS.md` |
| R-013 | 0.3 | Perform full final audit pass across Sections 0–17 leaving zero TODO/IN PROGRESS rows | TODO | — | Before final report |
| R-014 | 2 | Do not break 3D engine, layout generator, realtime, API, LiveKit voice, guestbook, publish/share security, EXIF stripping, autosave, undo/redo | TODO | — | Verified via Vitest, pytest, live E2E |
| R-015 | 2 | Preserve all `data-testid` attributes used by Phase 6/7/8 E2E and Vitest suites (or update tests in same commit if flow relocates control) | TODO | — | Audited at each step |
| R-016 | 2 | All user-visible strings go through `packages/ui/src/i18n/{en,ar}.json` with native Arabic copy | TODO | — | Checked in Step 9 & i18n tests |
| R-017 | 2 | Use logical CSS properties only (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start`, `end`, `inset-inline-*`); zero physical `left`/`right`/`ml-`/`mr-` in new chrome | TODO | — | Verified by lint/grep check |
| R-018 | 2 | Keep `$0/month` hosting (HF Static Space + Cloudflare Workers); no paid fonts or external API keys | TODO | — | Verified at build & deploy |
| R-019 | 2 | Self-host OFL subsetted woff2 fonts in `apps/web/public/fonts/` with `font-display: swap`; no Google Fonts at runtime for UI chrome | TODO | — | Wall-text `fontLoader.ts` kept for 3D styles |
| R-020 | 2 | No heavy UI kits (MUI/Chakra/Ant/Mantine/shadcn); no runtime dep > 15 kB gzip without proposal | DONE | `docs/redesign/DECISIONS_LOG.md` (DL-12) | Built native `packages/ui` primitives |
| R-021 | 2 | Icons via `lucide-react` per-icon tree-shaken imports or inline SVG only | TODO | — | Checked in Gate A+ |
| R-022 | 2 | Chrome is light-theme only (dark translucent only for in-museum HUD) | TODO | — | Verified across all screens |
| R-023 | 2 | Never put secrets in frontend, never log tokens, never display raw error messages or status codes | TODO | — | Enforced by `packages/ui/src/errors.ts` |
| R-024 | 2A.1 | Report all performance numbers on 4x CPU slowdown + Slow 4G mobile emulated profile | TODO | — | Measured in Gate A, B, G, QA |
| R-025 | 2A.2 | Verify Playwright viewport matrix: 280x653, 320x568 | TODO | — | Smallest phones & folded foldables |
| R-026 | 2A.2 | Verify Playwright viewport matrix: 360x800, 375x667, 390x844, 393x852, 412x915, 430x932 | TODO | — | Common phones (EN & AR) |
| R-027 | 2A.2 | Verify Playwright viewport matrix: landscape 667x375, 844x390, 915x412 (with safe areas) | TODO | — | Landscape phones (EN & AR) |
| R-028 | 2A.2 | Verify Playwright viewport matrix: tablets 744x1133, 834x1194 (portrait & landscape), 1024x768 | TODO | — | Tablets (EN & AR) |
| R-029 | 2A.2 | Verify Playwright viewport matrix: desktop 1280x720, 1440x900, 1920x1080, 2560x1440 (max widths capped) | TODO | — | Desktops (EN & AR) |
| R-030 | 2A.2 | Run Playwright device matrix in `chromium`, `webkit`, and `firefox` projects (mark untested real browsers NOT TESTED) | TODO | — | Configured in Playwright config |
| R-031 | 2A.3 | Mobile-first CSS (`min-width` breakpoints `sm 480`, `md 768`, `lg 1024`, `xl 1280`); no desktop-first `max-width` overrides | TODO | — | Audited in CSS & Tailwind |
| R-032 | 2A.3 | Use `clamp()` for fluid display/h1 sizing and `@container` queries for shared components | TODO | — | Applied in typography & shared cards |
| R-033 | 2A.3 | Never use `100vh`; use `100dvh` / `100svh` | TODO | — | Checked via grep test |
| R-034 | 2A.3 | Set viewport meta: `width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content` (no `user-scalable=no` or `maximum-scale=1`) | TODO | — | `apps/web/index.html` |
| R-035 | 2A.3 | Pad every fixed/sticky element with `env(safe-area-inset-*)` on all 4 sides in portrait and landscape | TODO | — | Top bar, action bar, sheets, HUD, toasts, joystick |
| R-036 | 2A.3 | Zero horizontal scroll down to 280px; long text/names wrap or ellipsize cleanly | TODO | — | Automated Playwright overflow assertion |
| R-037 | 2A.3 | Layout survives 200% text scaling and 400% zoom without clipped text or overlapping controls (`rem`-based type) | TODO | — | Verified in Playwright |
| R-038 | 2A.3 | Never lock orientation; every screen works in portrait and landscape; landscape wizard action bar compact (48px) and hides hint | TODO | — | Verified in Playwright & `WalkDemo` |
| R-039 | 2A.3 | On-screen keyboard handling via `visualViewport`: focused field visible, sticky action bar rides above keyboard, sheets resize | TODO | — | Tested on Steps 1,2,6,7, Passcode, Guestbook |
| R-040 | 2A.3 | Thumb-zone primary actions in bottom third; destructive actions at least 16px from primary actions | TODO | — | Checked on all wizard steps & dialogs |
| R-041 | 2A.3 | No hover-only behavior; wrap hover styles in `@media (hover: hover) and (pointer: fine)`; tooltips also work on focus/long-press | TODO | — | Enforced in CSS & `Tooltip` primitive |
| R-042 | 2A.3 | Touch targets >= 44x44px for every control, >= 48px for primary actions, >= 8px gap between adjacent targets | TODO | — | Verified by Playwright check |
| R-043 | 2A.4 | Form inputs: `font-size >= 16px`, proper `inputMode`, `autoComplete`, `enterKeyHint`, `autoCapitalize`, `spellCheck`; passcode `autocomplete="off"` | TODO | — | Applied in `TextField`, `TextArea`, Passcode |
| R-044 | 2A.4 | Global touch CSS: `touch-action: manipulation`, `-webkit-tap-highlight-color: transparent`, `overscroll-behavior: contain` in sheets/lists, `overscroll-behavior: none` in 3D walk | TODO | — | `apps/web/src/index.css` & `Sheet` |
| R-045 | 2A.4 | Sheets/Dialogs lock body scroll without layout jump; mobile sheet pushes `history` state so back button closes sheet; 20px edge inset; swipe-down 8px slop only when scrolled to top | TODO | — | Implemented in `Sheet` & `Dialog` |
| R-046 | 2A.4 | Touch drag-and-drop (Arrange): 250ms long-press lift (scale 1.04), auto-scroll, `accent-soft` drop highlight, tap-to-select alternative, pinch zoom/pan on plan without blocking page scroll | TODO | — | Implemented in `StepArrange` |
| R-047 | 2A.4 | `user-select: none` and `-webkit-touch-callout: none` on HUD, joystick, and draggables only; body text stays selectable | TODO | — | Checked in CSS |
| R-048 | 2A.4 | Lifecycle: handle `visibilitychange` & `pagehide` (pause timers/animations, flush autosave), plus `online`/`offline` events with offline alert & reconnected toast | TODO | — | Implemented in App shell & creator draft hook |
| R-049 | 2A.5 | Budget: Landing initial JS <= 100 kB gzip (no Three.js, no creator code, no inactive locale JSON) | TODO | — | Enforced by `scripts/check-budgets.mjs` |
| R-050 | 2A.5 | Budget: Landing initial CSS <= 20 kB gzip | TODO | — | Enforced by `scripts/check-budgets.mjs` |
| R-051 | 2A.5 | Budget: Landing total transferred on first load <= 600 kB including fonts & hero image | TODO | — | Enforced by `scripts/check-budgets.mjs` |
| R-052 | 2A.5 | Budget: Hero image on phone <= 80 kB (AVIF + WebP fallback, `srcset`, `sizes`, `fetchpriority="high"`, eager) | TODO | — | Enforced by `scripts/check-budgets.mjs` |
| R-053 | 2A.5 | Budget: Creator route additional JS <= 250 kB gzip on top of landing, each step code-split | TODO | — | Enforced by `scripts/check-budgets.mjs` |
| R-054 | 2A.5 | Budget: LCP < 2.5s, INP < 200ms, CLS < 0.05, TBT < 200ms on Landing & wizard steps (throttled mobile) | TODO | — | Measured with Lighthouse CI |
| R-055 | 2A.5 | Budget: 3D chunk loaded only on preview / Arrange 3D / walk, never in landing or creator initial load | TODO | — | Verified in Vite build & Playwright network |
| R-056 | 2A.5 | Budget: Walk median 30+ FPS, 1st percentile frame time < 50ms on reference profile; HUD cost < 1 ms/frame | TODO | — | Measured in Gate G |
| R-057 | 2A.5 | Budget: Walk draw calls < 150 and JS heap < 300 MB | TODO | — | Measured in Gate G |
| R-058 | 2A.5 | Add `scripts/check-budgets.mjs` wired into `pnpm run validate` and CI (`.github/workflows/ci.yml`) | TODO | — | Gate A deliverable |
| R-059 | 2A.5 | Add Lighthouse CI config (mobile preset, throttled) for Landing and `#create` | TODO | — | Gate A deliverable |
| R-060 | 2A.6 | Preload next wizard step chunk on `requestIdleCallback` and `pointerenter`/`touchstart` of Continue button | TODO | — | Implemented in `CreatorWizard` |
| R-061 | 2A.6 | One WebGL context at a time; wizard embedded 3D previews render on demand, cap DPR at 1.5, pause via `IntersectionObserver` & `visibilitychange`, dispose on unmount | TODO | — | `WallTextPreview3D.tsx` |
| R-062 | 2A.6 | Do not alter 3D walk engine; document any engine-level perf ideas with numbers in `docs/redesign/PROPOSALS.md` | TODO | — | Checked in Gate G |
| R-063 | 2A.6 | HUD perf: zero per-frame React state updates, refs+transform for joystick/speaking, throttle presence/chat <= 4/sec, `React.memo`, no inline object/array props | TODO | — | Checked in Gate G |
| R-064 | 2A.6 | HUD blur override: solid `rgba(20,18,16,0.88)` no blur on `pointer: coarse`; `blur(12px)` only on desktop small elements; animate only `transform` & `opacity`; `will-change` removed after | TODO | — | Checked in Gate G |
| R-065 | 2A.6 | Photo grid windowing above 60 items (in-house hook, no lib), `content-visibility: auto`, `decoding="async"`, `img.decode()` fade-in, no full-res blobs in React state | TODO | — | Implemented in `StepPhotos` |
| R-066 | 2A.6 | Lazy 11 wall-style canvas thumbnails rendered 1 per animation frame when visible in idle callback, cached by text+style key; `startTransition` & `useDeferredValue` for typing | TODO | — | Implemented in `StepWords` |
| R-067 | 2A.6 | Upload concurrency <= 3 on `pointer: coarse` or `saveData` / `2g`/`3g` connection | TODO | — | Verified in `useCreatorDraft` |
| R-068 | 2A.6 | Low-end UI adaptation (`deviceMemory <= 4`, `hardwareConcurrency <= 4`, `prefers-reduced-motion`, `saveData`): disable non-essential transitions, skeleton pulses, envelope flap, skip idle prefetch | TODO | — | Shared `useLowEndMode` hook |
| R-069 | 2A.6 | Fonts: preload only current language's 2 files; fallback metrics (`size-adjust`, `ascent-override`) for zero CLS; wordmark subset separated so AR users don't download full Fraunces | TODO | — | Verified in `fonts.css` & `index.html` |
| R-070 | 2A.6 | Network: `preconnect` to API/realtime only where used; optimistic UI for autosave & Copy link; request timeouts with friendly retry; no landing waterfalls | TODO | — | Checked in Gate B/C |
| R-071 | 2A.6 | Memory hygiene: revoke object URLs, abort fetches on route change, remove listeners; Playwright test loops Landing->Create->Steps 1..7->Landing x3 with <= 15% heap growth | TODO | — | Automated Playwright test |
| R-072 | 2A.7 | Phone wizard adjustments: single column, 56px sticky bar with Continue 65% / Back 35%, collapsed stepper, sheets for secondary content (no modal-on-modal) | TODO | — | Checked in Gates C–E |
| R-073 | 2A.7 | Phone Step 5: plan 55% vh top, tray below, Inspector sheet with 3 detents (peek 96px, half, full) | TODO | — | Checked in Gate E |
| R-074 | 2A.7 | Phone Step 6: horizontal hairline-separated wall chip strip above editor, 2-col style RadioCards, collapsed `More options` | TODO | — | Checked in Gate E |
| R-075 | 2A.7 | Phone HUD: max 4 persistent controls (Exit, Mic, Menu, Chat) + joystick + partner chip | TODO | — | Checked in Gate G |
| R-076 | 2A.7 | Phone Landing: hero image below text, full-width primary CTA, how-it-works stacked image-first | TODO | — | Checked in Gate B |
| R-077 | 2A.8 | Verify screenshots at 320, 360, 390, 412, 430 portrait & 667, 844, 915 landscape (EN & AR), plus 200% text, reduced motion, `forced-colors: active`, keyboard open, RTL sheet/swipe direction | TODO | — | Automated Playwright verification |
| R-078 | 2A.9 | Create `docs/redesign/PHONE_TEST_CHECKLIST.md` with all real-device scenarios marked `NOT TESTED` for supervisor | TODO | — | Created in QA phase |
| R-079 | 2B.1 | Stay on Vite + React + strict TypeScript (`strict: true`, no `any`, no uncommented `@ts-ignore`, no Next.js, no Framer Motion/GSAP) | TODO | — | Checked by typecheck & eslint |
| R-080 | 2B.2 | Produce Blender Cycles hero render (quiet gallery, CC0 plates, 35-40mm eye height 1.6m, 4500K skylight, oxblood <= 1 accent, AgX/Filmic, OIDN, 3200x2000 master) exported via `sharp` to AVIF+WebP in 16:10 desktop, 4:3 tablet, 4:5 phone (<= 80 kB phone) | DONE | `apps/web/public/hero/*.{avif,webp}` (phone 13.9 kB AVIF / 16.8 kB WebP) | Rendered in Blender 5.3 Cycles OptiX 160 samples 16-bit PNG |
| R-081 | 2B.2 | Commit reproducible Python scripts + `render.py` + README under `tools/blender/` (no `.blend` > 5 MB) | DONE | `tools/blender/{build_gallery.py,render.py,export_images.mjs,README.md}` | One-command reproducible; masters gitignored |
| R-082 | 2B.2 | Produce 5 theme preview renders (16:10 WebP <= 60 kB each under `apps/web/public/themes/<id>.webp`) matching real scene palette + capture script `scripts/capture-theme-previews.mjs` | TODO | — | Gate D deliverable |
| R-083 | 2B.2 | Produce 2 character portrait renders (male & female rigs on `surface-2`, WebP) via script | TODO | — | Gate F deliverable |
| R-084 | 2B.3 | GATE 0 Art direction board: 3 hero lighting options (morning, late afternoon, dusk) on desktop+phone crops, type specimen (EN+AR, placard, numerals), motion sheet (normal+reduced motion); choose winner, log reason, archive unchosen 2 in `docs/redesign/alternates/` | DONE | `docs/redesign/checkpoints/gate-0/`, `docs/redesign/alternates/` | Chose `late-afternoon`; archived `morning` & `dusk` |
| R-085 | 2B.4 | Landing signature moment: slow 12s hero scale 1.00->1.03 (transform only, disabled on reduced motion/low-end) + headline 60ms stagger fade-up once | TODO | — | Gate B deliverable |
| R-086 | 2B.4 | Creator signature moment: Look card 180ms mat settle (1.01->1.00) on select; Publish progress bar cross-fades 240ms to share card (no celebration) | TODO | — | Gate D & E deliverables |
| R-087 | 2B.4 | Guest signature moment: Invitation reveal card scale/fade + 60ms line stagger + optional CSS clip-path 400ms flap (instant on reduced motion/low-end) | TODO | — | Gate F deliverable |
| R-088 | 2B.4 | Walk signature moment: 3D loading screen fades to first frame over 400ms, HUD fades in 240ms after 600ms delay | TODO | — | Gate G deliverable |
| R-089 | 2B.5 | Craft details: optical alignment (`hanging-punctuation`, baseline numerals), section rhythm (64/96, 24, 8-12; never 20/28), photos max 2px radius, microcopy <= 22 words/sentence, pressed/focus states, quiet empty states, no scroll-jacking/parallax/custom cursor | TODO | — | Audited at every checkpoint |
| R-090 | 2B.5 | Real favicon ("O" in Fraunces on `paper`, `ink` stroke), `theme-color` meta in `#F7F4EE`, social share image (`1200x630` hero + wordmark), updated `manifest.webmanifest` | TODO | — | Gate B deliverable |
| R-091 | 2B.6 | Before each checkpoint (Gates 0, A–G), create comparison image vs 3 reference screenshots and write 3 honest self-critique sentences (weaker / fixed / remaining) | TODO | — | Saved in `docs/redesign/checkpoints/<name>/` |
| R-092 | 3 | Pass all 15 Forbidden & 11 Required Slop Audit checks on every screen at every checkpoint | TODO | — | Saved in each checkpoint folder |
| R-093 | 4.2 | Replace `packages/ui/src/tokens.ts` and `tokens.css` with exact neutral tokens (`--om-paper` #F7F4EE, `--om-surface` #FFFFFF, `--om-surface-2` #EFEAE2, `--om-line` #E2DCD2, `--om-line-strong` #8F877C, `--om-ink` #1D1B19, `--om-ink-2` #5C5650, `--om-ink-3` #6F695F, `--om-disabled` #A8A196) | TODO | — | Gate A |
| R-094 | 4.2 | Exact accent tokens (`--om-accent` #8E2F2F, hover #772525, press #641D1D, soft #F3E4E1, on-accent #FFFFFF) used ONLY on primary CTA, links, focus ring, selected item, progress fill, active step | TODO | — | Gate A |
| R-095 | 4.2 | Exact semantic tokens (`success` #2F6B4F/#E3EFE8, `warning` #8A5A12/#F6EAD3, `danger` #A23B2A/#F7E2DD) used for real status only | TODO | — | Gate A |
| R-096 | 4.2 | Exact HUD tokens (`--om-hud` rgba(20,18,16,0.78), `--om-hud-line` rgba(255,255,255,0.14), `--om-hud-ink` #F7F4EE, `--om-hud-ink-2` rgba(247,244,238,0.72), `--om-focus` 2px solid var(--om-accent)) | TODO | — | Gate A |
| R-097 | 4.3 | Exact shape tokens: `--om-r-control: 6px`, `--om-r-card: 10px`, `--om-r-full` only for avatars & joystick; zero pill buttons | TODO | — | Gate A |
| R-098 | 4.3 | Exact elevation tokens: `--om-shadow-1` (popovers/sticky bars only) and `--om-shadow-overlay` (dialogs/sheets only); page cards have zero shadow and 1px `line` border | TODO | — | Gate A |
| R-099 | 4.3 | Exact spacing tokens: 4, 8, 12, 16, 24, 32, 48, 64, 96; page gutters 20px mobile, 32px tablet, 48px desktop | TODO | — | Gate A |
| R-100 | 4.3 | Layout widths: 12-col grid (24px desktop gutters), wizard form max 640px, wide max 1200px, landing max 1280px | TODO | — | Gate A/B/C |
| R-101 | 4.3 | Motion tokens: 150–240ms `cubic-bezier(0.2, 0, 0, 1)`, only `opacity`/`transform`, 180ms/12px standard, instant or 80ms under `prefers-reduced-motion`, no bounce/spring/loop except loading | TODO | — | Gate A |
| R-102 | 4.4 | Self-hosted fonts configured: Fraunces (EN display), Amiri (AR display), Inter (EN body), IBM Plex Sans Arabic (AR body); total first-screen font payload < 180 kB; zero Quicksand/Nunito/Aref Ruqaa/Marhey in chrome | TODO | — | Gate A |
| R-103 | 4.4 | Exact type scale tokens (display 56/60 · 36/40, h1 36/42 · 28/34, h2 24/30 · 22/28, h3 18/26 · 17/24, body 16/24, small 14/20, caption 12/16, label 12/16 uppercase EN only), `tabular-nums`, body max `62ch`, `text-wrap: balance/pretty` | TODO | — | Gate A |
| R-104 | 4.4 | Arabic typography overrides: line-height +10%, zero letter-spacing, zero uppercase, Amiri display +2px, Western digits `0-9` documented | TODO | — | Gate A |
| R-105 | 4.5 | Iconography: Lucide stroke 1.5 (20px default, 16px small, 24px HUD), functional only, never beside headings, `aria-label` + tooltip on icon-only buttons, mirror directional icons in RTL (`rtl:-scale-x-100`) | TODO | — | Gate A |
| R-106 | 4.6 | Signature Museum Placard primitive (`Placard`): label line + 24px 1px `line` hairline + `small` `ink-2` line; used strictly in the 8 specified places | TODO | — | Gate A |
| R-107 | 4.6 | Signature Mat Frame primitive (`MatFrame`): 1px `line` outer, 12px `surface` padding, 1px `line` inner border, no shadow, image radius <= 2px | TODO | — | Gate A |
| R-108 | 4.6 | Large Fraunces section numerals (`01`, `02`, `03`, 56px `ink-3`) on Landing | TODO | — | Gate B |
| R-109 | 5 | `Button` primitive (sm 36 desktop-only / md 44 / lg 52, radius 6, primary/secondary/ghost/danger, loading 16px spinner + `aria-busy`, disabled with nearby reason, >= 44x44 touch target) | TODO | — | Gate A |
| R-110 | 5 | `IconButton` primitive (44x44 hit area, 20px icon, optional `lg` visible label, 400ms tooltip on hover/focus) | TODO | — | Gate A |
| R-111 | 5 | `TextField`, `TextArea`, `Select` primitives (48px height, radius 6, `line-strong` border, accent focus ring, label/hint/error `aria-describedby`, TextArea 144–320px auto-grow + tabular counter) | TODO | — | Gate A |
| R-112 | 5 | `Switch` (44x24 track, 20px thumb, on=accent, always labeled) and `Checkbox` (20px, radius 4, accent+check) primitives | TODO | — | Gate A |
| R-113 | 5 | `RadioCards` primitive (unselected surface+line, selected `accent-soft`+accent border+16px check top-end, roving tabindex + arrow keys) | TODO | — | Gate A |
| R-114 | 5 | `SegmentedControl` primitive (`surface-2` radius 8 pad 4, selected `surface` + `shadow-1`, height 40) | TODO | — | Gate A |
| R-115 | 5 | `Tabs` primitive (text tabs, 2px accent underline, 44px height, hairline beneath tablist, arrow-key nav) | TODO | — | Gate A |
| R-116 | 5 | `Stepper` primitive (desktop 7 labeled steps hairline-separated with check/accent-underline/`aria-current="step"`; mobile `N of 7 · Name` + 4px ProgressBar tapping opens Sheet) | TODO | — | Gate A/C |
| R-117 | 5 | `Card` primitive (`surface`, 1px `line`, radius 10, pad 24 desktop / 16 mobile, zero shadow) | TODO | — | Gate A |
| R-118 | 5 | `Sheet` primitive (desktop 420px side panel from inline-end, RTL-mirrored, `shadow-overlay`; mobile bottom sheet max 85dvh, top radius 10, 32x4 drag handle, swipe-down, safe-area pad, scrim rgba(29,27,25,.4), focus trap, Escape, return focus, `aria-modal`, history back-button support) | TODO | — | Gate A |
| R-119 | 5 | `Dialog` primitive (centered max-w 480, radius 10, pad 24, `shadow-overlay`, h2 title, end actions, destructive focuses Cancel by default, focus trap, Escape, return focus) | TODO | — | Gate A |
| R-120 | 5 | `Toast` primitive (bottom-center mobile / bottom-start desktop, max 360, inverted `ink`/`paper`, radius 6, 4s default / 8s with action, polite `role="status"`, max 2 visible) | TODO | — | Gate A |
| R-121 | 5 | `Tooltip` primitive (`ink` bg, `paper` text, caption, radius 4, 6/10px pad, hover + focus + long-press) | TODO | — | Gate A |
| R-122 | 5 | `Skeleton` primitive (`surface-2` bg, 1.6s opacity pulse 0.6–1, no shimmer gradient, static under reduced motion/low-end) | TODO | — | Gate A |
| R-123 | 5 | `EmptyState` primitive (start-aligned h3 title, one small sentence, one button, no illustration) | TODO | — | Gate A |
| R-124 | 5 | `InlineAlert` primitive (1px semantic border, semantic-soft bg, 16px pad, 20px icon at start, small text, optional action link, radius 6) | TODO | — | Gate A |
| R-125 | 5 | `ProgressBar` primitive (4px high, `line` track, accent fill, radius 2, `role="progressbar"` with aria values) | TODO | — | Gate A |
| R-126 | 5 | `Avatar` primitive (32/40px circle, 600 initial on `surface-2` with `line` border) | TODO | — | Gate A |
| R-127 | 5 | Build `#ui-gallery` route visible ONLY with `?debug=1`, rendering every primitive in every state in EN & AR | TODO | — | Gate A |
| R-128 | 6 | Production nav shows ONLY Landing, `#create`, `#visit/<token>`, 3D walk; spikes, layout-debug, diagnostics, `#ui-gallery` gated behind `?debug=1` | TODO | — | Gate B |
| R-129 | 6 | Route-level code splitting: lazy-load `WalkDemo`, `SpikeA`, `SpikeB`, `CreatorWizard`, `GuestVisitView`, locale dictionaries so Landing loads zero Three.js | TODO | — | Gate B |
| R-130 | 6 | Add "Skip to content" skip link as first focusable element | TODO | — | Gate B |
| R-131 | 6 | Dynamic page title (`<Step/Route> · Our Museum`), move focus to `h1` on route/step change, polite live announcement | TODO | — | Gate B/C |
| R-132 | 6 | Scroll restoration: top on forward step change, preserve on Back; progressive View Transitions API (non-reduced-motion) else 180ms fade | TODO | — | Gate B/C |
| R-133 | 6 | Top bar (non-3D): 64px high, `paper` bg, 1px `line` bottom border; start: Fraunces 20px/500 text-only wordmark; end: `EN \| العربية` SegmentedControl + contextual actions; no hamburger | TODO | — | Gate B |
| R-134 | 6 | Landing footer: one hairline + Privacy, Contact, Language small `ink-3` links | TODO | — | Gate B |
| R-135 | 6 | Image loading: dominant color or `surface-2` placeholder, 180ms fade-in, `loading="lazy"`, `decoding="async"`, explicit `width`/`height` | TODO | — | Gate B/D |
| R-136 | 7.1 | Landing desktop 12-col asymmetric layout: cols 1-6 (`ROOM 00` placard, H1 56px, body 18px `ink-2` max 46ch, primary `Create a museum` + `I have an invitation link` text link), cols 7-12 (mat-framed hero + placard caption) | TODO | — | Gate B |
| R-137 | 7.1 | Landing "How it works": 3 hairline-separated alternating rows (`01`, `02`, `03` in Fraunces 56px `ink-3`) with real product 2x WebP screenshots (`srcset` 1600w/800w, <= 120 kB each) in mat frames + `docs/redesign/capture-landing.md` | TODO | — | Gate B |
| R-138 | 7.1 | Landing Privacy strip (hairline + h2 Privacy + short copy) and "I have an invitation link" entry dialog/input | TODO | — | Gate B |
| R-139 | 7.1 | Landing draft-present state: replace hero CTA area with Card (`CONTINUE` placard, title h2, relative time + step via `Intl.RelativeTimeFormat`, primary `Continue your museum`, secondary `Start over` -> confirmation Dialog) | TODO | — | Gate B |
| R-140 | 7.2 | Refactor `CreatorWizard.tsx` into thin orchestrator + hooks (`useCreatorDraft`, `usePublish`, `useOwnerGuestbook`, `useAiSuggestions`) + 7 step files (< ~400 lines each) with ZERO visual change and green tests in its own commit | TODO | — | Pre-Gate C commit |
| R-141 | 7.2 | Creator wizard shell restyle: form column max 640 start-aligned in 12-col grid (cols 3-9), placard header (`STEP 0N · NAME`), h1, one-line muted hint (no mascot), muted save status line (colored only on error + Retry), Undo/Redo IconButtons in top bar on Look/Arrange/Words with Cmd/Ctrl+Z shortcuts & tooltips, sticky bottom Back/Continue bar with disabled reason, 180ms inline-axis transition | TODO | — | Gate C |
| R-142 | 7.3 | Step 1 Story: `STEP 01 · STORY` placard, H1 `"Who is this museum for?"`, hint, TextArea ("Your story" + counter), TextField ("Museum name (optional)"), one secondary button `Suggest ideas`; zero cards or badges on screen | TODO | — | Gate C |
| R-143 | 7.3 | AI Suggestions Sheet: title `Ideas for your museum`, caption `Suggested by AI` or `Suggested from your description` + info IconButton tooltip, hairline-separated rows (no cards) with placard category, suggestion body, reason `ink-2`, text buttons `Use`/`Edit`/`Dismiss`, applied 16px check + `Applied` + Undo toast, single InlineAlert for rate-limit/offline (yellow fallback banner removed), footer link `How your photos and text are used` -> Privacy Dialog | TODO | — | Gate C |
| R-144 | 7.3 | Photo-AI consent moved out of Step 1 into Step 7 Share Privacy section & Suggestions Sheet footer dialog; remains default OFF with two-step confirmation and withdrawal; request payload unchanged | TODO | — | Gate C & E |
| R-145 | 7.4 | Step 2 Size: `STEP 02 · SIZE` placard, H1 `"How big is it?"`, numeric Photos & Videos fields (Switch `Include videos`), live summary line, 1px ink-line floor-plan thumbnail in MatFrame, calm inline validation | TODO | — | Gate D |
| R-146 | 7.5 | Step 3 Look: `STEP 03 · LOOK` placard, H1 `"Choose how it feels."`, RadioCards (2-col / 3+2 at 1200 / 1-col mobile) with real WebP 16:10 theme renders (<= 60 kB) in MatFrame, h3 name, mood line, accent caption `Suggested` (no badge), 180ms mat settle on select | TODO | — | Gate D |
| R-147 | 7.6 | Step 4 Photos: `STEP 04 · PHOTOS` placard, H1 `"Add your photos."`, single dashed `line-strong` drop zone (radius 10, 48px pad), primary `Add photos and videos`, plain hint, 4:3 thumbnail grid (3-col mobile / 5-col desktop, windowed > 60 items) with 2px bottom ProgressBar, overflow menu (Retry/Remove), danger failure state, duplicate notice as Toast, tabular counter below grid, no progress hearts | TODO | — | Gate D |
| R-148 | 7.7 | Step 5 Arrange: desktop 60/40 split (floor plan + Inspector, horizontal unassigned tray 80px thumbs below); mobile 55%vh plan + tray + 3-detent Inspector Sheet; SegmentedControl `Date \| Color \| Story \| Shuffle` + Dialog confirmation; secondary `Walk through it in 3D` in plan header | TODO | — | Gate E |
| R-149 | 7.7 | Step 5 Inspector: placard `ARTWORK NN`, caption field, frame style RadioCards, voice note, `Remove from wall` | TODO | — | Gate E |
| R-150 | 7.7 | Step 5 keyboard drag-and-drop parity: arrow keys, Enter pick up/place, Delete unassign, Esc cancel, polite live-region announcements | TODO | — | Gate E |
| R-151 | 7.8 | Step 6 Words: desktop 320px list + editor; mobile horizontal wall chip strip + editor; placard rows (`WALL NN`, name, truncated preview, selected `accent-soft` + 2px inline-start accent border); 16:9 framed 3D preview; `English \| العربية` Tabs; 11 Style RadioCards with lazy cached real canvas thumbnails; collapsed `More options` disclosure; `Start from a template` Sheet with 9 rendered preview tiles (no emoji) + replace confirmation; Switch `Let visitors write in the guestbook` | TODO | — | Gate E |
| R-152 | 7.9 | Step 7 Share: `STEP 07 · SHARE` placard, H1 `"Ready to share?"`, Summary card (mat cover, title h2, tabular counts), primary `Publish` with ProgressBar + stage text + 240ms cross-fade to Share card (read-only link, `Copy link` + toast, `Require a passcode` Switch, `Set an expiry date` Switch, `Open as a guest` link, Walk Together action) | TODO | — | Gate E |
| R-153 | 7.9 | Step 7 Privacy section (hairline above, photo-AI consent Switch with 2-step confirmation + plain storage summary) and Danger zone (64px gap + danger hairline, `Stop sharing` & `Delete everything` secondary-danger buttons -> confirmation Dialogs) | TODO | — | Gate E |
| R-154 | 7.10 | Guest flow Waking: paper bg, wordmark top-start, centered `OPENING` placard, `"Opening the museum…"` + 4px ProgressBar; timeout -> `"This is taking longer than usual."` + `Try again` | TODO | — | Gate F |
| R-155 | 7.10 | Guest flow Passcode: centered Card (max 400), h2 `"This museum is protected"`, TextField `Passcode`, primary `Continue`, friendly attempts error | TODO | — | Gate F |
| R-156 | 7.10 | Guest flow Invitation Reveal: flat card 480x320 desktop / full-width mobile, `surface` bg, 1px `line`, radius 10, no shadow, `AN INVITATION` placard, Fraunces h1 title, optional `"From <name>"`, primary `Enter the museum`, 240ms fade/scale + 60ms stagger + optional 400ms CSS flap (instant on reduced motion/low-end); no gift box/confetti | TODO | — | Gate F |
| R-157 | 7.10 | Guest flow Character choice: 2 RadioCards side-by-side (stacked on small phones) with real static WebP portraits on `surface-2`, existing character names in h3, primary `Continue` | TODO | — | Gate F |
| R-158 | 7.11 | 3D loading screen: paper bg, wordmark, caption `"Preparing the rooms"`, 4px ProgressBar; no percent text, no tips carousel | TODO | — | Gate G |
| R-159 | 8.1 | HUD surfaces: `--om-hud` + 1px `--om-hud-line`, light `--om-hud-ink`, desktop-only `blur(12px)`, touch solid `rgba(20,18,16,0.88)` no blur, radius 10 panels / 8 buttons | TODO | — | Gate G |
| R-160 | 8.2 | HUD layout (landscape 844x390 & portrait 390x844): top-start Exit (mirrored arrow, desktop label), top-end Mic/View/Menu (44x44), center always clear, bottom-start partner chip (40px Avatar + name + 8px speaking dot), bottom-end Chat (collapsible 320x360 desktop / Sheet mobile, unread tabular badge, user emoji preserved) | TODO | — | Gate G |
| R-161 | 8.2 | HUD Menu Sheet (side panel desktop / bottom sheet mobile): labeled sections `Language`, `Sound`, `Character`, `Guestbook`, `Photo` (selfie), `Together` (Follow me Switch), `Reactions` (emote grid icon + label) | TODO | — | Gate G |
| R-162 | 8.2 | Emote wheel restyled: dark radial/grid 6–8 icon+label items, keyboard accessible | TODO | — | Gate G |
| R-163 | 8.2 | Joystick: 96px outer, 40px thumb, `rgba(247,244,238,.18)` fill, 1px `hud-line` ring, safe-area inset, never overlapping controls in portrait or landscape | TODO | — | Gate G |
| R-164 | 8.2 | HUD auto-hide: fade to 25% opacity after 4s idle while walking (Exit min 60%), instant return on touch/mouse/key | TODO | — | Gate G |
| R-165 | 8.2 | Walk first-run hint: single dismissible caption pill bottom-center for first 6s only (desktop WASD / touch joystick copy), persisted once per device | TODO | — | Gate G |
| R-166 | 8.2 | Persistent HUD footprint on 844x390 landscape < 12% screen area, measured and reported with screenshot overlay | TODO | — | Gate G |
| R-167 | 8.3 | Look Closer: near-black `rgba(20,18,16,.92)` scrim, artwork max 90vw x 70dvh `object-fit: contain`, placard below (`ARTWORK NN`, Fraunces 20px light caption, optional date), top-end close, Escape, swipe-down mobile, focus return | TODO | — | Gate G |
| R-168 | 8.4 | Guestbook: Dialog (520 wide desktop) / full-height Sheet (mobile), h2 `Guestbook`, hairline-separated list (name 600, date caption `ink-3`, body), pinned bottom write form (`Add to the guestbook`), quiet empty state `"No messages yet. Be the first to write one."` | TODO | — | Gate G |
| R-169 | 8.5 | Walk error & reconnect overlays: top-center InlineAlerts max 480 with `Reconnect`, never full-screen red | TODO | — | Gate G |
| R-170 | 8.6 | Only allowed gradient in app: 96px top HUD scrim `linear-gradient(rgba(20,18,16,.35), transparent)` | TODO | — | Gate G |
| R-171 | 9 | Error dictionary `packages/ui/src/errors.ts` mapping every API/network error code to `{ titleKey, bodyKey, actionKey }` | TODO | — | Gate A |
| R-172 | 9 | Offline top InlineAlert `"You're offline. Your changes are saved on this device."` and Reconnected toast | TODO | — | Gate B |
| R-173 | 10 | Apply all 14 mandatory EN and AR canonical copy replacements from Section 10 table | TODO | — | Steps 3–9 |
| R-174 | 10 | Zero exclamation marks, zero "magic", "AI-powered", "smart", "instant", "amazing", "let's" in app chrome copy | TODO | — | Verified in Step 9 & unit test |
| R-175 | 10 | Use `Intl.PluralRules`, `Intl.NumberFormat`, and `Intl.RelativeTimeFormat` for plurals, numbers, and relative dates | TODO | — | Implemented in `@our-museum/ui` i18n helpers |
| R-176 | 10 | Native idiomatic Arabic copy using Arabic punctuation (`، ؛ ؟`), Western digits `0-9`, consistent masculine-neutral imperative verbs, glossary in `docs/DESIGN_SYSTEM.md` | TODO | — | Step 9 |
| R-177 | 11.1 | Remove every emoji/pictograph from app chrome: i18n JSON, labels, headings, toasts, placeholders, empty states, HUD, modals, errors, `title`, `aria-label` | TODO | — | Verified by `noEmoji.test.ts` |
| R-178 | 11.1 | Remove emoji from app-generated content: occasion templates (`wallText.ts`), fallback texts (`aiRecommendations.ts`, `apps/ai/app.py`), demo captions (`demoArtworks.ts`), default wall titles | TODO | — | Step 8 |
| R-179 | 11.1 | Update Groq system prompt (`buildAiRecommenderSystemPrompt` & Python parity) to forbid emoji, sparkle language, and exclamation marks | TODO | — | Step 8 |
| R-180 | 11.1 | Add emoji-stripping sanitization in `AiModelPayloadSchema` (TS) and Pydantic model (`apps/ai/app.py`) with EN+AR tests | TODO | — | Step 8 |
| R-181 | 11.1 | Delete `MascotGuide.tsx` and replace with one-line step hint | TODO | — | Gate C |
| R-182 | 11.2 | Preserve full user-authored emoji support in wall texts, guestbook, chat, captions | TODO | — | Verified in Vitest & E2E |
| R-183 | 11.3 | Add `packages/ui/test/noEmoji.test.ts` scanning i18n JSON, `apps/web/src/**/*.tsx`, `wallText.ts`, `aiRecommendations.ts` + Python emoji test on `apps/ai/app.py` | TODO | — | Gate A & Step 8 |
| R-184 | 12 | Checkpoint 0 saved to `docs/redesign/checkpoints/gate-0/` & tagged `redesign-checkpoint-gate-0` | DONE | `docs/redesign/checkpoints/gate-0/GATE0_REPORT.md`, tag `redesign-checkpoint-gate-0` | Complete with Slop Audit & 3-ref critique |
| R-185 | 12 | Write `docs/DESIGN_SYSTEM.md` (principles, tokens, measured contrast, type, spacing, components, RTL, motion, copy, Arabic glossary, do/don't) + 1-page plan | DONE | `docs/DESIGN_SYSTEM.md`, `docs/redesign/PLAN.md` | All 38 contrast pairs verified |
| R-186 | 12 | Checkpoint A (`#ui-gallery` EN/AR phone+tablet+desktop, Slop Audit, budgets, self-critique) & tag `redesign-checkpoint-gate-a` | TODO | — | Step 2 |
| R-187 | 12 | Checkpoint B (Shell & Landing EN/AR, Slop Audit, budgets, self-critique) & tag `redesign-checkpoint-gate-b` | TODO | — | Step 3 |
| R-188 | 12 | Checkpoint C (Wizard shell + Step 1 + Suggestions Sheet EN/AR, Slop Audit, budgets, self-critique) & tag `redesign-checkpoint-gate-c` | TODO | — | Step 4 |
| R-189 | 12 | Checkpoint D (Steps 2–4 EN/AR, Slop Audit, budgets, self-critique) & tag `redesign-checkpoint-gate-d` | TODO | — | Step 5a |
| R-190 | 12 | Checkpoint E (Steps 5–7 EN/AR, Slop Audit, budgets, self-critique) & tag `redesign-checkpoint-gate-e` | TODO | — | Step 5b |
| R-191 | 12 | Checkpoint F (Guest flow EN/AR, Slop Audit, budgets, self-critique) & tag `redesign-checkpoint-gate-f` | TODO | — | Step 6 |
| R-192 | 12 | Checkpoint G (HUD, Look Closer, Guestbook, mobile landscape recording, footprint+FPS, Slop Audit, budgets, self-critique) & tag `redesign-checkpoint-gate-g` | TODO | — | Step 7 |
| R-193 | 12 | Every commit builds cleanly; never commit a broken build | IN PROGRESS | Verified before each commit | Continuous |
| R-194 | 13 | Update `AGENTS.md` Section 7 to quiet gallery direction with supervisor authorization note | TODO | — | Step 10 |
| R-195 | 13 | Add **D32** to `DECISIONS.md` (redesign rationale, fonts/licenses, icon library & gzip cost, bundle before/after, primitive strategy) | TODO | — | Step 10 |
| R-196 | 13 | Update `docs/CREDITS.md` for all self-hosted fonts, Lucide icons, and CC0 plates | TODO | — | Step 10 |
| R-197 | 13 | Update `TASKS.md` with "UI/UX redesign (supervisor-authorized design pass)" checklist + session report (keep Phase 8 status & Phase 9 locked) | TODO | — | Step 10 |
| R-198 | 14 | Run and pass `pnpm install --frozen-lockfile`, `validate`, `lint`, `typecheck`, `test`, `build` | TODO | — | Step 10 |
| R-199 | 14 | Run and pass `python -m pytest apps/ai/test_ai.py` and `python -m pytest apps/media/test_media.py` | TODO | — | Step 10 |
| R-200 | 14 | Unit tests for every `packages/ui` primitive (keyboard, focus trap/return in Dialog/Sheet, RTL, reduced motion) | TODO | — | Gate A |
| R-201 | 14 | Add `scripts/check-contrast.mjs` checking all token pairs (4.5:1 body, 3:1 large/UI) AND HUD over brightest/darkest theme screenshots (20x20 sampling); fail build on regressions | TODO | — | Gate A & Gate G |
| R-202 | 14 | Playwright visual pass capturing full "after" matrix into `docs/redesign/after/` with automated assertions (zero overflow at 390px, >= 44x44 targets, focus rings on Tab, RTL mirrored, zero console errors/warnings, zero inline color/spacing styles in redesigned components) | TODO | — | Step 10 |
| R-203 | 14 | Run axe-core in Playwright on every screen with zero serious/critical violations + keyboard-only pass + screen-reader status (NOT TESTED if NVDA/VoiceOver unavailable) | TODO | — | Step 10 |
| R-204 | 14 | Commit Playwright visual regression snapshot baselines for Landing, each wizard step, and HUD | TODO | — | Step 10 |
| R-205 | 14 | Run full mobile Playwright matrix (2A.2) in `chromium`, `webkit`, `firefox`; Lighthouse mobile throttled metrics; heap-growth test; 200% text / reduced motion / forced-colors / keyboard / orientation tests; HUD per-frame cost & footprint; walk FPS before/after | TODO | — | Step 10 |
| R-206 | 15 | Deploy `apps/web` to `AliiiS/museum-web` HF Static Space (with `VITE_API_URL` & `VITE_REALTIME_URL`) ONLY if all checks pass | TODO | — | Step 10 |
| R-207 | 15 | Deploy `our-museum-api` Cloudflare Worker (for Groq prompt/validation update) and verify `/health`; do NOT redeploy `our-museum-realtime` | TODO | — | Step 10 |
| R-208 | 15 | Run all 3 live E2E suites (`phase6_multiplayer_e2e.py --voice-mode live`, `phase7_wall_texts_e2e.py`, `phase8_ai_e2e.py`) against live production; roll back immediately if any fails | TODO | — | Step 10 |
| R-209 | 16 / 17 | Merge `redesign/ui-ux` to `main` (only after all checks pass) and write `docs/redesign/FINAL_REPORT.md` following all 8 sections of Section 17 + matrix summary at top, and print it as final message | TODO | — | Finish line |
| R-210 | 5 / 14 | ESLint / grep guard disallowing inline `style={{ color/background/padding/margin/fontSize... }}` in redesigned components (except computed canvas/layout styles) | TODO | — | Gate A / Step 10 |
| R-211 | 4.6 | Placards appear strictly on: wizard step headers, artwork inspector, theme cards, invitation card, Share summary, guest Opening screen, Look Closer captions, landing how-it-works rows | TODO | — | Audited at Gates B–G |
| R-212 | 7.1 | Landing `docs/redesign/capture-landing.md` documents how real landing screenshots were captured | TODO | — | Gate B |
| R-213 | 7.8 | Step 6 `Start from a template` confirms via Dialog before replacing existing non-empty wall text | TODO | — | Gate E |
| R-214 | 8.3 | Look Closer left/right arrow navigation between artworks if supported + Escape + swipe-down on mobile + focus returns to viewport | TODO | — | Gate G |
| R-215 | 8.2 | Partner speaking indicator dot (8px) pulses 1.2s opacity (static under reduced motion) without text pills like "Him/Her" | TODO | — | Gate G |
| R-216 | 7.6 | Step 4 upload duplicate notice renders as Toast (never inline text) and overflow menu provides Retry/Remove | TODO | — | Gate D |
| R-217 | 7.9 | Step 7 Share: `Require a passcode` Switch reveals passcode field; `Set an expiry date` Switch reveals expiry control | TODO | — | Gate E |
| R-218 | 6 | `apps/web/public/manifest.webmanifest` uses `paper` `#F7F4EE` background & theme color and authentic favicon/icons | TODO | — | Gate B |
| R-219 | 7.2 | Wizard top bar shows Undo/Redo IconButtons ONLY on Look, Arrange, Words steps with tooltips naming shortcuts | TODO | — | Gate C/D/E |
| R-220 | 7.2 | Wizard `Back` button hidden on Step 1; when `Continue` disabled, small line at start of sticky bar explains exact reason | TODO | — | Gate C |
| R-221 | 2A.6 | Preload next wizard step chunk on `pointerenter`/`touchstart` of Continue button and idle callback (skipped on low-end/saveData) | TODO | — | Gate C |
| R-222 | 7.3 | Step 1 AI suggestion rows support `Use` (Apply), `Edit` (inline tweak), `Dismiss`, and `Applied` check + Undo Toast | TODO | — | Gate C |
| R-223 | 4.2 | Run `scripts/check-contrast.mjs` on all token pairs and darken any failing token (recording exact ratios in `docs/DESIGN_SYSTEM.md`) | DONE | `scripts/check-contrast.mjs` (38/38 PASS), `DL-13`, `docs/DESIGN_SYSTEM.md` | Darkened `--om-line-strong` `#8F877C` -> `#8C8479` (`3.08:1` on `surface-2`) |
| R-224 | 2B.5 | Social share image `apps/web/public/og-share.jpg` (1200x630 hero render + wordmark) wired in `apps/web/index.html` meta tags | TODO | — | Gate B |
| R-225 | 10 | Remove emoji from `scripts/stage-static-web.mjs` README frontmatter only if needed? Wait: HF Space README YAML `emoji:` is HF Space metadata (not app chrome), keep valid HF Space metadata | DONE | `scripts/stage-static-web.mjs` | HF Space YAML metadata untouched |
| R-226 | 2A.8 | Verify RTL mirrored sheet entrance (enters from physical left / inline-end in RTL) and swipe directions | TODO | — | Gate A & Step 10 |
| R-227 | 2A.8 | Verify `forced-colors: active` preserves visible control borders and focus rings | TODO | — | Gate A & Step 10 |
| R-228 | 2B.3 | Keep 2 unchosen Blender hero renders in `docs/redesign/alternates/` so supervisor can swap later | DONE | `docs/redesign/alternates/hero-{morning,dusk}-*.webp` | Archived at Gate 0 |
| R-229 | 2B.2 | Ensure CC0 plates and all Blender assets credited in `docs/CREDITS.md` | TODO | — | Gate 0 & Step 10 |
| R-230 | 7.10 | Guest waking screen shows timeout fallback `"This is taking longer than usual."` + `Try again` button | TODO | — | Gate F |
| R-231 | 7.10 | Guest passcode error shows remaining attempts when provided by API (`"That passcode isn't right. N attempts left."`) | TODO | — | Gate F |
| R-232 | 12 | Record `before` vs `after` bundle sizes, font payload, and walk FPS in Final Report | TODO | — | Baseline done in Step 0 |
| R-233 | 2A.6 | Verify `apps/web` landing does NOT import `@our-museum/ui` inactive locale JSON synchronously (split EN vs AR i18n loading) | TODO | — | Gate A/B |
| R-234 | 2A.5 | Verify CI workflow (`.github/workflows/ci.yml`) runs `check-budgets`, `check-contrast`, `noEmoji` tests, and Python tests | TODO | — | Gate A & Step 10 |
| R-235 | 15 | Record live deployed SHA/version & rollback commands before deploy; verify live `/health` after API deploy | DONE | `docs/redesign/PROGRESS.md` | Recorded before edits |
| R-236 | 2A.2 | Document any real browser not executable in headless Playwright (real iOS Safari, Samsung Internet) as `NOT TESTED` in report & checklist | TODO | — | Step 10 |
| R-237 | 2A.6 | Ensure `WallTextPreview3D` uses `frameloop="demand"` (on-demand rendering) with DPR capped at `[1, 1.5]` and pauses off-screen via `IntersectionObserver` & `visibilitychange` | TODO | — | Gate E |
| R-238 | 7.4 | Step 2 floor-plan thumbnail drawn with 1px ink lines on `surface` inside `MatFrame` | TODO | — | Gate D |
| R-239 | 7.6 | Step 4 drop zone is the ONLY dashed border element in the entire app | TODO | — | Audited at every checkpoint |
| R-240 | 7.5 | Step 3 Look: desktop 2 columns (and 3+2 at 1200px for 5 items), mobile 1 column | TODO | — | Gate D |
| R-241 | 7.8 | Step 6 Words: 11 style canvas thumbnails cached by `(text, styleId, locale)` and rendered max 1 per animation frame via `requestIdleCallback` | TODO | — | Gate E |
| R-242 | 8.2 | HUD auto-hide returns immediately on pointerdown, pointermove, keydown, touchstart; paused while any sheet/dialog/chat is open | TODO | — | Gate G |
| R-243 | 8.4 | Guestbook preserves owner moderation (Delete entry & toggle `allowGuestbook`) and pagination cleanly | TODO | — | Gate G |
| R-244 | 11.1 | Python `apps/ai/test_ai.py` verifies `apps/ai/app.py` has zero emoji in fallback profiles and strips emoji from mock Groq output | TODO | — | Step 8 |
| R-245 | 0 / Auto | Commit after every slice and push frequently to `origin/redesign/ui-ux` | IN PROGRESS | Branch ready | Push after Step 0 commit |
